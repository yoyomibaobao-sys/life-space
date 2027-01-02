import { getDurationDays } from "@/lib/project-duration";
import { authNotice, connectionNotice } from "@/lib/user-notice";
import { clearCounts, mergeCounts, readCounts, ProjectCountsContext, type OwnerCounts } from "@/lib/owner-project-counts";
import { AppCardContext } from "@/components/ui/AppCardContext";
import { installAppDropdowns } from "./app-dropdowns";
import PlantingRegionField from "@/components/archive/PlantingRegionField";
import { loadDefaultPlantingRegion, normalizePlantingRegion, normalizePlantingRegionForWrite, type PlantingRegion } from "@/lib/planting-region";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  assertLocalOfflineAvailable,
  isPendingCloudSyncStatus,
  canEditPendingCloudCreateArchive,
  connectLocalSafDirectory,
  getCloudOfflineCacheByCloudSource,
  getLocalArchiveByCloudSource,
  createLocalArchive,
  createLocalRecord,
  deleteLocalArchive,
  cancelNeverUploadedCloudArchive,
  cancelNeverUploadedCloudRecord,
  deleteLocalRecord,
  resolveLocalArchiveDetail,
  listVisibleLocalArchiveSummaries,
  createSpaceReader,
  listLocalArchiveCycleTrash,
  listLocalProjectTrash,
  setLocalProjectTrashed,
  restoreLocalArchiveCycle,
  listVisibleLocalTaxonomyItems,
  createLocalTaxonomyItem,
  renameLocalTaxonomyItem,
  deleteLocalTaxonomyItem,
  localArchiveHasPendingCloudWork,
  markUnownedLocalArchivesForOwner,
  updateLocalArchiveFields,
  updateLocalRecordFields,
  type LocalArchive,
  type LocalArchiveDetail,
  type LocalArchiveOwnerContext,
  type LocalArchiveSummary,
  type PendingCloudSyncSummary,
  type LocalImage,
  type LocalRecordWithImages,
} from "@/lib/local-offline-db";
import {
  wasLocalOwnerExplicitlySignedOut,
  loadRememberedLocalOwnerContext,
  type StoredLocalOwnerContext,
} from "@/lib/local-owner-context";
import { migrateLegacyLocalOrigin } from "@/lib/local-origin-migration";
import { getLocalSafDirectory, isAndroidSafAvailable } from "@/lib/local-saf-native";
import { isAndroidRecordGallery, pickAndroidRecordPhotos, rememberRestoredCloudPickerResult } from "@/lib/android-record-gallery";
import { retireBundledLegacyServiceWorkers } from "@/lib/android-service-worker";
import { normalizeLocalImageBlob } from "@/lib/local-image-blob";
import {
  getArchiveCategoryIcon,
  getArchiveCategoryLabel,
  archiveCategoryOptions,
  type ArchiveCategory,
} from "@/lib/archive-categories";

import AuthCaptcha, { AUTH_CAPTCHA_ENABLED } from "@/components/AuthCaptcha";
import { AndroidRegistration, AndroidRegistrationEmail } from "@/components/auth/AndroidRegistration";
import AndroidBrandIntroduction from "@/components/brand/AndroidBrandIntroduction";
import { markAndroidWelcomeCompleted, shouldShowAndroidWelcome } from "@/lib/android-first-use";
import { formatBundledLoginError, loginBundledWithTurnstile } from "@/lib/android-auth-session";
import {
  beginAndroidAuthLogin,
  completeAndroidAuthLogin,
  explicitAndroidLogout,
  failAndroidAuthLogin,
  getAndroidAuthSnapshot,
  revalidateAndroidAuthSession,
  resolveAuthenticatedOwnerContext,
  resolveAndroidReadOwner,
  useAndroidAuthState,
} from "@/lib/android-auth-state";
import UserSpaceContent from "@/components/user-space/UserSpaceContent";
import { observeFeedEnd } from "@/lib/android-first-screen";
import { personalExperienceHead, personalVideoHead, followedVideoHead } from "@/lib/android-personal-previews";
import PullRefresh from "./PullRefresh";
import { useAndroidListRefresh } from "@/lib/android-list-refresh";
import { firstScreen, requestList, warmThumbnails, removeRedundantPreviews, clearFirstScreens, previewExperienceCards } from "@/lib/android-first-screen";
import UiIcon from "@/components/ui/UiIcon";
import SegmentedChoice from "@/components/ui/SegmentedChoice";
import ArchiveProjectCard from "@/components/archive-ui/ArchiveProjectCard";
import MobileArchiveActions from "@/components/archive/MobileArchiveActions";
import PlantingTiming from "@/components/plant/PlantingTiming";
import GuideDetailView from "@/components/plant-detail/GuideDetailView";
import ArchiveWorkspaceTemplate from "@/components/archive-ui/ArchiveWorkspaceTemplate";
import DeviceOwnedProjectDetail from "@/components/archive-ui/DeviceOwnedProjectDetail";
import { watchOwnerTimelines } from "@/lib/android-owner-preload";
import { clearOwnerTimelineCache, prepareOwnerTimeline, invalidateOwnerPreview } from "@/lib/cloud-archive-detail";
import CloudArchiveDetailController from "@/components/archive-ui/CloudArchiveDetailController";
import PublicCloudArchiveRouteController from "@/components/archive-ui/PublicCloudArchiveRouteController";
import ArchiveProjectDetailView from "@/components/archive-ui/ArchiveProjectDetailView";
import ArchiveProjectDetailStatus, {
} from "@/components/archive-ui/ArchiveProjectDetailStatus";
import MobileShellErrorBoundary from "@/components/mobile/MobileShellErrorBoundary";
import KeyboardLayoutGuard from "@/components/KeyboardLayoutGuard";
import { InternalNavigationProvider } from "@/components/navigation/InternalLink";
import ProjectCategorySettingsView from "@/components/profile/ProjectCategorySettingsView";
import PersonalSpaceSearchInput from "@/components/archive-ui/PersonalSpaceSearchInput";
import PersonalSpaceSectionNav from "@/components/archive-ui/PersonalSpaceSectionNav";
import PersonalSpaceMobileIdentity from "@/components/archive-ui/PersonalSpaceMobileIdentity";
import ArchiveTaxonomyPanel, { type ArchiveTaxonomyChip } from "@/components/archive-ui/ArchiveTaxonomyPanel";
import { localArchiveToProjectView } from "@/components/archive-ui/localArchiveProjectView";
import MobileBottomNavigationView, {
  type MobileBottomNavigationItem,
} from "@/components/mobile/MobileBottomNavigationView";
import AndroidQuickCamera from "@/components/mobile/AndroidQuickCamera";
import { canCancelPendingTimelineRecord } from "@/lib/android-pending-timeline";
import PendingUploadRail, { uploadReceipt, type UploadFeedback } from "@/components/mobile/PendingUploadRail";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import Toast, { showToast } from "@/components/Toast";
import { getMobilePrimaryNavigationDescriptors } from "@/components/mobile/mobilePrimaryNavigation";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import DetailFrame from "@/components/mobile/DetailFrame";
import { rememberExperienceCardPreview } from "@/lib/experience-card-preview";
import HomeSectionTabs, { type HomeSection } from "@/components/home/HomeSectionTabs";
import SimilarRecords from "./SimilarRecords";
import DiscoverSearchRoute from "@/app/discover/search/page";
import { DiscoverSearchContext, type SearchNavigation } from "@/components/discover-search/DiscoverSearchContext";
import PlantIndexPage from "@/app/plant/page";
import { PlantDirectoryContext, type PlantIndexProps } from "@/components/plant/PlantDirectoryContext";
import { refreshMemberGuideLibrary } from "@/lib/member-guide-cache";
import { PlantDetailContent } from "@/app/plant/[id]/page";
import { PlantInterestsContent } from "@/app/archive/interests/page";
import { emptyCloudTrash, fetchCloudTrash, requestCloudTrash, restoreCloudTrashItem, type CloudTrashItem } from "@/lib/cloud-trash";
import AndroidMarketDetailController from "@/components/market/AndroidMarketDetailController";
import ReadonlyPublicProjectDetail from "@/components/archive-ui/ReadonlyPublicProjectDetail";
import { readImageCapturedAt } from "@/lib/photo-metadata";
import { buildRecordPhotoGroups } from "@/lib/record-photo-batches";
import {
  getOfflineGuideKey,
  getOfflineGuideName,
  getOfflineGuideOverview,
  getOfflineGuideParameters,
  loadOfflineGuideDirectory,
  findOfflineGuideEntry,
  type OfflineGuideDirectoryEntry,
} from "@/lib/offline-guide-directory";
import { resolveExactSystemNameCandidate, type SystemNameCandidate } from "@/lib/system-name-candidates";

