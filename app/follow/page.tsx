"use client";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";
import { warmThumbnails, firstScreen, previewExperienceCards } from "@/lib/android-first-screen";
import PublicVideoCardGallery from "@/components/video-card/PublicVideoCardGallery";
import { listenForRefresh } from "@/lib/android-list-refresh";
import { followedVideoHead } from "@/lib/android-personal-previews";
import { loadFollowedVideoCards, type VideoCardListItem } from "@/lib/video-cards";

import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import InternalLink, { useInternalNavigate } from "@/components/navigation/InternalLink";
import { supabase } from "@/lib/supabase";
import { useAndroidConnectivity } from "@/lib/android-connectivity";
import { PUBLIC_PROFILE_SELECT } from "@/lib/domain-types";
import { showToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import PublicExperienceGallery from "@/components/experience-card/PublicExperienceGallery";
import { AppCardContext, compactCategory } from "@/components/ui/AppCardContext";
import { endedProjectDays } from "@/lib/archive-detail-utils";
import { HelpButton, HelpMark, useResolvedProjects, useWeb, WebCollectionControls } from "@/components/ui/WebCards";
import FollowProjectTile from "@/components/follow/FollowProjectTile";
import feed from "@/components/discover/DiscoverProjectFeed.module.css";
import CompactActivityTime from "@/components/ui/CompactActivityTime";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import UiIcon, { type UiIconName } from "@/components/ui/UiIcon";
import {
  getArchiveCategoryIcon,
  getArchiveCategoryLabel,
} from "@/lib/archive-categories";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { buildLoginHref, getCurrentInternalPath } from "@/lib/auth-return";
import MobileContentTopBar from "@/components/mobile/MobileContentTopBar";
import MobileSearchField from "@/components/search/MobileSearchField";
import MobileNetworkUnavailableState from "@/components/mobile/MobileNetworkUnavailableState";
import { fetchFollowedPublicProjects } from "@/lib/followed-public-project-feed";
import { hydrateExperienceCardListItems } from "@/lib/experience-cards";
import type {
  ExperienceCardListItem,
  ExperienceCardRow,
} from "@/lib/experience-card-types";
import type {
  DiscoveryProjectCursor,
  DiscoveryProjectFeedItem,
} from "@/lib/discover-project-types";
import ProjectSummaryCard from "@/components/project/ProjectSummaryCard";
import { rememberMobileRouteSource } from "@/lib/mobile-navigation";
import { FollowedCategoryAssignmentMenu, FollowedCategoryControls } from "@/components/follow/FollowedCategoryControls";
import {
  assignFollowedContentCategory,
  followedContentCategoryKey,
  loadFollowedContentCategories,
  type FollowedContentCategory,
  type FollowedContentCategoryScope,
} from "@/lib/followed-content-categories";

type TabKey = "projects" | "experience" | "users";
type FollowSearchScope = "projects" | "experience" | "videos" | "users";
type ProjectStatusFilter = "all" | "open" | "resolved" | "ended";

type ArchiveFollowRow = {
  archive_id: string;
  created_at: string;
};

type UserFollowRow = {
  following_id: string;
  created_at: string;
};

type ArchiveRow = {
  id: string;
  user_id: string;
  title: string;
  category: string | null;
  system_name: string | null;
  species_name_snapshot: string | null;
  group_tag_id: string | null;
  sub_tag_id: string | null;
  created_at: string | null;
  status: string | null;
  ended_at: string | null;
  help_status: string | null;
  record_count: number | null;
  last_record_time: string | null;
  view_count: number | null;
  cover_image_url?: string | null;
  cover_image_path?: string | null;
  cover_thumb_path?: string | null;
};

type RecordRow = {
  id: string;
  archive_id: string;
  note: string | null;
  record_time: string | null;
  primary_image_url: string | null;
};

type MediaRow = {
  record_id: string | null;
  url: string | null;
  thumb_url: string | null;
  storage_path: string | null;
  thumb_path: string | null;
};

type ProfileRow = {
  id: string;
  username: string | null;
  avatar_url: string | null;
  country_name?: string | null;
  region_name?: string | null;
  city_name?: string | null;
};

type SubTagRow = {
  id: string;
  name: string | null;
};

type GroupTagRow = {
  id: string;
  name: string | null;
};

type FollowProjectCard = {
  id: string;
  title: string;
  displaySystemName: string;
  ownerId: string;
  ownerName: string;
  ownerRegion: string;
  ownerAvatarUrl: string | null;
  categoryLabel: string;
  categoryIcon: UiIconName;
  subTagName: string;
  groupTagName: string;
  latestNote: string;
  latestRecordTime: string | null;
  recordCount: number;
  durationDays: number | null;
  followerCount: number;
  statusLabel: string;
  ended?: boolean;
  statusKind: "help" | "resolved" | "ended" | "normal";
  coverUrl: string | null;
  thumbnailUrl?: string | null;
  followedAt: string | null;
};

type FollowUserCard = {
  id: string;
  username: string;
  avatarUrl: string | null;
  latestRecordTime: string | null;
  publicArchiveCount: number;
  recentArchiveTitles: string[];
  followedAt: string | null;
  publicArchives: FollowProjectCard[];
};

export default function FollowPage() {
  const { guestActions, cacheOwner, visible = true, prepare = false, onReconnect } = useShellPageOptions();
  const shellNavigate = useInternalNavigate();
  const navigate = (href: string) => { if (!shellNavigate?.(href)) window.location.assign(href); };
  const { language, t } = useLanguage();
  const cache = firstScreen(cacheOwner, language, "following");
  const resourceCache = firstScreen(cacheOwner, language, "following-experience");
  const videoCache = firstScreen(cacheOwner, language, "following-videos");
  const [preview] = useState(() => cache.read<{projects: FollowProjectCard[]; users: FollowUserCard[]; categories: FollowedContentCategory[]; assignments: Record<string,string>}>());
  const [savedPreview] = useState(() => resourceCache.read<ExperienceCardListItem[]>());
  const followT = t.follow;
  const recordsLabel = shellNavigate ? followT.records : language === "zh" ? "关注的记录" : "Followed records";
  const experienceLabel = shellNavigate ? (language === "zh" ? "资源" : "Resources") : language === "zh" ? "关注的资源" : "Followed resources";
  const usersLabel = language === "zh" ? "关注的用户" : "Followed users";
  const [resourceKind, setResourceKind] = useState<"experience" | "videos">("experience");
  const [videos, setVideos] = useState<{ user: string; items: VideoCardListItem[]; error?: boolean } | null>(() => videoCache.read<{user:string;items:VideoCardListItem[]}>() ?? null);
  const [loading, setLoading] = useState(!preview);
  const [currentUserId, setCurrentUserId] = useState<string | null>(cacheOwner ?? null);
  const [tab, setTab] = useState<TabKey>(() => getInitialTabFromUrl());
  const [keyword, setKeyword] = useState("");
  const [webSearchDrafts, setWebSearchDrafts] = useState<Record<FollowSearchScope, string>>({
    projects: "",
    experience: "",
    videos: "",
    users: "",
  });
  const [webSubmittedSearches, setWebSubmittedSearches] = useState<Record<FollowSearchScope, string>>({
    projects: "",
    experience: "",
    videos: "",
    users: "",
  });
  const web = useWeb();
  const app = useContext(AppCardContext);
  const [projectStatus, setProjectStatus] = useState<ProjectStatusFilter>("all");
  const [projectCards, setProjectCards] = useState<FollowProjectCard[]>(preview?.projects ?? []);
  const [userCards, setUserCards] = useState<FollowUserCard[]>(preview?.users ?? []);
  const [savedExperienceCards, setSavedExperienceCards] = useState<ExperienceCardListItem[]>(savedPreview ?? []);
  const [followedCategories, setFollowedCategories] = useState<FollowedContentCategory[]>(preview?.categories ?? []);
  const [followedCategoryAssignments, setFollowedCategoryAssignments] = useState<Record<string, string>>(preview?.assignments ?? {});
  const [selectedRecordCategoryId, setSelectedRecordCategoryId] = useState("all");
  const [selectedExperienceCategoryId, setSelectedExperienceCategoryId] = useState("all");
  const [selectedVideoCategoryId, setSelectedVideoCategoryId] = useState("all");
  const [projectLoadError, setProjectLoadError] = useState(false);
  const [userProjectsError, setUserProjectsError] = useState(false);
  const [experiencePending, setExperiencePending] = useState(false);
  const [experienceLoadError, setExperienceLoadError] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const [selectedUserId, setSelectedUserId] = useState<string>("all");
  const [readUpdates, setReadUpdates] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(localStorage.getItem("lifespace-follow-read") || "{}");
    } catch {
      return {};
    }
  });
  const [projectConfirmId, setProjectConfirmId] = useState<string | null>(null);
  const [userConfirmId, setUserConfirmId] = useState<string | null>(null);
  const [projectSubmitting, setProjectSubmitting] = useState(false);
  const [userSubmitting, setUserSubmitting] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const online = useAndroidConnectivity();
  const activeTab = tab;
  const searchScope: FollowSearchScope = activeTab === "projects"
    ? "projects"
    : activeTab === "users"
      ? "users"
      : resourceKind === "videos" ? "videos" : "experience";
  const activeSearchKeyword = web ? webSubmittedSearches[searchScope] : keyword;
  const activeSearchDraft = web ? webSearchDrafts[searchScope] : keyword;
  const searchPlaceholder = activeTab === "projects"
    ? followT.search_projects
    : activeTab === "experience"
      ? resourceKind === "videos" ? (language === "zh" ? "搜索视频" : "Search videos") : followT.search_experience_cards
      : followT.search_users;
  const [expanded, setExpanded] = useState(false);
  const visited = useRef(false);
  const bounded = prepare && !expanded;
  const enabled = visible || prepare;
  useEffect(() => {
    if (!visible || !prepare) return;
    if (visited.current) { setExpanded(true); setLoadVersion(value=>value+1); }
    visited.current = true;
    const expand = () => setExpanded(true);
    window.addEventListener("scroll", expand, {passive:true, once:true});
    return () => window.removeEventListener("scroll", expand);
  }, [visible, prepare]);
  useEffect(() => {
    if (prepare && visible && (activeSearchKeyword || selectedUserId !== "all" || selectedRecordCategoryId !== "all" || selectedExperienceCategoryId !== "all" || projectStatus !== "all")) setExpanded(true);
  }, [prepare,visible,activeSearchKeyword,selectedUserId,selectedRecordCategoryId,selectedExperienceCategoryId,projectStatus]);
  useEffect(() => {
    if (!visible || !currentUserId || !online || tab !== "experience" || resourceKind !== "videos") return;
    let active = true;
    const readVideos = async () => {
      if (cacheOwner !== currentUserId) return loadFollowedVideoCards(currentUserId);
      const head = await followedVideoHead(currentUserId,language) ?? [];
      if (active) setVideos({user:currentUserId,items:head});
      return head.length < 8 ? head : [...head,...await loadFollowedVideoCards(currentUserId,8)];
    };
    const refreshVideos = () => readVideos().then(items => {
      if (active) { setVideos({user: currentUserId, items}); videoCache.save({user: currentUserId, items: items.slice(0,24)}); }
    }).catch(() => { if (active) setVideos({user: currentUserId, items: [], error: true}); });
    void refreshVideos();
    const stop = shellNavigate ? listenForRefresh("following", refreshVideos) : undefined;
    return () => { active = false; stop?.(); };
  }, [currentUserId, online, resourceKind, tab, visible]);
  const [userMenuTargetId, setUserMenuTargetId] = useState<string | null>(null);
  const [pinnedUserIds, setPinnedUserIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const value = JSON.parse(localStorage.getItem("lifespace-follow-pinned") || "[]");
      return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
    } catch {
      return [];
    }
  });
  const userLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userLongPressedIdRef = useRef<string | null>(null);

  useEffect(() => {
    function updateViewportMode() {
      setIsMobileViewport(window.innerWidth < 760);
    }

    updateViewportMode();
    window.addEventListener("resize", updateViewportMode);

    return () => window.removeEventListener("resize", updateViewportMode);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!enabled) return;
      setLoading(!preview && !cache.read());
      setProjectLoadError(false);
      setUserProjectsError(false);
      setExperienceLoadError(false);

      if (!online) {
        setProjectCards([]);
        setSavedExperienceCards([]);
        setUserCards([]);
        setVideos(null);
        setLoading(false);
        setExperiencePending(false);
        return;
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (cancelled) return;

      if (!user) {
        setCurrentUserId(null);
        setProjectCards([]);
        setUserCards([]);
        setSavedExperienceCards([]);
        setFollowedCategories([]);
        setFollowedCategoryAssignments({});
        setSelectedRecordCategoryId("all");
        setSelectedExperienceCategoryId("all");
        setSelectedVideoCategoryId("all");
        setLoading(false);
        // The Android shell owns its signed-out Follow state and login entry.
        // Standalone web keeps the existing login redirect.
        if (!shellNavigate) navigate(buildLoginHref(getCurrentInternalPath()));
        return;
      }

      setCurrentUserId(user.id);

      const followedCategoriesPromise = loadFollowedContentCategories(user.id).catch((error) => {
        console.error("load followed content categories error:", error);
        return { categories: [] as FollowedContentCategory[], assignments: {} as Record<string, string> };
      });

      const boundedQuery = <T extends { limit(n:number): unknown }>(query:T): T => bounded ? query.limit(8) as T : query;
      const [archiveFollowsResult, userFollowsResult, bookmarksResult, followedCategoriesState] = await Promise.all([
        boundedQuery(supabase
          .from("archive_follows")
          .select("archive_id, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })),
        boundedQuery(supabase
          .from("follows")
          .select("following_id, created_at")
          .eq("follower_id", user.id)
          .order("created_at", { ascending: false })),
        boundedQuery(supabase
          .from("experience_card_bookmarks")
          .select("card_id, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })),
        followedCategoriesPromise,
      ]);

      if (archiveFollowsResult.error) {
        console.error("load followed projects error:", archiveFollowsResult.error);
        setProjectLoadError(true);
      }
      if (userFollowsResult.error) {
        console.error("load followed users error:", userFollowsResult.error);
        setUserProjectsError(true);
      }
      if (bookmarksResult.error) {
        console.error("load saved experience cards error:", bookmarksResult.error);
        setExperienceLoadError(true);
      }

      const archiveFollowRows = (archiveFollowsResult.data || []) as ArchiveFollowRow[];
      const userFollowRows = (userFollowsResult.data || []) as UserFollowRow[];
      const bookmarkedIds = unique(
        (bookmarksResult.data || [])
          .map((item) => String(item.card_id || ""))
          .filter(Boolean)
      );

      const archiveIds = unique(archiveFollowRows.map((item) => item.archive_id).filter(Boolean));
      const followedUserIds = unique(
        userFollowRows.map((item) => item.following_id).filter(Boolean)
      );

      const archivesPromise = archiveIds.length
        ? supabase
            .from("archives")
            .select(
              "id, user_id, title, category, system_name, species_name_snapshot, group_tag_id, sub_tag_id, created_at, status, ended_at, help_status, record_count, last_record_time, view_count, cover_image_url, cover_image_path, cover_thumb_path"
            )
            .in("id", archiveIds)
            .eq("is_public", true)
        : Promise.resolve({ data: [] as ArchiveRow[], error: null });

      const followedUsersProjectsPromise = followedUserIds.length
        ? bounded ? fetchFollowedPublicProjects({cursor:null,limit:8}) : fetchAllFollowedPublicProjects()
        : Promise.resolve({ items: [] as DiscoveryProjectFeedItem[], error: null });

      const recordsPromise = archiveIds.length
        ? supabase
            .from("records")
            .select("id, archive_id, note, record_time, primary_image_url")
            .in("archive_id", archiveIds)
            .order("record_time", { ascending: false })
        : Promise.resolve({ data: [] as RecordRow[], error: null });

      const savedCardsPromise = bookmarkedIds.length
        ? supabase
            .from("experience_cards")
            .select("*")
            .in("id", bookmarkedIds)
            .eq("status", "published")
        : Promise.resolve({ data: [] as ExperienceCardRow[], error: null });

      const followerCountsPromise = archiveIds.length
        ? supabase.from("archive_follower_counts").select("archive_id,follower_count").in("archive_id", archiveIds)
        : Promise.resolve({ data: [] as { archive_id: string; follower_count: number }[], error: null });

      const [
        archivesResult,
        followedUsersProjectsResult,
        recordsResult,
        savedCardsResult,
        followerCountsResult,
      ] =
        await Promise.all([
          archivesPromise,
          followedUsersProjectsPromise,
          recordsPromise,
          savedCardsPromise,
          followerCountsPromise,
        ]);

      if (cacheOwner && [archiveFollowsResult,userFollowsResult,bookmarksResult,archivesResult,followedUsersProjectsResult,recordsResult,savedCardsResult].some(result=>result.error)) { setProjectLoadError(true); setLoading(false); return; }
      const archives = (archivesResult.data || []) as ArchiveRow[];
      const followedUsersProjects = followedUsersProjectsResult.items;
      const records = (recordsResult.data || []) as RecordRow[];
      const followerCountMap = new Map<string, number>();
      (followerCountsResult.data || []).forEach((row) => {
        const archiveId = String(row.archive_id || "");
        if (!archiveId) return;
        followerCountMap.set(archiveId, Number(row.follower_count));
      });

      if (savedCardsResult.error) {
        console.error("load saved experience card details error:", savedCardsResult.error);
        setExperienceLoadError(true);
      }

      if (archivesResult.error || recordsResult.error) {
        console.error("load followed project details error:", {
          archives: archivesResult.error,
          records: recordsResult.error,
        });
        setProjectLoadError(true);
      }

      if (followedUsersProjectsResult.error) {
        console.error("load followed users' public projects error:", followedUsersProjectsResult.error);
        setUserProjectsError(true);
      }

      const profileIds = unique([
        ...archives.map((item) => item.user_id),
        ...followedUserIds,
      ]);
      const subTagIds = unique(archives.map((item) => item.sub_tag_id).filter(Boolean)) as string[];
      const groupTagIds = unique(archives.map((item) => item.group_tag_id).filter(Boolean)) as string[];

      const [profilesResult, subTagsResult, groupTagsResult] = await Promise.all([
        profileIds.length
          ? supabase.from("public_profiles").select(PUBLIC_PROFILE_SELECT).in("id", profileIds)
          : Promise.resolve({ data: [] as ProfileRow[], error: null }),
        subTagIds.length
          ? supabase.from("sub_tags").select("id, name").in("id", subTagIds)
          : Promise.resolve({ data: [] as SubTagRow[], error: null }),
        groupTagIds.length
          ? supabase.from("group_tags").select("id, name").in("id", groupTagIds)
          : Promise.resolve({ data: [] as GroupTagRow[], error: null }),
      ]);

      const profiles = (profilesResult.data || []) as ProfileRow[];
      const subTags = (subTagsResult.data || []) as SubTagRow[];
      const groupTags = (groupTagsResult.data || []) as GroupTagRow[];

      const profileMap = new Map(profiles.map((item) => [item.id, item]));
      const subTagMap = new Map(subTags.map((item) => [item.id, item.name || ""]));
      const groupTagMap = new Map(groupTags.map((item) => [item.id, item.name || ""]));

      const latestRecordMap = new Map<string, RecordRow>();
      records.forEach((record) => {
        if (!record.archive_id) return;
        if (!latestRecordMap.has(record.archive_id)) {
          latestRecordMap.set(record.archive_id, record);
        }
      });

      const latestRecordIds = Array.from(latestRecordMap.values()).map(
        (record) => record.id
      );
      const latestMediaMap = new Map<string, MediaRow>();

      if (latestRecordIds.length > 0) {
        const { data: mediaRows, error: mediaError } = await supabase
          .from("media")
          .select("record_id, url, thumb_url, storage_path, thumb_path, sort_order, created_at")
          .in("record_id", latestRecordIds)
          .eq("type", "image")
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true });

        if (mediaError) {
          console.error("load followed project media error:", mediaError);
        } else {
          ((mediaRows || []) as MediaRow[]).forEach((media) => {
            if (!media.record_id || latestMediaMap.has(media.record_id)) return;
            latestMediaMap.set(media.record_id, media);
          });
        }
      }

      const projectCoverPairs = await resolveMediaDisplayPairs(
        supabase,
        archives.map((archive) => {
          const latestRecord = latestRecordMap.get(archive.id);
          const latestMedia = latestRecord
            ? latestMediaMap.get(latestRecord.id)
            : null;

          if (!cacheOwner && (archive.cover_image_path || archive.cover_image_url)) {
            return {
              url: archive.cover_image_url,
              path: archive.cover_image_path,
              thumb_path: archive.cover_thumb_path,
            };
          }

          return (
            latestMedia || {
              url: latestRecord?.primary_image_url || null,
            }
          );
        })
      );

      const nextProjectCards = archives
        .map((archive, index) => {
          const latestRecord = latestRecordMap.get(archive.id);
          const profile = profileMap.get(archive.user_id);
          const systemName =
            archive.system_name || archive.species_name_snapshot || followT.not_provided;
          const endBase = archive.ended_at || archive.last_record_time || new Date().toISOString();

          return {
            id: archive.id,
            title: archive.title || followT.untitled_project,
            displaySystemName: systemName,
            ownerId: archive.user_id,
            ownerName: profile?.username || followT.username_not_set,
            ownerRegion: formatProfileRegion(profile),
            ownerAvatarUrl: profile?.avatar_url || null,
            categoryLabel: getArchiveCategoryLabel(archive.category, language),
            categoryIcon: getArchiveCategoryIcon(archive.category),
            subTagName: archive.sub_tag_id ? subTagMap.get(archive.sub_tag_id) || "" : "",
            groupTagName: archive.group_tag_id
              ? groupTagMap.get(archive.group_tag_id) || ""
              : "",
            latestNote: latestRecord?.note?.trim() || "",
            latestRecordTime: latestRecord?.record_time || archive.last_record_time || null,
            recordCount: Number(archive.record_count || 0),
            durationDays: app && archive.status === "ended"
              ? endedProjectDays(archive.created_at, latestRecord?.record_time ? [{ record_time: latestRecord.record_time }] : [])
              : getDurationDays(archive.created_at, endBase),
            followerCount: followerCountMap.get(archive.id) || 0,
            statusLabel: getProjectStatusLabel(archive.help_status, archive.status, followT),
            ended: archive.status === "ended",
            statusKind: getProjectStatusKind(archive.help_status, archive.status),
            thumbnailUrl: projectCoverPairs[index]?.display_thumb_url !== projectCoverPairs[index]?.display_url ? projectCoverPairs[index]?.display_thumb_url : null,
            coverUrl:
              projectCoverPairs[index]?.display_thumb_url ||
              projectCoverPairs[index]?.display_url ||
              null,
            followedAt: archiveFollowRows.find((row) => row.archive_id === archive.id)?.created_at || null,
          } satisfies FollowProjectCard;
        })
        .sort(byRecentProject);

      const publicArchiveMap = new Map<string, FollowProjectCard[]>();
      followedUsersProjects.forEach((project) => {
        if (!project.owner_user_id) return;
        if (!publicArchiveMap.has(project.owner_user_id)) {
          publicArchiveMap.set(project.owner_user_id, []);
        }
        const profile = profileMap.get(project.owner_user_id);
        const statusKind = project.has_public_help
          ? "help"
          : project.archive_ended_at
            ? "ended"
            : "normal";
        publicArchiveMap.get(project.owner_user_id)?.push({
          id: project.archive_id,
          title: project.archive_title || followT.untitled_project,
          displaySystemName: project.system_name || project.species_name_snapshot || followT.not_provided,
          ownerId: project.owner_user_id,
          ownerName: project.profile_display_name || profile?.username || followT.username_not_set,
          ownerRegion:
            project.profile_city ||
            project.profile_region_name ||
            project.profile_country ||
            formatProfileRegion(profile),
          ownerAvatarUrl: project.profile_avatar_url || profile?.avatar_url || null,
          categoryLabel: getArchiveCategoryLabel(project.category, language),
          categoryIcon: getArchiveCategoryIcon(project.category),
          subTagName: "",
          groupTagName: "",
          latestNote: project.latest_public_record_note?.trim() || "",
          latestRecordTime: project.latest_public_record_time || project.public_activity_at || null,
          recordCount: Number(project.public_record_count || 0),
          durationDays: getDurationDays(
            project.archive_created_at,
            project.archive_ended_at || project.public_activity_at
          ),
          followerCount: Number(project.follower_count || 0),
          ended: Boolean(project.archive_ended_at),
          statusLabel:
            statusKind === "help"
              ? followT.status_open
              : statusKind === "ended"
                ? followT.status_ended
                : followT.status_ongoing,
          statusKind,
          thumbnailUrl: project.thumbnail_url,
          coverUrl: project.display_image_url || null,
          followedAt: null,
        });
      });

      const nextUserCards = followedUserIds
        .map((followedId) => {
          const profile = profileMap.get(followedId);
          const archivesOfUser = (publicArchiveMap.get(followedId) || []).sort(
            (a, b) => getTimeValue(b.latestRecordTime) - getTimeValue(a.latestRecordTime)
          );
          const followedAt = userFollowRows.find((row) => row.following_id === followedId)?.created_at || null;

          return {
            id: followedId,
            username: profile?.username || followT.username_not_set,
            avatarUrl: profile?.avatar_url || null,
            latestRecordTime: archivesOfUser[0]?.latestRecordTime || null,
            publicArchiveCount: archivesOfUser.length,
            recentArchiveTitles: archivesOfUser.slice(0, 3).map((item) => item.title),
            followedAt,
            publicArchives: archivesOfUser,
          } satisfies FollowUserCard;
        })
        .sort((a, b) => getTimeValue(b.followedAt) - getTimeValue(a.followedAt));

      if (cancelled) return;
      if (cacheOwner === user.id && !archiveFollowsResult.error && !userFollowsResult.error) cache.save({projects: nextProjectCards.slice(0,24).map(card => ({...card, coverUrl: card.thumbnailUrl ?? null})), users: nextUserCards.slice(0,24).map(user => ({...user, publicArchives: user.publicArchives.slice(0,24).map(card => ({...card, coverUrl: card.thumbnailUrl ?? null}))})), categories: followedCategoriesState.categories, assignments: followedCategoriesState.assignments});
      if (cacheOwner) warmThumbnails(nextProjectCards.map(card=>card.thumbnailUrl));
      setProjectCards(nextProjectCards);
      setUserCards(nextUserCards);
      setFollowedCategories(followedCategoriesState.categories);
      setFollowedCategoryAssignments(followedCategoriesState.assignments);
      setLoading(false);
      setExperiencePending(!savedPreview && !resourceCache.read());
      const savedRows = (savedCardsResult.data || []) as ExperienceCardRow[];
      const savedPublicStates = await Promise.all(
        savedRows.map(async (row) => {
          const { data, error } = await supabase.rpc("is_experience_card_public", {
            p_card_id: row.id,
          });
          if (error) {
            console.error("check saved experience card visibility error:", error);
            return false;
          }
          return Boolean(Array.isArray(data) ? data[0] : data);
        })
      );
      const hydratedSavedCards = await hydrateExperienceCardListItems(
        savedRows.filter((_row, index) => savedPublicStates[index]),
        language
      );
      const savedCardById = new Map(hydratedSavedCards.map((item) => [item.id, item]));

      if (cancelled) return;
      setExperiencePending(false);
      const orderedSavedCards = bookmarkedIds
          .map((cardId) => savedCardById.get(cardId))
          .filter((item): item is ExperienceCardListItem => Boolean(item));
      if (cacheOwner) warmThumbnails(orderedSavedCards.map(card=>card.thumbnailUrl));
      setSavedExperienceCards(orderedSavedCards);
      if (cacheOwner === user.id && !bookmarksResult.error && !savedCardsResult.error) resourceCache.save(previewExperienceCards(orderedSavedCards));
      setFollowedCategories(followedCategoriesState.categories);
      setFollowedCategoryAssignments(followedCategoriesState.assignments);
      setLoading(false);
    }

    void load().catch(() => { if (!cancelled) { setLoading(false); setExperiencePending(false); setExperienceLoadError(true); } });
    const stop = enabled && shellNavigate ? listenForRefresh("following", load) : undefined;
    return () => { cancelled = true; stop?.(); };
  }, [followT, language, loadVersion, online, shellNavigate, enabled, bounded]);

  const filteredProjectCards = useMemo(() => {
    const search = activeSearchKeyword.trim().toLowerCase();

    return projectCards.filter((item) => {
      const assignedCategoryId = followedCategoryAssignments[followedContentCategoryKey("records", item.id)];
      const matchCategory = selectedRecordCategoryId === "all" || assignedCategoryId === selectedRecordCategoryId;
      const matchKeyword = !search
        ? true
        : [
            item.title,
            item.displaySystemName,
            item.ownerName,
            item.categoryLabel,
            item.subTagName,
            item.groupTagName,
            item.latestNote,
          ]
            .join(" ")
            .toLowerCase()
            .includes(search);

      if (!matchKeyword || !matchCategory) return false;
      if (projectStatus === "all") return true;
      if (projectStatus === "open") return item.statusKind === "help";
      if (projectStatus === "resolved") return item.statusKind === "resolved";
      if (projectStatus === "ended") return item.statusKind === "ended" || (web && item.ended);
      return true;
    });
  }, [followedCategoryAssignments, activeSearchKeyword, projectCards, projectStatus, selectedRecordCategoryId]);

  const filteredUserCards = useMemo(() => {
    const search = activeSearchKeyword.trim().toLowerCase();
    const pinned = new Set(pinnedUserIds);
    return userCards
      .filter((item) => {
        if (!search) return true;
        return [item.username, ...item.recentArchiveTitles]
          .join(" ")
          .toLowerCase()
          .includes(search);
      })
      .sort((a, b) => {
        const pinDifference = Number(pinned.has(b.id)) - Number(pinned.has(a.id));
        if (pinDifference) return pinDifference;
        return getTimeValue(b.followedAt) - getTimeValue(a.followedAt);
      });
  }, [activeSearchKeyword, pinnedUserIds, userCards]);

  const filteredExperienceCards = useMemo(() => {
    const search = activeSearchKeyword.trim().toLowerCase();
    return savedExperienceCards.filter((item) => {
      const assignedCategoryId = followedCategoryAssignments[followedContentCategoryKey("experience_cards", item.id)];
      if (selectedExperienceCategoryId !== "all" && assignedCategoryId !== selectedExperienceCategoryId) return false;
      if (!search) return true;
      return [item.title, item.archiveTitle, item.authorName, item.authorRegion]
        .filter(Boolean).join(" ").toLowerCase().includes(search);
    });
  }, [followedCategoryAssignments, activeSearchKeyword, savedExperienceCards, selectedExperienceCategoryId]);

  const selectedUserProjects = useMemo(() => {
    const users = selectedUserId === "all"
      ? filteredUserCards
      : filteredUserCards.filter((item) => item.id === selectedUserId);
    return users.flatMap((item) => item.publicArchives).sort(byRecentProject);
  }, [filteredUserCards, selectedUserId]);

  const resolvedUserProjects = useResolvedProjects(activeTab === "users" ? selectedUserProjects.map(item => ({
    archive_id:item.id, has_public_help:item.statusKind === "help",
  })) : []);

  function hasUnread(key: string, updatedAt: string | null, followedAt: string | null) {
    if (!updatedAt) return false;
    const baseline = readUpdates[key] || followedAt;
    return Boolean(baseline && getTimeValue(updatedAt) > getTimeValue(baseline));
  }

  function markRead(key: string, updatedAt: string | null) {
    if (!updatedAt) return;
    setReadUpdates((current) => {
      const next = { ...current, [key]: updatedAt };
      localStorage.setItem("lifespace-follow-read", JSON.stringify(next));
      return next;
    });
  }

  // Native scrolling handles touch. Capture the mouse only after a horizontal drag.
  const railDrag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const railEvents: React.HTMLAttributes<HTMLDivElement> = {
    onKeyDown: event => {
      if (shellNavigate || isMobileViewport || event.altKey || event.metaKey || event.ctrlKey) return;
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const index = buttons.findIndex(button => button === event.target);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : index + (event.key === "ArrowRight" ? 1 : -1);
      const target = buttons[next];
      if (!target) return;
      target.focus({ preventScroll:true });
      target.scrollIntoView({ inline:"nearest", block:"nearest" });
    },
    onDragStart: event => event.preventDefault(),
    onPointerDown: event => {
      railDrag.current = event.pointerType === "mouse" && event.button === 0
        ? { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false }
        : null;
    },
    onPointerMove: event => {
      const drag = railDrag.current;
      const rail = event.currentTarget;
      if (!drag || !(event.buttons & 1) || rail.scrollWidth <= rail.clientWidth) return;
      const dx = event.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      if (!drag.moved) {
        clearUserLongPressTimer();
        rail.setPointerCapture(event.pointerId);
        drag.moved = true;
      }
      rail.scrollLeft = drag.left - dx;
    },
    onPointerCancel: () => { railDrag.current = null; },
    onClickCapture: event => {
      if (railDrag.current?.moved && event.detail > 0) {
        event.stopPropagation();
        event.preventDefault();
      }
      railDrag.current = null;
    },
  };

  function clearUserLongPressTimer() {
    if (userLongPressTimerRef.current) clearTimeout(userLongPressTimerRef.current);
    userLongPressTimerRef.current = null;
  }

  function beginUserLongPress(
    event: ReactPointerEvent<HTMLButtonElement>,
    userId: string
  ) {
    if (!isMobileViewport) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearUserLongPressTimer();
    userLongPressedIdRef.current = null;
    userLongPressTimerRef.current = setTimeout(() => {
      userLongPressedIdRef.current = userId;
      setUserMenuTargetId(userId);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(12);
      }
    }, 520);
  }

  function togglePinnedUser(userId: string) {
    setPinnedUserIds((current) => {
      const next = current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [userId, ...current];
      localStorage.setItem("lifespace-follow-pinned", JSON.stringify(next));
      return next;
    });
    setUserMenuTargetId(null);
  }

  async function handleUnfollowProject(archiveId: string) {
    if (!currentUserId || projectSubmitting) return;

    setProjectSubmitting(true);

    const { error } = await supabase
      .from("archive_follows")
      .delete()
      .eq("user_id", currentUserId)
      .eq("archive_id", archiveId);

    if (error) {
      setProjectSubmitting(false);
      showToast(followT.unfollow_failed);
      return;
    }

    cache.clear();
    setProjectCards((prev) => prev.filter((item) => item.id !== archiveId));
    setProjectSubmitting(false);
    setProjectConfirmId(null);
    showToast(followT.project_unfollowed);
  }

  async function handleUnfollowUser(userId: string) {
    if (!currentUserId || userSubmitting) return;

    setUserSubmitting(true);

    const { error } = await supabase
      .from("follows")
      .delete()
      .eq("follower_id", currentUserId)
      .eq("following_id", userId);

    if (error) {
      setUserSubmitting(false);
      showToast(followT.unfollow_failed);
      return;
    }

    cache.clear();
    setUserCards((prev) => prev.filter((item) => item.id !== userId));
    setPinnedUserIds((current) => {
      const next = current.filter((id) => id !== userId);
      localStorage.setItem("lifespace-follow-pinned", JSON.stringify(next));
      return next;
    });
    setSelectedUserId((current) => current === userId ? "all" : current);
    setUserMenuTargetId(null);
    setUserSubmitting(false);
    setUserConfirmId(null);
    showToast(followT.user_unfollowed);
  }

  function selectTab(nextTab: TabKey) {
    setTab(nextTab);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", nextTab);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
  }

  async function assignFollowedCategory(
    scope: FollowedContentCategoryScope,
    itemId: string,
    categoryId: string | null,
  ) {
    if (!currentUserId) throw new Error("follow_owner_missing");
    await assignFollowedContentCategory(currentUserId, scope, itemId, categoryId);
    const key = followedContentCategoryKey(scope, itemId);
    setFollowedCategoryAssignments((current) => {
      const next = { ...current };
      if (categoryId) next[key] = categoryId;
      else delete next[key];
      return next;
    });
  }

  const followedVideos = !videos || videos.user !== currentUserId ? <p role="status">{language === "zh" ? "正在读取视频…" : "Loading videos…"}</p>
    : videos.error ? <p role="alert">{language === "zh" ? "读取关注的视频失败。" : "Could not load followed videos."}</p>
    : !videos.items.length ? <EmptyState
        title={language === "zh" ? "还没有关注的媒体条目" : "No followed media items yet"}
        description={language === "zh" ? "关注媒体条目后，可以在这里查看。" : "Media library you follow will appear here."} />
    : <PublicVideoCardGallery viewerId={currentUserId} language={language} followedList items={videos.items.filter(item => (selectedVideoCategoryId === "all" || followedCategoryAssignments[followedContentCategoryKey("video_cards", item.id)] === selectedVideoCategoryId) && item.title.toLowerCase().includes(activeSearchKeyword.trim().toLowerCase()))}
        categoryAction={item => <FollowedCategoryAssignmentMenu web={web} categories={followedCategories.filter(category => category.scope === "video_cards")} selectedCategoryId={followedCategoryAssignments[followedContentCategoryKey("video_cards", item.id)] || null} language={language} onAssign={categoryId => assignFollowedCategory("video_cards", item.id, categoryId)} />}
        onRemoved={id => { videoCache.clear(); setVideos(prev => prev && ({ ...prev, items: prev.items.filter(item => item.id !== id) })); }} />;
  function replaceFollowedCategories(
    scope: FollowedContentCategoryScope,
    next: FollowedContentCategory[],
  ) {
    const nextIds = new Set(next.map((item) => item.id));
    const removedIds = new Set(followedCategories
      .filter((item) => item.scope === scope && !nextIds.has(item.id))
      .map((item) => item.id));
    if (removedIds.size) {
      setFollowedCategoryAssignments((current) => Object.fromEntries(
        Object.entries(current).filter(([, categoryId]) => !removedIds.has(categoryId)),
      ));
    }
    setFollowedCategories((current) => [
      ...current.filter((item) => item.scope !== scope), ...next,
    ]);
  }

  if (prepare && !visible) return null;
  const projectTiles = activeTab === "projects" && (
    <div className={feed.grid}>
      {filteredProjectCards.map(item => (
        <FollowProjectTile key={item.id} item={item}
          unread={hasUnread(`project:${item.id}`,item.latestRecordTime,item.followedAt)}
          onOpen={() => markRead(`project:${item.id}`, item.latestRecordTime)}
          actions={<FollowedCategoryAssignmentMenu web={web}
            categories={followedCategories.filter(category => category.scope === "records")}
            selectedCategoryId={followedCategoryAssignments[followedContentCategoryKey("records", item.id)] || null}
            language={language}
            onAssign={categoryId => assignFollowedCategory("records", item.id, categoryId)} />}
        />
      ))}
    </div>
  );
  const experienceTiles = activeTab === "experience" && resourceKind === "experience" && (
    <PublicExperienceGallery items={filteredExperienceCards} showCategoryBadge
      onOpenDetail={item => navigate(`/experience-cards/${item.id}`)}
      categoryAction={item => <FollowedCategoryAssignmentMenu web={web}
        categories={followedCategories.filter(category => category.scope === "experience_cards")}
        selectedCategoryId={followedCategoryAssignments[followedContentCategoryKey("experience_cards", item.id)] || null}
        language={language}
        onAssign={categoryId => assignFollowedCategory("experience_cards", item.id, categoryId)} />} />
  );
  const selectedUser = filteredUserCards.find(item => item.id === selectedUserId);
  const selectedUserActions = selectedUser ? (
    <div style={selectedUserActionStyle} role="group" aria-label={selectedUser.username}>
      <InternalLink href={`/user/${selectedUser.id}`} style={{ ...primaryButtonStyle, ...userActionButton }}>
        {followT.enter_space}
      </InternalLink>
      <button type="button" onClick={() => setUserConfirmId(selectedUser.id)} style={{ ...ghostButtonStyle, ...userActionButton, color:"#677561" }}>
        {followT.unfollow}
      </button>
    </div>
  ) : null;
  return (
    <>
      {isMobileViewport ? (
        <MobileContentTopBar
          ariaLabel={followT.title}
          showGuestLanguageSwitcher={!shellNavigate}
          items={[
            {
              key: "projects",
              label: recordsLabel,
              active: activeTab === "projects",
              onClick: () => selectTab("projects"),
            },
            {
              key: "experience",
              label: experienceLabel,
              active: activeTab === "experience",
              onClick: () => selectTab("experience"),
            },
            {
              key: "users",
              label: followT.users_mobile,
              active: activeTab === "users",
              onClick: () => selectTab("users"),
            },
          ]}
        />
      ) : null}
      <main data-desktop-collection="" style={isMobileViewport ? mobilePageStyle : pageStyle}>
      <section style={isMobileViewport ? mobilePanelStyle : panelStyle}>
        <div style={isMobileViewport && !web ? {position:"sticky",top:"calc(50px + var(--app-safe-area-top, 0px))",zIndex:90,background:"#f8faf5"} : {display:"contents"}}>
        <WebCollectionControls name="follow">
        {!isMobileViewport ? <div data-web-primary-rail="follow" style={tabRowStyle}>
          <button
            type="button"
            onClick={() => selectTab("projects")}
            style={primaryTabButtonStyle(activeTab === "projects")}
          >
            {recordsLabel}
          </button>
          <button
            type="button"
            onClick={() => selectTab("experience")}
            style={primaryTabButtonStyle(activeTab === "experience")}
          >
            {experienceLabel}
          </button>
          <button
            type="button"
            onClick={() => selectTab("users")}
            style={primaryTabButtonStyle(activeTab === "users")}
          >
            {isMobileViewport ? `${usersLabel} (${userCards.length})` : usersLabel}
          </button>
          {web ? (
            <form
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                setWebSubmittedSearches((current) => ({
                  ...current,
                  [searchScope]: webSearchDrafts[searchScope].trim(),
                }));
              }}
              style={searchFormStyle}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <MobileSearchField
                  value={activeSearchDraft}
                  onChange={(value) => setWebSearchDrafts((current) => ({ ...current, [searchScope]: value }))}
                  placeholder={searchPlaceholder}
                  ariaLabel={searchPlaceholder}
                  clearAriaLabel={language === "zh" ? "清除搜索" : "Clear search"}
                  onClear={() => {
                    setWebSearchDrafts((current) => ({ ...current, [searchScope]: "" }));
                    setWebSubmittedSearches((current) => ({ ...current, [searchScope]: "" }));
                  }}
                  variant="web"
                />
              </div>
              {activeTab === "projects" ? (
                <HelpButton active={projectStatus === "open"} toggle={() => setProjectStatus(projectStatus === "open" ? "all" : "open")} />
              ) : null}
            </form>
          ) : null}
        </div> : null}

        {!isMobileViewport && !web ? <div style={toolbarStyle}>
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={
              activeTab === "projects"
                ? followT.search_projects
                : activeTab === "experience"
                  ? resourceKind === "videos" ? (language === "zh" ? "搜索视频" : "Search videos") : followT.search_experience_cards
                  : followT.search_users
            }
            style={searchInputStyle}
          />

          {activeTab === "projects" ? (
            <select
              value={projectStatus}
              onChange={(e) => setProjectStatus(e.target.value as ProjectStatusFilter)}
              style={selectStyle}
            >
              <option value="all">{followT.status_all}</option>
              <option value="open">{followT.status_open}</option>
              <option value="resolved">{followT.status_resolved}</option>
              <option value="ended">{followT.status_ended}</option>
            </select>
          ) : null}
        </div> : null}

        {!guestActions && !loading && online && activeTab === "projects" ? (
          <FollowedCategoryControls userId={currentUserId} scope="records"
            categories={followedCategories.filter((item) => item.scope === "records")}
            selectedCategoryId={selectedRecordCategoryId} language={language} web={web}
            onSelectCategory={setSelectedRecordCategoryId}
            onCategoriesChange={(next) => replaceFollowedCategories("records", next)} />
        ) : null}
        {activeTab === "experience" && <div data-web-secondary-rail="follow-resources" aria-label={experienceLabel} style={{ display: "flex", gap: 8, margin: "8px 0" }}>
          {(["experience", "videos"] as const).map(kind => <button type="button" key={kind} aria-pressed={resourceKind === kind} style={tabButtonStyle(resourceKind === kind, web)} onClick={() => setResourceKind(kind)}>{kind === "experience" ? (language === "zh" ? "经验" : "Experience") : (language === "zh" ? "媒体库" : "Media library")}</button>)}
        </div>}
        {!guestActions && !loading && online && activeTab === "experience" && resourceKind === "experience" ? (
          <FollowedCategoryControls userId={currentUserId} scope="experience_cards"
            categories={followedCategories.filter((item) => item.scope === "experience_cards")}
            selectedCategoryId={selectedExperienceCategoryId} language={language} web={web}
            onSelectCategory={setSelectedExperienceCategoryId}
            onCategoriesChange={(next) => replaceFollowedCategories("experience_cards", next)} />
        ) : null}
        {!guestActions && !loading && online && activeTab === "experience" && resourceKind === "videos" ? (
          <FollowedCategoryControls userId={currentUserId} scope="video_cards"
            categories={followedCategories.filter(item => item.scope === "video_cards")}
            selectedCategoryId={selectedVideoCategoryId} language={language} web={web}
            onSelectCategory={setSelectedVideoCategoryId}
            onCategoriesChange={next => replaceFollowedCategories("video_cards", next)} />
        ) : null}

        {!isMobileViewport && !guestActions && !loading && online && activeTab === "users" && filteredUserCards.length > 0 ? (
          <>
            <div data-web-follow-users-rail={web || undefined} style={followedUserRailStyle} {...railEvents}>
              <button
                type="button"
                onClick={() => setSelectedUserId("all")}
                data-web-taxonomy-reset aria-pressed={selectedUserId === "all"}
                style={followedUserAllButtonStyle(selectedUserId === "all")}
              >
                <span>{followT.status_all}</span>
              </button>
              {filteredUserCards.map((item) => {
                const unread = hasUnread(`user:${item.id}`, item.latestRecordTime, item.followedAt);
                return (
                  <div key={item.id} style={followedUserItemWrapStyle}>
                    <button
                      type="button"
                      onPointerDown={(event) => beginUserLongPress(event, item.id)}
                      onPointerUp={clearUserLongPressTimer}
                      onPointerLeave={clearUserLongPressTimer}
                      onPointerCancel={clearUserLongPressTimer}
                      onContextMenu={(event) => {
                        if (!isMobileViewport) return;
                        event.preventDefault();
                        clearUserLongPressTimer();
                        userLongPressedIdRef.current = item.id;
                        setUserMenuTargetId(item.id);
                      }}
                      onClick={(event) => {
                        if (userLongPressedIdRef.current === item.id) {
                          event.preventDefault();
                          userLongPressedIdRef.current = null;
                          return;
                        }
                        setSelectedUserId(item.id);
                        markRead(`user:${item.id}`, item.latestRecordTime);
                      }}
                      title={isMobileViewport ? followT.long_press_user_hint : item.username}
                      aria-pressed={selectedUserId === item.id} style={followedUserPillStyle(selectedUserId === item.id)}
                    >
                      <span style={{ position: "relative" }}>
                        {item.avatarUrl ? (
                          <img src={item.avatarUrl} alt="" style={userAvatarSmallStyle} />
                        ) : (
                          <span style={userAvatarFallbackSmallStyle}><UiIcon name="sprout" size={18} /></span>
                        )}
                        {unread ? <span style={railUnreadDotStyle} /> : null}
                        {pinnedUserIds.includes(item.id) ? <span style={railPinnedDotStyle} /> : null}
                      </span>
                      <span style={railUsernameStyle}>{item.username}</span>
                    </button>
                    {!isMobileViewport ? (
                      <InternalLink
                        href={`/user/${item.id}`}
                        aria-label={`${followT.enter_space}: ${item.username}`}
                        title={followT.enter_space}
                        style={followedUserSpaceShortcutStyle}
                      >
                        <UiIcon name="arrow-right" size={12} strokeWidth={2} />
                      </InternalLink>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {selectedUserActions}
          </>
        ) : null}
        </WebCollectionControls>
        </div>

        {guestActions ? guestActions : loading ? (
          <div style={emptyWrapStyle}>{followT.loading}</div>
        ) : !online ? (
          <MobileNetworkUnavailableState onReconnect={onReconnect} />
        ) : isMobileViewport ? (
          activeTab === "projects" ? (
            projectLoadError ? (
              <div style={emptyWrapStyle}>
                <div>{followT.project_load_failed}</div>
                <button
                  type="button"
                  onClick={() => setLoadVersion((value) => value + 1)}
                  style={{ ...ghostButtonStyle, marginTop: 14 }}
                >
                  {followT.reload}
                </button>
              </div>
            ) : filteredProjectCards.length ? (
              projectTiles
            ) : (
              <EmptyState
                title={followT.empty_projects}
                description={followT.empty_projects_intro}
                actionLabel={followT.browse_discover}
                href="/discover"
              />
            )
          ) : activeTab === "experience" ? (
            resourceKind === "videos" ? followedVideos : experiencePending ? <p role="status">{language === "zh" ? "正在读取经验…" : "Loading experience…"}</p> : experienceLoadError ? (
              <div style={emptyWrapStyle}>
                <div>{followT.experience_cards_load_failed}</div>
                <button
                  type="button"
                  onClick={() => setLoadVersion((value) => value + 1)}
                  style={{ ...ghostButtonStyle, marginTop: 14 }}
                >
                  {followT.reload}
                </button>
              </div>
            ) : filteredExperienceCards.length ? (
              experienceTiles
            ) : (
              <EmptyState
                title={followT.empty_experience_cards}
                description={followT.empty_experience_cards_intro}
                actionLabel={followT.browse_experience_cards}
                href="/experience"
              />
            )
          ) : filteredUserCards.length ? (
            <div>
              <div style={followedUserRailStyle} {...railEvents}>
                <button
                  type="button"
                  onClick={() => setSelectedUserId("all")}
                  style={followedUserAllButtonStyle(selectedUserId === "all", web)}
                >
                  <span>{followT.status_all}</span>
                </button>
                {filteredUserCards.map((item) => {
                  const unread = hasUnread(
                    `user:${item.id}`,
                    item.latestRecordTime,
                    item.followedAt
                  );
                  return (
                    <div key={item.id} style={followedUserItemWrapStyle}>
                      <button
                        type="button"
                        onPointerDown={(event) => beginUserLongPress(event, item.id)}
                        onPointerUp={clearUserLongPressTimer}
                        onPointerLeave={clearUserLongPressTimer}
                        onPointerCancel={clearUserLongPressTimer}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          clearUserLongPressTimer();
                          userLongPressedIdRef.current = item.id;
                          setUserMenuTargetId(item.id);
                        }}
                        onClick={(event) => {
                          if (userLongPressedIdRef.current === item.id) {
                            event.preventDefault();
                            userLongPressedIdRef.current = null;
                            return;
                          }
                          setSelectedUserId(item.id);
                          markRead(`user:${item.id}`, item.latestRecordTime);
                        }}
                        title={followT.long_press_user_hint}
                        aria-pressed={selectedUserId === item.id} style={followedUserPillStyle(selectedUserId === item.id)}
                      >
                        <span style={{ position: "relative" }}>
                          {item.avatarUrl ? (
                            <img src={item.avatarUrl} alt="" style={userAvatarSmallStyle} />
                          ) : (
                            <span style={userAvatarFallbackSmallStyle}>
                              <UiIcon name="sprout" size={18} />
                            </span>
                          )}
                          {unread ? <span style={railUnreadDotStyle} /> : null}
                          {pinnedUserIds.includes(item.id) ? (
                            <span style={railPinnedDotStyle} />
                          ) : null}
                        </span>
                        <span style={railUsernameStyle}>{item.username}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {selectedUserActions}

              {userProjectsError ? (
                <div style={emptyWrapStyle}>
                  <div>{followT.user_projects_load_failed}</div>
                  <button
                    type="button"
                    onClick={() => setLoadVersion((value) => value + 1)}
                    style={{ ...ghostButtonStyle, marginTop: 14 }}
                  >
                    {followT.reload}
                  </button>
                </div>
              ) : selectedUserProjects.length ? (
                <div style={mobileProjectListStyle}>
                  {selectedUserProjects.map((item) => (
                    <MobileFollowProjectCard resolved={resolvedUserProjects?.has(item.id)}
                      key={`${item.ownerId}-${item.id}`}
                      item={item}
                      unread={hasUnread(
                        `user:${item.ownerId}`,
                        item.latestRecordTime,
                        null
                      )}
                      onOpen={() => {
                        markRead(`user:${item.ownerId}`, item.latestRecordTime);
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div style={compactEmptyTextStyle}>
                  {selectedUserId === "all"
                    ? followT.empty_followed_user_projects_short
                    : followT.empty_selected_user_projects}
                </div>
              )}
            </div>
          ) : (
            <EmptyState
              title={followT.empty_users}
              description=""
              actionLabel={followT.browse_discover}
              href="/discover"
            />
          )
        ) : activeTab === "projects" ? (
          projectLoadError ? (
            <div style={emptyWrapStyle}>
              <div>{followT.project_load_failed}</div>
              <button
                type="button"
                onClick={() => setLoadVersion((value) => value + 1)}
                style={{ ...ghostButtonStyle, marginTop: 14 }}
              >
                {followT.reload}
              </button>
            </div>
          ) : filteredProjectCards.length ? (
            projectTiles
          ) : (
            <EmptyState
              title={followT.empty_projects}
              description={followT.empty_projects_intro}
              actionLabel={followT.browse_discover}
              href="/discover"
            />
          )
        ) : activeTab === "experience" ? (
          resourceKind === "videos" ? followedVideos : experiencePending ? <p role="status">{language === "zh" ? "正在读取经验…" : "Loading experience…"}</p> : experienceLoadError ? (
            <div style={emptyWrapStyle}>
              <div>{followT.experience_cards_load_failed}</div>
              <button type="button" onClick={() => setLoadVersion((value) => value + 1)}
                style={{ ...ghostButtonStyle, marginTop: 14 }}>{followT.reload}</button>
            </div>
          ) : filteredExperienceCards.length ? (
            experienceTiles
          ) : (
            <EmptyState title={followT.empty_experience_cards} description={followT.empty_experience_cards_intro}
              actionLabel={followT.browse_experience_cards} href="/experience" />
          )
        ) : filteredUserCards.length ? (
          <div>
            {userProjectsError ? (
              <div style={emptyWrapStyle}>
                <div>{followT.user_projects_load_failed}</div>
                <button
                  type="button"
                  onClick={() => setLoadVersion((value) => value + 1)}
                  style={{ ...ghostButtonStyle, marginTop: 14 }}
                >
                  {followT.reload}
                </button>
              </div>
            ) : selectedUserProjects.length ? (
              <div className="ls-resource-grid" style={listStyle}>
                {selectedUserProjects.map((item) => (
                  <article key={`${item.ownerId}-${item.id}`} className={web ? "web-follow-project" : undefined} style={cardStyle}>
                    <button
                      type="button"
                      onClick={() => navigate(`/archive/${item.id}`)}
                      style={projectCoverButtonStyle}
                    >
                      <span style={coverStyle}>
                        {item.coverUrl ? <img src={item.coverUrl} alt="" style={coverImageStyle} /> : <UiIcon name={item.categoryIcon} size={32} />}
                      </span>
                      {web && item.ended && <span className="web-ended">{t.archive_workspace.ended}</span>}
                    </button>
                    <div style={cardBodyStyle}>
                      <div style={cardInlineTitleRowStyle}>
                        <span style={language === "en" ? projectInlineMetaEnglishStyle : projectInlineMetaStyle}>{web ? compactCategory(item.categoryLabel) : item.categoryLabel} ·</span>
                        <button type="button" onClick={() => navigate(`/archive/${item.id}`)} style={projectTitleButtonStyle}>
                          {item.title}
                        </button>
                      </div>
                      <div style={metaLineStyle}>{item.displaySystemName} · {item.ownerName}</div>
                      <div className="web-feed-stats"><ProjectMetaLine recordCount={item.recordCount} durationDays={item.durationDays} updatedAt={item.latestRecordTime} />
                        {web && <HelpMark state={item.statusKind === "help" ? "open" : resolvedUserProjects?.has(item.id) ? "resolved" : null}/>}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div style={isMobileViewport ? compactEmptyTextStyle : emptyWrapStyle}>
                {selectedUserId === "all"
                  ? followT.empty_followed_user_projects_short
                  : followT.empty_selected_user_projects}
              </div>
            )}
          </div>
        ) : (
          <EmptyState
            title={followT.empty_users}
            description={isMobileViewport ? "" : followT.empty_users_intro}
            actionLabel={followT.browse_discover}
            href="/discover"
          />
        )}
      </section>

      {isMobileViewport && userMenuTargetId ? (
        <div style={userActionBackdropStyle} onClick={() => setUserMenuTargetId(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label={userCards.find((item) => item.id === userMenuTargetId)?.username || followT.users}
            style={userActionSheetStyle}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={userActionTitleStyle}>
              {userCards.find((item) => item.id === userMenuTargetId)?.username || followT.username_not_set}
            </div>
            <button
              type="button"
              onClick={() => togglePinnedUser(userMenuTargetId)}
              style={userActionButtonStyle}
            >
              {pinnedUserIds.includes(userMenuTargetId) ? followT.unpin_user : followT.pin_user}
            </button>
            <button
              type="button"
              onClick={() => {
                rememberMobileRouteSource();
                navigate(`/user/${userMenuTargetId}`);
              }}
              style={userActionButtonStyle}
            >
              {followT.enter_space}
            </button>
            <button
              type="button"
              onClick={() => {
                setUserMenuTargetId(null);
                setUserConfirmId(userMenuTargetId);
              }}
              style={userActionDangerButtonStyle}
            >
              {followT.unfollow}
            </button>
            <button
              type="button"
              onClick={() => setUserMenuTargetId(null)}
              style={userActionCancelButtonStyle}
            >
              {followT.back}
            </button>
          </section>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!projectConfirmId}
        title={followT.unfollow_project_title}
        message={followT.unfollow_project_message}
        confirmText={projectSubmitting ? followT.processing : followT.unfollow}
        cancelText={followT.back}
        danger
        onClose={() => {
          if (projectSubmitting) return;
          setProjectConfirmId(null);
        }}
        onConfirm={() => {
          if (!projectConfirmId) return;
          return handleUnfollowProject(projectConfirmId);
        }}
      />

      <ConfirmDialog
        open={!!userConfirmId}
        title={followT.unfollow_user_title}
        message={followT.unfollow_user_message}
        confirmText={userSubmitting ? followT.processing : followT.unfollow}
        cancelText={followT.back}
        danger
        onClose={() => {
          if (userSubmitting) return;
          setUserConfirmId(null);
        }}
        onConfirm={() => {
          if (!userConfirmId) return;
          return handleUnfollowUser(userConfirmId);
        }}
      />
      </main>
    </>
  );
}

function EmptyState({
  title,
  description,
  actionLabel,
  href,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  href?: string;
}) {
  return (
    <div style={emptyWrapStyle}>
      <div style={{ fontSize: 18, fontWeight: 650, color: "#2f3a2f" }}>{title}</div>
      {description ? (
        <div style={{ marginTop: 8, color: "#7b8578", fontSize: 14 }}>{description}</div>
      ) : null}
      {href && actionLabel && <InternalLink href={href} style={emptyActionStyle}>
        {actionLabel}
      </InternalLink>}
    </div>
  );
}

function StatusBadge({
  children,
  kind,
}: {
  children: React.ReactNode;
  kind: "help" | "resolved" | "ended" | "normal";
}) {
  const palette = {
    help: { color: "#a65f45", background: "#fff5ee", border: "1px solid #efd8cc" },
    resolved: { color: "#4d7c5b", background: "#f1faf3", border: "1px solid #cfe4d4" },
    ended: { color: "#7f7668", background: "#f6f2ec", border: "1px solid #e4d8ca" },
    normal: { color: "#667066", background: "#f6f7f4", border: "1px solid #e6e8e1" },
  } as const;

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "2px 7px",
        borderRadius: 999,
        fontSize: 11,
        whiteSpace: "nowrap",
        ...palette[kind],
      }}
    >
      {children}
    </span>
  );
}

function MobileFollowProjectCard({
  item, resolved,
  unread,
  categoryAction,
  onOpen,
}: {
  item: FollowProjectCard;
  resolved?: boolean;
  unread: boolean;
  categoryAction?: ReactNode;
  onOpen: () => void;
}) {
  const web = useWeb();
  const { t } = useLanguage();
  return (
    <ProjectSummaryCard
      href={`/archive/${item.id}`}
      ariaLabel={`${item.title} · ${item.displaySystemName}`}
      onOpen={onOpen}
      cover={item.coverUrl ? { kind: "url", url: item.coverUrl } : null}
      imageAlt={item.title}
      fallbackIcon={item.categoryIcon}
      categoryLabel={item.categoryLabel}
      title={item.title}
      systemName={item.displaySystemName}
      helpLabel={item.statusKind === "help" ? item.statusLabel : null}
      webHelp={item.statusKind === "help" ? "open" : resolved ? "resolved" : null}
      ended={item.statusKind === "ended" || item.ended}
      endedLabel={item.ended ? t.archive_workspace.ended : item.statusKind === "ended" ? item.statusLabel : null}
      unread={unread}
      latestText={item.latestNote}
      latestTime={item.latestRecordTime}
      followerCount={web ? item.followerCount : undefined}
      recordCount={item.recordCount}
      durationDays={item.durationDays}
      ownerLine={`${item.ownerName}${item.ownerRegion ? ` · ${item.ownerRegion}` : ""}`}
      actionSlot={categoryAction}
    />
  );
}

function getInitialTabFromUrl(): TabKey {
  if (typeof window === "undefined") return "projects";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "users" || tab === "experience") return tab;
  return "projects";
}

async function fetchAllFollowedPublicProjects() {
  const items: DiscoveryProjectFeedItem[] = [];
  let cursor: DiscoveryProjectCursor | null = null;

  do {
    const result = await fetchFollowedPublicProjects({ cursor, limit: 49 });
    if (result.error) {
      return { items: [] as DiscoveryProjectFeedItem[], error: result.error };
    }

    items.push(...result.items);
    cursor = result.nextCursor;
  } while (cursor);

  return { items, error: null };
}

function unique<T>(items: T[]) {
  return Array.from(new Set(items));
}

function formatProfileRegion(profile?: ProfileRow | null) {
  return profile?.city_name || profile?.region_name || profile?.country_name || "";
}

function getTimeValue(value?: string | null) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function getDurationDays(start?: string | null, end?: string | null) {
  const startTime = getTimeValue(start);
  const endTime = getTimeValue(end);
  if (!startTime) return 0;
  const safeEnd = endTime || Date.now();
  return Math.max(1, Math.floor((safeEnd - startTime) / (1000 * 60 * 60 * 24)) + 1);
}

function getProjectStatusLabel(
  helpStatus: string | null | undefined,
  status: string | null | undefined,
  labels: { status_open: string; status_resolved: string; status_ended: string; status_ongoing: string }
) {
  if (helpStatus === "open") return labels.status_open;
  if (helpStatus === "resolved") return labels.status_resolved;
  if (status === "ended") return labels.status_ended;
  return labels.status_ongoing;
}

function getProjectStatusKind(
  helpStatus?: string | null,
  status?: string | null
): "help" | "resolved" | "ended" | "normal" {
  if (helpStatus === "open") return "help";
  if (helpStatus === "resolved") return "resolved";
  if (status === "ended") return "ended";
  return "normal";
}

function byRecentProject(a: FollowProjectCard, b: FollowProjectCard) {
  return getTimeValue(b.latestRecordTime) - getTimeValue(a.latestRecordTime);
}

const pageStyle: React.CSSProperties = {
  maxWidth: 1084, margin: "0 auto", padding: "6px 16px 32px",
};
const mobilePageStyle: React.CSSProperties = {
  margin: "0 auto", padding: "8px 8px 28px",
};
const panelStyle: React.CSSProperties = {
  background: "transparent", padding: 0, minWidth: 0,
};

const mobilePanelStyle: React.CSSProperties = {
  background: "transparent",
  border: 0,
  borderRadius: 0,
  boxShadow: "none",
  padding: 0,
};

const tabRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flexWrap: "wrap",
};

function tabButtonStyle(active: boolean, web = false): React.CSSProperties {
  return {
    border: "1px solid transparent",
    background: active ? "#e8f3e5" : "transparent",
    color: active ? "#2f673a" : "#435341",
    borderRadius: 8, minHeight: 44,
    padding: "7px 11px",
    cursor: "pointer",
    fontSize: web ? 15 : 13,
    fontWeight: web ? (active ? 650 : 550) : 650,
  };
}

function primaryTabButtonStyle(active: boolean): React.CSSProperties {
  return {
    ...tabButtonStyle(active),
    flex: "1 1 0",
    minWidth: 180,
    fontSize: 16,
    fontWeight: active ? 700 : 600,
  };
}

const toolbarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginTop: 6,
  marginBottom: 6,
  flexWrap: "wrap",
};

const searchFormStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flex: "0 1 380px",
  minWidth: 240,
  marginLeft: "auto",
};

const searchInputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 240,
  borderRadius: 11,
  border: "1px solid #dfe7d8",
  background: "#fafcf8",
  padding: "9px 12px",
  fontSize: 13,
  outline: "none",
};

const selectStyle: React.CSSProperties = {
  borderRadius: 11,
  border: "1px solid #dfe7d8",
  background: "#fafcf8",
  padding: "9px 12px",
  fontSize: 13,
  color: "#465245",
};

const listStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
};

const mobileProjectListStyle: React.CSSProperties = {
  display: "grid",
  gap: 10,
};

const mobileExperienceListStyle: React.CSSProperties = {
  display: "grid",
  gap: 9,
};

const cardStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "100px minmax(0, 1fr)",
  gap: 10,
  padding: 8,
  border: "1px solid #ebf0e7",
  borderRadius: 16,
  background: "#fff",
  alignItems: "start",
};

const coverStyle: React.CSSProperties = {
  width: 100,
  height: 100,
  minHeight: 100,
  maxHeight: 100,
  alignSelf: "start",
  borderRadius: 14,
  overflow: "hidden",
  background: "linear-gradient(135deg, #f4f7f1, #eef4ed)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#9aaa9a",
};

const coverImageStyle: React.CSSProperties = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
};

const cardBodyStyle: React.CSSProperties = {
  minWidth: 0,
  display: "grid",
  gridTemplateRows: "auto auto auto auto",
  gap: 3,
  alignContent: "space-between",
};

const cardInlineTitleRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: 5,
  minWidth: 0,
  overflow: "hidden",
  whiteSpace: "nowrap",
};

const projectTitleStyle: React.CSSProperties = {
  fontSize: 14,
  fontWeight: 700,
  color: "#253125",
};

const projectTitleInlineStyle: React.CSSProperties = {
  ...projectTitleStyle,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};


const projectInlineMetaStyle: React.CSSProperties = {
  fontSize: 11,
  color: "#7b8578",
  fontWeight: 600,
};

const projectInlineMetaEnglishStyle: React.CSSProperties = {
  ...projectInlineMetaStyle,
  maxWidth: "42%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontSize: 10.5,
};

const metaLineStyle: React.CSSProperties = {
  color: "#7a8578",
  fontSize: 11,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const noteLineStyle: React.CSSProperties = {
  color: "#334033",
  fontSize: 12,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const buttonRowStyle: React.CSSProperties = {
  display: "flex",
  gap: 5,
  alignItems: "center",
  flexWrap: "nowrap",
  overflow: "hidden",
  marginTop: 0,
};

const primaryButtonStyle: React.CSSProperties = {
  border: "none",
  background: "#4f7b45",
  color: "#fff",
  borderRadius: 999,
  padding: "4px 8px",
  cursor: "pointer",
  fontSize: 11,
  fontWeight: 600,
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const ghostButtonStyle: React.CSSProperties = {
  border: "1px solid #dfe7d8",
  background: "#fff",
  color: "#445244",
  borderRadius: 999,
  padding: "4px 8px",
  cursor: "pointer",
  fontSize: 11,
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const textLinkStyle: React.CSSProperties = {
  color: "#4f7b45",
  textDecoration: "none",
  fontSize: 11,
  fontWeight: 600,
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const emptyWrapStyle: React.CSSProperties = {
  border: "1px dashed #dce7d7",
  borderRadius: 20,
  padding: "36px 18px",
  textAlign: "center",
  background: "#fbfdf9",
  color: "#6c766a",
};

const emptyActionStyle: React.CSSProperties = {
  display: "inline-flex",
  marginTop: 14,
  textDecoration: "none",
  color: "#fff",
  background: "#4f7b45",
  borderRadius: 999,
  padding: "9px 14px",
  fontSize: 14,
  fontWeight: 600,
};

const unreadDotStyle: React.CSSProperties = {
  width: 8,
  height: 8,
  flex: "0 0 auto",
  borderRadius: "50%",
  background: "#d94c43",
};

const userActionButton: React.CSSProperties = {
  border: 0, background: "transparent", color: "#3d6538",
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  minHeight: 28, padding: "2px 16px", lineHeight: "20px", fontSize: 14, fontWeight: 600,
  textDecoration: "none", boxSizing: "border-box",
};

const followedUserRailStyle: React.CSSProperties = {
  minWidth: 0, maxWidth: "100%", flexWrap: "nowrap", overscrollBehaviorX: "contain", userSelect: "none",
  display: "flex",
  gap: 3,
  overflowX: "auto",
  padding: "0 1px 2px",
  marginBottom: 2,
  WebkitOverflowScrolling: "touch",
};

const followedUserItemWrapStyle: React.CSSProperties = {
  position: "relative",
  width: 56,
  flex: "0 0 56px",
};

function followedUserPillStyle(active: boolean): React.CSSProperties {
  return {
    width: 56,
    flex: "0 0 56px",
    display: "grid",
    justifyItems: "center",
    gap: 1,
    padding: "2px 2px 3px",
    border: active ? "1px solid #9fc796" : "1px solid transparent",
    borderRadius: 14,
    background: active ? "#eef7e8" : "transparent",
    color: active ? "#315f31" : "#566553",
    cursor: "pointer",
  };
}

const followedUserSpaceShortcutStyle: React.CSSProperties = {
  position: "absolute",
  top: 24,
  right: 1,
  width: 21,
  height: 21,
  display: "grid",
  placeItems: "center",
  border: "1px solid #d5dfd0",
  borderRadius: "50%",
  background: "rgba(255, 255, 255, 0.96)",
  color: "#587152",
  boxShadow: "0 2px 6px rgba(54, 78, 50, 0.10)",
  textDecoration: "none",
};

function followedUserAllButtonStyle(active: boolean, web = false): React.CSSProperties {
  return {
    minHeight: 32,
    alignSelf: "center",
    flex: "0 0 auto",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0 11px",
    border: active ? "1px solid #9fc796" : "1px solid #dfe7d9",
    borderRadius: 999,
    background: active ? "#eef7e8" : "#fff",
    color: active ? "#315f31" : "#566553",
    fontSize: web ? 15 : 13,
    fontWeight: web ? (active ? 650 : 550) : (active ? 750 : 650),
    lineHeight: 1,
    whiteSpace: "nowrap",
    cursor: "pointer",
  };
}

const userAvatarSmallStyle: React.CSSProperties = {
  width: 35,
  height: 35,
  display: "block",
  borderRadius: "50%",
  objectFit: "cover",
};

const userAvatarFallbackSmallStyle: React.CSSProperties = {
  width: 35,
  height: 35,
  display: "grid",
  placeItems: "center",
  borderRadius: "50%",
  background: "#edf5e8",
  color: "#6f8f62",
};

const railUnreadDotStyle: React.CSSProperties = {
  ...unreadDotStyle,
  position: "absolute",
  top: 0,
  right: 0,
  boxShadow: "0 0 0 2px #fff",
};

const railPinnedDotStyle: React.CSSProperties = {
  position: "absolute",
  left: -1,
  bottom: 2,
  width: 9,
  height: 9,
  borderRadius: "50%",
  background: "#527f4c",
  boxShadow: "0 0 0 2px #fff",
};

const railUsernameStyle: React.CSSProperties = {
  width: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: 11.5,
  fontWeight: 600,
  lineHeight: 1.1,
};

const selectedUserActionStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-start",
  alignItems: "center",
  gap: 4,
  margin: "0 2px 4px",
};

const compactEmptyTextStyle: React.CSSProperties = {
  padding: "18px 8px",
  color: "#879083",
  fontSize: 13,
  textAlign: "center",
};

const userActionBackdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1500,
  display: "flex",
  alignItems: "flex-end",
  justifyContent: "center",
  padding: "16px 12px calc(16px + var(--app-safe-area-bottom))",
  background: "rgba(28, 38, 27, 0.32)",
};

const userActionSheetStyle: React.CSSProperties = {
  width: "min(100%, 420px)",
  display: "grid",
  gap: 8,
  padding: 16,
  border: "1px solid #dfe8da",
  borderRadius: 20,
  background: "#fff",
  boxShadow: "0 18px 46px rgba(25, 39, 24, 0.24)",
};

const userActionTitleStyle: React.CSSProperties = {
  marginBottom: 4,
  color: "#243524",
  fontSize: 18,
  fontWeight: 850,
  overflowWrap: "anywhere",
};

const userActionButtonStyle: React.CSSProperties = {
  minHeight: 48,
  border: "1px solid #dbe6d7",
  borderRadius: 13,
  background: "#f8fbf6",
  color: "#315c31",
  fontSize: 16,
  fontWeight: 750,
};

const userActionDangerButtonStyle: React.CSSProperties = {
  ...userActionButtonStyle,
  borderColor: "#efd5d2",
  background: "#fff8f7",
  color: "#ad5049",
};

const userActionCancelButtonStyle: React.CSSProperties = {
  ...userActionButtonStyle,
  background: "#fff",
  color: "#657264",
};

const projectCoverButtonStyle: React.CSSProperties = {
  border: 0,
  padding: 0,
  background: "transparent",
  cursor: "pointer",
};

const projectTitleButtonStyle: React.CSSProperties = {
  ...projectTitleInlineStyle,
  border: 0,
  padding: 0,
  background: "transparent",
  textAlign: "left",
  cursor: "pointer",
};
