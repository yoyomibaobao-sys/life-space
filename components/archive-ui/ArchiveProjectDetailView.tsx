"use client";


import { useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ProjectRecordPlayback } from "@/components/experience-card/PublicExperiencePlayer";
import type { PlaybackCycle } from "@/lib/project-record-playback";
import { AppCardContext } from "@/components/ui/AppCardContext";
import { getDurationDays } from "@/lib/project-duration";
import { RecordReviews, ReviewButton, useReview } from "@/components/ui/Moderation";
import ArchiveCycleTimeline from "@/components/archive-detail/ArchiveCycleTimeline";
import ArchiveDetailHeader from "@/components/archive-detail/ArchiveDetailHeader";
import ArchiveLightbox from "@/components/archive-detail/ArchiveLightbox";
import type { ArchiveProfileSystemNameValue, ArchiveSystemNameCandidate } from "@/components/archive-ui/ArchiveDetailHeaderView";
import ArchiveProjectDetailTabs from "@/components/archive-ui/ArchiveProjectDetailTabs";
import {
  archiveProjectDetailBadgeStyle,
  archiveProjectDetailEmptyStateStyle,
  archiveProjectDetailFloatingAddStyle,
  archiveProjectDetailGuideLinkStyle,
  archiveProjectDetailGuideTextStyle,
  archiveProjectDetailHeaderProjectStyle,
  archiveProjectDetailHeaderTitleStyle,
  archiveProjectDetailMainStyle,
  archiveProjectDetailReadOnlyNoticeStyle,
  archiveProjectDetailStatsStyle,
  type ArchiveProjectDetailTabId,
} from "@/components/archive-ui/archiveProjectDetailLayout";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import InternalLink from "@/components/navigation/InternalLink";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import UiIcon from "@/components/ui/UiIcon";
import { mobileFollowStyle, projectPageFollowStyle } from "@/components/ui/mobileFollowStyle";
import type { ArchiveCategory } from "@/lib/archive-categories";
import type {
  ArchiveCycle,
  ArchiveDetailArchive,
  ArchiveMode,
  LightboxImage,
  RecordItem,
} from "@/lib/archive-detail-types";
import type { PlantingRegion } from "@/lib/planting-region";

export type ArchiveProjectDetailCapabilities = {
  canFollow?: boolean;
  canWriteArchive: boolean;
  canAddRecord?: boolean;
  // Retains only an already-authorized open editor; grants no action capability.
  retainRecordComposer?: boolean;
  canManageCycle: boolean;
  canDeleteArchive?: boolean;
  canToggleVisibility?: boolean;
};

// All data adapters target this single detail contract; their writable actions
// differ through capabilities and handlers, not a separate presentation.
export type ArchiveProjectDetailPresentationModel = Parameters<typeof ArchiveProjectDetailView>[0];