import { useLanguage } from "@/lib/i18n/useLanguage";
import { getArchiveCycleTerminology } from "@/lib/archive-cycle-terminology";
import { localDateTimeInputToIso, toLocalDateTimeInputValue } from "@/lib/date-time";
import { supabase } from "@/lib/supabase";
import { buildAuthEmailRedirect } from "@/lib/auth-return";
import { App as CapacitorApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { qaShareOrigin } from "@/lib/android-native-share";
import { Capacitor } from "@capacitor/core";
import { getAndroidConnectivitySnapshot, isAndroidOnline, recheckAndroidConnectivity,
  useAndroidConnectivityStatus } from "@/lib/android-connectivity";
import { getRecentArchiveBrowseItems, saveRecentArchiveBrowse } from "@/lib/recent-browse";
import {
  createCloudProjectTaxonomy, deleteCloudProjectTaxonomy, loadCloudProjectTaxonomy,
  mapLocalProjectTaxonomy, renameCloudProjectTaxonomy, type ProjectTaxonomyEntry,
} from "@/lib/android-project-taxonomy";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import { readCompleteOwnerCloudCatalog, rememberConfirmedCloudCatalog, readConfirmedCloudArchiveIds } from "@/lib/confirmed-cloud-catalog";
import { refreshCloudOfflineCacheForArchive, refreshCloudOfflineCaches, type CloudOfflineCacheArchiveSource } from "@/lib/cloud-offline-cache";
import {
  syncAndroidAllPendingCloudArchives,
  syncAndroidPendingCloudArchive,
  syncAndroidPendingCloudProject,
} from "@/lib/android-verified-pending-sync";
import { photoQualities, shortPhotoQualityLabel, defaultPhotoQuality, type PhotoQuality } from "@/lib/record-photo-quality";
import { buildAndroidCloudWorkspace, canOfferLocalCloudTransfer, type PendingCloudProject } from "@/lib/android-cloud-workspace";
import { discardUnattemptedPendingArchiveEdit } from "@/lib/pending-cloud-sync";
import { syncLocalArchiveToCloud, type LocalToCloudVisibility } from "@/lib/local-to-cloud-sync";
import { canAddLocalArchiveRecord } from "@/lib/local-archive-detail-adapters";
import { readCloudTaxonomySnapshot } from "@/lib/cloud-taxonomy-snapshot";
import { createLiveCloudArchive } from "@/lib/android-live-cloud-create";
import { canReadAndroidCloudWorkspace, chooseProjectSources, projectCreationDestinations, type CreationDestination, type QuickAddDraft, type QuickAddSource } from "@/lib/android-creation-capabilities";
import { formatStorage } from "@/lib/user-profile-shared";
import {
  hasActivePlus,
  canCreateMembershipContent,
  getUserTypeLabel,
  normalizeCloudTrialOfferRpcResult,
  normalizeMembershipRpcResult,
  type MyMembership,
} from "@/lib/membership";
import {
  createInitialDiscoveryDiversityState,
  fetchDiverseDiscoveryProjectBatch,
} from "@/lib/discover-diverse-project-feed";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";
import { fetchDiscoverExperienceCardSearchResults } from "@/lib/discover-search-data";
import { emptySearchFilters, SEARCH_BATCH_SIZE } from "@/lib/discover-search-types";
import type { ExperienceCardListItem } from "@/lib/experience-card-types";
import { DiscoverFilterBar } from "@/components/discover/DiscoverFilterBar";
import { DiscoverProjectGrid } from "@/components/discover/DiscoverProjectGrid";
import {
  type FilterMode,
  getDiscoverFilterOptions,
} from "@/lib/discover-types";
import PublicExperienceGallery from "@/components/experience-card/PublicExperienceGallery";
import MobileSearchField from "@/components/search/MobileSearchField";
import CategoryLabel from "@/components/ui/CategoryLabel";
import filterStyles from "@/components/ui/CategoryFilterRow.module.css";
import ProfileFlowersContent from "@/components/profile/ProfileFlowersContent";
import MyActivityPanel from "@/components/profile/MyActivityPanel";
import { ShellPageOptions } from "@/components/navigation/ShellPageOptions";
import FollowRoute from "@/app/follow/page";
import MarketPage from "@/app/market/page";
import { MyMarketPostsContent } from "@/app/market/mine/page";
import { NewMarketPostContent } from "@/app/market/new/page";
import { EditMarketPostContent } from "@/app/market/[id]/edit/page";
import AndroidExperienceCardDetail from "@/components/experience-card/AndroidExperienceCardDetail";
import MyVideoCardsContent from "@/components/video-card/MyVideoCardsContent";
import { VideoCardEditorContent } from "@/components/video-card/VideoCardEditor";
import CategorySortControl from "@/components/ui/CategorySortControl";
import { MyExperienceCardsContent } from "@/components/experience-card/MyExperienceCardsContent";
import { ExperienceCardContent } from "@/app/experience-cards/[id]/page";
import ExperienceCardEditor from "@/components/experience-card/ExperienceCardEditor";
import AndroidProfileController from "@/components/profile/AndroidProfileController";
import AndroidProfileInfoPage, { type AndroidProfileInfoKind } from "@/components/profile/AndroidProfileInfoPage";
import SpaceNotificationBell from "@/components/mobile/SpaceNotificationBell";
import NotificationsContent from "@/components/NotificationsContent";
import MembershipPage from "@/app/membership/page";
import MembershipPaymentPage from "@/app/membership/payment/page";
import { AndroidUpdateNotice } from "@/components/AppUpdateNotifier";
import AndroidAppUpdatePage from "@/app/app-update/page";
import AdminMembershipsPage from "@/app/admin/memberships/page";
import AdminGuideReviewPage from "@/app/admin/guides/page";
import AdminSupportPage from "@/app/admin/support/page";
import SupportCenter from "@/components/support/SupportCenter";
import { getReportTarget } from "@/lib/support-links";
import {
  DEFAULT_ARCHIVE_CATEGORY_DEPTHS,
  getCloudArchiveCategoryDepths,
  getLocalArchiveCategoryDepths,
  saveCloudArchiveCategoryDepths,
  saveLocalArchiveCategoryDepths,
  type ArchiveCategoryDepth,
  type ArchiveCategoryDepths,
  type ArchiveCategorySpace,
} from "@/lib/archive-category-settings";
import MobileNetworkUnavailableState from "@/components/mobile/MobileNetworkUnavailableState";
import { buildOfflineProfileSnapshot } from "@/lib/android-offline-profile";
import {
  liveCloudCardImageUrl,
  parseAndroidShellPath,
  resolveAndroidArchiveScreen,
} from "@/lib/android-shell-app-routes";
import {
  COMPLETED_LOGIN_FLOW_KINDS,
  COMPLETED_PROJECT_FLOW_KINDS,
  describeShellHistoryPush,
  marketDetailBackPopsToList,
  planCompletedShellFlow,
} from "@/lib/android-shell-history";

function FollowPage(props: Omit<React.ComponentProps<typeof ShellPageOptions>, "children">) {
  return <ShellPageOptions {...props}><FollowRoute /></ShellPageOptions>;
}

function DiscoverSearchPage(props: SearchNavigation) {
  const params = new URLSearchParams(props.initialSearch);
  if (params.get("type") === "records" && params.get("fromArchive") && params.get("tag")) {
    return <SimilarRecords key={props.initialSearch} search={props.initialSearch!} onBack={props.onBack} offlineContent={props.offlineContent} />;
  }
  return (
    <DiscoverSearchContext.Provider value={props}>
      <DiscoverSearchRoute />
    </DiscoverSearchContext.Provider>
  );
}

function PlantPage(props: PlantIndexProps) {
  return <PlantDirectoryContext.Provider value={props}><PlantIndexPage /></PlantDirectoryContext.Provider>;
}

const MAX_PHOTOS = 10;

type Language = "zh" | "en";
type ShellSourceFilter = "all" | "cloud" | "local";

// W5 keeps the online Android workspace focused on cloud projects and the
// existing pending-upload queue. Hiding the legacy source tabs does not delete
// local SAF data, cloud caches, or pending records.
function w5WorkspaceSources(auth: "checking" | "signed-out" | "signed-in" | "offline-owner-read"): ShellSourceFilter[] {
  // W5 online Android never exposes the S6 independent local-space source, even to guests.
  return auth === "checking" ? [] : ["cloud"];
}

type ShellSpaceProfile = {
  username: string | null;
  avatar_url: string | null;
  storage_used: number | null;
  storage_limit: number | null;
  account_number?: string | null;
  location?: string | null;
  country_code?: string | null;
  country_name?: string | null;
  region_name?: string | null;
  city_name?: string | null;
};

type ShellIdentityCache = {
  profile: ShellSpaceProfile | null;
  membership: MyMembership | null;
  experienceCardCount?: number;
  videoCardCount?: number;
};

const SHELL_IDENTITY_CACHE_PREFIX = "lifespace_shell_identity_v1:";

function readShellIdentityCache(userId?: string | null): ShellIdentityCache | null {
  if (!userId) return null;
  try {
    const raw = window.localStorage.getItem(`${SHELL_IDENTITY_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ShellIdentityCache>;
    return {
      profile: (parsed.profile || null) as ShellSpaceProfile | null,
      membership: (parsed.membership || null) as MyMembership | null,
      experienceCardCount: typeof parsed.experienceCardCount === "number" ? Math.max(0, parsed.experienceCardCount) : undefined,
      videoCardCount: typeof parsed.videoCardCount === "number" ? Math.max(0, parsed.videoCardCount) : undefined,
    };
  } catch {
    return null;
  }
}

function writeShellIdentityCache(userId: string, value: ShellIdentityCache) {
  try {
    window.localStorage.setItem(
      `${SHELL_IDENTITY_CACHE_PREFIX}${userId}`,
      JSON.stringify(value),
    );
  } catch {
    // Identity cache is optional; local projects and cloud caches stay usable.
  }
}

function clearShellIdentityCache(userId?: string | null) {
  if (!userId) return;
  try {
    clearCounts(userId);
    window.localStorage.removeItem(`${SHELL_IDENTITY_CACHE_PREFIX}${userId}`);
  } catch {
    // Explicit sign-out still clears in-memory identity even if storage is unavailable.
  }
}

const LOCAL_SPACE_VISIBILITY_KEY = "lifespace_android_show_local_space_v1";

function readLocalSpaceVisibilityPreference(): boolean | null {
  try {
    const value = window.localStorage.getItem(LOCAL_SPACE_VISIBILITY_KEY);
    if (value === "shown") return true;
    if (value === "hidden") return false;
  } catch {
    // Display preference is optional; project data remains untouched.
  }
  return null;
}

type CloudArchiveSummary = {
  ended_at?: string | null;
  id: string;
  title?: string | null;
  category?: string | null;
  system_name?: string | null;
  species_name_snapshot?: string | null;
  status?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  last_record_time?: string | null;
  latest_record_note?: string | null;
  record_count?: number | null;
  view_count?: number | null;
  cover_image_url?: string | null;
  coverPending?: boolean;
  coverMediaId?: string | null;
  cover_image_path?: string | null;
  cover_thumb_path?: string | null;
  display_cover_image_url?: string | null;
  display_cover_thumb_url?: string | null;
  is_public?: boolean | null;
  help_status?: string | null;
  sub_tag_id?: string | null;
  group_tag_id?: string | null;
};

type Screen =
  | { kind: "list" }
  | { kind: "welcome" }
  | { kind: "about" }
  | { kind: "register" }
  | { kind: "check-email"; email: string }
  | { kind: "new-project"; guide?: SystemNameCandidate; destination?: CreationDestination; returnGuide?: { kind: "plant-detail"; id: string } | { kind: "guide-detail"; guideKey: string; guideId?: string } }
  | { kind: "project-destination" }
  | { kind: "quick-add" }
  | { kind: "quick-add-record" }
  | { kind: "cloud-login"; returnTo: "choose-project" | "project-destination" | "list-cloud" | "profile" | "following" | "market-mine" | "market-new" | "interests" | "trash" | "local-transfer" | "membership-payment"; archiveId?: string; returnPath?: string }
  | { kind: "local-transfer"; archiveId: string }
  | { kind: "activity" }
  | { kind: "discover-search"; search?: string; fromSpace?: boolean }
  | { kind: "public-detail" }
  | { kind: "experience" }
  | { kind: "video-cards" }
  | { kind: "video-editor"; id?: string }
  | { kind: "my-experience" }
  | { kind: "experience-new"; search?: string }
  | { kind: "experience-detail"; id: string; returnTo?: "my-experience" }
  | { kind: "following" }
  | { kind: "market" }
  | { kind: "market-mine" }
  | { kind: "market-new"; search?: string }
  | { kind: "market-edit"; id: string }
  | { kind: "market-detail"; id: string }
  | { kind: "planting-timing" }
  | { kind: "guides"; initialGuideSearch?: string }
  | { kind: "interests"; section: string }
  | { kind: "plant-detail"; id: string }
  | { kind: "guide-detail"; guideKey: string; guideId?: string }
  | { kind: "profile"; module?: "backup" }
  | { kind: "adoption-sources"; sent: boolean }
  | { kind: "project-categories" }
  | { kind: "recent" }
  | { kind: "notifications" }
  | { kind: "profile-activity" }
  | { kind: "trash" }
  | { kind: "membership-overview" }
  | { kind: "membership-payment" }
  | { kind: "membership-benefits" }
  | { kind: "data-security" }
  | { kind: "legal" }
  | { kind: "legal-page"; id: string }
  | { kind: "feedback" }
  | { kind: "report"; target: string }
  | { kind: "app-update" }
  | { kind: "admin-memberships" }
  | { kind: "admin-guides" }
  | { kind: "admin-support" }
  | { kind: "settings" }
  | { kind: "user-space"; id: string }
  | { kind: "choose-project" }
  | { kind: "detail"; archiveId: string }
  | { kind: "cloud-detail"; archiveId: string }
  | { kind: "public-cloud-detail"; archiveId: string; back: "list" | "activity" | "discover-search" | "experience" | "following" | "market" }
  | { kind: "edit-project"; archiveId: string }
  | { kind: "new-record"; archiveId: string }
  | { kind: "edit-record"; archiveId: string; recordId: string };

const text = {
  zh: {
    mySpace: "我的空间", settings: "设置", language: "语言", all: "全部", cloud: "云空间", local: "本地", project: "项目",
    home: "首页", follow: "关注", market: "集市", me: "我", guides: "指引", discover: "发现", experience: "经验",
    cloudUnavailable: "当前未联网，云端内容暂不可用", needNetwork: "需要联网", webOnly: "此功能暂需在网页中使用", cloudProjects: "云端项目", cloudLoading: "正在读取云端项目…",
    cloudLoadFailed: "云端项目读取失败，请稍后重试。", cloudSignIn: "登录后可查看云端项目",
    localSpaceOff: "本地空间已关闭，请在用户信息中启用本地空间。",
    offlineCopies: "云端缓存副本",     cacheNotReady: "请联网查看此项目。", cloudCacheReadOnly: "云端已有记录离线只读；新增记录先保存本机，联网后手动上传。", noCachedProjects: "请联网查看项目。",
    pendingUpload: "本机有修改等待上传到原云端项目", uploadNow: "现在上传", later: "稍后",
    uploading: "正在上传…", uploadFailed: "上传未完成，请重试",
    login: "登录", logout: "退出登录", email: "邮箱", password: "密码", loginFailed: "登录失败", captchaRequired: "请先完成人机验证",
    camera: "拍照", album: "从相册添加", chooseProject: "选择项目",
    guideSearch: "搜索指引名称", guideHint: "选择指引，也可以填写自定义名称", details: "详情", properties: "属性",
    guideOverview: "基础概要", basicReferences: "基础参考", createFromGuide: "按此指引新建项目",
    guideOfflineNotice: "离线可查看基础概要；完整实操、经验卡和关联项目请联网后查看。",
    guideSignInRequired: "联网登录／注册后可查看基础概要。", guideUnavailable: "这条离线指引暂时不可用。",
    ongoing: "进行中", ended: "已结束", period: "项目分期", enablePeriod: "开启分期", periodDate: "期次开始日期", status: "项目状态", visibility: "可见范围", private: "私密",
    photoLimit: "每次最多选择10张，可分多次添加", removePhoto: "移除照片",
    brand: "有时·耕作",
    offlineMode: "本地离线模式",
    offlineTitle: "当前离线，本地记录可用",
    offlineBody: "项目、记录和照片先保存在本机。联网后可手动上传待上传的云端内容；明确选择本地免费使用的项目不会自动上传。",
    migrationWarning: "旧版本地资料暂未完成迁移。现有资料不会被删除，请稍后重新打开 App 再试。",
    safConnectWarning: "本地资料文件夹尚未连接。如已有 LifeSpace 资料，请选择原来的 Documents/LifeSpace 文件夹。",
    safConnectAction: "授权访问",
    safRegrantWarning: "本地资料文件夹的授权已失效。请重新授权原文件夹，资料不会被重建或覆盖。",
    safRegrantAction: "重新授权原文件夹", safRegranting: "正在验证原文件夹…",
    safRegrantCanceled: "已取消授权，原资料未改变；可以再次尝试。",
    safRegrantWrong: "请选择原来的 LifeSpace 资料文件夹；原资料未改变。",
    safRegrantFailed: "无法验证原文件夹及本地空间身份，原资料未改变；请检查目录后重试。",
    reconnect: "重新连接云端",
    newProject: "新建项目",
    localProjects: "本地项目",
    noProjects: "还没有本地项目",
    noProjectsHint: "断网时也可以先创建，内容会保存在这台设备。",
    records: "条记录",
    photos: "张照片",
    unownedTitle: "发现登录前创建的本地项目",
    unownedBody: "可以归入当前账号在本机的项目列表；这不会上传云端。",
    claim: "归入我的本地项目",
    back: "返回",
    edit: "编辑",
    remove: "删除",
    addRecord: "新建记录",
    noRecords: "暂无记录",
    projectInfo: "项目信息",
    title: "项目名称",
    category: "项目分类",
    systemName: "关联指引",
    source: "来源（选填）",
    note: "备注（选填）",
    recordNote: "记录内容",
    recordTime: "记录时间",
    selectPhotos: "照片（最多 10 张）",
    photoHint: "点击后可选择相机或相册；照片会压缩后保存在本机。",
    save: "保存",
    cancel: "取消",
    saving: "保存中…",
    loading: "加载中…",
    requiredProject: "请填写项目名称和对象名称。",
    requiredRecord: "请填写记录内容或添加照片。",
    createSuccess: "项目已创建",
    pendingProjectTitle: "新建离线项目",
    destinationPendingCloud: "待同步云端项目",
    destinationLocalOnly: "本地免费使用",
    destinationHint: "待同步项目恢复网络后会自动创建云端项目；本地免费项目不会自动上传。",
    updateSuccess: "已保存",
    deleteProjectConfirm: "确定删除这个本地项目及其全部记录和照片吗？此操作无法撤销。",
    deleteRecordConfirm: "确定删除这条本地记录及其照片吗？此操作无法撤销。",
    deleted: "已删除",
    migrated: "升级前的本地资料已保留",
    readFailed: "无法读取本地资料。",
    plant: "种植",
    system: "农设",
    insect_fish: "虫鱼",
    other: "其他",
  },
  en: {
    mySpace: "My space", settings: "Settings", language: "Language", all: "All", cloud: "Cloud", local: "Local", project: "Project",
    home: "Home", follow: "Following", market: "Market", me: "Me", guides: "Guides", discover: "Discover", experience: "Experience",
    cloudUnavailable: "Cloud content is unavailable while offline", needNetwork: "A network connection is required", webOnly: "This feature is currently available on the website", cloudProjects: "Cloud projects", cloudLoading: "Loading cloud projects…",
    cloudLoadFailed: "Could not load cloud projects. Try again later.", cloudSignIn: "Sign in to view cloud projects",
    localSpaceOff: "Local space is off. Enable local space in your profile.",
    offlineCopies: "Cached cloud copy", cacheNotReady: "Connect to view this project.", cloudCacheReadOnly: "Existing cloud records are read-only offline. New records stay on this device and you can upload them after reconnecting.", noCachedProjects: "Connect to view projects.",
    pendingUpload: "This device has changes waiting to upload to the original cloud project", uploadNow: "Upload now", later: "Later",
    uploading: "Uploading…", uploadFailed: "Some changes are still pending",
    login: "Sign in", logout: "Sign out", email: "Email", password: "Password", loginFailed: "Sign-in failed", captchaRequired: "Complete the verification first",
    camera: "Camera", album: "Gallery", chooseProject: "Choose project",
    guideSearch: "Search guides", guideHint: "Choose a guide or enter your own name", details: "Details", properties: "Properties",
    guideOverview: "Basic overview", basicReferences: "Basic references", createFromGuide: "Start a project from this guide",
    guideOfflineNotice: "The basic overview is available offline. Reconnect for full practice guidance, experience cards, and related projects.",
    guideSignInRequired: "Reconnect and log in or register to view the basic overview.", guideUnavailable: "This offline guide is temporarily unavailable.",
    ongoing: "Ongoing", ended: "Ended", period: "Project periods", enablePeriod: "Enable periods", periodDate: "Period start date", status: "Project status", visibility: "Visibility", private: "Private",
    photoLimit: "Select up to 10 at a time; add more later", removePhoto: "Remove photo",
    brand: "LifeSpace",
    offlineMode: "Local offline mode",
    offlineTitle: "Cloud is temporarily unavailable. Local records still work.",
    offlineBody: "Projects, records and photos are saved on this device first. Upload pending cloud changes manually after reconnecting. Projects you mark as local-only stay local.",
    migrationWarning: "Previous local data has not finished migrating. Nothing was deleted; reopen the app later to retry.",
    safConnectWarning: "Your local data folder is not connected. If you have LifeSpace data, select the original Documents/LifeSpace folder.",
    safConnectAction: "Grant access",
    safRegrantWarning: "Access to your local data folder was lost. Reauthorize the original folder; existing data will not be replaced.",
    safRegrantAction: "Reauthorize original folder", safRegranting: "Checking original folder…",
    safRegrantCanceled: "Authorization canceled. Your data is unchanged; try again when ready.",
    safRegrantWrong: "Select the original LifeSpace data folder. Your data is unchanged.",
    safRegrantFailed: "The original folder and local space could not be verified. Your data is unchanged; check the folder and retry.",
    reconnect: "Reconnect to cloud",
    newProject: "New local project",
    localProjects: "Local projects",
    noProjects: "No local projects yet",
    noProjectsHint: "You can create one offline and keep it on this device.",
    records: "records",
    photos: "photos",
    unownedTitle: "Projects created before sign-in found",
    unownedBody: "Add them to this account's local list. Nothing will be uploaded.",
    claim: "Add to my local projects",
    back: "Back",
    edit: "Edit",
    remove: "Delete",
    addRecord: "New record",
    noRecords: "No records yet",
    projectInfo: "Project details",
    title: "Project name",
    category: "Project category",
    systemName: "Variety / subject / method",
    source: "Source (optional)",
    note: "Notes (optional)",
    recordNote: "Record notes",
    recordTime: "Record time",
    selectPhotos: "Photos (up to 10)",
    photoHint: "Choose Camera or Gallery. Photos are compressed and stored on this device.",
    save: "Save",
    cancel: "Cancel",
    saving: "Saving…",
    loading: "Loading…",
    requiredProject: "Enter a project name and subject name.",
    requiredRecord: "Enter notes or add photos.",
    createSuccess: "Project created",
    pendingProjectTitle: "New offline project",
    destinationPendingCloud: "Pending cloud project",
    destinationLocalOnly: "Local free use",
    destinationHint: "Pending cloud projects create a cloud archive after reconnect. Local-only projects are never uploaded automatically.",
    updateSuccess: "Saved",
    deleteProjectConfirm: "Delete this local project and all of its records and photos? This cannot be undone.",
    deleteRecordConfirm: "Delete this local record and its photos? This cannot be undone.",
    deleted: "Deleted",
    migrated: "Local data from the previous version was preserved",
    readFailed: "Could not read local data.",
    plant: "Plants",
    system: "Methods",
    insect_fish: "Ecology",
    other: "Other",
  },
} as const;

function getLanguage(): Language {
  try {
    const value = window.localStorage.getItem("lang");
    if (value === "en" || value === "zh") return value;
  } catch {
    // Default to Chinese when browser storage is unavailable.
  }
  return navigator.language.toLowerCase().startsWith("en") ? "en" : "zh";
}

function formatDate(value: string | null | undefined, language: Language) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language === "en" ? "en" : "zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function toDateTimeLocal(value?: string | null) {
  return toLocalDateTimeInputValue(value || new Date());
}

function BlobImage({ image, className, alt }: {
  image?: LocalImage | null;
  className?: string;
  alt: string;
}) {
  const [url, setUrl] = useState("");
  const validBlob = normalizeLocalImageBlob(image?.blob, image?.mime_type);

  useEffect(() => {
    const blob = normalizeLocalImageBlob(image?.blob, image?.mime_type);
    if (!blob) return;
    let nextUrl: string;
    try {
      nextUrl = URL.createObjectURL(blob);
    } catch {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) setUrl(nextUrl); });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(nextUrl);
    };
  }, [image]);

  return validBlob && url ? <img src={url} alt={alt} className={className} /> : null;
}

function OfflineProjectCategorySettings({
  ownerUserId,
  online,
  cloudUserId,
  onBack,
}: {
  ownerUserId: string;
  online: boolean;
  cloudUserId: string | null;
  onBack: () => void;
}) {
  const { language } = useLanguage();
  const [activeSpace, setActiveSpace] = useState<ArchiveCategorySpace>(
    () => "cloud",
  );
  const [localDepths, setLocalDepths] = useState<ArchiveCategoryDepths>(() =>
    getLocalArchiveCategoryDepths(ownerUserId),
  );
  const [saving, setSaving] = useState(false);
  const [cloudDepths, setCloudDepths] = useState<ArchiveCategoryDepths>({ ...DEFAULT_ARCHIVE_CATEGORY_DEPTHS });
  const [cloudLoading, setCloudLoading] = useState(false);
  const [error, setError] = useState("");
  const cloudAvailable = online && cloudUserId === ownerUserId;
  useEffect(() => {
    if (!cloudAvailable || activeSpace !== "cloud") return;
    let active = true;
    setCloudLoading(true);
    setError("");
    void getCloudArchiveCategoryDepths(ownerUserId).then((depths) => {
      if (active) setCloudDepths(depths);
    }).catch((cause) => {
      if (active) setError(language === "zh" ? "操作未确认，请刷新查看后再试。" : "Operation unconfirmed. Refresh before trying again.");
    }).finally(() => { if (active) setCloudLoading(false); });
    return () => { active = false; };
  }, [activeSpace, cloudAvailable, ownerUserId]);

  function updateDepth(category: ArchiveCategory, depth: ArchiveCategoryDepth) {
    if (activeSpace === "cloud") setCloudDepths((current) => ({ ...current, [category]: depth }));
    else setLocalDepths((current) => ({ ...current, [category]: depth }));
  }

  async function save() {
    if (activeSpace === "cloud" && (!cloudAvailable || cloudLoading || error)) return;
    setSaving(true);
    setError("");
    try {
      if (activeSpace === "cloud") await saveCloudArchiveCategoryDepths(ownerUserId, cloudDepths);
      else await saveLocalArchiveCategoryDepths(localDepths, ownerUserId);
    } catch (cause) {
      setError(language === "zh" ? "操作未确认，请刷新查看后再试。" : "Operation unconfirmed. Refresh before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProjectCategorySettingsView
      activeSpace={activeSpace}
      onSpaceChange={setActiveSpace}
      depths={activeSpace === "local" ? localDepths : cloudDepths}
      saving={saving}
      loading={activeSpace === "cloud" && cloudLoading}
      error={error}
      cloudRequiresNetwork={!cloudAvailable}
      onToggleDepth={updateDepth}
      onSave={() => void save()}
      onBack={onBack}
    />
  );
}

function showShellConnection(kind: Screen["kind"], hasIdentity: boolean) {
  if (kind === "detail" || kind.endsWith("-detail") || ["guides", "planting-timing"].includes(kind)) return false;
  // The workspace already shows connectivity beside the membership.
  if (kind === "list") return !hasIdentity;
  return kind !== "my-experience" && kind !== "video-cards";
}

function useSpaceConnectionLabel(connection: ReturnType<typeof useAndroidConnectivityStatus>, language: string) {
  const disconnected = connection.transportStatus === "disconnected";
  const online = connection.status === "online";
  const interrupted = disconnected || connection.status === "offline";
  const [phase, setPhase] = useState<"idle" | "offline" | "restored">(interrupted ? "offline" : "idle");
  useEffect(() => {
    if (interrupted) setPhase("offline");
    else if (online && phase === "offline") setPhase("restored");
    else if (!online && phase === "restored") setPhase("offline");
    else if (phase === "restored") {
      const timer = window.setTimeout(() => setPhase("idle"), 2000);
      return () => window.clearTimeout(timer);
    }
  }, [interrupted, online, phase]);

  if (disconnected) return language === "zh" ? "离线" : "Offline";
  if (connection.status === "offline") return language === "zh" ? "离线" : "Offline";
  if (!online && phase === "offline") return language === "zh" ? "连接中…" : "Connecting…";
  if (online && phase !== "idle") return language === "zh" ? "已联网" : "Back online";
  return null;
}

function App() {
  const { language, setLanguage } = useLanguage();
  const copy = text[language];
  const [screen, setScreenState] = useState<Screen>({ kind: "list" });
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const shellStackRef = useRef<Screen[]>([{ kind: "list" }]);
  const replaceCompletedFlowRef = useRef(false);
  const pendingFlowRef = useRef<null | { landedCount: number; apply: () => void }>(null);
  const marketDetailSourceKindRef = useRef<string | null>(null);
  const [quickAddDraft, setQuickAddDraft] = useState<QuickAddDraft | null>(null);
  const draftDestination = useRef<Screen | null>(null);
  const [detailAddRecordRequest, setDetailAddRecordRequest] = useState<{ archiveId: string; nonce: number } | null>(null);
  const [chooseCategory, setChooseCategory] = useState("");
  const [chooseName, setChooseName] = useState("");
  const [chooseProjectSelection, setChooseProjectSelection] = useState<null | { source: "cloud" | "local"; id: string }>(null);
  const [chooseProjectExpanded, setChooseProjectExpanded] = useState<{ cloud: boolean; local: boolean }>({ cloud: false, local: false });
  const [trashMoveConfirm, setTrashMoveConfirm] = useState<null | { message: string; action: () => void }>(null);
  const [pendingCancelTarget, setPendingCancelTarget] = useState<null | { key: string; archiveId: string; ownerId: string; creating: boolean; screen: Screen }>(null);
  const quickGallery = useRef<HTMLInputElement>(null);
  async function acceptQuickAddImageFiles(images: File[], source: QuickAddSource) {
    const validImages = images.filter((file) => file.type.startsWith("image/"));
    if (validImages.length > MAX_PHOTOS) showToast(copy.photoLimit);
    const files = validImages.slice(0, MAX_PHOTOS);
    if (!files.length) return;
    const capturedAt = await Promise.all(files.map(async (file) => {
      const metadataTime = await readImageCapturedAt(file).catch(() => null);
      return metadataTime || (source === "camera" ? new Date(file.lastModified || Date.now()).toISOString() : null);
    }));
    setQuickAddDraft({ files, capturedAt, source, note: "" });
    setScreen({ kind: "quick-add-record" });
  }
  async function acceptQuickAddFiles(list: FileList | null, source: QuickAddSource) {
    await acceptQuickAddImageFiles(Array.from(list || []), source);
  }
  async function openQuickAddAlbum() {
    if (!isAndroidRecordGallery()) { quickGallery.current?.click(); return; }
    try {
      const { files, truncated } = await pickAndroidRecordPhotos();
      if (truncated) showToast(copy.photoLimit);
      await acceptQuickAddImageFiles(files, "gallery");
    } catch {
      showToast(language === "zh" ? "无法读取图库照片。" : "Unable to read gallery photos.");
    }
  }
  function skipQuickAddPhotos() {
    setQuickAddDraft({ files: [], capturedAt: [], source: "camera", note: "" });
    setScreen({ kind: "quick-add-record" });
  }
  const [categoryFilter, setCategoryFilter] = useState<ArchiveCategory | "all">("all");
  const [subcategoryFilter, setSubcategoryFilter] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [directory, setDirectory] = useState(loadOfflineGuideDirectory);
  useEffect(() => {
    const update = () => setDirectory(loadOfflineGuideDirectory());
    window.addEventListener("lifespace-guide-directory-updated", update);
    return () => window.removeEventListener("lifespace-guide-directory-updated", update);
  }, []);
  const pendingScroll = useRef<number | null>(null);
  function restoreShellScroll(value: unknown) {
    const parsed = Number(value);
    pendingScroll.current = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  useLayoutEffect(() => {
    const top = pendingScroll.current;
    if (top === null) return;
    pendingScroll.current = null;
    window.scrollTo({ top, behavior: "instant" });
  }, [screen]);

  const recentScroll = useRef(new Map<string, number>());
  function listScrollKey(kind: Screen["kind"]) {
    if (!previewOwner && ["activity", "experience", "market"].includes(kind)) return JSON.stringify([null, language, kind]);
    return previewOwner && ["list", "activity", "experience", "guides", "my-experience", "video-cards", "following", "market", "market-mine"].includes(kind)
      ? JSON.stringify([previewOwner, language, kind]) : null;
  }
  const profileExitSave = useRef<(() => Promise<boolean>) | null>(null);
  const profileLeaving = useRef(false);
  function deferProfileExit(leave: () => void) {
    const save = profileExitSave.current;
    if (screenRef.current.kind !== "profile" || !save) return false;
    if (!profileLeaving.current) {
      profileLeaving.current = true;
      void save().then(ok => {
        profileLeaving.current = false;
        if (ok && screenRef.current.kind === "profile") {
          profileExitSave.current = null;
          leave();
        }
      });
    }
    return true;
  }
  function setScreen(next: Screen, replace = false) {
    if (deferProfileExit(() => setScreen(next, replace))) return;
    const leaving = screenRef.current;
    draftDestination.current = next.kind === "cloud-detail" && quickAddDraft &&
      (leaving.kind === "choose-project" || leaving.kind === "new-project" || replaceCompletedFlowRef.current) ? next : null;
    const previousKey = listScrollKey(leaving.kind);
    if (previousKey) recentScroll.current.set(previousKey, window.scrollY);
    const replacing = replace || replaceCompletedFlowRef.current;
    if (replacing) {
      if (shellStackRef.current.length === 0) shellStackRef.current.push(next);
      else shellStackRef.current[shellStackRef.current.length - 1] = next;
    } else {
      shellStackRef.current.push(next);
    }
    if (next.kind === "market-detail" && leaving.kind !== "market-edit") marketDetailSourceKindRef.current = leaving.kind;
    const step = describeShellHistoryPush({
      replace: replacing,
      current: window.history.state,
      liveScreen: leaving,
      next,
      scrollY: window.scrollY,
    });
    if (step.mode === "replace") {
      window.history.replaceState(step.state, "", `#${next.kind}`);
    } else {
      window.history.replaceState(step.replaceCurrent, "", window.location.href);
      window.history.pushState(step.pushed, "", `#${next.kind}`);
    }
    screenRef.current = next;
    setScreenState(next);
    const savedTop = recentScroll.current.get(listScrollKey(next.kind) ?? "");
    restoreShellScroll(savedTop);
  }

  function backFromMarketDetail() {
    if (marketDetailBackPopsToList(marketDetailSourceKindRef.current)) {
      marketDetailSourceKindRef.current = null;
      goBackInShell({ kind: "market" });
      return;
    }
    setScreen({ kind: "market" });
  }

  function goBackInShell(fallback: Screen = { kind: "profile" }) {
    if (window.history.state?.offlineScreen && window.history.length > 1) {
      window.history.back();
      return;
    }
    setScreen(fallback, true);
  }
  function returnFromRecordEditor(archiveId: string) {
    const prior = shellStackRef.current.at(-2);
    if (prior && ((prior.kind === "detail" && prior.archiveId === archiveId) ||
        (prior.kind === "cloud-detail" && cloudPendingDetail?.archive.id === archiveId && prior.archiveId === cloudPendingDetail.archive.source_cloud_archive_id))) {
      goBackInShell(prior);
      return;
    }
    openDetail(archiveId);
  }
  function cancelNewProject() {
    const current = screenRef.current;
    if (current.kind === "new-project" && current.returnGuide) {
      const prior = shellStackRef.current.at(-2);
      if (prior && JSON.stringify(prior) === JSON.stringify(current.returnGuide)) goBackInShell(current.returnGuide);
      else setScreen(current.returnGuide, true);
      return;
    }
    setQuickAddDraft(null);
    goList();
  }
  function openCloudLogin(returnTo: Extract<Screen, { kind: "cloud-login" }>["returnTo"], archiveId?: string, returnPath?: string) {
    if (!online) {
      const state = getAndroidConnectivitySnapshot();
      showToast(connectionNotice(state, language));
      if (state.status === "offline") void recheckAndroidConnectivity();
      return;
    }
    setScreen({ kind: "cloud-login", returnTo, archiveId, returnPath });
  }

  function returnToProfile() {
    const profileChild = [
      "adoption-sources", "project-categories", "recent", "profile-activity", "trash", "membership-payment",
      "membership-benefits", "data-security", "legal", "feedback", "app-update",
      "settings", "about", "admin-memberships", "admin-guides", "admin-support",
    ].includes(screen.kind);
    if (profileChild) {
      goBackInShell({ kind: "profile" });
      return;
    }
    setScreen({ kind: "profile" });
  }
  function finishCompletedFlow(flowKinds: ReadonlySet<string>, destinationKind: string, run: () => void) {
    const plan = planCompletedShellFlow(shellStackRef.current, destinationKind, flowKinds);
    const apply = () => {
      replaceCompletedFlowRef.current = plan.replace;
      try { run(); }
      finally { replaceCompletedFlowRef.current = false; }
    };
    if (plan.go === 0) {
      apply();
      return;
    }
    pendingFlowRef.current = { landedCount: plan.landedCount, apply };
    window.history.go(plan.go);
  }
  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    window.history.replaceState({ offlineScreen: { kind: "list" }, scrollY: 0 }, "", "#list");
    const back = (event: PopStateEvent) => {
      if (deferProfileExit(() => window.history.back())) {
        window.history.pushState({ offlineScreen: screenRef.current, scrollY: window.scrollY }, "", "#profile");
        return;
      }
      if (pendingFlowRef.current) {
        const job = pendingFlowRef.current;
        pendingFlowRef.current = null;
        const landed = shellStackRef.current.slice(0, job.landedCount);
        shellStackRef.current = landed.length ? landed : [{ kind: "list" }];
        screenRef.current = shellStackRef.current[shellStackRef.current.length - 1];
        job.apply();
        return;
      }
      if (document.visibilityState === "hidden") {
        const nextKind = event.state?.offlineScreen?.kind;
        if (!nextKind || nextKind === screenRef.current.kind) return;
      }
      const next = event.state?.offlineScreen || { kind: "list" };
      const top = shellStackRef.current[shellStackRef.current.length - 1];
      if (!top || top.kind !== next.kind) {
        if (shellStackRef.current.length > 1) shellStackRef.current.pop();
        if (shellStackRef.current.length === 0) shellStackRef.current.push(next);
        else shellStackRef.current[shellStackRef.current.length - 1] = next;
      }
      screenRef.current = next;
      setScreenState(next);
      restoreShellScroll(event.state?.scrollY);
    };
    window.addEventListener("popstate", back);
    // The activity back callback consumes the key. Without a listener it only
    // calls WebView.goBack when canGoBack() is true, which misses this
    // document's pushState history, so the system key does nothing. ADB
    // KEYCODE_BACK and the nav-bar key both arrive here while this activity
    // is resumed; a key injected into a system save sheet does not.
    let disposed = false;
    let nativeBack: { remove: () => Promise<void> } | undefined;
    let nativeRestored: { remove: () => Promise<void> } | undefined;
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
      // Capacitor retains an Activity result delivered while the WebView was
      // dead. Only store its request-bound metadata: no route or cloud write.
      void CapacitorApp.addListener("appRestoredResult", (event) => {
        rememberRestoredCloudPickerResult(event);
      }).then((handle) => {
        if (disposed) void handle.remove();
        else nativeRestored = handle;
      }).catch(() => undefined);
      void CapacitorApp.addListener("backButton", () => {
        const overlayOpen = document.documentElement.dataset.mobileOverlayOpen === "true";
        const canPopShell = Boolean(window.history.state?.offlineScreen) && window.history.length > 1;
        if (window.history.length > 1 && (overlayOpen || canPopShell)) window.history.back();
      }).then((handle) => {
        if (disposed) void handle.remove();
        else nativeBack = handle;
      });
    }
    return () => {
      disposed = true;
      window.history.scrollRestoration = previousRestoration;
      window.removeEventListener("popstate", back);
      if (nativeBack) void nativeBack.remove();
      if (nativeRestored) void nativeRestored.remove();
    };
  }, []);
  const [owner, setOwner] = useState<StoredLocalOwnerContext | null>(() =>
    loadRememberedLocalOwnerContext(),
  );
  const [spaceProfile, setSpaceProfile] = useState<ShellSpaceProfile | null>(null);
  const [membership, setMembership] = useState<MyMembership | null>(null);
  const [experienceCardCount, setExperienceCardCount] = useState<number>();
  const [videoCardCount, setVideoCardCount] = useState<number>();
  const [archives, setArchives] = useState<LocalArchiveSummary[]>([]);
  const [cloudCaches, setCloudCaches] = useState<LocalArchiveSummary[]>([]);
  const [sourceFilter, setSourceFilter] = useState<ShellSourceFilter>("cloud");

  const [unownedCount, setUnownedCount] = useState(0);
  const [detail, setDetail] = useState<LocalArchiveDetail | null>(null);
  const [cloudPendingDetail, setCloudPendingDetail] = useState<LocalArchiveDetail | null>(null);
  const detailLoadRequestRef = useRef(0);
  const resolvedDetailScreen = useRef<Screen | null>(null);
  const [detailStatus, setDetailStatus] = useState<"idle" | "loading" | "ready" | "not-found" | "forbidden" | "error">("idle");
  const [loading, setLoading] = useState(true);
  const [localStartupFailure, setLocalStartupFailure] = useState<"error" | "timeout" | null>(null);
  const [firstUseChecked, setFirstUseChecked] = useState(false);
  const firstUseCheckStarted = useRef(false);
  const [migrationWarning, setMigrationWarning] = useState(false);
  const [safRegrantNeeded, setSafRegrantNeeded] = useState(false);
  const [safConnectionMissing, setSafConnectionMissing] = useState(false);
  const safConnectAttempted = useRef(false);
  const safConnectRunning = useRef(false);
  const [safRegrantRunning, setSafRegrantRunning] = useState(false);
  const [safRegrantError, setSafRegrantError] = useState("");
  const serviceConnectivity = useAndroidConnectivityStatus();
  const online = serviceConnectivity.status === "online";
  const auth = useAndroidAuthState();
  useEffect(() => clearOwnerTimelineCache, [auth.sessionUserId, auth.explicitSignedOut]);
  const prepareLogin = AUTH_CAPTCHA_ENABLED && online && auth.status === "signed-out" &&
    ["welcome", "list", "profile", "about"].includes(screen.kind);
  const cloudUserId = auth.status === "signed-in" ? auth.sessionUserId : null;
  const previewOwner = online && auth.verification === "verified"
    ? cloudUserId
    : resolveAndroidReadOwner(auth)?.userId ?? null;
  useEffect(() => { if (auth.explicitSignedOut) { clearFirstScreens(); recentScroll.current.clear(); } }, [auth.explicitSignedOut]);
  useEffect(removeRedundantPreviews, []);
  const listScope = online && cloudUserId && auth.verification === "verified" &&
    ["following", "list", "activity", "my-experience", "video-cards"].includes(screen.kind)
    ? JSON.stringify([cloudUserId, language]) : "";
  const projectScope = online && cloudUserId && auth.verification === "verified" && !auth.explicitSignedOut &&
    ["list", "activity", "following", "market", "my-experience", "video-cards", "cloud-detail"].includes(screen.kind)
    ? JSON.stringify([cloudUserId, language]) : "";
  const keepMarket = useRecentlyVisibleList(screen.kind === "market",
    online && cloudUserId && auth.verification === "verified" && !auth.explicitSignedOut &&
    ["market", "market-detail", "activity", "following", "list", "my-experience", "video-cards"].includes(screen.kind)
      ? JSON.stringify([cloudUserId, language]) : "");
  const keepProjects = useRecentlyVisibleList(screen.kind === "list", projectScope);
  const keepFollowing = useRecentlyVisibleList(screen.kind === "following", listScope);
  const keepExperience = useRecentlyVisibleList(screen.kind === "my-experience", listScope);

  const [cloudTrialAccess, setCloudTrialAccess] = useState<{
    userId: string;
    lifecycle: string;
  } | null>(null);
  const [loadedCloudOwner, setLoadedCloudOwner] = useState<string | null>(null);
  const loadedOwnerRef = useRef(loadedCloudOwner);
  loadedOwnerRef.current = loadedCloudOwner;
  const [cloudArchives, setCloudArchives] = useState<CloudArchiveSummary[]>([]);
  const [ownerStats,setOwnerStats] = useState<{owner:string; counts:OwnerCounts}>();
  useEffect(() => {
    if (!online || !cloudUserId || loadedCloudOwner !== cloudUserId || !cloudArchives.length) return;
    let active = true;
    const validOwner = () => {
      const current = getAndroidAuthSnapshot();
      return active && current.status === "signed-in" && !current.explicitSignedOut &&
        current.verification === "verified" && current.sessionUserId === cloudUserId;
    };
    if (!validOwner()) return;
    setOwnerStats({owner:cloudUserId,counts:mergeCounts(cloudUserId, cloudArchives)});
    const ids = cloudArchives.map(row => row.id);
    const batches = [];
    for (let offset=0; offset<ids.length; offset+=100) {
      batches.push(supabase.from("archive_follower_counts").select("archive_id,follower_count")
        .eq("owner_id",cloudUserId).in("archive_id",ids.slice(offset,offset+100)));
    }
    void Promise.all(batches).then(results => {
      if (!validOwner() || results.some(result=>result.error)) return;
      const followers = new Map<string,number>();
      for (const result of results) for (const row of result.data || []) followers.set(row.archive_id,Number(row.follower_count));
      setOwnerStats({owner:cloudUserId,counts:mergeCounts(cloudUserId, cloudArchives, followers)});
    }).catch(()=>{ /* Preserve the last known totals on a transient failure. */ });
    return () => { active=false; };
  }, [online,cloudUserId,loadedCloudOwner,cloudArchives,auth.verification]);
  const [cloudTaxonomy, setCloudTaxonomy] = useState<ProjectTaxonomyEntry[]>([]);
  const [localTaxonomy, setLocalTaxonomy] = useState<ProjectTaxonomyEntry[]>([]);
  const [cloudDepths, setCloudDepths] = useState<ArchiveCategoryDepths>({ ...DEFAULT_ARCHIVE_CATEGORY_DEPTHS });
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const [pendingSync, setPendingSync] = useState<PendingCloudSyncSummary[]>([]);
  const [syncingArchiveId, setSyncingArchiveId] = useState<string | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);
  const [uploadFeedback, setUploadFeedback] = useState<UploadFeedback>();
  const [transferVisibility, setTransferVisibility] = useState<LocalToCloudVisibility>("private");
  const [transferRunning, setTransferRunning] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [activityItems, setActivityItems] = useState<DiscoveryProjectFeedItem[]>([]);
  const marketTitle = useRef<{ id: string; owner: string | null; title: string } | null>(null);
  const [publicDetailItem, setPublicDetailItem] = useState<DiscoveryProjectFeedItem | null>(null);
  useEffect(() => { setPublicDetailItem(null); marketTitle.current = null; }, [previewOwner]);
  const [publicDetailBack, setPublicDetailBack] = useState<"activity" | "discover-search">("activity");
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const [experienceItems, setExperienceItems] = useState<ExperienceCardListItem[]>([]);
  const [experienceLoading, setExperienceLoading] = useState(false);
  const [experienceError, setExperienceError] = useState(false);
  const [activityFilterMode, setActivityFilterMode] = useState<FilterMode>("all");
  const [activityHelpOnly, setActivityHelpOnly] = useState(false);
  const activityLoaderRef = useRef<HTMLDivElement | null>(null);
  const [experienceSearchOpen, setExperienceSearchOpen] = useState(false);
  const [experienceQuery, setExperienceQuery] = useState("");
  const [experienceCategoryFilter, setExperienceCategoryFilter] = useState<
    "all" | ArchiveCategory
  >("all");
  const connectivityEpoch = useRef(0);
  const lastRecoveryKey = useRef("");

  useEffect(() => {
    if (loading || localStartupFailure) return;
    // Local readiness unlocks the public shell independently from Supabase
    // checking. Private cloud caches still require verified auth + Owner.
    setFirstUseChecked(true);
    if (auth.status === "checking" || firstUseCheckStarted.current) return;
    firstUseCheckStarted.current = true;
    void shouldShowAndroidWelcome({
      signedIn: auth.status === "signed-in",
      hasLocalContent: migrationWarning || (safRegrantNeeded && !safConnectionMissing) || archives.length > 0 || cloudCaches.length > 0 || pendingSync.length > 0 || unownedCount > 0,
      hasRememberedOwner: Boolean(loadRememberedLocalOwnerContext()) || readLocalSpaceVisibilityPreference() !== null,
      explicitlySignedOut: wasLocalOwnerExplicitlySignedOut(),
    }).then((show) => {
      if (show && getAndroidAuthSnapshot().status === "signed-out" &&
          screenRef.current.kind === "list") setScreen({ kind: "welcome" }, true);
    }).catch((error) => console.warn("android welcome check", error));
    // Welcome can wait for authentication; the local shell never does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, localStartupFailure, auth.status]);

  const ownerContext: LocalArchiveOwnerContext | null = useMemo(
    () => owner
      ? { userId: owner.userId, email: owner.email || null, snapshotOnly: true }
      : null,
    [owner],
  );
  const authenticatedOwnerContext = useMemo(
    () => resolveAuthenticatedOwnerContext(auth, ownerContext),
    [auth, ownerContext],
  );
  const readOwnerContext: LocalArchiveOwnerContext | null = useMemo(() => {
    const trusted = resolveAndroidReadOwner(auth);
    return trusted ? { ...trusted, snapshotOnly: true } : null;
  }, [auth]);
  const statsOwner = readOwnerContext?.userId;
  const scopedCounts = useMemo(() => !statsOwner ? null : ownerStats?.owner === statsOwner
    ? ownerStats : {owner:statsOwner,counts:readCounts(statsOwner)}, [statsOwner,ownerStats]);
  const offlineOwnerRead = !auth.explicitSignedOut && auth.status !== "signed-in" && Boolean(readOwnerContext?.userId) && (auth.status === "offline-owner-read" || auth.status === "checking");
  // A checking transition may keep an already mounted editor in quarantine.
  // This memory-only marker grants NO Owner, DB access or online permission.
  const recordEditorOwnerRef = useRef<{ ownerId: string; archiveId: string } | null>(null);
  const recordEditorAuthorized = screen.kind === "new-record" &&
    detail?.archive.id === screen.archiveId &&
    Boolean(readOwnerContext?.userId) &&
    detail.archive.local_owner_user_id === readOwnerContext?.userId &&
    (detailStatus === "ready" || detailStatus === "loading");
  if (recordEditorAuthorized && detail) {
    recordEditorOwnerRef.current = {
      ownerId: detail.archive.local_owner_user_id!, archiveId: detail.archive.id,
    };
  } else if (auth.status !== "checking" || auth.explicitSignedOut) {
    recordEditorOwnerRef.current = null;
  }
  const retainCheckingEditor = auth.status === "checking" && !auth.explicitSignedOut &&
    screen.kind === "new-record" && detail?.archive.id === screen.archiveId &&
    recordEditorOwnerRef.current?.archiveId === detail.archive.id &&
    recordEditorOwnerRef.current?.ownerId === detail.archive.local_owner_user_id;
  const [projectQuery, setProjectQuery] = useState("");
  const [projectSearchOpen, setProjectSearchOpen] = useState(false);
  const [projectSort, setProjectSort] = useState("created");
  const [chooseProjectSort, setChooseProjectSort] = useState("created");
  const [experienceSort, setExperienceSort] = useState("time");

  const identityRequest = useRef(0);
  const loadShellIdentity = useCallback(async (userId: string) => {
    const authority = getAndroidAuthSnapshot();
    if (authority.status !== "signed-in" || authority.explicitSignedOut ||
        authority.sessionUserId !== userId) return;
    const request = ++identityRequest.current;
    const cached = readShellIdentityCache(userId);
    if (cached) {
      setSpaceProfile(cached.profile);
      setMembership(cached.membership);
      setExperienceCardCount(cached.experienceCardCount);
      setVideoCardCount(cached.videoCardCount);
    }

    if (!isAndroidOnline()) return;

    try {
      const [profileResult, membershipResult, experienceResult, videoResult, accountResult, trialOfferResult] = await Promise.all([
        supabase
          .from("profiles")
          .select("username, avatar_url, storage_used, storage_limit, location, country_code, country_name, region_name, city_name")
          .eq("id", userId)
          .maybeSingle(),
        supabase.rpc("get_my_membership"),
        supabase
          .from("experience_cards")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId),
        supabase.from("video_cards").select("id", { count: "exact", head: true }).eq("user_id", userId),
        supabase.from("users").select("account_number").eq("id", userId).maybeSingle(),
        supabase.rpc("get_my_cloud_trial_offer"),
      ]);

      const latest = getAndroidAuthSnapshot();
      if (request !== identityRequest.current || latest.status !== "signed-in" || latest.explicitSignedOut || latest.sessionUserId !== userId) return;
      const nextProfile = profileResult.error
        ? cached?.profile || null
        : profileResult.data ? {
            ...profileResult.data,
            account_number: accountResult.error ? cached?.profile?.account_number || null : accountResult.data?.account_number || null,
          } as ShellSpaceProfile : null;
      const nextMembership = membershipResult.error
        ? cached?.membership || null
        : normalizeMembershipRpcResult(membershipResult.data);
      const nextExperienceCardCount = experienceResult.error
        ? cached?.experienceCardCount
        : Math.max(0, Number(experienceResult.count || 0));

      setSpaceProfile(nextProfile);
      setMembership(nextMembership);
      const trialOffer = trialOfferResult.error ? null :
        normalizeCloudTrialOfferRpcResult(trialOfferResult.data);
      setCloudTrialAccess(trialOffer?.lifecycle_status
        ? { userId, lifecycle: trialOffer.lifecycle_status }
        : null);
      const nextVideoCardCount = videoResult.error ? cached?.videoCardCount : Math.max(0, Number(videoResult.count || 0));
      setVideoCardCount(nextVideoCardCount);
      setExperienceCardCount(nextExperienceCardCount);
      writeShellIdentityCache(userId, {
        profile: nextProfile,
        membership: nextMembership,
        experienceCardCount: nextExperienceCardCount,
        videoCardCount: nextVideoCardCount,
      });
    } catch (error) {
      console.warn("local shell identity", error);
    }
  }, []);

  const readOwnerRef = useRef(readOwnerContext);
  const listRequestRef = useRef(0);
  const listReadWarningRef = useRef(false);
  const cloudListRequestRef = useRef(0);
  const cacheTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const cardWrites = useRef(new Set<string>());
  const catalogChanges = useRef(new Map<string, Record<string, unknown>>());
  useEffect(() => () => {
    cacheTimers.current.forEach(clearTimeout);
    cacheTimers.current.clear();
    catalogChanges.current.clear();
  }, [cloudUserId]);

  function updateOwnerCard(owner: string, id: string, fields: Record<string, unknown>) {
    const current = () => {
      const session = getAndroidAuthSnapshot();
      return session.status === "signed-in" && session.verification === "verified" &&
        session.sessionUserId === owner && !session.explicitSignedOut;
    };
    if (!current()) return;
    invalidateOwnerPreview(id, owner);
    if (loadedOwnerRef.current === owner) {
      const updates = catalogChanges.current;
      updates.set(id, { ...updates.get(id), ...fields });
      setCloudArchives(rows => rows.map(row => row.id === id ? { ...row, ...fields } : row));
    }
    // Coalesce consecutive edits without holding the editor open.
    const key = owner + ":" + id;
    clearTimeout(cacheTimers.current.get(key));
    cacheTimers.current.set(key, setTimeout(() => {
      cacheTimers.current.delete(key);
      if (!current()) return;
      void refreshCloudOfflineCacheForArchive(id, { userId: owner }, current)
        .then(() => { if (current()) refreshListSafely({ userId: owner }); })
        .catch(error => console.warn("Owner archive cache refresh failed", error));
    }, 450));
  }
  readOwnerRef.current = readOwnerContext;

  const loadList = useCallback(async (context?: LocalArchiveOwnerContext | null) => {
    const requestId = ++listRequestRef.current;
    const resolvedContext = context === undefined ? readOwnerRef.current : context;
    const authenticated = readOwnerRef.current;
    const privateContext =
      authenticated?.userId && authenticated.userId === resolvedContext?.userId
        ? authenticated
        : null;
    if (!privateContext) {
      setArchives([]); setCloudCaches([]); setPendingSync([]); setUnownedCount(0);
      return;
    }
    const reader = createSpaceReader(privateContext);
    const [result, cachedCloud, pending] = await Promise.all([
      reader.listVisibleLocalArchiveSummaries(privateContext),
      reader.listVisibleCloudOfflineArchiveSummaries(privateContext),
      reader.listPendingCloudSyncSummaries(privateContext),
    ]);
    if (requestId !== listRequestRef.current) return;
    const currentAuthenticated = readOwnerRef.current;
    const currentContext = context === undefined ? readOwnerRef.current : resolvedContext;
    const currentPrivateId = currentAuthenticated?.userId &&
      currentAuthenticated.userId === currentContext?.userId
      ? currentAuthenticated.userId
      : null;
    if ((privateContext?.userId || null) !== currentPrivateId) return;
    setArchives(result.archives);
    setCloudCaches(cachedCloud);
    setUnownedCount(result.unownedCount);
    setPendingSync(pending);
    listReadWarningRef.current = false;
    void listVisibleLocalTaxonomyItems(privateContext)
      .then((rows) => {
        if (requestId !== listRequestRef.current) return;
        setLocalTaxonomy(mapLocalProjectTaxonomy(rows));
      })
      .catch((error) => console.warn("local taxonomy", error));
  }, []);

  // A blocked SAF mirror is a real read error, not an empty project list.
  // Catch only unawaited refreshes; awaited reads retain their error contract.
  const refreshListSafely = useCallback((context?: LocalArchiveOwnerContext | null) => {
    void loadList(context).catch((error) => {
      if (listReadWarningRef.current) return;
      listReadWarningRef.current = true;
      console.warn("W5 protected local list read unavailable", error);
    });
  }, [loadList]);

  const connectSaf = useCallback(async () => {
    if (safConnectRunning.current) return;
    safConnectRunning.current = true;
    safConnectAttempted.current = true;
    setSafRegrantRunning(true);
    setSafRegrantError("");
    try {
      try {
        await connectLocalSafDirectory();
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        setSafRegrantError(message.includes("No LifeSpace data directory was selected")
          ? copy.safRegrantCanceled
          : message.includes("Select the original LifeSpace data folder")
            ? copy.safRegrantWrong : copy.safRegrantFailed);
        return;
      }
      setSafRegrantNeeded(false);
      setSafConnectionMissing(false);

      try {
        await migrateLegacyLocalOrigin();
        setMigrationWarning(false);
      } catch {
        console.warn("Legacy local origin migration failed after SAF connection.");
        setMigrationWarning(true);
      }

      try {
        await loadList();
      } catch {
        console.warn("Local list refresh failed after SAF connection.");
        showToast(copy.readFailed);
      }
    } finally {
      safConnectRunning.current = false;
      setSafRegrantRunning(false);
    }
  }, [loadList, showToast, copy.safRegrantCanceled, copy.safRegrantWrong, copy.safRegrantFailed, copy.readFailed]);

  const catalogTime = useRef({ owner: "", time: 0 });
  useEffect(() => {
    if (catalogTime.current.owner !== cloudUserId) {
      catalogTime.current = { owner: "", time: 0 };
    }
  }, [cloudUserId]);
  const cachedRowsRef = useRef(cloudCaches);
  cachedRowsRef.current = cloudCaches;
  const loadCloudList = useCallback(async (
    userId?: string | null, options: { readOnly?: boolean } = {},
  ): Promise<boolean> => {
    const authority = getAndroidAuthSnapshot();
    const resolvedUserId = userId || authority.sessionUserId;
    if (!isAndroidOnline() || authority.status !== "signed-in" ||
        authority.explicitSignedOut || !resolvedUserId ||
        authority.sessionUserId !== resolvedUserId) return false;
    // Invalid/stale callers cannot supersede or clear a newer Owner's list.
    const requestId = ++cloudListRequestRef.current;
    // Only overlay edits committed after this read started.
    const newerFields = new Map<string, Record<string, unknown>>();
    catalogChanges.current = newerFields;
    setCloudLoading(true);
    try {
      const { data, error, count } = await readCompleteOwnerCloudCatalog(resolvedUserId, (from, to) => supabase
        .from("archives")
        .select("*,records!records_archive_id_fkey(record_time,note,primary_image_url,media!media_record_id_fkey(id,url,storage_path,thumb_path))", { count: "exact" })
        .order("record_time", { referencedTable: "records", ascending: false, nullsFirst: false })
        .order("id", { referencedTable: "records", ascending: true })
        .limit(1, { referencedTable: "records" })
        .eq("records.media.type", "image")
        .order("sort_order", { referencedTable: "records.media", ascending: true, nullsFirst: false })
        .order("created_at", { referencedTable: "records.media", ascending: true })
        .limit(1, { referencedTable: "records.media" })
        .eq("user_id", resolvedUserId)
        .is("trashed_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to));
      if (error) throw error;
      if (requestId !== cloudListRequestRef.current || !isAndroidOnline() ||
          getAndroidAuthSnapshot().status !== "signed-in" || getAndroidAuthSnapshot().verification !== "verified" ||
          getAndroidAuthSnapshot().explicitSignedOut || getAndroidAuthSnapshot().sessionUserId !== resolvedUserId) return false;
      rememberConfirmedCloudCatalog(resolvedUserId, data || [], count);
      const stillOwner = () => {
        const current = getAndroidAuthSnapshot();
        return current.status === "signed-in" && current.verification === "verified" &&
          !current.explicitSignedOut && current.sessionUserId === resolvedUserId;
      };
      // Prepare missing copies as soon as the owner's catalog is verified.
      // Cover signing and leaving the list must not prevent offline access.
      if (options.readOnly && readOwnerRef.current?.userId === resolvedUserId) {
        const cached = new Set(cachedRowsRef.current
          .filter(row => row.local_owner_user_id === resolvedUserId)
          .map(row => row.source_cloud_archive_id));
        const missing = ((data || []) as CloudOfflineCacheArchiveSource[])
          .filter(row => !cached.has(row.id));
        if (missing.length) void refreshCloudOfflineCaches(missing, { userId: resolvedUserId }, stillOwner)
          .then(() => {
            if (readOwnerRef.current?.userId === resolvedUserId) refreshListSafely();
          })
          .catch(error => console.warn("offline copy preparation", error));
      }
      const cloudRows: CloudArchiveSummary[] = (data || []).map(({records, ...archive}) => {
        const latest = records?.[0];
        const photo = latest?.media?.[0];
        return {...archive, last_record_time: latest?.record_time ?? null, latest_record_note: latest?.note ?? null,
          coverMediaId: photo?.id ?? null,
          cover_image_url: photo?.url ?? latest?.primary_image_url ?? null,
          cover_image_path: photo?.storage_path ?? null, cover_thumb_path: photo?.thumb_path ?? null};
      });
      void Promise.all([loadCloudProjectTaxonomy(resolvedUserId), getCloudArchiveCategoryDepths(resolvedUserId)])
        .then(([entries, depths]) => {
          if (requestId !== cloudListRequestRef.current || !isAndroidOnline() ||
              getAndroidAuthSnapshot().status !== "signed-in" ||
              getAndroidAuthSnapshot().explicitSignedOut ||
              getAndroidAuthSnapshot().sessionUserId !== resolvedUserId) return;
          setCloudTaxonomy(entries);
          setCloudDepths(depths);
        })
        .catch((error) => console.warn("cloud taxonomy", error));
      // Show the first verified catalog without waiting for image signing.
      const sameOwner = loadedOwnerRef.current === resolvedUserId;
      const beforeCovers = new Map(newerFields);
      setCloudArchives(previous => {
        const byId = new Map(sameOwner ? previous.map(row => [row.id, row] as const) : []);
        return cloudRows.map(row => {
          const old = byId.get(row.id);
          const retain = old && row.coverMediaId && row.coverMediaId === old.coverMediaId &&
            row.cover_image_path === old.cover_image_path && row.cover_thumb_path === old.cover_thumb_path &&
            row.cover_image_url === old.cover_image_url && row.updated_at === old.updated_at;
          return {
            ...row, cover_image_url: null,
            display_cover_image_url: retain ? old.display_cover_image_url : null,
            display_cover_thumb_url: retain ? old.display_cover_thumb_url : null,
            coverPending: Boolean(row.cover_image_url || row.cover_image_path || row.cover_thumb_path),
            ...beforeCovers.get(row.id),
          };
        });
      });
      setLoadedCloudOwner(resolvedUserId);
      setCloudError("");
      let displayRows = cloudRows;
      try {
        const covers = await resolveMediaDisplayPairs(supabase, cloudRows.map((archive) => ({
          url: archive.cover_image_url,
          path: archive.cover_image_path,
          thumb_path: archive.cover_thumb_path,
        })));
        displayRows = cloudRows.map((archive, index) => ({
          ...archive,
          display_cover_image_url: covers[index]?.display_url || null,
          display_cover_thumb_url: covers[index]?.display_thumb_url || null,
        }));
      } catch (mediaError) {
        console.warn("cloud cover resolution", mediaError);
      }
      if (requestId !== cloudListRequestRef.current || !isAndroidOnline() ||
          getAndroidAuthSnapshot().status !== "signed-in" ||
          getAndroidAuthSnapshot().explicitSignedOut ||
          getAndroidAuthSnapshot().sessionUserId !== resolvedUserId) return false;
      catalogTime.current = { owner: resolvedUserId, time: Date.now() };
      setCloudArchives(displayRows.map(row => newerFields.has(row.id) ? { ...row, ...newerFields.get(row.id) } : row));
      setLoadedCloudOwner(resolvedUserId);
      setCloudError("");
      if (!options.readOnly) {
        void refreshCloudOfflineCaches(
          (data || []) as CloudOfflineCacheArchiveSource[],
          { userId: resolvedUserId },
          stillOwner,
        ).then(() => {
          if (requestId !== cloudListRequestRef.current) return;
          return loadList({ userId: resolvedUserId });
        })
          .catch((cacheError) => console.warn("cloud cache refresh", cacheError));
      }
      return true;
    } catch (error) {
      console.warn("local shell cloud list", error);
      if (requestId !== cloudListRequestRef.current ||
          getAndroidAuthSnapshot().status !== "signed-in" ||
          getAndroidAuthSnapshot().sessionUserId !== resolvedUserId) return false;
      setCloudError(copy.cloudLoadFailed);
      return false;
    } finally {
      if (requestId === cloudListRequestRef.current) setCloudLoading(false);
    }
  }, [copy.cloudLoadFailed, language, loadList, refreshListSafely]);

  const loadDetail = useCallback(async (
    archiveId: string,
    context?: LocalArchiveOwnerContext | null,
  ) => {
    const result = await resolveLocalArchiveDetail(
      archiveId,
      context === undefined ? ownerContext : context,
    );
    setDetailStatus(result.status);
    setDetail(result.detail);
    return result.detail;
  }, [ownerContext]);

  // Reconnection never starts pending uploads.

  const previousListScreen = useRef(screen.kind);
  useEffect(() => {
    const returning = previousListScreen.current !== "list" && screen.kind === "list";
    previousListScreen.current = screen.kind;
    if (!returning || !previewOwner || cloudLoading) return;
    const recent = catalogTime.current;
    if (recent.owner === previewOwner && loadedOwnerRef.current === previewOwner && Date.now() - recent.time < 15000) return;
    void loadCloudList(previewOwner, {readOnly: true});
  }, [screen.kind, previewOwner, loadCloudList, cloudLoading]);

  const [activityNext, setActivityNext] = useState<ReturnType<typeof createInitialDiscoveryDiversityState> | null>(null);
  const [moreError, setMoreError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const experienceEnd = useRef<HTMLDivElement | null>(null);
  const [experienceNext, setExperienceNext] = useState<number | null>(null);
  const [experienceMoreError, setExperienceMoreError] = useState(false);
  const activeFilter = useRef({ mode: activityFilterMode, help: activityHelpOnly });
  activeFilter.current = { mode: activityFilterMode, help: activityHelpOnly };
  const activityRequest = useRef(0);
  const lastActivity = useRef({ scope: "", time: 0 });
  const activityScope = JSON.stringify([auth.status, auth.verification, cloudUserId, language, activityFilterMode, activityHelpOnly]);
  const activityPreview = useMemo(() => online ? firstScreen(previewOwner, language, activityScope).read<DiscoveryProjectFeedItem[]>() : undefined, [online, previewOwner, language, activityScope]);
  const experienceScope = JSON.stringify([auth.status, previewOwner, language]);
  const experienceRequest = useRef(0);
  const experienceTime = useRef({ scope: "", time: 0 });
  const [experienceLoadedScope, setExperienceLoadedScope] = useState("");
  const experiencePreview = useMemo(() => online ? firstScreen(previewOwner, language, "discover-experience").read<ExperienceCardListItem[]>() : undefined, [online, previewOwner, language, auth.verification]);
  const loadActivity = useCallback(async (background = false) => {
    if (background && (activityFilterMode !== activeFilter.current.mode || activityHelpOnly !== activeFilter.current.help || lastActivity.current.scope === activityScope || activityFilterMode !== "all" || activityHelpOnly)) return;
    const request = background ? activityRequest.current : ++activityRequest.current;
    if (!isAndroidOnline()) {
      setActivityItems([]);
      setActivityError(false);
      return;
    }
    setMoreError(false);
    setLoadingMore(false);
    setActivityLoading(true);
    setActivityError(false);
    try {
      const result = await requestList("activity:" + activityScope, () => fetchDiverseDiscoveryProjectBatch({
        state: createInitialDiscoveryDiversityState(),
        category: activityFilterMode === "all" || activityFilterMode === "help" ? null : activityFilterMode,
        helpOnly: activityHelpOnly,
        limit: 24,
      }));
      if (!result) return;
      if (result.error) throw result.error;
      if (isAndroidOnline() && request === activityRequest.current) {
        lastActivity.current = { scope: activityScope, time: Date.now() };
        firstScreen(previewOwner, language, activityScope).save(result.items.slice(0,24).map(item => ({...item, latest_public_primary_image_url: null, display_image_url: item.thumbnail_url ?? null})));
        warmThumbnails(result.items.map(item => item.thumbnail_url));
        setActivityNext(result.hasMore ? result.state : null);
        setActivityItems(result.items);
      }
    } catch (error) {
      console.warn("local shell discovery feed", error);
      if (request === activityRequest.current) setActivityError(true);
    } finally {
      if (request === activityRequest.current) setActivityLoading(false);
    }
  }, [activityFilterMode, activityHelpOnly, activityScope, previewOwner, language]);

  const loadExperience = useCallback(async (background = false) => {
    if (background && experienceTime.current.scope === experienceScope) return;
    const request = background ? experienceRequest.current : ++experienceRequest.current;
    if (!isAndroidOnline()) {
      setExperienceItems([]);
      setExperienceError(false);
      return;
    }
    setExperienceMoreError(false);
    setExperienceLoading(true);
    setExperienceError(false);
    try {
      const head = await requestList("experience:" + experienceScope, async () => {
        let count = 0;
        const cards = await fetchDiscoverExperienceCardSearchResults(emptySearchFilters,true,[0,7],n=>{count=n;});
        return {cards,count};
      });
      if (!head) return;
      const items = head.cards;
      if (isAndroidOnline() && request === experienceRequest.current) {
        firstScreen(previewOwner, language, "discover-experience").save(previewExperienceCards(items));
        warmThumbnails(items.map(item => item.thumbnailUrl));
        setExperienceItems(items);
        experienceTime.current = { scope: experienceScope, time: Date.now() };
        setExperienceLoadedScope(experienceScope);
        setExperienceNext(head.count === 8 ? 8 : null);
      }
    } catch (error) {
      console.warn("local shell experience feed", error);
      if (request === experienceRequest.current) setExperienceError(true);
    } finally {
      if (request === experienceRequest.current) setExperienceLoading(false);
    }
  }, [previewOwner, language, experienceScope]);

  useEffect(() => {
    if (online) return;
    catalogTime.current = { owner: "", time: 0 };
    connectivityEpoch.current += 1;
    lastRecoveryKey.current = "";
    cloudListRequestRef.current += 1;
    setCloudLoading(false);
    setCloudArchives([]); setLoadedCloudOwner(null); setOwnerStats(undefined);
    setCloudTaxonomy([]);
    experienceRequest.current++;
    experienceTime.current = { scope: "", time: 0 };
    setActivityNext(null);
    setExperienceNext(null);
    setExperienceLoadedScope("");
    activityRequest.current++;
    lastActivity.current = { scope: "", time: 0 };
    setActivityItems([]);
    setActivityLoading(false);
    setExperienceLoading(false);
    setExperienceItems([]);
  }, [online]);

  useEffect(() => {
    if (online && auth.status === "signed-in" && auth.sessionUserId && !auth.explicitSignedOut) {
      void loadShellIdentity(auth.sessionUserId);
    }
  }, [online, auth.status, auth.sessionUserId, auth.explicitSignedOut, loadShellIdentity]);

  useEffect(() => {
    const retainedOfflineOwner = !auth.explicitSignedOut ? resolveAndroidReadOwner(auth) : null;
    if (auth.status === "checking" && !retainedOfflineOwner) {
      listRequestRef.current += 1;
      cloudListRequestRef.current += 1;
      setCloudLoading(false);
      setCloudCaches([]); setPendingSync([]);
      if (!retainCheckingEditor) setDetail(null);
      return;
    }
    if ((auth.status === "offline-owner-read" || auth.status === "checking") && retainedOfflineOwner?.userId) {
      const identity = readShellIdentityCache(retainedOfflineOwner.userId);
      setSpaceProfile(identity?.profile || null);
      setMembership(identity?.membership || null);
      setExperienceCardCount(identity?.experienceCardCount);
      setVideoCardCount(identity?.videoCardCount);
      setOwner(retainedOfflineOwner);
      refreshListSafely({ ...retainedOfflineOwner, snapshotOnly: true });
      return;
    }
    if (auth.status === "signed-in" && auth.sessionUserId) {
      if (owner?.userId !== auth.sessionUserId) {
        clearShellIdentityCache(owner?.userId);
        setCloudArchives([]); setLoadedCloudOwner(null); setOwnerStats(undefined);
        setCloudTaxonomy([]);
        setCloudCaches([]);
        setPendingSync([]);
        setSpaceProfile(null);
        setMembership(null);
        setExperienceCardCount(undefined);
        setVideoCardCount(undefined);
      }
      const nextOwner = auth.rememberedOwner || {
        userId: auth.sessionUserId,
        email: auth.email,
      };
      setOwner(nextOwner);
      refreshListSafely(nextOwner);
      // Profile refresh is keyed to the session below, independent of local owner hydration.
      return;
    }

    clearShellIdentityCache(owner?.userId);
    setCloudArchives([]); setLoadedCloudOwner(null); setOwnerStats(undefined);
    setCloudTaxonomy([]);
    setCloudCaches([]);
    setPendingSync([]);
    setSpaceProfile(null);
    setMembership(null);
    setExperienceCardCount(undefined);
    setVideoCardCount(undefined);
    refreshListSafely(ownerContext);
  }, [
    auth.email,
    auth.explicitSignedOut,
    auth.offlineReadOwner,
    auth.rememberedOwner,
    auth.sessionUserId,
    auth.status,
    refreshListSafely,
    retainCheckingEditor,
    loadShellIdentity,
    online,
    owner?.userId,
    ownerContext,
  ]);

  useEffect(() => {
    if (
      !online ||
      !cloudUserId ||
      !authenticatedOwnerContext ||
      authenticatedOwnerContext.userId !== cloudUserId
    ) return;
    const recoveryKey = `${connectivityEpoch.current}:${cloudUserId}`;
    if (lastRecoveryKey.current === recoveryKey) return;
    lastRecoveryKey.current = recoveryKey;

    // Network recovery refreshes lists only. Pending upload operations,
    // attempt counters and original blobs remain completely unchanged.
    void loadCloudList(cloudUserId, { readOnly: true });
    refreshListSafely(authenticatedOwnerContext);
  }, [online, cloudUserId, authenticatedOwnerContext, loadCloudList, refreshListSafely]);

  useEffect(() => {
    if (!online || auth.status !== "signed-in" || auth.verification !== "verified" || auth.explicitSignedOut || !auth.sessionUserId) return;
    const ownerId = auth.sessionUserId;
    let stopped = false;
    const stillCurrent = () => !stopped && isAndroidOnline() && getAndroidAuthSnapshot().status === "signed-in" && getAndroidAuthSnapshot().verification === "verified" && !getAndroidAuthSnapshot().explicitSignedOut && getAndroidAuthSnapshot().sessionUserId === ownerId;
    const timer = window.setTimeout(async () => {
      if (!stillCurrent()) return;
      await refreshMemberGuideLibrary(ownerId,"plant",language,stillCurrent,true);
      if (stillCurrent()) await refreshMemberGuideLibrary(ownerId,"guide",language,stillCurrent,true);
    }, 1800);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [online, auth.status, auth.verification, auth.explicitSignedOut, auth.sessionUserId, language]);

  useEffect(() => {
    if (!cloudUserId || !online || membership || screen.kind !== "list") return;
    const timer = window.setTimeout(() => { void loadShellIdentity(cloudUserId); }, 6000);
    return () => window.clearTimeout(timer);
  }, [cloudUserId, online, membership, screen.kind, loadShellIdentity]);

  useEffect(() => {
    if (!online || screen.kind !== "activity" || !activityNext || activityLoading || moreError ||
        lastActivity.current.scope !== activityScope) return;
    let active = true;
    const request = activityRequest.current;
    const current = () => active && isAndroidOnline() && request === activityRequest.current;
    const stop = observeFeedEnd(activityLoaderRef.current, async () => {
      if (!current()) return;
      setLoadingMore(true);
      try {
        const result = await fetchDiverseDiscoveryProjectBatch({
          state: activityNext, limit: 24, helpOnly: activityHelpOnly,
          category: activityFilterMode === "all" || activityFilterMode === "help" ? null : activityFilterMode,
        });
        if (!current()) return;
        if (result.error) throw result.error;
        setActivityItems(previous => {
          const ids = new Set(previous.map(item => item.archive_id));
          return [...previous, ...result.items.filter(item => !ids.has(item.archive_id))];
        });
        setActivityNext(result.hasMore ? result.state : null);
      } catch { if (current()) setMoreError(true); }
      finally { if (current()) setLoadingMore(false); }
    });
    return () => { active = false; stop?.(); setLoadingMore(false); };
  }, [online, screen.kind, activityNext, activityLoading, moreError, activityScope, activityHelpOnly, activityFilterMode]);

  useEffect(() => {
    if (!online || screen.kind !== "experience" || experienceNext === null || experienceLoading ||
        experienceMoreError || experienceLoadedScope !== experienceScope) return;
    let active = true;
    const request = experienceRequest.current;
    const current = () => active && isAndroidOnline() && request === experienceRequest.current;
    const stop = observeFeedEnd(experienceEnd.current, async () => {
      if (!current()) return;
      const end = Math.min(experienceNext + 16, SEARCH_BATCH_SIZE);
      try {
        let count = 0;
        const rows = await fetchDiscoverExperienceCardSearchResults(emptySearchFilters, true,
          [experienceNext, end - 1], n => { count = n; });
        if (!current()) return;
        setExperienceItems(previous => {
          const ids = new Set(previous.map(item => item.id));
          return [...previous, ...rows.filter(item => !ids.has(item.id))];
        });
        setExperienceNext(count === end - experienceNext && end < SEARCH_BATCH_SIZE ? end : null);
      } catch { if (current()) setExperienceMoreError(true); }
    });
    return () => { active = false; stop?.(); };
  }, [online, screen.kind, experienceNext, experienceLoading, experienceMoreError, experienceLoadedScope, experienceScope]);

  const [warmFollowOwner, setWarmFollowOwner] = useState<string | null>(null);
  const [warmMarketScope, setWarmMarketScope] = useState("");
  useEffect(() => {
    if (!online || auth.status === "checking") {
      setWarmFollowOwner(null);
      setWarmMarketScope("");
      return;
    }
    if (auth.status !== "signed-out" && (!previewOwner || auth.verification !== "verified")) return;
    let cancelled = false;
    const valid = () => !cancelled && isAndroidOnline() &&
      (getAndroidAuthSnapshot().sessionUserId ?? null) === previewOwner;
    const timer = window.setTimeout(() => {
      if (!valid()) return;
      void loadActivity(true);
      void loadExperience(true);
    }, 350);
    const lists = window.setTimeout(() => {
      if (!valid()) return;
      setWarmFollowOwner(previewOwner);
      setWarmMarketScope(experienceScope);
    }, 950);
    const personal = window.setTimeout(async () => {
      if (!previewOwner) return;
      for (const load of [personalExperienceHead, personalVideoHead, followedVideoHead]) {
        if (!valid()) break;
        try { await load(previewOwner, language, true); } catch { /* Retry on entry. */ }
      }
    }, 1500);
    return () => {
      cancelled = true;
      for (const id of [timer, lists, personal]) window.clearTimeout(id);
    };
  }, [online, auth.status, auth.verification, previewOwner, language, experienceScope]);
  useAndroidListRefresh("activity", online, loadActivity);
  useAndroidListRefresh("experience", online, loadExperience);
  useEffect(() => {
    if (screen.kind !== "activity" || !online) return;
    if (lastActivity.current.scope === activityScope) return;
    void loadActivity();
  }, [screen.kind, online, loadActivity, activityScope]);

  useEffect(() => {
    if (screen.kind !== "experience" || !online) return;
    if (experienceTime.current.scope === experienceScope) return;
    void loadExperience();
  }, [screen.kind, online, loadExperience, experienceScope]);

  useEffect(() => {
    let cancelled = false;
    let timedOut = false;
    // If local IndexedDB/queue initialization is genuinely blocked, do not
    // pretend the local data is ready or run a second init concurrently.
    const timeout = window.setTimeout(() => {
      if (cancelled) return;
      timedOut = true;
      setLocalStartupFailure("timeout");
    }, 20000);
    async function initialize() {
      try {
        assertLocalOfflineAvailable();
        // Online Android uses internal cloud caches/pending only. Do not inspect,
        // regrant or migrate an independent historical SAF tree on startup.
        // The protected SAF plugin and legacy data remain untouched for S6.
        setSafRegrantNeeded(false);
        setSafConnectionMissing(false);
        if (cancelled || timedOut) return;
        // Remembered metadata is only a label. No inference, queue preparation,
        // SAF hydration, operation-ID generation, or identity-cache unlock here.
        const nextOwner = loadRememberedLocalOwnerContext();
        setOwner(nextOwner);
        if (cancelled || timedOut) return;
        await listVisibleLocalArchiveSummaries({ snapshotOnly: true }, { includePendingCloud: false });
        if (cancelled || timedOut) return;
        void retireBundledLegacyServiceWorkers().catch((error) =>
          console.warn("bundled service worker retirement", error));
      } catch (error) {
        console.warn("offline initialization", error);
        if (cancelled || timedOut) return;
        // An unreadable IndexedDB/list is not a successful local startup.
        // Never clear, rebuild, or overwrite protected private data on error.
        setLocalStartupFailure("error");
      } finally {
        window.clearTimeout(timeout);
        if (!cancelled) setLoading(false);
      }
    }
    void initialize();
    return () => { cancelled = true; window.clearTimeout(timeout); };
    // Initialization must run once for this offline document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (screen.kind !== "detail") resolvedDetailScreen.current = null;
    if (screen.kind !== "detail" && screen.kind !== "edit-project" &&
        screen.kind !== "new-record" && screen.kind !== "edit-record") return;
    if (loading) return;
    if (!readOwnerContext?.userId) {
      // Keep only the quarantined React instance, with no private reads.
      if (retainCheckingEditor) return;
      setDetailStatus("forbidden"); setDetail(null); return;
    }
    let canceled = false;
    const requestId = ++detailLoadRequestRef.current;
    const expectedOwnerId = readOwnerContext.userId;
    const expectedArchiveId = screen.archiveId;
    const expectedScreenKind = screen.kind;
    // This already validated editor must survive a same-Owner, same-project
    // background read. Resetting detail here unmounts RecordForm and discards
    // its real React note and File[] even though the process remains alive.
    const preserveEditor = (screen.kind === "new-record" || screen.kind === "edit-record") &&
      detail?.archive.id === expectedArchiveId &&
      detail.archive.local_owner_user_id === expectedOwnerId &&
      (detailStatus === "ready" || detailStatus === "loading");
    const refreshing = screen.kind === "detail" && resolvedDetailScreen.current === screen && detailStatus === "ready" && detail?.archive.id === expectedArchiveId && detail.archive.local_owner_user_id === expectedOwnerId;
    if (!refreshing) setDetailStatus("loading");
    if (!preserveEditor && !refreshing) setDetail(null);
    const stillCurrent = () => !canceled &&
      requestId === detailLoadRequestRef.current &&
      readOwnerRef.current?.userId === expectedOwnerId &&
      screenRef.current.kind === expectedScreenKind &&
      "archiveId" in screenRef.current &&
      screenRef.current.archiveId === expectedArchiveId;
    void resolveLocalArchiveDetail(expectedArchiveId, readOwnerContext).then((result) => {
      if (!stillCurrent()) return;
      const next = result.detail;
      // A revoked, missing, wrong-Owner or wrong-project result is never
      // allowed to preserve private form content for the prior identity.
      if (result.status !== "ready" || !next ||
          next.archive.id !== expectedArchiveId ||
          next.archive.local_owner_user_id !== expectedOwnerId) {
        setDetailStatus(result.status === "ready" ? "forbidden" : result.status);
        setDetail(null);
        return;
      }
      if (screen.kind === "detail") resolvedDetailScreen.current = screen;
      setDetailStatus("ready");
      setDetail(next);
    }).catch(() => {
      if (!stillCurrent()) return;
      // A transient read failure must not erase a still-authorized editor.
      // The Owner/screen guard above always supersedes this availability rule.
      setDetailStatus(preserveEditor ? "ready" : "error");
      if (!preserveEditor) setDetail(null);
      showToast(copy.readFailed);
    });
    return () => { canceled = true; };
  }, [screen, readOwnerContext, showToast, copy.readFailed, loading, retainCheckingEditor, screen.kind === "detail" ? syncRevision : 0]);

  function goList() {
    setScreen({ kind: "list" });
    setDetail(null);
    refreshListSafely();
  }


  async function reconnect() {
    const nextOnline = await recheckAndroidConnectivity();
    if (nextOnline) {
      // Healthy service is not an Owner grant. Revalidate through Supabase
      // before enabling private cache access or cloud mutation.
      await revalidateAndroidAuthSession();
    } else {
      showToast(
        getAndroidConnectivitySnapshot().transportStatus === "disconnected"
          ? copy.offlineTitle
          : (language === "zh" ? "暂时无法连接，请稍后再试。" : "Unable to connect. Try again later."),
      );
    }
  }

  function openDetail(archiveId: string) {
    const item = [
      ...archives,
      ...(readOwnerContext ? cloudCaches : []),
    ].find((row) => row.id === archiveId);
    // Historical independent local archives remain stored but are not edited
    // by the online App; edits could request a new SAF directory permission.
    const pendingCreateOwned = Boolean(item &&
      item.sync?.operation_kind === "create-archive" &&
      isPendingCloudSyncStatus(item.sync.status) &&
      readOwnerContext?.userId &&
      item.local_owner_user_id === readOwnerContext.userId);
    if (item && !pendingCreateOwned &&
        (item.local_role === "local-project" ||
        (item.local_only && !item.source_cloud_archive_id &&
          item.sync?.operation_kind !== "create-archive"))) {
      showToast(language === "zh" ? "该历史本地项目不属于在线云空间，原资料已保留。" :
        "This legacy local project is outside the online cloud workspace; its data is preserved.");
      return;
    }
    if (item?.sync.operation_kind === "create-archive" && !pendingCreateOwned) {
      showToast(language === "zh" ? "登录项目所属账号后查看待上传资料。" : "Sign in as this pending project's owner.");
      return;
    }
    if (item?.source_cloud_archive_id && !pendingCreateOwned && online &&
        authenticatedOwnerContext?.userId && authenticatedOwnerContext.userId === item.local_owner_user_id &&
        item.local_role === "cloud-offline-cache") {
      setScreen({ kind: "cloud-detail", archiveId: item.source_cloud_archive_id });
      return;
    }
    if (item) saveRecentArchiveBrowse({ id: item.id, title: item.title,
      systemName: item.system_name || item.species_name, category: item.category, userId: item.local_owner_user_id });
    setScreen({ kind: "detail", archiveId }, ["edit-project", "new-project", "new-record", "edit-record", "cloud-login"].includes(screen.kind));
  }

  function openDiscoveryProject(item: DiscoveryProjectFeedItem, back: "activity" | "discover-search") {
    const target = resolveAndroidArchiveScreen({
      online,
      archiveId: item.archive_id,
      cloudUserId: authenticatedOwnerContext?.userId || null,
      cloudArchives,
      activityOwnerUserId: item.owner_user_id || null,
      hasPublicFeedItem: true,
      ownedLocalArchives: [
        ...archives,
        ...(readOwnerContext ? cloudCaches : []),
      ],
    });
    if (target.kind === "cloud-detail") {
      setScreen({ kind: "cloud-detail", archiveId: target.archiveId });
      return;
    }
    if (target.kind === "local-detail") {
      openDetail(target.archiveId);
      return;
    }
    setPublicDetailItem(item.thumbnail_url ? { ...item, display_image_url: item.thumbnail_url } : item);
    setPublicDetailBack(back);
    setScreen({ kind: "public-detail" });
  }

  function openOnlineWeb(pathname: string, search = "") {
    if (!online) { showToast(copy.needNetwork); return; }
    // Market editing is web-only; QA must use its matching HTTPS service, never production.
    let origin = "https://life-space.uk";
    if (/^\/market\/[^/]+\/edit(?:\/|$)/.test(pathname)) {
      try {
        origin = qaShareOrigin() || origin;
      } catch {
        showToast(copy.webOnly);
        return;
      }
    }
    // The native custom tab resolves the remote host outside WebViewLocalServer.
    // Closing it returns to the same bundled React document.
    const url = new URL(pathname + search, origin);
    if (url.origin !== origin) return;
    void Browser.open({ url: url.href }).catch(() => showToast(copy.webOnly));
  }

  const videoLoginRef = useRef<() => void>(() => {});
  videoLoginRef.current = () => {
    if (auth.status === "signed-out") openCloudLogin("profile", undefined, screen.kind === "video-editor"
      ? screen.id ? `/video-cards/${screen.id}/edit` : "/video-cards/new" : "/video-cards");
    else { showToast(language === "zh" ? "暂时无法读取媒体条目，请稍后重试" : "The media library is temporarily unavailable"); setScreen({ kind: "list" }); }
  };
  const requireVideoLogin = useCallback(() => videoLoginRef.current(), []);

  function applyShellPath(pathname: string, search = "") {
    const routed = parseAndroidShellPath(pathname, search);
    if (!routed) return false;
    if (routed.kind === "user-space" && routed.id) {
      const owner = auth.explicitSignedOut ? null : cloudUserId ?? readOwnerContext?.userId;
      if (owner && owner === routed.id) {
        setProjectSearchOpen(false);
        setProjectQuery("");
        setScreen({ kind: "list" });
      } else {
        setScreen({ kind: "user-space", id: routed.id });
      }
      return true;
    }
    if (routed.kind === "network-required") {
      openOnlineWeb(pathname, search);
      return true;
    }
    if (routed.kind === "notifications" || routed.kind === "recent" || routed.kind === "trash" || routed.kind === "profile-activity") {
      setScreen({ kind: routed.kind });
      return true;
    }
    if (routed.kind === "list") {
      setScreen({ kind: "list" });
      return true;
    }
    if (routed.kind === "profile") {
      returnToProfile();
      return true;
    }
    if (routed.kind === "adoption-sources") {
      setScreen({ kind: "adoption-sources", sent: new URLSearchParams(search).get("tab") === "sent" });
      return;
    }
    if (routed.kind === "project-categories") {
      setScreen({ kind: "project-categories" });
      return true;
    }
    if (routed.kind === "membership-payment") {
      if (online && auth.status === "signed-out") {
        openCloudLogin(routed.kind);
      } else {
        setScreen({ kind: routed.kind });
      }
      return true;
    }
    if (routed.kind === "interests") {
      setScreen({ kind: "interests", section: routed.id || "plant" });
      return true;
    }
    if (routed.kind === "membership-overview") {
      setScreen({ kind: "membership-overview" });
      return true;
    }
    if (routed.kind === "membership-benefits") {
      setScreen({ kind: "membership-benefits" });
      return true;
    }
    if (routed.kind === "data-security") {
      setScreen({ kind: "data-security" });
      return true;
    }
    if (routed.kind === "legal") {
      setScreen({ kind: "legal" });
      return true;
    }
    if (routed.kind === "legal-page" && routed.id) {
      setScreen({ kind: "legal-page", id: routed.id });
      return true;
    }
    if (routed.kind === "feedback") {
      setScreen({ kind: "feedback" });
      return true;
    }
    if (routed.kind === "report") {
      if (!online) { showToast(copy.needNetwork); return true; }
      const target = getReportTarget(routed.id);
      if (!target) { showToast(language === "zh" ? "只能举报公开记录。" : "Only public records can be reported."); return true; }
      setScreen({ kind: "report", target: target.url });
      return true;
    }
    if (routed.kind === "app-update") {
      setScreen({ kind: "app-update" });
      return true;
    }
    if (routed.kind === "about") {
      setScreen({ kind: "about" });
      return true;
    }
    if (routed.kind === "register") {
      setScreen({ kind: "register" });
      return true;
    }
    if (routed.kind === "login") {
      const returnPath = routed.id && !/^\/(?:login|register)(?:\/|$)/.test(routed.id)
        ? routed.id
        : "/profile";
      if (auth.status === "signed-in") {
        const url = new URL(returnPath, "https://life-space.uk");
        applyShellPath(url.pathname, url.search);
      } else {
        openCloudLogin("profile", undefined, returnPath);
      }
      return true;
    }
    if (routed.kind === "admin-memberships" || routed.kind === "admin-guides" || routed.kind === "admin-support") {
      const returnPath = routed.kind === "admin-memberships"
        ? "/admin/memberships"
        : routed.kind === "admin-guides"
          ? "/admin/guides"
          : "/admin/support";
      if (auth.status === "signed-out") openCloudLogin("profile", undefined, returnPath);
      else setScreen({ kind: routed.kind });
      return true;
    }
    if (routed.kind === "activity") {
      setScreen({ kind: "activity" });
      return true;
    }
    if (routed.kind === "discover-search") {
      setScreen({ kind: "discover-search", search, fromSpace: ["list", "my-experience", "video-cards"].includes(screen.kind) });
      return true;
    }
    if (routed.kind === "experience") {
      setScreen({ kind: "experience" });
      return true;
    }
    if (routed.kind === "video-cards" || routed.kind === "video-editor") {
      if (!online && routed.kind === "video-cards") { setScreen({ kind: "video-cards" }); return true; }
      if (auth.status === "signed-out") openCloudLogin("profile", undefined, pathname);
      else if (!online || auth.status !== "signed-in") showToast(language === "zh" ? "联网后可查看媒体条目" : "Connect to view media items");
      else setScreen(routed.kind === "video-cards" ? { kind: "video-cards" } : { kind: "video-editor", id: routed.id });
      return true;
    }
    if (routed.kind === "my-experience") {
      if (auth.status !== "signed-in" && !online) { setScreen({ kind: "my-experience" }); return true; }
      if (auth.status === "signed-out") { openCloudLogin("profile", undefined, "/experience-cards"); return true; }
      if (auth.status !== "signed-in") return true;
      setScreen({ kind: "my-experience" });
      return true;
    }
    if (routed.kind === "experience-new") {
      const createPath = `/experience-cards/new${search ? (search.startsWith("?") ? search : `?${search}`) : ""}`;
      if (auth.status !== "signed-in") { openCloudLogin("profile", undefined, createPath); return true; }
      setScreen({ kind: "experience-new", search });
      return true;
    }
    if (routed.kind === "experience-detail" && routed.id) {
      setScreen({ kind: "experience-detail", id: routed.id,
        returnTo: screenRef.current.kind === "my-experience" ? "my-experience" : undefined });
      return true;
    }
    if (routed.kind === "following") {
      setScreen({ kind: "following" });
      return true;
    }
    if (routed.kind === "market") {
      setScreen({ kind: "market" });
      return true;
    }
    if (routed.kind === "market-mine") {
      setScreen({ kind: "market-mine" });
      return true;
    }
    if (routed.kind === "market-new") {
      setScreen({ kind: "market-new", search });
      return true;
    }
    if (routed.kind === "market-edit" && routed.id) {
      setScreen({ kind: "market-edit", id: routed.id });
      return true;
    }
    if (routed.kind === "market-detail" && routed.id) {
      setScreen({ kind: "market-detail", id: routed.id });
      return true;
    }
    if (routed.kind === "planting-timing") {
      setScreen({ kind: "planting-timing" });
      return true;
    }
    if (routed.kind === "guides") {
      setScreen({ kind: "guides", initialGuideSearch: search });
      return true;
    }
    if (routed.kind === "plant-detail" && routed.id) {
      setScreen({ kind: "plant-detail", id: routed.id });
      return true;
    }
    if (routed.kind === "guide-detail" && routed.id) {
      const match = findOfflineGuideEntry(directory, routed.id);
      setScreen({
        kind: "guide-detail",
        guideKey: match ? getOfflineGuideKey(match) : routed.id,
        guideId: routed.id,
      });
      return true;
    }
    if (routed.kind === "local-archive" && routed.id) {
      openDetail(routed.id);
      return true;
    }
    if (routed.kind === "archive" && routed.id) {
      const publicItem = activityItems.find((row) => row.archive_id === routed.id);
      const target = resolveAndroidArchiveScreen({
        online,
        archiveId: routed.id,
        cloudUserId: authenticatedOwnerContext?.userId || null,
        cloudArchives,
        activityOwnerUserId: publicItem?.owner_user_id || null,
        hasPublicFeedItem: Boolean(publicItem),
        ownedLocalArchives: [
          ...archives,
          ...(readOwnerContext ? cloudCaches : []),
        ],
      });
      if (target.kind === "cloud-detail") {
        setScreen({ kind: "cloud-detail", archiveId: target.archiveId });
        return true;
      }
      if (target.kind === "local-detail") {
        openDetail(target.archiveId);
        return true;
      }
      if (target.kind === "public-detail" && publicItem) {
        setPublicDetailItem(publicItem);
        setPublicDetailBack("activity");
        setScreen({ kind: "public-detail" });
        return true;
      }
      if (target.kind === "public-cloud-detail") {
        const back = screen.kind === "activity" || screen.kind === "discover-search" ||
          screen.kind === "experience" || screen.kind === "following" || screen.kind === "market"
          ? screen.kind : "list";
        setScreen({ kind: "public-cloud-detail", archiveId: target.archiveId, back });
        return true;
      }
      if (!authenticatedOwnerContext) {
        showToast(copy.cloudSignIn);
        return true;
      }
      void Promise.all([
        getCloudOfflineCacheByCloudSource(routed.id, authenticatedOwnerContext),
        getLocalArchiveByCloudSource(routed.id, authenticatedOwnerContext),
      ]).then(([cache, localCopy]) => {
        const mapped = cache || localCopy;
        if (mapped) {
          openDetail(mapped.id);
          return;
        }
        showToast(copy.needNetwork);
      }).catch(() => showToast(copy.needNetwork));
      return true;
    }
    return false;
  }

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank") return;
      if (anchor.dataset.shellHandled === "true") return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      let url: URL;
      try {
        url = new URL(href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (applyShellPath(url.pathname, url.search)) {
        event.preventDefault();
        // Let the shared card's onClick run (for example, Follow's unread
        // marker). Next Link sees defaultPrevented and cannot navigate away.
        return;
      }
      // A same-origin website document would replace the bundled React tree.
      // Unsupported routes remain in this document until their controller exists.
      event.preventDefault();
      event.stopPropagation();
      showToast(online ? copy.webOnly : copy.needNetwork);
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [
    activityItems,
    archives,
    cloudArchives,
    cloudUserId,
    cloudCaches,
    copy.cloudSignIn,
    copy.needNetwork,
    directory,
    authenticatedOwnerContext,
    ownerContext,
    online,
    showToast,
  ]);

  async function logoutFromProfile() {
    await explicitAndroidLogout();
    setScreen({ kind: "list" });
  }


  async function refreshAfterUpload(context: LocalArchiveOwnerContext, ownerId: string) {
    if (readOwnerRef.current?.userId !== ownerId) return;
    clearOwnerTimelineCache();
    setSyncRevision(value => value + 1);
    // A refresh failure does not undo a committed upload.
    window.dispatchEvent(new Event("lifespace-cloud-sync-complete"));
    const results = await Promise.allSettled([loadList(context), loadCloudList(ownerId)]);
    if (results[0].status === "rejected" && readOwnerRef.current?.userId === ownerId) refreshListSafely();
  }

  async function finishUpload(feedback: UploadFeedback, results: Parameters<typeof uploadReceipt>[1], owner: LocalArchiveOwnerContext) {
    if (results.length && readOwnerRef.current?.userId === feedback.ownerId) {
      const receipt = uploadReceipt(feedback, results);
      setUploadFeedback(current => current?.ownerId === feedback.ownerId && current.phase === "uploading"
        ? { ...receipt, progress: current.progress } : current);
      // A late timer must never clear a newer upload or another account's feedback.
      window.setTimeout(() => setUploadFeedback(current => !current || current.receipt !== receipt.receipt ? current :
        receipt.phase === "failed" ? { ...receipt, receipt: undefined } : undefined), 2000);
      // Keep the record's original rail mounted briefly before replacing its local row.
      if (feedback.recordId && (receipt.phase === "success" || receipt.cacheRefreshFailed)) await new Promise(resolve => setTimeout(resolve, 2000));
    }
    await refreshAfterUpload(owner, feedback.ownerId);
  }

  async function uploadPending(localArchiveId: string) {
    if (!online) { showToast(language === "zh" ? "联网后可上传待同步内容" : "Connect to upload pending changes"); return; }
    if (!authenticatedOwnerContext || !cloudUserId) {
      openCloudLogin("list-cloud");
      return;
    }

    if (syncingArchiveId) return;
    const feedback: UploadFeedback = { ownerId: cloudUserId, archiveId: localArchiveId, phase: "uploading" };
    setSyncingArchiveId(localArchiveId);
    setUploadFeedback(feedback);
    try {
      const result = await syncAndroidPendingCloudArchive({
        localArchiveId,
        ownerContext: authenticatedOwnerContext,
        onProgress: progress => setUploadFeedback({ ...feedback, progress }),
      });
      await finishUpload(feedback, [result], authenticatedOwnerContext);
    } catch (error) {
      setUploadFeedback({ ...feedback, phase: "failed" });
    } finally {
      setUploadFeedback(current => current?.phase === "uploading" ? undefined : current);
      setSyncingArchiveId(null);
    }
  }

  async function uploadPendingRecord(recordId: string, localArchiveId: string) {
    if (!online) { showToast(language === "zh" ? "联网后才能上传" : "Connect to upload"); return; }
    if (!authenticatedOwnerContext?.userId || authenticatedOwnerContext.userId !== cloudUserId) {
      openCloudLogin("list-cloud"); return;
    }
    if (syncingArchiveId) return;
    const feedback: UploadFeedback = { ownerId: cloudUserId!, archiveId: localArchiveId, recordId, phase: "uploading" };
    setSyncingArchiveId(localArchiveId);
    setUploadFeedback(feedback);
    try {
      const result = await syncAndroidPendingCloudArchive({
        localArchiveId, targetRecordId: recordId,
        ownerContext: authenticatedOwnerContext,
        onProgress: progress => setUploadFeedback({ ...feedback, progress }),
      });
      await finishUpload(feedback, [result], authenticatedOwnerContext);
    } catch (error) {
      setUploadFeedback({ ...feedback, phase: "failed" });
    } finally { setUploadFeedback(current => current?.phase === "uploading" ? undefined : current); setSyncingArchiveId(null); }
  }

  async function uploadAllPending() {
    if (!online) { showToast(language === "zh" ? "联网后可上传待同步内容" : "Connect to upload pending changes"); return; }
    if (!authenticatedOwnerContext || !cloudUserId) { openCloudLogin("list-cloud"); return; }
    if (syncingArchiveId) return;
    setSyncingArchiveId("all");
    const feedback: UploadFeedback = { ownerId: cloudUserId, archiveId: "all", phase: "uploading" };
    setUploadFeedback(feedback);
    try {
      const results = await syncAndroidAllPendingCloudArchives({ ownerContext: authenticatedOwnerContext, onProgress: (archiveId, progress) => setUploadFeedback({ ...feedback, archiveId, progress }) });
      await finishUpload(feedback, results, authenticatedOwnerContext);
    } catch (error) {
      setUploadFeedback({ ...feedback, phase: "failed" });
    } finally {
      setUploadFeedback(current => current?.phase === "uploading" ? undefined : current);
      setSyncingArchiveId(null);
    }
  }


  async function uploadPendingProject(item: PendingCloudProject<LocalArchiveSummary, CloudArchiveSummary>) {
    if (!online) { showToast(language === "zh" ? "联网后可上传待同步内容" : "Connect to upload pending changes"); return; }
    if (!authenticatedOwnerContext || !cloudUserId) { openCloudLogin("list-cloud"); return; }
    if (syncingArchiveId) return;
    if (item.summaries.length === 1) { await uploadPending(item.summaries[0].local_archive_id); return; }
    const feedback: UploadFeedback = { ownerId: cloudUserId, archiveId: item.summaries[0].local_archive_id, phase: "uploading" };
    setSyncingArchiveId(item.key);
    setUploadFeedback(feedback);
    try {
      const results = [];
      for (const summary of item.summaries) {
        setUploadFeedback({ ...feedback, archiveId: summary.local_archive_id });
        results.push(await syncAndroidPendingCloudArchive({ localArchiveId: summary.local_archive_id, ownerContext: authenticatedOwnerContext, onProgress: progress => setUploadFeedback({ ...feedback, archiveId: summary.local_archive_id, progress }) }));
      }
      await finishUpload(feedback, results, authenticatedOwnerContext);
    } catch (error) {
      setUploadFeedback({ ...feedback, phase: "failed" });
    } finally {
      setUploadFeedback(current => current?.phase === "uploading" ? undefined : current);
      setSyncingArchiveId(null);
    }
  }

  async function uploadPendingProjectOnly(item: PendingCloudProject<LocalArchiveSummary, CloudArchiveSummary>) {
    if (!online) { showToast(language === "zh" ? "联网后可上传项目" : "Connect to upload the project"); return; }
    if (!authenticatedOwnerContext || !cloudUserId) { openCloudLogin("list-cloud"); return; }
    if (syncingArchiveId) return;
    const feedback: UploadFeedback = { ownerId: cloudUserId, archiveId: item.summaries[0].local_archive_id, phase: "uploading" };
    setSyncingArchiveId(item.key);
    setUploadFeedback(feedback);
    try {
      const results = [];
      for (const summary of item.summaries) {
        setUploadFeedback({ ...feedback, archiveId: summary.local_archive_id });
        results.push(await syncAndroidPendingCloudProject({
          localArchiveId: summary.local_archive_id,
          ownerContext: authenticatedOwnerContext,
          onProgress: progress => setUploadFeedback({ ...feedback, archiveId: summary.local_archive_id, progress }),
        }));
      }
      await finishUpload(feedback, results, authenticatedOwnerContext);
    } catch (error) {
      setUploadFeedback({ ...feedback, phase: "failed" });
    } finally {
      setUploadFeedback(current => current?.phase === "uploading" ? undefined : current);
      setSyncingArchiveId(null);
    }
  }

  function beginLocalTransfer(archiveId: string) {
    const archive = archives.find((row) => row.id === archiveId);
    if (!archive || !canOfferLocalCloudTransfer(archive)) return;
    if (!online) { showToast(language === "zh" ? "联网后可上传到云端" : "Connect to upload to cloud"); return; }
    if (!authenticatedOwnerContext) { openCloudLogin("local-transfer", archiveId); return; }
    setTransferVisibility(archive.migration_visibility || "private");
    setTransferError("");
    setScreen({ kind: "local-transfer", archiveId });
  }

  async function confirmLocalTransfer(archiveId: string) {
    if (transferRunning || !online) { showToast(copy.needNetwork); return; }
    if (!authenticatedOwnerContext || !cloudUserId) { openCloudLogin("local-transfer", archiveId); return; }
    setTransferRunning(true);
    setTransferError("");
    try {
      const result = await syncLocalArchiveToCloud({
        localArchiveId: archiveId, ownerContext: authenticatedOwnerContext, visibility: transferVisibility,
      });
      if (!result.success) { setTransferError(result.error.startsWith("原云端项目仍然保留") ? result.error : copy.uploadFailed); await loadList(authenticatedOwnerContext); return; }
      await loadList(authenticatedOwnerContext);
      await loadCloudList(cloudUserId);
      showToast(language === "zh" ? "已上传到云端" : "Uploaded to cloud");
      setScreen({ kind: "cloud-detail", archiveId: result.cloudArchiveId }, true);
    } catch (error) {
      setTransferError(copy.uploadFailed);
      await loadList(authenticatedOwnerContext);
    } finally {
      setTransferRunning(false);
    }
  }

  async function claimUnowned() {
    if (!ownerContext) return;
    await markUnownedLocalArchivesForOwner({
      userId: ownerContext.userId!,
      email: ownerContext.email || null,
    });
    await loadList();
    showToast(copy.updateSuccess);
  }

  // DeviceOwnedProjectDetail already requires an explicit, target-bound confirmation.
  // Recheck the current owner and project before the existing storage deletion.
  async function handleDeleteArchive(archiveId: string) {
    const ownerId = readOwnerContext?.userId;
    if (!ownerId || resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== ownerId ||
        screen.kind !== "detail" || screen.archiveId !== archiveId ||
        detail?.archive.id !== archiveId || detail.archive.local_owner_user_id !== ownerId ||
        detail.archive.local_role === "cloud-offline-cache") return;
    try {
      if (detail.archive.sync.operation_kind === "create-archive") {
        await cancelNeverUploadedCloudArchive(archiveId, { userId: ownerId });
      } else {
        await deleteLocalArchive(archiveId);
      }
      showToast(copy.deleted);
      goList();
    } catch (error) {
      showToast(copy.readFailed);
    }
  }

  async function handleDeleteRecord(recordId: string, archiveId: string) {
    const ownerId = readOwnerContext?.userId;
    if (!ownerId || resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== ownerId ||
        screen.kind !== "detail" || screen.archiveId !== archiveId ||
        detail?.archive.id !== archiveId || detail.archive.local_owner_user_id !== ownerId ||
        !detail.records.some((record) => record.id === recordId && record.archive_id === archiveId)) return;
    try {
      const record = detail.records.find(item => item.id === recordId)!;
      if (isPendingCloudSyncStatus(record.sync.status)) await cancelNeverUploadedCloudRecord(recordId, { userId: ownerId });
      else if (detail.archive.local_role !== "cloud-offline-cache") await deleteLocalRecord(recordId);
      else return;
      await Promise.all([loadDetail(archiveId), loadList()]);
      showToast(copy.deleted);
    } catch (error) {
      showToast(copy.readFailed);
    }
  }

  function toggleLanguage(next?: Language) {
    const resolved = next === "zh" || next === "en" ? next : (language === "zh" ? "en" : "zh");
    setLanguage(resolved);

  }

  const activeGuide = screen.kind === "guide-detail"
    ? findOfflineGuideEntry(directory, screen.guideKey)
    : undefined;
  const cachedTaxonomy: ProjectTaxonomyEntry[] = !(online && authenticatedOwnerContext) && readOwnerContext
    ? readCloudTaxonomySnapshot(readOwnerContext.userId || null) : [];
  const currentCloudTaxonomy = online && authenticatedOwnerContext
    ? cloudTaxonomy
    : readOwnerContext
      ? cachedTaxonomy
      : [];
  const selectedTaxonomy = sourceFilter === "local" ? localTaxonomy
    : sourceFilter === "cloud" ? currentCloudTaxonomy : [...currentCloudTaxonomy, ...localTaxonomy];
  const visibleSubcategories = selectedTaxonomy.filter((item) => item.kind === "subcategory" && item.category === categoryFilter);
  const visibleGroups = selectedTaxonomy.filter((item) => item.kind === "group" && item.parentId === subcategoryFilter);
  const subcategoryLabel = selectedTaxonomy.find((item) => item.id === subcategoryFilter)?.label;
  const groupLabel = selectedTaxonomy.find((item) => item.id === groupFilter)?.label;
  const filterCategory = (archive: { category?: string | null }) => categoryFilter === "all" || archive.category === categoryFilter;
  const scopedUploadFeedback = uploadFeedback?.ownerId === readOwnerContext?.userId ? uploadFeedback : undefined;
  const liveCloudWorkspace = online && Boolean(authenticatedOwnerContext) && loadedCloudOwner === authenticatedOwnerContext?.userId;
  const workspace = useMemo(() => {
    const owned = new Set([...archives, ...cloudCaches].filter(row => row.local_owner_user_id === readOwnerContext?.userId).map(row => row.id));
    return buildAndroidCloudWorkspace({
      local: readOwnerContext ? archives.filter((row) =>
        row.local_owner_user_id === readOwnerContext.userId) : [],
      caches: readOwnerContext ? cloudCaches.filter((row) =>
        row.local_owner_user_id === readOwnerContext.userId) : [],
      live: authenticatedOwnerContext ? cloudArchives : [],
      pending: readOwnerContext ? pendingSync.filter(summary => owned.has(summary.local_archive_id)) : [],
      preferLive: liveCloudWorkspace,
      confirmedCloudIds: readConfirmedCloudArchiveIds(readOwnerContext?.userId),
    });
  }, [archives, cloudCaches, pendingSync, cloudArchives, liveCloudWorkspace, readOwnerContext?.userId, authenticatedOwnerContext?.userId, cloudLoading]);
  const hasPendingWork = readOwnerContext && workspace.pending.length > 0 && (workspace.pendingCounts.record > 0 || workspace.pendingCounts.archive > 0 || workspace.pendingCounts.image > 0 || workspace.pending.some(p => p.summaries.some(s => s.archive_update_pending)));
  function canDiscardProject(item: PendingCloudProject<LocalArchiveSummary, CloudArchiveSummary>) {
    const summary = item.summaries[0];
    const archive = item.local || item.cache;
    if (item.creating && archive && archive.sync.attempt_count === 0) {
      return item.summaries.length === 1 && archive.id === summary.local_archive_id &&
        !!readOwnerContext?.userId && archive.local_owner_user_id === readOwnerContext.userId &&
        !archive.source_cloud_archive_id && !archive.local_cloud_transfer &&
        archive.sync.operation_kind === "create-archive" && archive.sync.status === "pending-cloud-sync";
    }
    return !item.recordCount && !item.imageCount && item.summaries.length === 1 && archive?.id === summary.local_archive_id &&
      archive.local_owner_user_id === authenticatedOwnerContext?.userId && (archive.sync.attempt_count === 0 || (item.creating && archive.sync.status === "failed" && !item.recordCount && !item.imageCount)) &&
      (item.creating || (summary.archive_update_pending && !item.recordCount && !item.imageCount));
  }
  const confirmedPendingProject = pendingCancelTarget && readOwnerContext?.userId &&
    pendingCancelTarget.ownerId === readOwnerContext.userId &&
    (pendingCancelTarget.creating || (pendingCancelTarget.ownerId === authenticatedOwnerContext?.userId &&
      pendingCancelTarget.ownerId === cloudUserId)) && pendingCancelTarget.screen === screen && !syncingArchiveId
    ? workspace.pending.find((item) => item.key === pendingCancelTarget.key && item.creating === pendingCancelTarget.creating && canDiscardProject(item) &&
        item.summaries.length === 1 && item.summaries[0].local_archive_id === pendingCancelTarget.archiveId &&
        (item.local || item.cache)?.local_owner_user_id === pendingCancelTarget.ownerId)
    : undefined;
  useEffect(() => { setPendingCancelTarget(null); }, [screen, readOwnerContext?.userId, authenticatedOwnerContext?.userId, cloudUserId]);
  useEffect(() => {
    const sourceId = screen.kind === "cloud-detail" ? screen.archiveId
      : screen.kind === "detail" && detail?.archive.id === screen.archiveId
        ? detail.archive.source_cloud_archive_id : null;
    if (!sourceId || !readOwnerContext?.userId) {
      setCloudPendingDetail(null);
      return;
    }
    const pending = pendingSync.find((item) =>
      item.cloud_archive_id === sourceId && !item.archive_create_pending);
    if (!pending) { setCloudPendingDetail(null); return; }
    let cancelled = false;
    void resolveLocalArchiveDetail(pending.local_archive_id, readOwnerContext)
      .then((result) => { if (!cancelled) setCloudPendingDetail(result.detail); })
      .catch(() => { if (!cancelled) setCloudPendingDetail(null); });
    return () => { cancelled = true; };
  }, [screen, pendingSync, readOwnerContext, detail?.archive.id, detail?.archive.source_cloud_archive_id, syncRevision]);
  // W5 online Android never enables the S6 independent local-space UI.
  // Preserve the saved preference and all underlying local/SAF data untouched.
  const localSpaceEnabled = false;
  const cloudReadable = canReadAndroidCloudWorkspace({
    auth: offlineOwnerRead ? "offline-owner-read" : auth.status,
    userId: readOwnerContext?.userId || null,
    offlineOwnerId: offlineOwnerRead ? readOwnerContext?.userId : null,
    membership,
    trialAccess: cloudTrialAccess,
  });
  useEffect(() => {
    if (auth.status === "checking" && !offlineOwnerRead) return;
    const available = w5WorkspaceSources(offlineOwnerRead ? "offline-owner-read" : auth.status);
    if (!available.length || available.includes(sourceFilter)) return;
    setSourceFilter(available[0]);
    setSubcategoryFilter(null);
    setGroupFilter(null);
  }, [auth.status, offlineOwnerRead, localSpaceEnabled, cloudReadable, sourceFilter]);
  function openNewProjectEntry() {
    if (auth.status === "checking" && !offlineOwnerRead) {
      showToast(language === "zh"
        ? "暂时无法新建项目，请稍后再试。"
        : "Cannot create a project yet. Try again shortly.");
      return;
    }
    const signedIn = auth.status === "signed-in" || Boolean(readOwnerContext);
    if (!signedIn) {
      openCloudLogin("list-cloud");
      return;
    }
    const destinations = projectCreationDestinations(online, signedIn, false, offlineOwnerRead)
      .filter((destination) => destination !== "local-only");
    if (destinations.length === 1 && destinations[0] !== "login") {
      setScreen({ kind: "new-project", destination: destinations[0] });
      return;
    }
    setScreen({ kind: "project-destination" });
  }
  // Old links can omit a destination; the online App must never create local-only.
  const newProjectDestination: CreationDestination | null = screen.kind === "new-project"
    ? (screen.destination === "pending-cloud" || !online || offlineOwnerRead ? "pending-cloud" : "live-cloud") : null;
  const canCreatePendingCloud = newProjectDestination === "pending-cloud" && offlineOwnerRead && Boolean(readOwnerContext?.userId);
  type SortableProject = { id?: string; title?: string | null; category?: string | null; created_at?: string | null; updated_at?: string | null; last_record_time?: string | null; latest_record_time?: string | null; source_cloud_archive_id?: string | null; source_cloud_updated_at?: string | null; local_role?: string | null };
  const pendingByProject = new Map<string, (typeof workspace.pending)[number]>();
  for (const item of workspace.pending) {
    if (!item.recordCount) continue;
    for (const summary of item.summaries) {
      pendingByProject.set(summary.local_archive_id, item);
      if (summary.cloud_archive_id) pendingByProject.set(summary.cloud_archive_id, item);
    }
  }

  const pendingFor = (row: SortableProject) => pendingByProject.get(row.source_cloud_archive_id || row.id || "");
  const pendingTime = (row: SortableProject) => Math.max(0, ...(pendingFor(row)?.summaries || []).map(
    summary => Date.parse(summary.latest_pending_time || "") || 0
  ));
  const matchesProject = (row: SortableProject) => (projectSort !== "pending" || pendingFor(row)) &&
    (row.title || "").toLocaleLowerCase().includes(projectQuery.trim().toLocaleLowerCase());
  function compareProjects(a: SortableProject, b: SortableProject, sortKey = projectSort) {
    const byName = () => (a.title || "").localeCompare(b.title || "", language) ||
      (a.source_cloud_archive_id || a.id || "").localeCompare(b.source_cloud_archive_id || b.id || "");
    if (sortKey === "name") return byName();
    const time = (row: SortableProject) => {
      if (sortKey === "created") return Date.parse(row.created_at || "") || 0;
      if (sortKey === "pending") return pendingTime(row);
      const latestRecordTime = Math.max(0, ...[row.last_record_time, row.latest_record_time, row.created_at].map(
        value => Date.parse(value || "") || 0
      ));
      return Math.max(pendingTime(row), latestRecordTime);
    };
    return time(b) - time(a) || byName();
  }
  const filteredLocalArchives = workspace.localOnly.filter((archive) => matchesProject(archive) && filterCategory(archive) &&
    (!subcategoryFilter || archive.subcategory === subcategoryLabel) &&
    (!groupFilter || archive.group_name === groupLabel));
  const filteredCloudCaches = workspace.normalCache.filter((archive) => matchesProject(archive) && filterCategory(archive) &&
    (!subcategoryFilter || (archive.source_cloud_sub_tag_id ? archive.source_cloud_sub_tag_id === subcategoryFilter
      : Boolean(subcategoryLabel && archive.subcategory === subcategoryLabel))) &&
    (!groupFilter || (archive.source_cloud_group_tag_id ? archive.source_cloud_group_tag_id === groupFilter
      : Boolean(groupLabel && archive.group_name === groupLabel))));
  const filteredCloudArchives = workspace.normalLive.filter((archive) => matchesProject(archive) && filterCategory(archive) &&
    (!subcategoryFilter || archive.sub_tag_id === subcategoryFilter) &&
    (!groupFilter || archive.group_tag_id === groupFilter));
  const filteredPending = workspace.pending.filter((item) => {
    const archive = item.local || item.cache || item.cloud;
    if (!archive || !matchesProject(archive) || !filterCategory(archive)) return false;
    if (item.local || item.cache) {
      const local = (item.local || item.cache)!;
      return (!subcategoryFilter || local.intended_cloud_sub_tag_id === subcategoryFilter || local.source_cloud_sub_tag_id === subcategoryFilter) &&
        (!groupFilter || local.intended_cloud_group_tag_id === groupFilter || local.source_cloud_group_tag_id === groupFilter);
    }
    return (!subcategoryFilter || item.cloud?.sub_tag_id === subcategoryFilter) &&
      (!groupFilter || item.cloud?.group_tag_id === groupFilter);
  });
  filteredPending.sort((a, b) => compareProjects(a.local || a.cache || a.cloud || {}, b.local || b.cache || b.cloud || {}));
  filteredCloudCaches.sort(compareProjects);
  filteredCloudArchives.sort(compareProjects);
  const activeFilteredLocalArchives = filteredLocalArchives.filter((archive) => archive.status !== "ended");
  const endedFilteredLocalArchives = filteredLocalArchives.filter((archive) => archive.status === "ended");
  const activeFilteredCloudCaches = filteredCloudCaches.filter((archive) => archive.status !== "ended");
  const endedFilteredCloudCaches = filteredCloudCaches.filter((archive) => archive.status === "ended");
  const warmOwner = screen.kind === "list" && liveCloudWorkspace && !cloudLoading &&
    sourceFilter !== "local" && !syncingArchiveId && serviceConnectivity.status === "online" &&
    auth.verification === "verified" && !auth.explicitSignedOut && cloudUserId === readOwnerContext?.userId
    ? cloudUserId : null;
  const warmList = warmOwner ? filteredCloudArchives.map(row => row.id).join(",") : "";
  useEffect(() => {
    if (!warmOwner || !warmList) return;
    return watchOwnerTimelines(warmOwner, prepareOwnerTimeline);
  }, [warmOwner, warmList, sourceFilter]);
  const activeFilteredCloudArchives = filteredCloudArchives.filter((archive) => archive.status !== "ended");
  const endedFilteredCloudArchives = filteredCloudArchives.filter((archive) => archive.status === "ended");
  const orderedFilteredLocalArchives = [...activeFilteredLocalArchives, ...endedFilteredLocalArchives];
  function cloudListWithDrafts<T extends SortableProject>(rows: T[], render: (row: T) => React.ReactNode) {
    const cards = rows.map(row => ({ project: row as SortableProject, card: render(row) }));
    for (const pending of filteredPending) {
      const project = pending.local || pending.cache;
      if (pending.creating && project) cards.push({ project, card: renderPendingProjectCard(pending) });
    }
    return cards.sort((a, b) => compareProjects(a.project, b.project)).map(item => item.card);
  }
  const activeDepths = sourceFilter === "local" ? getLocalArchiveCategoryDepths(ownerContext?.userId) : cloudDepths;
  const canEditLocalTaxonomy = sourceFilter === "local";
  const canEditCloudTaxonomy = sourceFilter === "cloud" && online && Boolean(authenticatedOwnerContext);

  async function mutateWorkspaceTaxonomy(
    action: "create" | "rename" | "delete",
    kind: "subcategory" | "group",
    category: ArchiveCategory,
    chip?: ArchiveTaxonomyChip,
    nextLabel?: string,
  ) {
    const entry = chip && selectedTaxonomy.find((item) => item.id === chip.id && item.kind === kind && item.category === category);
    if (action !== "create" && !entry) return false;
    try {
      if (sourceFilter === "local") {
        const parent = kind === "group" ? localTaxonomy.find((item) => item.id === subcategoryFilter && item.kind === "subcategory" && item.category === category) : null;
        if (kind === "group" && !parent) return false;
        const fields = { kind, category, subcategory: parent?.label || null };
        if (action === "create") await createLocalTaxonomyItem({ ...fields, label: nextLabel || "" }, ownerContext);
        else if (action === "rename" && entry) await renameLocalTaxonomyItem({ ...fields, oldLabel: entry.label, newLabel: nextLabel || "" }, ownerContext);
        else if (entry) await deleteLocalTaxonomyItem({ ...fields, label: entry.label }, ownerContext);

        const entries = mapLocalProjectTaxonomy(await listVisibleLocalTaxonomyItems(ownerContext));
        setLocalTaxonomy(entries);
        if (entry && action === "rename") {
          const replacement = entries.find((item) => item.kind === kind && item.category === category && item.label === nextLabel?.trim() && item.parentId === (parent?.id || null));
          if (kind === "subcategory" && subcategoryFilter === entry.id) {
            setSubcategoryFilter(replacement?.id || null);
            setGroupFilter(null);
          }
          if (kind === "group" && groupFilter === entry.id) setGroupFilter(replacement?.id || null);
        } else if (entry && action === "delete") {
          if (kind === "subcategory" && subcategoryFilter === entry.id) { setSubcategoryFilter(null); setGroupFilter(null); }
          if (kind === "group" && groupFilter === entry.id) setGroupFilter(null);
        }
        await loadList(ownerContext);
        if (detail) await loadDetail(detail.archive.id, ownerContext);
      } else if (sourceFilter === "cloud" && online && authenticatedOwnerContext?.userId) {
        const userId = authenticatedOwnerContext.userId;
        const parentId = kind === "group" ? subcategoryFilter : null;
        if (kind === "group" && !parentId) return false;
        if (action === "create") await createCloudProjectTaxonomy({ userId, category, label: nextLabel || "", parentId });
        else if (action === "rename" && entry) await renameCloudProjectTaxonomy({ userId, entry, label: nextLabel || "" });
        else if (entry) await deleteCloudProjectTaxonomy({ userId, entry });
        if (entry && action === "delete") {
          if (kind === "subcategory" && subcategoryFilter === entry.id) { setSubcategoryFilter(null); setGroupFilter(null); }
          if (kind === "group" && groupFilter === entry.id) setGroupFilter(null);
        }
        const updated = await loadCloudProjectTaxonomy(userId);
        if (getAndroidAuthSnapshot().sessionUserId !== userId) return false;
        setCloudTaxonomy(updated);
        void loadCloudList(userId);
      } else {
        return false;
      }
      return true;
    } catch (error) {
      showToast(copy.cloudLoadFailed);
      return false;
    }
  }
  const cloudSourceCount = workspace.counts.cloud;
  const displayedExperience = experienceLoadedScope === experienceScope ? experienceItems : experiencePreview;
  const visibleExperienceItems = (displayedExperience ?? []).filter((item) => {
    if (experienceCategoryFilter !== "all" && item.archiveCategory !== experienceCategoryFilter) {
      return false;
    }
    const query = experienceQuery.trim().toLowerCase();
    if (!query) return true;
    return [item.title, item.authorName, item.systemName, item.archiveTitle]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(query);
  }).sort((a, b) => {
    const heat = (item: ExperienceCardListItem) => item.helpfulCount + item.bookmarkCount + item.commentCount;
    if (experienceSort === "heat" && heat(b) !== heat(a)) return heat(b) - heat(a);
    return Date.parse(b.published_at || b.created_at) - Date.parse(a.published_at || a.created_at);
  });
  function changeActivityFilter(mode: FilterMode) {
    if (mode === "help") {
      setActivityHelpOnly((current) => !current);
      return;
    }
    setActivityFilterMode(mode);
    setActivityHelpOnly(false);
  }
  function cloudProjectView(archive: CloudArchiveSummary) {
    const ended = archive.status === "ended";
    const category = archive.category as ArchiveCategory;
    return {
      id: archive.id,
      mode: "cloud" as const,
      title: archive.title || copy.project,
      category,
      categoryLabel: getArchiveCategoryLabel(archive.category as ArchiveCategory, language),
      categoryIcon: getArchiveCategoryIcon(archive.category as ArchiveCategory),
      subcategoryLabel: cloudDepths[category] >= 2
        ? cloudTaxonomy.find((item) => item.id === archive.sub_tag_id)?.label || null : null,
      groupLabel: cloudDepths[category] >= 3
        ? cloudTaxonomy.find((item) => item.id === archive.group_tag_id)?.label || null : null,
      systemName:
        archive.category === "plant"
          ? archive.species_name_snapshot || ""
          : archive.system_name || "",
      cover: liveCloudCardImageUrl(archive)
        ? {
            kind: "url" as const,
            url: liveCloudCardImageUrl(archive) || "",
            mediaId: archive.coverMediaId,
            alt: archive.title || copy.project,
          }
        : null,
      latestText: archive.latest_record_note?.trim() || "",
      latestTime: archive.last_record_time || archive.created_at || null,
      recordCount: Number(archive.record_count || 0),
      durationDays: getDurationDays(archive.created_at, archive.ended_at, archive.status),
      viewCount: Number(archive.view_count || 0),
      visibilityLabel: archive.is_public
        ? language === "zh" ? "公开" : "Public"
        : copy.private,
      visibilityTone: archive.is_public ? "public" as const : "private" as const,
      helpLabel: archive.help_status === "open"
        ? language === "zh" ? "求助中" : "Help requested"
        : null,
      statusLabel: ended ? copy.ended : null,
      ended,
      showClassificationRow: cloudDepths[category] >= 2,
    };
  }

  function renderCloudProjectCard(archive: CloudArchiveSummary) {
    const view = cloudProjectView(archive);
    const pending = pendingFor(archive);
    const local = pending?.cache || pending?.local;
    if (local?.latest_record_time && Date.parse(local.latest_record_time) === pendingTime(archive) &&
        pendingTime(archive) >= (Date.parse(archive.last_record_time || "") || 0)) {
      const latest = localArchiveToProjectView(local, ownerContext, language);
      return renderCloudRow(archive, { ...view, cover: latest.cover, latestText: local.latest_record_note || "", latestTime: local.latest_record_time });
    }
    return renderCloudRow(archive, view);
  }
  function renderCloudRow(archive: CloudArchiveSummary, view: ReturnType<typeof localArchiveToProjectView>) {
    return (
      <ArchiveProjectCard
        key={`cloud:${readOwnerContext?.userId}:${archive.id}`}
        stableCover={archive.coverPending && !view.cover ? "pending" : true}
        project={{ ...view, recordCount: Number(view.recordCount || 0) + (pendingByProject.get(archive.id)?.summaries.reduce((n,s) => n + (s.new_record_count || 0), 0) || 0), followerCount: scopedCounts?.counts.get(archive.id)?.followers, storageLabel: pendingRecordLabel(archive.id) }}
        mobileMode
        compactOwnerHeader
        mobileShowCategoryBadge={false}
        androidOwner={{ privateLabel: archive.is_public ? null : copy.private, help: archive.help_status,
          warmArchiveId: warmOwner && !pendingByProject.has(archive.id) && (archive.record_count ?? 0) <= 50 ? archive.id : undefined }}
        actionSlot={renderProjectActions(archive, "cloud")}
        onClick={() => {
          saveRecentArchiveBrowse({ id: archive.id, title: archive.title,
            systemName: archive.system_name || archive.species_name_snapshot,
            category: archive.category, userId: cloudUserId });
          setScreen({ kind: "cloud-detail", archiveId: archive.id });
        }}
      />
    );
  }
  function pendingRecordLabel(cloudId?: string | null) {
    const count = pendingByProject.get(cloudId || "")?.recordCount;
    return count ? (language === "zh" ? `待上传 ${count}条` : `${count} records pending`) : undefined;
  }
  function renderCloudCacheCard(archive: LocalArchiveSummary) {
    return <ArchiveProjectCard
      key={`cloud:${readOwnerContext?.userId}:${archive.source_cloud_archive_id || archive.id}`}
      stableCover
      project={{
        ...localArchiveToProjectView(archive, ownerContext, language, cloudDepths[archive.category]),
        visibilityLabel: archive.source_cloud_is_public ? (language === "zh" ? "公开" : "Public") : copy.private,
        latestText: archive.latest_record_note || "",
        latestTime: archive.latest_record_time || archive.created_at,
        storageLabel: pendingRecordLabel(archive.source_cloud_archive_id),
        followerCount: scopedCounts?.counts.get(archive.source_cloud_archive_id || archive.id)?.followers,
        href: undefined,
      }}
      onClick={() => openDetail(archive.id)}
      mobileMode
      compactOwnerHeader
      mobileShowCategoryBadge={false}
      androidOwner={{ privateLabel: archive.source_cloud_is_public ? null : copy.private }}
      actionSlot={renderProjectActions(archive, "cache")}
    />;
  }
  function renderLocalProjectCard(archive: LocalArchiveSummary) {
    return <ArchiveProjectCard
      key={archive.id}
      project={{
        ...localArchiveToProjectView(archive, ownerContext, language, getLocalArchiveCategoryDepths(ownerContext?.userId)[archive.category]),
        followerCount: 0,
        latestText: archive.latest_record_note?.trim() || "",
        href: undefined,
      }}
      onClick={() => openDetail(archive.id)}
      mobileMode
      compactOwnerHeader
      mobileShowCategoryBadge={false}
      androidOwner={{ privateLabel: archive.migration_visibility === "public" ? null : copy.private }}
      actionSlot={renderProjectActions(archive, "local")}
    />;
  }
  async function cancelPendingCreatedProject(item: PendingCloudProject<LocalArchiveSummary, CloudArchiveSummary>) {
    const cancelOwner = item.creating ? readOwnerContext : authenticatedOwnerContext;
    if (!cancelOwner?.userId || resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== cancelOwner.userId || syncingArchiveId || !canDiscardProject(item)) return;
    if (confirmedPendingProject !== item || !pendingCancelTarget || cancelOwner.userId !== pendingCancelTarget.ownerId) return;
    setPendingCancelTarget(null);
    setSyncingArchiveId(item.key);
    try {
      if (item.creating && (item.local || item.cache)?.sync.status === "failed") await cancelNeverUploadedCloudArchive(item.summaries[0].local_archive_id, cancelOwner, true);
      else if (item.creating) await cancelNeverUploadedCloudArchive(item.summaries[0].local_archive_id, cancelOwner);
      else await discardUnattemptedPendingArchiveEdit(item.summaries[0].local_archive_id, cancelOwner);
      await loadList(cancelOwner);
    } catch (error) {
      showToast((language === "zh" ? "安全条件未通过，已保留原件" : "Unsafe to cancel; local data preserved"));
    } finally { setSyncingArchiveId(null); }
  }

  function renderPendingProjectCard(item: PendingCloudProject<LocalArchiveSummary, CloudArchiveSummary>) {
    const local = item.local || item.cache;
    const base = local
      ? localArchiveToProjectView(local, ownerContext, language, cloudDepths[local.category])
      : item.cloud ? cloudProjectView(item.cloud) : null;
    if (!base) return null;
    const projectPending = item.creating || item.summaries.some(summary => summary.archive_update_pending);
    const pendingLabel = (language === "zh"
      ? [projectPending ? "项目待上传" : "", item.recordCount ? `${item.recordCount}条记录待上传` : ""]
      : [projectPending ? "Project pending" : "", item.recordCount ? `${item.recordCount} records pending` : ""])
      .filter(Boolean).join(language === "zh" ? "，" : " · ") || (language === "zh" ? "待上传" : "Pending upload");
    const uploading = syncingArchiveId === item.key || syncingArchiveId === item.summaries[0]?.local_archive_id;
    const uploadLabel = item.recordCount
      ? (language === "zh" ? (projectPending ? "上传项目及记录" : "上传记录") : (projectPending ? "Upload project and records" : "Upload records"))
      : (language === "zh" ? "上传项目" : "Upload project");
    return <ArchiveProjectCard key={item.key} project={{ ...base, href: undefined, latestText: local?.latest_record_note || "",
        visibilityLabel: local?.migration_visibility === "public" ? (language === "zh" ? "公开" : "Public") : (language === "zh" ? "私密" : "Private") }}
        onClick={() => { if (local) openDetail(local.id); }}
        mobileMode compactOwnerHeader mobileShowCategoryBadge={false}
        androidOwner={{
          privateLabel: (local?.migration_visibility ? local.migration_visibility === "public" :
            item.cloud?.is_public ?? local?.source_cloud_is_public) ? null : copy.private,
          help: item.cloud?.help_status,
        }}
        actionRailSlot={<PendingUploadRail language={language} label={uploadLabel} pendingLabel={pendingLabel} busy={Boolean(syncingArchiveId)} onUpload={online && authenticatedOwnerContext ? () => void uploadPendingProject(item) : undefined} feedback={scopedUploadFeedback && !scopedUploadFeedback.recordId && item.summaries.some(summary => summary.local_archive_id === scopedUploadFeedback.archiveId) ? scopedUploadFeedback : undefined} />}
        actionSlot={<div data-no-card-nav="true"><MobileArchiveActions
          category={(local?.category || item.cloud?.category || "plant") as ArchiveCategory}
          subTags={[]} groupTags={[]} allowTaxonomyEdit={false}
          onChangeCategory={() => {}} onChangeGroup={() => {}}
          extraActions={[
            ...(projectPending ? [{
              label: language === "zh" ? "上传项目" : "Upload project",
              disabled: !online || !authenticatedOwnerContext || Boolean(syncingArchiveId),
              onClick: () => { if (!syncingArchiveId) void uploadPendingProjectOnly(item); },
            }] : []),
            {
              label: item.creating ? (language === "zh" ? "删除" : "Delete") : (language === "zh" ? "放弃修改" : "Discard changes"),
              danger: true, disabled: !canDiscardProject(item) || Boolean(syncingArchiveId),
              onClick: () => {
                if (readOwnerContext?.userId && !syncingArchiveId && canDiscardProject(item)) {
                  setPendingCancelTarget({ key: item.key, creating: item.creating, archiveId: item.summaries[0].local_archive_id, ownerId: readOwnerContext.userId, screen });
                }
              }
            }
          ]} /></div>} />;
  }
  function actionOptions(taxonomy: ProjectTaxonomyEntry[]) {
    const subTags = taxonomy.filter((item) => item.kind === "subcategory")
      .map((item) => ({ id: item.id, name: item.label, category: item.category }));
    const groupTags = taxonomy.filter((item) => item.kind === "group" && item.parentId)
      .map((item) => ({ id: item.id, name: item.label, sub_tag_id: item.parentId! }));
    return { subTags, groupTags };
  }
  const localOptions = useMemo(() => actionOptions(localTaxonomy), [localTaxonomy]);
  const cloudOptions = useMemo(() => actionOptions(cloudTaxonomy), [cloudTaxonomy]);
  function renderProjectActions(archive: CloudArchiveSummary | LocalArchiveSummary, source: "cloud" | "local" | "cache") {
    const category = archive.category as ArchiveCategory;
    const { subTags, groupTags } = source === "local" ? localOptions : cloudOptions;
    const local = source === "cloud" ? null : archive as LocalArchiveSummary;
    const subId = source === "cloud" ? (archive as CloudArchiveSummary).sub_tag_id
      : subTags.find((item) => item.category === category && item.name === local?.subcategory)?.id;
    const groupId = source === "cloud" ? (archive as CloudArchiveSummary).group_tag_id
      : groupTags.find((item) => item.sub_tag_id === subId && item.name === local?.group_name)?.id;
    const refresh = async () => {
      if (source === "cloud") await loadCloudList(cloudUserId);
      else await loadList();
      if (screen.kind === "detail" && screen.archiveId === archive.id) await loadDetail(archive.id);
    };
    const mutate = async (fields: Record<string, string | null | boolean>) => {
      try {
        if (source === "cloud" && cloudUserId && online) {
          const key = cloudUserId + ":" + archive.id;
          if (cardWrites.current.has(key)) return;
          cardWrites.current.add(key);
          try {
            const result = await supabase.from("archives").update(fields)
              .eq("id", archive.id).eq("user_id", cloudUserId).is("trashed_at", null).select("id").single();
            if (result.error || !result.data) throw result.error || new Error("archive_unavailable");
            updateOwnerCard(cloudUserId, archive.id, fields);
          } finally { cardWrites.current.delete(key); }
          return;
        } else if (source === "local") {
          await updateLocalArchiveFields(archive.id, fields, ownerContext);
        } else return;
        await refresh();
      } catch (error) {
        const expired = error && typeof error === "object" && "message" in error &&
          typeof error.message === "string" && /jwt expired|session expired/i.test(error.message);
        showToast(expired
          ? (language === "zh" ? "登录已过期，请重新登录。" : "Your session expired. Sign in again.")
          : (language === "zh" ? "项目更新失败，请检查权限或网络。" : "Project update failed. Check permissions or connection."));
      }
    };
    const moveCloudToTrash = async () => {
      if (!online || !cloudUserId || authenticatedOwnerContext?.userId !== cloudUserId) {
        showToast(language === "zh" ? "请联网并登录云端账号后再操作。" : "Connect and sign in before moving a cloud project.");
        return;
      }
      try {
        if (!await requestCloudTrash("archives", archive.id)) {
          showToast(language === "zh" ? "移入云回收站失败，请检查账号权限或网络。" : "Could not move cloud project to trash; check account permissions or connection.");
          return;
        }
        if (getAndroidAuthSnapshot().sessionUserId !== cloudUserId) return;
        setCloudArchives(rows => rows.filter(row => row.id !== archive.id));
        showToast(language === "zh" ? "已移入回收站" : "Moved to trash");
        await refresh();
      } catch (error) {
        showToast((language === "zh" ? "移入云回收站失败，请稍后重试。" : "Cloud trash operation failed; try again later."));
      }
    };
    return <MobileArchiveActions
      category={category} subTagId={subId} groupTagId={groupId}
      subTags={subTags} groupTags={groupTags}
      categoryDepths={source === "local" ? getLocalArchiveCategoryDepths(ownerContext?.userId) : cloudDepths}
      ended={archive.status === "ended"}
      isPublic={source === "cloud" && Boolean((archive as CloudArchiveSummary).is_public)}
      allowTaxonomyEdit={source !== "cache"}
      taxonomyUnavailableLabel={source === "cache" ? (language === "zh" ? "联网后可操作" : "Available when online") : undefined}
      onChangeCategory={(value) => {
        const sub = subTags.find((item) => item.id === value);
        const next = sub ? sub.category : value as ArchiveCategory;
        void mutate(source === "cloud"
          ? { category: next, sub_tag_id: sub?.id || null, group_tag_id: null }
          : { category: next, subcategory: sub?.name || null, group_name: null });
      }}
      onChangeGroup={(value) => void mutate(source === "cloud"
        ? { group_tag_id: value || null }
        : { group_name: groupTags.find((item) => item.id === value)?.name || null })}
      onToggleEnded={source === "cache" ? undefined : () => void mutate({ status: archive.status === "ended" ? "active" : "ended", ended_at: archive.status === "ended" ? null : new Date().toISOString() })}
      onTogglePublic={source === "cloud" ? () => void mutate({ is_public: !(archive as CloudArchiveSummary).is_public }) : undefined}
      onMoveToTrash={source === "local" ? () => {
        setTrashMoveConfirm({
          message: language === "zh" ? "将这个本地项目移入回收站？" : "Move this local project to trash?",
          action: () => {
            void setLocalProjectTrashed(archive.id, true, ownerContext)
              .then(() => loadList()).catch((cause) => showToast(language === "zh" ? "操作未确认，请刷新查看后再试。" : "Operation unconfirmed. Refresh before trying again."));
          },
        });
      } : source === "cloud" ? () => {
        setTrashMoveConfirm({
          message: language === "zh" ? "将这个云项目移入回收站？" : "Move this cloud project to trash?",
          action: () => { void moveCloudToTrash(); },
        });
      } : undefined}
      extraActions={source === "local" && local && canOfferLocalCloudTransfer(local) ? [{
        label: language === "zh" ? "上传到云端" : "Upload to cloud",
        onClick: () => beginLocalTransfer(local.id),
      }] : []}
    />;
  }
  const baseNavigationItems = getMobilePrimaryNavigationDescriptors({
    home: copy.home,
    following: copy.follow,
    market: copy.market,
    me: copy.me,
  });
  const bottomNavigationItems: [
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
  ] = baseNavigationItems.map((item) => {
    if (item.id === "home") {
      return {
        ...item,
        active:
          screen.kind === "activity" ||
          screen.kind === "discover-search" ||
          screen.kind === "public-detail" ||
          screen.kind === "experience" ||
          screen.kind === "guides" ||
          screen.kind === "planting-timing" ||
          screen.kind === "plant-detail" ||
          screen.kind === "guide-detail",
        onSelect: () => setScreen({ kind: "activity" }),
      };
    }
    if (item.id === "following") {
      return {
        ...item,
        active: screen.kind === "following",
        onSelect: () => setScreen({ kind: "following" }),
      };
    }
    if (item.id === "market") {
      return {
        ...item,
        active: screen.kind === "market" || screen.kind === "market-mine" || screen.kind === "market-new" || screen.kind === "market-edit" || screen.kind === "market-detail",
        onSelect: () => setScreen({ kind: "market" }),
      };
    }
    return {
      ...item,
      active: !["activity", "experience", "my-experience", "experience-new", "experience-detail", "following", "market", "market-mine", "market-new", "market-edit", "market-detail", "planting-timing", "guides", "plant-detail", "guide-detail", "discover-search", "public-detail"].includes(screen.kind),
      onSelect: goList,
    };
  }) as [
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
    MobileBottomNavigationItem,
  ];

  const homeSectionOwnsTopNav = ["list", "activity", "discover-search", "experience", "my-experience", "experience-new", "experience-detail", "guides", "following", "market", "market-mine", "market-new", "market-edit", "market-detail", "profile", "project-categories", "plant-detail", "guide-detail", "public-detail"].includes(screen.kind);
  const detailOwnsTopNav = ["detail", "cloud-detail", "public-cloud-detail", "edit-project", "new-record", "edit-record", "new-project", "project-destination"].includes(screen.kind);
  const storageUsedBytes = Math.max(0, Number(spaceProfile?.storage_used || 0));
  const storageLimitBytes = Math.max(
    0,
    Number(membership?.storage_limit_bytes || spaceProfile?.storage_limit || 0),
  );
  const storageUsagePercent = storageLimitBytes > 0
    ? Math.min(100, (storageUsedBytes / storageLimitBytes) * 100)
    : 0;
  const storageTotalLabel = storageLimitBytes > 0
    ? formatStorage(storageLimitBytes)
    : "—";
  const hasAuthenticatedIdentity = Boolean(readOwnerContext?.userId);
  const showGuestProfileWelcome = screen.kind === "profile" && !hasAuthenticatedIdentity;
  const verifiedUserId = online && auth.verification === "verified" && !auth.explicitSignedOut ? cloudUserId : null;
  const destination = screen;
  const freeNotice = Boolean(verifiedUserId && membership?.user_id === verifiedUserId && !hasActivePlus(membership));
  const openingProject = destination.kind === "cloud-detail" && liveCloudWorkspace && loadedCloudOwner === verifiedUserId
    ? cloudArchives.find(row => row.id === destination.archiveId) : undefined;
  const previewProject = openingProject || (!online && destination.kind === "cloud-detail" && readOwnerContext?.userId
    ? cloudCaches.find(row => row.local_owner_user_id === readOwnerContext.userId && row.source_cloud_archive_id === destination.archiveId)
    : undefined);
  const openingCard = useMemo(() => {
    if (screen.kind !== "experience-detail") return;
    if (screen.returnTo !== "my-experience") return displayedExperience?.find(card => card.id === screen.id);
    if (!verifiedUserId) return;
    const cards = firstScreen(verifiedUserId, language, "my-experience").read<ExperienceCardListItem[]>();
    return Array.isArray(cards) ? cards.find(card => card.id === screen.id) : undefined;
  }, [screen, verifiedUserId, language, displayedExperience]);
  useEffect(() => {
    if (["list", "my-experience", "video-cards"].includes(screen.kind)) void recheckAndroidConnectivity();
  }, [screen.kind]);
  const connectionLabel = useSpaceConnectionLabel(serviceConnectivity, language);
  const membershipLabel = readOwnerContext && !membership ? "—" : getUserTypeLabel(
    { signedIn: hasAuthenticatedIdentity, membership: hasAuthenticatedIdentity ? membership : null },
    language,
  );
  const identityLabel = !hasAuthenticatedIdentity && auth.status === "checking"
    ? connectionLabel ?? "—"
    : connectionLabel
    ? [membershipLabel === "—" ? null : membershipLabel, connectionLabel].filter(Boolean).join("\u2002")
    : membershipLabel;
  function renderOwnerDetail(screen: Extract<Screen, {kind: "cloud-detail"}>) {
    return (
        <div style={{ display: "contents" }}>
        <MobileShellErrorBoundary routeKind="cloud-detail" archiveId={screen.archiveId}
          title={language === "zh" ? "无法打开云项目" : "Could not open cloud project"}
          message={language === "zh" ? "项目详情加载失败。" : "The project failed to render."}
          backLabel={copy.mySpace} onBack={() => goBackInShell({ kind: "list" })}>
          <ShellPageOptions detailPreview={previewProject ? { title: previewProject.title || copy.project } : undefined}>
          <CloudProjectRuntime ownerLabel={spaceProfile?.username || undefined}
            key={screen.archiveId}
            archiveId={screen.archiveId}
            openingProject={openingProject}
            online={online && Boolean(authenticatedOwnerContext)}
            readOwnerContext={readOwnerContext}
            authenticatedOwnerContext={authenticatedOwnerContext}
            onBack={() => goBackInShell({ kind: "list" })}
            onStatusChanged={(help, isPublic) => {
              if (!authenticatedOwnerContext || loadedCloudOwner !== authenticatedOwnerContext.userId) return;
              setCloudArchives(rows => rows.map(row => row.id === screen.archiveId
                ? { ...row, help_status: help, is_public: isPublic } : row));
            }}
            onCacheChanged={async fields => {
              if (fields && authenticatedOwnerContext?.userId) {
                updateOwnerCard(authenticatedOwnerContext.userId, screen.archiveId, fields);
                return;
              }
              if (!readOwnerContext) return;
              await Promise.all([
                loadList(readOwnerContext),
                online && authenticatedOwnerContext ? loadCloudList(authenticatedOwnerContext.userId) : undefined,
              ]);
            }}
            onAddRecord={(id) => setScreen({ kind: "new-record", archiveId: id })}
            onDeleteArchive={(id) => void handleDeleteArchive(id)}
            onDeleteRecord={(recordId, id) => void handleDeleteRecord(recordId, id)}
            pendingDetail={cloudPendingDetail?.archive.source_cloud_archive_id === screen.archiveId && cloudPendingDetail.archive.local_owner_user_id === readOwnerContext?.userId ? cloudPendingDetail : null}
            pendingBusy={Boolean(syncingArchiveId)}
            uploadFeedback={scopedUploadFeedback}
            onEditPendingRecord={(recordId, localId) => setScreen({ kind: "edit-record", archiveId: localId, recordId })}
            onUploadPendingRecord={(recordId, localId) => uploadPendingRecord(recordId, localId)}
            quickAddDraft={draftDestination.current === screen ? quickAddDraft : null}
            addRecordRequest={detailAddRecordRequest?.archiveId === screen.archiveId ? detailAddRecordRequest.nonce : 0}
            onQuickAddSaved={() => setQuickAddDraft(null)}
          />
          </ShellPageOptions>

        </MobileShellErrorBoundary>
        </div>
    );
  }
  function renderCloudAccessOptions() {
    const signedIn = auth.status === "signed-in" && Boolean(cloudUserId);
    return <section className="panel" data-android-cloud-access-options="true">
      <strong>{language === "zh" ? "使用 LifeSpace 云空间" : "Use LifeSpace cloud space"}</strong>
      <p>{language === "zh"
        ? "注册并登录即可使用 Free 云空间（30 MB）；Plus 云空间为 1 GB。"
        : "Sign in or register for Free cloud storage (30 MB); Plus includes 1 GB."}</p>
      {!signedIn ? <button type="button" className="secondary-button" onClick={() =>
        openCloudLogin(screen.kind === "local-transfer" ? "local-transfer" : "list-cloud",
          screen.kind === "local-transfer" ? screen.archiveId : undefined)
      }>{language === "zh" ? "登录或注册" : "Sign in or register"}</button> : null}
      <div className="action-row">
        {signedIn ? <button type="button" className="secondary-button" onClick={() => {
          if (!online) { showToast(copy.needNetwork); return; }
          setScreen({ kind: "membership-payment" });
        }}>{language === "zh" ? "升级Plus会员" : "Upgrade to Plus"}</button> : <button type="button" className="secondary-button" onClick={() => setScreen({ kind: "membership-benefits" })}>{language === "zh" ? "会员类别说明" : "Membership benefits"}</button>}
      </div>
    </section>;
  }

  if (localStartupFailure) {
    return <main className="offline-shell loading" data-w5-local-startup={localStartupFailure}>
      <p role="alert">{localStartupFailure === "timeout"
        ? (language === "zh"
          ? "本机资料初始化尚未完成。原资料未删除，请重新启动后重试。"
          : "Local data initialization timed out. Existing data is preserved; restart to retry.")
        : (language === "zh"
          ? "读取本机资料失败。原资料未删除，请重新启动后重试。"
          : "Could not read local data. Existing data is preserved; restart to retry.")}</p>
      <button type="button" className="secondary-button" onClick={() => window.location.reload()}>
        {language === "zh" ? "重新启动并重试" : "Restart and retry"}
      </button>
    </main>;
  }
  if (loading || !firstUseChecked) {
    return <main className="offline-shell loading" aria-busy="true"><img src="/brand/youshi-space-icon-192.png" alt="" width={54} height={54} /></main>;
  }

  const isOffline = serviceConnectivity.status === "offline" || serviceConnectivity.transportStatus === "disconnected";
  const offlineRecord = isOffline && ["new-record", "edit-record", "quick-add-record"].includes(screen.kind);
  const offlineProject = isOffline && screen.kind === "new-project" && newProjectDestination === "pending-cloud";
  const pageStatus = offlineProject
    ? (language === "zh" ? "离线，暂存本机，联网后请手动上传" : "Offline. Saved locally. Upload manually when online.")
    : !offlineRecord && !["activity", "experience", "following", "market"].includes(screen.kind)
    && !(screen.kind === "profile" && offlineOwnerRead)
    && !(screen.kind === "list" && auth.status === "checking")
    && showShellConnection(screen.kind, hasAuthenticatedIdentity || (auth.status !== "checking" && auth.status !== "signed-out"))
    ? connectionLabel : null;
  const feedNotice = online && connectionLabel ? <div className="shell-connection" role="status">{connectionLabel}</div> : null;
  const spaceIdentity = (<PersonalSpaceMobileIdentity
              avatarUrl={hasAuthenticatedIdentity ? spaceProfile?.avatar_url : null}
              username={
                hasAuthenticatedIdentity
                  ? spaceProfile?.username || auth.email || (language === "zh" ? "我的空间" : "My space")
                  : language === "zh" ? "我的空间" : "My space"
              }
              membershipLabel={identityLabel}
              storageUsagePercent={hasAuthenticatedIdentity ? storageUsagePercent : null}
              storageTotalLabel={hasAuthenticatedIdentity ? storageTotalLabel : null}
              language={language}
              profileHref="/profile"
              notificationSlot={hasAuthenticatedIdentity ? (
                <>
                  <SpaceNotificationBell ownerId={verifiedUserId} onOpen={() => setScreen({kind:"notifications"})} />
                  <button type="button" className="space-create" onClick={() => openNewProjectEntry()}>＋{copy.project}</button>
                </>
              ) : online ? (
                <button type="button" className="secondary-button" onClick={() => openCloudLogin("profile")}>
                  {copy.login}
                </button>
              ) : null}
            />);
  const spaceNavigation = hasAuthenticatedIdentity ? (
    <PersonalSpaceSectionNav active={screen.kind === "my-experience" ? "experience" : screen.kind === "video-cards" ? "videos" : "projects"} language={language} projectCount={liveCloudWorkspace || !readOwnerContext ? cloudSourceCount :
      Math.max(cloudSourceCount, readConfirmedCloudArchiveIds(readOwnerContext.userId)?.size ?? 0) || undefined} experienceCount={experienceCardCount ?? 0} videoCount={videoCardCount}
      onProjects={() => { if (screen.kind !== "list") { setProjectSearchOpen(false); setProjectQuery(""); setScreen({ kind: "list" }); } }}
      onExperience={() => { if (screen.kind === "my-experience") return; setProjectSearchOpen(false); setProjectQuery(""); applyShellPath("/experience-cards"); }}
      onVideos={() => { if (screen.kind === "video-cards") return; setProjectSearchOpen(false); setProjectQuery(""); applyShellPath("/video-cards"); }}
      onSearch={() => { setProjectSearchOpen(v => !v); if (projectSearchOpen) setProjectQuery(""); }} searchExpanded={projectSearchOpen} />
  ) : null;
  const spaceSearch = projectSearchOpen && <PersonalSpaceSearchInput section={screen.kind === "my-experience" ? "experience" : screen.kind === "video-cards" ? "videos" : "projects"} language={language} value={projectQuery} onChange={setProjectQuery} />;
  const sharedSpaceControls = <><div className="ls-sticky-workspace-header">{spaceIdentity}</div>{spaceNavigation}{spaceSearch}</>;
  return (
    <ProjectCountsContext.Provider value={scopedCounts}>
    <InternalNavigationProvider
      onNavigate={(href) => {
        try {
          const url = new URL(href, window.location.origin);
          if (url.origin !== window.location.origin) return false;
          if (applyShellPath(url.pathname, url.search)) return true;
          showToast(online ? copy.webOnly : copy.needNetwork);
          return true;
        } catch {
          return false;
        }
      }}
    >
      <KeyboardLayoutGuard />
      <AndroidUpdateNotice pathname={screen.kind === "app-update" ? "/app-update" : "/archive"} />
    <main className="offline-shell" data-offline-project={offlineProject || undefined} style={pageStatus ? { "--shell-status": JSON.stringify(pageStatus) } as React.CSSProperties : undefined}>
      {pageStatus ? (
        <div className="shell-connection" role="status" lang={language}><span>{pageStatus}</span></div>
      ) : null}
      <PullRefresh page={screen.kind} online={online} english={language === "en"} />
      {screen.kind === "welcome" || screen.kind === "about" ? <AndroidBrandIntroduction
        language={language} onLanguageChange={toggleLanguage}
        onBack={screen.kind === "about" ? returnToProfile : undefined}
        onRegister={screen.kind === "welcome" ? () => { markAndroidWelcomeCompleted(); setScreen({ kind: "register" }); } : auth.status === "signed-out" ? () => setScreen({ kind: "register" }) : undefined}
        onLogin={screen.kind === "welcome" ? () => { if (online) markAndroidWelcomeCompleted(); openCloudLogin("profile"); } : auth.status === "signed-out" ? () => openCloudLogin("profile") : undefined}
        onLocalUse={undefined}
        onBrowseHome={screen.kind === "about" ? () => setScreen({ kind: "activity" }) : undefined}
      /> : null}



      {/* Online Android has no independent SAF folder connection action.
          Keep the native plugin and legacy recovery implementation for S6. */}

      {screen.kind === "list" && auth.status === "signed-out" && !hasAuthenticatedIdentity ? (
        <AndroidBrandIntroduction language={language} onLanguageChange={toggleLanguage}
          onBrowseHome={() => setScreen({ kind: "activity" })}
          onRegister={() => setScreen({ kind: "register" })}
          onLogin={() => openCloudLogin("list-cloud")}
          onMembership={() => setScreen({ kind: "membership-benefits" })} />
      ) : screen.kind === "list" && auth.status === "checking" && !hasAuthenticatedIdentity ? (
        <div data-android-shell-page="personal-space">
          {spaceIdentity}
          <PersonalSpaceSectionNav active="projects" language={language} disabled />
          {auth.verification === "service-unavailable" ? (
            <p className="muted" role="status">{copy.noCachedProjects}</p>
          ) : <section className="app-list-frame" aria-busy="true" />}
        </div>
      ) : screen.kind === "list" || (keepProjects && readOwnerContext?.userId === cloudUserId && cloudReadable) ? (
        <div hidden={screen.kind !== "list"} data-android-shell-page="personal-space" aria-busy={sourceFilter === "cloud" && auth.status === "signed-in" && online && !cloudReadable && !membership}>
        <ArchiveWorkspaceTemplate<ShellSourceFilter>
          headerSlot={
            spaceIdentity
          }
          online={online}
          showConnectivityNotice={false}
          sourceOptions={w5WorkspaceSources(offlineOwnerRead ? "offline-owner-read" : auth.status).map((value) => ({
            value,
            ...(value === "all"
              ? { label: copy.all, count: workspace.counts.all }
              : value === "cloud"
                ? { label: language === "zh" ? "我的项目" : "My projects", count: cloudSourceCount }
                  : { label: copy.local, count: workspace.counts.local }),
          }))}
          activeSource={sourceFilter}
          packVisibleSources
          onSelectSource={(source) => {
            setSourceFilter(source);

            setSubcategoryFilter(null);
            setGroupFilter(null);
            setScreen({ kind: "list" });
          }}
          onCreateArchive={openNewProjectEntry}
          showCreateToolbar={false}
          showSourceSwitcher={!hasAuthenticatedIdentity}
          sectionNavSlot={<>{spaceNavigation}{spaceSearch}</>}
          filtersSlot={(
            <>
            <ArchiveTaxonomyPanel
              sortSlot={<CategorySortControl portalMenu value={projectSort} language={language} onChange={setProjectSort}
                options={[
                  { value: "created", label: language === "zh" ? "最新建立" : "Newest created" },
                  { value: "updated", label: language === "zh" ? "最新更新" : "Latest update" },
                  { value: "name", label: language === "zh" ? "名称" : "Name" },
                  { value: "pending", label: language === "zh" ? "待上传" : "Pending uploads" }
                ]} />}
              activeCategory={categoryFilter === "all" ? null : categoryFilter}
              activeSubcategoryId={subcategoryFilter}
              activeGroupId={groupFilter}
              subcategories={visibleSubcategories}
              groups={visibleGroups}
              mobileMode
              showSubcategoryRow={sourceFilter !== "all" && categoryFilter !== "all" && activeDepths[categoryFilter] >= 2}
              showGroupRow={sourceFilter !== "all" && categoryFilter !== "all" && activeDepths[categoryFilter] >= 3}
              onReset={() => { setCategoryFilter("all"); setSubcategoryFilter(null); setGroupFilter(null); }}
              onSelectCategory={(category) => { setCategoryFilter(category); setSubcategoryFilter(null); setGroupFilter(null); }}
              onResetSubcategory={() => { setSubcategoryFilter(null); setGroupFilter(null); }}
              onSelectSubcategory={(chip) => { setSubcategoryFilter(chip.id); setGroupFilter(null); }}
              onCreateSubcategory={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (category, name) => mutateWorkspaceTaxonomy("create", "subcategory", category, undefined, name) : undefined}
              onRenameSubcategory={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (chip, name) => mutateWorkspaceTaxonomy("rename", "subcategory", categoryFilter as ArchiveCategory, chip, name) : undefined}
              onDeleteSubcategory={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (chip) => mutateWorkspaceTaxonomy("delete", "subcategory", categoryFilter as ArchiveCategory, chip) : undefined}
              onResetGroup={() => setGroupFilter(null)}
              onSelectGroup={(chip) => setGroupFilter(chip.id)}
              onCreateGroup={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (name) => mutateWorkspaceTaxonomy("create", "group", categoryFilter as ArchiveCategory, undefined, name) : undefined}
              onRenameGroup={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (chip, name) => mutateWorkspaceTaxonomy("rename", "group", categoryFilter as ArchiveCategory, chip, name) : undefined}
              onDeleteGroup={canEditLocalTaxonomy || canEditCloudTaxonomy
                ? (chip) => mutateWorkspaceTaxonomy("delete", "group", categoryFilter as ArchiveCategory, chip) : undefined}
            />
            </>
          )}
          noticeSlot={ownerContext && unownedCount > 0 ? (
            <section className="notice warning">
              <strong>{copy.unownedTitle}</strong>
              <p>{copy.unownedBody}</p>
              <div className="action-row">
                <button className="secondary-button" type="button" onClick={() => void claimUnowned()}>
                  {copy.claim}
                </button>
              </div>
            </section>
          ) : null}
        >
          {(hasPendingWork || scopedUploadFeedback?.phase === "uploading" || scopedUploadFeedback?.receipt) && <div className="pending-upload-summary">
            <span hidden={Boolean(scopedUploadFeedback?.receipt || scopedUploadFeedback?.phase === "uploading")} style={{ fontSize: 12, fontWeight: 400 }}>{[
              workspace.pendingCounts.record > 0 && (language === "zh" ? "待上传记录 " : "Pending records ") + workspace.pendingCounts.record,
              workspace.pendingCounts.archive > 0 && (language === "zh" ? "待上传项目 " : "Pending projects ") + workspace.pendingCounts.archive,
            ].filter(Boolean).join(" · ")}</span>
            {online && authenticatedOwnerContext && cloudUserId ? <PendingUploadRail aggregate language={language} label={language === "zh" ? "一键上传" : "Upload all"} pendingLabel="" busy={Boolean(syncingArchiveId)} onUpload={() => void uploadAllPending()} feedback={scopedUploadFeedback?.receipt || scopedUploadFeedback?.phase === "uploading" || syncingArchiveId === "all" || scopedUploadFeedback?.archiveId === "all" ? scopedUploadFeedback : undefined} /> : null}
          </div>}
          {readOwnerContext && cloudReadable && sourceFilter !== "local" ? (
            <>
              {cloudError && cloudUserId && !liveCloudWorkspace && !cloudCaches.some(row => row.local_owner_user_id === cloudUserId) ? <section className="notice warning"><p>{cloudError}</p></section> : null}
              <div className="project-list" key={readOwnerContext.userId}
                data-android-live-cloud-list={liveCloudWorkspace ? "true" : undefined}
                data-android-cloud-cache-list={!liveCloudWorkspace ? "true" : undefined}>
                {liveCloudWorkspace
                  ? (sourceFilter === "all" ? activeFilteredCloudArchives.map(renderCloudProjectCard) : cloudListWithDrafts(filteredCloudArchives, renderCloudProjectCard))
                  : (sourceFilter === "all" ? activeFilteredCloudCaches.map(renderCloudCacheCard) : cloudListWithDrafts(filteredCloudCaches, renderCloudCacheCard))}
              </div>
              {sourceFilter === "cloud" && !filteredPending.length && (liveCloudWorkspace ? !filteredCloudArchives.length : !filteredCloudCaches.length)
                ? cloudLoading ? <section className="app-list-frame" aria-busy="true" />
                  : loading || auth.status === "checking" || serviceConnectivity.status === "checking" ||
                    (online && authenticatedOwnerContext && !liveCloudWorkspace && !cloudError) ? null
                  : !cloudError ? <section className="panel empty">{liveCloudWorkspace ? (language === "zh" ? "还没有云端项目" : "No cloud projects yet")
                    : workspace.normalCache.length || workspace.pending.length
                      ? (language === "zh" ? "当前筛选下没有已缓存的项目" : "No cached projects match these filters")
                      : (language === "zh" ? "本机暂无项目缓存，请联网打开我的空间后再试" : "No projects cached yet. Open My Space online and try again.")}</section> : null
                : null}
            </>
          ) : null}

          {localSpaceEnabled && sourceFilter !== "cloud" ? (
            filteredLocalArchives.length ? (
              <div className="project-list">
                {(sourceFilter === "all" ? activeFilteredLocalArchives : orderedFilteredLocalArchives).map(renderLocalProjectCard)}
              </div>
            ) : sourceFilter === "local" && !safRegrantNeeded ? (
              <section className="panel empty">
                <strong>{copy.noProjects}</strong>
                {copy.noProjectsHint}
              </section>
            ) : null
          ) : null}

          {auth.status === "signed-in" && localSpaceEnabled && sourceFilter === "all" &&
          ((liveCloudWorkspace ? endedFilteredCloudArchives.length : endedFilteredCloudCaches.length) > 0 || endedFilteredLocalArchives.length > 0) ? (
            <div className="project-list" data-android-ended-projects="true">
              {liveCloudWorkspace ? endedFilteredCloudArchives.map(renderCloudProjectCard) : endedFilteredCloudCaches.map(renderCloudCacheCard)}
              {endedFilteredLocalArchives.map(renderLocalProjectCard)}
            </div>
          ) : null}

          {auth.status === "signed-in" && localSpaceEnabled && sourceFilter === "all" &&
          filteredLocalArchives.length === 0 &&
          !safRegrantNeeded &&
          filteredPending.length === 0 &&
          (liveCloudWorkspace
            ? !cloudLoading && filteredCloudArchives.length === 0
            : filteredCloudCaches.length === 0) ? (
            <section className="panel empty">
              <strong>{copy.noProjects}</strong>
              {copy.noProjectsHint}
            </section>
          ) : null}
        </ArchiveWorkspaceTemplate>
        </div>
      ) : null}

      {screen.kind === "quick-add" ? (
        <AndroidQuickCamera
          language={language}
          onCapture={(file) => acceptQuickAddImageFiles([file], "camera")}
          onAlbum={() => void openQuickAddAlbum()}
          onSkip={skipQuickAddPhotos}
          onCancel={() => { setQuickAddDraft(null); goList(); }}
        />
      ) : null}

      {screen.kind === "quick-add-record" && quickAddDraft ? (
        <RecordForm
          offline={offlineRecord}
          copy={copy}
          language={language}
          plusPhotos={membership?.user_id === readOwnerContext?.userId && hasActivePlus(membership)}
          draftOnly
          initialFiles={quickAddDraft.files}
          initialCapturedAt={quickAddDraft.capturedAt}
          initialNote={quickAddDraft.note}
          initialTimeMode={quickAddDraft.timeMode}
          initialRecordTime={quickAddDraft.recordTime}
          initialCustomTime={quickAddDraft.customTime}
          initialVisibility={quickAddDraft.visibility ?? "public"}
          initialSplitByDate={quickAddDraft.splitByDate}
          initialQualities={quickAddDraft.qualities}
          draftSource={quickAddDraft.source}
          onCancel={() => { setQuickAddDraft(null); goList(); }}
          onNext={(draft) => { setChooseProjectSelection(null); setQuickAddDraft(draft); setScreen({ kind: "choose-project" }); }}
          onSaved={() => undefined}
        />
      ) : null}


      {screen.kind === "new-project" ? (
        auth.status !== "signed-in" && !canCreatePendingCloud ? (
          <div data-android-shell-page="s6-local-create-deferred" className="panel">
            <p>{language === "zh"
              ? "离线新建需要已验证的云端账号，才能暂存为待上传项目。请先联网登录；已有缓存和待上传记录会保留。"
              : "Creating an offline pending-cloud project requires a previously verified cloud account. Connect and sign in first; cached and pending data will be preserved."}</p>
            <button type="button" onClick={() => auth.status === "signed-in"
              ? setScreen({ ...screen, destination: online ? "live-cloud" : "pending-cloud" }, true)
              : openCloudLogin("list-cloud")}>{copy.login}</button>
          </div>
        ) : (newProjectDestination === "live-cloud" || newProjectDestination === "pending-cloud") &&
        !canCreatePendingCloud && !canCreateMembershipContent(membership) ? (
          <div data-android-shell-page="cloud-create-access">
            <MobilePageHeaderView
              title={copy.newProject}
              titleText={copy.newProject}
              showBack
              ariaLabel={copy.back}
              onBack={cancelNewProject}
            />
            {renderCloudAccessOptions()}
          </div>
        ) : <ProjectForm
          language={language}
          copy={copy}
          owner={(newProjectDestination === "pending-cloud" ? readOwnerContext : authenticatedOwnerContext) as StoredLocalOwnerContext | null}
          destination={newProjectDestination || "pending-cloud"}
          cloudTaxonomy={online ? cloudTaxonomy : cachedTaxonomy}
          cloudDepths={cloudDepths}
          guide={screen.guide}
          headerTabs={quickAddDraft && <div className="capture-tabs"><button type="button" onClick={() => setScreen({kind:"choose-project"}, true)}>{language === "zh" ? "选择已有项目" : "Existing projects"}</button><button type="button" aria-current="page">{copy.newProject}</button></div>}
          onCancel={cancelNewProject}
          onSaved={async (archive) => {
            try {
              await loadList();
            } catch (error) {
              const message = error instanceof Error ? error.message : "";
              if (message === "SAF revision conflict." || message === "SAF concurrent revision conflict.") {
                console.error("SAF project committed; rereading the list after a revision conflict.", error);
                try { await loadList(); }
                catch (retryError) {
                  console.error("SAF project committed; opening it before the list refresh finishes.", retryError);
                }
              } else { console.error("Project saved; list refresh failed.", error); }
            }
            if (archive.sync?.operation_kind !== "create-archive") showToast(copy.createSuccess);
            if (quickAddDraft) {
              finishCompletedFlow(COMPLETED_PROJECT_FLOW_KINDS, "new-record", () => {
                setScreen({ kind: "new-record", archiveId: archive.id });
              });
            } else {
              finishCompletedFlow(COMPLETED_PROJECT_FLOW_KINDS, "detail", () => {
                const item = [...archives, ...(authenticatedOwnerContext ? cloudCaches : [])].find((row) => row.id === archive.id);
                if (item) saveRecentArchiveBrowse({ id: item.id, title: item.title,
                  systemName: item.system_name || item.species_name, category: item.category, userId: item.local_owner_user_id });
                setScreen({ kind: "detail", archiveId: archive.id });
              });
            }
          }}
          onLiveSaved={async (id) => {
            void loadCloudList(authenticatedOwnerContext?.userId).catch((error) => console.error("Project saved; list refresh failed.", error));
            if (quickAddDraft) setDetailAddRecordRequest((current) => ({ archiveId: id, nonce: (current?.nonce || 0) + 1 }));
            finishCompletedFlow(COMPLETED_PROJECT_FLOW_KINDS, "cloud-detail", () => {
              setScreen({ kind: "cloud-detail", archiveId: id });
            });
            showToast(copy.createSuccess);
          }}
        />
      ) : null}

      {screen.kind === "detail" ? (
        <MobileShellErrorBoundary
          routeKind="detail"
          archiveId={"archiveId" in screen ? screen.archiveId : null}
          title={language === "zh" ? "无法打开项目" : "Could not open project"}
          message={language === "zh" ? "页面加载出错。" : "This page failed to render."}
          backLabel={language === "zh" ? "返回我的空间" : "Back to My Space"}
          retryLabel={language === "zh" ? "重试" : "Retry"}
          onBack={() => goBackInShell({ kind: "list" })}
          onRetry={() => {
            if ("archiveId" in screen) openDetail(screen.archiveId);
          }}
        >
          {detailStatus === "loading" || detailStatus === "idle" || (detailStatus === "ready" && (resolvedDetailScreen.current !== screen || detail?.archive.id !== screen.archiveId)) ? (
            <DetailFrame wrapTitle onBack={() => goBackInShell({ kind: "list" })} title={archives.find(row => row.id === screen.archiveId && row.local_owner_user_id === readOwnerContext?.userId)?.title} />
          ) : detailStatus === "ready" && detail &&
            readOwnerContext?.userId === detail.archive.local_owner_user_id ? (
            <>
              <DeviceOwnedProjectDetail
                view={ArchiveProjectDetailView}
                showFloatingAdd={false}
                ownerLabel={spaceProfile?.username || undefined}
                androidCompactChrome
                detail={detail}
                pendingPhotos={cloudPendingDetail}
                ownerContext={readOwnerContext}
                onChanged={async () => { await loadDetail(detail.archive.id); await loadList(); }}
                onBack={() => goBackInShell({ kind: "list" })}
                onAddRecord={() => setScreen({ kind: "new-record", archiveId: detail.archive.id })}
                onEditPendingRecord={recordId => setScreen({ kind: "edit-record", archiveId: detail.archive.id, recordId })}
                onUploadPendingRecord={online && authenticatedOwnerContext ? recordId => uploadPendingRecord(recordId, detail.archive.id) : undefined}
                uploadingPending={Boolean(syncingArchiveId)}
                uploadFeedback={scopedUploadFeedback?.archiveId === detail.archive.id ? scopedUploadFeedback : undefined}
                onDeleteArchive={() => void handleDeleteArchive(detail.archive.id)}
                onDeleteRecord={(recordId) => void handleDeleteRecord(recordId, detail.archive.id)}
                onTransferToCloud={canOfferLocalCloudTransfer(detail.archive) &&
                  !pendingSync.some((item) => item.local_archive_id === detail.archive.id)
                  ? () => beginLocalTransfer(detail.archive.id) : undefined}
              />
            </>
          ) : (
            <ArchiveProjectDetailStatus
              status={detailStatus === "forbidden" || detailStatus === "not-found" || detailStatus === "error" ? detailStatus : "error"}
              title={detailStatus === "forbidden"
                ? (language === "zh" ? "无法访问该项目" : "This project is not available")
                : detailStatus === "not-found"
                  ? (language === "zh" ? "找不到项目" : "Project not found")
                  : (language === "zh" ? "加载失败" : "Could not load project")}
              message={detailStatus === "forbidden"
                ? (language === "zh" ? "当前账号不能打开这个项目。" : "The current account cannot open this project.")
                : detailStatus === "not-found"
                  ? (language === "zh" ? "这个项目不存在或无法找到。" : "This project does not exist or could not be found.")
                  : (language === "zh" ? "项目加载失败，请重试。" : "The project failed to load. Please retry.")}
              backLabel={language === "zh" ? "返回我的空间" : "Back to My Space"}
              retryLabel={language === "zh" ? "重试" : "Retry"}
              onBack={() => goBackInShell({ kind: "list" })}
              onRetry={detailStatus === "error" ? () => {
                if ("archiveId" in screen) openDetail(screen.archiveId);
              } : undefined}
            />
          )}
        </MobileShellErrorBoundary>
      ) : null}

      {destination.kind === "cloud-detail" ? renderOwnerDetail(destination) : null}

      {screen.kind === "public-cloud-detail" ? (
        !online ? <>
          <MobilePageHeaderView title={language === "zh" ? "项目详情" : "Project details"} onBack={() => goBackInShell({ kind: screen.back })} />
        </> : (
        <MobileShellErrorBoundary routeKind="public-cloud-detail" archiveId={screen.archiveId}
          title={language === "zh" ? "无法打开公开项目" : "Could not open public project"}
          message={language === "zh" ? "项目详情加载失败。" : "The project failed to render."}
          backLabel={copy.mySpace} onBack={() => goBackInShell({ kind: screen.back })}>
          <PublicCloudArchiveRouteController key={screen.archiveId}
            archiveId={screen.archiveId} userId={cloudUserId} online={online} language={language} androidCompactChrome
            onBack={() => goBackInShell({ kind: screen.back })}
            onOwned={() => setScreen({ kind: "cloud-detail", archiveId: screen.archiveId }, true)} />
        </MobileShellErrorBoundary>
        )
      ) : null}

      {screen.kind === "edit-project" && detail ? (
        <ProjectForm
          language={language}
          copy={copy}
          owner={(detail.archive.sync.operation_kind === "create-archive" ? readOwnerContext : owner) as StoredLocalOwnerContext | null}
          destination={detail.archive.sync.operation_kind === "create-archive" ? "pending-cloud" : "local-only"}
          cloudTaxonomy={online ? cloudTaxonomy : cachedTaxonomy}
          cloudDepths={cloudDepths}
          archive={detail.archive}
          onCancel={() => returnFromRecordEditor(detail.archive.id)}
          onSaved={async () => {
            await loadDetail(detail.archive.id);
            await loadList();
            returnFromRecordEditor(detail.archive.id);
          }}
        />
      ) : null}

      {(screen.kind === "new-record" || screen.kind === "edit-record") && detail?.archive.id !== screen.archiveId && (
        <>
          <MobilePageHeaderView title={recordEditorLabel(language, offlineRecord, screen.kind === "edit-record", copy.addRecord)}
            showBack ariaLabel={copy.back} onBack={() => returnFromRecordEditor(screen.archiveId)} />
          <section className="panel" aria-busy={detailStatus === "loading"}>
            {detailStatus === "error" || detailStatus === "forbidden" || detailStatus === "not-found"
              ? <p role="alert">{copy.readFailed}</p> : <span className="field">{copy.recordNote}</span>}
          </section>
        </>
      )}

      {screen.kind === "new-record" && detail?.archive.id === screen.archiveId ? (
        <RecordForm
          offline={offlineRecord}
          copy={copy}
          archive={detail.archive}
          language={language}
          allowOfflineAppend={detail.archive.sync.operation_kind === "create-archive" && canAddLocalArchiveRecord(detail.archive)}
          plusPhotos={membership?.user_id === readOwnerContext?.userId && hasActivePlus(membership)}
          initialFiles={quickAddDraft?.files}
          initialCapturedAt={quickAddDraft?.capturedAt}
          initialNote={quickAddDraft?.note}
          initialTimeMode={quickAddDraft?.timeMode}
          initialRecordTime={quickAddDraft?.recordTime}
          initialCustomTime={quickAddDraft?.customTime}
          initialVisibility={quickAddDraft?.visibility}
          initialSplitByDate={quickAddDraft?.splitByDate}
          initialCycleId={quickAddDraft ? "" : undefined}
          hideCycleSelection={Boolean(quickAddDraft)}
          initialQualities={quickAddDraft?.qualities}
          autoSubmit={Boolean(quickAddDraft)}
          enforcePrivateProject={Boolean(quickAddDraft)}
          onCancel={() => {
            setQuickAddDraft(null);
            returnFromRecordEditor(detail.archive.id);
          }}
          onSaved={async () => {
            setQuickAddDraft(null);
            await Promise.all([loadDetail(detail.archive.id), loadList()]);
            returnFromRecordEditor(detail.archive.id);
          }}
        />
      ) : null}

      {screen.kind === "edit-record" && detail?.archive.id === screen.archiveId && detail.records.some(record => record.id === screen.recordId) ? (
        <RecordForm
          offline={offlineRecord}
          copy={copy}
          archive={detail.archive}
          language={language}
          plusPhotos={membership?.user_id === readOwnerContext?.userId && hasActivePlus(membership)}
          record={detail.records.find((item) => item.id === screen.recordId)}
          onCancel={() => returnFromRecordEditor(detail.archive.id)}
          onSaved={async () => {
            await Promise.all([loadDetail(detail.archive.id), loadList()]);
            showToast(copy.updateSuccess);
            returnFromRecordEditor(detail.archive.id);
          }}
        />
      ) : null}

      {screen.kind === "activity" ? <>
        <HomeSectionTabs
          active="activity"
          showGuestLanguageSwitcher={false}
          onSearch={() => setScreen({ kind: "discover-search" })}
          onSelect={(section: HomeSection) => {
            if (section === "activity") return;
            if (section === "guide") {
              setScreen({ kind: "guides" });
              return;
            }
            setScreen({ kind: "experience" });
          }}
        />
        <div data-android-shell-page="discover">
          <DiscoverFilterBar
            options={getDiscoverFilterOptions(language)}
            activeMode={activityFilterMode}
            helpOnly={activityHelpOnly}
            onChange={changeActivityFilter}
            compactMobile
          />
          {feedNotice}
          {!online ? (
            <MobileNetworkUnavailableState onReconnect={reconnect} />
          ) : (
            <DiscoverProjectGrid category={activityFilterMode}
              items={lastActivity.current.scope === activityScope ? activityItems : activityPreview ?? []}
              helpOnly={activityHelpOnly}
              showCategoryBadge={activityFilterMode === "all"}
              initialLoading={activityLoading && lastActivity.current.scope !== activityScope && !activityPreview}
              loadingMore={loadingMore}
              initialError={activityError}
              loadMoreError={moreError}
              hasMore={Boolean(activityNext)}
              loaderRef={activityLoaderRef}
              onRetryInitial={() => void loadActivity()}
              onRetryMore={() => setMoreError(false)}
              onOpenProject={(item) => openDiscoveryProject(item, "activity")}
            />
          )}
        </div>
      </> : null}

      {screen.kind === "public-detail" ? (
        !online || !publicDetailItem ? <>
          <MobilePageHeaderView title={publicDetailItem?.archive_title || (language === "zh" ? "项目详情" : "Project details")} onBack={() => goBackInShell({ kind: publicDetailBack })} />
        </> : (
          <ReadonlyPublicProjectDetail key={publicDetailItem.archive_id} item={publicDetailItem} language={language} currentUserId={cloudUserId}
            showLoadingHeader
            onBack={() => goBackInShell({ kind: publicDetailBack })} />
        )
      ) : null}

      {screen.kind === "discover-search" ? (
        <DiscoverSearchPage initialSearch={screen.search}
          offlineContent={online ? undefined : <MobileNetworkUnavailableState onReconnect={reconnect} />}
          onBack={() => screen.fromSpace || screen.search ? goBackInShell({ kind: screen.fromSpace ? "list" : "activity" }) : setScreen({ kind: "activity" })} onOpenProject={(item) => openDiscoveryProject(item, "discover-search")} />
      ) : null}

      {screen.kind === "experience" ? <>
        <HomeSectionTabs
          active="experience"
          showGuestLanguageSwitcher={false}
          onSearch={() => setExperienceSearchOpen((open) => !open)}
          onSelect={(section: HomeSection) => {
            if (section === "experience") return;
            if (section === "guide") {
              setScreen({ kind: "guides" });
              return;
            }
            setScreen({ kind: "activity" });
          }}
        />
        <section className={`${filterStyles.categoryRail} ${filterStyles.sticky}`} lang={language} aria-label={language === "en" ? "Category" : "分类"}>
          <div className={`${filterStyles.row} ${filterStyles.categoryScroll} ${filterStyles.experience}`}>
          <button
            type="button"
            onClick={() => setExperienceCategoryFilter("all")}
            className={filterStyles.button}
            aria-pressed={experienceCategoryFilter === "all"}
          >
            {language === "en" ? "All" : "全部"}
          </button>
          {archiveCategoryOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setExperienceCategoryFilter(option.value)}
              className={filterStyles.button}
              aria-pressed={experienceCategoryFilter === option.value}
            >
              <CategoryLabel label={getArchiveCategoryLabel(option.value, language)} />
            </button>
          ))}
          </div>
          <div className={filterStyles.sortSlot}><CategorySortControl portalMenu value={experienceSort} language={language} onChange={setExperienceSort}
            options={[{ value: "time", label: language === "zh" ? "按时间" : "Newest" }, { value: "heat", label: language === "zh" ? "按热度" : "Most popular" }]} /></div>
        </section>
        {experienceSearchOpen ? (
          <MobileSearchField
            autoFocus
            value={experienceQuery}
            onChange={setExperienceQuery}
            placeholder={language === "zh" ? "搜索经验" : "Search experience"}
            ariaLabel={language === "zh" ? "搜索经验" : "Search experience"}
            clearAriaLabel={language === "zh" ? "清除" : "Clear"}
            onClear={() => setExperienceQuery("")}
          />
        ) : null}
        {feedNotice}
        {!online ? (
          <MobileNetworkUnavailableState onReconnect={reconnect} />
        ) : experienceLoading && !displayedExperience ? (
          <section className="app-list-frame" aria-busy="true" />
        ) : experienceError && !displayedExperience ? (
          <section className="notice warning">
            <p>{language === "zh" ? "经验读取失败，请稍后重试。" : "Could not load experience."}</p>
            <div className="action-row">
              <button type="button" className="secondary-button" onClick={() => void loadExperience()}>
                {language === "zh" ? "重新加载" : "Retry"}
              </button>
            </div>
          </section>
        ) : visibleExperienceItems.length ? (
          <PublicExperienceGallery
            items={visibleExperienceItems}
            showCategoryBadge={experienceCategoryFilter === "all"}
            onOpenDetail={(item) => {
              rememberExperienceCardPreview(item.id, item.title, item.coverUrl);
              setScreen({ kind: "experience-detail", id: item.id });
            }}
          />
        ) : (
          <section className="panel empty">
            {language === "zh" ? "暂时没有公开经验。" : "No public experience yet."}
          </section>
        )}
        {online && experienceNext !== null ? experienceMoreError
          ? <button className="secondary-button" onClick={() => setExperienceMoreError(false)}>{language === "zh" ? "重新加载" : "Retry"}</button>
          : <div ref={experienceEnd} aria-hidden="true" /> : null}
      </> : null}

      {screen.kind === "following" || keepFollowing || (previewOwner && warmFollowOwner === previewOwner) ? (
        <div key={JSON.stringify(["following",previewOwner,language,Boolean(verifiedUserId)])} hidden={screen.kind !== "following"} data-android-shell-page="following">
            <FollowPage cacheOwner={previewOwner} feedNotice={feedNotice} feedPending={auth.status === "checking" || Boolean(previewOwner && !verifiedUserId)} onReconnect={reconnect} guestActions={auth.status === "signed-out" ? <div style={{ display: "grid", gap: 10 }}><p style={{ margin: "8px 0 0", textAlign: "center", color: "#50694b", fontSize: 14, fontWeight: 650 }}>{language === "zh" ? "欢迎加入 LifeSpace" : "Welcome to LifeSpace"}</p><div className="submit-row"><button className="secondary-button" onClick={() => setScreen({kind:"register"})}>{language === "zh" ? "注册" : "Register"}</button><button className="primary-button" onClick={() => openCloudLogin("following")}>{copy.login}</button></div></div> : undefined} prepare={Boolean(previewOwner && verifiedUserId)} visible={screen.kind === "following"} key={JSON.stringify([previewOwner,language])} />
        </div>
      ) : null}

      {screen.kind === "market" || screen.kind === "market-detail" || keepMarket || warmMarketScope === experienceScope ? (
        <div data-android-shell-page="market" hidden={screen.kind !== "market"}>
          <ShellPageOptions feedNotice={feedNotice} rememberMarketTitle={(id, title) => { marketTitle.current = {id, title, owner: previewOwner}; }} key={JSON.stringify([previewOwner, language, Boolean(verifiedUserId)])} verifiedUserId={verifiedUserId} cacheOwner={previewOwner} onReconnect={reconnect}><MarketPage /></ShellPageOptions>
        </div>
      ) : null}

      {screen.kind === "market-mine" ? (
        <div data-android-shell-page="market-mine">
          <MyMarketPostsContent key={JSON.stringify([verifiedUserId,language])} ownerId={verifiedUserId} onRequireLogin={() => openCloudLogin("market-mine")} onBack={() => setScreen({ kind: "market" })} />
        </div>
      ) : null}

      {screen.kind === "market-new" ? (() => {
        const params = new URLSearchParams((screen.search || "").replace(/^\?/, ""));
        return <div data-android-shell-page="market-new">
          <NewMarketPostContent
            sourceArchiveIdParam={params.get("archiveId") || ""}
            sourceRecordIdParam={params.get("recordId") || ""}
            onRequireLogin={() => openCloudLogin("market-new")}
            onSaved={(postId) => setScreen({ kind: "market-detail", id: postId })}
          />
        </div>;
      })() : null}

      {screen.kind === "market-edit" ? <div data-android-shell-page="market-edit">
        <MobilePageHeaderView title={language === "zh" ? "编辑集市信息" : "Edit listing"}
          onBack={() => goBackInShell({ kind: "market-detail", id: screen.id })} />
        {online ? <EditMarketPostContent key={screen.id} id={screen.id}
          onRequireLogin={() => openCloudLogin("market-mine", undefined, `/market/${screen.id}/edit`)}
          onSaved={postId => setScreen({ kind: "market-detail", id: postId }, true)} /> : <MobileNetworkUnavailableState />}
      </div> : null}

      {destination.kind === "market-detail" ? (
        <div style={{ display: "contents" }}>
          <ShellPageOptions detailPreview={marketTitle.current?.id === destination.id && marketTitle.current.owner === previewOwner
            ? {title: marketTitle.current.title} : undefined}>
            <AndroidMarketDetailController key={destination.id} id={destination.id}
              online={online} onBack={backFromMarketDetail} />
          </ShellPageOptions>
        </div>
      ) : null}

      {!online && (screen.kind === "my-experience" || screen.kind === "video-cards") ? <>{sharedSpaceControls}<MobileNetworkUnavailableState onReconnect={reconnect} /></> : null}
      {online && (screen.kind === "video-cards" || (online && auth.status === "signed-in" && cloudUserId && screen.kind === "my-experience")) ? <div key={"video-cards-" + cloudUserId + "-" + auth.status + "-" + online} style={{ display: screen.kind === "video-cards" ? "contents" : "none" }}><MyVideoCardsContent mobileMode plusPreview={!!verifiedUserId && membership?.user_id === verifiedUserId && hasActivePlus(membership)} visible={screen.kind === "video-cards"} key={JSON.stringify([previewOwner,language])} cacheOwner={previewOwner} freeNotice={freeNotice} embeddedSpace spaceControls={sharedSpaceControls} searchQuery={projectQuery} onRequireLogin={requireVideoLogin} /></div> : null}
      {screen.kind === "video-editor" ? <VideoCardEditorContent key={screen.id || "new"} cardId={screen.id}
        onRequireLogin={requireVideoLogin} onSaved={() => { if (cloudUserId && online) void loadShellIdentity(cloudUserId); setScreen({ kind: "video-cards" }); }} /> : null}
      {online && (screen.kind === "my-experience" || keepExperience || (online && auth.status === "signed-in" && cloudUserId && screen.kind === "video-cards")) ? <div key={"my-experience-" + cloudUserId + "-" + auth.status + "-" + online} style={{ display: screen.kind === "my-experience" ? "contents" : "none" }}><MyExperienceCardsContent visible={screen.kind === "my-experience"} key={JSON.stringify([previewOwner,language])} cacheOwner={previewOwner} freeNotice={freeNotice} mineOnly embeddedSpace androidPortraitCards spaceControls={sharedSpaceControls} searchQuery={projectQuery} onRequireLogin={() => openCloudLogin("profile", undefined, "/experience-cards")} /></div> : null}
      {screen.kind === "experience-new" ? (() => {
        const params = new URLSearchParams((screen.search || "").replace(/^\?/, ""));
        return <div data-android-shell-page="experience-new">
          <ExperienceCardEditor
            routerless
            initialArchiveId={params.get("archiveId")}
            onMissingUser={() => openCloudLogin("profile", undefined, `/experience-cards/new${params.get("archiveId") ? `?archiveId=${params.get("archiveId")}` : ""}`)}
            onOpenHref={(href) => {
              const url = new URL(href, "https://life-space.uk");
              if (!applyShellPath(url.pathname, url.search)) setScreen({ kind: "my-experience" });
            }}
            onSaved={(cardId) => setScreen(cardId
              ? { kind: "experience-detail", id: cardId, returnTo: "my-experience" }
              : { kind: "my-experience" })}
          />
        </div>;
      })() : null}
      {screen.kind === "experience-detail" ? !online ? <>
        <MobilePageHeaderView title={language === "zh" ? "经验卡详情" : "Experience details"} onBack={() => goBackInShell({ kind: "experience" })} />
      </> : screen.returnTo === "my-experience" || (verifiedUserId && openingCard?.user_id === verifiedUserId) ? (
        <ShellPageOptions detailPreview={openingCard ? { title: openingCard.title } : undefined}>
        <ExperienceCardContent key={screen.id} id={screen.id} routerless initialCard={openingCard}
          onBack={() => goBackInShell({ kind: screen.returnTo ?? "experience" })}
          onMissingUser={() => openCloudLogin("profile", undefined, "/experience-cards")}
          onOpenHref={(href) => {
            const url = new URL(href, "https://life-space.uk");
            if (!applyShellPath(url.pathname, url.search)) setScreen({ kind: "my-experience" });
          }} />
        </ShellPageOptions>
      ) : (
        <AndroidExperienceCardDetail key={screen.id} cardId={screen.id} initialCard={openingCard} onBack={() => goBackInShell({ kind: "experience" })} />
      ) : null}

      {screen.kind === "planting-timing" ? (
        <PlantingTiming
          onBack={() => goBackInShell({ kind: "guides" })}
          onOpen={href => applyShellPath(href.split("?")[0])}
        />
      ) : null}
      {screen.kind === "guides" ? (
        <div key={JSON.stringify([previewOwner,language,online])} data-android-shell-page="guides">
          <PlantPage offline={!online || offlineOwnerRead} offlineDirectory={directory} offlineSignedIn={Boolean(readOwnerContext?.userId)} cacheOwnerId={auth.explicitSignedOut ? null : readOwnerContext?.userId} initialGuideSearch={screen.initialGuideSearch} />
        </div>
      ) : null}
      {screen.kind === "profile" && !hasAuthenticatedIdentity ? (
        <AndroidBrandIntroduction
          language={language}
          onLanguageChange={toggleLanguage}
          onRegister={auth.status === "signed-out" && online ? () => setScreen({ kind: "register" }) : undefined}
          onLogin={auth.status === "signed-out" && online ? () => openCloudLogin("profile") : undefined}
        />
      ) : screen.kind === "profile" ? (
        <div data-android-shell-page="profile">
          <MobileShellErrorBoundary
            routeKind="profile"
            title={language === "zh" ? "无法打开资料" : "Could not open profile"}
            message={language === "zh" ? "页面加载出错。" : "This page failed to render."}
            backLabel={language === "zh" ? "返回我的空间" : "Back to My Space"}
            onBack={goList}
          >
            <AndroidProfileController
              initialModule={screen.module}
              key={readOwnerContext?.userId}
              exitSave={profileExitSave}
              snapshot={buildOfflineProfileSnapshot({
                owner: readOwnerContext as StoredLocalOwnerContext | null,
                profile: readOwnerContext?.userId === owner?.userId ? spaceProfile : null,
                membership: readOwnerContext?.userId === owner?.userId ? membership : null,
                experienceCardCount: readOwnerContext?.userId === owner?.userId ? experienceCardCount : null,
              })}
              online={online && cloudUserId === owner?.userId}
              offlineStatus={offlineOwnerRead}
              signedIn={auth.status === "signed-in"}
              onBack={() => goBackInShell({ kind: "list" })}
              onLogout={readOwnerContext ? () => void logoutFromProfile() : undefined}
              onLogin={online && auth.status === "signed-out" ? () => openCloudLogin("profile") : undefined}
              onProfileSaved={() => cloudUserId ? void loadShellIdentity(cloudUserId) : undefined}
            />
          </MobileShellErrorBoundary>
        </div>
      ) : null}

      {screen.kind === "adoption-sources" && <section data-android-shell-page="adoption-sources">
        <MobilePageHeaderView title={language === "zh" ? "采纳记录" : "Adoption history"} showBack ariaLabel={copy.back} onBack={returnToProfile} />
        {online && cloudUserId ? <ProfileFlowersContent key={cloudUserId} defaultTab={screen.sent ? "sent" : "received"} onSignedOut={returnToProfile} /> : <p>{language === "zh" ? "请联网并登录后查看采纳来源。" : "Connect and sign in to view adoptions."}</p>}
      </section>}
      {screen.kind === "project-categories" ? (
        <div data-android-shell-page="project-categories">
          <MobileShellErrorBoundary
            routeKind="project-categories"
            title={language === "zh" ? "无法打开分组设置" : "Could not open group settings"}
            message={language === "zh" ? "页面加载出错。" : "This page failed to render."}
            backLabel={language === "zh" ? "返回资料" : "Back to profile"}
            onBack={returnToProfile}
          >
            <OfflineProjectCategorySettings
              ownerUserId={ownerContext?.userId || owner?.userId || ""}
              online={online}
              cloudUserId={cloudUserId}
              onBack={returnToProfile}
            />
          </MobileShellErrorBoundary>
        </div>
      ) : null}
      {screen.kind === "notifications" ? <section data-android-shell-page="notifications">
        {online ? <NotificationsContent onBack={() => {
          const prior = shellStackRef.current.at(-2);
          if (prior && (prior.kind === "list" || prior.kind === "my-experience" || prior.kind === "video-cards")) {
            goBackInShell(prior);
          } else {
            setScreen({ kind: "list" }, true);
          }
        }} /> : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />}
      </section> : null}
      {screen.kind === "profile-activity" ? <section data-android-shell-page="profile-activity"><MobilePageHeaderView title={language === "zh" ? "评论和留言" : "Comments & messages"} showBack ariaLabel={copy.back} onBack={returnToProfile} /><div style={{paddingBlock:10}}>{online && cloudUserId ? <MyActivityPanel key={cloudUserId} ownerId={cloudUserId} embedded /> : <p>{language === "zh" ? "请联网并登录后查看评论和留言。" : "Connect and sign in to view comments and messages."}</p>}</div></section> : null}
      {screen.kind === "recent" ? <AndroidRecentBrowse
        online={online}
        onBack={returnToProfile}
        onOpen={(id) => { applyShellPath(`${[...archives, ...(readOwnerContext ? cloudCaches : [])].some((row) => row.id === id) ? "/local" : ""}/archive/${encodeURIComponent(id)}`); }}
      /> : null}
      {screen.kind === "trash" ? <AndroidLocalTrash ownerContext={ownerContext} key={cloudUserId || "guest"}
        online={online} onBack={returnToProfile} onRequireLogin={() => openCloudLogin("trash")}
        onLocalChanged={() => loadList()}
        onCloudRestored={async () => { await loadCloudList(cloudUserId); }} /> : null}
      {screen.kind === "membership-overview" ? <section data-android-shell-page="membership-overview">
        <MobilePageHeaderView title={language === "zh" ? "会员方案" : "Membership"} titleText={language === "zh" ? "会员方案" : "Membership"} showBack ariaLabel={copy.back} onBack={() => goBackInShell({ kind: "list" })} />
        {online ? <MembershipPage /> : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />}
      </section> : null}
      {screen.kind === "membership-payment" ? <div data-android-membership-payment="true">
        <MobilePageHeaderView title={language === "zh" ? "开通 Plus 会员" : "Cloud Membership"} titleText={language === "zh" ? "开通 Plus 会员" : "Cloud Membership"}
          showBack ariaLabel={language === "zh" ? "返回" : "Back"} onBack={returnToProfile} />
        {online ? <MembershipPaymentPage /> : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />}
      </div> : null}
      {screen.kind === "membership-benefits" ? <AndroidProfileInfoPage
        kind="membership-benefits" online={online} signedIn={auth.status === "signed-in"}
        onBack={returnToProfile} onNavigate={(path) => { applyShellPath(path); }} /> : null}
      {screen.kind === "data-security" ? <AndroidProfileInfoPage
        kind="data-security" online={online} signedIn={auth.status === "signed-in"}
        onBack={returnToProfile} onNavigate={(path) => { applyShellPath(path); }} /> : null}
      {screen.kind === "legal" ? <AndroidProfileInfoPage
        kind="legal-index" online={online} signedIn={auth.status === "signed-in"}
        onBack={returnToProfile} onNavigate={(path) => { applyShellPath(path); }} /> : null}
      {screen.kind === "legal-page" ? <AndroidProfileInfoPage
        kind={`legal-${screen.id}` as AndroidProfileInfoKind} online={online} signedIn={auth.status === "signed-in"}
        onBack={() => goBackInShell({ kind: "legal" })} onNavigate={(path) => { applyShellPath(path); }} /> : null}
      {screen.kind === "feedback" ? <AndroidProfileInfoPage
        kind="feedback" online={online} signedIn={auth.status === "signed-in"}
        onBack={returnToProfile} onNavigate={(path) => { applyShellPath(path); }} /> : null}
      {screen.kind === "report" ? (
        online ? <div data-android-shell-page="safety-report">
          <MobilePageHeaderView title={language === "zh" ? "内容安全反馈" : "Safety report"}
            showBack ariaLabel={copy.back} onBack={() => goBackInShell({ kind: "list" })} />
          <SupportCenter kind="report" initialTarget={screen.target} />
        </div> : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />
      ) : null}
      {screen.kind === "app-update" ? <AndroidAppUpdatePage onBack={returnToProfile} /> : null}
      {screen.kind === "admin-memberships" ? (
        online ? <div data-android-shell-page="admin-memberships"><AdminMembershipsPage onBack={returnToProfile} /></div>
          : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />
      ) : null}
      {screen.kind === "admin-guides" ? (
        online ? <div data-android-shell-page="admin-guides"><AdminGuideReviewPage onBack={returnToProfile} onRequireLogin={() => openCloudLogin("profile", undefined, "/admin/guides")} /></div>
          : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />
      ) : null}
      {screen.kind === "admin-support" ? (
        online ? <div data-android-shell-page="admin-support"><AdminSupportPage onBack={returnToProfile} /></div>
          : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />
      ) : null}
      {screen.kind === "interests" ? (
        online ? (
          <PlantInterestsContent
            requestedCategory={screen.section}
            onBack={() => setScreen({ kind: "guides" })}
            onRequireLogin={() => openCloudLogin("interests")}
            onCategoryChange={(section) => setScreen({ kind: "interests", section })}
          />
        ) : <MobileNetworkUnavailableState onReconnect={() => void reconnect()} />
      ) : null}
      {screen.kind === "plant-detail" ? (
        <PlantDetailContent key={screen.id} id={screen.id} offline={!online || offlineOwnerRead}
          cacheOwnerId={auth.explicitSignedOut ? null : readOwnerContext?.userId}
          offlineGuide={findOfflineGuideEntry(directory, screen.id)}
          onCreate={guide => readOwnerContext ? setScreen({ kind: "new-project", guide, returnGuide: screen, destination: online ? "live-cloud" : "pending-cloud" }) : openCloudLogin("list-cloud")}
          onBack={() => goBackInShell({ kind: "guides" })} />
      ) : null}
      {screen.kind === "guide-detail" ? <GuideDetailView key={screen.guideId || screen.guideKey} id={activeGuide?.source === "public_guide" && activeGuide.id ? activeGuide.id : screen.guideId || screen.guideKey} offline={!online || offlineOwnerRead} offlineGuide={activeGuide} cacheOwnerId={auth.explicitSignedOut ? null : readOwnerContext?.userId} offlineSignedIn={Boolean(readOwnerContext?.userId)} onBack={() => goBackInShell({ kind: "guides" })} onCreate={(guide) => readOwnerContext
        ? setScreen({ kind: "new-project", guide, returnGuide: screen, destination: online ? "live-cloud" : "pending-cloud" })
        : openCloudLogin("list-cloud")} /> : null}
      {prepareLogin || screen.kind === "cloud-login" ? <CloudLogin copy={copy} online={online} preparing={prepareLogin} onBack={() => goBackInShell({ kind: "list" })}
        onRegister={() => setScreen({ kind: "register" })} onSuccess={(userId) => {
        if (screen.kind !== "cloud-login") return;
        const destination = screen;
        // The signed-in effect already loads the profile and membership.
        const destinationKind = destination.returnPath
          ? (parseAndroidShellPath(new URL(destination.returnPath, "https://life-space.uk").pathname, new URL(destination.returnPath, "https://life-space.uk").search)?.kind || "profile")
          : destination.returnTo === "list-cloud" ? "list"
          : destination.returnTo === "local-transfer" && destination.archiveId ? "local-transfer"
          : destination.returnTo === "interests" ? "interests"
          : destination.returnTo !== "local-transfer" ? destination.returnTo
          : "list";
        finishCompletedFlow(COMPLETED_LOGIN_FLOW_KINDS, destinationKind, () => {
        if (destination.returnPath) {
          const url = new URL(destination.returnPath, "https://life-space.uk");
          applyShellPath(url.pathname, url.search);
        }
        else if (destination.returnTo === "list-cloud") { setSourceFilter("cloud"); setScreen({ kind: "list" }); }
        else if (destination.returnTo === "local-transfer" && destination.archiveId) {
          setTransferVisibility("private");
          setTransferError("");
          setScreen({ kind: "local-transfer", archiveId: destination.archiveId });
        }
        else if (destination.returnTo === "interests") setScreen({ kind: "interests", section: "plant" });
        else if (destination.returnTo !== "local-transfer") setScreen({ kind: destination.returnTo });
        });
      }} /> : null}
      {screen.kind === "register" ? <AndroidRegistration online={online}
        onBack={() => goBackInShell({ kind: "list" })}
        onLogin={() => openCloudLogin("profile")}
        onLocalUse={undefined}
        onConfirmEmail={(email) => setScreen({ kind: "check-email", email })}
        onSignedIn={() => { setScreen({ kind: "list" }, true); }} /> : null}
      {screen.kind === "check-email" ? <AndroidRegistrationEmail email={screen.email} online={online}
        onBack={() => goBackInShell({ kind: "register" })}
        onLogin={() => openCloudLogin("profile")} /> : null}
      {screen.kind === "local-transfer" ? (() => {
        const archive = archives.find((row) => row.id === screen.archiveId);
        return <div data-android-local-transfer="true">
          <MobilePageHeaderView title={language === "zh" ? "上传到云端" : "Upload to cloud"} titleText={language === "zh" ? "上传到云端" : "Upload to cloud"} showBack ariaLabel={copy.back} onBack={() => openDetail(archive?.id || screen.archiveId)} />
          <section className="panel">
          <h1>{language === "zh" ? "上传到云端" : "Upload to cloud"}</h1>
          {archive && canOfferLocalCloudTransfer(archive) ? <>
            <p><strong>{archive.title}</strong></p>
            <p>{language === "zh" ? "上传到云端不等于公开。上传成功后，本地项目将移出本地列表。" : "Uploading to cloud does not make this public. Once complete, the project leaves the local list."}</p>
            {!canCreateMembershipContent(membership) ? renderCloudAccessOptions() : <>
            <fieldset disabled={transferRunning}>
              <legend>{language === "zh" ? "可见性" : "Visibility"}</legend>
              <label><input type="radio" name="android-local-transfer-visibility" checked={transferVisibility === "private"}
                onChange={() => setTransferVisibility("private")} />{language === "zh" ? "私密" : "Private"}</label>
              <label><input type="radio" name="android-local-transfer-visibility" checked={transferVisibility === "public"}
                onChange={() => setTransferVisibility("public")} />{language === "zh" ? "公开" : "Public"}</label>
            </fieldset>
            {transferError ? <p role="alert">{transferError}</p> : null}
            <div className="action-row">
              <button type="button" className="primary-button" disabled={transferRunning || !online || !authenticatedOwnerContext}
                onClick={() => void confirmLocalTransfer(archive.id)}>
                {transferRunning ? copy.uploading : language === "zh" ? "确认上传到云端" : "Confirm upload to cloud"}
              </button>
              <button type="button" disabled={transferRunning} onClick={() => openDetail(archive.id)}>{copy.cancel}</button>
            </div>
            {!online ? <p>{language === "zh" ? "联网后可上传到云端" : "Connect to upload to cloud"}</p> : null}
            </>}
          </> : <p>{language === "zh" ? "这个本地项目已不可转到云端。" : "This device project is no longer available for transfer."}</p>}
          </section>
        </div>;
      })() : null}
      {screen.kind === "project-destination" ? <div data-android-shell-page="project-destination">
        <MobilePageHeaderView title={copy.newProject} titleText={copy.newProject} showBack ariaLabel={copy.back} onBack={() => goBackInShell({ kind: "list" })} />
        <section className="panel project-destination-panel"><div className="project-list">{projectCreationDestinations(online, auth.status === "signed-in", localSpaceEnabled, offlineOwnerRead).map((destination) => <button type="button" className="secondary-button project-destination-button" key={destination} onClick={() => destination === "login" ? openCloudLogin("project-destination") : setScreen({ kind: "new-project", destination })}><span>{destination === "local-only" ? (language === "zh" ? "新建本地项目" : "New local project") : destination === "login" ? copy.cloudSignIn : (language === "zh" ? "新建云端项目" : "New cloud project")}</span>{destination === "pending-cloud" ? <small>{language === "zh" ? "暂存本地，联网上传" : "Save locally, upload when online"}</small> : null}</button>)}</div></section>
      </div> : null}
      {screen.kind === "user-space" && <section><UserSpaceContent mobileMode onBack={() => goBackInShell({kind:"activity"})} key={screen.id} userId={screen.id} onLogin={() => openCloudLogin("profile", undefined, "/user/" + screen.id)}
        offlineContent={online ? undefined : <MobileNetworkUnavailableState onReconnect={reconnect} />} /></section>}
      {screen.kind === "choose-project" ? (() => {
        const filterAndSortChooseProjects = <T extends SortableProject>(rows: T[]) => rows
          .filter(row => (!chooseCategory || row.category === chooseCategory) &&
            (!chooseName.trim() || (row.title || "").toLocaleLowerCase().includes(chooseName.trim().toLocaleLowerCase())))
          .sort((a, b) => compareProjects(a, b, chooseProjectSort));
        const pendingCloud = filterAndSortChooseProjects(archives.filter((archive) => archive.status === "active" && archive.sync?.operation_kind === "create-archive"));
        const liveCloud = readOwnerContext
          ? filterAndSortChooseProjects((liveCloudWorkspace ? cloudArchives : cloudCaches).filter((archive) => archive.status === "active"))
          : [];
        const cloudOptions = [
          ...pendingCloud.map((archive) => ({ ...archive, id: "pending:" + archive.id, displayTitle: `${archive.title}${language === "zh" ? "（待上传）" : " (Pending upload)"}`, open: () => setScreen({ kind: "new-record", archiveId: archive.id }) })),
          ...liveCloud.map((archive) => ({ ...archive, displayTitle: archive.title, open: () => {
            if (online) {
              if (quickAddDraft) setDetailAddRecordRequest((current) => ({ archiveId: archive.id, nonce: (current?.nonce || 0) + 1 }));
              setScreen({ kind: "cloud-detail", archiveId: archive.id });
            } else setScreen({ kind: "new-record", archiveId: archive.id });
          } })),
        ].sort((a, b) => compareProjects(a, b, chooseProjectSort));
        const localOptions = filterAndSortChooseProjects(archives.filter((archive) => archive.status === "active" && archive.sync?.operation_kind !== "create-archive"))
          .map((archive) => ({ ...archive, open: () => setScreen({ kind: "new-record", archiveId: archive.id }) }));
        const selectedChooseProject = chooseProjectSelection?.source === "cloud"
          ? cloudOptions.find((item) => item.id === chooseProjectSelection.id) || null
          : chooseProjectSelection?.source === "local"
            ? localOptions.find((item) => item.id === chooseProjectSelection.id) || null
            : null;
        const visibleCloud = chooseProjectExpanded.cloud ? cloudOptions : cloudOptions.slice(0, 4);
        const visibleLocal = chooseProjectExpanded.local ? localOptions : localOptions.slice(0, 4);
        const chooseSources = auth.status === "checking" && !offlineOwnerRead
          ? (localSpaceEnabled ? ["local" as const] : [])
          : chooseProjectSources(Boolean(readOwnerContext), localSpaceEnabled);
        const localSpaceClosed = !readOwnerContext && auth.status === "signed-out" && !localSpaceEnabled;
        return <div data-android-shell-page="choose-project">
          <MobilePageHeaderView title={<div className="capture-tabs">
              <button type="button" aria-current="page">{language === "zh" ? "选择已有项目" : "Existing projects"}</button>
              {projectCreationDestinations(online, auth.status === "signed-in", localSpaceEnabled, offlineOwnerRead).filter((destination) => destination !== "local-only").map(destination => <button key={destination} title={destination === "pending-cloud" ? copy.pendingProjectTitle : copy.newProject} type="button" onClick={() => setScreen({kind:"new-project",destination}, true)}>{copy.newProject}</button>)}
            </div>} showBack ariaLabel={copy.back} onBack={quickAddDraft ? () => goBackInShell({ kind: "quick-add-record" }) : cancelNewProject} />
          <section className="panel choose-project-panel">
            <div className="capture-filters"><select aria-label={copy.category} value={chooseCategory} onChange={event=>setChooseCategory(event.target.value)}>
              <option value="">{language === "zh" ? "全部大类" : "All categories"}</option>
              {(["plant","system","insect_fish","other"] as const).map(c => <option key={c} value={c}>{getArchiveCategoryLabel(c,language)}</option>)}
            </select><input aria-label={copy.title} placeholder={copy.title} value={chooseName} onChange={event=>setChooseName(event.target.value)} />
              <CategorySortControl portalMenu value={chooseProjectSort} language={language} onChange={setChooseProjectSort}
                options={[
                  { value: "created", label: language === "zh" ? "最新建立" : "Newest created" },
                  { value: "updated", label: language === "zh" ? "最新更新" : "Latest update" },
                  { value: "name", label: language === "zh" ? "名称" : "Name" }
                ]} />
            </div>
            {localSpaceClosed ? <p role="status">{copy.localSpaceOff}</p> : chooseSources.length ? (
            <div className={chooseSources.length === 1 ? "choose-project-columns single" : "choose-project-columns"}>
              {chooseSources.includes("cloud") ? <section className="choose-project-column" aria-label={copy.cloud}>
                                {!online && authenticatedOwnerContext ? <p className="choose-project-sync-hint">{language === "zh" ? "暂存本地，联网上传" : "Save locally, upload when online"}</p> : null}
                <div className={`choose-project-list${chooseProjectExpanded.cloud ? " expanded" : ""}`}>
                  {visibleCloud.map((item) => {
                    const selected = chooseProjectSelection?.source === "cloud" && chooseProjectSelection.id === item.id;
                    return <button type="button" className={`secondary-button choose-project-button${selected ? " selected" : ""}`} key={item.id} aria-pressed={selected}
                      onClick={() => setChooseProjectSelection({ source: "cloud", id: item.id })}>{item.displayTitle}</button>;
                  })}
                </div>
                {cloudOptions.length > 4 ? <button type="button" className="choose-project-more" onClick={() => setChooseProjectExpanded((value) => ({ ...value, cloud: !value.cloud }))}>{chooseProjectExpanded.cloud ? (language === "zh" ? "收起" : "Show less") : (language === "zh" ? `更多项目（${cloudOptions.length - 4}）⌄` : `More (${cloudOptions.length - 4}) ⌄`)}</button> : null}
              </section> : null}
              {chooseSources.includes("local") ? <section className="choose-project-column" aria-label={copy.local}>
                <h2>{copy.local}</h2>
                <div className={`choose-project-list${chooseProjectExpanded.local ? " expanded" : ""}`}>
                  {visibleLocal.map((item) => {
                    const selected = chooseProjectSelection?.source === "local" && chooseProjectSelection.id === item.id;
                    return <button type="button" className={`secondary-button choose-project-button${selected ? " selected" : ""}`} key={item.id} aria-pressed={selected}
                      onClick={() => setChooseProjectSelection({ source: "local", id: item.id })}>{item.title}</button>;
                  })}
                </div>
                {localOptions.length > 4 ? <button type="button" className="choose-project-more" onClick={() => setChooseProjectExpanded((value) => ({ ...value, local: !value.local }))}>{chooseProjectExpanded.local ? (language === "zh" ? "收起" : "Show less") : (language === "zh" ? `更多项目（${localOptions.length - 4}）⌄` : `More (${localOptions.length - 4}) ⌄`)}</button> : null}
              </section> : null}
            </div>
            ) : null}
            <div className="choose-project-create-actions">
              {auth.status === "signed-out" && <button className="primary-button" type="button" onClick={() => openCloudLogin("choose-project")}>{copy.login}</button>}
              <button type="button" className="secondary-button choose-project-cancel" onClick={() => { setChooseProjectSelection(null); setQuickAddDraft(null); goList(); }}>{copy.cancel}</button>
              <button type="button" className="primary-button choose-project-confirm" disabled={!selectedChooseProject}
                onClick={() => { if (selectedChooseProject) selectedChooseProject.open(); }}>{language === "zh" ? "确认" : "Confirm"}</button>
            </div>
          </section>
        </div>;
      })() : null}
      <input ref={quickGallery} type="file" accept="image/*" multiple hidden onChange={(event) => { void acceptQuickAddFiles(event.target.files, "gallery"); event.target.value = ""; }} />
      {screen.kind === "settings" ? <div data-android-shell-page="settings"><MobilePageHeaderView title={copy.settings} titleText={copy.settings} showBack ariaLabel={copy.back} onBack={returnToProfile} /><section className="panel"><div className="property-row"><span>{copy.language}</span><SegmentedChoice label={copy.language} value={language} options={[{ value: "zh", label: "中文" }, { value: "en", label: "English" }]} onChange={toggleLanguage} /></div><p className="project-meta">{copy.offlineBody}</p><div className="action-row"><button type="button" className="secondary-button" onClick={reconnect}>{copy.reconnect}</button>{auth.status === "signed-in" ? <button type="button" className="danger-button" onClick={() => void explicitAndroidLogout()}>{copy.logout}</button> : null}</div></section></div> : null}
      {!["welcome", "register", "check-email"].includes(screen.kind) && !showGuestProfileWelcome ? <MobileBottomNavigationView
        ariaLabel={language === "zh" ? "主导航" : "Main navigation"}
        items={bottomNavigationItems}
        centerAction={(
          auth.status === "signed-out" ? (screen.kind.startsWith("market") ? <button type="button" disabled className="market-add" aria-label={language === "zh" ? "发布" : "Post"}><span className="market-add-icon"><UiIcon name="plus" size={18} /></span><span>{language === "zh" ? "发布" : "Post"}</span></button> : <div className="quick-add-actions"><button type="button" disabled className="quick-add" aria-label={copy.addRecord}><UiIcon name="plus" size={25} /></button></div>) : screen.kind === "detail" || screen.kind === "cloud-detail" ? (
            <div className="quick-add-actions">
              <button
                type="button"
                className="quick-add"
                aria-label={copy.addRecord}
                title={copy.addRecord}
                onClick={() => {
                  if (screen.kind === "detail") {
                    if (detail?.archive.id === screen.archiveId && canAddLocalArchiveRecord(detail.archive)) {
                      setScreen({ kind: "new-record", archiveId: detail.archive.id });
                    } else {
                      showToast(language === "zh" ? "当前项目不能新增记录" : "This project cannot add records");
                    }
                    return;
                  }
                  setDetailAddRecordRequest((current) => ({ archiveId: screen.archiveId, nonce: (current?.nonce || 0) + 1 }));
                }}
              >
                <UiIcon name="plus" size={25} strokeWidth={2.2} />
              </button>
            </div>
          ) : screen.kind === "market" || screen.kind === "market-mine" || screen.kind === "market-detail" || screen.kind === "market-new" ? (
            <button
              type="button"
              className="market-add"
              aria-label={language === "zh" ? "发布信息" : "Post"}
              title={language === "zh" ? "发布信息" : "Post"}
              onClick={() => setScreen({ kind: "market-new" })}
            >
              <span className="market-add-icon">
                <UiIcon name="plus" size={18} strokeWidth={2.2} />
              </span>
              <span>{language === "zh" ? "发布" : "Post"}</span>
            </button>
          ) : (
            <div className="quick-add-actions">
              <button
                type="button"
                className="quick-add"
                aria-label={copy.addRecord}
                title={copy.addRecord}
                onClick={() => setScreen({ kind: "quick-add" })}
              >
                <UiIcon name="plus" size={25} strokeWidth={2.2} />
              </button>
            </div>
          )
        )}
      /> : null}
      <AppConfirmDialog
        open={Boolean(trashMoveConfirm)}
        title={language === "zh" ? "移入回收站" : "Move to trash"}
        message={trashMoveConfirm?.message}
        cancelLabel={language === "zh" ? "取消" : "Cancel"}
        confirmLabel={language === "zh" ? "移入回收站" : "Move to trash"}
        destructive
        onCancel={() => setTrashMoveConfirm(null)}
        onConfirm={() => {
          const pending = trashMoveConfirm;
          setTrashMoveConfirm(null);
          pending?.action();
        }}
      />
      <AppConfirmDialog
        open={Boolean(confirmedPendingProject)}
        title={language === "zh" ? "确认操作" : "Confirm"}
        message={confirmedPendingProject?.creating
          ? (confirmedPendingProject.recordCount > 0 || confirmedPendingProject.imageCount > 0 ||
             (confirmedPendingProject.local?.record_count ?? 0) > 0)
            ? (language === "zh" ? "确认删除该离线项目及其全部记录和照片？删除后无法恢复。" : "Delete this offline project and all its records and photos? This cannot be undone.")
            : (language === "zh" ? "确认删除该离线项目？删除后无法恢复。" : "Delete this offline project? This cannot be undone.")
          : (language === "zh" ? "放弃此次待上传修改，恢复云端项目内容？" : "Discard pending changes and restore cloud project details?")}
        cancelLabel={confirmedPendingProject?.creating ? (language === "zh" ? "取消" : "Cancel") : language === "zh" ? "返回" : "Back"}
        confirmLabel={confirmedPendingProject?.creating ? (language === "zh" ? "删除" : "Delete") : language === "zh" ? "确认" : "Confirm"}
        destructive
        onCancel={() => setPendingCancelTarget(null)}
        onConfirm={() => { if (confirmedPendingProject) void cancelPendingCreatedProject(confirmedPendingProject); }}
      />
      <Toast />
    </main>
    </InternalNavigationProvider>
    </ProjectCountsContext.Provider>
  );
}

type OfflineCopy = typeof text.zh | typeof text.en;

function AndroidRecentBrowse({ online, onBack, onOpen }: { online: boolean; onBack: () => void; onOpen: (id: string) => void }) {
  const { language } = useLanguage();
  const [items] = useState(getRecentArchiveBrowseItems);
  const [live, setLive] = useState<Map<string, CloudArchiveSummary>>(new Map());
  useEffect(() => {
    if (!online || !items.length) { queueMicrotask(() => setLive(new Map())); return; }
    let active = true;
    void (async () => {
      const result = await supabase.from("archives")
        .select("id, title, category, system_name, species_name_snapshot, cover_image_url, cover_image_path, cover_thumb_path")
        .in("id", items.map((item) => item.id));
      if (result.error) throw result.error;
      const rows = (result.data || []) as CloudArchiveSummary[];
      const covers = await resolveMediaDisplayPairs(supabase, rows.map((archive) => ({
        url: archive.cover_image_url, path: archive.cover_image_path, thumb_path: archive.cover_thumb_path,
      })));
      if (active && isAndroidOnline()) setLive(new Map(rows.map((row, index) => [row.id, {
        ...row, display_cover_thumb_url: covers[index]?.display_thumb_url || covers[index]?.display_url || null,
      }])));
    })().catch((error) => console.warn("recent browse enrichment", error));
    return () => { active = false; };
  }, [online, items]);
  return <section data-android-shell-page="recent">
    <MobilePageHeaderView title={language === "zh" ? "最近浏览" : "Recent"} showBack onBack={onBack} />
    <div className="project-list">{items.map((item) => <button className="secondary-button" key={item.id}
      type="button" onClick={() => onOpen(item.id)} style={{ display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}>
      {live.get(item.id)?.display_cover_thumb_url ? <img src={live.get(item.id)?.display_cover_thumb_url || ""}
        alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8 }} /> : null}
      <span>{live.get(item.id)?.title || item.title} · {live.get(item.id)?.system_name || item.systemName || ""}</span>
    </button>)}</div>
    {!items.length ? <p className="panel empty">{language === "zh" ? "暂无本机浏览记录" : "No local history"}</p> : null}
  </section>;
}

function AndroidLocalTrash({ ownerContext, online, onBack, onRequireLogin, onLocalChanged, onCloudRestored }: {
  ownerContext: LocalArchiveOwnerContext | null; online: boolean; onBack: () => void; onRequireLogin: () => void;
  onLocalChanged: () => Promise<void>; onCloudRestored: () => Promise<void>;
}) {
  const { language } = useLanguage();
  const [items, setItems] = useState<Awaited<ReturnType<typeof listLocalArchiveCycleTrash>>>([]);
  const [projects, setProjects] = useState<Awaited<ReturnType<typeof listLocalProjectTrash>>>([]);
  const [cloudItems, setCloudItems] = useState<CloudTrashItem[]>([]);
  const [error, setError] = useState("");
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const clearLock = useRef(false);
  const activeTrash = useRef(true);
  useEffect(() => {
    activeTrash.current = true;
    return () => { activeTrash.current = false; };
  }, []);

  async function refreshTrash() {
    // Online W5 trash manages cloud content only. Historical local trash is
    // retained unchanged for S6; never request its SAF tree or delete it here.
    const cycles: Awaited<ReturnType<typeof listLocalArchiveCycleTrash>> = [];
    const archives: Awaited<ReturnType<typeof listLocalProjectTrash>> = [];
    setItems(cycles);
    setProjects(archives);
    if (online) {
      const cloudResult = await fetchCloudTrash();
      if (!cloudResult.ok) {
        if (!ownerContext?.userId) onRequireLogin();
        throw new Error("trash_refresh_failed");
      }
      setCloudItems(cloudResult.items);
      return cloudResult.items;
    } else {
      setCloudItems([]);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      Promise.resolve([] as Awaited<ReturnType<typeof listLocalArchiveCycleTrash>>),
      Promise.resolve([] as Awaited<ReturnType<typeof listLocalProjectTrash>>),
      online ? fetchCloudTrash() : Promise.resolve({ ok: true, items: [] as CloudTrashItem[] }),
    ]).then(([cycles, archives, cloud]) => {
      if (!active) return;
      setItems(cycles);
      setProjects(archives);
      if (cloud.ok) setCloudItems(cloud.items);
      else setError(language === "zh" ? "回收站读取失败，请重新打开。" : "Could not load trash. Reopen it to retry.");
    }).catch((cause) => { if (active) setError(language === "zh" ? "回收站读取失败，请重新打开。" : "Could not load trash. Reopen it to retry."); });
    return () => { active = false; };
  }, [online, ownerContext]);

  const unified = [
    ...projects.map((project) => ({
      key: `local-project:${project.id}`,
      source: "local" as const,
      deletedAt: project.trashed_at || project.updated_at || project.created_at,
      title: project.title,
      detail: language === "zh" ? "项目" : "Project",
      previewImage: project.cover_image || null,
      previewUrl: null as string | null,
      restore: async () => { await setLocalProjectTrashed(project.id, false, ownerContext); },
    })),
    ...items.map((item) => ({
      key: `local-cycle:${item.trash.id}`,
      source: "local" as const,
      deletedAt: item.trash.deleted_at,
      title: `${item.archive_title} · ${item.trash.cycle.display_name || item.trash.cycle.cycle_no}`,
      detail: language === "zh" ? `${item.trash.record_ids.length} 条记录` : `${item.trash.record_ids.length} records`,
      previewImage: null as LocalImage | null,
      previewUrl: null as string | null,
      restore: async () => { await restoreLocalArchiveCycle(item.archive_id, item.trash.id, ownerContext); },
    })),
    ...cloudItems.map((item) => ({
      key: `cloud:${item.trashEntryId}`,
      source: "cloud" as const,
      deletedAt: item.deletedAt,
      title: item.title,
      detail: item.parentTitle || (language === "zh" ? "云端内容" : "Cloud item"),
      previewImage: null as LocalImage | null,
      previewUrl: item.previewUrl || null,
      restore: item.status === "active"
        ? async () => {
            const ok = await restoreCloudTrashItem(item.type, item.id);
            if (!ok) throw new Error(language === "zh" ? "恢复失败" : "Restore failed");
          }
        : null,
    })),
  ].sort((a, b) => new Date(b.deletedAt || 0).getTime() - new Date(a.deletedAt || 0).getTime());

  async function clearAllTrash() {
    setClearConfirmOpen(false);
    if (working || clearLock.current) return;
    if (!online) {
      setError(language === "zh" ? "请联网后清空回收站。" : "Connect to clear cloud trash.");
      return;
    }
    const owner = getAndroidAuthSnapshot().sessionUserId;
    if (!owner || owner !== ownerContext?.userId) { onRequireLogin(); return; }
    const current = () => activeTrash.current && getAndroidAuthSnapshot().sessionUserId === owner;
    clearLock.current = true;
    setClearing(true);
    setWorking(true);
    setError("");
    try {
      // A 202 acknowledges the job. Poll only reads, never repeat the destructive request.
      const cloudResult = await emptyCloudTrash();
      if (!current()) return;
      if (!cloudResult.ok) throw new Error("trash_clear_unconfirmed");
      let remaining = await refreshTrash();
      for (const delay of [800, 1500, 3000, 5000, 8000]) {
        if (!current() || !remaining?.some(item => item.status === "purging")) break;
        await new Promise(resolve => window.setTimeout(resolve, delay));
        if (!current()) return;
        remaining = await refreshTrash();
      }
      if (!current()) return;
      if (!remaining) throw new Error("trash_unavailable");
      if (cloudResult.failed || remaining.some(item => item.status === "failed")) {
        setError(language === "zh" ? "部分内容清理失败，请稍后重试。" : "Some items could not be cleared. Try again later.");
      } else if (remaining.some(item => item.status === "purging")) {
        setError(language === "zh" ? "暂时无法清空回收站。" : "Could not clear trash yet.");
      } else if (remaining.length || cloudResult.morePending) {
        setError(language === "zh" ? "还有内容未清理，请查看剩余条目。" : "Some items remain. Review the list.");
      } else {
        showToast(language === "zh" ? "清理结束" : "Trash cleared");
      }
    } catch {
      if (current()) setError(language === "zh" ? "未能确认清理结果，请重新打开回收站查看。" : "Reopen trash to check the result.");
    } finally {
      clearLock.current = false;
      setClearing(false);
      setWorking(false);
    }
  }

  return <section data-android-shell-page="trash">
    <MobilePageHeaderView title={language === "zh" ? "回收站" : "Trash"} showBack onBack={onBack} />
    <div className="trash-toolbar">
      <strong>{language === "zh" ? "回收站内容" : "Trash"}</strong>
      {unified.length ? <button type="button" className="danger-button" disabled={working}
        onClick={() => {
          if (!online) {
            setError(language === "zh" ? "请联网后清空回收站。" : "Connect to clear cloud trash.");
            return;
          }
          setClearConfirmOpen(true);
        }}>{language === "zh" ? "清空回收站" : "Empty trash"}</button> : null}
    </div>
    {clearing && <div role="status" style={{padding:"8px 16px"}}>
      {language === "zh" ? "正在清理…" : "Clearing trash…"}
      <progress aria-label={language === "zh" ? "清理进度" : "Clearing trash"} style={{display:"block",width:"100%",accentColor:"#52794c"}} />
    </div>}
    {error && !error.startsWith("restore_") && <p className="notice warning" role="alert">{error}</p>}
    <div className="trash-list" aria-busy={working}>
      {unified.map((item) => <article className="panel trash-item" key={item.key}>
        {item.previewImage ? <BlobImage image={item.previewImage} className="trash-item-image" alt="" />
          : item.previewUrl ? <img loading="lazy" decoding="async" src={item.previewUrl} className="trash-item-image" alt="" /> : null}
        <div className="trash-item-main">
          <span className="trash-source-tag">{item.source === "local" ? (language === "zh" ? "本地" : "Local") : (language === "zh" ? "云端" : "Cloud")}</span>
          <strong>{item.title}</strong>
          <small>{item.detail}</small>
        </div>
        {item.restore ? <button type="button" className="secondary-button" disabled={working}
          onClick={() => {
            setWorking(true);
            setError("");
            void item.restore!().then(async () => {
              if (item.source === "local") {
                if (item.key.startsWith("local-project:")) {
                  setProjects((current) => current.filter((project) => `local-project:${project.id}` !== item.key));
                } else {
                  setItems((current) => current.filter((cycle) => `local-cycle:${cycle.trash.id}` !== item.key));
                }
                await onLocalChanged();
              } else {
                // Only a confirmed cloud restore refreshes the existing owner-scoped
                // cloud workspace list; no cache purge or repeat restore request.
                await onCloudRestored();
                await refreshTrash();
              }
            })
              .catch((cause) => setError(cause instanceof Error && cause.message === "restore_denied" ? "restore_denied" : "restore_unconfirmed"))
              .finally(() => setWorking(false));
          }}>{language === "zh" ? "恢复" : "Restore"}</button> : null}
      </article>)}
    </div>
    {!clearing && !error && !unified.length ? <p className="panel empty">{language === "zh" ? "回收站为空" : "Trash is empty"}</p> : null}
    {error.startsWith("restore_") ? <p className="notice warning" role="alert">{error === "restore_denied"
          ? (language === "zh" ? "无法恢复，请检查当前账号是否有权限。" : "Restore denied. Check your account permissions.")
          : error === "restore_unconfirmed"
            ? (language === "zh" ? "恢复结果未确认，请先查看项目列表。" : "Restore unconfirmed. Check your projects first.")
            : error}</p> : null}
    <AppConfirmDialog
      open={clearConfirmOpen}
      title={language === "zh" ? "清空回收站" : "Empty trash"}
      message={language === "zh" ? "将永久删除回收站中的全部内容，此操作无法恢复。" : "Everything in trash will be permanently deleted and cannot be restored."}
      cancelLabel={language === "zh" ? "取消" : "Cancel"}
      confirmLabel={language === "zh" ? "清空回收站" : "Empty trash"}
      destructive
      onCancel={() => setClearConfirmOpen(false)}
      onConfirm={() => void clearAllTrash()}
    />
  </section>;
}

