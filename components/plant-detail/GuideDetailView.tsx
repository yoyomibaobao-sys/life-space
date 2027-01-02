"use client";

import InternalLink from "@/components/navigation/InternalLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { readMemberGuideDetail, rememberMemberGuideDetail } from "@/lib/member-guide-cache";
import type { OfflineGuideDirectoryEntry } from "@/lib/offline-guide-directory";
import { getOfflineGuideName, getOfflineGuideOverview, getOfflineGuideParameters, rememberPublicGuideCatalogRows } from "@/lib/offline-guide-directory";
import ExperienceCardListCard from "@/components/experience-card/ExperienceCardListCard";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import PlantRelatedArchives from "@/components/plant-detail/PlantRelatedArchives";
import SavedGuideStatus from "@/components/plant-detail/SavedGuideStatus";
import UiIcon from "@/components/ui/UiIcon";
import { showToast } from "@/components/Toast";
import { setGuideInterest } from "@/lib/guide-interests";
import { useGuideInterestRefresh } from "@/lib/use-guide-interest-refresh";
import {
  getArchiveCategoryIcon,
  getArchiveCategoryLabel,
} from "@/lib/archive-categories";
import { buildLoginHref } from "@/lib/auth-return";
import type {
  ExperienceCardListItem,
  ExperienceCardRow,
} from "@/lib/experience-card-types";
import { hydrateExperienceCardListItems } from "@/lib/experience-cards";
import { guideAssociationPreview } from "@/lib/guide-association-limits";
import { scanGuidePages } from "@/lib/guide-association-pages";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import type { PlantRelatedArchiveItem } from "@/lib/plant-detail-types";
import {
  getPublicGuideName,
  getPublicGuideSectionName,
  getPublicGuideSummary,
  publicGuideCopy,
  type PublicGuideEntry,
  type PublicGuideContent,
  type PublicGuideLanguage,
  type PublicGuideSection,
} from "@/lib/public-guide-library";
import { supabase } from "@/lib/supabase";
import { isMissingDatabaseFunction } from "@/lib/supabase-schema-compat";
import styles from "@/app/plant/guide/[id]/page.module.css";

type GuideTab = "guide" | "experience" | "projects";

type GuideArchiveRow = {
  id: string;
  user_id?: string | null;
  title?: string | null;
  category?: string | null;
  system_name?: string | null;
  species_id?: string | null;
  species_name_snapshot?: string | null;
  is_public?: boolean | null;
  status?: string | null;
  ended_at?: string | null;
  help_status?: string | null;
  cover_image_url?: string | null;
  cover_image_path?: string | null;
  cover_thumb_path?: string | null;
  created_at?: string | null;
};

type GuideRecordRow = {
  id: string;
  archive_id: string;
  note?: string | null;
  record_time?: string | null;
  primary_image_url?: string | null;
  visibility?: string | null;
  created_at?: string | null;
};

type GuideMediaRow = {
  record_id?: string | null;
  url?: string | null;
  storage_path?: string | null;
  thumb_path?: string | null;
};

type GuideProfileRow = {
  id: string;
  username?: string | null;
};

const RELATED_LIMIT = 24;

function uniqueRows<T extends { id: string }>(rows: T[]) {
  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}