export default function ArchiveProjectDetailView({
  archive,
  records,
  cycles,
  cycleEnabled,
  playbackCycles,
  cloudPlayback = false,
  playbackAuthorized = true,
  mode,
  capabilities,
  isMobileViewport,
  stickyMobileChrome = false,
  language,
  copy,
  username,
  archiveDisplayName,
  archiveCategoryLabel,
  archiveSubcategoryLabel,
  archiveGroupLabel,
  encyclopediaHref,
  systemNameCandidates,
  systemNameCandidatesLoading,
  systemNameMode = "candidate",
  latestUpdate,
  recordCount,
  viewCount = 0,
  followerCount = 0,
  durationDays,
  isProjectFollowed = false,
  onToggleFollow,
  reportSlot,
  statusBadge,
  statusDetail,
  statusNotice,
  activeTab,
  onTabChange,
  experienceTabLabel,
  experienceContent,
  profileExtra: authorInfo,
  mobileOwnerSettings,
  desktopOwnerSettings,
  onToggleArchiveVisibility,
  onToggleArchiveStatus,
  onDeleteArchive,
  onSaveTitle,
  onSaveCategory,
  onSaveSystemName,
  onSaveSource,
  onSaveNote,
  onSaveArchiveSummary,
  onSavePlantingRegion,
  storageLabel,
  storageTone,
  visibilityLabel,
  headerFallbackHref,
  headerBackLabel,
  onHeaderBack,
  headerRight,
  loadingPreview,
  pendingTitleLabel,
  desktopFollow,
  recordComposer,
  timelineBusy = false,
  onStartCycle,
  onEndCycle,
  onUpdateCycleDates,
  onRenameCycle,
  onDeleteCycle,
  emptyRecordsText,
  renderRecord,
  lightbox,
  floatingAddLabel,
  onFloatingAdd,
  extra,
  dialogs,
}: {
  archive: ArchiveDetailArchive;
  records: RecordItem[];
  cycles: ArchiveCycle[];
  cycleEnabled: boolean;
  playbackCycles?: PlaybackCycle[];
  cloudPlayback?: boolean;
  playbackAuthorized?: boolean;
  mode: ArchiveMode;
  capabilities: ArchiveProjectDetailCapabilities;
  isMobileViewport: boolean;
  stickyMobileChrome?: boolean;
  language: string;
  copy: {
    details: string;
    dossier: string;
    experience_cards: string;
    detail_navigation: string;
    follow_project: string;
    followed_project: string;
    back_to_my_projects: string;
    enter_user_space_prefix: string;
    enter_user_space_suffix: string;
    add_record_short?: string;
  };
  username: string;
  archiveDisplayName: string;
  archiveCategoryLabel: string;
  archiveSubcategoryLabel?: string | null;
  archiveGroupLabel?: string | null;
  encyclopediaHref?: string | null;
  systemNameCandidates?: ArchiveSystemNameCandidate[];
  systemNameCandidatesLoading?: boolean;
  systemNameMode?: "candidate" | "text";
  latestUpdate?: string | null;
  recordCount: number;
  viewCount?: number;
  followerCount?: number;
  durationDays: number | null;
  isProjectFollowed?: boolean;
  onToggleFollow?: () => void;
  reportSlot?: ReactNode;
  statusBadge?: ReactNode;
  statusDetail?: ReactNode;
  statusNotice?: ReactNode;
  activeTab: ArchiveProjectDetailTabId;
  onTabChange: (tab: ArchiveProjectDetailTabId) => void;
  experienceTabLabel: string;
  experienceContent: ReactNode;
  profileExtra?: ReactNode;
  mobileOwnerSettings?: ReactNode;
  desktopOwnerSettings?: ReactNode;
  onToggleArchiveVisibility: () => void;
  onToggleArchiveStatus?: () => void;
  onDeleteArchive?: () => void;
  onSaveTitle?: (value: string) => Promise<void> | void;
  onSaveCategory?: (value: ArchiveCategory) => Promise<void> | void;
  onSaveSystemName?: (value: ArchiveProfileSystemNameValue) => Promise<void> | void;
  onSaveSource?: (value: string) => Promise<void> | void;
  onSaveNote?: (value: string) => Promise<void> | void;
  onSaveArchiveSummary?: (value: string) => Promise<void> | void;
  onSavePlantingRegion?: (region: PlantingRegion | null) => Promise<void>;
  storageLabel?: string;
  storageTone?: "cloud" | "device";
  visibilityLabel?: string | null;
  headerFallbackHref: string;
  headerBackLabel: string;
  onHeaderBack?: () => void;
  headerRight?: ReactNode;
  loadingPreview?: boolean;
  pendingTitleLabel?: string;
  desktopFollow?: ReactNode;
  recordComposer?: ReactNode;
  timelineBusy?: boolean;
  onStartCycle?: (startedAt: string) => Promise<void> | void;
  onEndCycle?: (cycle: ArchiveCycle, endedAt: string) => Promise<void> | void;
  onUpdateCycleDates?: (
    cycle: ArchiveCycle,
    dates: { startedAt: string; endedAt: string | null },
  ) => Promise<void> | void;
  onRenameCycle?: (cycle: ArchiveCycle, displayName: string) => Promise<void> | void;
  onDeleteCycle?: (cycle: ArchiveCycle) => Promise<boolean> | boolean;
  emptyRecordsText: string;
  renderRecord: (item: RecordItem, index: number) => ReactNode;
  lightbox?: {
    images: LightboxImage[];
    index: number;
    onChange: (index: number) => void;
    metaText: string;
    dayText?: string;
    note: string;
    onClose: () => void;
    onDeleteCurrentImage?: (
      image: LightboxImage,
      currentIndex: number,
    ) => Promise<number>;
    deleteActionLabel?: string;
    deleteConfirmMessage?: string;
  } | null;
  floatingAddLabel?: string;
  onFloatingAdd?: () => void;
  extra?: ReactNode;
  dialogs?: ReactNode;
}) {
  const [playingRecords, setPlayingRecords] = useState<string | null>(null);
  const playbackScope = archive.id + ":" + mode;
  const playbackAllowed = playbackAuthorized && (mode === "owner" || archive.is_public);
  const hasPlaybackRecords = playbackAllowed && records.some(record => mode === "owner" || record.visibility === "public");
  useEffect(() => { if (!playbackAllowed || (playingRecords && playingRecords !== playbackScope)) setPlayingRecords(null); }, [playbackAllowed, playbackScope, playingRecords]);
  const inApp = useContext(AppCardContext);
  const ownerHeader = mode === "owner" && isMobileViewport;
  const profileExtra = ownerHeader ? null : authorInfo;
  const guideWrap: CSSProperties = ownerHeader ? {
    maxWidth: "28%", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.25,
  } : {};
  const endedInApp = inApp && archive.status === "ended";
  const endedDays = endedInApp ? getDurationDays(archive.created_at, archive.ended_at, archive.status) : undefined;
  const followButton = capabilities.canFollow && onToggleFollow ? (
    <button
      type="button"
      onClick={() => void onToggleFollow()}
      aria-pressed={isProjectFollowed}
      style={mobileFollowStyle(isProjectFollowed)}
    >
      <UiIcon name={inApp ? "user" : "eye"} size={15} />
      {language === "en" ? (isProjectFollowed ? "Following" : "Follow project") : (isProjectFollowed ? "已关注" : "关注项目")}
    </button>
  ) : null;

  const desktopProjectFollow = desktopFollow ?? (capabilities.canFollow && onToggleFollow ? (
    <button type="button" onClick={() => void onToggleFollow()} aria-pressed={isProjectFollowed}
      data-web-project-follow style={projectPageFollowStyle(isProjectFollowed)}>
      <UiIcon name="eye" size={15} />
      {language === "en" ? (isProjectFollowed ? "Following project" : "Follow project") : (isProjectFollowed ? "已关注项目" : "关注项目")}
    </button>
  ) : null);

  const titleNode = (
    <span style={archiveProjectDetailHeaderTitleStyle}>
      {pendingTitleLabel ? (
        <span style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <span style={{ ...archiveProjectDetailHeaderProjectStyle, width: "auto" }}>{archive.title}</span>
          <small style={{ flexShrink: 0, fontSize: 12, color: "var(--muted)", fontWeight: 400 }}>{pendingTitleLabel}</small>
        </span>
      ) : <span style={archiveProjectDetailHeaderProjectStyle}>{archive.title}</span>}
      {endedInApp && (
        <span style={{ display: "block", color: "#697569", fontSize: 12, lineHeight: "16px", fontWeight: 500 }}>
          {language === "zh" ? "已结束" : "Ended"}
        </span>
      )}
    </span>
  );

  const { review } = useReview(records.map(r => r.id), archive.id, mode === "viewer" && Boolean(reportSlot));
  const projectReview = review(archive.id, true);
  return (
    <RecordReviews.Provider value={review}>
      {onHeaderBack ? (
        <MobilePageHeaderView
          title={titleNode}
          titleText={archive.title}
          showBack
          ariaLabel={headerBackLabel}
          onBack={onHeaderBack}
          right={headerRight ?? followButton}
        />
      ) : (
        <MobilePageHeader
          title={titleNode}
          titleText={archive.title}
          fallbackHref={headerFallbackHref}
          ariaLabel={headerBackLabel}
          right={headerRight ?? followButton}
        />
      )}
      <main
        inert={loadingPreview || undefined} aria-busy={loadingPreview || undefined}
        data-archive-project-detail-view="true"
        style={archiveProjectDetailMainStyle(isMobileViewport)}
      >
        {!isMobileViewport ? <header style={projectPageHeaderStyle}>
          <h1 style={projectPageTitleStyle} title={archive.title}>{archive.title}</h1>
          {desktopProjectFollow}
        </header> : null}

        <div
          data-owner-project-summary={ownerHeader || undefined}
          data-android-sticky-project-chrome={stickyMobileChrome && isMobileViewport ? "true" : undefined}
          style={stickyMobileChrome && isMobileViewport ? mobileStickyProjectChromeStyle : undefined}
        >
        <div style={profileExtra ? {...archiveProjectDetailStatsStyle, gap:"3px 8px", padding:"2px 8px", marginBottom:4} : archiveProjectDetailStatsStyle}>
          {profileExtra ? (
            <div style={{ marginInlineEnd: "auto", minWidth: 0, display: "inline-flex", alignItems: "center", gap:6, flexWrap:"wrap" }}>
              {profileExtra}

            </div>
          ) : null}
          {archiveDisplayName ? (
            encyclopediaHref ? (
              <InternalLink href={encyclopediaHref} style={{ ...archiveProjectDetailGuideLinkStyle, ...guideWrap }}>
                {archiveDisplayName}
              </InternalLink>
            ) : (
              <span style={{ ...archiveProjectDetailGuideTextStyle, ...guideWrap }}>{archiveDisplayName}</span>
            )
          ) : null}
          {ownerHeader && <style>{`
            [data-owner-project-summary] > div:first-child { gap: 2px 6px !important; padding: 1px 8px !important; margin-bottom: 2px !important; }
            [data-owner-project-summary] [data-project-playback-row] { flex: 1 1 60% !important; }
            [data-owner-project-summary] [data-project-playback-row] > [data-statistics] { gap: 2px 8px !important; }
          `}</style>}
          {statusBadge ? (
            statusDetail ? <span style={{display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", maxWidth: "100%"}}>
              <span style={archiveProjectDetailBadgeStyle}>{statusBadge}</span>
              <span data-pending-record-count="true" style={{color: "#5b6b57", fontSize: 12, lineHeight: 1.4}}>{statusDetail}</span>
            </span> : <span style={archiveProjectDetailBadgeStyle}>{statusBadge}</span>
          ) : statusDetail ? (
            <span data-pending-record-count="true" style={{color: "#5b6b57", fontSize: 12, lineHeight: 1.4}}>{statusDetail}</span>
          ) : null}
          
          {profileExtra && !playbackAllowed && <span aria-hidden="true" style={{flexBasis:"100%",height:0}} />}
          <div data-project-playback-row={playbackAllowed || undefined} style={playbackAllowed ? {
            display: "flex", alignItems: "center", flex: profileExtra ? "1 1 100%" : "1 1 auto", minWidth: 0, flexWrap: "nowrap", gap: 6,
          } : { display: "contents" }}>
          <ProjectMetaLine
            followerCount={followerCount}
            viewCount={viewCount}
            compactProjectStats={inApp}
            textViewCount
            recordCount={recordCount}
            durationDays={durationDays !== null && endedInApp ? endedDays : durationDays}
            ended={archive.status === "ended"}
            order={["view", "follow", "record", "duration"]}
            style={{ minWidth: 0, flex: "1 1 auto", gap: "5px 10px", fontSize: 13,
              ...(ownerHeader ? { flexWrap: "wrap", whiteSpace: "nowrap", justifyContent: "center" } : playbackAllowed ? { flexWrap: "nowrap", whiteSpace: "nowrap", gap: "clamp(4px, 1.7vw, 10px)",
                overflowX: "auto", scrollbarWidth: "none" } : {}) }}
          />
          {projectReview && <div style={{marginInlineStart:"auto"}}><ReviewButton control={projectReview} target="项目"/></div>}
          {playbackAllowed && <button type="button" data-project-play-records="true" aria-label={language === "zh" ? "播放记录" : "Play records"} disabled={!hasPlaybackRecords}
            onClick={() => setPlayingRecords(playbackScope)} style={{ marginInlineStart: "auto", display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", flexShrink: 0, border: 0, background: "transparent", color: "#416b42", fontSize: 13, fontWeight: 600, padding: "4px 0", cursor: hasPlaybackRecords ? "pointer" : "default" }}>
            <UiIcon name="play-circle" size={17} strokeWidth={1.8} />
            {ownerHeader ? <span style={{lineHeight:1.15,textAlign:"center"}}>
              {language === "zh" ? <>播放<br/>记录</> : <>Play<br/>records</>}
            </span> : language === "zh" ? "播放记录" : "Play records"}
          </button>}
          </div>
        </div>

        {statusNotice}

        <ArchiveProjectDetailTabs
          ariaLabel={copy.detail_navigation}
          active={activeTab}
          onChange={onTabChange}
          labels={{
            records: copy.details,
            profile: copy.dossier,
            experience: stickyMobileChrome && language === "en"
              ? experienceTabLabel.replace(/^Experience cards?/i, "Cards")
              : experienceTabLabel,
          }}
        />
        </div>

        {activeTab === "profile" ? (
          <>
            <div id="archive-profile" style={archiveDetailAnchorStyle}>
              <ArchiveDetailHeader
                mode={mode}
                canWriteCloud={capabilities.canWriteArchive}
                canToggleVisibility={capabilities.canToggleVisibility}
                archive={archive}
                username={username}
                archiveDisplayName={archiveDisplayName}
                archiveCategoryLabel={archiveCategoryLabel}
                archiveSubcategoryLabel={archiveSubcategoryLabel}
                archiveGroupLabel={archiveGroupLabel}
                latestUpdate={latestUpdate}
                endedDays={endedDays}
                recordCount={recordCount}
                encyclopediaHref={encyclopediaHref}
                linkSystemNameInAttributes={false}
                systemNameCandidates={systemNameCandidates}
                systemNameCandidatesLoading={systemNameCandidatesLoading}
                systemNameMode={systemNameMode}
                showPageChrome={false}
                showProfileActions={!isMobileViewport && !desktopFollow && !mobileOwnerSettings}
                onToggleArchiveVisibility={onToggleArchiveVisibility}
                onToggleArchiveStatus={onToggleArchiveStatus}
                onDeleteArchive={onDeleteArchive}
                onSaveTitle={onSaveTitle}
                onSaveCategory={onSaveCategory}
                onSaveSystemName={onSaveSystemName}
                onSaveSource={onSaveSource}
                onSaveNote={onSaveNote}
                onSaveArchiveSummary={onSaveArchiveSummary}
                onSavePlantingRegion={onSavePlantingRegion}
                storageLabel={storageLabel}
                storageTone={storageTone}
                visibilityLabel={visibilityLabel}
              />
            </div>
            {!isMobileViewport && mode === "owner" ? (mobileOwnerSettings ?? desktopOwnerSettings) : null}
            {isMobileViewport && mode === "owner" ? mobileOwnerSettings : null}
          </>
        ) : null}

        {activeTab === "experience" ? experienceContent : null}

        {mode === "owner" && (capabilities.canAddRecord || capabilities.retainRecordComposer) && activeTab === "records"
          ? recordComposer
          : null}

        {activeTab === "records" ? (
          <ArchiveCycleTimeline
            cycles={cycleEnabled ? cycles : []}
            records={records}
            category={archive.category}
            mobileMode={isMobileViewport}
            canManage={capabilities.canManageCycle && cycleEnabled}
            busy={timelineBusy}
            onStartCycle={cycleEnabled ? onStartCycle : undefined}
            onEndCycle={cycleEnabled ? onEndCycle : undefined}
            onUpdateCycleDates={cycleEnabled ? onUpdateCycleDates : undefined}
            onRenameCycle={cycleEnabled ? onRenameCycle : undefined}
            onDeleteCycle={cycleEnabled ? onDeleteCycle : undefined}
            emptyState={
              <div style={archiveProjectDetailEmptyStateStyle}>{emptyRecordsText}</div>
            }
            renderRecord={renderRecord}
          />
        ) : null}

        {extra}
        {activeTab === "records" && reportSlot && !projectReview ? <div data-project-report-footer="true">{reportSlot}</div> : null}
      </main>

      {playingRecords === playbackScope && hasPlaybackRecords ? <ProjectRecordPlayback key={playbackScope} archive={archive} records={records}
        cycles={playbackCycles ?? cycles} cycleEnabled={playbackCycles !== undefined ? Boolean(archive.cycle_enabled) : cycleEnabled}
        cloudPlayback={cloudPlayback} owner={mode === "owner"} language={language} onClose={() => setPlayingRecords(null)} /> : null}

      {lightbox && lightbox.images.length > 0 ? (
        <ArchiveLightbox
          images={lightbox.images}
          index={lightbox.index}
          onChange={lightbox.onChange}
          isMobileViewport={isMobileViewport}
          metaText={lightbox.metaText}
          dayText={lightbox.dayText}
          note={lightbox.note}
          onDeleteCurrentImage={lightbox.onDeleteCurrentImage}
          deleteActionLabel={lightbox.deleteActionLabel}
          deleteConfirmMessage={lightbox.deleteConfirmMessage}
          onClose={lightbox.onClose}
        />
      ) : null}

      {capabilities.canAddRecord && onFloatingAdd && activeTab === "records" ? (
        <button type="button" onClick={onFloatingAdd} style={archiveProjectDetailFloatingAddStyle}>
          {floatingAddLabel || copy.add_record_short || "+"}
        </button>
      ) : null}

      {dialogs}
    </RecordReviews.Provider>
  );
}


const mobileStickyProjectChromeStyle: CSSProperties = {
  position: "sticky",
  top: "calc(50px + var(--app-safe-area-top, env(safe-area-inset-top, 0px)))",
  zIndex: 90,
  margin: "-10px -10px 0",
  padding: "10px 10px 0",
  background: "rgba(247,250,245,0.98)",
  isolation: "isolate",
};

const projectPageHeaderStyle: CSSProperties = {
  minHeight: 32,
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: 10,
  marginBottom: 2,
};

const projectPageTitleStyle: CSSProperties = {
  minWidth: 0,
  margin: 0,
  overflow: "hidden",
  color: "#243424",
  fontSize: "clamp(18px, 2vw, 21px)",
  lineHeight: 1.25,
  textAlign: "center",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};



const archiveDetailAnchorStyle: CSSProperties = {
  scrollMarginTop: 12,
};

export const archiveProjectDetailNoticeLinkStyle: CSSProperties = {
  flexShrink: 0,
  color: "#3f743b",
  fontWeight: 800,
  textDecoration: "none",
};

export { archiveProjectDetailReadOnlyNoticeStyle };