function readMobileOverlayOpen() {
  return document.documentElement.dataset.mobileOverlayOpen === "true";
}

function subscribeMobileOverlayOpen(onStoreChange: () => void) {
  const node = document.documentElement;
  const observer = new MutationObserver(onStoreChange);
  observer.observe(node, { attributes: true, attributeFilter: ["data-mobile-overlay-open"] });
  return () => observer.disconnect();
}

function CloudProjectRuntime({ ownerLabel, openingProject, archiveId, onReady, online, readOwnerContext, authenticatedOwnerContext, onBack, onCacheChanged, onStatusChanged, onAddRecord, onDeleteArchive, onDeleteRecord, pendingDetail, pendingBusy, uploadFeedback, onEditPendingRecord, onUploadPendingRecord, quickAddDraft, addRecordRequest = 0, onQuickAddSaved }: {
  onReady?: () => void;
  openingProject?: CloudArchiveSummary;
  ownerLabel?: string;
  archiveId: string;
  online: boolean;
  authenticatedOwnerContext: LocalArchiveOwnerContext | null;
  readOwnerContext: LocalArchiveOwnerContext | null;
  onBack: () => void;
  onCacheChanged: (fields?: Record<string, unknown>) => Promise<void>;
  onStatusChanged: (help: string, isPublic: boolean) => void;
  onAddRecord: (localId: string) => void;
  onDeleteArchive: (localId: string) => void;
  onDeleteRecord: (recordId: string, localId: string) => void;
  pendingDetail?: LocalArchiveDetail | null;
  pendingBusy?: boolean;
  uploadFeedback?: UploadFeedback;
  onEditPendingRecord: (recordId: string, localId: string) => void;
  onUploadPendingRecord: (recordId: string, localId: string) => Promise<void>;
  quickAddDraft?: QuickAddDraft | null;
  addRecordRequest?: number;
  onQuickAddSaved?: () => void;
}) {
  const { language } = useLanguage();
  const connectivity = useAndroidConnectivityStatus();

  const auth = useAndroidAuthState();
  const verifiedOwnerId = auth.status === "signed-in" && !auth.explicitSignedOut &&
    auth.verification === "verified" &&
    auth.sessionUserId === authenticatedOwnerContext?.userId
    ? authenticatedOwnerContext.userId : null;
  const confirmedRejection = auth.explicitSignedOut || auth.status === "signed-out" ||
    auth.verification === "invalid-session" || auth.verification === "no-session";
  const showVerifiedCloud = Boolean(verifiedOwnerId && online && connectivity.status === "online");
  const checking = auth.status === "checking" || connectivity.status === "checking";
  // A trusted offline-read proof may keep the existing detail tree mounted
  // during revalidation, but the controller remains suspended until live Auth
  // and connectivity are both verified. No remembered identity grants writes.
  const offlineReadOwnerId = !confirmedRejection &&
    auth.offlineReadOwner?.userId &&
    auth.offlineReadOwner.userId === readOwnerContext?.userId &&
    ((auth.status === "offline-owner-read" && auth.verification === "offline-owner-read") ||
      (auth.status === "checking" &&
        (auth.verification === "verifying" || auth.verification === "service-unavailable")))
    ? auth.offlineReadOwner.userId : null;
  const cloudControllerOwnerId = verifiedOwnerId || offlineReadOwnerId;
  const showLiveCloud = Boolean(cloudControllerOwnerId);
  const [cached, setCached] = useState<LocalArchiveDetail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const lastAddRecordRequest = useRef(addRecordRequest);
  useEffect(() => {
    if (confirmedRejection || !readOwnerContext || showVerifiedCloud) { setCached(null); setStatus("loading"); return; }
    let active = true;
    void getCloudOfflineCacheByCloudSource(archiveId, readOwnerContext)
      .then((archive) => archive
        ? resolveLocalArchiveDetail(archive.id, readOwnerContext)
        : null)
      .then((result) => {
        if (!active) return;
        setCached(result?.detail || null);
        setStatus(result?.status === "ready" ? "ready" : "missing");
      }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [archiveId, showVerifiedCloud, verifiedOwnerId, confirmedRejection, readOwnerContext]);

  useEffect(() => {
    if (showVerifiedCloud || (showLiveCloud && checking)) {
      lastAddRecordRequest.current = addRecordRequest;
      return;
    }
    if (!readOwnerContext?.userId || status !== "ready" || !cached ||
        cached.archive.local_owner_user_id !== readOwnerContext.userId ||
        !addRecordRequest || addRecordRequest === lastAddRecordRequest.current) return;
    lastAddRecordRequest.current = addRecordRequest;
    onAddRecord(cached.archive.id);
  }, [addRecordRequest, cached, onAddRecord, readOwnerContext, showLiveCloud, showVerifiedCloud, checking, status]);

  async function cancelScopedPendingRecord(recordId: string, localId: string) {
    const owner = readOwnerContext?.userId;
    if (!owner || pendingBusy || resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== owner) return;
    try {
      const current = await resolveLocalArchiveDetail(localId, { userId: owner });
      const record = current.detail?.records.find(item => item.id === recordId && item.archive_id === localId);
      if (resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== owner || current.detail?.archive.local_owner_user_id !== owner || current.detail.archive.source_cloud_archive_id !== archiveId || !record || !canCancelPendingTimelineRecord(record)) return;
      await cancelNeverUploadedCloudRecord(recordId, { userId: owner });
      if (resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId !== owner) return;
      const next = await resolveLocalArchiveDetail(localId, { userId: owner });
      setCached(next.detail);
      await onCacheChanged();
    } catch (error) { showToast((language === "zh" ? "删除未完成，记录已保留。" : "Deletion not completed; record retained.")); }
  }
  const controller = showLiveCloud && cloudControllerOwnerId ? <CloudArchiveDetailController
    key={`${archiveId}:${cloudControllerOwnerId}`}
    openingProject={openingProject}
    onReady={onReady} archiveId={archiveId} userId={cloudControllerOwnerId} suspended={!showVerifiedCloud} androidCompactChrome
    onBack={onBack} onCacheChanged={onCacheChanged} onStatusChanged={onStatusChanged}
    pendingDetail={pendingDetail} pendingBusy={pendingBusy}
    uploadFeedback={uploadFeedback?.archiveId === pendingDetail?.archive.id ? uploadFeedback : undefined}
    onEditPendingRecord={pendingDetail ? id => onEditPendingRecord(id, pendingDetail.archive.id) : undefined}
    onUploadPendingRecord={showVerifiedCloud && pendingDetail ? id => void onUploadPendingRecord(id, pendingDetail.archive.id) : undefined}
    onCancelPendingRecord={pendingDetail ? id => cancelScopedPendingRecord(id, pendingDetail.archive.id) : undefined}
    initialFiles={quickAddDraft?.files} initialCapturedAt={quickAddDraft?.capturedAt}
    initialNote={quickAddDraft?.note}
    initialTimeMode={quickAddDraft?.timeMode === "custom" ? "custom" : "exif"}
    initialRecordTime={quickAddDraft?.recordTime}
    initialCustomTime={quickAddDraft?.customTime}
    initialVisibility={quickAddDraft?.visibility}
    initialSplitByDate={quickAddDraft?.splitByDate}
    initialQualities={quickAddDraft?.qualities}
    autoSubmit={Boolean(quickAddDraft && addRecordRequest)}
    hideCycleSelection={Boolean(quickAddDraft)} forceUnassignedCycle={Boolean(quickAddDraft)}
    addRecordRequest={addRecordRequest} showFloatingAdd={false}
    onRecordCreated={onQuickAddSaved} onRecordCancelled={onQuickAddSaved} /> : null;

  function renderOfflineDetail(loadingPreview = false) {
  if (confirmedRejection || !readOwnerContext?.userId) return <ArchiveProjectDetailStatus
    status="forbidden"
    title={language === "zh" ? "请登录后查看云端项目" : "Sign in to view this cloud project"}
    message={language === "zh" ? "当前未登录，不能读取此前账号的云端缓存或待同步内容。" : "You are signed out, so private cache and pending cloud data are unavailable."}
    backLabel={language === "zh" ? "返回我的空间" : "Back to My Space"}
    onBack={onBack} />;

  if (status === "loading") return <DetailFrame onBack={onBack} wrapTitle />;
  if (status === "ready" && cached && cached.archive.source_cloud_archive_id === archiveId &&
      cached.archive.local_owner_user_id === readOwnerContext.userId) return <DeviceOwnedProjectDetail
    detail={cached} ownerLabel={ownerLabel} uploadFeedback={uploadFeedback?.archiveId === cached.archive.id ? uploadFeedback : undefined} loadingPreview={loadingPreview} pendingPhotos={pendingDetail} ownerContext={readOwnerContext} onBack={onBack} showFloatingAdd={false} androidCompactChrome
    onChanged={async () => {
      const result = await resolveLocalArchiveDetail(cached.archive.id, readOwnerContext);
      setCached(result.detail);
      await onCacheChanged();
    }}
    onAddRecord={() => onAddRecord(cached.archive.id)}
    onDeleteArchive={() => onDeleteArchive(cached.archive.id)}
    onEditPendingRecord={id => onEditPendingRecord(id, cached.archive.id)}
    uploadingPending={pendingBusy}
    onDeleteRecord={(recordId) => void cancelScopedPendingRecord(recordId, cached.archive.id)} />;
  return <ArchiveProjectDetailStatus status={status === "error" ? "error" : "not-found"}
    title="本机尚无这个云项目的缓存" message="请联网打开项目并准备缓存。"
    backLabel="返回我的空间" onBack={onBack} />;
  };
  // Stable first child: a soft outage only suspends the existing cloud tree.
  const offlineView = !showVerifiedCloud && !(showLiveCloud && checking);
  return <><div style={{ display: offlineView ? "none" : "contents" }} hidden={offlineView}>{controller}</div>{offlineView ? renderOfflineDetail() : null}</>;
}

function CloudLogin({
  preparing,
  copy,
  online,
  onBack,
  onRegister,
  onSuccess,
}: {
  copy: OfflineCopy;
  online: boolean;
  onBack: () => void;
  onRegister: () => void;
  onSuccess: (userId: string) => void;
  preparing: boolean;
}) {
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(true);
  const [lastRecoverySentAt, setLastRecoverySentAt] = useState(0);
  const { language, t } = useLanguage();
  const loginTitle = language === "zh" ? "帐号登录" : "Sign in";
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  useEffect(() => {
    if (preparing) {
      setMessage("");
      setPasswordVisible(false);
      return;
    }
    try {
      const savedEmail = window.localStorage.getItem("remember_email");
      if (savedEmail && emailInputRef.current && !emailInputRef.current.value) {
        emailInputRef.current.value = savedEmail;
      }
    } catch {
      // Email preference is optional and must not block login.
    }
  }, [preparing]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preparing) return;
    const normalizedEmail = emailInputRef.current?.value.trim().toLowerCase() || "";
    const password = passwordInputRef.current?.value || "";
    if (!normalizedEmail || !password) return;
    if (!online) { void recheckAndroidConnectivity(); return; }
    if (!AUTH_CAPTCHA_ENABLED || !captchaToken) {
      setMessage(!AUTH_CAPTCHA_ENABLED
        ? authNotice("captcha", language, "login")
        : copy.captchaRequired);
      return;
    }

    setSubmitting(true);
    setMessage("");
    beginAndroidAuthLogin();
    let serverLoginSucceeded = false;
    try {
      const { user, session } = await loginBundledWithTurnstile({ email: normalizedEmail, password,
        captchaToken, siteKeyConfigured: AUTH_CAPTCHA_ENABLED });
      serverLoginSucceeded = true;
      try {
        if (rememberEmail) window.localStorage.setItem("remember_email", normalizedEmail);
        else window.localStorage.removeItem("remember_email");
      } catch {
        // Email preference is optional and never stores the password.
      }
      await completeAndroidAuthLogin(user, session);
      onSuccess(user.id);
    } catch (error) {
      // A credential failure releases the in-progress login gate. A valid
      // server Session is preserved when native Owner verification fails.
      if (!serverLoginSucceeded) failAndroidAuthLogin();
      setMessage(`${copy.loginFailed}: ${formatBundledLoginError(error, copy.email === "邮箱" ? "zh" : "en")}`);
    } finally {
      setCaptchaToken(null);
      setCaptchaResetKey((value) => value + 1);
      setSubmitting(false);
    }
  }

  async function sendPasswordRecovery() {
    if (!online) { void recheckAndroidConnectivity(); return; }
    const normalizedEmail = emailInputRef.current?.value.trim().toLowerCase() || "";
    if (!normalizedEmail) { setMessage(t.auth.enter_email); return; }
    if (Date.now() - lastRecoverySentAt < 30000) { setMessage(t.auth.retry_after_30_seconds); return; }
    if (!AUTH_CAPTCHA_ENABLED || !captchaToken) { setMessage(t.auth.captcha_required); return; }
    // The existing callback is hosted by the production site and uses its Auth project.
    // A QA recovery token must never be sent there without a separate QA callback.
    if (process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== "https://eidltoikfpnrzxruvawf.supabase.co") {
      setMessage(language === "zh" ? "测试环境尚未配置独立的密码恢复回调，请勿使用正式站链接。" : "This test environment has no separate password recovery callback yet.");
      return;
    }
    setSubmitting(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: buildAuthEmailRedirect("recovery"), captchaToken,
      });
      if (error) setMessage(authNotice(error.message, language, "send"));
      else { setLastRecoverySentAt(Date.now()); setMessage(t.auth.reset_email_sent); }
    } catch { setMessage(t.auth.network_error); }
    finally {
      setCaptchaToken(null);
      setCaptchaResetKey((value) => value + 1);
      setSubmitting(false);
    }
  }

  return (
    <div data-android-shell-page={preparing ? undefined : "cloud-login"} style={preparing ? { display: "none" } : undefined}>
      {!preparing && <MobilePageHeaderView title={loginTitle} titleText={loginTitle} showBack ariaLabel={copy.back} onBack={onBack} />}
      <section className="panel">
      <form className="form" style={{ gridTemplateColumns: "minmax(0, 1fr)" }} onSubmit={submit}>
        {!preparing && <>
        <div className="field">
          <label>{copy.email}</label>
          <input
            type="email"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            ref={emailInputRef}
            required
          />
        </div>
        <div className="field">
          <label>{copy.password}</label>
          <div style={{ position: "relative" }}>
            <input
              type={passwordVisible ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              ref={passwordInputRef}
              style={{ paddingRight: 52 }}
              required
            />
            <button
              type="button"
              aria-label={passwordVisible ? t.auth.hide_password : t.auth.show_password}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => setPasswordVisible((visible) => !visible)}
              style={{
                position: "absolute", right: 6, top: "50%",
                transform: "translateY(-50%)", width: 40, height: 40,
                display: "flex", alignItems: "center", justifyContent: "center",
                border: 0, padding: 0, background: "transparent", color: "#52634d",
                cursor: "pointer",
              }}
            >
              <UiIcon name={passwordVisible ? "eye-off" : "eye"} size={18} />
            </button>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 4 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={rememberEmail} onChange={(event) => setRememberEmail(event.target.checked)} />
            {t.auth.remember_email}
          </label>
          <button type="button" disabled={submitting} onClick={() => void sendPasswordRecovery()}
            style={{ border: 0, padding: 0, background: "none", color: "#315d39", fontSize: 13, fontWeight: 650,
              textDecoration: "underline", textUnderlineOffset: 2, whiteSpace: "nowrap", cursor: "pointer" }}>
            {t.auth.forgot_password}
          </button>
        </div>
        </>}
        <AuthCaptcha
          action="auth"
          interactionOnly
          onTokenChange={setCaptchaToken}
          resetKey={captchaResetKey}
        />
        {AUTH_CAPTCHA_ENABLED ? <p className="project-meta" role="status" aria-live="polite">
          {captchaToken
            ? (language === "zh" ? "人机验证已完成，可以登录。" : "Verification complete. You can sign in.")
            : (language === "zh"
              ? "正在进行人机验证；验证可能自动完成，无需勾选。"
              : "Verification is running; it may complete automatically without a checkbox.")}
        </p> : null}
        {!online ? <MobileNetworkUnavailableState /> : message ? <p className="project-meta" role="alert">{message}</p> : null}
        <div className="submit-row">
          <button type="submit" className="primary-button" disabled={submitting || !online}>
            {submitting ? copy.loading : copy.login}
          </button>
        </div>
      </form>
      <p style={{ margin: "16px 0 0", textAlign: "center", fontSize: 13 }}>
        {language === "zh" ? "还没有账号？" : "New to LifeSpace? "}
        <button type="button" onClick={onRegister} style={{ border: 0, padding: 0, background: "none",
          color: "#315d39", font: "inherit", fontWeight: 650, textDecoration: "underline", cursor: "pointer" }}>
          {t.auth.register_account}
        </button>
      </p>
      </section>
    </div>
  );
}