async function hydrateGuideArchives(
  rows: GuideArchiveRow[],
  currentUserId: string | null,
): Promise<PlantRelatedArchiveItem[]> {
  if (rows.length === 0) return [];

  const archiveIds = rows.map((row) => row.id);
  const ownerIds = Array.from(
    new Set(rows.map((row) => row.user_id).filter((id): id is string => Boolean(id))),
  );
  const [{ data: recordData, error: recordError }, { data: profileData, error: profileError }] = await Promise.all([
    (supabase as any)
      .from("public_guide_record_projection")
      .select(
        "id, archive_id, note, record_time, primary_image_url, visibility, created_at",
      )
      .in("archive_id", archiveIds)
      .order("record_time", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false, nullsFirst: false }),
    ownerIds.length > 0
      ? supabase.from("public_profiles").select("id, username").in("id", ownerIds)
      : Promise.resolve({ data: [] as GuideProfileRow[], error: null }),
  ]);

  if (recordError || profileError) throw Error("Guide project details could not be read");
  const archiveById = new Map(rows.map((row) => [row.id, row]));
  const records = ((recordData || []) as GuideRecordRow[]).filter((record) => {
    const archive = archiveById.get(record.archive_id);
    return Boolean(archive?.is_public && record.visibility === "public");
  });
  const recordCountByArchive = new Map<string, number>();
  const latestRecordByArchive = new Map<string, GuideRecordRow>();

  records.forEach((record) => {
    recordCountByArchive.set(
      record.archive_id,
      (recordCountByArchive.get(record.archive_id) || 0) + 1,
    );
    if (!latestRecordByArchive.has(record.archive_id)) {
      latestRecordByArchive.set(record.archive_id, record);
    }
  });

  const latestRecordIds = Array.from(latestRecordByArchive.values()).map(
    (record) => record.id,
  );
  const { data: mediaData, error: mediaError } = latestRecordIds.length
    ? await supabase
        .from("media")
        .select("record_id, url, storage_path, thumb_path, sort_order, created_at")
        .in("record_id", latestRecordIds)
        .eq("type", "image")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
    : { data: [] as GuideMediaRow[], error: null };
  if (mediaError) throw Error("Guide project media could not be read");
  const firstMediaByRecord = new Map<string, GuideMediaRow>();
  ((mediaData || []) as GuideMediaRow[]).forEach((media) => {
    if (media.record_id && !firstMediaByRecord.has(media.record_id)) {
      firstMediaByRecord.set(media.record_id, media);
    }
  });

  const profiles = (profileData || []) as GuideProfileRow[];
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const baseItems = rows.map((row) => {
    const latestRecord = latestRecordByArchive.get(row.id);
    const latestMedia = latestRecord
      ? firstMediaByRecord.get(latestRecord.id)
      : null;

    return {
      archive_id: row.id,
      user_id: row.user_id,
      archive_title: row.title,
      system_name: row.system_name,
      species_id: row.species_id,
      species_name_snapshot: row.species_name_snapshot,
      archive_is_public: row.is_public,
      is_own_archive: Boolean(currentUserId && row.user_id === currentUserId),
      archive_status: row.status,
      ended_at: row.ended_at,
      archive_help_status: row.help_status,
      cover_image_url: row.cover_image_url,
      cover_image_path: row.cover_image_path,
      cover_thumb_path: row.cover_thumb_path,
      username: row.user_id ? profileById.get(row.user_id)?.username || null : null,
      public_record_count: recordCountByArchive.get(row.id) || 0,
      last_public_record_time: latestRecord?.record_time || null,
      last_public_record_note: latestRecord?.note || null,
      last_public_record_image_url:
        latestRecord?.primary_image_url || latestMedia?.url || null,
      last_public_record_image_path: latestMedia?.storage_path || null,
      last_public_record_thumb_path: latestMedia?.thumb_path || null,
    } satisfies PlantRelatedArchiveItem;
  });

  const displayPairs = await resolveMediaDisplayPairs(supabase, [
    ...baseItems.map((item) => ({
      url: item.cover_image_url,
      path: item.cover_image_path,
      thumb_path: item.cover_thumb_path,
    })),
    ...baseItems.map((item) => ({
      url: item.last_public_record_image_url,
      path: item.last_public_record_image_path,
      thumb_path: item.last_public_record_thumb_path,
    })),
  ]);
  const itemCount = baseItems.length;

  return baseItems.map((item, index) => ({
    ...item,
    display_cover_image_url:
      displayPairs[index]?.display_thumb_url ||
      displayPairs[index]?.display_url ||
      null,
    display_last_public_record_image_url:
      displayPairs[itemCount + index]?.display_thumb_url ||
      displayPairs[itemCount + index]?.display_url ||
      null,
  }));
}

