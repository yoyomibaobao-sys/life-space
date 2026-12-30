"use client";

import DetailFrame from "@/components/mobile/DetailFrame";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import { withDetailDeadline } from "@/lib/android-detail-load";
import { markProjectRead } from "@/lib/android-follow-records";
import { useEffect, useRef, useState } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import { useAndroidSameTagLinks } from "@/lib/use-android-same-tag-links";
import ConfirmDialog from "@/components/ConfirmDialog";
import { showToast } from "@/components/Toast";
import ArchiveProjectDetailView from "@/components/archive-ui/ArchiveProjectDetailView";
import ArchiveExperienceCards from "@/components/archive-detail/ArchiveExperienceCards";
import ArchiveRecordCard from "@/components/archive-detail/ArchiveRecordCard";
import ProjectRecordReportPicker from "@/components/support/ProjectRecordReportPicker";
import ArchiveProjectDetailStatus from "@/components/archive-ui/ArchiveProjectDetailStatus";
import type { ArchiveProjectDetailTabId } from "@/components/archive-ui/archiveProjectDetailLayout";
import type { ArchiveDetailArchive, LightboxImage, RecordItem } from "@/lib/archive-detail-types";
import type { PlaybackCycle } from "@/lib/project-record-playback";
import type { ArchiveCategory } from "@/lib/archive-categories";
import { getArchiveCategoryLabel } from "@/lib/archive-categories";
import { findOfflineGuideEntry, loadOfflineGuideDirectory } from "@/lib/offline-guide-directory";
import type { ReadonlyPublicProjectSummary } from "@/lib/cloud-archive-detail";
import { attachMediaDisplayUrls } from "@/lib/media-urls";
import type { MediaItem } from "@/lib/domain-types";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { saveRecentArchiveBrowse } from "@/lib/recent-browse";
import { displayedArchiveRecordCount } from "@/lib/archive-record-count";
import { formatDateTime, getDayNumber } from "@/lib/archive-detail-utils";

type ReturnPosition = { scope: string; tab: ArchiveProjectDetailTabId; y: number };
function getReturnPosition(scope: string): ReturnPosition | undefined {
  const position = typeof window !== "undefined" && window.history.state?.projectReturn;
  return position?.scope === scope ? position : undefined;
}

