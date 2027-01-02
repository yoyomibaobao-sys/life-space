"use client";
import { useOwnerCounts } from "@/lib/owner-project-counts";
import DetailFrame from "@/components/mobile/DetailFrame";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ArchiveProjectDetailView from "@/components/archive-ui/ArchiveProjectDetailView";
import InternalLink from "@/components/navigation/InternalLink";
import ArchiveExperienceCards from "@/components/archive-detail/ArchiveExperienceCards";
import ArchiveOwnerSettingsFields from "@/components/archive-detail/ArchiveOwnerSettingsFields";
import ArchiveCycleSettings from "@/components/archive-detail/ArchiveCycleSettings";
import ArchiveAddRecordSection from "@/components/archive-detail/ArchiveAddRecordSection";
import ArchiveRecordCard from "@/components/archive-detail/ArchiveRecordCard";
import AndroidPendingTimelineRecord from "@/components/mobile/AndroidPendingTimelineRecord";
import type { UploadFeedback } from "@/components/mobile/PendingUploadRail";
import { mergeAndroidPendingTimeline } from "@/lib/android-pending-timeline";
import { useAndroidSameTagLinks } from "@/lib/use-android-same-tag-links";
import type { LocalArchiveDetail } from "@/lib/local-offline-db";
import ArchiveProjectDetailStatus, { ArchiveProjectDetailLoading } from "@/components/archive-ui/ArchiveProjectDetailStatus";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import {
  type ArchiveProjectDetailTabId,
} from "@/components/archive-ui/archiveProjectDetailLayout";
import type { ArchiveCycle, ArchiveDetailArchive, LightboxImage, RecordItem } from "@/lib/archive-detail-types";
import type { PhotoQuality } from "@/lib/record-photo-quality";
import type { ArchiveCategory } from "@/lib/archive-categories";
import { getArchiveCategoryLabel } from "@/lib/archive-categories";
import { findOfflineGuideEntry, loadOfflineGuideDirectory } from "@/lib/offline-guide-directory";
import type { MediaItem } from "@/lib/domain-types";
import { DEFAULT_ARCHIVE_CATEGORY_DEPTHS } from "@/lib/archive-category-settings";
import { loadCloudArchiveDetail, readOwnerPreview, invalidateOwnerPreview } from "@/lib/cloud-archive-detail";
import { requestCloudTrash } from "@/lib/cloud-trash";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/components/Toast";
import { clearCloudPickerResume, isAndroidRecordGallery, peekCloudPickerResume, retainCloudPublicationReconciliation } from "@/lib/android-record-gallery";
import { completeRecovery, eraseRecovery, readRecovery } from "@/lib/cloud-record-photo-recovery";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { getBehaviorRestrictionErrorText } from "@/lib/behavior-restriction-errors";
import { getDurationDays } from "@/lib/follow-utils";
import { canCreateMembershipContent, hasActivePlus, normalizeMembershipRpcResult } from "@/lib/membership";
import type { PlantingRegion } from "@/lib/planting-region";
import { getArchiveCycleTerminology } from "@/lib/archive-cycle-terminology";
import { getSystemNameCandidates } from "@/lib/system-name-candidates";
import { resolveSystemNameSelection } from "@/lib/system-name-candidates";
import { attachMediaDisplayUrls } from "@/lib/media-urls";
import { uploadCloudRecordImages } from "@/lib/cloud-record-media";
import { isAndroidOnline } from "@/lib/android-connectivity";
import { getAndroidAuthSnapshot, revalidateAndroidAuthSession, useAndroidAuthState } from "@/lib/android-auth-state";
import { formatDateTime, getDayNumber } from "@/lib/archive-detail-utils";

type Detail = NonNullable<Awaited<ReturnType<typeof loadCloudArchiveDetail>>>;