async function loadRelatedGuideContent(
  entry: PublicGuideEntry,
  currentUserId: string | null,
  language: PublicGuideLanguage,
  fullAccess: boolean,
) {
  const archiveSelect = [
    "id",
    "user_id",
    "title",
    "category",
    "system_name",
    "species_id",
    "species_name_snapshot",
    "is_public",
    "status",
    "ended_at",
    "help_status",
    "cover_image_url",
    "cover_image_path",
    "cover_thumb_path",
    "created_at",
  ].join(", ");
  const allArchives = await scanGuidePages<GuideArchiveRow>({
    loadPage: async (from, to) => {
      const result = await supabase.from("archives").select(archiveSelect)
        .eq("category", entry.category).eq("system_name", entry.name)
        .eq("is_public", true).is("trashed_at", null)
        .order("last_record_time", { ascending: false, nullsFirst: false })
        .order("id", { ascending: true }).range(from, to);
      return { data: result.data as unknown as GuideArchiveRow[], error: result.error };
    },
  });
  const archiveRows = uniqueRows(allArchives.items);
  const relatedArchives = fullAccess ? await hydrateGuideArchives(archiveRows, currentUserId) : [];

  if (archiveRows.length === 0) {
    return { relatedArchives, experienceCards: [] as ExperienceCardListItem[], records: [] as GuideRecordRow[], hasMoreCards: false, hasMoreRecords: false };
  }
  const archiveIds = archiveRows.map((archive) => archive.id);
  const recordScan = fullAccess ? await scanGuidePages<GuideRecordRow>({
    loadPage: async (from, to) => {
      const result = await (supabase as any).from("public_guide_record_projection")
        .select("id, archive_id, note, record_time, visibility, created_at")
        .in("archive_id", archiveIds).eq("visibility", "public")
        .order("record_time", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: true }).range(from, to);
      return { data: result.data as GuideRecordRow[], error: result.error };
    },
  }) : { items: [] as GuideRecordRow[] };
  const publicRecords = recordScan.items;

  const cardScan = await scanGuidePages<{ id: string }>({
    loadPage: async (from, to) => {
      const result = await supabase.from("experience_cards").select("id")
        .in("archive_id", archiveIds).eq("status", "published")
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: true }).range(from, to);
      return { data: result.data, error: result.error };
    },
    accept: async (card) => {
      const { data, error } = await supabase.rpc("is_experience_card_public", { p_card_id: card.id });
      return !error && Boolean(Array.isArray(data) ? data[0] : data);
    },
  });
  const previews = guideAssociationPreview(cardScan.items, true);
  const publicCards: ExperienceCardRow[] = [];
  for (let i = 0; i < previews.items.length; i += RELATED_LIMIT) {
    const batch = previews.items.slice(i, i + RELATED_LIMIT).map((card) => card.id);
    const { data, error } = await supabase.from("experience_cards").select("*").in("id", batch);
    if (error) throw Error("Guide experience-card details could not be read");
    const byId = new Map(((data || []) as ExperienceCardRow[]).map((card) => [card.id, card]));
    for (const id of batch) { const card = byId.get(id); if (card) publicCards.push(card); }
  }
  const recordPreviews = guideAssociationPreview(publicRecords, fullAccess);
  return {
    relatedArchives,
    experienceCards: await hydrateExperienceCardListItems(publicCards, language),
    records: recordPreviews.items,
    hasMoreCards: previews.hasMore,
    hasMoreRecords: recordPreviews.hasMore,
  };
}