function ProjectForm({
  language,
  copy,
  owner,
  destination = "local-only",
  cloudTaxonomy = [],
  cloudDepths = DEFAULT_ARCHIVE_CATEGORY_DEPTHS,
  archive,
  guide,
  headerTabs,
  onCancel,
  onSaved,
  onLiveSaved,
}: {
  language: Language;
  copy: OfflineCopy;
  owner: StoredLocalOwnerContext | null;
  destination?: CreationDestination;
  cloudTaxonomy?: ProjectTaxonomyEntry[];
  cloudDepths?: ArchiveCategoryDepths;
  archive?: LocalArchive;
  guide?: SystemNameCandidate;
  headerTabs?: React.ReactNode;
  onCancel: () => void;
  onSaved: (archive: LocalArchive) => void | Promise<void>;
  onLiveSaved?: (archiveId: string) => void | Promise<void>;
}) {
  const cloudOperationId = useRef(crypto.randomUUID());
  const durableCreateRef = useRef<LocalArchive | null>(null);
  const [title, setTitle] = useState(archive?.title || guide?.label || "");
  const [category, setCategory] = useState<ArchiveCategory>(archive?.category || guide?.category || "plant");
  const [subcategory, setSubcategory] = useState(archive?.subcategory || "");
  const [groupName, setGroupName] = useState(archive?.group_name || "");
  const [subTagId, setSubTagId] = useState(archive?.intended_cloud_sub_tag_id || "");
  const [groupTagId, setGroupTagId] = useState(archive?.intended_cloud_group_tag_id || "");
  const [localTaxonomy, setLocalTaxonomy] = useState<ProjectTaxonomyEntry[]>([]);
  const [liveTaxonomy, setLiveTaxonomy] = useState<ProjectTaxonomyEntry[]>(cloudTaxonomy);
  const [liveDepths, setLiveDepths] = useState<ArchiveCategoryDepths>(cloudDepths);

  useEffect(() => {
    let active = true;
    if (destination !== "local-only") return;
    void listVisibleLocalTaxonomyItems(owner ? { userId: owner.userId, email: owner.email, snapshotOnly: true } : null)
      .then((rows) => { if (active) setLocalTaxonomy(mapLocalProjectTaxonomy(rows)); }).catch(() => { if (active) setError(copy.readFailed); });
    return () => { active = false; };
  }, [destination, owner, copy.readFailed]);
  useEffect(() => {
    if (destination !== "live-cloud" || !owner?.userId) return;
    let active = true;
    void Promise.all([loadCloudProjectTaxonomy(owner.userId), getCloudArchiveCategoryDepths(owner.userId)]).then(([entries, depths]) => {
      if (active) { setLiveTaxonomy(entries); setLiveDepths(depths); }
    }).catch((cause) => { if (active) setError(copy.cloudLoadFailed); });
    return () => { active = false; };
  }, [destination, owner?.userId, copy.cloudLoadFailed]);
  const taxonomy = destination === "local-only" ? localTaxonomy : destination === "live-cloud" ? liveTaxonomy : cloudTaxonomy;
  const depths = destination === "local-only" ? getLocalArchiveCategoryDepths(owner?.userId)
    : destination === "live-cloud" ? liveDepths : cloudDepths;
  useEffect(() => {
    if (!archive || destination !== "local-only" || subTagId || !archive.subcategory) return;
    const parent = localTaxonomy.find((entry) => entry.kind === "subcategory" && entry.category === category && entry.label === archive.subcategory);
    if (parent) {
      setSubTagId(parent.id);
      setGroupTagId(localTaxonomy.find((entry) => entry.kind === "group" && entry.parentId === parent.id && entry.label === archive.group_name)?.id || "");
    }
  }, [archive, category, destination, localTaxonomy, subTagId]);
  const subTag = taxonomy.find((entry) => entry.kind === "subcategory" && entry.category === category && entry.id === subTagId);
  const groupTag = taxonomy.find((entry) => entry.kind === "group" && entry.category === category && entry.parentId === subTag?.id && entry.id === groupTagId);
  const [systemName, setSystemName] = useState(archive?.system_name || archive?.species_name || guide?.label || "");
  const [directory, setDirectory] = useState(loadOfflineGuideDirectory);
  useEffect(() => {
    const refresh = () => setDirectory(loadOfflineGuideDirectory());
    window.addEventListener("lifespace-guide-directory-updated", refresh);
    return () => window.removeEventListener("lifespace-guide-directory-updated", refresh);
  }, []);
  const [selectedGuide, setSelectedGuide] = useState<SystemNameCandidate | undefined>(guide);
  const [guideEdited, setGuideEdited] = useState(Boolean(archive || guide));
  const [guideInputActive, setGuideInputActive] = useState(false);
  const guideKeyword = (guideEdited ? systemName : title).trim().toLowerCase();
  const [acceptedName, setAcceptedName] = useState("");
  const customName = (guideEdited ? systemName : title).trim();
  const options = directory.filter(item => item.category === category);
  const exactGuide = resolveExactSystemNameCandidate(options, customName);
  const guideOptions = archive ? options.filter(item => item.label.toLowerCase().includes(guideKeyword)) : exactGuide ? [exactGuide] : [];
  const [source, setSource] = useState(archive?.source || "");
  const [plantingRegion, setPlantingRegion] = useState<PlantingRegion | null>(archive ? archive.planting_region || null : loadDefaultPlantingRegion(owner?.userId));
  const [note, setNote] = useState(archive?.note || "");
  const [archiveSummary, setArchiveSummary] = useState(archive?.archive_summary || "");
  const [cycleEnabled, setCycleEnabled] = useState(Boolean(archive?.cycle_enabled));
  const [nextCycleName, setNextCycleName] = useState(archive?.next_cycle_name || "");
  const [visibility, setVisibility] = useState<"public" | "private">(
    archive?.migration_visibility === "private" ? "private" : "public",
  );
  const [projectStatus, setProjectStatus] = useState<"active" | "ended">(
    archive?.status === "ended" ? "ended" : "active",
  );
  const [endedAt, setEndedAt] = useState<string | null>(archive?.ended_at || null);
  const pendingCloudCreate = Boolean(archive && destination === "pending-cloud" &&
    archive.sync.operation_kind === "create-archive" && isPendingCloudSyncStatus(archive.sync.status) &&
    !archive.source_cloud_archive_id);
  const pendingCloudCreateEditable = Boolean(pendingCloudCreate && archive &&
    canEditPendingCloudCreateArchive(archive));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      setError(language === "zh" ? "请填写项目名称。" : "Project name is required.");
      return;
    }
    if (!systemName.trim() || (!archive && !selectedGuide && acceptedName !== systemName.trim())) {
      setError(language === "zh" ? "请选择指引或点击使用。" : "Choose or enter an associated guide.");
      return;
    }
    const normalizedRegion = category === "plant" ? normalizePlantingRegionForWrite(plantingRegion) : normalizePlantingRegion(plantingRegion);
    if (category === "plant" && !normalizedRegion) {
      setError(language === "en" ? "Choose a country, state/province and city." : "请选择国家／地区、省／州和城市。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const currentAuth = getAndroidAuthSnapshot();
      const currentReadOwner = resolveAndroidReadOwner(currentAuth);
      if (destination !== "local-only" && (!owner?.userId || currentReadOwner?.userId !== owner.userId)) {
        throw new Error(copy.cloudSignIn);
      }
      if (pendingCloudCreate && !pendingCloudCreateEditable) {
        throw new Error(language === "zh" ? "暂时无法修改项目属性。" : "Project details are temporarily read-only.");
      }
      if (archive && currentAuth.status === "offline-owner-read" && !pendingCloudCreateEditable) throw new Error(copy.needNetwork);
      if (!archive && destination === "live-cloud") {
        if (currentAuth.status !== "signed-in" || !isAndroidOnline()) throw new Error(copy.needNetwork);
        if (!owner?.userId || !onLiveSaved) throw new Error(copy.cloudSignIn);
        const id = await createLiveCloudArchive({ id: cloudOperationId.current, userId: owner.userId,
          title, category, subTagId: subTag?.id, groupTagId: groupTag?.id,
          systemName, speciesId: selectedGuide?.plantId, source,
          plantingRegion: normalizedRegion, note, visibility,
          archiveSummary, cycleEnabled, nextCycleName });
        await onLiveSaved(id);
      } else if (archive) {
        const updated = await updateLocalArchiveFields(
          archive.id,
          {
            title,
            category,
            ...(pendingCloudCreate ? {} : {
              subcategory: subcategory || null,
              group_name: groupName || null,
              intended_cloud_sub_tag_id: destination === "pending-cloud" ? subTagId || null : undefined,
              intended_cloud_group_tag_id: destination === "pending-cloud" ? groupTagId || null : undefined,
            }),
            system_name: systemName,
            species_name: category === "plant" ? systemName : null,
            plant_id: selectedGuide?.plantId || (systemName === (archive.system_name || archive.species_name) ? archive.plant_id : null),
            plant_slug: selectedGuide?.plantSlug || (systemName === (archive.system_name || archive.species_name) ? archive.plant_slug : null),
            source,
            planting_region: normalizedRegion,
            note,
            archive_summary: archiveSummary,
            ...(pendingCloudCreate ? {
              migration_visibility: visibility,
              status: projectStatus,
              ended_at: projectStatus === "ended" ? endedAt || new Date().toISOString() : null,
            } : {
              cycle_enabled: cycleEnabled,
              next_cycle_name: nextCycleName,
            }),
          },
          owner ? { userId: owner.userId, email: owner.email } : null,
        );
        await onSaved(updated);
      } else {
        const created = durableCreateRef.current || await createLocalArchive({
          title,
          category,
          subcategory: subcategory || null,
          group_name: groupName || null,
          intended_cloud_sub_tag_id: destination === "pending-cloud" ? subTag?.id : null,
          intended_cloud_group_tag_id: destination === "pending-cloud" ? groupTag?.id : null,
          system_name: systemName,
          species_name: category === "plant" ? systemName : null,
          plant_id: selectedGuide?.plantId || null,
          plant_slug: selectedGuide?.plantSlug || null,
          source,
          planting_region: normalizedRegion,
          note,
          archive_summary: archiveSummary,
          cycle_enabled: cycleEnabled,
          next_cycle_name: nextCycleName,
          local_owner_user_id: owner?.userId || null,
          local_owner_email: owner?.email || null,
          local_owner_marked_at: owner ? new Date().toISOString() : null,
          sync_destination: owner?.userId && destination === "pending-cloud" ? "pending-cloud" : "local-only",
          migration_visibility: destination === "pending-cloud" ? visibility : null,
        });
        durableCreateRef.current = created;
        await onSaved(created);
      }
    } catch (nextError) {
      setError(copy.readFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <MobilePageHeaderView
        title={headerTabs || (archive ? copy.edit : copy.newProject)}
        titleText={archive ? copy.edit : copy.newProject}
        showBack
        ariaLabel={copy.back}
        onBack={onCancel}
      />
      <section className="panel project-form-panel">
        <form className="form project-form-compact" onSubmit={submit} noValidate>
          <div className="field">
            <label>{copy.category} *</label>
            <select value={category} onChange={(event) => {
              setCategory(event.target.value as ArchiveCategory);
              setAcceptedName("");
              setGuideEdited(false);
              if (!archive) { setSystemName(""); }
              setSelectedGuide(undefined);
              setGuideInputActive(false);
              if (!pendingCloudCreate) {
                setSubcategory(""); setGroupName(""); setSubTagId(""); setGroupTagId("");
              }
            }}>
              <option value="plant">{copy.plant}</option>
              <option value="system">{copy.system}</option>
              <option value="insect_fish">{copy.insect_fish}</option>
              <option value="other">{copy.other}</option>
            </select>
          </div>
          <div className="field"><label>{copy.title} *</label><input value={title} onChange={(event) => {
            setTitle(event.target.value);
            setAcceptedName("");
            if (!archive && (!event.target.value.trim() || acceptedName)) {
              setGuideEdited(false);
              setSelectedGuide(undefined);
              setSystemName("");
              setGuideInputActive(false);
            }
          }} maxLength={120} placeholder={language === "zh" ? "输入项目名称" : "Enter project name"} /></div>
          <div className="field"><label>{copy.systemName} *</label><input value={systemName} onFocus={() => setGuideInputActive(true)} onBlur={() => setGuideInputActive(false)} onChange={(event) => {
            const value = event.target.value;
            setAcceptedName("");
            setGuideEdited(Boolean(archive || value.trim()));
            setGuideInputActive(true);
            setSystemName(value);
            setSelectedGuide(resolveExactSystemNameCandidate(directory.filter((candidate) => candidate.category === category), value) || undefined);
          }} maxLength={160} placeholder={copy.guideHint} />
            {((guideInputActive && systemName.trim() && !selectedGuide) || ((!guideEdited || !archive) && guideKeyword && !selectedGuide)) ? (
              <div className="guide-suggestions">
                {guideOptions.map((candidate) => (
                  <button type="button" key={candidate.category + ":" + candidate.label}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setGuideEdited(true);
                      setSystemName(candidate.label);
                      setSelectedGuide(candidate);
                      setGuideInputActive(false);
                    }}>{candidate.label}</button>
                ))}
                {!archive && customName && !exactGuide && acceptedName !== customName && (
                  <button type="button" onPointerDown={event=>event.preventDefault()} onClick={()=>{
                    setAcceptedName(customName);
                    setGuideEdited(true);
                    setSystemName(customName);
                    setGuideInputActive(false);
                    setError("");
                  }}>{language === "zh" ? "使用「"+customName+"」" : "Use “"+customName+"”"}</button>
                )}
              </div>
            ) : null}
          </div>
          {pendingCloudCreate ? <div className="field" aria-readonly="true">
            <label>{language === "zh" ? "项目分组（只读）" : "Project groups (read-only)"}</label>
            <div className="project-meta">{[archive?.subcategory, archive?.group_name].filter(Boolean).join(" / ") || (language === "zh" ? "未分组" : "Ungrouped")}</div>
          </div> : archive && depths[category] >= 2 ? <div className="field"><label>{language === "zh" ? "一级分组" : "Level 1 group"}</label>
            <select value={subTagId} onChange={(event) => { const next = taxonomy.find((entry) => entry.id === event.target.value && entry.kind === "subcategory"); setSubTagId(next?.id || ""); setSubcategory(next?.label || ""); setGroupName(""); setGroupTagId(""); }}>
              <option value="">{language === "zh" ? "未分组" : "None"}</option>
              {taxonomy.filter((entry) => entry.kind === "subcategory" && entry.category === category).map((entry) =>
                <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select></div> : null}
          {!pendingCloudCreate && archive && subTagId && depths[category] >= 3 ? <div className="field"><label>{language === "zh" ? "二级分组" : "Level 2 group"}</label>
            <select value={groupTagId} onChange={(event) => { const next = taxonomy.find((entry) => entry.id === event.target.value && entry.kind === "group" && entry.parentId === subTagId); setGroupTagId(next?.id || ""); setGroupName(next?.label || ""); }}>
              <option value="">{language === "zh" ? "未分组" : "None"}</option>
              {taxonomy.filter((entry) => entry.kind === "group" && entry.category === category &&
                entry.parentId === subTagId).map((entry) =>
                <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select></div> : null}
          {category === "plant" ? <PlantingRegionField value={plantingRegion} onChange={setPlantingRegion} language={language} required /> : null}
          <div className="field"><label>{copy.source}</label><input value={source} onChange={(event) => setSource(event.target.value)} maxLength={240} /></div>
          {pendingCloudCreate ? <>
            <div className="field"><label>{copy.status}</label>
              {pendingCloudCreateEditable ? <SegmentedChoice label={copy.status} value={projectStatus}
                options={[{ value: "active", label: language === "zh" ? "进行中" : "Active" }, { value: "ended", label: language === "zh" ? "已结束" : "Ended" }]}
                onChange={(value) => {
                  const next = value as "active" | "ended";
                  setProjectStatus(next);
                  setEndedAt(next === "ended" ? endedAt || new Date().toISOString() : null);
                }} /> : <div className="project-meta">{projectStatus === "ended" ? (language === "zh" ? "已结束" : "Ended") : (language === "zh" ? "进行中" : "Active")}</div>}
            </div>
            <div className="field"><label>{copy.visibility}</label>
              {pendingCloudCreateEditable ? <SegmentedChoice label={copy.visibility} value={visibility}
                options={[{ value: "private", label: language === "zh" ? "私密" : "Private" }, { value: "public", label: language === "zh" ? "公开" : "Public" }]}
                onChange={(value) => setVisibility(value as "public" | "private")} />
                : <div className="project-meta">{visibility === "private" ? (language === "zh" ? "私密" : "Private") : (language === "zh" ? "公开" : "Public")}</div>}
            </div>
          </> : !archive && destination !== "local-only" ? <div className="field"><label>{copy.visibility}</label><SegmentedChoice label={copy.visibility} value={visibility} options={[{ value: "private", label: language === "zh" ? "私密" : "Private" }, { value: "public", label: language === "zh" ? "公开" : "Public" }]} onChange={(value) => setVisibility(value as "public" | "private")} /></div> : null}
          <div className="field"><label>{copy.note}</label><textarea className="project-form-textarea" value={note} onChange={(event) => setNote(event.target.value)} maxLength={4000} /></div>
          <div className="field"><label>{language === "zh" ? "项目概要" : "Project summary"}</label><textarea className="project-form-textarea" value={archiveSummary} onChange={(event) => setArchiveSummary(event.target.value)} maxLength={2000} /></div>
          {pendingCloudCreate ? <div className="field" aria-readonly="true">
            <label>{language === "zh" ? "项目分期（只读）" : "Project cycles (read-only)"}</label>
            <div className="project-meta">{archive?.cycle_enabled
              ? `${language === "zh" ? "已启用" : "Enabled"}${archive.next_cycle_name ? ` · ${archive.next_cycle_name}` : ""}`
              : (language === "zh" ? "未启用" : "Not enabled")}</div>
          </div> : archive ? <><label className="field"><span>{language === "zh" ? "启用项目分期" : "Enable project cycles"}</span><input type="checkbox" checked={cycleEnabled} onChange={(event) => setCycleEnabled(event.target.checked)} /></label>
          {cycleEnabled ? <div className="field"><label>{language === "zh" ? "下一期名称" : "Next cycle name"}</label><input value={nextCycleName} onChange={(event) => setNextCycleName(event.target.value)} maxLength={80} /></div> : null}</> : null}
          {error ? <section className="notice warning"><p>{error}</p></section> : null}
          <div className="submit-row">
            <button className="secondary-button" type="button" onClick={onCancel}>{copy.cancel}</button>
            <button className="primary-button" type="submit" disabled={busy || (pendingCloudCreate && !pendingCloudCreateEditable)}>{busy ? copy.saving : copy.save}</button>
          </div>
        </form>
      </section>
    </>
  );
}

function FilePreview({ file }: { file: File }) {
  const [url] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="" />;
}

function recordEditorLabel(language: string, offline: boolean, editing: boolean, create: string) {
  if (offline) return language === "zh" ? (editing ? "修改离线记录" : "新建离线记录") : (editing ? "Edit offline record" : "New offline record");
  return editing ? (language === "zh" ? "修改记录" : "Edit record") : create;
}

function RecordForm({ offline, copy, archive, language, record, allowOfflineAppend = false, plusPhotos = false, initialFiles = [], initialCapturedAt = [], initialNote = "", initialTimeMode, initialRecordTime, initialCustomTime, initialVisibility, initialSplitByDate = false, initialCycleId, initialQualities, draftOnly = false, draftSource = "camera", autoSubmit = false, enforcePrivateProject = false, hideCycleSelection = false, onNext, onCancel, onSaved }: {
  offline: boolean;
  copy: OfflineCopy; archive?: LocalArchive; language: Language; record?: LocalRecordWithImages;
  initialFiles?: File[]; initialCapturedAt?: (string | null)[]; initialNote?: string;
  initialTimeMode?: "photo" | "custom"; initialRecordTime?: string; initialCustomTime?: string;
  initialVisibility?: "public" | "private"; initialSplitByDate?: boolean; initialCycleId?: string;
  initialQualities?: Map<File, PhotoQuality>;
  draftOnly?: boolean; draftSource?: QuickAddSource; autoSubmit?: boolean; enforcePrivateProject?: boolean; hideCycleSelection?: boolean;
  allowOfflineAppend?: boolean; plusPhotos?: boolean;
  onNext?: (draft: QuickAddDraft) => void;
  onCancel: () => void; onSaved: () => void | Promise<void>;
}) {
  const [note, setNote] = useState(record?.note || initialNote);
  const [removedImages, setRemovedImages] = useState<string[]>([]);
  const keptImages = (record?.images || []).filter(image => !removedImages.includes(image.id));
  const [recordTime] = useState(initialRecordTime || toDateTimeLocal(record?.record_time || undefined));
  const sourcePhoto = record?.time_source !== "custom" && record?.images.find(image =>
    image.captured_at && Date.parse(image.captured_at) === Date.parse(record.record_time));
  const lockedTime = !!sourcePhoto && !removedImages.includes(sourcePhoto.id);
  const [timeMode, setTimeMode] = useState<string>(record
    ? (sourcePhoto || record.time_source === "photo" ? "keep" : "custom")
    : initialTimeMode ?? "photo");
  const [customTime, setCustomTime] = useState(initialCustomTime || toDateTimeLocal(record?.record_time || undefined));
  const [splitByDate, setSplitByDate] = useState(initialSplitByDate);
  const [visibility, setVisibility] = useState<"public" | "private">(
    record?.source_cloud_visibility === "public" || record?.source_cloud_visibility === "private"
      ? record.source_cloud_visibility
      : initialVisibility ?? (archive?.source_cloud_is_public === false ? "private" : "public"),
  );
  const [cycleId, setCycleId] = useState(initialCycleId !== undefined ? initialCycleId : record?.cycle_id || (archive?.cycle_enabled ? archive.cycles?.find((cycle) => cycle.status === "active")?.id : null) || "");
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [qualities, setQualities] = useState(new Map(initialQualities || []));
  const ownerId = resolveAndroidReadOwner(getAndroidAuthSnapshot())?.userId;
  const preferredQuality = plusPhotos && ownerId && (!archive?.local_owner_user_id || archive.local_owner_user_id === ownerId) ? defaultPhotoQuality(ownerId) : "standard";
  const [editQuality, setEditQuality] = useState(false);
  const qualityFor = (file: File): PhotoQuality => plusPhotos ? qualities.get(file) ?? preferredQuality : "standard";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const autoSubmitStarted = useRef(false);
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const periods = getArchiveCycleTerminology(archive?.category ?? "other", language);
  function addFiles(incoming: FileList | File[] | null) {
    const images = Array.from(incoming || []).filter((file) => file.type.startsWith("image/"));
    if (keptImages.length + files.length + images.length > MAX_PHOTOS) { setError(copy.photoLimit); return; }
    if (plusPhotos) setQualities(previous => { const next = new Map(previous); for (const file of images) next.set(file,preferredQuality); return next; });
    setError(""); setFiles((previous) => [...previous, ...images]);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note.trim() && !files.length && !keptImages.length) { setError(copy.requiredRecord); return; }
    if (busy) return;
    if (draftOnly) {
      setBusy(true); setError("");
      try {
        const imageCapturedAt = await Promise.all(files.map(async (file) => initialFiles.includes(file)
          ? initialCapturedAt[initialFiles.indexOf(file)] || await readImageCapturedAt(file)
          : readImageCapturedAt(file)));
        if (timeMode !== "photo" && timeMode !== "custom") throw new Error(copy.readFailed);
        onNext?.({ files, capturedAt: imageCapturedAt, source: draftSource, note, timeMode, recordTime, customTime,
          visibility, splitByDate, qualities: new Map(qualities) });
      } catch (e) { setError(copy.readFailed); }
      finally { setBusy(false); }
      return;
    }
    setBusy(true); setError("");
    try {
      if (!archive) throw new Error(copy.readFailed);
      const identity = getAndroidAuthSnapshot();
      const readOwner = resolveAndroidReadOwner(identity);
      if (archive.local_owner_user_id && readOwner?.userId !== archive.local_owner_user_id) {
        throw new Error(copy.cloudSignIn);
      }
      if (identity.status === "offline-owner-read" && ((record && !isPendingCloudSyncStatus(record.sync.status)) ||
          (!record && isPendingCloudSyncStatus(archive.sync.status) && !allowOfflineAppend))) {
        throw new Error(copy.needNetwork); // Historical pending stays read-only.
      }
      const selectedTime = timeMode === "custom" ? customTime : recordTime;
      const isoTime = localDateTimeInputToIso(selectedTime, record?.record_time);
      if (!isoTime) throw new Error(language === "en" ? "Enter a valid local date and time." : "请输入有效的本地日期和时间。");
      const imageCapturedAt = await Promise.all(files.map(async (file) => initialFiles.includes(file)
        ? initialCapturedAt[initialFiles.indexOf(file)] || await readImageCapturedAt(file)
        : readImageCapturedAt(file)));
      const preparedPhotos = files.map((file, index) => ({
        file,
        capturedAt: imageCapturedAt[index] || null,
        recordTimeISO: timeMode === "photo" ? imageCapturedAt[index] || isoTime : isoTime,
      }));
      const finalVisibility = enforcePrivateProject && !archive.source_cloud_is_public ? "private" : visibility;
      const finalCycleId = enforcePrivateProject ? null : cycleId || null;
      if (record) {
        await updateLocalRecordFields(record.id, {
          note,
          record_time: lockedTime || timeMode === "keep" ? record.record_time
            : timeMode === "custom" ? isoTime
            : keptImages.find(image => image.id === timeMode)?.captured_at || imageCapturedAt.find(Boolean) || record.record_time,
          time_source: lockedTime || timeMode === "keep" ? record.time_source : timeMode === "custom" ? "custom" : "photo",
          visibility: finalVisibility,
          cycle_id: finalCycleId,
          image_files: files,
          image_qualities: files.map(qualityFor),
          image_captured_at: imageCapturedAt,
          remove_image_ids: removedImages,
        }, readOwner);
      } else {
        const groups = buildRecordPhotoGroups(preparedPhotos, !splitByDate);
        if (groups.length) {
          for (const [groupIndex, group] of groups.entries()) {
            await createLocalRecord({
              archive_id: archive.id,
              note: groupIndex === 0 ? note : "",
              record_time: group.recordTimeISO,
              time_source: timeMode === "custom" ? "custom" : "photo",
              visibility: finalVisibility,
              cycle_id: finalCycleId,
              image_files: group.photos.map((photo) => photo.file),
              image_qualities: group.photos.map(({ file }) => qualityFor(file)),
              image_captured_at: group.photos.map((photo) => photo.capturedAt),
            });
          }
        } else {
          await createLocalRecord({
            archive_id: archive.id,
            note,
            record_time: isoTime,
            time_source: "custom",
            visibility: finalVisibility,
            cycle_id: finalCycleId,
            image_files: [],
            image_captured_at: [],
          });
        }
      }
      await onSaved();
    } catch (e) { setError(copy.readFailed); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!autoSubmit || autoSubmitStarted.current) return;
    autoSubmitStarted.current = true;
    void submit({ preventDefault: () => undefined } as FormEvent<HTMLFormElement>);
    // The auto-submit is one-shot; form state is initialized from the selected project draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit]);
  const action = recordEditorLabel(language, offline, Boolean(record), copy.addRecord);
  const headerTitle = archive?.title || action;
  return <>
    <MobilePageHeaderView
      title={headerTitle}
      titleText={headerTitle}
      right={archive ? <small style={{color:"#64715f",whiteSpace:"nowrap"}}>{action}</small> : undefined}
      showBack
      ariaLabel={copy.back}
      onBack={onCancel}
    />
    <section className="panel"><form className="form" onSubmit={submit}>
      <label className="field">{copy.recordNote}<textarea value={note} onChange={(e) => { setNote(e.target.value); if (error === copy.requiredRecord) setError(""); }} placeholder={language === "zh" ? "填写记录内容（照片选填）" : "Write a note (photos optional)"} maxLength={8000} disabled={busy} /></label>
      <div className="field"><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, minWidth: 0 }}><label style={{ minWidth: 0 }} title={language === "zh" ? "照片（选填，最多 10 张）" : "Up to 10 photos"}>{language === "zh" ? "照片（选填）" : "Photos (optional)"}</label>{plusPhotos && <button type="button" aria-pressed={editQuality} disabled={busy} onClick={() => setEditQuality(!editQuality)} style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0, padding: "2px 0", border: 0, background: "transparent", color: "#405b3d", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }}><span aria-hidden="true" style={{ width: 18, height: 18, flex: "0 0 18px", boxSizing: "border-box", border: `2px solid ${editQuality ? "#008577" : "#808080"}`, borderRadius: "50%", display: "inline-grid", placeItems: "center" }}>{editQuality ? <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#008577" }} /> : null}</span>{language === "zh" ? "修改清晰度" : "Adjust clarity"}</button>}</div>
        {keptImages.length + files.length > 0 ? <small>{keptImages.length + files.length} {copy.photos}</small> : null}
        {keptImages.length ? <div className="photo-grid">{keptImages.map(image => <div className="photo-preview" key={image.id}>
          <BlobImage image={image} alt={copy.photos} />
          {image.sync.status === "pending-cloud-sync" && !image.sync.attempt_count && !image.sync.cloud_media_id && !image.sync.cloud_media_url ?
            <button type="button" disabled={busy} aria-label={copy.removePhoto} onClick={() => { if (timeMode === image.id) setTimeMode("keep"); setRemovedImages(ids => [...ids, image.id]); }}>×</button> : null}
        </div>)}</div> : null}
        {files.length ? <div className="photo-grid">{files.map((file, index) => <div className="photo-preview" key={`${file.name}-${file.lastModified}-${index}`}><FilePreview file={file} />{plusPhotos && editQuality ? <select aria-label={language === "zh" ? "照片画质" : "Photo quality"} value={qualityFor(file)} disabled={busy}
          onChange={(event) => { const quality = event.target.value as PhotoQuality; setQualities(previous => new Map(previous).set(file, quality)); }}>
          {photoQualities.map(quality => <option key={quality} value={quality}>{shortPhotoQualityLabel(quality, language)}</option>)}
        </select> : null}<button type="button" disabled={busy} aria-label={copy.removePhoto} onClick={() => { if (record && timeMode === "photo" && files.length === 1) setTimeMode("keep"); setFiles((prev) => prev.filter((_, i) => i !== index)); }}>×</button></div>)}</div> : null}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <input ref={album} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <div className="submit-row"><button className="secondary-button" type="button" disabled={busy} onClick={() => camera.current?.click()}>{copy.camera}</button><button className="secondary-button" type="button" disabled={busy} onClick={() => {
          if (!isAndroidRecordGallery()) { album.current?.click(); return; }
          void pickAndroidRecordPhotos().then(({ files: selected, truncated }) => {
            addFiles(selected);
            if (truncated) setError(copy.photoLimit);
          }).catch(() => setError(language === "zh" ? "无法读取图库照片。" : "Unable to read gallery photos."));
        }}>{copy.album}</button></div>
      </div>
      {!record && files.length > 1 ? <label style={{ display: "flex", alignItems: "center", gap: 8 }}><input type="checkbox" checked={splitByDate} onChange={(e) => setSplitByDate(e.target.checked)} disabled={busy} /><span>{language === "zh" ? "按日期分开生成多条记录" : "Create separate records by date"}</span></label> : null}
      <div className="record-option-grid" style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
        <label className="field" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: language === "zh" ? "1 1 181px" : "1 1 252px" }}><span style={{ whiteSpace: "nowrap", flexShrink: 0, fontSize: 13, color: "var(--muted)" }}>{copy.recordTime}</span><select aria-label={copy.recordTime} value={timeMode} onChange={e => setTimeMode(e.target.value)} disabled={busy || lockedTime} style={{ minWidth: 0, flex: 1, paddingInline: 4, fontSize: 14 }}>
          {record && <option value="keep">{language === "zh" ? "保留原时间" : "Keep original time"}</option>}
          {record && keptImages.map(image => image.captured_at ? <option key={image.id} value={image.id}>{toDateTimeLocal(image.captured_at).replace("T", " ")}</option> : null)}
          {(!record || files.length > 0) && <option value="photo">{language === "zh" ? "照片拍摄时间" : "Photo capture time"}</option>}
          <option value="custom">{language === "zh" ? "自定义时间" : "Custom time"}</option>
        </select></label>
        <div className="field"><SegmentedChoice label={copy.visibility} value={visibility} options={[{ value: "private", label: language === "zh" ? "私密" : "Private" }, { value: "public", label: language === "zh" ? "公开" : "Public" }]} onChange={(value) => setVisibility(value as "public" | "private")} /></div>
      </div>
      {timeMode === "custom" ? <label className="field">{language === "zh" ? "自定义时间" : "Custom time"}<input type="datetime-local" value={customTime} onChange={(e) => setCustomTime(e.target.value)} required disabled={busy} /></label> : null}
      {archive?.cycle_enabled && !hideCycleSelection ? <label className="field">{periods.assignLabel}<select value={cycleId} disabled={busy} onChange={(e) => setCycleId(e.target.value)}><option value="">{periods.unassignedOption}</option>{(archive.cycles || []).filter((cycle) => record || cycle.status === "active").map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.display_name || periods.cycleLabel(cycle.cycle_no)}</option>)}</select></label> : null}
      {error ? <section className="notice warning" role="alert"><p>{error}</p></section> : null}
      <div className="submit-row"><button className="secondary-button" type="button" onClick={onCancel} disabled={busy}>{copy.cancel}</button><button className="primary-button" type="submit" disabled={busy}>{busy ? copy.saving : draftOnly ? (language === "zh" ? "下一步" : "Next") : language === "zh" ? "确认" : "Confirm"}</button></div>
    </form></section>
  </>;
}

installAppDropdowns();
function RecoverableApp() {
  const { language } = useLanguage();
  const zh = language === "zh";
  return <MobileShellErrorBoundary routeKind="app"
    title={zh ? "页面暂时无法打开" : "Page unavailable"}
    message={zh ? "请重新打开应用。如刚提交过内容，请先查看结果，避免重复提交。" : "Reload the app. Check recent submissions before retrying."}
    backLabel={zh ? "重新打开" : "Reload app"}
    onBack={() => window.location.reload()}>
    <AppCardContext.Provider value={true}><App /></AppCardContext.Provider>
  </MobileShellErrorBoundary>;
}

createRoot(document.getElementById("root")!).render(<RecoverableApp />);

function useRecentlyVisibleList(visible: boolean, scope: string) {
  const [savedScope, setSavedScope] = useState("");
  useEffect(() => {
    if (!scope || visible) { setSavedScope(scope); return; }
    const timeout = window.setTimeout(() => setSavedScope(""), 30000);
    return () => window.clearTimeout(timeout);
  }, [visible, scope]);
  return Boolean(scope && savedScope === scope);
}