// Android's live owner controller shares the website timeline loader and the
// single detail presentation. Offline cache is rendered by DeviceOwnedProjectDetail.
export default function CloudArchiveDetailController({ archiveId, userId, onReady, openingProject, onBack, onCacheChanged, onStatusChanged, initialFiles, initialCapturedAt, initialNote, initialTimeMode, initialRecordTime, initialCustomTime, initialVisibility, initialSplitByDate, initialQualities, autoSubmit = false, hideCycleSelection = false, forceUnassignedCycle = false, onRecordCreated, onRecordCancelled, addRecordRequest = 0, showFloatingAdd = true, suspended = false, androidCompactChrome = false, pendingDetail, pendingBusy, uploadFeedback, onEditPendingRecord, onUploadPendingRecord, onCancelPendingRecord }: {
  archiveId: string;
  userId: string;
  onReady?: () => void;
  openingProject?: {id:string; updated_at?:string|null; title?:string|null; record_count?:number|null; display_cover_thumb_url?:string|null};
  onBack: () => void;
  onCacheChanged: (fields?: Record<string, unknown>) => Promise<void>;
  onStatusChanged: (help: string, isPublic: boolean) => void;
  initialFiles?: File[];
  initialCapturedAt?: (string | null)[];
  initialNote?: string;
  initialTimeMode?: "exif" | "custom";
  initialRecordTime?: string;
  initialCustomTime?: string;
  initialVisibility?: "public" | "private";
  initialSplitByDate?: boolean;
  initialQualities?: Map<File, PhotoQuality>;
  autoSubmit?: boolean;
  hideCycleSelection?: boolean;
  forceUnassignedCycle?: boolean;
  onRecordCreated?: () => void;
  onRecordCancelled?: () => void;
  addRecordRequest?: number;
  showFloatingAdd?: boolean;
  suspended?: boolean;
  androidCompactChrome?: boolean;
  pendingDetail?: LocalArchiveDetail | null;
  pendingBusy?: boolean;
  uploadFeedback?: UploadFeedback;
  onEditPendingRecord?: (id: string) => void;
  onUploadPendingRecord?: (id: string) => void;
  onCancelPendingRecord?: (id: string) => Promise<void>;
}) {
  const { language, t } = useLanguage();
  const counts = useOwnerCounts(userId,archiveId);
  const copy = t.archive;
  const recordCopy = t.record;
  const [resolved, setDetail] = useState<Detail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "not-found" | "error">("loading");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ArchiveProjectDetailTabId>("records");
  const [addOpen, setAddOpen] = useState(initialFiles !== undefined);
  const [transferring, setTransferring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [canWrite, setCanWrite] = useState(false);
  const [canCreateExperience, setCanCreateExperience] = useState(false);
  const [canEditExistingRecord, setCanEditExistingRecord] = useState(false);
  const [loadingGuides, setLoadingGuides] = useState(true);
  const [candidates, setCandidates] = useState<Awaited<ReturnType<typeof getSystemNameCandidates>>>([]);
  const [lightbox, setLightbox] = useState<{ images: LightboxImage[]; index: number; record: RecordItem } | null>(null);
  const [experienceCardCount, setExperienceCardCount] = useState(0);
  const [trashConfirmOpen, setTrashConfirmOpen] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<
    ({ kind: "end" } | { kind: "help"; recordId: string }) &
    { archiveId: string; userId: string; epoch: number; authority: ReturnType<typeof getAndroidAuthSnapshot>; readRevision: number }
    | null>(null);
  const lastAddRecordRequest = useRef(addRecordRequest);
  const notifyCache = useRef(onCacheChanged);
  useLayoutEffect(() => { notifyCache.current = onCacheChanged; }, [onCacheChanged]);
  const [membershipState, setMembershipState] = useState<"checking" | "allowed" | "unknown" | "denied">("checking");
  const editorAuthorized = useRef(false);
  const recordEditProof = useRef<{ authority: ReturnType<typeof getAndroidAuthSnapshot> | null; epoch: number; allowed: boolean }>({ authority: null, epoch: -1, allowed: false });
  const writeProof = useRef<{ authority: ReturnType<typeof getAndroidAuthSnapshot> | null; epoch: number; allowed: boolean }>({ authority: null, epoch: -1, allowed: false });


  useLayoutEffect(() => {
    // Only a committed, open, authorized composer may survive an unknown result.
    if (!addOpen || status !== "ready" || !resolved || tab !== "records") editorAuthorized.current = false;
    else if (canWrite) editorAuthorized.current = true;
  }, [addOpen, status, resolved, tab, canWrite]);

  const auth = useAndroidAuthState();
  const mounted = useRef(true);
  const access = useRef({ archiveId, userId, suspended, authority: auth, epoch: 0 });
  if (access.current.archiveId !== archiveId || access.current.userId !== userId ||
      access.current.suspended !== suspended || access.current.authority !== auth) {
    access.current = { archiveId, userId, suspended, authority: auth, epoch: access.current.epoch + 1 };
  }
  const latestRead = useRef(0);
  // A verified read survives a same-session refresh, never a change of scope.
  const readableEpoch = useRef(-1);
  useEffect(() => { setPendingDecision(null); }, [archiveId, userId, suspended, auth]);
  const rejectedOwner = useRef(false);
  const [identityRevoked, setIdentityRevoked] = useState(false);
  const [authInterruption, setAuthInterruption] = useState(0);
  const [authPaused, setAuthPaused] = useState(false);
  const pausedAuthority = useRef<ReturnType<typeof getAndroidAuthSnapshot> | null>(null);
  const authDenied = auth.explicitSignedOut || auth.status === "signed-out" ||
    auth.verification === "invalid-session" || auth.verification === "no-session" ||
    (auth.status === "signed-in" && auth.sessionUserId !== userId) ||
    (auth.status === "offline-owner-read" && Boolean(auth.offlineReadOwner?.userId) &&
      auth.offlineReadOwner?.userId !== userId);
  if (authDenied) rejectedOwner.current = true;
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_OUT" && (!session?.user?.id || session.user.id === userId)) return;
      // SDK SIGNED_OUT may precede a successful server revalidation. Pause now;
      // only confirmed identity rejection is terminal.
      latestRead.current += 1;
      access.current = { ...access.current, epoch: access.current.epoch + 1 };
      writeProof.current = { authority: null, epoch: -1, allowed: false };
      const current = getAndroidAuthSnapshot();
      const terminal = (session?.user?.id && session.user.id !== userId) ||
        current.explicitSignedOut || current.status === "signed-out" ||
        current.verification === "invalid-session" || current.verification === "no-session";
      if (terminal) {
        rejectedOwner.current = true;
        setIdentityRevoked(true);
      } else {
        pausedAuthority.current = current;
        setAuthPaused(true);
        setAuthInterruption((value) => value + 1);
      }
      setCanWrite(false);
      setCanCreateExperience(false);
      setCanEditExistingRecord(false);
      recordEditProof.current = { authority: null, epoch: -1, allowed: false };
      setMembershipState("checking");
    });
    return () => subscription.unsubscribe();
  }, [userId]);
  useEffect(() => {
    if (authInterruption) void revalidateAndroidAuthSession().catch(() => undefined);
  }, [authInterruption]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; latestRead.current += 1; };
  }, []);
  const hasVerifiedOwner = useCallback(() => {
    const current = getAndroidAuthSnapshot();
    return mounted.current && !rejectedOwner.current && !access.current.suspended &&
      access.current.archiveId === archiveId && access.current.userId === userId &&
      current.status === "signed-in" && current.verification === "verified" && !current.explicitSignedOut &&
      current !== pausedAuthority.current && current.sessionUserId === userId;
  }, [archiveId, userId]);
  const hasLiveAccess = useCallback(() => hasVerifiedOwner() && isAndroidOnline(), [hasVerifiedOwner]);
  const warm = androidCompactChrome && status === "loading" && !suspended && !resolved && hasLiveAccess() &&
    openingProject?.id === archiveId ? readOwnerPreview(archiveId,userId) : undefined;
  const preview = warm && warm.archive.title === openingProject?.title &&
    warm.archive.updated_at === openingProject?.updated_at &&
    (openingProject?.record_count == null || openingProject.record_count === warm.records.length)
    ? warm : undefined;
  const detail: Detail | null = resolved || (preview ? { ...preview, username:"", subTags:[], groupTags:[], depths:DEFAULT_ARCHIVE_CATEGORY_DEPTHS } : null);
  const hasPublicationAccess = useCallback(() => {
    const proof = writeProof.current;
    return hasLiveAccess() && proof.allowed && proof.epoch === access.current.epoch &&
      proof.authority === getAndroidAuthSnapshot();
  }, [hasLiveAccess]);

  const hasRecordEditAccess = useCallback(() => {
    const proof = recordEditProof.current;
    return hasLiveAccess() && proof.allowed && proof.epoch === access.current.epoch &&
      proof.authority === getAndroidAuthSnapshot();
  }, [hasLiveAccess]);

  // Keep writes scoped to this owner and project. The server still decides permissions.
  const mutationId = useRef(0);
  const attributeLock = useRef(false);
  const mediaLocks = useRef(new Set<string>());
  const [attributeDraft, setAttributeDraft] = useState<Record<string, unknown> | null>(null);
  const [hiddenImages, setHiddenImages] = useState<string[]>([]);
  function changed(fields: Record<string, unknown>) {
    mutationId.current++;
    invalidateOwnerPreview(archiveId,userId);
    void onCacheChanged(fields).catch(cause => console.warn("Owner card update", cause));
  }
  function patchRecord(id: string, patch: Partial<RecordItem>) {
    if (!hasVerifiedOwner()) { changed({}); return; }
    setDetail(current => current && ({
      ...current, records: current.records.map(row => row.id === id ? { ...row, ...patch } : row),
    }));
    const latest = detail?.records[0]?.id === id;
    const photo = patch.media?.[0];
    changed({
      ...(latest && patch.note !== undefined ? { latest_record_note: patch.note } : {}),
      ...(latest && patch.media ? {
        coverMediaId: photo?.id ?? null, cover_image_url: null, coverPending: false,
        cover_image_path: photo?.storage_path ?? null, cover_thumb_path: photo?.thumb_path ?? null,
        display_cover_image_url: photo?.display_url ?? null,
        display_cover_thumb_url: photo?.display_thumb_url ?? null,
      } : {}),
    });
  }

  async function removeImage(recordId: string, mediaId: string) {
    const record = detail?.records.find(row => row.id === recordId);
    if (!hasLiveAccess() || mediaLocks.current.has(recordId) || !record?.media?.some(image => image.id === mediaId))
      throw new Error(recordCopy.delete_failed);
    setError("");
    mediaLocks.current.add(recordId);
    setHiddenImages(ids => [...ids, mediaId]);
    try {
      if (!await requestCloudTrash("media", mediaId)) throw new Error(recordCopy.delete_failed);
      if (hasVerifiedOwner()) patchRecord(recordId, { media: record.media.filter(image => image.id !== mediaId) });
      else changed({});
    } catch (cause) {
      if (hasVerifiedOwner()) setError(recordCopy.delete_failed);
      throw cause;
    } finally {
      mediaLocks.current.delete(recordId);
      setHiddenImages(ids => ids.filter(id => id !== mediaId));
    }
  }

  async function addImages(recordId: string, files: File[], options?: Pick<Parameters<typeof uploadCloudRecordImages>[0], "quality" | "qualities" | "progress">, replaceId?: string) {
    const record = detail?.records.find(row => row.id === recordId);
    if (!record || !hasPublicationAccess() || mediaLocks.current.has(recordId)) throw new Error(recordCopy.save_failed);
    setError("");
    mediaLocks.current.add(recordId);
    try {
      const uploaded = await uploadCloudRecordImages({ recordId, files, userId, quality: options?.quality, qualities: options?.qualities, progress: options?.progress });
      if (!hasVerifiedOwner()) { changed({}); return; }
      const media = await attachMediaDisplayUrls(supabase, uploaded);
      if (!hasVerifiedOwner()) { changed({}); return; }
      if (!media.length) throw new Error(recordCopy.save_failed);
      if (replaceId && media.length && (!hasPublicationAccess() || !await requestCloudTrash("media", replaceId))) {
        throw new Error(recordCopy.delete_failed);
      }
      const ids = new Set(uploaded.map(image => image.id));
      patchRecord(recordId, { media: [...(record.media || []).filter(image =>
        !ids.has(image.id) && (!media.length || image.id !== replaceId)), ...media] });
    } catch (cause) {
      // A batch may have committed only some images. Never replay it automatically.
      changed({});
      if (hasVerifiedOwner()) {
        setError(language === "zh" ? "照片更新未完成，请核对已上传的照片。" : "Check which photos were uploaded.");
        refreshRecords();
      }
      throw cause;
    } finally { mediaLocks.current.delete(recordId); }
  }

  const reload = useCallback(async () => {
    if (!hasLiveAccess()) return;
    const authority = getAndroidAuthSnapshot();
    const epoch = access.current.epoch;
    const request = ++latestRead.current;
    // A retained editor is memory only; every new check invalidates write permission.
    writeProof.current = { authority: null, epoch, allowed: false };
    setCanWrite(false);
    setCanCreateExperience(false);
    setCanEditExistingRecord(false);
    recordEditProof.current = { authority: null, epoch, allowed: false };
    setMembershipState("checking");
    const accept = () => hasLiveAccess() && authority === getAndroidAuthSnapshot() &&
      access.current.epoch === epoch && latestRead.current === request;
    try {
      const permissions = Promise.all([
        Promise.resolve(supabase.rpc("get_my_membership")).catch(() => ({ data: null, error: true })),
        Promise.resolve(supabase.rpc("can_edit_own_cloud_record")).catch(() => ({ data: null, error: true })),
      ]);
      let revision = mutationId.current;
      let next = await loadCloudArchiveDetail(archiveId, userId);
      while (accept() && next && revision !== mutationId.current) {
        revision = mutationId.current;
        next = await loadCloudArchiveDetail(archiveId, userId);
      }
      if (!accept()) return;
      if (!next || next.archive.id !== archiveId ||
          next.archive.user_id !== userId || next.archive.trashed_at) {
        rejectedOwner.current = true;
        editorAuthorized.current = false;
        setDetail(null);
        setAddOpen(false);
        setStatus("not-found");
        return;
      }
      readableEpoch.current = epoch;
      setDetail(next);
      // A verified owner can read while editing stays disabled until both checks finish.
      setStatus("ready");
      const [membership, recordEditResult] = await permissions;
      if (!accept()) return;
      const entitlement = membership.error ? null : normalizeMembershipRpcResult(membership.data);
      const known = typeof entitlement?.can_create_content === "boolean";
      const allowed = known && canCreateMembershipContent(entitlement);
      setMembershipState(known ? (allowed ? "allowed" : "denied") : "unknown");
      setCanWrite(allowed);
      setCanCreateExperience(hasActivePlus(entitlement));
      const editable = !recordEditResult.error && recordEditResult.data === true;
      setCanEditExistingRecord(editable);
      recordEditProof.current = { authority, epoch, allowed: editable };
      writeProof.current = { authority, epoch, allowed };
      if (allowed) {
        pausedAuthority.current = null;
        setAuthPaused(false);
      }
      if (known && !allowed) {
        editorAuthorized.current = false;
        setAddOpen(false);
      }
      // Preserve the existing one-use restoration contract, after fresh Owner
      // and project authorization. A suspended or superseded read cannot reopen.
      const picker = isAndroidRecordGallery() && peekCloudPickerResume(userId, archiveId);
      if (picker && ["picking", "selected", "unavailable", "canceled"].includes(picker.phase)) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!accept()) return;
        if (user?.id === userId) {
          setTab("records");
          setAddOpen(true);
        }
      }
      if (!accept()) return;
      setLoadingGuides(true);
      void getSystemNameCandidates({
        category: next.archive.category || "plant",
        currentValue: next.archive.system_name || next.archive.species_name_snapshot || "",
        mode: "cloud", supabase, userId,
        includeUserArchives: true, includeOtherCategories: true, limit: null,
      }).then(list => { if (accept()) setCandidates(list); }).catch(() => undefined).finally(() => { if (accept()) setLoadingGuides(false); });
    } catch (cause) {
      if (!accept()) return;
      const failure = cause as { status?: unknown; code?: unknown } | null;
      if (Number(failure?.status) === 401 || Number(failure?.status) === 403 || failure?.code === "42501") {
        rejectedOwner.current = true;
        editorAuthorized.current = false;
        setDetail(null);
        setAddOpen(false);
        setIdentityRevoked(true);
      }
      setMembershipState("unknown");
      throw cause;
    }
  }, [archiveId, userId, hasLiveAccess]);

  const refreshRecords = () => {
    void reload().catch(() => {
      if (hasLiveAccess()) setError(language === "zh" ? "刷新失败，请稍后重试。" : "Could not refresh. Try again later.");
    });
  };

  const revalidateRecordPublication = useCallback(async () => {
    // Check the same owner and entitlement without remounting the editor or
    // replacing its write proof with a temporary loading state.
    if (!hasPublicationAccess()) return false;
    const proof = writeProof.current;
    const [project, member] = await Promise.all([
      supabase.from("archives").select("id,user_id,trashed_at").eq("id", archiveId)
        .eq("user_id", userId).is("trashed_at", null).maybeSingle(),
      supabase.rpc("get_my_membership"),
    ]);
    return proof === writeProof.current && hasPublicationAccess() &&
      !project.error && project.data?.id === archiveId && project.data.user_id === userId &&
      project.data.trashed_at === null && !member.error &&
      canCreateMembershipContent(normalizeMembershipRpcResult(member.data));
  }, [archiveId, userId, hasPublicationAccess]);

  useEffect(() => {
    if (suspended || !hasLiveAccess()) return;
    let active = true;
    void reload().catch((cause) => {
      if (!active) return;
      setError(language === "zh" ? "项目暂时无法读取，请稍后重试。" : "Could not load this project. Try again later.");
      if (!editorAuthorized.current) setStatus("error");
    });
    return () => { active = false; };
  }, [reload, suspended, auth, hasLiveAccess]);

  useEffect(() => {
    const refresh = () => { void reload().catch((cause) => setError(language === "zh" ? "项目暂时无法读取，请稍后重试。" : "Could not load this project. Try again later.")); };
    window.addEventListener("lifespace-cloud-sync-complete", refresh);
    return () => window.removeEventListener("lifespace-cloud-sync-complete", refresh);
  }, [reload]);

  // When an owner reopens a cloud project after explicitly closing an
  // uncertain composer, reconcile only a record backed by the original create
  // receipt. This can finish missing media for that record, but never creates
  // or reposts a record. Missing proof leaves the guard in place.
  const publication = peekCloudPickerResume(userId, archiveId);
  const reviewId = publication?.phase === "reconcile-only" ? publication.requestId : null;
  useEffect(() => {
    if (!reviewId || suspended || addOpen || status !== "ready" || !hasLiveAccess()) {
      return;
    }
    let active = true;
    const current = () => {
      if (!active || !hasLiveAccess() || auth !== getAndroidAuthSnapshot()) return false;
      const marker = peekCloudPickerResume(userId, archiveId);
      return marker?.requestId === reviewId && marker.phase === "reconcile-only";
    };
    void (async () => {
      try {
        const recovery = await readRecovery(userId, archiveId, reviewId);
        if (!current()) return;
        if (!recovery?.recordId || recovery.recordProof !== "create-receipt") {
          return;
        }
        const verified = await completeRecovery(recovery);
        if (!current()) return;
        if (verified.phase !== "media-confirmed") {
          return;
        }
        // Retain the receipt if clearing the request marker fails.
        clearCloudPickerResume(userId, archiveId, reviewId);
        await eraseRecovery(userId, archiveId, reviewId).catch(() => undefined);
        if (active && hasLiveAccess()) await Promise.allSettled([reload(), notifyCache.current()]);
      } catch {
        // Retain the marker for the next verified visit.
      }
    })();
    return () => { active = false; };
  }, [archiveId, userId, status, suspended, auth, hasLiveAccess, reload, reviewId, addOpen]);

  useEffect(() => {
    if (!hasLiveAccess() || !addRecordRequest || addRecordRequest === lastAddRecordRequest.current) return;
    lastAddRecordRequest.current = addRecordRequest;
    setTab("records");
    setAddOpen(true);
  }, [addRecordRequest, suspended, auth, hasLiveAccess]);

  type RecordStatusChange = {
    recordId: string;
    patch: { status_tag?: "help" | "resolved" | null; visibility?: "public" | "private" };
    publish?: boolean;
  };

  async function change(work: (() => Promise<unknown>) | RecordStatusChange, requiresCloudWrite: boolean | "record-edit" = true, reportToEditor = false, applyLocal?: () => void) {
    const failure = language === "zh" ? "未能保存，请确认网络与账号状态后重试。" : "Could not save. Check your network and account, then retry.";
    if (!hasLiveAccess() || busy || (requiresCloudWrite === true && !hasPublicationAccess()) || (requiresCloudWrite === "record-edit" && !hasRecordEditAccess())) {
      if (typeof work !== "function") showToast(failure);
      if (reportToEditor) throw new Error(failure);
      return;
    }
    if (typeof work !== "function") return updateStatus(work);
    setBusy(true);
    setError("");
    try {
      await work();
      if (!hasLiveAccess()) return;
      if (applyLocal) { applyLocal(); return; }
      await Promise.all([reload(), onCacheChanged()]);
    }
    catch (cause) {
      const message = getBehaviorRestrictionErrorText(cause, language) || failure;
      console.warn("Cloud detail update failed", cause);
      if (reportToEditor) throw new Error(message);
      setError(message);
      void reload().catch(() => undefined);
    }
    finally { setBusy(false); }
  }

  async function patchArchive(patch: Record<string, unknown>, reportToEditor = false) {
    const failure = language === "zh" ? "未能保存，请检查网络和权限。" : "Could not save. Check your connection and permissions.";
    if (!hasPublicationAccess() || busy || attributeLock.current) {
      if (reportToEditor) throw new Error(failure);
      setError(failure);
      return;
    }
    attributeLock.current = true;
    setAttributeDraft(patch);
    setError("");
    try {
      const result = await supabase.from("archives").update(patch).eq("id", archiveId)
        .eq("user_id", userId).is("trashed_at", null).select("*").single();
      if (result.error || !result.data || result.data.id !== archiveId || result.data.user_id !== userId)
        throw result.error || new Error(failure);
      const confirmed = Object.fromEntries(Object.keys(patch).map(key => [key, result.data[key]]));
      if (hasVerifiedOwner()) setDetail(current => current && ({
        ...current, archive: { ...current.archive, ...confirmed },
      }));
      changed(confirmed);
    } catch (cause) {
      const message = getBehaviorRestrictionErrorText(cause, language) || failure;
      if (reportToEditor) throw new Error(message);
      setError(message);
    } finally {
      attributeLock.current = false;
      setAttributeDraft(null);
    }
  }

  async function updateCycle(cycle: ArchiveCycle, patch: Record<string, unknown>) {
    await change(async () => {
      const result = await supabase.from("archive_cycles").update(patch).eq("id", cycle.id).eq("archive_id", archiveId).select("id").single();
      if (result.error) throw result.error;
    });
  }

  const quarantined = suspended || authPaused || !hasLiveAccess() ||
    readableEpoch.current !== access.current.epoch ||
    (editorAuthorized.current && !hasPublicationAccess());
  useLayoutEffect(() => {
    if (status !== "loading" || identityRevoked || authDenied) onReady?.();
  }, [status, identityRevoked, authDenied, onReady]);
  const refreshing = !quarantined && membershipState === "checking";
  const sameTagLinksFor = useAndroidSameTagLinks(detail?.archive as ArchiveDetailArchive | undefined, detail?.records || [], !suspended && !identityRevoked && !authDenied);
  const retriedAccess = useRef(false);
  const [verificationFailed, setVerificationFailed] = useState(false);
  useEffect(() => {
    setVerificationFailed(false);
    if (!quarantined) retriedAccess.current = false;
    if (!quarantined || suspended || status !== "ready" || identityRevoked || authDenied) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (retriedAccess.current) return;
      retriedAccess.current = true;
      void revalidateAndroidAuthSession().then(() => active && hasLiveAccess() ? revalidateRecordPublication() : false).catch(() => undefined);
    }, 1800);
    const timeout = window.setTimeout(() => setVerificationFailed(true), 10000);
    return () => { active = false; window.clearTimeout(timer); window.clearTimeout(timeout); };
  }, [quarantined, suspended, archiveId, userId, status, identityRevoked, authDenied, hasLiveAccess, revalidateRecordPublication]);
  if (identityRevoked || authDenied || rejectedOwner.current) {
    return <ArchiveProjectDetailStatus status="forbidden"
      title={language === "zh" ? "无法查看项目" : "Cannot view project"}
      message={language === "zh" ? "请登录项目所属账号。" : "Sign in with the project owner account."}
      backLabel={t.nav.back} onBack={onBack} />;
  }


  if (status === "loading" && androidCompactChrome && !preview)
    return <DetailFrame wrapTitle onBack={onBack} cover={!suspended && hasLiveAccess() && openingProject?.id === archiveId ? openingProject.display_cover_thumb_url : undefined} />;
  if (status === "loading" && !preview) return <ArchiveProjectDetailLoading>{copy.loading}</ArchiveProjectDetailLoading>;
  if ((status !== "ready" && !preview) || !detail) return <ArchiveProjectDetailStatus
    status={status === "not-found" ? "not-found" : "error"}
    title={status === "not-found" ? (language === "zh" ? "找不到项目" : "Project not found") : (language === "zh" ? "项目读取失败" : "Could not load project")}
    message={error || (language === "zh" ? "请联网重试。" : "Connect and retry.")}
    backLabel={t.nav.back} retryLabel={language === "zh" ? "重试" : "Retry"}
    onBack={onBack} onRetry={() => void reload().catch((cause) => setError(language === "zh" ? "项目暂时无法读取，请稍后重试。" : "Could not load this project. Try again later."))}
  />;

  const { cycles, subTags, groupTags, depths } = detail;
  const archive = attributeDraft ? { ...detail.archive, ...attributeDraft } : detail.archive;
  const records = hiddenImages.length ? detail.records.map(row => ({
    ...row, media: row.media?.filter(image => !hiddenImages.includes(image.id)),
  })) : detail.records;
  const timeline = mergeAndroidPendingTimeline(records, pendingDetail, userId, archiveId);
  const category = (archive.category || "other") as ArchiveCategory;
  const subTag = subTags.find((item) => item.id === archive.sub_tag_id);
  const groupTag = groupTags.find((item) => item.id === archive.group_tag_id);
  const term = getArchiveCycleTerminology(archive.category, language);
  const activeCycles = cycles.filter((cycle) => cycle.status === "active");
  const relatedGuideName = archive.system_name || archive.species_name_snapshot || "";
  const relatedPlant = category === "plant" && relatedGuideName ? findOfflineGuideEntry(loadOfflineGuideDirectory().filter(item => item.category === "plant"), encodeURIComponent(relatedGuideName)) : undefined;
  const encyclopediaHref = category === "plant" && archive.species_id
    ? `/plant/${encodeURIComponent(archive.species_id)}`
    : relatedPlant ? `/plant/${encodeURIComponent(relatedPlant.plantId || relatedPlant.plantSlug || relatedPlant.label)}`
    : relatedGuideName.trim() ? `/plant?section=${encodeURIComponent(category)}&q=${encodeURIComponent(relatedGuideName.trim())}` : null;

  const decisionScope = () => ({
    archiveId, userId, epoch: access.current.epoch, authority: getAndroidAuthSnapshot(), readRevision: latestRead.current,
  });
  const decisionCurrent = Boolean(pendingDecision && !quarantined && !busy &&
    pendingDecision.archiveId === archiveId && pendingDecision.userId === userId &&
    pendingDecision.epoch === access.current.epoch &&
    pendingDecision.authority === getAndroidAuthSnapshot() &&
    pendingDecision.readRevision === latestRead.current &&
    hasVerifiedOwner() &&
    (hasPublicationAccess() && (pendingDecision.kind === "end"
        ? archive.status !== "ended"
        : records.some((record) => record.id === pendingDecision.recordId))));
  function requestArchiveStatusChange() {
    if (!hasPublicationAccess() || busy) return;
    if (archive.status !== "ended") {
      setPendingDecision({ kind: "end", ...decisionScope() });
      return;
    }
    void change(async () => {
      const result = await supabase.rpc("restore_archive_active", { p_archive_id: archiveId });
      if (result.error) throw result.error;
    });
  }
  function requestEditorClose() {
    if (!hasVerifiedOwner() || !addOpen) return;
    const phase = peekCloudPickerResume(userId, archiveId)?.phase;
    if (phase === "submitting-unknown") {
      retainCloudPublicationReconciliation(userId, archiveId);
    } else if (phase !== "reconcile-only") clearCloudPickerResume(userId, archiveId);
    setAddOpen(false);
    onRecordCancelled?.();
  }
  async function updateStatus({ recordId, patch, publish = false }: RecordStatusChange) {
    const failure = language === "zh" ? "记录状态更新失败，请重试。" : "Could not update record. Please retry.";
    const scope = decisionScope();
    const current = () => hasLiveAccess() && scope.epoch === access.current.epoch &&
      scope.authority === getAndroidAuthSnapshot() && scope.readRevision === latestRead.current;
    const allowed = () => current() && (!("status_tag" in patch) || hasPublicationAccess());
    if (busy || !allowed() || !records.some(row => row.id === recordId)) {
      showToast(failure);
      return;
    }
    const publishProject = publish && !archive.is_public;
    let projectPublished = false;
    const publicRows = (rows: Detail["records"]) => rows.map(row => ({ ...row, visibility: "public" as const }));
    setBusy(true);
    try {
      if (publishProject) {
        const result = await supabase.rpc("make_my_archive_public", { p_archive_id: archiveId });
        if (result.error || result.data !== true) throw result.error || new Error(recordCopy.publish_shell_failed);
        // The existing, explicitly confirmed RPC publishes every active record.
        projectPublished = true;
      }
      if (!allowed()) throw new Error(failure);
      if (patch.visibility === "private") {
        const result = await supabase.rpc("make_my_record_private", { p_record_id: recordId });
        if (result.error || result.data !== true) throw result.error || new Error(failure);
      } else {
        const result = await supabase.from("records").update(patch).eq("id", recordId)
          .eq("archive_id", archiveId).eq("user_id", userId).is("trashed_at", null).select("id").single();
        if (result.error || !result.data) throw result.error || new Error(failure);
      }
      if (!current()) return;
      // The database trigger performs the durable aggregation in the record transaction.
      const updated = (projectPublished ? publicRows(records) : records)
        .map(row => row.id === recordId ? { ...row, ...patch } : row);
      const aggregate = updated.some(row => row.status_tag === "help") ? "open"
        : updated.some(row => row.status_tag === "resolved") ? "resolved" : "none";
      const isPublic = publish || Boolean(archive.is_public);
      setDetail(previous => previous && ({
        ...previous, records: (projectPublished ? publicRows(previous.records) : previous.records)
          .map(row => row.id === recordId ? { ...row, ...patch } : row), archive: { ...previous.archive, is_public: isPublic, help_status: aggregate,
          ...(projectPublished ? { default_record_visibility: "public" } : {}) },
      }));
      onStatusChanged(aggregate, isPublic);
    } catch (cause) {
      if (!current()) return;
      if (projectPublished) {
        setDetail(previous => previous && ({ ...previous, records: publicRows(previous.records),
          archive: { ...previous.archive, is_public: true, default_record_visibility: "public" } }));
        onStatusChanged(archive.help_status || "none", true);
        showToast(language === "zh" ? "项目已公开，求助状态更新失败，请重试。" : "Project published. Help update failed. Please retry.");
      } else showToast(getBehaviorRestrictionErrorText(cause, language) || failure);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function applyHelpStatus(recordId: string, status: "help" | "resolved" | null, approved = false) {
    if (!hasPublicationAccess() || busy) {
      showToast(language === "zh" ? "暂时无法更新求助状态，请重试。" : "Cannot update help status. Please retry.");
      return;
    }
    const target = records.find((record) => record.id === recordId);
    if (!target) return;
    const publish = status === "help" && (!archive.is_public || target.visibility !== "public");
    if (publish && !approved) {
      setPendingDecision({ kind: "help", recordId, ...decisionScope() });
      return;
    }
    await change({ recordId, patch: { status_tag: status, ...(publish ? { visibility: "public" } : {}) }, publish });
  }

  function confirmDecision() {
    const decision = pendingDecision;
    setPendingDecision(null);
    if (!decision || !decisionCurrent || !hasVerifiedOwner()) return;
    if (decision.kind === "end") {
      if (archive.status === "ended") return;
      void change(async () => {
        const result = await supabase.rpc("mark_archive_ended", { p_archive_id: archiveId });
        if (result.error) throw result.error;
      });
    } else {
      void applyHelpStatus(decision.recordId, "help", true);
    }
  }

  return <><fieldset disabled={quarantined || refreshing} aria-busy={refreshing} hidden={quarantined && !preview}
    aria-hidden={(quarantined && !preview) || undefined}
    data-cloud-owner-quarantined={quarantined ? "true" : "false"}
    style={{ margin: 0, padding: 0, border: 0, minWidth: 0, display: quarantined && !preview ? "none" : undefined }}
    onClickCapture={(event) => { if (!hasVerifiedOwner()) { event.preventDefault(); event.stopPropagation(); } }}
    onInputCapture={(event) => { if (!hasVerifiedOwner()) { event.preventDefault(); event.stopPropagation(); } }}
    onKeyDownCapture={(event) => { if (!hasVerifiedOwner()) { event.preventDefault(); event.stopPropagation(); } }}
    onSubmitCapture={(event) => { if (!hasVerifiedOwner()) { event.preventDefault(); event.stopPropagation(); } }}>
    {error ? <p role="alert" style={{ color: "#a33622", padding: "8px 16px" }}>{error}</p> : null}
    <ArchiveProjectDetailView loadingPreview={Boolean(preview)}
      archive={archive} records={timeline.records} cycles={cycles} cycleEnabled={Boolean(archive.cycle_enabled)}
      cloudPlayback playbackAuthorized={!quarantined}
      mode="owner" capabilities={{ canWriteArchive: canWrite, canAddRecord: canWrite, retainRecordComposer: addOpen && editorAuthorized.current && membershipState !== "denied", canManageCycle: canWrite && Boolean(archive.cycle_enabled), canDeleteArchive: true, canToggleVisibility: true }}
      isMobileViewport stickyMobileChrome={androidCompactChrome} language={language} copy={copy} username={detail.username || ""}
      profileExtra={archive.user_id && detail.username ? <InternalLink href={`/user/${archive.user_id}`} style={{ color: "#285637", textDecoration: "none" }}>{detail.username}</InternalLink> : undefined}
      archiveDisplayName={archive.system_name || archive.species_name_snapshot || ""}
      archiveCategoryLabel={getArchiveCategoryLabel(category, language)}
      archiveSubcategoryLabel={depths[category] >= 2 ? subTag?.name : null}
      archiveGroupLabel={depths[category] >= 3 ? groupTag?.name : null}
      encyclopediaHref={encyclopediaHref}
      systemNameCandidates={candidates} systemNameCandidatesLoading={loadingGuides} systemNameMode="candidate" latestUpdate={archive.last_record_time || records[0]?.record_time || null}
      recordCount={timeline.records.length} durationDays={getDurationDays(archive.created_at || null, archive.ended_at, archive.status)}
      viewCount={Number(archive.view_count ?? counts?.views ?? 0)}
      followerCount={counts?.followers ?? 0}
      activeTab={tab} onTabChange={next=>{if (!transferring) setTab(next);}} experienceTabLabel={
        language === "en"
          ? `${copy.experience_cards} (${experienceCardCount})`
          : `${copy.experience_cards}（${experienceCardCount}）`
      }
      experienceContent={<ArchiveExperienceCards archiveId={archiveId} isOwner canCreate={canCreateExperience && hasLiveAccess()} freeMember={!canCreateExperience && (membershipState === "allowed" || membershipState === "denied")} onCountChange={setExperienceCardCount} />}
      onToggleArchiveVisibility={() => void change(async () => {
        const result = await supabase.rpc(archive.is_public ? "make_my_archive_private" : "make_my_archive_public", { p_archive_id: archiveId });
        if (result.error || result.data !== true) throw result.error || new Error(recordCopy.visibility_update_failed);
      }, false)}
      onToggleArchiveStatus={requestArchiveStatusChange}
      onDeleteArchive={() => setTrashConfirmOpen(true)}
      onSaveTitle={(value) => patchArchive({ title: value }, true)}
      onSaveCategory={(value) => patchArchive({ category: value, sub_tag_id: null, group_tag_id: null }, true)}
      onSaveSystemName={async (selection) => {
        const resolved = resolveSystemNameSelection(candidates, selection, category);
        await patchArchive({ category: resolved.category, species_id: resolved.plantId,
          species_name_snapshot: resolved.category === "plant" ? resolved.name : null,
          system_name: resolved.category === "plant" ? null : resolved.name,
          ...(resolved.category !== category ? { sub_tag_id: null, group_tag_id: null } : {}) }, true);
      }}
      onSaveSource={(value) => patchArchive({ source: value || null }, true)}
      onSaveNote={(value) => patchArchive({ note: value || null }, true)}
      onSaveArchiveSummary={(value) => patchArchive({ archive_summary: value || null }, true)}
      onSavePlantingRegion={(region: PlantingRegion | null) => patchArchive({ planting_region: region }, true)}
      storageLabel={copy.cloud_project} storageTone="cloud"
      headerFallbackHref="/archive" headerBackLabel={t.nav.my_space} onHeaderBack={onBack}
      mobileOwnerSettings={<>
        <ArchiveOwnerSettingsFields category={category} subTagId={typeof archive.sub_tag_id === "string" ? archive.sub_tag_id : null}
          groupTagId={typeof archive.group_tag_id === "string" ? archive.group_tag_id : null}
          subTags={subTags} groupTags={groupTags} maxDepth={depths[category]}
          ended={archive.status === "ended"} isPublic={archive.is_public} canWrite={canWrite} canToggleVisibility busy={busy || !!attributeDraft}
          onChangeSubcategory={(id) => void patchArchive({ sub_tag_id: id || null, group_tag_id: null })}
          onChangeGroup={(id) => void patchArchive({ group_tag_id: id || null })}
          onToggleEnded={requestArchiveStatusChange}
          onTogglePublic={() => void change(async () => {
            const result = await supabase.rpc(archive.is_public ? "make_my_archive_private" : "make_my_archive_public", { p_archive_id: archiveId });
            if (result.error || result.data !== true) throw result.error || new Error(recordCopy.visibility_update_failed);
          }, false)} />
        <ArchiveCycleSettings enabled={Boolean(archive.cycle_enabled)} busy={busy}
          onSave={({ enabled }) => patchArchive({ cycle_enabled: enabled, next_cycle_name: null })} />
      </>}
      recordComposer={<ArchiveAddRecordSection onTransferChange={setTransferring} archiveId={archiveId} archiveCategory={archive.category}
        projectTitle={archive.title} archiveIsPublic={archive.is_public} activeCycles={archive.cycle_enabled ? activeCycles : []} cycleEnabled={Boolean(archive.cycle_enabled)} mobileMode open={addOpen}
        initialFiles={initialFiles} initialCapturedAt={initialCapturedAt} initialNote={initialNote}
        initialTimeMode={initialTimeMode} initialRecordTime={initialRecordTime} initialCustomTime={initialCustomTime} initialVisibility={initialVisibility}
        initialSplitByDate={initialSplitByDate} initialQualities={initialQualities}
        autoSubmit={autoSubmit} hideCycleSelection={hideCycleSelection} forceUnassignedCycle={forceUnassignedCycle}
        publicationAccess={{ ownerId: userId, plusPreview: canCreateExperience, scope: access.current, state: quarantined ? "checking" : membershipState,
          isCurrent: hasPublicationAccess, revalidate: revalidateRecordPublication }}
        onClose={requestEditorClose} onRecordCreated={async () => { if (!hasLiveAccess()) return; setAddOpen(false); onRecordCreated?.(); await Promise.allSettled([reload(), onCacheChanged()]); }} />}
      onFloatingAdd={showFloatingAdd ? () => setAddOpen(true) : undefined} floatingAddLabel={language === "zh" ? "新建记录" : "New record"}
      emptyRecordsText={copy.no_records_owner}
      onStartCycle={(startedAt) => change(async () => {
        const result = await supabase.rpc("create_archive_cycle", { p_archive_id: archiveId, p_started_at: startedAt });
        const created = Array.isArray(result.data) ? result.data[0] : result.data;
        if (result.error || !created?.ok || !created.cycle_no) {
          showToast(created?.error_code === "cloud_capacity_exceeded" ? copy.cloud_read_only_action : term.startFailure);
          throw result.error || new Error(term.startFailure);
        }
      })}
      onEndCycle={(cycle, endedAt) => updateCycle(cycle, { status: "ended", ended_at: endedAt })}
      onUpdateCycleDates={(cycle, dates) => updateCycle(cycle, { started_at: dates.startedAt, ended_at: dates.endedAt })}
      onRenameCycle={(cycle, name) => updateCycle(cycle, { display_name: name.trim() || null })}
      onDeleteCycle={async (cycle) => {
        let ok = false;
        await change(async () => {
          const result = await supabase.rpc("move_archive_cycle_to_trash", { p_cycle_id: cycle.id });
          if (result.error) throw result.error;
          ok = Boolean((Array.isArray(result.data) ? result.data[0] : result.data)?.ok);
          if (!ok) throw new Error(recordCopy.delete_failed);
        });
        return ok;
      }}
      renderRecord={(item, index) => {
        const pending = timeline.pending.get(item.id);
        if (pending) return <AndroidPendingTimelineRecord key={item.id} archive={archive as ArchiveDetailArchive} row={item} record={pending} index={index} language={language}
          startTime={timeline.records.at(-1)?.record_time || archive.created_at} busy={pendingBusy} feedback={uploadFeedback && (uploadFeedback.recordId === pending.id || uploadFeedback.progress?.recordId === pending.id) ? uploadFeedback : undefined}
          onEdit={onEditPendingRecord ? () => onEditPendingRecord(pending.id) : undefined}
          onUpload={onUploadPendingRecord ? () => onUploadPendingRecord(pending.id) : undefined}
          onCancel={onCancelPendingRecord ? () => onCancelPendingRecord(pending.id) : undefined} />;
        return <ArchiveRecordCard key={item.id} archive={archive as ArchiveDetailArchive}
        item={item} index={index} mode="owner" latestProgressLabel={androidCompactChrome ? (language === "zh" ? "最新" : "Latest") : undefined} cloudWritable={canWrite} cloudRecordEditable={canEditExistingRecord && hasRecordEditAccess()} cloudMarketForwardAllowed={canCreateExperience && hasLiveAccess()} startTime={records.at(-1)?.record_time || archive.created_at}
        isHighlighted={false} sameTagLinks={sameTagLinksFor(item)} linkTagsOnMobile androidAppMode currentUserId={userId} isMobileViewport
        canOpenMediaLightbox
        onOpenLightbox={(media: MediaItem[], imageIndex: number, record: RecordItem) => {
          const images = media.map((m) => ({ id: m.id, recordId: record.id, url: m.display_url || m.url || "", alt: m.original_filename || "" })).filter((m) => m.url);
          if (images.length) setLightbox({ images, index: imageIndex, record });
        }}
        onDeleteMedia={async (recordId, mediaId) => {
          try { await removeImage(recordId, mediaId); } catch { setError(recordCopy.delete_failed); }
        }}
        plusPhotos={canCreateExperience && canWrite}
        onAddMedia={addImages}
        onReplaceMedia={async (recordId, mediaId, files) => {
          try { await addImages(recordId, files.slice(0, 1), undefined, mediaId); }
          catch { setError(recordCopy.save_failed); }
        }}
        onVisibilityChange={(recordId, visibility) => change({
          recordId, patch: { visibility: visibility === "public" ? "public" : "private" },
        }, false)}
        onSetHelpStatus={(recordId, status) => applyHelpStatus(recordId, status)}
        onRemoveTag={(recordId, tag) => void change(async () => {
          const result = await supabase.from("record_tags").update({ is_active: false })
            .eq("record_id", recordId).eq("tag", tag).eq("tag_type", "behavior");
          if (result.error) throw result.error;
        }, "record-edit", false, () => {
          const without = (tags?: string[]) => (tags || []).filter(item => item !== tag);
          patchRecord(recordId, { display_tags: without(item.display_tags),
            parsed_actions: without(item.parsed_actions), user_behavior_tags: without(item.user_behavior_tags) });
        })}
        onAddTag={async (recordId, tag) => {
          const target = records.find(record => record.id === recordId);
          if (!target || target.display_tags?.includes(tag)) return;
          try {
            await change(async () => {
              const result = await supabase.from("record_tags").upsert([{ record_id: recordId, tag, tag_type: "behavior", source: "user", is_active: true }], { onConflict: "record_id,tag,tag_type" });
              if (result.error) throw result.error;
            }, "record-edit", true, () => {
              const append = (tags?: string[]) => Array.from(new Set([...(tags || []), tag]));
              patchRecord(recordId, { display_tags: append(target.display_tags),
                parsed_actions: append(target.parsed_actions), user_behavior_tags: append(target.user_behavior_tags) });
            });
            showToast(recordCopy.tag_added);
          } catch (cause) {
            showToast(getBehaviorRestrictionErrorText(cause, language) || recordCopy.add_tag_failed);
          }
        }}
        onRecordUpdated={patchRecord} onNoteSaved={(id, note) => patchRecord(id, { note })}
        onRecordDeleted={recordId => {
          if (!hasLiveAccess()) return;
          setDetail(current => current && current.archive.id === archiveId && current.archive.user_id === userId
            ? { ...current, records: current.records.filter(record => record.id !== recordId) } : current);
          refreshRecords();
        }} cycleOptions={!archive.cycle_enabled ? [] : cycles.map((c) => ({ id: c.id, label: c.display_name || term.cycleLabel(c.cycle_no) }))}
        onCycleChange={(recordId, cycleId) => change(async () => {
          const result = await supabase.from("records").update({ cycle_id: cycleId }).eq("id", recordId).eq("archive_id", archiveId);
          if (result.error) throw result.error;
        }, "record-edit", false, () => patchRecord(recordId, { cycle_id: cycleId }))}
      />; }}
      lightbox={lightbox ? { ...lightbox, metaText: formatDateTime(lightbox.record.record_time),
        dayText: `${recordCopy.day_prefix} ${getDayNumber(records.at(-1)?.record_time || archive.created_at || lightbox.record.record_time, lightbox.record.record_time)}${recordCopy.day_suffix ? ` ${recordCopy.day_suffix}` : ""}`,
        note: lightbox.record.note || "",
        onDeleteCurrentImage: async (image) => {
          if (!hasLiveAccess() || !image.id || mediaLocks.current.has(lightbox.record.id)) throw new Error(recordCopy.delete_failed);
          const deletion = removeImage(lightbox.record.id, image.id);
          const remaining = lightbox.images.filter((item) => item.id !== image.id);
          setLightbox((current) => current && remaining.length ? {
            ...current,
            images: remaining,
            index: Math.min(current.index, Math.max(0, remaining.length - 1)),
          } : null);
          try { await deletion; }
          catch (cause) {
            if (hasVerifiedOwner()) setLightbox(current => !current || current.record.id === lightbox.record.id ? lightbox : current);
            throw cause;
          }
          return remaining.length;
        },
        onChange: (index) => setLightbox((current) => current ? { ...current, index } : null),
        onClose: () => setLightbox(null) } : null}
    />
    <AppConfirmDialog
      open={decisionCurrent}
      title={pendingDecision?.kind === "end" ? (language === "zh" ? "结束项目" : "End project")
        : (language === "zh" ? "公开求助" : "Publish help request")}
      message={pendingDecision?.kind === "end" ? copy.end_project_message : recordCopy.help_public_confirm}
      cancelLabel={t.cancel}
      confirmLabel={t.confirm}
      onCancel={() => setPendingDecision(null)}
      onConfirm={confirmDecision}
    />
    <AppConfirmDialog
      open={trashConfirmOpen}
      title={language === "zh" ? "移入回收站" : "Move to trash"}
      message={copy.project_trash_message}
      cancelLabel={language === "zh" ? "取消" : "Cancel"}
      confirmLabel={language === "zh" ? "移入回收站" : "Move to trash"}
      destructive
      onCancel={() => setTrashConfirmOpen(false)}
      onConfirm={() => {
        setTrashConfirmOpen(false);
        void change(async () => {
          if (!await requestCloudTrash("archives", archiveId)) throw new Error(copy.save_retry);
          onBack();
        }, false);
      }}
    />
  </fieldset>{quarantined && !suspended && verificationFailed ? <ArchiveProjectDetailStatus status="error"
    title={language === "zh" ? "暂时无法打开项目" : "Cannot open project"}
    message={language === "zh" ? "请稍后再试。" : "Try again later."}
    backLabel={t.nav.back} onBack={onBack} /> : null}</>;
}
