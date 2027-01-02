"use client";
import PhotoTransfer from "@/components/mobile/PhotoTransfer";
import { useLayoutEffect, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { photoQualities, shortPhotoQualityLabel, defaultPhotoQuality, photoQualityLabel, type PhotoQuality } from "@/lib/record-photo-quality";
import { supabase } from "@/lib/supabase";
import { getAndroidAuthSnapshot, isConfirmedInvalidAndroidSession } from "@/lib/android-auth-state";
import InternalLink from "@/components/navigation/InternalLink";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { getBehaviorRestrictionErrorText } from "@/lib/behavior-restriction-errors";
import { showToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import UiIcon from "@/components/ui/UiIcon";
import SegmentedChoice from "@/components/ui/SegmentedChoice";
import {
  hasActivePlus,
  canCreateMembershipContent,
  formatStorageBytes,
  getCreateContentBlockedText,
  getStorageLimitExceededText,
  getStorageRemainingBytes,
  normalizeMembershipRpcResult,
  type MyMembership,
} from "@/lib/membership";
import {
  createImageThumbnailFile,
  standardizeRecordPhotoFile,
} from "@/lib/image-compression";
import { photoByteProgress, uploadMediaStorageObject, assertRecordPhotoAttachmentsVerified } from "@/lib/media-storage-upload";
import { mirrorCommittedRecordMedia } from "@/lib/r2-business-media-mirror";
import {
  bindRecoveryRecord, completeRecovery, eraseRecovery, markRecoveryUnknown,
  readRecovery, stageRecovery, type RecoveryEntry,
} from "@/lib/cloud-record-photo-recovery";
import {
  cancelStorageUploadReservation,
  reconcileMediaUploadCommit,
  reserveStorageUpload,
  settleStorageUploadReservation,
} from "@/lib/storage-usage";
import {
  isStorageUploadMaintenance,
} from "@/lib/storage-upload-maintenance";
import type { ArchiveCycle } from "@/lib/archive-detail-types";
import {
  formatLocalCycleDate,
  isLocalDateBefore,
  toLocalDateEndIso,
} from "@/lib/archive-cycle-dates";
import { getArchiveCycleTerminology } from "@/lib/archive-cycle-terminology";
import { readImageCapturedAt } from "@/lib/photo-metadata";
import {
  isAndroidRecordGallery,
  pickAndroidRecordPhotos,
  readRestoredAndroidRecordPhotos,
  consumeCloudPickerResume,
  clearCloudPickerResume,
  peekCloudPickerResume,
  saveCloudPickerResume,
  type CloudPickerFields,
} from "@/lib/android-record-gallery";
import { toLocalDateTimeInputValue } from "@/lib/date-time";
import {
  buildRecordPhotoGroups,
  limitRecordPhotoBatch,
  MAX_RECORD_PHOTOS_PER_ADD,
  type TimedRecordPhoto,
} from "@/lib/record-photo-batches";
import {
  isMissingDatabaseColumn,
  withoutCapturedAt,
} from "@/lib/supabase-schema-compat";
import {
  deleteQuickCapture,
  getQuickCapture,
  quickCaptureToFiles,
} from "@/lib/quick-capture";

type RecordVisibility = "public" | "private";

type Props = {
  cycleEnabled?: boolean;
  onCancel?: () => void;
  onTransferring?: (active:boolean)=>void;
  publicationAccess?: {
    plusPreview?: boolean;
    ownerId: string;
    scope?: object;
    state: "checking" | "allowed" | "unknown" | "denied";
    isCurrent: () => boolean;
    revalidate: () => Promise<boolean>;
  };
  archiveId: string;
  archiveCategory?: string | null;
  archiveIsPublic: boolean;
  activeCycles?: ArchiveCycle[];
  placeholder?: string;
  onRecordCreated?: () => void | Promise<void>;
  mobileMode?: boolean;
  initialFiles?: File[];
  initialCapturedAt?: (string | null)[];
  initialNote?: string;
  initialTimeMode?: "exif" | "custom";
  initialRecordTime?: string;
  initialCustomTime?: string;
  initialVisibility?: RecordVisibility;
  initialSplitByDate?: boolean;
  initialQualities?: Map<File, PhotoQuality>;
  autoSubmit?: boolean;
  hideCycleSelection?: boolean;
  forceUnassignedCycle?: boolean;
};

type SelectedPreview = {
  key: string;
  url: string;
  name: string;
};

function buildFileKey(file: File, index: number) {
  return `${file.name}-${file.size}-${file.lastModified}-${index}`;
}

function getCurrentLocalDateTimeInputValue() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AddRecord({
  onTransferring,
  archiveId,
  archiveCategory,
  archiveIsPublic,
  activeCycles = [],
  placeholder,
  onRecordCreated,
  mobileMode = false,
  initialFiles = [],
  initialCapturedAt = [],
  initialNote = "",
  initialTimeMode = "exif",
  initialRecordTime,
  initialCustomTime = "",
  initialVisibility,
  initialSplitByDate = false,
  initialQualities,
  autoSubmit = false,
  hideCycleSelection = false,
  forceUnassignedCycle = false,
  publicationAccess,
  cycleEnabled,
  onCancel,
}: Props) {
  const { language, t } = useLanguage();
  // The website uses the standard composer; Android cloud editing supplies publicationAccess.
  const isWebComposer = publicationAccess === undefined;
  const copy = t.record;
  const terminology = getArchiveCycleTerminology(archiveCategory, language);
  const [text, setText] = useState(initialNote);
  const [files, setFiles] = useState<File[]>([]);
  const [editQuality, setEditQuality] = useState(false);
  const [qualities, setQualities] = useState(() => new Map(initialQualities || []));
  const [filePreviews, setFilePreviews] = useState<SelectedPreview[]>([]);
  const [timeMode, setTimeMode] = useState<string>(initialTimeMode);
  const [customTime, setCustomTime] = useState(
    () => initialCustomTime || (initialTimeMode === "custom" ? getCurrentLocalDateTimeInputValue() : ""),
  );
  const [splitByDate, setSplitByDate] = useState(initialSplitByDate);
  const [recordVisibility, setRecordVisibility] =
    useState<RecordVisibility>(archiveIsPublic ? initialVisibility ?? "public" : "private");
  const [isHelpRecord, setIsHelpRecord] = useState(false);
  const [helpConfirmation, setHelpConfirmation] = useState<{ archiveId: string; ownerId: string; epoch: number } | null>(null);
  const [selectedCycleId, setSelectedCycleId] = useState<string | undefined>(forceUnassignedCycle ? "" : undefined);
  const [endSelectedCycleAfterSave, setEndSelectedCycleAfterSave] = useState(false);
  const [loading, setLoading] = useState(false);
  const [membership, setMembership] = useState<MyMembership | null>(null);
  const [storageUsedBytes, setStorageUsedBytes] = useState(0);
  const [membershipLoading, setMembershipLoading] = useState(true);
  const [restoreNotice, setRestoreNotice] = useState("");
  const [submissionNeedsReview, setSubmissionNeedsReview] = useState(false);
  const recoveryAttempt = useRef<string | null>(null);

  const chooseInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const filePreviewsRef = useRef<SelectedPreview[]>([]);
  const loadedQuickCaptureIdRef = useRef("");
  const quickCaptureId = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("quickCapture") || "";
  const initialFilesLoaded = useRef(false);
  const autoSubmitStartedRef = useRef(false);
  useEffect(() => {
    if (initialFilesLoaded.current || !initialFiles.length) return;
    initialFilesLoaded.current = true;
    appendFiles(initialFiles);
    // Initial files belong to this composer instance; the owner keeps the draft on failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);
  // Only an interrupted native cloud picker is recoverable, once, on the next
  // authenticated open of the same cloud project. This is not a drafts system.
  const restoreCheckedRef = useRef(false);
  const restoredUnsent = useRef<string | null>(null);
  const restoredVisibilityRef = useRef(false);
  useEffect(() => {
    if (restoreCheckedRef.current || !mobileMode || !isAndroidRecordGallery() ||
      initialFiles.length > 0 || quickCaptureId) return;
    let disposed = false;
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (disposed || restoreCheckedRef.current || !user || !membershipScope.current.live || membershipScope.current.revoked ||
          (membershipScope.current.ownerId && user.id !== membershipScope.current.ownerId) ||
          (publicationAccessRef.current && !publicationAccessRef.current.isCurrent())) return;
      restoreCheckedRef.current = true;
      const interrupted = consumeCloudPickerResume(user.id, archiveId);
      if (!interrupted || disposed) return;
      restoredVisibilityRef.current = true;
      const restored = interrupted.fields;
      setText(restored.text);
      setTimeMode(restored.timeMode);
      setCustomTime(restored.customTime);
      setSplitByDate(restored.splitByDate);
      setRecordVisibility(archiveIsPublic ? restored.visibility : "private");
      setIsHelpRecord(!publicationAccess && restored.isHelpRecord);
      setSelectedCycleId(restored.selectedCycleId ?? undefined);
      setEndSelectedCycleAfterSave(restored.endSelectedCycleAfterSave);
      if (interrupted.phase === "submitting-unknown" && publicationAccess && !autoSubmit &&
          !restored.isHelpRecord && restored.previousPhotoCount === 1) {
        // In 1.0.35 a single-photo attempt checks authority before create.
        // After create, the journal must have a receipt before the next check.
        setSubmissionNeedsReview(true);
        const draft = await readRecovery(user.id, archiveId, interrupted.requestId);
        if (disposed || !membershipScope.current.live || membershipScope.current.revoked ||
            !publicationAccessRef.current?.isCurrent() || publicationAccessRef.current.ownerId !== user.id ||
            peekCloudPickerResume(user.id, archiveId)?.requestId !== interrupted.requestId) return;
        if (draft?.phase === "media-unknown" && draft.lastError === "publication_authority_changed" &&
            draft.recordId === null && !draft.recordProof && draft.photos.length === 1 &&
            draft.note === restored.text.trim() && draft.photos[0].image?.size > 0) {
          const photo = draft.photos[0];
          restoredUnsent.current = interrupted.requestId;
          appendFiles([new File([photo.image], photo.originalName, { type: photo.image.type || "image/jpeg" })]);
          setSubmissionNeedsReview(false);
          return;
        }
      }
      if (interrupted.phase === "submitting-unknown" || interrupted.phase === "reconcile-only") {
        setSubmissionNeedsReview(true);
        return;
      }
      if (interrupted.phase === "selected" && interrupted.result?.requestId === interrupted.requestId) {
        try {
          const recovered = await readRestoredAndroidRecordPhotos(interrupted.result);
          if (disposed || !membershipScope.current.live || membershipScope.current.revoked ||
              membershipScope.current.archiveId !== archiveId ||
              (membershipScope.current.ownerId && membershipScope.current.ownerId !== user.id) ||
              (activePicker.current && activePicker.current !== interrupted.requestId)) return;
          activePicker.current = interrupted.requestId;
          pendingPicker.current = { requestId: interrupted.requestId, ownerId: user.id,
            files: recovered.files, truncated: recovered.truncated };
          await acceptPendingPicker();
          if (restored.previousPhotoCount > 0) setRestoreNotice(language === "zh" ? "请重新选择之前的照片。" : "Select your earlier photos again.");
          if (recovered.truncated) showToast(copy.photo_batch_trimmed_prefix + " " + MAX_RECORD_PHOTOS_PER_ADD + " " + copy.photo_batch_trimmed_suffix);
          return;
        } catch {
          // A restored count or URI never proves image bytes are readable.
        }
      }
      if (interrupted.phase === "canceled" && restored.previousPhotoCount === 0) {
        return;
      }
      setRestoreNotice(language === "zh"
        ? "已恢复上次编辑内容；照片未能可靠恢复，请重新选择。"
        : "The editor was restored, but photos could not be read. Select them again.");
    })().catch(() => {
      if (!disposed) setRestoreNotice(language === "zh"
        ? "无法读取上次选图状态，请重新选择照片。" : "Could not restore the previous selection. Select photos again.");
    });
    return () => { disposed = true; };
    // This only runs for the first mount of the cloud composer, never on edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archiveId, mobileMode, quickCaptureId, initialFiles.length, publicationAccess?.state]);

  function getPickerFields(): CloudPickerFields {
    return {
      text, timeMode, customTime,
      visibility: recordVisibility, splitByDate, isHelpRecord,
      selectedCycleId: selectedCycleId ?? null, endSelectedCycleAfterSave,
      previousPhotoCount: files.length,
    };
  }

  const sortedActiveCycles = [...activeCycles].sort(
    (a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
  );
  const defaultCycleId = sortedActiveCycles[0]?.id || "";
  const effectiveCycleId =
    selectedCycleId === undefined
      ? defaultCycleId
      : selectedCycleId === "" || sortedActiveCycles.some((cycle) => cycle.id === selectedCycleId)
        ? selectedCycleId
        : defaultCycleId;
  const selectedActiveCycle = sortedActiveCycles.find(
    (cycle) => cycle.id === effectiveCycleId
  ) || null;
  const activeCycleIdsKey = sortedActiveCycles.map((cycle) => cycle.id).join("|");

  useEffect(() => {
    if (
      selectedCycleId === undefined ||
      selectedCycleId === "" ||
      activeCycleIdsKey.split("|").includes(selectedCycleId)
    ) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setSelectedCycleId(undefined);
      setEndSelectedCycleAfterSave(false);
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [activeCycleIdsKey, selectedCycleId]);

  const contentBlocked =
    !canCreateMembershipContent(membership) || (publicationAccess !== undefined && publicationAccess.state !== "allowed");
  const selectedFileBytes = files.reduce((total, file) => total + file.size, 0);
  const storageLimitBytes = Number(membership?.storage_limit_bytes || 0);
  const storageRemainingBytes = getStorageRemainingBytes({
    usedBytes: storageUsedBytes,
    limitBytes: storageLimitBytes,
  });
  // 图片会在上传前压缩，因此这里不再用“原图大小”提前拦截。
  // 真正的容量检查在 uploadMedia 内按压缩后的大小创建单次上传预留。
  const uploadWouldExceedStorage = false;

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (restoredVisibilityRef.current && archiveIsPublic) return;
      setRecordVisibility(archiveIsPublic ? initialVisibility ?? "public" : "private");
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [archiveIsPublic, initialVisibility]);

  const membershipScope = useRef({ live: true, revoked: false, paused: false, epoch: 0, archiveId, ownerId: publicationAccess?.ownerId || "", boundary: publicationAccess?.scope, pausedAuthority: null as ReturnType<typeof getAndroidAuthSnapshot> | null });
  const membershipRequest = useRef(0);
  const publicationBusy = useRef(false);
  const photoRecoveryBusy = useRef(false);
  const galleryPickerBusy = useRef(false);
  const membershipFlight = useRef<Promise<MyMembership | null> | null>(null);
  const publicationAccessRef = useRef(publicationAccess);
  publicationAccessRef.current = publicationAccess;
  const [identityBlocked, setIdentityBlocked] = useState(false);
  const [authPaused, setAuthPaused] = useState(false);
  const membershipProof = useRef({ epoch: -1, allowed: false });
  const pendingPicker = useRef<{ requestId: string; ownerId: string; files: File[]; truncated: boolean } | null>(null);
  const activePicker = useRef<string | null>(null);
  const writeAttempt = useRef<{ epoch: number; boundary: object | undefined; authority: ReturnType<typeof getAndroidAuthSnapshot> | null } | null>(null);
  if (membershipScope.current.boundary !== publicationAccess?.scope) {
    // Render-time fence: old asynchronous preparation cannot survive a parent
    // identity/access generation, even before effects have had a chance to run.
    membershipScope.current.boundary = publicationAccess?.scope;
    membershipScope.current.epoch += 1;
    membershipScope.current.paused = true;
    membershipRequest.current += 1;
    membershipFlight.current = null;
    membershipProof.current.allowed = false;
  }
  const currentAuth = publicationAccess ? getAndroidAuthSnapshot() : null;
  const confirmedIdentityRejection = Boolean(currentAuth && (currentAuth.explicitSignedOut ||
    currentAuth.status === "signed-out" || currentAuth.verification === "invalid-session" ||
    currentAuth.verification === "no-session" ||
    (currentAuth.status === "signed-in" && currentAuth.sessionUserId !== membershipScope.current.ownerId)));
  if (confirmedIdentityRejection || membershipScope.current.archiveId !== archiveId ||
      (publicationAccess && membershipScope.current.ownerId && publicationAccess.ownerId !== membershipScope.current.ownerId)) membershipScope.current.revoked = true;
  const editorPaused = authPaused || membershipScope.current.paused ||
    Boolean(publicationAccess && !publicationAccess.isCurrent());

  const showQualityToggle = hasActivePlus(membership) || (membershipLoading && publicationAccess?.plusPreview === true);
  const membershipUnknown = !membershipLoading && (!membership || typeof membership.can_create_content !== "boolean");
  function assertPublicationCurrent() {
    const scope = membershipScope.current, attempt = writeAttempt.current;
    const parent = publicationAccessRef.current;
    if (!attempt || !scope.live || scope.revoked || scope.paused ||
        scope.archiveId !== archiveId || scope.epoch !== attempt.epoch ||
        parent?.scope !== attempt.boundary ||
        (parent && (!parent.isCurrent() || parent.state !== "allowed" ||
          getAndroidAuthSnapshot() !== attempt.authority))) {
      throw new Error("publication_authority_changed");
    }
  }


  const verifyMembership = useCallback((): Promise<MyMembership | null> => {
    if (membershipFlight.current) return membershipFlight.current;
    const scope = membershipScope.current;
    const parent = publicationAccessRef.current;
    if (!scope.live || scope.revoked || (parent && !parent.isCurrent())) return Promise.resolve(null);
    const authority = parent ? getAndroidAuthSnapshot() : null;
    if (authority && (authority === scope.pausedAuthority || authority.status !== "signed-in" ||
        authority.verification !== "verified" || authority.explicitSignedOut ||
        authority.sessionUserId !== scope.ownerId)) return Promise.resolve(null);
    const epoch = scope.epoch;
    const request = ++membershipRequest.current;
    const accept = () => scope.live && !scope.revoked && scope.epoch === epoch &&
      membershipRequest.current === request && scope.archiveId === archiveId &&
      (!publicationAccessRef.current || (publicationAccessRef.current.isCurrent() &&
        getAndroidAuthSnapshot() === authority));
    setMembershipLoading(true);
    setMembership(null);
    membershipProof.current.allowed = false;
    const promise = (async () => {
      try {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (!accept()) return null;
        if (error) { if (isConfirmedInvalidAndroidSession(error)) { scope.revoked = true; setIdentityBlocked(true); } return null; }
        if (!user || (scope.ownerId && scope.ownerId !== user.id) ||
            (parent && parent.ownerId !== user.id)) {
          scope.revoked = true;
          scope.epoch += 1;
          setIdentityBlocked(true);
          return null;
        }
        scope.ownerId = user.id;
        const [member, profile] = await Promise.all([
          supabase.rpc("get_my_membership"),
          supabase.from("profiles").select("storage_used").eq("id", user.id).maybeSingle(),
        ]);
        if (!accept()) return null;
        const { data: { user: currentUser }, error: authError } = await supabase.auth.getUser();
        if (!accept()) return null;
        if (authError) { if (isConfirmedInvalidAndroidSession(authError)) { scope.revoked = true; setIdentityBlocked(true); } return null; }
        if (currentUser?.id !== user.id) {
          scope.revoked = true;
          scope.epoch += 1;
          setIdentityBlocked(true);
          return null;
        }
        const next = member.error ? null : normalizeMembershipRpcResult(member.data);
        membershipProof.current = { epoch, allowed: canCreateMembershipContent(next) };
        if (parent && next?.can_create_content === false) {
          scope.revoked = true;
          pendingPicker.current = null;
          activePicker.current = null;
          setIdentityBlocked(true);
        }
        if (membershipProof.current.allowed) {
          scope.paused = false;
          scope.pausedAuthority = null;
          setAuthPaused(false);
        }
        setMembership(next);
        if (!profile.error) setStorageUsedBytes(Number(profile.data?.storage_used || 0));
        return next;
      } catch {
        if (accept()) setMembership(null);
        return null;
      } finally {
        if (scope.live && scope.epoch === epoch && membershipRequest.current === request) setMembershipLoading(false);
      }
    })();
    membershipFlight.current = promise;
    void promise.finally(() => { if (membershipFlight.current === promise) membershipFlight.current = null; });
    return promise;
  }, [archiveId]);

  useEffect(() => {
    const scope = membershipScope.current;
    scope.live = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_OUT" && (!session?.user?.id || !scope.ownerId || session.user.id === scope.ownerId)) return;
      scope.epoch += 1;
      membershipRequest.current += 1;
      membershipFlight.current = null;
      membershipProof.current.allowed = false;
      const parent = publicationAccessRef.current;
      const current = parent ? getAndroidAuthSnapshot() : null;
      const terminal = !parent || (session?.user?.id && scope.ownerId && session.user.id !== scope.ownerId) ||
        current?.explicitSignedOut || current?.status === "signed-out" ||
        current?.verification === "invalid-session" || current?.verification === "no-session";
      if (terminal) {
        scope.revoked = true;
        pendingPicker.current = null;
        activePicker.current = null;
        setIdentityBlocked(true);
      } else {
        scope.paused = true;
        scope.pausedAuthority = current;
        setAuthPaused(true);
      }
      setMembership(null);
      setMembershipLoading(false);
    });
    return () => {
      scope.live = false;
      scope.epoch += 1;
      pendingPicker.current = null;
      activePicker.current = null;
      membershipRequest.current += 1;
      subscription.unsubscribe();
    };
  }, [archiveId]);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let attempts = 0;
    const run = async () => {
      attempts += 1;
      const next = await verifyMembership();
      if (!active || membershipScope.current.revoked || typeof next?.can_create_content === "boolean") return;
      // At most three sequential checks per mount; no polling.
      if (attempts < 3) timer = window.setTimeout(() => { void run(); }, attempts * 500);
    };
    void run();
    return () => { active = false; window.clearTimeout(timer); };
  }, [verifyMembership, publicationAccess?.state, publicationAccess?.scope]);


  useEffect(() => {
    if (!quickCaptureId || loadedQuickCaptureIdRef.current === quickCaptureId) {
      return;
    }

    let cancelled = false;
    async function loadCapturedPhoto() {
      try {
        const capture = await getQuickCapture(quickCaptureId);
        if (!capture || cancelled) return;
        loadedQuickCaptureIdRef.current = quickCaptureId;
        appendAcceptedFiles(quickCaptureToFiles(capture));
      } catch {
        // The record form remains usable if a temporary capture expired.
      }
    }

    void loadCapturedPhoto();
    return () => {
      cancelled = true;
    };
    // The accumulated quick capture was already limited per add operation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickCaptureId]);

  useEffect(() => {
    return () => {
      filePreviewsRef.current.forEach((preview) =>
        URL.revokeObjectURL(preview.url)
      );
      filePreviewsRef.current = [];
    };
  }, []);

  function resolveTime({
    timeMode,
    customTime,
    exifTime,
  }: {
    timeMode: string;
    customTime: string;
    exifTime?: Date | null;
  }) {
    if (timeMode === "exif" && exifTime) {
      return new Date(exifTime).toISOString();
    }

    if (timeMode === "custom" && customTime) {
      return new Date(customTime).toISOString();
    }

    const fallback = initialRecordTime ? new Date(initialRecordTime) : new Date();
    return Number.isNaN(fallback.getTime()) ? new Date().toISOString() : fallback.toISOString();
  }

  async function prepareSelectedPhotos(): Promise<TimedRecordPhoto<File>[]> {
    return Promise.all(
      files.map(async (file) => {
        const capturedAt = (await readImageCapturedAt(file)) ||
          (initialFiles.includes(file) ? initialCapturedAt[initialFiles.indexOf(file)] || null : null);

        return {
          file,
          capturedAt,
          recordTimeISO: resolveTime({
            timeMode,
            customTime,
            exifTime: capturedAt ? new Date(capturedAt) : null,
          }),
        };
      }),
    );
  }

  function appendAcceptedFiles(accepted: File[]) {
    if (accepted.length === 0) return;
    const previews = accepted.map((file, index) => ({
      key: buildFileKey(file, files.length + index),
      url: URL.createObjectURL(file),
      name: file.name,
    }));
    if (publicationAccess && hasActivePlus(membership)) {
      const quality = defaultPhotoQuality(membershipScope.current.ownerId);
      setQualities(previous => {
        const updated = new Map(previous);
        for (const file of accepted) if (!updated.has(file)) updated.set(file, quality);
        return updated;
      });
    }
    filePreviewsRef.current = [...filePreviewsRef.current, ...previews];
    setFiles((prev) => [...prev, ...accepted]);
    setFilePreviews((prev) => [...prev, ...previews]);
  }

  async function acceptPendingPicker() {
    const result = pendingPicker.current;
    const scope = membershipScope.current;
    const parent = publicationAccessRef.current;
    if (!result || !scope.live || scope.revoked || scope.paused ||
        scope.archiveId !== archiveId || scope.ownerId !== result.ownerId ||
        activePicker.current !== result.requestId ||
        !membershipProof.current.allowed || membershipProof.current.epoch !== scope.epoch ||
        (parent && (!parent.isCurrent() || parent.state !== "allowed"))) return;
    const epoch = scope.epoch;
    const { data: { user }, error } = await supabase.auth.getUser();
    if (!scope.live || scope.revoked || scope.paused || scope.epoch !== epoch ||
        pendingPicker.current !== result || activePicker.current !== result.requestId ||
        (publicationAccessRef.current && !publicationAccessRef.current.isCurrent())) return;
    if (error) {
      if (isConfirmedInvalidAndroidSession(error)) { scope.revoked = true; setIdentityBlocked(true); }
      return;
    }
    if (user?.id !== result.ownerId) {
      scope.revoked = true;
      pendingPicker.current = null;
      activePicker.current = null;
      setIdentityBlocked(true);
      return;
    }
    pendingPicker.current = null;
    activePicker.current = null;
    appendFiles(result.files);
    if (result.truncated) showToast(copy.photo_batch_trimmed_prefix + " " + MAX_RECORD_PHOTOS_PER_ADD + " " + copy.photo_batch_trimmed_suffix);
  }

  useEffect(() => {
    void acceptPendingPicker().catch(() => undefined);
    // In-memory returned bytes can only join their original, reverified instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership, authPaused, publicationAccess?.state, publicationAccess?.scope]);

  async function chooseFromGallery() {
    const scope = membershipScope.current;
    const parent = publicationAccessRef.current;
    if (!scope.live || scope.revoked || scope.paused ||
        (parent && (!parent.isCurrent() || parent.state !== "allowed"))) return;
    const epoch = scope.epoch;
    if (!isAndroidRecordGallery()) {
      chooseInputRef.current?.click();
      return;
    }
    if (submissionNeedsReview || galleryPickerBusy.current || pendingPicker.current) return;
    galleryPickerBusy.current = true;
    let ownerId = "";
    let requestId = "";
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!scope.live || scope.revoked || scope.paused || scope.epoch !== epoch ||
          (parent && !parent.isCurrent()) || !user || (scope.ownerId && user.id !== scope.ownerId)) {
        showToast(t.please_login);
        return;
      }
      // An unresolved remote write must not be hidden by starting a new picker.
      const pendingPublication = peekCloudPickerResume(user.id, archiveId);
      if (pendingPublication?.phase === "submitting-unknown" || pendingPublication?.phase === "reconcile-only") {
        setSubmissionNeedsReview(true);
        return;
      }
      ownerId = user.id;
      requestId = crypto.randomUUID();
      activePicker.current = requestId;
      // localStorage.setItem is synchronous: finish the small editor snapshot
      // BEFORE opening another Activity. Failure leaves the editor untouched.
      saveCloudPickerResume({
        version: 1, ownerId, archiveId, requestId,
        phase: "picking", fields: getPickerFields(),
      });
      const { files: selected, truncated } = await pickAndroidRecordPhotos({ requestId });
      if (!scope.live || scope.revoked || scope.archiveId !== archiveId ||
          scope.ownerId !== ownerId || activePicker.current !== requestId) return;
      pendingPicker.current = { requestId, ownerId, files: selected, truncated };
      await acceptPendingPicker();
    } catch {
      showToast(language === "zh" ? "无法读取图库照片或保护选图状态。" : "Unable to read or protect selected photos.");
    } finally {
      galleryPickerBusy.current = false;
      if (ownerId && requestId) clearCloudPickerResume(ownerId, archiveId, requestId);
    }
  }

  function appendFiles(nextFiles: File[]) {
    if (nextFiles.length === 0) return;
    const { accepted, rejectedCount } = limitRecordPhotoBatch(nextFiles);

    if (rejectedCount > 0) {
      showToast(
        `${copy.photo_batch_trimmed_prefix} ${MAX_RECORD_PHOTOS_PER_ADD} ${copy.photo_batch_trimmed_suffix}`,
      );
    }

    appendAcceptedFiles(accepted);
  }

  function removeSelectedFile(index: number) {
    const preview = filePreviewsRef.current[index];
    if (preview) URL.revokeObjectURL(preview.url);
    filePreviewsRef.current = filePreviewsRef.current.filter(
      (_, itemIndex) => itemIndex !== index
    );
    setFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
    setFilePreviews((prev) =>
      prev.filter((_, itemIndex) => itemIndex !== index)
    );
  }

  function clearSelectedFiles() {
    filePreviewsRef.current.forEach((preview) =>
      URL.revokeObjectURL(preview.url)
    );
    filePreviewsRef.current = [];
    setFiles([]);
    setFilePreviews([]);
  }

  async function createRecord(params: {
    archiveId: string;
    userId: string;
    note: string;
    recordTimeISO: string;
    visibility: RecordVisibility;
    statusTag: "help" | null;
  }) {
    const note = params.note.trim();

    assertPublicationCurrent();
    const { data: record, error } = await supabase.rpc("create_record_with_location", {
      p_archive_id: params.archiveId, p_cycle_id: effectiveCycleId || null,
      p_note: note, p_record_time: params.recordTimeISO, p_visibility: params.visibility,
      p_status_tag: params.statusTag, p_location: null,
    }).single();

    if (error) {
      console.error("record 创建失败", error);
      const restrictionMessage = getBehaviorRestrictionErrorText(error, language);
      if (restrictionMessage) showToast(restrictionMessage);
      return null;
    }

    return record as { id: string };
  }

  async function refreshStorageUsed(userId: string) {
    assertPublicationCurrent();
    const { data, error } = await supabase
      .from("profiles")
      .select("storage_used")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      console.error("refresh storage used error:", error);
      return;
    }

    setStorageUsedBytes(Number(data?.storage_used || 0));
  }

  function selectedQuality(file: File, verified: MyMembership | null) {
    if (!hasActivePlus(verified)) return "standard";
    return qualities.get(file) ?? defaultPhotoQuality(membershipScope.current.ownerId);
  }

  const lastConfirmedAt = useRef(0);
  const [confirmedPhotos,setConfirmedPhotos] = useState<File[]>([]);
  function confirmPhoto(file:File) {
    lastConfirmedAt.current = Date.now();
    reportBytes(file,1);
    setConfirmedPhotos(current=>[...current,file]);
  }
  const [photoProgress, setPhotoProgress] = useState<number[]>([]);
  const transferring = Boolean(onTransferring && files.length && loading && !editorPaused && !identityBlocked);
  useLayoutEffect(() => {
    onTransferring?.(transferring);
    return () => onTransferring?.(false);
  }, [onTransferring, transferring]);
  function reportBytes(file: File, fraction:number) {
    const index = files.indexOf(file);
    if (!onTransferring || index < 0) return;
    setPhotoProgress(previous => {
      const next = [...previous];
      next[index] = Math.max(next[index] || 0, fraction);
      return next;
    });
  }

  async function uploadMedia(
    recordId: string,
    userId: string,
    file: File,
    capturedAt: string | null,
    quality: PhotoQuality,
  ) {
    const compressed = await standardizeRecordPhotoFile(file, { requireSanitized: true, quality });
    const uploadFile = compressed.file;
    const thumbnail = await createImageThumbnailFile(uploadFile);
    const thumbFile = thumbnail.wasGenerated ? thumbnail.file : null;
    const uploadBytes = uploadFile.size;
    const thumbBytes = thumbFile?.size || 0;
    const reservedBytes = uploadBytes + thumbBytes;

    const safeName = uploadFile.name.replace(/[^\w.\-]+/g, "_");
    const uploadKey = crypto.randomUUID();
    const targetMediaId = crypto.randomUUID();
    const fileName = `${userId}/${recordId}/${uploadKey}-${safeName}`;
    const thumbSafeName = thumbFile?.name.replace(/[^\w.\-]+/g, "_") || null;
    const thumbName = thumbFile && thumbSafeName
      ? `${userId}/${recordId}/thumbs/${uploadKey}-${thumbSafeName}`
      : null;

    assertPublicationCurrent();
    const reserveResult = await reserveStorageUpload({
      targetType: "media",
      targetId: targetMediaId,
      targetParentId: recordId,
      storagePath: fileName,
      storageBytes: uploadBytes,
      thumbPath: thumbName,
      thumbBytes,
    });

    if (!reserveResult.ok) {
      if (reserveResult.message === "storage_limit_exceeded") {
        const message = getStorageLimitExceededText({
          usedBytes: reserveResult.storage_used,
          limitBytes: reserveResult.storage_limit_bytes,
          uploadBytes: reservedBytes,
          language,
        });
        showToast(message);
      } else if (reserveResult.message === "membership_inactive") {
        const message = getCreateContentBlockedText(membership, language);
        showToast(message);
      } else if (reserveResult.message === "upload_maintenance") {
        showToast(copy.maintenance_text_saved);
      } else {
        showToast(copy.capacity_check_failed);
      }

      return 0;
    }

    const reservation = {
      reservation_id: reserveResult.reservation_id,
      reservation_mode: reserveResult.reservation_mode,
      reserved_bytes: reservedBytes,
    } as const;

    setStorageUsedBytes(reserveResult.storage_used);

    assertPublicationCurrent();
    const bytes = onTransferring ? photoByteProgress(uploadFile, thumbFile, fraction => reportBytes(file, fraction)) : {};
    const { error: uploadError } = await uploadMediaStorageObject(
      fileName,
      uploadFile,
      {
        onBytes: bytes.primary,
        contentType: uploadFile.type || "image/jpeg",
      }
    );

    if (uploadError) {
      console.error("媒体上传失败", uploadError);
      assertPublicationCurrent();
      await supabase.storage
        .from("media")
        .remove([fileName, thumbName].filter((path): path is string => Boolean(path)));
      assertPublicationCurrent();
      const cancelResult = await cancelStorageUploadReservation(reservation);
      setStorageUsedBytes(cancelResult.storage_used);
      if (await isStorageUploadMaintenance()) {
        showToast(copy.maintenance_text_saved);
      }
      return 0;
    }

    let uploadedThumbPath: string | null = null;
    let uploadedThumbBytes = 0;

    if (thumbFile && thumbName) {
      assertPublicationCurrent();
      const { error: thumbUploadError } = await uploadMediaStorageObject(
        thumbName,
        thumbFile,
        {
          onBytes: bytes.thumbnail,
          contentType: thumbFile.type || "image/jpeg",
        }
      );

      if (thumbUploadError) {
        console.error("缩略图上传失败", thumbUploadError);
        assertPublicationCurrent();
        await supabase.storage.from("media").remove([thumbName]);
      } else {
        uploadedThumbPath = thumbName;
        uploadedThumbBytes = thumbBytes;
      }
    }

    await assertRecordPhotoAttachmentsVerified([fileName, uploadedThumbPath]);
    const actualBytes = uploadBytes + uploadedThumbBytes;

    const mediaPayload = {
      id: targetMediaId,
      record_id: recordId,
      type: "image",
      url: null,
      user_id: userId,
      size_mb: actualBytes / (1024 * 1024),
      size_bytes: actualBytes,
      storage_path: fileName,
      thumb_url: null,
      thumb_path: uploadedThumbPath,
      mime_type: uploadFile.type || "image/jpeg",
      width: compressed.width ?? null,
      height: compressed.height ?? null,
      original_filename: file.name,
      captured_at: capturedAt,
      storage_class: "hot",
      ...(reservation.reservation_id
        ? { upload_reservation_id: reservation.reservation_id }
        : {}),
    };
    assertPublicationCurrent();
    let mediaInsertResult = await supabase
      .from("media")
      .insert([mediaPayload])
      .select("id")
      .single();

    if (
      isMissingDatabaseColumn(
        mediaInsertResult.error,
        "media",
        "captured_at"
      )
    ) {
      assertPublicationCurrent();
      mediaInsertResult = await supabase
        .from("media")
        .insert([withoutCapturedAt(mediaPayload)])
        .select("id")
        .single();
    }

    const { data: mediaRow, error: mediaError } = mediaInsertResult;
    let mediaId = mediaRow?.id ? String(mediaRow.id) : null;

    if (mediaError || !mediaId) {
      console.error("media 写入失败", mediaError);
      assertPublicationCurrent();
      const reconciliation = await reconcileMediaUploadCommit({ storagePath: fileName });

      if (reconciliation.status === "found") {
        mediaId = reconciliation.mediaId;
      } else if (reconciliation.status === "missing") {
        assertPublicationCurrent();
        await supabase.storage
          .from("media")
          .remove([fileName, uploadedThumbPath].filter((path): path is string => Boolean(path)));
        assertPublicationCurrent();
        const cancelResult = await cancelStorageUploadReservation(reservation);
        setStorageUsedBytes(cancelResult.storage_used);
        return 0;
      } else {
        showToast(copy.save_state_pending);
        return 0;
      }
    }

    assertPublicationCurrent();
    const settleResult = await settleStorageUploadReservation({
      reservation,
      targetType: "media",
      targetId: mediaId,
      legacyActualBytes: actualBytes,
    });
    if (settleResult.ok) {
      setStorageUsedBytes(settleResult.storage_used);
      const mirror = await mirrorCommittedRecordMedia({
        mediaId, ownerId: userId, thumbPath: uploadedThumbPath,
      });
      if (mirror.endsWith("_pending")) console.warn("R2 record mirror pending:", mirror);
    }

    return actualBytes;
  }

  useEffect(() => {
    if (!submissionNeedsReview || loading || membershipLoading || contentBlocked || authPaused || identityBlocked || !mobileMode || !isAndroidRecordGallery()) return;
    const owner = membershipScope.current.ownerId;
    if (!owner) return;
    const marker = peekCloudPickerResume(owner, archiveId);
    if (!marker || marker.requestId === recoveryAttempt.current || photoRecoveryBusy.current) return;
    recoveryAttempt.current = marker.requestId;
    void recoverConfirmedRecordPhoto();
    // One attempt per existing request. Never create a record on recovery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionNeedsReview, loading, membershipLoading, contentBlocked, authPaused, identityBlocked, mobileMode, archiveId]);

  async function recoverConfirmedRecordPhoto() {
    if (photoRecoveryBusy.current || !submissionNeedsReview ||
        !mobileMode || !isAndroidRecordGallery()) return;
    photoRecoveryBusy.current = true;
    let journal: RecoveryEntry | null = null;
    try {
      const parent = publicationAccessRef.current;
      if (!membershipScope.current.live || membershipScope.current.revoked ||
          membershipScope.current.paused || (parent && !(await parent.revalidate()))) {
        throw new Error("recovery_owner_authority_not_verified");
      }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user || (parent && (!parent.isCurrent() || parent.ownerId !== user.id)) ||
          user.id !== membershipScope.current.ownerId) {
        throw new Error("recovery_session_owner_mismatch");
      }
      const marker = peekCloudPickerResume(user.id, archiveId);
      if (!marker || !["submitting-unknown", "reconcile-only"].includes(marker.phase) ||
          !marker.requestId) throw new Error("recovery_original_request_missing");
      const candidate = await readRecovery(user.id, archiveId, marker.requestId);
      // Only the original create RPC can populate this request-scoped proof.
      if (!candidate?.recordId || candidate.recordProof !== "create-receipt") {
        return;
      }
      const current = () => membershipScope.current.live && !membershipScope.current.revoked && !membershipScope.current.paused &&
        membershipScope.current.ownerId === user.id && (!parent || parent.isCurrent()) &&
        peekCloudPickerResume(user.id, archiveId)?.requestId === marker.requestId;
      if (!current()) return;
      journal = candidate;
      const verified = await completeRecovery(journal);
      if (!current()) return;
      if (verified.phase !== "media-confirmed") throw new Error("recovery_not_fully_confirmed");
      clearCloudPickerResume(user.id, archiveId, marker.requestId);
      await eraseRecovery(user.id, archiveId, marker.requestId);
      setSubmissionNeedsReview(false);
      setRestoreNotice("");
      setText("");
      clearSelectedFiles();
      await Promise.resolve().then(() => onRecordCreated?.()).catch((error) => console.error("Record saved; refresh failed.", error));
    } catch (cause) {
      if (journal) await markRecoveryUnknown(journal, cause).catch(() => undefined);
    } finally {
      photoRecoveryBusy.current = false;
    }
  }

  const helpConfirmationCurrent = Boolean(helpConfirmation && isHelpRecord &&
    (!archiveIsPublic || recordVisibility !== "public") && helpConfirmation.archiveId === archiveId &&
    helpConfirmation.ownerId === membershipScope.current.ownerId && helpConfirmation.epoch === membershipScope.current.epoch &&
    membershipScope.current.live && !membershipScope.current.revoked && !membershipScope.current.paused &&
    !loading && !membershipLoading && !contentBlocked && !submissionNeedsReview &&
    (!publicationAccessRef.current || publicationAccessRef.current.isCurrent()));
  useEffect(() => { setHelpConfirmation(null); }, [archiveId, archiveIsPublic, recordVisibility, isHelpRecord, text, files,
    timeMode, customTime, splitByDate, selectedCycleId, endSelectedCycleAfterSave, publicationAccess?.scope]);

  async function handleAdd(approvedHelp = false) {
    if (publicationBusy.current || loading || membershipLoading || contentBlocked || submissionNeedsReview || membershipScope.current.revoked || membershipScope.current.paused ||
        (publicationAccessRef.current && !publicationAccessRef.current.isCurrent())) return;
    if (!text.trim() && files.length === 0) { showToast(language === "zh" ? "请填写记录内容或添加照片。" : "Enter notes or add photos."); return; }
    if (isHelpRecord && (!archiveIsPublic || recordVisibility !== "public")) {
      if (!approvedHelp) {
        setHelpConfirmation({ archiveId, ownerId: membershipScope.current.ownerId, epoch: membershipScope.current.epoch });
        return;
      }
      if (!helpConfirmationCurrent) return;
    }
    setHelpConfirmation(null);

    // Fence same-render duplicate clicks while asynchronous permission checks run.
    publicationBusy.current = true;
    writeAttempt.current = { epoch: membershipScope.current.epoch,
      boundary: publicationAccessRef.current?.scope,
      authority: publicationAccessRef.current ? getAndroidAuthSnapshot() : null };
    setPhotoProgress([]);
    setConfirmedPhotos([]);
    lastConfirmedAt.current = 0;
    setLoading(true);
    try {
    if (files.length > 0 && (await isStorageUploadMaintenance())) {
      showToast(copy.maintenance_record_not_saved);
      return;
    }

    if (!canCreateMembershipContent(membership)) {
      showToast(getCreateContentBlockedText(membership, language));
      return;
    }

    if (uploadWouldExceedStorage) {
      showToast(
        getStorageLimitExceededText({
          usedBytes: storageUsedBytes,
          limitBytes: storageLimitBytes,
          uploadBytes: selectedFileBytes,
          language,
        })
      );
      return;
    }


    let submissionRequestId: string | null = null;
    let submissionOwnerId: string | null = null;
    let stagedSinglePhoto: RecoveryEntry | null = null;

    try {
      const {
        data: { user }, error: publicationIdentityError,
      } = await supabase.auth.getUser();

      if (publicationIdentityError || !user) {
        setMembership(null);
        setMembershipLoading(false);
        if (!publicationIdentityError || isConfirmedInvalidAndroidSession(publicationIdentityError)) {
          membershipScope.current.revoked = true;
          membershipScope.current.epoch += 1;
          setIdentityBlocked(true);
        }
        showToast(t.please_login);
        setLoading(false);
        return;
      }

      assertPublicationCurrent();
      if (membershipScope.current.revoked || user.id !== membershipScope.current.ownerId ||
          (publicationAccessRef.current && user.id !== publicationAccessRef.current.ownerId)) {
        setLoading(false);
        return;
      }
      const publicationEpoch = membershipScope.current.epoch;

      // The persisted uncertainty gate also applies during the brief window
      // before the recovery useEffect has set React button state.
      const pending = mobileMode && isAndroidRecordGallery() ? peekCloudPickerResume(user.id, archiveId) : null;
      if (pending && (pending.phase === "reconcile-only" ||
          (pending.phase === "submitting-unknown" && (autoSubmit || pending.requestId !== restoredUnsent.current)))) {
        setSubmissionNeedsReview(true);
        setLoading(false);
        return;
      }

      let finalVisibility: RecordVisibility = archiveIsPublic
        ? recordVisibility
        : "private";
      const finalStatusTag = isHelpRecord ? "help" : null;
      let uploadedBytes = 0;
      let archiveHelpStateUpdated = false;
      let createdRecordCount = 0;
      let uploadedPhotoCount = 0;
      let cycleEndRecordTime: string | null = null;
      const preparedPhotos =
        files.length > 0 ? await prepareSelectedPhotos() : [];
      const photoGroups = buildRecordPhotoGroups(preparedPhotos, !splitByDate);

      if (endSelectedCycleAfterSave && selectedActiveCycle) {
        cycleEndRecordTime =
          photoGroups[photoGroups.length - 1]?.recordTimeISO ||
          resolveTime({ timeMode, customTime });
        const hasRecordBeforeCycleStart =
          photoGroups.length > 0
            ? photoGroups.some((group) =>
                isLocalDateBefore(
                  group.recordTimeISO,
                  selectedActiveCycle.started_at,
                ),
              )
            : isLocalDateBefore(
                cycleEndRecordTime,
                selectedActiveCycle.started_at,
              );

        if (hasRecordBeforeCycleStart) {
          showToast(terminology.recordDateBeforeStartMessage);
          setLoading(false);
          return;
        }
      }

      if (finalStatusTag === "help" && finalVisibility !== "public" &&
          !approvedHelp) {
        setLoading(false);
        return;
      }

      // Revalidate immediately before the first mutation, after photo preparation.
      const freshMembership = await verifyMembership();
      const parent = publicationAccessRef.current;
      if (!canCreateMembershipContent(freshMembership) ||
          (parent && !(await parent.revalidate())) ||
          membershipScope.current.revoked || !membershipScope.current.live ||
          membershipScope.current.epoch !== publicationEpoch ||
          user.id !== membershipScope.current.ownerId || (parent && !parent.isCurrent())) {
        setLoading(false);
        return;
      }
      const { data: { user: publicationUser }, error: publicationAuthError } = await supabase.auth.getUser();
      if (isConfirmedInvalidAndroidSession(publicationAuthError) || (!publicationAuthError && publicationUser?.id !== user.id)) {
        membershipScope.current.revoked = true;
        membershipScope.current.epoch += 1;
        setIdentityBlocked(true);
      }
      if (publicationAuthError || publicationUser?.id !== user.id ||
          membershipScope.current.epoch !== publicationEpoch || membershipScope.current.revoked ||
          !membershipScope.current.live || (parent && !parent.isCurrent())) {
        setLoading(false);
        return;
      }

      assertPublicationCurrent();

      // This is not a queued record: it only fences a *user-initiated* cloud
      // publish whose HTTP result might become unknown after process death.
      // It must be committed before the first cloud mutation.
      if (mobileMode && isAndroidRecordGallery()) {
        try {
          const requestId = crypto.randomUUID();
          // The single-record/single-photo path is durable before RPC create.
          // Unsupported images now fail *before* any record can be created.
          if (photoGroups.length === 1 && photoGroups[0].photos.length === 1 &&
              files.length === 1) {
            stagedSinglePhoto = await stageRecovery({
              ownerId: user.id, archiveId, requestId, note: text.trim(),
              files: [photoGroups[0].photos[0].file],
              quality: selectedQuality(files[0], freshMembership),
            });
          }
          // Photo compression and local persistence may outlast the permission
          // check. No cloud write has started, so do not fence an unsent draft.
          assertPublicationCurrent();
          const currentMarker = peekCloudPickerResume(user.id, archiveId);
          if (currentMarker && currentMarker.requestId !== restoredUnsent.current) throw Error("publication_changed");
          saveCloudPickerResume({
            version: 1, ownerId: user.id, archiveId,
            requestId, phase: "submitting-unknown",
            fields: getPickerFields(),
          });
          submissionOwnerId = user.id;
          submissionRequestId = requestId;
        } catch {
          showToast(language === "zh" ? "无法保护本次发布状态，请稍后再试。" : "Unable to protect this publication state. Try later.");
          setLoading(false);
          return;
        }
      }

      if (finalStatusTag === "help" && finalVisibility !== "public") {
        assertPublicationCurrent();
        const { data: publicationResult, error: archiveError } = await supabase.rpc(
          "make_my_archive_public",
          { p_archive_id: archiveId }
        );

        if (archiveError || publicationResult !== true) {
          showToast(getBehaviorRestrictionErrorText(archiveError, language) || copy.publish_shell_failed);
          setLoading(false);
          return;
        }

        assertPublicationCurrent();
        const { error: helpStateError } = await supabase
          .from("archives")
          .update({ help_status: "open", help_updated_at: new Date().toISOString() })
          .eq("id", archiveId)
          .eq("user_id", user.id);

        if (helpStateError) {
          showToast(copy.publish_shell_failed);
          setLoading(false);
          return;
        }

        finalVisibility = "public";
        archiveHelpStateUpdated = true;
      }

      if (finalStatusTag === "help" && !archiveHelpStateUpdated) {
        assertPublicationCurrent();
        await supabase
          .from("archives")
          .update({ help_status: "open", help_updated_at: new Date().toISOString() })
          .eq("id", archiveId)
          .eq("user_id", user.id);
      }

      if (photoGroups.length > 0) {
        for (const [groupIndex, group] of photoGroups.entries()) {
          const record = await createRecord({
            archiveId,
            userId: user.id,
            note: groupIndex === 0 ? text.trim() : "",
            recordTimeISO: group.recordTimeISO,
            visibility: finalVisibility,
            statusTag: finalStatusTag,
          });

          if (!record) continue;
          createdRecordCount += 1;

          if (stagedSinglePhoto) {
            stagedSinglePhoto = await bindRecoveryRecord(stagedSinglePhoto, record);
            const completed = await completeRecovery(stagedSinglePhoto, fraction => reportBytes(files[0], fraction));
            if (completed.photos.length) confirmPhoto(files[0]);
            uploadedPhotoCount += completed.photos.length;
            uploadedBytes += completed.photos.reduce(
              (total, photo) => total + photo.image.size + (photo.thumbnail?.size || 0), 0);
            continue;
          }

          for (const photo of group.photos) {
            const bytes = await uploadMedia(
              record.id,
              user.id,
              photo.file,
              photo.capturedAt,
              selectedQuality(photo.file, freshMembership),
            );
            uploadedBytes += bytes;
            if (bytes > 0) { uploadedPhotoCount += 1; confirmPhoto(photo.file); }
          }
        }
      } else {
        const recordTimeISO = resolveTime({
          timeMode,
          customTime,
        });

        const record = await createRecord({
          archiveId,
          userId: user.id,
          note: text.trim(),
          recordTimeISO,
          visibility: finalVisibility,
          statusTag: finalStatusTag,
        });
        if (!record) {
          setLoading(false);
          return;
        }
        createdRecordCount += 1;
      }

      if (uploadedBytes > 0) {
        await refreshStorageUsed(user.id);
      }

      let cycleEndFailed = false;
      if (
        endSelectedCycleAfterSave &&
        selectedActiveCycle &&
        cycleEndRecordTime &&
        createdRecordCount > 0
      ) {
        assertPublicationCurrent();
        const { data: endedCycle, error: cycleEndError } = await supabase
          .from("archive_cycles")
          .update({
            status: "ended",
            ended_at: toLocalDateEndIso(cycleEndRecordTime),
          })
          .eq("id", selectedActiveCycle.id)
          .eq("archive_id", archiveId)
          .eq("status", "active")
          .select("id")
          .maybeSingle();

        cycleEndFailed = Boolean(cycleEndError || !endedCycle);
        if (cycleEndError) {
          console.error("end selected archive cycle after record failed", cycleEndError);
        }
      }

      // Never discard or blindly retry a potentially partial cloud publish.
      // The original picker recovery marker is not an upload queue entry.
      if (submissionRequestId && (createdRecordCount !== (photoGroups.length || 1) ||
          uploadedPhotoCount !== files.length || cycleEndFailed)) {
        setSubmissionNeedsReview(true);
        setLoading(false);
        return;
      }
      if (submissionOwnerId && submissionRequestId) {
        clearCloudPickerResume(submissionOwnerId, archiveId, submissionRequestId);
        if (restoredUnsent.current) {
          await eraseRecovery(submissionOwnerId, archiveId, restoredUnsent.current).catch(() => undefined);
          restoredUnsent.current = null;
        }
        if (stagedSinglePhoto) {
          await eraseRecovery(submissionOwnerId, archiveId, submissionRequestId).catch(() => undefined);
        }
      }

      // Let the last acknowledgement remain legible while storage refresh runs.
      const remaining = lastConfirmedAt.current + 850 - Date.now();
      if (onTransferring && remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      assertPublicationCurrent();
      setText("");
      clearSelectedFiles();
      setCustomTime(timeMode === "custom" ? getCurrentLocalDateTimeInputValue() : "");
      setRecordVisibility(archiveIsPublic ? "public" : "private");
      setIsHelpRecord(false);
      setSelectedCycleId(undefined);
      setEndSelectedCycleAfterSave(false);

      await Promise.resolve().then(() => onRecordCreated?.()).catch((error) => console.error("Record saved; refresh failed.", error));
      if (quickCaptureId && createdRecordCount > 0) {
        await deleteQuickCapture(quickCaptureId).catch(() => undefined);
        loadedQuickCaptureIdRef.current = "";
      }
      if (cycleEndFailed) {
        showToast(terminology.endAfterSaveFailureMessage);
      }
    } catch (err) {
      console.log(err);
      if (stagedSinglePhoto) {
        await markRecoveryUnknown(stagedSinglePhoto, err).catch(() => undefined);
      }
      if (submissionRequestId) {
        setSubmissionNeedsReview(true);
      }
      showToast(t.error);
    }

    } finally {
      setLoading(false);
      publicationBusy.current = false;
      writeAttempt.current = null;
    }
  }

  useEffect(() => {
    if (!autoSubmit || autoSubmitStartedRef.current || loading || membershipLoading || contentBlocked ||
        submissionNeedsReview || authPaused || identityBlocked || membershipScope.current.revoked ||
        membershipScope.current.paused || membershipScope.current.archiveId !== archiveId ||
        (initialFiles.length > 0 && (!initialFilesLoaded.current || files.length < initialFiles.length))) return;
    autoSubmitStartedRef.current = true;
    void handleAdd();
    // This is a one-shot continuation of the global plus draft, not a retry loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit, loading, membershipLoading, contentBlocked, submissionNeedsReview, authPaused, identityBlocked,
      files.length, initialFiles.length, membership, publicationAccess?.state]);

  const cycleOptions = <>
      {(cycleEnabled ?? (sortedActiveCycles.length > 0)) ? (
        <label style={cycleSelectLabelStyle}>
          <span>{terminology.assignLabel}</span>
          <select
            value={effectiveCycleId}
            onChange={(event) => {
              setSelectedCycleId(event.target.value);
              if (!event.target.value) setEndSelectedCycleAfterSave(false);
            }}
            style={cycleSelectStyle}
          >
            {sortedActiveCycles.map((cycle) => (
              <option key={cycle.id} value={cycle.id}>
                {cycle.display_name || terminology.cycleLabel(cycle.cycle_no)} ({formatLocalCycleDate(cycle.started_at)} {terminology.startDateSuffix})
              </option>
            ))}
            <option value="">{terminology.unassignedOption}</option>
          </select>
        </label>
      ) : null}

      {selectedActiveCycle ? (
        <label style={endCycleAfterSaveStyle}>
          <input
            type="checkbox"
            checked={endSelectedCycleAfterSave}
            onChange={(event) => setEndSelectedCycleAfterSave(event.target.checked)}
          />
          {terminology.selectedEndAction}
        </label>
      ) : null}

</>;
  const recordOptions = <>
      {!publicationAccess && !hideCycleSelection && cycleOptions}
      <div style={isWebComposer ? webRecordOptionsRowStyle : mobileMode ? mobileOptionGridStyle : undefined}>
        <label style={isWebComposer ? webRecordTimeFieldStyle : mobileMode ? { ...mobileTimeFieldStyle, flexBasis: language === "zh" ? 181 : 214 } : undefined}>
          {isWebComposer ? <span style={webRecordTimeLabelStyle}>{language === "zh" ? "记录时间：" : "Record time:"}</span> : mobileMode ? <span style={mobileTimeLabelStyle}>{language === "zh" ? "记录时间" : "Record time"}</span> : null}
          <select
            value={timeMode}
            aria-label={language === "zh" ? "记录时间" : "Record time"}
            onChange={(e) => {
              setTimeMode(e.target.value);
              if (e.target.value === "custom" && !customTime) {
                setCustomTime(getCurrentLocalDateTimeInputValue());
              }
            }}
            style={isWebComposer ? webRecordTimeSelectStyle : mobileMode ? { ...mobileControlStyle, width: "auto", minWidth: 0, flex: 1, paddingInline: 4 } : { marginTop: "10px", padding: "6px" }}
          >
            <option value="exif">{language === "zh" ? "照片拍摄时间" : "Photo time"}</option>
            <option value="custom">{language === "zh" ? "自定义时间" : "Custom time"}</option>
          </select>
        </label>

        {isWebComposer ? (
          <label style={webHelpOptionStyle}>
            <input
              type="checkbox"
              checked={isHelpRecord}
              onChange={(e) => setIsHelpRecord(e.target.checked)}
              style={{ margin: 0 }}
            />
            {copy.ask_for_help}
          </label>
        ) : null}

        {archiveIsPublic ? (
          <div style={isWebComposer ? webVisibilityFieldStyle : mobileMode ? mobileFieldStyle : undefined}>
            {mobileMode && !publicationAccess ? <span style={mobileFieldLabelStyle}>{language === "zh" ? "公开范围" : "Visibility"}</span> : null}
            <SegmentedChoice
              label={language === "zh" ? "公开范围" : "Visibility"}
              value={recordVisibility}
              options={[
                { value: "private", label: language === "zh" ? "私密" : "Private" },
                { value: "public", label: language === "zh" ? "公开" : "Public" },
              ]}
              onChange={(value) => setRecordVisibility(value as RecordVisibility)}
            />
          </div>
        ) : (
          <div style={isWebComposer ? webVisibilityFieldStyle : mobileMode ? mobilePrivateNoticeStyle : { marginLeft: 8, fontSize: 12, color: "#888" }}>
            {mobileMode && !publicationAccess ? <span style={mobileFieldLabelStyle}>{language === "zh" ? "公开范围" : "Visibility"}</span> : null}
            <span>{copy.project_private}</span>
          </div>
        )}
      </div>

      {timeMode === "custom" && (
        <div style={{ marginTop: isWebComposer ? "8px" : "10px" }}>
          <input
            type="datetime-local"
            value={customTime}
            onChange={(e) => setCustomTime(e.target.value)}
            style={{ padding: "6px" }}
          />
        </div>
      )}

{!hideCycleSelection && publicationAccess && cycleOptions}</>;

  if (identityBlocked || membershipScope.current.revoked || membershipScope.current.archiveId !== archiveId ||
      (publicationAccess && membershipScope.current.ownerId && publicationAccess.ownerId !== membershipScope.current.ownerId)) return <p role="alert">{language === "zh" ? "请登录项目所属账号。" : "Sign in with the project owner account."}</p>;

  if (transferring) return <PhotoTransfer files={files} confirmed={files.map(file=>confirmedPhotos.includes(file))} progress={photoProgress} zh={language==="zh"} note={text} />;

  return (
    <div hidden={editorPaused} aria-hidden={editorPaused || undefined}
      data-cloud-editor-paused={editorPaused ? "true" : "false"}
      data-web-record-composer={isWebComposer ? "true" : undefined}
      style={{ marginBottom: "20px", display: editorPaused ? "none" : undefined }}
      onClickCapture={(event) => { if (membershipScope.current.paused || membershipScope.current.revoked || (publicationAccessRef.current && !publicationAccessRef.current.isCurrent())) { event.preventDefault(); event.stopPropagation(); } }}
      onSubmitCapture={(event) => { if (membershipScope.current.paused || membershipScope.current.revoked || (publicationAccessRef.current && !publicationAccessRef.current.isCurrent())) { event.preventDefault(); event.stopPropagation(); } }}>
      {contentBlocked && !membershipLoading && !membershipUnknown &&
        (!publicationAccess || publicationAccess.state === "allowed" || publicationAccess.state === "denied") ? (
          <InternalLink href="/membership" className="secondary-button">{t.archive.learn_cloud_membership}</InternalLink>
      ) : null}

      {mobileMode ? (
        <label style={mobileFieldStyle}>
          <span style={mobileFieldLabelStyle}>{language === "zh" ? "记录内容" : "Record"}</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={(!publicationAccess && placeholder) || (language === "zh" ? "填写记录内容（照片选填）" : "Write a note (photos optional)") }
            rows={5}
            style={mobileTextAreaStyle}
          />
        </label>
      ) : (
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={(!publicationAccess && placeholder) || (language === "zh" ? "填写记录内容（照片选填）" : "Write a note (photos optional)") }
          style={{ padding: "10px", width: "100%", boxSizing: "border-box" }}
        />
      )}

      {!publicationAccess && recordOptions}
      <div style={{ marginTop: isWebComposer ? "8px" : "10px" }}>
            <div style={isWebComposer ? webPhotoHeadingStyle : mobilePhotoHeadingStyle}>
              <strong style={{ minWidth: 0 }} title={isWebComposer ? (language === "zh" ? "照片（选填）" : "Photos (optional)") : language === "zh" ? `照片（选填，最多 ${MAX_RECORD_PHOTOS_PER_ADD} 张）` : `Up to ${MAX_RECORD_PHOTOS_PER_ADD} photos`}>{language === "zh" ? "照片（选填）" : "Photos (optional)"}</strong>
              {showQualityToggle ? <button type="button" aria-pressed={editQuality} disabled={loading || membershipLoading || !hasActivePlus(membership) || contentBlocked} onClick={() => setEditQuality(!editQuality)} style={qualityToggleStyle}><span aria-hidden="true" style={{ width: 18, height: 18, flex: "0 0 18px", boxSizing: "border-box", border: `2px solid ${editQuality ? "#008577" : "#808080"}`, borderRadius: "50%", display: "inline-grid", placeItems: "center" }}>{editQuality ? <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#008577" }} /> : null}</span><span>{isWebComposer ? (language === "zh" ? "调整照片画质" : "Adjust photo quality") : (language === "zh" ? "修改清晰度" : "Adjust clarity")}</span></button> : null}
              {!(publicationAccess && showQualityToggle) && files.length > 0 ? <span style={isWebComposer ? webPhotoCountStyle : undefined}>{files.length} {language === "zh" ? "张照片" : "photos"}</span> : null}
            </div>
        {mobileMode ? (
          <div style={isWebComposer ? webMobilePhotoSectionStyle : mobilePhotoSectionStyle}>
            <div style={isWebComposer ? webMobilePhotoActionsStyle : mobilePhotoActionsStyle}>
              <button type="button" onClick={() => cameraInputRef.current?.click()} disabled={loading || membershipLoading || contentBlocked} style={isWebComposer ? webMobilePhotoButtonStyle : mobilePhotoButtonStyle}>
                {copy.take_photo}
              </button>
              <button type="button" onClick={() => { void chooseFromGallery(); }} disabled={loading || membershipLoading || contentBlocked} style={isWebComposer ? webMobilePhotoButtonStyle : mobilePhotoButtonStyle}>
                {publicationAccess && language === "zh" ? "从相册添加" : copy.choose_photos}
              </button>
            </div>
          </div>
        ) : (
          <div style={isWebComposer ? webPhotoActionsStyle : { display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              onClick={() => { void chooseFromGallery(); }}
              disabled={loading || membershipLoading || contentBlocked}
              style={{
                ...(isWebComposer ? webPhotoButtonStyle : { padding: "10px 14px", borderRadius: 999 }),
                border: "1px solid #dfe6dc",
                background: "#fff",
                color: "#52614f",
                cursor: loading || membershipLoading || contentBlocked ? "not-allowed" : "pointer",
              }}
            >
              {publicationAccess && language === "zh" ? "从相册添加" : copy.choose_photos}
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={loading || membershipLoading || contentBlocked}
              style={{
                ...(isWebComposer ? webPhotoButtonStyle : { padding: "10px 14px", borderRadius: 999 }),
                border: "1px solid #dfe6dc",
                background: "#f7faf6",
                color: "#52614f",
                cursor: loading || membershipLoading || contentBlocked ? "not-allowed" : "pointer",
              }}
            >
              {copy.take_photo}
            </button>
          </div>
        )}

        <input
          ref={chooseInputRef}
          type="file"
          multiple
          accept="image/*"
          onChange={(e) => {
            appendFiles(Array.from(e.target.files || []));
            e.currentTarget.value = "";
          }}
          style={{ display: "none" }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            appendFiles(Array.from(e.target.files || []));
            e.currentTarget.value = "";
          }}
          style={{ display: "none" }}
        />


        {isWebComposer && hasActivePlus(membership) && editQuality && files.length > 1 && (
          <label style={webBatchQualityStyle}>{language === "zh" ? "批量设置画质 " : "Set quality for all "}
            <select style={webBatchQualitySelectStyle} value="" disabled={loading} onChange={event => {
              const quality = event.target.value as PhotoQuality;
              setQualities(new Map(files.map(file => [file, quality])));
            }}>
              <option value="" disabled>{language === "zh" ? "选择画质" : "Select quality"}</option>
              {photoQualities.map(q => <option key={q} value={q}>{photoQualityLabel(q, language)}</option>)}
            </select>
          </label>
        )}
        {filePreviews.length > 0 ? (
          <div
            style={{
              marginTop: 10,
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))",
              gap: 8,
            }}
          >
            {filePreviews.map((preview, index) => (
              <div
                key={preview.key}
                style={isWebComposer ? webPhotoPreviewStyle : { position: "relative", aspectRatio: "1 / 1" }}
              >
                <div style={isWebComposer ? webPhotoImageFrameStyle : { position: "absolute", inset: 0 }}>
                  <img
                    src={preview.url}
                    alt={preview.name || `${copy.pending_photo_alt} ${index + 1}`}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      borderRadius: 12,
                      border: "1px solid #edf1ea",
                      background: "#f4f7f2",
                      display: "block",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => removeSelectedFile(index)}
                    aria-label={copy.remove_photo}
                    style={{
                      position: "absolute",
                      top: 5,
                      right: 5,
                      width: 30,
                      height: 30,
                      borderRadius: 999,
                      border: "none",
                      background: "rgba(0,0,0,0.55)",
                      color: "#fff",
                      cursor: "pointer",
                      lineHeight: "30px",
                    }}
                  >
                    <UiIcon name="close" size={16} />
                  </button>
                </div>
                {hasActivePlus(membership) && editQuality && (
                  <select aria-label={preview.name + (language === "zh" ? " 画质" : " quality")}
                    style={isWebComposer ? webPhotoQualitySelectStyle : { position: "absolute", bottom: 0, width: "100%" }}
                    disabled={loading} value={selectedQuality(files[index], membership)}
                    onChange={event => {
                      const quality = event.target.value as PhotoQuality;
                      setQualities(previous => new Map(previous).set(files[index], quality));
                    }}>
                    {photoQualities.map(q => <option key={q} value={q}>{(isWebComposer || publicationAccess ? shortPhotoQualityLabel : photoQualityLabel)(q, language)}</option>)}
                  </select>
                )}
              </div>
            ))}
          </div>
        ) : null}

      </div>


      {files.length > 1 && (
        <label style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type="checkbox"
            checked={splitByDate}
            onChange={(e) => setSplitByDate(e.target.checked)}
          />
          <span>{language === "zh" ? "按日期分开生成多条记录" : "Create separate records by date"}</span>
        </label>
      )}

      {publicationAccess && recordOptions}
      {restoreNotice ? <p role="status" style={{ marginTop: 12, color: "#805d26", lineHeight: 1.6 }}>
        {restoreNotice}
      </p> : null}

      {submissionNeedsReview && !loading ? <p role="alert">{language === "zh" ? "这条记录暂时无法再次提交。" : "This record cannot be submitted again right now."}</p> : null}

      <div style={publicationAccess && onCancel ? { display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginTop:12 } : {display:"contents"}}>
      {onCancel && <button type="button" className="secondary-button" onClick={onCancel} disabled={loading}>{t.cancel}</button>}
      <button
        onClick={() => void handleAdd()}
        disabled={loading || membershipLoading || contentBlocked || uploadWouldExceedStorage || submissionNeedsReview}
        style={{
          marginTop: publicationAccess && onCancel ? 0 : isWebComposer ? "8px" : "12px",
          minHeight: isWebComposer ? 40 : 44,
          padding: isWebComposer ? "8px 14px" : "10px 16px",
          borderRadius: publicationAccess && onCancel ? 999 : isWebComposer ? 10 : 12,
          border: "1px solid #4f7b45",
          background: "#4f7b45",
          color: "#fff",
          fontSize: 14,
          fontWeight: 600,
          opacity: loading || membershipLoading || contentBlocked || uploadWouldExceedStorage || submissionNeedsReview ? 0.55 : 1,
          cursor:
            loading || membershipLoading || contentBlocked || uploadWouldExceedStorage || submissionNeedsReview
              ? "not-allowed"
              : "pointer",
        }}
      >
        {loading ? t.submitting : onCancel ? (language === "zh" ? "确认" : "Confirm") : t.submit}
      </button>
      </div>
      <ConfirmDialog
        open={helpConfirmationCurrent}
        title={language === "zh" ? "公开求助" : "Publish help request"}
        message={copy.help_public_confirm}
        onClose={() => setHelpConfirmation(null)}
        onConfirm={() => { if (helpConfirmationCurrent) void handleAdd(true); }}
      />
    </div>
  );
}

const mobileFieldStyle: CSSProperties = {
  display: "grid",
  gap: 5,
  marginTop: 10,
};

const mobileFieldLabelStyle: CSSProperties = {
  color: "#344633",
  fontSize: 14,
  fontWeight: 600,
};

const mobileTimeFieldStyle: CSSProperties = {
  flexGrow: 1,
  display: "flex",
  alignItems: "center",
  gap: 8,
  minWidth: 0,
  marginTop: 10,
};

const mobileTimeLabelStyle: CSSProperties = {
  ...mobileFieldLabelStyle,
  flex: "0 0 auto",
  whiteSpace: "nowrap",
};

const qualityToggleStyle: CSSProperties = { display: "inline-flex", alignItems: "center", flexShrink: 0, gap: 5, padding: "2px 0", border: 0, background: "transparent", color: "#40583d", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" };

const mobileTextAreaStyle: CSSProperties = {
  width: "100%",
  minHeight: 110,
  resize: "vertical",
  boxSizing: "border-box",
  border: "1px solid #ccd5c8",
  borderRadius: 12,
  background: "#fff",
  padding: "10px 11px",
  color: "#263426",
  fontSize: 15,
  lineHeight: 1.55,
};

const mobileOptionGridStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  columnGap: 6,
  alignItems: "center",
};

const mobileControlStyle: CSSProperties = {
  width: "100%",
  minHeight: 44,
  boxSizing: "border-box",
  border: "1px solid #d4ddd0",
  borderRadius: 12,
  background: "#fff",
  padding: "8px 10px",
  color: "#344633",
  fontSize: 14,
};

const mobilePrivateNoticeStyle: CSSProperties = {
  display: "grid",
  alignContent: "start",
  gap: 7,
  marginTop: 14,
  color: "#758071",
  fontSize: 13,
};

const mobilePhotoSectionStyle: CSSProperties = {
  display: "grid",
  gap: 10,
  marginTop: 4,
};

const mobilePhotoHeadingStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  color: "#344633",
  fontSize: 14,
};

const mobilePhotoActionsStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 10,
};

const mobilePhotoButtonStyle: CSSProperties = {
  minHeight: 44,
  border: "1px solid #d6dfd2",
  borderRadius: 999,
  background: "#fff",
  color: "#356033",
  fontSize: 14,
  fontWeight: 600,
};

const webRecordOptionsRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  flexWrap: "wrap",
  gap: "8px 12px",
  marginTop: 10,
};
const webRecordTimeFieldStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  minWidth: 0,
  flex: "0 0 auto",
  whiteSpace: "nowrap",
};
const webRecordTimeLabelStyle: CSSProperties = {
  flex: "0 0 auto",
  whiteSpace: "nowrap",
  color: "#52614f",
  fontSize: 14,
};
const webHelpOptionStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  margin: 0,
  color: "#555",
  fontSize: 13,
  whiteSpace: "nowrap",
};
const webRecordTimeSelectStyle: CSSProperties = {
  minHeight: 40,
  padding: "7px 10px",
  border: "1px solid #d4ddd0",
  borderRadius: 9,
  background: "#fff",
  color: "#344633",
  fontSize: 14,
};
const webVisibilityFieldStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flex: "0 0 auto",
  width: "fit-content",
  maxWidth: "100%",
};
const webPhotoHeadingStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  flexWrap: "wrap",
  gap: "6px 12px",
  color: "#344633",
  fontSize: 14,
};
const webPhotoCountStyle: CSSProperties = {
  marginLeft: "auto",
  color: "#758071",
  fontSize: 13,
  whiteSpace: "nowrap",
};
const webPhotoActionsStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  marginTop: 6,
};

const webPhotoPreviewStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  width: "100%",
  minWidth: 0,
};
const webPhotoImageFrameStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  aspectRatio: "1 / 1",
  overflow: "hidden",
  borderRadius: 12,
};
const webPhotoQualitySelectStyle: CSSProperties = {
  width: "100%",
  minWidth: 0,
  minHeight: 32,
  boxSizing: "border-box",
  padding: "4px 6px",
  border: "1px solid #d4ddd0",
  borderRadius: 8,
  background: "#fff",
  color: "#344633",
  fontSize: 13,
};
const webPhotoButtonStyle: CSSProperties = {
  minHeight: 40,
  padding: "8px 12px",
  borderRadius: 999,
  fontSize: 14,
};
const webMobilePhotoSectionStyle: CSSProperties = {
  display: "grid",
  gap: 8,
  marginTop: 2,
};
const webMobilePhotoActionsStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 8,
};
const webMobilePhotoButtonStyle: CSSProperties = {
  minHeight: 40,
  border: "1px solid #d6dfd2",
  borderRadius: 999,
  background: "#fff",
  color: "#356033",
  fontSize: 13,
  fontWeight: 600,
};
const webBatchQualityStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 8,
  marginTop: 8,
  color: "#52614f",
  fontSize: 13,
};
const webBatchQualitySelectStyle: CSSProperties = {
  minHeight: 34,
  padding: "5px 8px",
  border: "1px solid #d4ddd0",
  borderRadius: 8,
  background: "#fff",
  color: "#344633",
  fontSize: 13,
};

const cycleSelectLabelStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 8,
  marginTop: 10,
  color: "#5b6b58",
  fontSize: 13,
} as const;

const cycleSelectStyle = {
  minWidth: 150,
  maxWidth: "100%",
  padding: "6px 8px",
  border: "1px solid #dfe6dc",
  borderRadius: 8,
  background: "#fff",
  color: "#3f513d",
} as const;

const endCycleAfterSaveStyle = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginTop: 8,
  color: "#5b6b58",
  fontSize: 13,
} as const;