// Public, local, cached and live owner details share the same presentation tree.
export default function ReadonlyPublicProjectDetail({ item, language, onBack, onReady, showLoadingHeader, currentUserId, androidCompactChrome = false }: {
  item: ReadonlyPublicProjectSummary;
  language: "zh" | "en";
  onBack: () => void;
  onReady?: () => void;
  showLoadingHeader?: boolean;
  currentUserId?: string | null;
  androidCompactChrome?: boolean;
}) {
  const { t } = useLanguage();
  const [archive, setArchive] = useState<ArchiveDetailArchive | null>(null);
  const [cycleOptions,setCycleOptions] = useState<{id:string; label:string}[]>([]);
  const [playbackCycles, setPlaybackCycles] = useState<PlaybackCycle[]>([]);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [subcategoryLabel, setSubcategoryLabel] = useState<string | null>(null);
  const [groupLabel, setGroupLabel] = useState<string | null>(null);
  const [tab, setTab] = useState<ArchiveProjectDetailTabId>(() => getReturnPosition(`${item.archive_id}:${currentUserId || ""}`)?.tab ?? "records");
  const [loading, setLoading] = useState(true);
  const [follow, setFollow] = useState<{ scope: string; followed: boolean; count: number } | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [confirmUnfollow, setConfirmUnfollow] = useState(false);
  const followScope = `${item.archive_id}:${currentUserId || ""}`;
  const followScopeRef = useRef(followScope);
  followScopeRef.current = followScope;
  useEffect(() => {
    let active = true;
    setConfirmUnfollow(false);
    setFollow(null);
    setFollowBusy(false);
    if (!currentUserId) return;
    void Promise.all([
      supabase.from("archive_follows").select("archive_id").eq("archive_id", item.archive_id).eq("user_id", currentUserId).maybeSingle(),
      supabase.from("archive_follower_counts").select("follower_count").eq("archive_id", item.archive_id).maybeSingle(),
    ]).then(([own, count]) => {
      if (active && !own.error) setFollow({ scope: followScope, followed: Boolean(own.data), count: Number(count.data?.follower_count || 0) });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [item.archive_id, currentUserId, followScope]);
  const currentFollow = follow?.scope === followScope ? follow : null;
  async function changeFollow(remove: boolean) {
    if (!currentUserId || !currentFollow || followBusy || archive?.user_id === currentUserId) return;
    const scope = followScope;
    setFollowBusy(true);
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || data.user?.id !== currentUserId || followScopeRef.current !== scope) return;
      const result = remove
        ? await supabase.from("archive_follows").delete().eq("archive_id", item.archive_id).eq("user_id", currentUserId)
        : await supabase.from("archive_follows").insert({ archive_id: item.archive_id, user_id: currentUserId });
      if (followScopeRef.current !== scope) return;
      if (result.error) { showToast(remove ? t.archive.unfollow_failed : t.archive.follow_failed); return; }
      setFollow({ scope, followed: !remove, count: Math.max(0, currentFollow.count + (remove ? -1 : 1)) });
      setConfirmUnfollow(false);
      showToast(remove ? t.archive.unfollowed : t.archive.followed);
    } catch {
      if (followScopeRef.current === scope) showToast(remove ? t.archive.unfollow_failed : t.archive.follow_failed);
    } finally {
      if (followScopeRef.current === scope) setFollowBusy(false);
    }
  }
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [lightbox, setLightbox] = useState<{ images: LightboxImage[]; index: number; record: RecordItem } | null>(null);
  useEffect(() => {
    saveRecentArchiveBrowse({ id: item.archive_id, title: item.archive_title,
      systemName: item.system_name });
    let cancelled = false;
    async function load() {
      let textReady = false;
      setLoading(true);
      setMediaFailed(false);
      setError(false);
      try {
        const primary = Promise.all([
          supabase.from("archives").select("*").eq("id", item.archive_id).eq("is_public", true).maybeSingle(),
          supabase.from("records").select("id, note, record_time, cycle_id, status_tag, visibility, record_tags(tag,tag_type,source,is_active), media!media_record_id_fkey(id, record_id, url, thumb_url, storage_path, thumb_path)")
            .eq("archive_id", item.archive_id).eq("visibility", "public")
            .order("record_time", { ascending: false }),
        ]);
        const mobile = showLoadingHeader || androidCompactChrome;
        const [archiveResult, recordResult] = await (mobile ? withDetailDeadline(primary) : primary);
        if (cancelled) return;
        if (archiveResult.error || recordResult.error || !archiveResult.data) throw archiveResult.error || recordResult.error || Error("public_archive_missing");
        const rows = recordResult.data || [];
        const publicArchive = archiveResult.data as ArchiveDetailArchive;
        const buildRecords = (byRecord: Map<string, MediaItem[]>) => rows.map((record) => ({ ...record,
          display_tags: [...new Set((record.record_tags || []).filter(tag => tag.tag_type === "behavior" && tag.is_active !== false && typeof tag.tag === "string").map(tag => tag.tag))],
          status_tag: record.status_tag === "help" || record.status_tag === "resolved" ? record.status_tag : null,
          media: byRecord.get(record.id) ?? [],
        }));
        if (mobile) {
          textReady = true;
          setArchive(publicArchive);
          setRecords(buildRecords(new Map()));
          setLoading(false);
        }
        let images = rows.flatMap(row => row.media ?? []) as MediaItem[];
        if (rows.some(row => !Array.isArray(row.media))) {
          const query = Promise.resolve(supabase.from("media").select("id, record_id, url, thumb_url, storage_path, thumb_path").in("record_id", rows.map(row => row.id)));
          const fallback = await (mobile ? withDetailDeadline(query) : query);
          if (fallback.error) throw fallback.error;
          images = (fallback.data || []) as MediaItem[];
        }
        const metadata = Promise.all([
          publicArchive.sub_tag_id ? supabase.from("sub_tags").select("name").eq("id", String(publicArchive.sub_tag_id)).maybeSingle() : null,
          publicArchive.group_tag_id ? supabase.from("group_tags").select("name").eq("id", String(publicArchive.group_tag_id)).maybeSingle() : null,
          publicArchive.cycle_enabled ? supabase.from("archive_cycles").select("id,cycle_no,display_name,status,started_at").eq("archive_id",item.archive_id) : null,
        ]).then(([sub, group, cycles]) => {
          if (cancelled) return;
          setCycleOptions((cycles?.data || []).map(c => ({id:c.id, label:c.display_name || (language === "zh" ? `第${c.cycle_no}期` : `Cycle ${c.cycle_no}`)})));
          setPlaybackCycles((cycles?.data || []) as PlaybackCycle[]);
          setSubcategoryLabel(sub?.data?.name || null);
          setGroupLabel(group?.data?.name || null);
        }).catch(() => {});
        const pendingMedia = images.length ? attachMediaDisplayUrls(supabase, images) : Promise.resolve([]);
        const media = await (mobile ? withDetailDeadline(pendingMedia) : pendingMedia);
        if (!mobile) await metadata;
        if (cancelled) return;
        setArchive(publicArchive);
        const byRecord = new Map<string, MediaItem[]>();
        for (const image of media) {
          if (!image.record_id) continue;
          const entries = byRecord.get(image.record_id) ?? [];
          entries.push(image);
          byRecord.set(image.record_id, entries);
        }
        setRecords(buildRecords(byRecord));
      } catch {
        if (!cancelled && textReady) setMediaFailed(true);
        else if (!cancelled) setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [item.archive_id, language, attempt, showLoadingHeader, androidCompactChrome]);

  const latestVisibleTime = records[0]?.record_time;
  useEffect(() => {
    // Discovery mounts the detail invisibly while loading. Only count the visible records tab.
    if (onReady || loading || error || tab !== "records" || !currentUserId || !currentFollow?.followed) return;
    if (archive?.id === item.archive_id && latestVisibleTime) {
      markProjectRead(currentUserId, item.archive_id, latestVisibleTime);
    }
  }, [onReady, loading, error, tab, currentUserId, currentFollow?.followed, archive?.id, item.archive_id, latestVisibleTime]);

  const sameTagLinksFor = useAndroidSameTagLinks(archive, records, !loading && !error);
  useEffect(() => {
    const position = getReturnPosition(followScope);
    if (loading || !archive || !position) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, position.y));
    return () => cancelAnimationFrame(frame);
  }, [loading, archive, followScope]);
  useEffect(() => {
    if (!loading) onReady?.();
  }, [loading, onReady]);
  // Discovery keeps its list mounted until the actual detail is ready.
  if (onReady) return null;
  if (loading && (showLoadingHeader || androidCompactChrome)) return <DetailFrame title={item.archive_title} onBack={onBack} />;
  if (loading) return <main aria-busy="true" className="app-detail-frame">
    <h1 style={{ fontSize: 16, margin: 0 }}>{item.archive_title}</h1>
  </main>;
  if (error || !archive) return <>
    {(showLoadingHeader || androidCompactChrome) && <MobilePageHeaderView title={item.archive_title} onBack={onBack} />}
    <ArchiveProjectDetailStatus status="error"
    title={language === "zh" ? "无法读取公开项目" : "Could not load project"}
    message={language === "zh" ? "请联网后重试。" : "Reconnect and retry."}
    backLabel={t.nav.back} onBack={onBack} retryLabel={language === "zh" ? "重新加载" : "Reload"}
    onRetry={showLoadingHeader || androidCompactChrome ? () => setAttempt(value => value + 1) : undefined} /></>;

  const displayUsername = item.profile_display_name?.trim() || (language === "zh" ? "用户" : "User");
  const relatedGuideName = archive.system_name || archive.species_name_snapshot || item.system_name || "";
  const relatedPlant = archive.category === "plant" && relatedGuideName ? findOfflineGuideEntry(loadOfflineGuideDirectory().filter(entry => entry.category === "plant"), encodeURIComponent(relatedGuideName)) : undefined;
  const userSpaceLink = archive.user_id && currentUserId !== archive.user_id ? (
    <InternalLink href={`/user/${archive.user_id}`} onClick={() => window.history.replaceState({...window.history.state, projectReturn: {scope: followScope, tab, y: window.scrollY}}, "")} style={{ display: "inline-block", marginInlineStart: "auto", color: androidCompactChrome ? "#285637" : "#416b42", fontSize: 13, textDecoration: "none" }}>
      {displayUsername}
    </InternalLink>
  ) : null;

  return <ArchiveProjectDetailView
    archive={archive} records={records} cycles={[]} cycleEnabled={false} playbackCycles={playbackCycles} cloudPlayback
    mode="viewer" capabilities={{ canWriteArchive: false, canAddRecord: false, canManageCycle: false,
      canFollow: Boolean(currentUserId && currentUserId !== archive.user_id && currentFollow), canToggleVisibility: false }}
    isMobileViewport stickyMobileChrome={androidCompactChrome} language={language} copy={t.archive}
    encyclopediaHref={archive.species_id ? `/plant/${encodeURIComponent(archive.species_id)}` : relatedPlant ? `/plant/${encodeURIComponent(relatedPlant.plantId || relatedPlant.plantSlug || relatedPlant.label)}` : relatedGuideName.trim() ? `/plant?section=${encodeURIComponent(archive.category || "other")}&q=${encodeURIComponent(relatedGuideName.trim())}` : undefined}
    username={displayUsername}
    profileExtra={mediaFailed ? <>{userSpaceLink}<button type="button" onClick={() => setAttempt(value => value + 1)}>
      {language === "zh" ? "重新加载图片" : "Reload images"}
    </button></> : userSpaceLink}
    archiveDisplayName={archive.system_name || archive.species_name_snapshot || item.system_name || ""}
    archiveCategoryLabel={getArchiveCategoryLabel(archive.category as ArchiveCategory, language)}
    archiveSubcategoryLabel={subcategoryLabel} archiveGroupLabel={groupLabel}
    latestUpdate={records[0]?.record_time || archive.created_at || null}
    recordCount={displayedArchiveRecordCount({
      viewer: "visitor",
      storedCount: Number(archive.record_count || 0),
      visibleCount: records.length,
    })} durationDays={null}
    viewCount={Number(archive.view_count || 0)}
    followerCount={currentFollow?.count || 0}
    isProjectFollowed={Boolean(currentFollow?.followed)}
    onToggleFollow={() => { if (!followBusy && currentFollow) { if (currentFollow.followed) setConfirmUnfollow(true); else void changeFollow(false); } }}
    dialogs={<ConfirmDialog open={confirmUnfollow} title={t.archive.unfollow_title} message={t.archive.unfollow_message}
      confirmText={t.archive.unfollow} cancelText={t.archive.keep_following} confirmDisabled={followBusy} cancelDisabled={followBusy}
      onClose={() => setConfirmUnfollow(false)} onConfirm={() => changeFollow(true)} />}
    activeTab={tab} onTabChange={setTab} experienceTabLabel={t.archive.experience_cards}
    experienceContent={<ArchiveExperienceCards key={followScope} archiveId={archive.id} isOwner={false} />}
    onToggleArchiveVisibility={() => undefined}
    headerFallbackHref="/discover" headerBackLabel={t.nav.back} onHeaderBack={onBack}
    emptyRecordsText={language === "zh" ? "暂无公开记录" : "No public records"}
    renderRecord={(record, index) => <ArchiveRecordCard key={record.id} archive={archive}
      item={record} index={index} mode="viewer" latestProgressLabel={androidCompactChrome ? (language === "zh" ? "最新" : "Latest") : undefined} androidAppMode cycleOptions={cycleOptions} startTime={records.at(-1)?.record_time || archive.created_at || record.record_time} isMobileViewport isHighlighted={false}
      sameTagLinks={sameTagLinksFor(record)} linkTagsOnMobile canOpenMediaLightbox currentUserId={currentUserId}
      onOpenLightbox={(media, imageIndex, selectedRecord) => {
        const images = media.map((image) => ({ id: image.id, recordId: selectedRecord.id,
          url: image.display_url || image.url || "", alt: image.original_filename || "" })).filter((image) => image.url);
        if (images.length) setLightbox({ images, index: imageIndex, record: selectedRecord });
      }}
      onDeleteMedia={async () => undefined} onVisibilityChange={async () => undefined}
      onSetHelpStatus={async () => undefined} onRemoveTag={() => undefined}
      onAddTag={async () => undefined} />}
    reportSlot={<ProjectRecordReportPicker archiveId={archive.id} records={records} language={language} />}
    lightbox={lightbox ? { ...lightbox, metaText: formatDateTime(lightbox.record.record_time),
      dayText: `${t.record.day_prefix} ${getDayNumber(records.at(-1)?.record_time || archive.created_at || lightbox.record.record_time, lightbox.record.record_time)}${t.record.day_suffix ? ` ${t.record.day_suffix}` : ""}`,
      note: lightbox.record.note || "", onChange: (index) => setLightbox((current) => current ? { ...current, index } : null),
      onClose: () => setLightbox(null) } : null}
  />;
}