export default function GuideDetailView({ id, search = "", offline = false, offlineGuide, offlineSignedIn = false, onBack, onCreate, cacheOwnerId }: {
  id: string;
  search?: string;
  offline?: boolean;
  offlineGuide?: OfflineGuideDirectoryEntry;
  offlineSignedIn?: boolean;
  cacheOwnerId?: string | null;
  onBack?: () => void;
  onCreate?: (entry: OfflineGuideDirectoryEntry) => void;
}) {
  const searchParams = new URLSearchParams(search);
  const { language, t } = useLanguage();
  const copy = publicGuideCopy[language];
  const [entry, setEntry] = useState<PublicGuideEntry | null>(null);
  const [section, setSection] = useState<PublicGuideSection | null>(null);
  const [activeTab, setActiveTab] = useState<GuideTab>("guide");
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [savingInterest, setSavingInterest] = useState(false);
  const [hasCloudAccess, setHasCloudAccess] = useState(false);
  const [memberContent, setMemberContent] = useState<PublicGuideContent | null>(null);
  const [memberState, setMemberState] = useState<"loading" | "guest" | "ready" | "unavailable" | "offline">("loading");
  const [relatedState, setRelatedState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [retryRevision, setRetryRevision] = useState(0);
  const observedOwner = useRef<string | null | undefined>(undefined);
  const [relatedArchives, setRelatedArchives] = useState<
    PlantRelatedArchiveItem[]
  >([]);
  const [experienceCards, setExperienceCards] = useState<ExperienceCardListItem[]>([]);
  const [relatedRecords, setRelatedRecords] = useState<GuideRecordRow[]>([]);
  const [hasMoreCards, setHasMoreCards] = useState(false);
  const [hasMoreRecords, setHasMoreRecords] = useState(false);
  const [loading, setLoading] = useState(true);
  const [visibleCards, setVisibleCards] = useState(RELATED_LIMIT);
  const [visibleRecords, setVisibleRecords] = useState(RELATED_LIMIT);
  const [authRevision, setAuthRevision] = useState(0);
  useEffect(() => {
    if (typeof supabase.auth.onAuthStateChange !== "function") return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const nextOwner = session?.user.id || null;
      if (event === "INITIAL_SESSION") { observedOwner.current = nextOwner; return; }
      if (observedOwner.current === nextOwner && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) return;
      observedOwner.current = nextOwner;
      setMemberState("loading");
      setIsSignedIn(Boolean(nextOwner));
      setUserId(nextOwner);
      setSaved(false);
      setHasCloudAccess(false);
      setMemberContent(null);
      setRelatedArchives([]);
      setExperienceCards([]);
      setRelatedRecords([]);
      setAuthRevision((revision) => revision + 1);
    });
    return () => subscription.unsubscribe();
  }, []);
  useGuideInterestRefresh(offline ? null : userId, entry?.id, false, setSaved);

  useEffect(() => {
    let cancelled = false;
    let basicReady = false;

    async function load() {
      setLoading(true);
      setMemberState(offline ? "offline" : "loading");
      setRelatedState("loading");
      setEntry(null);
      setSection(null);
      setMemberContent(null);
      setHasCloudAccess(false);
      setSaved(false);
      setRelatedArchives([]);
      setExperienceCards([]);
      setRelatedRecords([]);
      setVisibleCards(RELATED_LIMIT);
      setVisibleRecords(RELATED_LIMIT);
      async function restoreCache(owner: string | null | undefined, restorePublicOverview = true) {
        if (!owner) return null;
        const result = await readMemberGuideDetail(owner,"guide",language,id);
        if (!result || cancelled) return null;
        if (restorePublicOverview) setEntry(result.row.catalog as unknown as PublicGuideEntry);
        setMemberContent(result.row.detail as unknown as PublicGuideContent);
        setHasCloudAccess(true);
        setIsSignedIn(true);
        setUserId(owner);
        setMemberState("ready");
        setLoading(false);
        basicReady = true;
        return result;
      }
      if (offline) {
        const cached = offlineGuide ? {
          id,
          category: offlineGuide.category || "other",
          name: offlineGuide.label,
          name_en: getOfflineGuideName(offlineGuide, "en"),
          source: "preset" as const,
          summary: getOfflineGuideOverview(offlineGuide, "zh"),
          summary_en: getOfflineGuideOverview(offlineGuide, "en"),
          content: { overview: getOfflineGuideOverview(offlineGuide, "zh"), parameters: getOfflineGuideParameters(offlineGuide, "zh") },
          content_en: { overview: getOfflineGuideOverview(offlineGuide, "en"), parameters: getOfflineGuideParameters(offlineGuide, "en") },
        } satisfies PublicGuideEntry : null;
        setEntry(cached);
        setSection(null);
        setIsSignedIn(offlineSignedIn);
        setUserId(null);
        setSaved(false);
        setHasCloudAccess(false);
        setMemberContent(null);
        setRelatedArchives([]);
        setExperienceCards([]);
        setRelatedRecords([]);
        setHasMoreCards(false);
        setHasMoreRecords(false);
        setLoading(false);
        await restoreCache(cacheOwnerId, !(offlineGuide && (offlineGuide.overviewZh || offlineGuide.overviewEn)));
        return;
      }
      const authPromise = supabase.auth.getUser().catch(() => ({ data: { user: null }, error: true }));
      let cacheIdentity = cacheOwnerId;
      let localDetail = cacheIdentity ? await restoreCache(cacheIdentity) : null;
      if (cancelled) return;
      const memberRequest = authPromise.then(async ({ data, error }) => {
        if (!data.user || error || cancelled) return {data:null,error:null};
        if (localDetail?.fresh && data.user.id === cacheIdentity) return {data:localDetail.row.detail,error:null};
        return await supabase.rpc("get_member_guide_content", { p_id: id, p_language: language });
      }).catch((error: unknown) => ({ data: null, error }));
      // The catalog is the single source of the overview, even with cached member text.
      const extended = await supabase.rpc("get_public_guide_catalog", { p_id: id }).maybeSingle();

      let row = extended.data as PublicGuideEntry | null;
      let error = extended.error;

      if (isMissingDatabaseFunction(error, "get_public_guide_catalog")) {
        const fallback = await supabase
          .from("guide_entries")
          .select("id, category, name, name_en, source, section_id, summary, summary_en, sort_order, is_active")
          .eq("id", id)
          .eq("is_active", true)
          .maybeSingle();
        row = fallback.data as PublicGuideEntry | null;
        error = fallback.error;
      }

      if (cancelled) return;
      if (error && localDetail) { row = localDetail.row.catalog as unknown as PublicGuideEntry; error = null; }
      setEntry(error ? null : row);
      if (!extended.error && row) rememberPublicGuideCatalogRows("guide", [row as unknown as Record<string,unknown>]);
      basicReady = Boolean(row && !error);
      setLoading(false);
      if (!error && row?.section_id) {
        void Promise.resolve(supabase
          .from("guide_sections")
          .select("id, category, slug, name, name_en, summary, summary_en, sort_order")
          .eq("id", row.section_id)
          .maybeSingle())
          .then((result) => {
            if (!cancelled && !result.error) setSection(result.data as PublicGuideSection | null);
          }).catch(() => undefined);
      }
      if (error) console.warn("load public guide detail failed:", error);

      if (cancelled) return;
      if (error || !row) { setMemberState("unavailable"); setRelatedState("unavailable"); return; }
      const authResult = await authPromise;
      if (cancelled) return;
      const user = authResult.data.user;
      if (user && !authResult.error) {
        observedOwner.current = user.id;
        if (!localDetail || cacheIdentity !== user.id) {
          cacheIdentity = user.id;
          localDetail = await restoreCache(user.id, false);
          if (cancelled) return;
        }
      }
      setIsSignedIn(Boolean(user && !authResult.error));
      setUserId(user?.id || null);
      if (!user || authResult.error) {
        setHasCloudAccess(false);
        setMemberContent(null);
        const missingSession = typeof authResult.error === "object" && authResult.error !== null &&
          "name" in authResult.error && authResult.error.name === "AuthSessionMissingError";
        setMemberState(authResult.error && !missingSession ? "unavailable" : "guest");
        if (activeTab === "guide") return;
        const related = await loadRelatedGuideContent(row, null, language, false);
        if (!cancelled) {
          setExperienceCards(related.experienceCards);
          setHasMoreCards(related.hasMoreCards);
          setRelatedState("ready");
        }
        return;
      }
      void Promise.resolve(supabase.from("user_guide_interests").select("guide_id").eq("user_id", user.id).eq("guide_id", row.id).maybeSingle())
        .then((result) => { if (!cancelled) setSaved(Boolean(result.data)); }).catch(() => undefined);
      const memberResult = await memberRequest;
      if (memberResult.error) console.warn("load member guide content failed:", memberResult.error);
      const rawFull = memberResult.error ? null : memberResult.data;
      const fullContent = rawFull && typeof rawFull === "object" && !Array.isArray(rawFull)
        && Array.isArray((rawFull as PublicGuideContent).parameters)
        && Array.isArray((rawFull as PublicGuideContent).sections)
        && Array.isArray((rawFull as PublicGuideContent).cautions)
        ? rawFull as PublicGuideContent : null;
      const usableContent = fullContent || (memberResult.error && user.id === cacheIdentity ? localDetail?.row.detail as unknown as PublicGuideContent | undefined : null);
      if (!cancelled) {
        setIsSignedIn(Boolean(user));
        setUserId(user?.id || null);
        setMemberState(usableContent ? "ready" : "unavailable");
        setHasCloudAccess(Boolean(usableContent));
        setMemberContent(usableContent || null);
        if (!authResult.error && fullContent && row && !localDetail?.fresh) void rememberMemberGuideDetail(user.id,"guide",language,{id:row.id,catalog:row,detail:fullContent});
      }

      if (!error && row && user && !cancelled && activeTab !== "guide") {
        const related = await loadRelatedGuideContent(row, user?.id || null, language, true);
        if (!cancelled) {
          setRelatedArchives(related.relatedArchives);
          setExperienceCards(related.experienceCards);
          setRelatedRecords(related.records);
          setHasMoreCards(related.hasMoreCards);
          setHasMoreRecords(related.hasMoreRecords);
          setRelatedState("ready");
        }
      }
    }

    void load().catch((cause) => {
      console.warn("load public guide detail failed:", cause);
      if (!cancelled) {
        if (!basicReady) {
          setEntry(null);
          setMemberContent(null);
          setHasCloudAccess(false);
          setSection(null);
          setRelatedArchives([]);
          setExperienceCards([]);
          setRelatedRecords([]);
          setHasMoreCards(false);
          setHasMoreRecords(false);
        }
        setLoading(false);
        setMemberState((previous) => previous === "ready" ? previous : "unavailable");
        setRelatedState("unavailable");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [language, id, offline, offlineGuide, offlineSignedIn, authRevision, retryRevision, cacheOwnerId, activeTab]);

  const cachedEntry: PublicGuideEntry | null = offlineGuide ? {
      id,
      category: offlineGuide.category || "other",
      name: offlineGuide.label,
      name_en: getOfflineGuideName(offlineGuide, "en"),
      source: "preset",
      summary: getOfflineGuideOverview(offlineGuide, "zh"),
      summary_en: getOfflineGuideOverview(offlineGuide, "en"),
    } : null;
  const displayEntry: PublicGuideEntry | null = entry || cachedEntry;
  const displaySection = offline ? null : section;
  const signedIn = offline ? offlineSignedIn : isSignedIn;
  const canReadFull = Boolean(entry) && hasCloudAccess && (!offline || Boolean(cacheOwnerId && userId === cacheOwnerId)) && (cacheOwnerId === undefined || cacheOwnerId === userId);
  const name = displayEntry ? getPublicGuideName(displayEntry, language) : copy.publicLibrary;
  const summary = displayEntry ? getPublicGuideSummary(displayEntry, language) : "";
  const content = useMemo(
    () => !entry && offlineGuide ? {
      overview: getOfflineGuideOverview(offlineGuide, language),
      parameters: getOfflineGuideParameters(offlineGuide, language),
      cycle: null,
      sections: [],
      cautions: [],
    } : displayEntry ? memberContent && canReadFull ? memberContent : {
      overview: getPublicGuideSummary(displayEntry, language),
      parameters: [], cycle: null, sections: [], cautions: [],
    } : null,
    [displayEntry, language, offlineGuide, memberContent, canReadFull],
  );
  const fallbackCategory = displayEntry?.category || searchParams.get("from") || "plant";
  const fallbackHref = `/plant?section=${encodeURIComponent(fallbackCategory)}`;
  const returnHref = `/plant/guide/${encodeURIComponent(id)}${searchParams.size ? `?${searchParams.toString()}` : ""}`;
  const rawNewProjectHref = displayEntry
    ? `/archive/new?category=${encodeURIComponent(displayEntry.category)}&system_name=${encodeURIComponent(displayEntry.name)}&returnTo=${encodeURIComponent(returnHref)}`
    : "/archive/new";
  const handleCreateProject = displayEntry && onCreate ? (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onCreate(offlineGuide || { label: displayEntry.name, category: displayEntry.category, source: "public_guide", id: displayEntry.id });
  } : undefined;
  const newProjectHref = signedIn
    ? rawNewProjectHref
    : buildLoginHref(rawNewProjectHref);

  async function saveGuide() {
    if (!userId || !displayEntry || savingInterest || saved) return;
    if (!canReadFull) {
      showToast(copy.membershipForFull);
      return;
    }
    setSavingInterest(true);
    try {
      await setGuideInterest(userId, displayEntry.id, true);
      setSaved(true);
    } catch {
      showToast(language === "en" ? "Could not update saved guides. Please try again." : "收藏更新失败，请稍后重试。");
    } finally {
      setSavingInterest(false);
    }
  }

  if (loading && !offline && !cachedEntry) {
    return (
      <>
        <MobilePageHeaderView
          className="mobile-app-grid-only"
          title={copy.publicLibrary}
          onBack={onBack || (() => window.history.back())}
          ariaLabel={t.nav.back}
        />
        <main className={styles.page}>
          <div className={styles.stateCard}>{copy.loading}</div>
        </main>
      </>
    );
  }

  if (!displayEntry || !content) {
    return (
      <>
        <MobilePageHeaderView
          className="mobile-app-grid-only"
          title={copy.publicLibrary}
          onBack={onBack || (() => window.history.back())}
          ariaLabel={t.nav.back}
        />
        <main className={styles.page}>
          <InternalLink
            href={fallbackHref}
            className={`${styles.desktopBack} mobile-app-desktop-only`}
          >
            <UiIcon name="arrow-left" size={15} /> {copy.back}
          </InternalLink>
          <div className={styles.stateCard}>{copy.notFound}</div>
        </main>
      </>
    );
  }

  const tabs: Array<{ key: GuideTab; label: string; count?: number }> = [
    { key: "guide", label: copy.overviewPractice },
    {
      key: "experience",
      label: copy.experienceCards,
      count: experienceCards.length,
    },
    {
      key: "projects",
      label: copy.relatedProjects,
      count: canReadFull ? relatedArchives.length : relatedRecords.length,
    },
  ];

  return (
    <>
      <MobilePageHeaderView
          className="mobile-app-grid-only"
        title={name}
        titleText={name}
        onBack={onBack || (() => window.history.back())}
        ariaLabel={t.nav.back}
        right={
          <InternalLink href={newProjectHref} data-shell-handled={handleCreateProject ? "true" : undefined} onClick={handleCreateProject} className={styles.mobileNewProject}>
            {copy.newProject}
          </InternalLink>
        }
      />

      <main className={styles.page}>
        <div className={`${styles.desktopTopRow} mobile-app-desktop-only`}>
          <InternalLink href={fallbackHref} className={styles.desktopBack}>
            <UiIcon name="arrow-left" size={15} /> {copy.back}
          </InternalLink>
          <InternalLink href={newProjectHref} data-shell-handled={handleCreateProject ? "true" : undefined} onClick={handleCreateProject} className={styles.desktopNewProject}>
            {copy.newProject}
          </InternalLink>
        </div>

        <article className={styles.hero}>
          <div className={styles.breadcrumbs}>
            <InternalLink href={fallbackHref} className={styles.categoryBadge}>
              <UiIcon name={getArchiveCategoryIcon(displayEntry.category)} size={15} />
              {getArchiveCategoryLabel(displayEntry.category, language)}
            </InternalLink>
            {displaySection ? (
              <>
                <UiIcon name="arrow-right" size={13} />
                <InternalLink href={`${fallbackHref}&category=${encodeURIComponent(displaySection.id)}`}>{getPublicGuideSectionName(displaySection, language)}</InternalLink>
              </>
            ) : null}
          </div>

          <div className={styles.heroTitleRow}>
            <div>
              <h1>{name}</h1>
            </div>
            {offline ? null : saved ? <SavedGuideStatus category={displayEntry.category} /> : signedIn && canReadFull ? (
              <button type="button" className={styles.saveButton} disabled={savingInterest} onClick={() => void saveGuide()}>
                {savingInterest ? t.loading : (language === "en" ? "Save guide" : "加入收藏")}
              </button>
            ) : memberState === "guest" ? (
              <InternalLink href={buildLoginHref(returnHref)} className={styles.saveButton}>{language === "en" ? "Save guide" : "加入收藏"}</InternalLink>
            ) : null}
          </div>

          {summary ? (
            <p className={styles.summary}>{summary}</p>
          ) : null}
        </article>

        <nav className={styles.detailTabs} aria-label={copy.publicLibrary}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-current={activeTab === tab.key ? "page" : undefined}
              className={activeTab === tab.key ? styles.activeDetailTab : undefined}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
              {tab.count ? ` (${tab.count})` : ""}
            </button>
          ))}
        </nav>

        {activeTab === "guide" ? (
          <>
            {canReadFull && content.parameters.length > 0 ? (
              <section className={styles.sectionCard}>
                <h2>{copy.keyParameters}</h2>
                <div className={styles.parameterGrid}>
                  {content.parameters
                    .map((item, index) => (
                      <div
                        key={index}
                        className={styles.parameterCard}
                      >
                        <span>{item.label}</span>
                        <strong>{item.value}</strong>
                        {item.note ? <small className={styles.parameterNote}>{item.note}</small> : null}
                      </div>
                    ))}
                </div>
              </section>
            ) : null}

            {!canReadFull ? (
              memberState === "loading" ? <section className={styles.stateCard}>{copy.loading}</section>
                : offline ? <section className={styles.accessNotice}>{language === "zh" ? "联网后查看完整指引" : "Connect to view the full guide"}</section>
                : memberState === "guest" ? <AccessNotice />
                : <section className={styles.stateCard}>{language === "zh" ? "指引暂未加载成功" : "Guide could not be loaded"} <button type="button" className={styles.saveButton} onClick={() => setRetryRevision((value) => value + 1)}>{language === "zh" ? "重试" : "Retry"}</button></section>
            ) : (
              <>
                {/* Preserve historical member introduction as body text until editorial review.
                    It may contain information absent from the public overview. */}
                {content.overview && content.overview !== summary ? (
                  <section className={styles.sectionCard}><p className={styles.sectionIntro}>{content.overview}</p></section>
                ) : null}
                {content.cycle ? (
                  <section className={styles.sectionCard}>
                    <div className={styles.sectionTitleRow}>
                      <h2>{copy.referenceCycle}</h2>
                      <strong>{content.cycle.total}</strong>
                    </div>
                    <div className={styles.cycleTrack}>
                      {content.cycle.stages.map((stage, index) => (
                        <div
                          key={index}
                          className={styles.cycleStage}
                        >
                          <span className={styles.cycleIndex}>{index + 1}</span>
                          <strong>{stage.label}</strong>
                          <span>{stage.duration}</span>
                          {stage.note ? <small>{stage.note}</small> : null}
                        </div>
                      ))}
                    </div>
                    {content.cycle.note ? (
                      <p className={styles.cycleNote}>{content.cycle.note}</p>
                    ) : null}
                  </section>
                ) : null}

                <div className={styles.contentSections}>
                  {content.sections.map((contentSection, sectionIndex) => (
                    <section
                      key={sectionIndex}
                      className={styles.sectionCard}
                    >
                      <h2>{contentSection.title}</h2>
                      {contentSection.intro ? (
                        <p className={styles.sectionIntro}>
                          {contentSection.intro}
                        </p>
                      ) : null}
                      <ol className={styles.guideList}>
                        {contentSection.items.map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </div>

                {content.cautions.length > 0 ? (
                  <section
                    className={`${styles.sectionCard} ${styles.cautionCard}`}
                  >
                    <h2>{copy.cautions}</h2>
                    <ul className={styles.cautionList}>
                      {content.cautions.map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {content.sources?.length ? (
                  <details className={styles.references}>
                    <summary>{language === "en" ? "References and further reading" : "参考资料与延伸阅读"}</summary>
                    <ul>
                      {content.sources.map((source, index) => (
                        <li key={index}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </>
            )}
          </>
        ) : activeTab === "experience" ? (
          offline ? <div className={styles.stateCard}>{language === "zh" ? "联网后查看经验卡" : "Connect to view experience cards"}</div> : (
            <>
              {experienceCards.length ? <section className={styles.relatedList}>
                {experienceCards.slice(0, visibleCards).map((card) => <ExperienceCardListCard
                  key={card.id} item={card} dateValue={card.published_at} showAuthor />)}
              </section> : <div className={styles.stateCard}>{relatedState === "loading" ? copy.loading : relatedState === "unavailable" ? (language === "zh" ? "暂未加载成功，请重试" : "Unable to load; try again") : copy.noExperienceCards}{relatedState === "unavailable" ? <button type="button" className={styles.saveButton} onClick={() => setRetryRevision((value) => value + 1)}>{language === "zh" ? "重试" : "Retry"}</button> : null}</div>}
              {experienceCards.length > visibleCards ? <button type="button" className={styles.saveButton}
                onClick={() => setVisibleCards((n) => n + RELATED_LIMIT)}>{language === "zh" ? "加载更多经验卡" : "Load more experience cards"}</button> : null}
            </>
          )
        ) : offline ? (
          <div className={styles.stateCard}>{language === "zh" ? "联网后查看种植记录" : "Connect to view related records"}</div>
        ) : (
          <>
            {!canReadFull && (relatedRecords.length ? <section className={styles.relatedList}>
              {relatedRecords.map((record) => (
                <InternalLink key={record.id} href={`/archive/${record.archive_id}?mode=viewer`}
                  className={styles.sectionCard} style={{display:"grid",gap:6,color:"inherit",textDecoration:"none"}}>
                  <strong>{record.note?.trim() || (language === "zh" ? "查看公开种植记录" : "View public growing record")}</strong>
                  <small>{(record.record_time || record.created_at || "").slice(0,10).replaceAll("-", "/")}</small>
                </InternalLink>
              ))}
            </section> : <div className={styles.stateCard}>{relatedState === "loading" ? copy.loading : relatedState === "unavailable" ? (language === "zh" ? "暂未加载成功，请重试" : "Unable to load; try again") : (language === "zh" ? "暂无关联的公开种植记录" : "No related public growing records")}{relatedState === "unavailable" ? <button type="button" className={styles.saveButton} onClick={() => setRetryRevision((value) => value + 1)}>{language === "zh" ? "重试" : "Retry"}</button> : null}</div>)}
            {hasMoreRecords && !canReadFull ? <AccessNotice /> : null}
            {canReadFull && (relatedArchives.length ? <PlantRelatedArchives archives={relatedArchives.slice(0,visibleRecords)} /> : <div className={styles.stateCard}>{relatedState === "loading" ? copy.loading : language === "zh" ? "暂无关联项目" : "No related projects"}</div>)}
            {canReadFull && relatedArchives.length > visibleRecords ? <button type="button" className={styles.saveButton}
              onClick={() => setVisibleRecords((n) => n + RELATED_LIMIT)}>{language === "zh" ? "加载更多种植记录" : "Load more growing records"}</button> : null}
          </>
        )}

      </main>
    </>
  );
}

function AccessNotice() {
  const { language } = useLanguage();
  const copy = publicGuideCopy[language];

  return (
    <section className={styles.accessNotice}>
      {copy.membershipForFull}
    </section>
  );
}
