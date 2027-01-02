"use client";
import { HelpMark, useWeb } from "@/components/ui/WebCards";
import { defaultPhotoQuality, photoQualities, shortPhotoQualityLabel, type PhotoQuality } from "@/lib/record-photo-quality";
import { localDateTimeInputToIso, toLocalDateTimeInputValue } from "@/lib/date-time";

import { useEffect, useRef, useState, type RefObject } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import DeleteRecordButton from "@/app/archive/[id]/DeleteRecordButton";
import PhotoTransfer, { photoUploadLabel } from "@/components/mobile/PhotoTransfer";
import EditRecord from "@/components/EditRecord";
import TagList from "@/components/TagList";
import ArchiveCommentsSection from "@/components/archive-detail/ArchiveCommentsSection";
import ArchiveRecordCardShell from "@/components/archive-detail/ArchiveRecordCardShell";
import ArchiveStatusBadge from "@/components/archive-detail/ArchiveStatusBadge";
import { showToast } from "@/components/Toast";
import { RecordReview } from "@/components/ui/Moderation";
import { supabase } from "@/lib/supabase";
import {
  RECORD_TAG_OPTIONS,
  buildMediaList,
  formatDateTime,
  getDayNumber,
  smallActionButtonStyle,
} from "@/lib/archive-detail-utils";
import type {
  ArchiveDetailArchive,
  ArchiveMode,
  RecordItem,
} from "@/lib/archive-detail-types";
import GuardedRecordImage from "./GuardedRecordImage";
import UiIcon from "@/components/ui/UiIcon";
import type { MediaItem } from "@/lib/domain-types";
import { getBehaviorTagLabel } from "@/lib/tag-labels";
import { getArchiveCycleTerminology } from "@/lib/archive-cycle-terminology";
import { useLanguage } from "@/lib/i18n/useLanguage";

type ArchiveRecordCardProps = {
  archive: ArchiveDetailArchive;
  item: RecordItem;
  index: number;
  mode: ArchiveMode;
  variant?: "cloud" | "local";
  /** Display only: pending cloud records retain the existing local data adapter. */
  localStatusLabel?: string;
  /** Hide the device-only badge when a record belongs to a cloud cache or pending cloud project. */
  showLocalStatus?: boolean;
  cloudWritable?: boolean;
  cloudRecordEditable?: boolean;
  cloudMarketForwardAllowed?: boolean;
  startTime?: string | null;
  latestProgressLabel?: string;
  isHighlighted: boolean;
  sameTagLinks: Array<{ tag: string; count: number; href: string }>;
  linkTagsOnMobile?: boolean;
  /** Enables Android-app-only record detail actions; omitted by the website. */
  androidAppMode?: boolean;
  androidEditPanel?: boolean;
  plusPhotos?: boolean;
  onOpenLightbox: (media: MediaItem[], index: number, record: RecordItem) => void;
  onDeleteMedia: (recordId: string, mediaId: string) => Promise<void>;
  onReplaceMedia?: (
    recordId: string,
    mediaId: string,
    files: File[],
  ) => Promise<void>;
  onVisibilityChange: (
    recordId: string,
    nextVisibility: string,
  ) => Promise<void>;
  onSetHelpStatus: (
    recordId: string,
    nextStatus: "help" | "resolved" | null,
  ) => Promise<void>;
  onRemoveTag: (recordId: string, tag: string) => void;
  onAddTag: (recordId: string, tag: string) => Promise<void>;
  onAddMedia?: (recordId: string, files: File[], options?: {
    confirmed?: (count:number, id:string)=>void;
    progress?: (completed: number) => void;
    successMessage?: string | null;
    emptyMessage?: string | null;
    quality?: PhotoQuality;
    qualities?: PhotoQuality[];
  }) => Promise<unknown>;
  onNoteSaved?: (recordId: string, nextText: string) => void | Promise<void>;
  onRecordUpdated?: (
    recordId: string,
    patch: Partial<RecordItem>,
  ) => void | Promise<void>;
  currentUserId?: string | null;
  onCommentCountChange?: (recordId: string, count: number) => void;
  onRecordDeleted?: (recordId: string) => void;
  cycleOptions?: Array<{ id: string; label: string }>;
  onCycleChange?: (recordId: string, cycleId: string | null) => void | Promise<void>;
  isMobileViewport?: boolean;
  canOpenMediaLightbox?: boolean;
  pendingActions?: Array<{ label: string; onClick: () => void; disabled?: boolean; danger?: boolean }>;
  imageTransfer?: {imageId?:string;imageFraction?:number;confirmedImageIds?:readonly string[]};
  pendingUploadSlot?: React.ReactNode;
};

export default function ArchiveRecordCard({
  archive,
  item,
  index,
  mode,
  variant = "cloud",
  localStatusLabel,
  showLocalStatus = true,
  cloudWritable = true,
  cloudRecordEditable = cloudWritable,
  cloudMarketForwardAllowed = false,
  startTime,
  latestProgressLabel,
  isHighlighted,
  sameTagLinks,
  linkTagsOnMobile = false,
  androidAppMode = false,
  androidEditPanel = androidAppMode,
  plusPhotos = false,
  onOpenLightbox,
  onDeleteMedia,
  onReplaceMedia,
  onVisibilityChange,
  onSetHelpStatus,
  onRemoveTag,
  onAddTag,
  onAddMedia,
  onNoteSaved,
  onRecordUpdated,
  currentUserId,
  onCommentCountChange,
  onRecordDeleted,
  cycleOptions = [],
  onCycleChange,
  isMobileViewport = false,
  canOpenMediaLightbox = true,
  pendingActions,
  imageTransfer,
  pendingUploadSlot,
}: ArchiveRecordCardProps) {
  const { language, t } = useLanguage();
  const copy = t.record;
  const web = useWeb();
  const isLocalMode = variant === "local";
  const canEditRecord =
    mode === "owner" && (isLocalMode || cloudRecordEditable);
  const canUploadOrHelp = mode === "owner" && !isLocalMode && cloudWritable;
  const canForwardToMarket = mode === "owner" && !isLocalMode && cloudMarketForwardAllowed;
  const cycleTerminology = getArchiveCycleTerminology(archive.category, language);
  const mediaList = buildMediaList(item.media, archive.title || t.archive.categories.fallback_label);
  const isPlantArchive = archive.category === "plant";
  const isHelpRecord = item.status_tag === "help";
  const isResolvedRecord = item.status_tag === "resolved";
  const [editQuality, setEditQuality] = useState<PhotoQuality>(() =>
    web && plusPhotos && currentUserId ? defaultPhotoQuality(currentUserId) : "standard");
  const [addingMedia, setAddingMedia] = useState(false);
  const [previewFiles, setPreviewFiles] = useState<File[]>([]);
  const [recentImages,setRecentImages] = useState<string[]>([]);
  useEffect(() => {
    if (addingMedia || !recentImages.length) return;
    const timer = window.setTimeout(()=>setRecentImages([]),1200);
    return () => window.clearTimeout(timer);
  },[addingMedia,recentImages]);
  const [confirmedCount, setConfirmedCount] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [failedUpload, setFailedUpload] = useState(false);
  const [savingWithPhotos, setSavingWithPhotos] = useState(false);
  const [batchFull, setBatchFull] = useState(false);
  const progressSlot = previewFiles.length ? (
    failedUpload ? <div role="alert">
      {language === "zh" ? "上传未完成，请核对已上传照片" : "Check uploaded photos before retrying"}
      <button type="button" onClick={() => setPreviewFiles([])}>{language === "zh" ? "关闭" : "Close"}</button>
    </div> : <>
      <PhotoTransfer confirmed={previewFiles.map((_,i)=>addingMedia && i<confirmedCount)} files={previewFiles} zh={language==="zh"}
        remove={!addingMedia && !savingWithPhotos ? index=>{setBatchFull(false);setPreviewFiles(files=>files.filter((_,i)=>i!==index));} : undefined}
        progress={savingWithPhotos ? [] : addingMedia ? previewFiles.map((_,i)=>Math.min(1,Math.max(0,completed-i))) : undefined}/>
      {batchFull && <small role="alert">{language==="zh"?"每次最多添加 10 张，请重新选择。":"Select up to 10 photos."}</small>}
    </>
  ) : batchFull ? <small role="alert">{language==="zh"?"每次最多添加 10 张，请重新选择。":"Select up to 10 photos."}</small> : null;
  const [addPhotosOpen, setAddPhotosOpen] = useState(false);
  const [replacingMedia, setReplacingMedia] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const recordMenuRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen || !(androidAppMode || isLocalMode)) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !recordMenuRoot.current?.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [menuOpen, androidAppMode, isLocalMode]);
  const [tagEditorOpen, setTagEditorOpen] = useState(false);
  const [editPanelOpen, setEditPanelOpen] = useState(false);
  const [cycleSaving, setCycleSaving] = useState(false);
  const [replaceMediaId, setReplaceMediaId] = useState<string | null>(null);
  const chooseInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const statusBadge = isHelpRecord
    ? { label: copy.help_in_progress, kind: "help" as const }
    : isResolvedRecord
      ? { label: copy.resolved, kind: "resolved" as const }
      : null;

  async function handleAddMediaFiles(fileList: FileList | null) {
    const nextFiles = Array.from(fileList || []);
    if (!canUploadOrHelp || !nextFiles.length || !onAddMedia || addingMedia) return;

    if (androidAppMode && !web) {
      if (!editPanelOpen || savingWithPhotos) return;
      if (chooseInputRef.current) chooseInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (nextFiles.length + previewFiles.length > 10) { setBatchFull(true); return; }
      setBatchFull(false);
      setPreviewFiles(previous=>[...previous,...nextFiles]);
      return;
    }
    await commitPhotos(nextFiles);
  }

  async function commitPhotos(nextFiles: File[]) {
    if (!canUploadOrHelp || !onAddMedia || addingMedia || !nextFiles.length) return;
    setAddingMedia(true);
    try {
      if (androidAppMode && !web) {
        setConfirmedCount(0);
        setCompleted(0);
        setFailedUpload(false);
        setPreviewFiles(nextFiles.slice(0, 10));
        try {
          await onAddMedia(item.id, nextFiles, {
            quality: plusPhotos && editPanelOpen ? editQuality : undefined,
            progress: setCompleted,
            confirmed: (count, id) => {
              setConfirmedCount(count);
              setRecentImages(previous => [...previous,id]);
            },
          });
          setPreviewFiles([]);
        } catch { setFailedUpload(true); }
      } else if (plusPhotos && (web || (androidEditPanel && editPanelOpen))) {
        await onAddMedia(item.id, nextFiles, { quality: editQuality });
      } else {
        await onAddMedia(item.id, nextFiles);
      }
    } finally {
      setAddingMedia(false);
      if (chooseInputRef.current) chooseInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
    }
  }

  async function saveRecordPatch(patch: Partial<RecordItem>) {
    if (!canEditRecord) return;
    if (isLocalMode) {
      await onRecordUpdated?.(item.id, patch);
      if (typeof patch.note === "string") {
        await onNoteSaved?.(item.id, patch.note);
      }
      return;
    }

    if (typeof patch.note === "string" && !(androidAppMode && onRecordUpdated)) {
      onNoteSaved?.(item.id, patch.note);
    }
    onRecordUpdated?.(item.id, patch);
  }

  async function handleReplaceMediaFiles(fileList: FileList | null) {
    const nextFiles = Array.from(fileList || []).slice(0, 1);
    if (
      !canUploadOrHelp ||
      !nextFiles.length ||
      !replaceMediaId ||
      !onReplaceMedia ||
      replacingMedia
    ) {
      if (replaceInputRef.current) replaceInputRef.current.value = "";
      return;
    }

    setReplacingMedia(true);
    try {
      await onReplaceMedia(item.id, replaceMediaId, nextFiles);
    } finally {
      setReplacingMedia(false);
      setReplaceMediaId(null);
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  }

  async function handleCycleChange(nextCycleId: string) {
    if (!canEditRecord || !onCycleChange || cycleSaving) return;
    setCycleSaving(true);
    try {
      await onCycleChange(item.id, nextCycleId || null);
    } finally {
      setCycleSaving(false);
    }
  }

  const recordMetaText =
    archive && startTime ? (
      <>
        {index === 0 ? `${latestProgressLabel ?? copy.latest_progress} · ` : ""}
        {cycleOptions.length > 0 && `${cycleOptions.find(cycle => cycle.id === item.cycle_id)?.label || cycleTerminology.unassignedOption} · `}
        {copy.day_prefix} {getDayNumber(startTime, item.record_time)}
        {copy.day_suffix ? ` ${copy.day_suffix}` : ""} ·{" "}
        {formatDateTime(item.record_time)}
      </>
    ) : null;
  const recordTone = isHelpRecord
    ? "help"
    : isResolvedRecord
      ? "resolved"
      : isHighlighted
        ? "highlighted"
        : "default";

  const webStatus = (
    <span className="web-record-state">
      {mode !== "viewer" && <span>{!archive.is_public || item.visibility === "private"
        ? (language === "zh" ? "私密" : "Private") : (language === "zh" ? "公开" : "Public")}</span>}
      {statusBadge && <span style={mobileRecordInlineStatusStyle(statusBadge.kind)}>{statusBadge.label}</span>}
    </span>
  );
  const webRecordLayout = web && !androidAppMode && !isLocalMode;
  const addPhotosAction = !androidAppMode && canUploadOrHelp && onAddMedia ? (
    <button type="button" onClick={() => setAddPhotosOpen(true)} style={webAddPhotosButtonStyle}>
      {copy.add_photos}
    </button>
  ) : null;
  const addPhotosGridAction = webRecordLayout && canUploadOrHelp && onAddMedia ? (
    <button
      type="button"
      className="web-record-media-add-button"
      onClick={() => setAddPhotosOpen(true)}
      aria-label={copy.add_photos}
    >
      <span className="web-record-media-add-plus" aria-hidden="true">+</span>
      <span>{copy.add_photos}</span>
    </button>
  ) : null;

  const recordMoreMenu = mode === "owner" || pendingActions ? (
                <div ref={recordMenuRoot} style={{ position: "relative", flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen((value) => !value);
                    }}
                    aria-label={copy.more_actions}
                    data-app-more aria-expanded={menuOpen} style={mobileRecordMoreButtonStyle}
                  >
                    <UiIcon name="more" size={16} strokeWidth={2.1} />
                  </button>

                  {menuOpen && pendingActions ? <div data-ls-dropdown="record" style={mobileRecordMenuStyle}>
                    {pendingActions.map(action => <button key={action.label} type="button" disabled={action.disabled}
                      style={action.danger ? mobileRecordMenuDangerItemStyle : mobileRecordMenuItemStyle}
                      onClick={() => { setMenuOpen(false); action.onClick(); }}>{action.label}</button>)}
                  </div> : null}
                  {menuOpen && isLocalMode && !pendingActions ? (
                    <MobileRecordLocalMenu
                      onEdit={() => {
                        setMenuOpen(false);
                        if (!addingMedia) { setFailedUpload(false); setPreviewFiles([]); setBatchFull(false); setEditPanelOpen(true); }
                      }}
                      onDelete={() => {
                        setMenuOpen(false);
                        onRecordDeleted?.(item.id);
                      }}
                    />
                  ) : null}

                  {menuOpen && !isLocalMode && !pendingActions && androidAppMode ? (
                    <MobileRecordMoreMenu
                      archive={archive}
                      item={item}
                      readOnly={!canEditRecord}
                      canUploadOrHelp={canUploadOrHelp}
                      canForwardToMarket={canForwardToMarket}
                      onSetHelpStatus={async (nextStatus) => {
                        await onSetHelpStatus(item.id, nextStatus);
                        setMenuOpen(false);
                      }}
                      onSetVisibility={async (value) => { await onVisibilityChange(item.id, value); setMenuOpen(false); }}
                      cycleOptions={cycleOptions}
                      cycleId={item.cycle_id}
                      cycleAdjustLabel={cycleTerminology.adjustLabel}
                      cycleUnassignedOption={cycleTerminology.unassignedOption}
                      cycleSaving={cycleSaving}
                      onCycleChange={async (nextCycleId) => {
                        await handleCycleChange(nextCycleId);
                        setMenuOpen(false);
                      }}
                      onEdit={() => {
                        setMenuOpen(false);
                        setEditQuality(plusPhotos && currentUserId ? defaultPhotoQuality(currentUserId) : "standard");
                        if (!addingMedia) { setFailedUpload(false); setPreviewFiles([]); setBatchFull(false); setEditPanelOpen(true); }
                      }}
                      onRecordDeleted={onRecordDeleted}
                    />
                  ) : null}
                  {menuOpen && !isLocalMode && !pendingActions && !androidAppMode ? (
                    <MobileRecordWebMenu
                      archive={archive}
                      item={item}
                      canUploadOrHelp={canUploadOrHelp}
                      canForwardToMarket={canForwardToMarket}
                      onSetHelpStatus={async (nextStatus) => {
                        await onSetHelpStatus(item.id, nextStatus);
                        setMenuOpen(false);
                      }}
                      onSetVisibility={async (nextVisibility) => {
                        await onVisibilityChange(item.id, nextVisibility);
                        setMenuOpen(false);
                      }}
                      onRecordDeleted={onRecordDeleted}
                    />
                  ) : null}
                </div>
              ) : null;

  return (
    <ArchiveRecordCardShell
      id={`record-${item.id}`}
      mobileMode={isMobileViewport}
      latest={index === 0}
      metaText={recordMetaText}
      tone={recordTone}
      statusSlot={
        !isMobileViewport && !web && statusBadge ? (
          <ArchiveStatusBadge kind={statusBadge.kind}>
            {statusBadge.label}
          </ArchiveStatusBadge>
        ) : null
      }
    >
        {isMobileViewport ? (
          <>
            {canUploadOrHelp ? (
              <MobileRecordFileInputs
                chooseInputRef={chooseInputRef}
                cameraInputRef={cameraInputRef}
                replaceInputRef={replaceInputRef}
                onAddMediaFiles={handleAddMediaFiles}
                onReplaceMediaFiles={handleReplaceMediaFiles}
              />
            ) : null}

            {(mediaList.length > 0 || (webRecordLayout && addPhotosGridAction)) ? (
              <MobileRecordMediaGrid imageTransfer={imageTransfer ?? (recentImages.length ? {confirmedImageIds:recentImages} : undefined)}
                mediaList={mediaList}
                mediaItems={item.media || []}
                canOpen={canOpenMediaLightbox}
                onOpen={(mediaIndex) =>
                  onOpenLightbox(item.media || [], mediaIndex, item)
                }
                webLayout={webRecordLayout}
                addPhotosAction={webRecordLayout ? addPhotosGridAction : undefined}
              />
            ) : null}

            {(!editPanelOpen || savingWithPhotos) && progressSlot}
            <div style={isLocalMode || webRecordLayout ? mobileRecordTextMenuRowStyle : { marginTop: 2 }}>
              <div style={mobileRecordTextWrapStyle}>
                <EditRecord confirmEdit={androidEditPanel && !web}
                  key={`${item.id}-${mode}-mobile`}
                  id={item.id}
                  initialText={item.note || ""}
                  readOnly={!canEditRecord}
                  compact
                  placeholder={copy.add_text}
                  onSaveOverride={
                    isLocalMode
                      ? async (nextText) =>
                          saveRecordPatch({ note: nextText })
                      : undefined
                  }
                  onSaved={
                    isLocalMode
                      ? undefined
                      : (nextText) => onNoteSaved?.(item.id, nextText)
                  }
                />
              </div>
              {isLocalMode || webRecordLayout ? recordMoreMenu : null}
            </div>
            {pendingUploadSlot}

            {!androidAppMode && canEditRecord && cycleOptions.length > 0 && onCycleChange ? (
              <RecordCycleSelector
                value={item.cycle_id || ""}
                options={cycleOptions}
                adjustLabel={cycleTerminology.adjustLabel}
                unassignedOption={cycleTerminology.unassignedOption}
                disabled={cycleSaving}
                onChange={handleCycleChange}
              />
            ) : null}

            {isLocalMode ? (
              showLocalStatus ? <MobileLocalRecordMetaRow statusLabel={localStatusLabel} /> : null
            ) : (
              <>
                {androidAppMode ? (
                  <>
                    <MobileRecordMetaRow
                      item={item}
                      isPlantArchive={isPlantArchive}
                      canEdit={canEditRecord}
                      tagEditorOpen={tagEditorOpen}
                      tagLinks={linkTagsOnMobile ? sameTagLinks : undefined}
                      onToggleTagEditor={() => setTagEditorOpen((value) => !value)}
                      onRemoveTag={onRemoveTag}
                      onAddTag={async (newTag) => {
                        await onAddTag(item.id, newTag);
                        setTagEditorOpen(false);
                      }}
                    />
                    {sameTagLinks.length > 0 ? (
                      <MobileSameTagLinks sameTagLinks={sameTagLinks} />
                    ) : null}
                  </>
                ) : (
                  <MobileRecordWebMetaRow
                    item={item}
                    archive={archive}
                    isPlantArchive={isPlantArchive}
                    statusBadge={statusBadge}
                    canEdit={canEditRecord}
                    canChangeHelp={canUploadOrHelp}
                    addPhotosAction={webRecordLayout ? null : addPhotosAction}
                    tagEditorOpen={tagEditorOpen}
                    onToggleTagEditor={() => setTagEditorOpen((value) => !value)}
                    onRemoveTag={onRemoveTag}
                    onAddTag={async (newTag) => {
                      await onAddTag(item.id, newTag);
                      setTagEditorOpen(false);
                    }}
                    onSetHelpStatus={async (nextStatus) => {
                      await onSetHelpStatus(item.id, nextStatus);
                    }}
                  />
                )}
                {web && sameTagLinks.length > 0 && <MobileSameTagLinks sameTagLinks={sameTagLinks} />}


                <ArchiveCommentsSection
                  recordId={item.id}
                  recordOwnerId={archive.user_id}
                  recordStatusTag={item.status_tag}
                  currentUserId={currentUserId}
                  initialCommentCount={item.comment_count}
                  showStatusHint={false}
                  compactMobile
                  androidDetail={androidAppMode}
                  hideWriteCommentAction={webRecordLayout}
                  showCommentInputTrigger={webRecordLayout}
                  autoOpenComposerOnExpand={webRecordLayout ? false : undefined}
                  trailingAction={androidAppMode ? (<>
                    {mode !== "viewer" && <span style={mobileRecordVisibilityTextStyle}>
                      {archive.is_public && item.visibility !== "private"
                        ? (language === "zh" ? "公开" : "Public") : (language === "zh" ? "私密" : "Private")}
                    </span>}
                    {statusBadge && (
                    <span style={{ ...mobileRecordInlineStatusStyle(statusBadge.kind), fontSize: 13, whiteSpace: "nowrap" }}>
                      {statusBadge.label}
                    </span>)}
                    {web && mode === "viewer" && archive.status === "ended" && <span style={mobileRecordVisibilityTextStyle}>{language === "zh" ? "已结束" : "Ended"}</span>}
                    {mode === "viewer" && <RecordReview id={item.id} />}
                    {recordMoreMenu}
                  </>) : webRecordLayout ? webStatus : <>{webStatus}{recordMoreMenu}</>}
                  onCommentCountChange={(count) =>
                    onCommentCountChange?.(item.id, count)
                  }
                />
              </>
            )}

            {editPanelOpen && canEditRecord ? (
              <MobileRecordEditPanel
                androidEditPanel={androidEditPanel}
                quality={plusPhotos ? editQuality : undefined}
                onQualityChange={setEditQuality}
                item={item}
                onCamera={androidAppMode && !isLocalMode && canUploadOrHelp || web && canUploadOrHelp ? () => cameraInputRef.current?.click() : undefined}
                onAlbum={androidAppMode && !isLocalMode && canUploadOrHelp || web && canUploadOrHelp ? () => chooseInputRef.current?.click() : undefined}
                onSavingPhotos={androidAppMode && !web && previewFiles.length ? setSavingWithPhotos : undefined}
                progressSlot={savingWithPhotos ? null : progressSlot}
                addingMedia={addingMedia}
                onClose={() => { setPreviewFiles([]); setBatchFull(false); setEditPanelOpen(false); }}
                onSaved={(patch) => {
                  if (!isLocalMode && !(androidAppMode && patch.note === (item.note || ""))) {
                    void saveRecordPatch(patch);
                  }
                  setEditPanelOpen(false);
                  setBatchFull(false);
                  if (androidAppMode && !web && !isLocalMode) void commitPhotos(previewFiles);
                }}
                onRecordDeleted={onRecordDeleted}
                onSaveOverride={
                  isLocalMode
                    ? async (patch) => saveRecordPatch(patch)
                    : undefined
                }
                onDeleteRequest={
                  isLocalMode ? () => onRecordDeleted?.(item.id) : undefined
                }
              />
            ) : null}
          </>
        ) : webRecordLayout ? (
          <>
            {(mediaList.length > 0 || addPhotosGridAction) ? (
              <DesktopRecordMediaGrid
                mediaList={mediaList}
                mediaItems={item.media || []}
                mode={mode}
                canDeleteMedia={mode === "owner"}
                recordId={item.id}
                canOpen={canOpenMediaLightbox}
                onOpen={(mediaIndex) =>
                  onOpenLightbox(item.media || [], mediaIndex, item)
                }
                onDeleteMedia={onDeleteMedia}
                webLayout
                addPhotosAction={addPhotosGridAction}
              />
            ) : null}

            <div className="web-record-note-row">
              <div className="web-record-note">
                <EditRecord
                  key={`${item.id}-${mode}`}
                  id={item.id}
                  initialText={item.note || ""}
                  readOnly={!canEditRecord}
                  onSaveOverride={
                    isLocalMode
                      ? async (nextText) => saveRecordPatch({ note: nextText })
                      : undefined
                  }
                  onSaved={
                    isLocalMode
                      ? undefined
                      : (nextText) => onNoteSaved?.(item.id, nextText)
                  }
                />
              </div>
              {mode === "owner" ? (
                <DesktopAndMobileRecordActions
                  archive={archive}
                  item={item}
                  readOnly={!canUploadOrHelp}
                  canForwardToMarket={canForwardToMarket}
                  isMobileViewport={isMobileViewport}
                  onSetHelpStatus={onSetHelpStatus}
                  onVisibilityChange={onVisibilityChange}
                  onRecordDeleted={onRecordDeleted}
                />
              ) : null}
            </div>

            {canEditRecord && cycleOptions.length > 0 && onCycleChange ? (
              <RecordCycleSelector
                value={item.cycle_id || ""}
                options={cycleOptions}
                adjustLabel={cycleTerminology.adjustLabel}
                unassignedOption={cycleTerminology.unassignedOption}
                disabled={cycleSaving}
                onChange={handleCycleChange}
              />
            ) : null}

            {isPlantArchive ? (
              <DesktopRecordTags
                item={item}
                mode={canEditRecord ? "owner" : "viewer"}
                onRemoveTag={onRemoveTag}
                onAddTag={onAddTag}
              />
            ) : null}

            {!isLocalMode && sameTagLinks.length > 0 ? (
              <DesktopSameTagLinks sameTagLinks={sameTagLinks} />
            ) : null}

            <ArchiveCommentsSection
              recordId={item.id}
              recordOwnerId={archive.user_id}
              recordStatusTag={item.status_tag}
              currentUserId={currentUserId}
              initialCommentCount={item.comment_count}
              showStatusHint={false}
              hideWriteCommentAction
              showCommentInputTrigger
              autoOpenComposerOnExpand={false}
              trailingAction={webStatus}
              onCommentCountChange={(count) =>
                onCommentCountChange?.(item.id, count)
              }
            />
          </>
        ) : (
          <>
            <div style={{ marginBottom: 8 }}>
              <EditRecord
                key={`${item.id}-${mode}`}
                id={item.id}
                initialText={item.note || ""}
                readOnly={!canEditRecord}
                onSaveOverride={
                  isLocalMode
                    ? async (nextText) => saveRecordPatch({ note: nextText })
                    : undefined
                }
                onSaved={
                  isLocalMode
                    ? undefined
                    : (nextText) => onNoteSaved?.(item.id, nextText)
                }
              />
            </div>

            {mediaList.length > 0 ? (
              <DesktopRecordMediaGrid
                mediaList={mediaList}
                mediaItems={item.media || []}
                mode={mode}
                canDeleteMedia={!isLocalMode && mode === "owner"}
                recordId={item.id}
                canOpen={canOpenMediaLightbox}
                onOpen={(mediaIndex) =>
                  onOpenLightbox(item.media || [], mediaIndex, item)
                }
                onDeleteMedia={onDeleteMedia}
              />
            ) : null}

            {canEditRecord && cycleOptions.length > 0 && onCycleChange ? (
              <RecordCycleSelector
                value={item.cycle_id || ""}
                options={cycleOptions}
                adjustLabel={cycleTerminology.adjustLabel}
                unassignedOption={cycleTerminology.unassignedOption}
                disabled={cycleSaving}
                onChange={handleCycleChange}
              />
            ) : null}

            {mode === "owner" && isLocalMode ? (
              <DesktopLocalRecordActions
                statusLabel={localStatusLabel}
                onDelete={() => onRecordDeleted?.(item.id)}
              />
            ) : mode === "owner" ? (
              <div className="web-record-tools">
              {webStatus}
              <DesktopAndMobileRecordActions
                archive={archive}
                item={item}
                readOnly={!canUploadOrHelp}
                canForwardToMarket={canForwardToMarket}
                isMobileViewport={isMobileViewport}
                onSetHelpStatus={onSetHelpStatus}
                onVisibilityChange={onVisibilityChange}
                onRecordDeleted={onRecordDeleted}
              />
              </div>
            ) : web ? webStatus : null}

            {!isLocalMode && isPlantArchive ? (
              <DesktopRecordTags
                item={item}
                mode={canEditRecord ? "owner" : "viewer"}
                onRemoveTag={onRemoveTag}
                onAddTag={onAddTag}
                addPhotosAction={addPhotosAction}
              />
            ) : addPhotosAction ? <div style={{ marginTop: 4 }}>{addPhotosAction}</div> : null}

            {!isLocalMode ? (
              <ArchiveCommentsSection
                recordId={item.id}
                recordOwnerId={archive.user_id}
                recordStatusTag={item.status_tag}
                currentUserId={currentUserId}
                initialCommentCount={item.comment_count}
                showStatusHint={false}
                onCommentCountChange={(count) =>
                  onCommentCountChange?.(item.id, count)
                }
              />
            ) : null}

            {!isLocalMode && sameTagLinks.length > 0 ? (
              <DesktopSameTagLinks sameTagLinks={sameTagLinks} />
            ) : null}

          </>
        )}
        {addPhotosOpen && !androidAppMode && canUploadOrHelp && onAddMedia ? (
          <WebRecordAddPhotosPage
            defaultQuality={plusPhotos ? editQuality : "standard"}
            canChangeQuality={plusPhotos}
            onClose={() => setAddPhotosOpen(false)}
            onUpload={(files, qualities) => onAddMedia(item.id, files, { qualities })}
          />
        ) : null}
    </ArchiveRecordCardShell>
  );
}

function RecordCycleSelector({
  value,
  options,
  adjustLabel,
  unassignedOption,
  disabled,
  onChange,
}: {
  value: string;
  options: Array<{ id: string; label: string }>;
  adjustLabel: string;
  unassignedOption: string;
  disabled: boolean;
  onChange: (cycleId: string) => void | Promise<void>;
}) {
  return (
    <label style={recordCycleSelectorStyle}>
      <span>{adjustLabel}</span>
      <select
        value={options.some((option) => option.id === value) ? value : ""}
        disabled={disabled}
        onChange={(event) => void onChange(event.target.value)}
        style={recordCycleSelectStyle}
      >
        <option value="">{unassignedOption}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

const recordCycleSelectorStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 7,
  marginBottom: 8,
  color: "#6c7969",
  fontSize: 12,
} as const;

const recordCycleSelectStyle = {
  maxWidth: "100%",
  padding: "5px 7px",
  border: "1px solid #dfe6dc",
  borderRadius: 8,
  background: "#fff",
  color: "#42513f",
  fontSize: 12,
} as const;

function DesktopAndMobileRecordActions({
  archive,
  item,
  readOnly,
  canForwardToMarket,
  isMobileViewport,
  onSetHelpStatus,
  onVisibilityChange,
  onRecordDeleted,
}: {
  archive: ArchiveDetailArchive;
  item: RecordItem;
  readOnly: boolean;
  canForwardToMarket: boolean;
  isMobileViewport: boolean;
  onSetHelpStatus: (
    recordId: string,
    nextStatus: "help" | "resolved" | null,
  ) => Promise<void>;
  onVisibilityChange: (
    recordId: string,
    nextVisibility: string,
  ) => Promise<void>;
  onRecordDeleted?: (recordId: string) => void;
}) {
  const { t, language } = useLanguage();
  const copy = t.record;

  const actions = useRef<HTMLDetailsElement>(null);
  const [expanded, setExpanded] = useState(false);
  const visibility =
    item.visibility === "private" || !archive.is_public ? "private" : "public";

  useEffect(() => {
    const el = actions.current;
    if (!el || !expanded) return;
    const closeOutside = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [expanded]);
  if (isMobileViewport) return null;

  return (
    <details className="record-actions" ref={actions}
      onToggle={e => setExpanded(e.currentTarget.open)}
      onKeyDown={e => {
        if (e.key === "Escape" && !e.currentTarget.querySelector('[role="dialog"]')) {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}>
      <summary data-record-more aria-label={language === "zh" ? "记录操作" : "Record actions"}><UiIcon name="more" size={19} /></summary>
      <div data-ls-dropdown="record">
      {archive.is_public ? (
        <RecordVisibilitySwitch
          visibility={visibility}
          publicLabel={copy.public_discover}
          privateLabel={copy.private_only}
          ariaLabel={copy.visibility_settings}
          onToggle={() => {
            if (actions.current) actions.current.open = false;
            void onVisibilityChange(item.id, visibility === "public" ? "private" : "public");
          }}
        />
      ) : (
        <ArchiveStatusBadge>{copy.project_private}</ArchiveStatusBadge>
      )}

      {!readOnly ? (
        <>
          {item.status_tag === "help" ? (
            <SwipeHelpOutcomeControl
              resolvedLabel={copy.resolved}
              cancelLabel={copy.cancel_help}
              onChoose={async (nextStatus) => {
                await onSetHelpStatus(item.id, nextStatus);
                if (actions.current) actions.current.open = false;
              }}
            />
          ) : (
            <>
              <button type="button" style={mobileRecordMenuItemStyle}
                onClick={() => {
                  if (actions.current) actions.current.open = false;
                  void onSetHelpStatus(item.id, "help");
                }}>
                {item.status_tag === "resolved"
                  ? (language === "zh" ? "重新求助" : "Request help again")
                  : (language === "zh" ? "发起求助" : copy.start_help)}
              </button>
              {item.status_tag === "resolved" ? (
                <button type="button" style={mobileRecordMenuItemStyle}
                  onClick={() => {
                    if (actions.current) actions.current.open = false;
                    void onSetHelpStatus(item.id, null);
                  }}>{copy.cancel_help}</button>
              ) : null}
            </>
          )}


        </>
      ) : null}

      {canForwardToMarket ? (
        <InternalLink
          href={`/market/new?archiveId=${archive.id}&recordId=${item.id}`}
          style={webRecordMenuActionRowStyle}
        >
          {copy.publish_to_market}
        </InternalLink>
      ) : null}

      <DeleteRecordButton
        id={item.id}
        style={{ ...webRecordMenuActionRowStyle, color: "#858b83" }}
        onDeleted={onRecordDeleted}
      />
      </div>
    </details>
  );
}

function DesktopLocalRecordActions({ onDelete, statusLabel }: {
  onDelete: () => void;
  statusLabel?: string;
}) {
  const { t } = useLanguage();

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        alignItems: "center",
        marginBottom: 10,
      }}
    >
      <ArchiveStatusBadge>{statusLabel ?? t.record.local}</ArchiveStatusBadge>
      <button
        type="button"
        onClick={onDelete}
        style={{
          ...smallActionButtonStyle("#fff7f7", "#a44848", "#e4caca"),
          marginLeft: "auto",
        }}
      >
        {t.record.delete_local_record_title}
      </button>
    </div>
  );
}

function DesktopRecordTags({
  item,
  mode,
  onRemoveTag,
  onAddTag,
  addPhotosAction,
}: {
  item: RecordItem;
  mode: ArchiveMode;
  addPhotosAction?: React.ReactNode;
  onRemoveTag: (recordId: string, tag: string) => void;
  onAddTag: (recordId: string, tag: string) => Promise<void>;
}) {
  const { t } = useLanguage();

  return (
    <div
      style={{
        marginTop: 2,
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        alignItems: "center",
      }}
    >
      <TagList
        tags={item.display_tags}
        editable={mode === "owner"}
        recordId={item.id}
        userTags={item.user_behavior_tags}
        onChange={(tag) => onRemoveTag(item.id, tag)}
      />

      {addPhotosAction}
      {mode === "owner" ? (
        <select
          onChange={async (event) => {
            const newTag = event.target.value;
            const currentScrollY = window.scrollY;
            event.target.value = "";
            event.target.blur();

            if (!newTag) return;

            await onAddTag(item.id, newTag);
            requestAnimationFrame(() => window.scrollTo({ top: currentScrollY }));
          }}
          defaultValue=""
          style={{
            fontSize: 12,
            borderRadius: 999,
            border: "1px solid #dfe5dc",
            padding: "6px 10px",
            background: "#fff",
          }}
        >
          <option value="">{t.record.add_tag}</option>
          {RECORD_TAG_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function DesktopSameTagLinks({
  sameTagLinks,
}: {
  sameTagLinks: Array<{ tag: string; count: number; href: string }>;
}) {
  const { t } = useLanguage();

  return (
    <div
      style={{
        marginTop: 12,
        paddingTop: 10,
        borderTop: "1px dashed #ebefea",
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        alignItems: "center",
      }}
    >
      <span style={{ fontSize: 12, color: "#9aa59a" }}>{t.record.similar_records}</span>
      {sameTagLinks.map((linkItem) => (
        <a
          key={linkItem.tag}
          href={linkItem.href}
          style={{
            fontSize: 12,
            color: "#4CAF50",
            textDecoration: "none",
            border: "1px solid #d9ead5",
            background: "#f7fcf5",
            padding: "4px 10px",
            borderRadius: 999,
          }}
        >
          {getBehaviorTagLabel(linkItem.tag)}（{linkItem.count}） <UiIcon name="arrow-right" size={13} />
        </a>
      ))}
    </div>
  );
}

function MobileRecordFileInputs({
  chooseInputRef,
  cameraInputRef,
  replaceInputRef,
  onAddMediaFiles,
  onReplaceMediaFiles,
}: {
  chooseInputRef: RefObject<HTMLInputElement | null>;
  cameraInputRef: RefObject<HTMLInputElement | null>;
  replaceInputRef: RefObject<HTMLInputElement | null>;
  onAddMediaFiles: (fileList: FileList | null) => Promise<void>;
  onReplaceMediaFiles: (fileList: FileList | null) => Promise<void>;
}) {
  return (
    <>
      <input
        ref={chooseInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: "none" }}
        onChange={(event) => void onAddMediaFiles(event.target.files)}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={(event) => void onAddMediaFiles(event.target.files)}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(event) => void onReplaceMediaFiles(event.target.files)}
      />
    </>
  );
}

function MobileRecordMediaGrid({
  imageTransfer,
  mediaList,
  mediaItems,
  canOpen = true,
  onOpen,
  webLayout = false,
  addPhotosAction,
}: {
  imageTransfer?: {imageId?:string;imageFraction?:number;confirmedImageIds?:readonly string[]};
  mediaList: Array<{ id?: string; url: string; alt: string }>;
  mediaItems: MediaItem[];
  canOpen?: boolean;
  onOpen: (mediaIndex: number) => void;
  webLayout?: boolean;
  addPhotosAction?: React.ReactNode;
}) {
  const { t, language } = useLanguage();
  const itemCount = mediaList.length + (addPhotosAction ? 1 : 0);
  if (itemCount === 0) return null;

  return (
    <div
      className={webLayout ? "web-record-media-grid" : undefined}
      style={webLayout ? {
        display: "grid",
        gridTemplateColumns: `repeat(${Math.min(2, itemCount)}, minmax(0, 1fr))`,
        gap: 10,
        marginBottom: 12,
        maxWidth: itemCount <= 1 ? 560 : 1120,
      } : mobileRecordMediaGridStyle}
    >
      {mediaList.map((media, mediaIndex) => {
        const target = mediaItems.find((item) => item.id === media.id);
        const confirmed = !!media.id && !!imageTransfer?.confirmedImageIds?.includes(media.id);
        const fraction = confirmed ? 1 : media.id && media.id === imageTransfer?.imageId ? imageTransfer.imageFraction : undefined;
        const image = (<>
          <GuardedRecordImage
            loading="lazy" decoding="async"
            src={target?.display_thumb_url || media.url}
            fallbackSrc={media.url}
            alt={media.alt}
            style={webLayout ? {
              width: "100%",
              aspectRatio: "1 / 1",
              objectFit: "cover",
              borderRadius: 14,
              display: "block",
              background: "#f3f6f1",
            } : mobileRecordMediaImageStyle}
          />
          {fraction !== undefined && <span style={{position:"absolute",bottom:0,left:0,right:0,padding:5,color:"white",background:"#19351ccc"}}>
            {photoUploadLabel(language==="zh",fraction,confirmed)}<progress aria-label={media.alt} max={1} value={fraction} style={{display:"block",width:"100%",height:6,accentColor:"#9cce87"}}/>
          </span>}
          </>
        );

        return canOpen ? (
          <button
            key={media.url}
            className={webLayout ? "web-record-media-item" : undefined}
            type="button"
            aria-label={t.record.open_image_preview}
            onClick={() => onOpen(mediaIndex)}
            style={mobileRecordMediaButtonStyle}
          >
            {image}
          </button>
        ) : (
          <div
            key={media.url}
            className={webLayout ? "web-record-media-item" : undefined}
            data-media-lightbox="disabled"
            style={mobileRecordMediaButtonStyle}
          >
            {image}
          </div>
        );
      })}
      {addPhotosAction ? (
        <div className="web-record-media-add-cell">{addPhotosAction}</div>
      ) : null}
    </div>
  );
}

function DesktopRecordMediaGrid({
  mediaList,
  mediaItems,
  mode,
  canDeleteMedia,
  recordId,
  canOpen = true,
  onOpen,
  onDeleteMedia,
  webLayout = false,
  addPhotosAction,
}: {
  mediaList: Array<{ id?: string; url: string; alt: string }>;
  mediaItems: MediaItem[];
  mode: ArchiveMode;
  canDeleteMedia: boolean;
  recordId: string;
  canOpen?: boolean;
  onOpen: (mediaIndex: number) => void;
  onDeleteMedia: (recordId: string, mediaId: string) => Promise<void>;
  webLayout?: boolean;
  addPhotosAction?: React.ReactNode;
}) {
  const { t } = useLanguage();
  const itemCount = mediaList.length + (addPhotosAction ? 1 : 0);
  const columnCount = Math.min(3, Math.max(1, itemCount));

  return (
    <div
      className={webLayout ? "web-record-media-grid" : undefined}
      style={webLayout ? {
        display: "grid",
        gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
        gap: 12,
        marginBottom: 12,
        maxWidth: itemCount <= 1 ? 560 : 1120,
      } : {
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        gap: 8,
        marginBottom: 8,
      }}
    >
      {mediaList.map((media, mediaIndex) => {
        const target = mediaItems.find((item) => item.id === media.id);
        return (
          <div
            key={media.url}
            className={webLayout ? "web-record-media-item" : undefined}
            role={canOpen ? "button" : undefined}
            tabIndex={canOpen ? 0 : undefined}
            aria-label={canOpen ? t.record.open_image_preview : undefined}
            data-media-lightbox={canOpen ? undefined : "disabled"}
            onClick={canOpen ? () => onOpen(mediaIndex) : undefined}
            onKeyDown={canOpen ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(mediaIndex);
              }
            } : undefined}
            style={{ position: "relative", minWidth: 0, cursor: canOpen ? "pointer" : "default" }}
          >
            <GuardedRecordImage
              src={target?.display_thumb_url || media.url}
              fallbackSrc={media.url}
              alt={media.alt}
              loading="lazy"
              decoding="async"
              className={webLayout ? "web-record-media-image" : undefined}
              style={{
                width: "100%",
                aspectRatio: "1 / 1",
                objectFit: "cover",
                borderRadius: 14,
                display: "block",
                background: "#f3f6f1",
              }}
            />

            {mode === "owner" && canDeleteMedia ? (
              <button
                type="button"
                onClick={async (event) => {
                  event.stopPropagation();
                  if (!target?.id) return;
                  await onDeleteMedia(recordId, target.id);
                }}
                style={{
                  position: "absolute",
                  top: 8,
                  right: 8,
                  width: 28,
                  height: 28,
                  borderRadius: 999,
                  border: "none",
                  background: "rgba(0,0,0,0.58)",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                x
              </button>
            ) : null}
          </div>
        );
      })}
      {addPhotosAction ? (
        <div className="web-record-media-add-cell">{addPhotosAction}</div>
      ) : null}
    </div>
  );
}

function MobileRecordMoreMenu({
  archive,
  item,
  readOnly,
  canUploadOrHelp,
  canForwardToMarket,
  onSetHelpStatus,
  onSetVisibility,
  onEdit,
  onRecordDeleted,
  cycleOptions,
  cycleId,
  cycleAdjustLabel,
  cycleUnassignedOption,
  cycleSaving,
  onCycleChange,
}: {
  archive: ArchiveDetailArchive;
  item: RecordItem;
  readOnly: boolean;
  canUploadOrHelp: boolean;
  canForwardToMarket: boolean;
  onSetHelpStatus: (nextStatus: "help" | "resolved" | null) => Promise<void>;
  onSetVisibility: (value: string) => Promise<void>;
  onEdit: () => void;
  onRecordDeleted?: (recordId: string) => void;
  cycleOptions: Array<{ id: string; label: string }>;
  cycleId?: string | null;
  cycleAdjustLabel: string;
  cycleUnassignedOption: string;
  cycleSaving: boolean;
  onCycleChange?: (cycleId: string) => void | Promise<void>;
}) {
  const { t, language } = useLanguage();
  const copy = t.record;
  const nextHelpStatus = item.status_tag === "help" ? "resolved" : "help";

  return (
    <div data-ls-dropdown="record" style={mobileRecordMenuStyle}>
      {!readOnly ? (
        <>
          {archive.is_public && <button type="button" style={mobileRecordMenuItemStyle} onClick={() => void onSetVisibility(item.visibility === "private" ? "public" : "private")}>{item.visibility === "private" ? copy.set_public : copy.set_private}</button>}
          <button type="button" onClick={onEdit} style={mobileRecordMenuItemStyle}>
            {copy.edit}
          </button>
        </>
      ) : null}
      {canUploadOrHelp ? (
        <>
          <button
            type="button"
            onClick={() => void onSetHelpStatus(nextHelpStatus)}
            style={mobileRecordMenuItemStyle}
          >
            {item.status_tag === "help" ? copy.resolved : item.status_tag === "resolved"
              ? (language === "zh" ? "重新求助" : "Request help again")
              : (language === "zh" ? "发起求助" : copy.start_help)}
          </button>
          {["help", "resolved"].includes(item.status_tag || "") && (
            <button type="button" style={mobileRecordMenuItemStyle} onClick={() => void onSetHelpStatus(null)}>
              {copy.cancel_help}
            </button>
          )}
        </>
      ) : null}
      {!readOnly && archive.cycle_enabled && cycleOptions.length > 0 ? (
          <label style={mobileRecordMenuCycleStyle}>
            <span>{cycleAdjustLabel}</span>
            <select
              aria-label={cycleAdjustLabel}
              value={cycleOptions.some((option) => option.id === cycleId) ? cycleId || "" : ""}
              disabled={cycleSaving || cycleOptions.length === 0 || !onCycleChange}
              onChange={(event) => {
                if (onCycleChange) void onCycleChange(event.target.value);
              }}
              style={mobileRecordMenuCycleSelectStyle}
            >
              <option value="">{cycleUnassignedOption}</option>
              {cycleOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
      ) : null}
      {canForwardToMarket ? (
          <InternalLink
            href={`/market/new?archiveId=${archive.id}&recordId=${item.id}`}
            style={mobileRecordMenuLinkStyle}
          >
            {copy.forward_to_market}
          </InternalLink>
      ) : null}
      <DeleteRecordButton
        id={item.id}
        onDeleted={onRecordDeleted}
        style={mobileRecordMenuDeleteButtonStyle}
      />
    </div>
  );
}

function MobileRecordWebMenu({
  archive,
  item,
  canUploadOrHelp,
  canForwardToMarket,
  onSetHelpStatus,
  onSetVisibility,
  onRecordDeleted,
}: {
  archive: ArchiveDetailArchive;
  item: RecordItem;
  canUploadOrHelp: boolean;
  canForwardToMarket: boolean;
  onSetHelpStatus: (nextStatus: "help" | "resolved" | null) => Promise<void>;
  onSetVisibility: (nextVisibility: string) => Promise<void>;
  onRecordDeleted?: (recordId: string) => void;
}) {
  const { t, language } = useLanguage();
  const copy = t.record;
  const visibility =
    item.visibility === "private" || !archive.is_public ? "private" : "public";

  return (
    <div data-ls-dropdown="record" style={webRecordMenuStyle}>
      {canForwardToMarket ? (
        <InternalLink href={`/market/new?archiveId=${archive.id}&recordId=${item.id}`} style={mobileRecordMenuLinkStyle}>
          {copy.forward_to_market}
        </InternalLink>
      ) : null}
      {canUploadOrHelp ? (
        <>
          {item.status_tag === "help" ? (
            <SwipeHelpOutcomeControl
              resolvedLabel={copy.resolved}
              cancelLabel={copy.cancel_help}
              onChoose={onSetHelpStatus}
            />
          ) : (
            <>
              <button type="button" onClick={() => void onSetHelpStatus("help")} style={mobileRecordMenuItemStyle}>
                {item.status_tag === "resolved"
                  ? (language === "zh" ? "重新求助" : "Request help again")
                  : language === "zh" ? "发起求助" : copy.start_help}
              </button>
              {item.status_tag === "resolved" ? (
                <button type="button" onClick={() => void onSetHelpStatus(null)} style={mobileRecordMenuItemStyle}>
                  {copy.cancel_help}
                </button>
              ) : null}
            </>
          )}
        </>
      ) : null}
      {archive.is_public ? (
        <RecordVisibilitySwitch
          visibility={visibility}
          publicLabel={copy.public_discover}
          privateLabel={copy.private_only}
          ariaLabel={copy.visibility_settings}
          onToggle={() => void onSetVisibility(visibility === "public" ? "private" : "public")}
        />
      ) : null}
      <DeleteRecordButton
        id={item.id}
        onDeleted={onRecordDeleted}
        style={mobileRecordMenuDeleteButtonStyle}
      />
    </div>
  );
}

function RecordVisibilitySwitch({
  visibility,
  publicLabel,
  privateLabel,
  ariaLabel,
  onToggle,
}: {
  visibility: "public" | "private";
  publicLabel: string;
  privateLabel: string;
  ariaLabel: string;
  onToggle: () => void;
}) {
  const isPublic = visibility === "public";
  return (
    <button
      type="button"
      role="switch"
      aria-label={ariaLabel}
      aria-checked={isPublic}
      onClick={onToggle}
      style={recordVisibilitySwitchRowStyle}
    >
      <span>{isPublic ? publicLabel : privateLabel}</span>
      <span style={{ ...recordVisibilitySwitchTrackStyle, background: isPublic ? "#7da66e" : "#c4ccc0" }}>
        <span style={{ ...recordVisibilitySwitchThumbStyle, transform: isPublic ? "translateX(16px)" : "translateX(0)" }} />
      </span>
    </button>
  );
}

function SwipeHelpOutcomeControl({
  resolvedLabel,
  cancelLabel,
  onChoose,
}: {
  resolvedLabel: string;
  cancelLabel: string;
  onChoose: (nextStatus: "help" | "resolved" | null) => Promise<void>;
}) {
  const { language } = useLanguage();
  const drag = useRef<{ id: number; x: number; y: number; max: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const choosing = useRef(false);
  const [offset, setOffset] = useState(0);

  async function choose(nextStatus: "resolved" | null) {
    if (choosing.current) return;
    choosing.current = true;
    try {
      await onChoose(nextStatus);
    } catch {
      showToast(language === "zh" ? "未能保存，请重试" : "Could not save. Try again.");
    } finally {
      choosing.current = false;
    }
  }

  return (
    <div
      role="group"
      aria-label={resolvedLabel + " / " + cancelLabel}
      style={helpSwipeTrackStyle}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick.current = false;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
          max: Math.max(24, (event.currentTarget.clientWidth - 38) / 2), moved: false };
        // Capture on the original target so a normal click still reaches its
        // button, and a touch gesture cannot lose capture when it starts moving.
        if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || state.id !== event.pointerId) return;
        const distance = event.clientX - state.x;
        if (!state.moved && Math.abs(distance) < 5) return;
        if (!state.moved && Math.abs(event.clientY - state.y) > Math.abs(distance)) return;
        if (!state.moved) {
          state.moved = true;
          suppressClick.current = true;
        }
        setOffset(Math.max(-state.max, Math.min(state.max, distance)));
      }}
      onPointerUp={(event) => {
        const state = drag.current;
        if (!state || state.id !== event.pointerId) return;
        const distance = event.clientX - state.x;
        drag.current = null;
        setOffset(0);
        if (state.moved) {
          event.preventDefault();
          if (Math.abs(distance) >= 24) void choose(distance < 0 ? "resolved" : null);
        }
      }}
      onPointerCancel={(event) => {
        if (drag.current?.id === event.pointerId) { drag.current = null; setOffset(0); }
      }}
      onLostPointerCapture={(event) => {
        if (drag.current?.id === event.pointerId) { drag.current = null; setOffset(0); }
      }}
    >
      <button type="button" onClick={(event) => { if (event.detail === 0 || !suppressClick.current) void choose("resolved"); }} style={helpSwipeOptionStyle}>
        {resolvedLabel}
      </button>
      <button type="button"
        aria-label={language === "zh" ? "向左滑动已解决，向右滑动取消求助" : "Drag left to resolve, right to cancel help"}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            void choose(event.key === "ArrowLeft" ? "resolved" : null);
          }
        }}
        style={{ ...helpSwipeThumbStyle, transform: `translateX(${offset}px)`, transition: offset === 0 ? "transform 160ms ease" : "none" }}>
        ↔
      </button>
      <button type="button" onClick={(event) => { if (event.detail === 0 || !suppressClick.current) void choose(null); }} style={helpSwipeOptionStyle}>
        {cancelLabel}
      </button>
    </div>
  );
}

type StagedWebPhoto = {
  id: number;
  file: File;
  previewUrl: string;
  quality: PhotoQuality;
};

function WebRecordAddPhotosPage({
  defaultQuality,
  canChangeQuality,
  onClose,
  onUpload,
}: {
  defaultQuality: PhotoQuality;
  canChangeQuality: boolean;
  onClose: () => void;
  onUpload: (files: File[], qualities: PhotoQuality[]) => Promise<unknown>;
}) {
  const { t, language } = useLanguage();
  const copy = t.record;
  const zh = language === "zh";
  const dialog = useRef<HTMLDialogElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<StagedWebPhoto[]>([]);
  const [changeQuality, setChangeQuality] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadLock = useRef(false);
  const nextPhotoId = useRef(0);
  const photosRef = useRef<StagedWebPhoto[]>([]);
  photosRef.current = photos;
  const [error, setError] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => { if (el?.open) el.close(); };
  }, []);

  useEffect(() => () => {
    photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
  }, []);

  function selectFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const additions = Array.from(fileList)
      .filter((file) => file.type.startsWith("image/"))
      .map((file) => ({
        id: nextPhotoId.current++,
        file,
        previewUrl: URL.createObjectURL(file),
        quality: defaultQuality,
      }));
    if (!additions.length) return;
    setError("");
    setPhotos((current) => [...current, ...additions]);
  }

  function toggleQualityAdjustment(enabled: boolean) {
    setChangeQuality(enabled);
    if (!enabled) {
      setPhotos((current) => current.map((photo) => ({ ...photo, quality: defaultQuality })));
    }
  }

  function updatePhotoQuality(id: number, nextQuality: PhotoQuality) {
    setPhotos((current) => current.map((photo) =>
      photo.id === id ? { ...photo, quality: nextQuality } : photo
    ));
  }

  function removePhoto(id: number) {
    const removed = photos.find((photo) => photo.id === id);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    setPhotos((current) => current.filter((photo) => photo.id !== id));
  }

  async function upload() {
    if (!photos.length || uploadLock.current) return;
    uploadLock.current = true;
    setUploading(true);
    setError("");
    try {
      const selected = photos;
      const files = selected.map((photo) => photo.file);
      const qualities = selected.map((photo) =>
        canChangeQuality && changeQuality ? photo.quality : defaultQuality
      );
      const result = await onUpload(files, qualities);
      if (Array.isArray(result) && result.length === 0) {
        setError(zh ? "未添加图片，请检查网络、权限或容量。" : "No photos were added. Check your connection, permissions or storage.");
        return;
      }
      onClose();
    } catch {
      setError(zh
        ? "部分图片可能未保存。"
        : "Some photos may not have been saved.");
    } finally {
      uploadLock.current = false;
      setUploading(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label={copy.add_photos}
      className="web-add-photos-dialog"
      onCancel={(event) => { event.preventDefault(); if (!uploadLock.current) onClose(); }}
    >
      <div className="web-add-photos-content">
        <header className="web-add-photos-header">
          <button type="button" onClick={onClose} disabled={uploading} className="web-add-photos-secondary">
            {zh ? "返回" : "Back"}
          </button>
          <h2>{copy.add_photos}</h2>
          <span aria-hidden="true" />
        </header>

        <input ref={filesInput} type="file" accept="image/*" multiple hidden
          onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden
          onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />

        <div className="web-add-photos-actions">
          <button type="button" onClick={() => filesInput.current?.click()} disabled={uploading}>
            <UiIcon name="image" size={20} />
            {zh ? "选择照片 / 文件" : "Choose photos / files"}
          </button>
          <button type="button" onClick={() => cameraInput.current?.click()} disabled={uploading}>
            {copy.take_photo}
          </button>
        </div>

        {photos.length ? (
          <section className="web-add-photos-selected">
            <div className="web-add-photos-selected-heading">
              <strong>{zh ? "已选择" : "Selected"} {photos.length} {zh ? "张照片" : "photos"}</strong>
              {canChangeQuality ? (
                <label className="web-add-photos-quality-toggle">
                  <input type="checkbox" checked={changeQuality} disabled={uploading}
                    onChange={(event) => toggleQualityAdjustment(event.target.checked)} />
                  <span>{zh ? "调整照片画质" : "Adjust photo quality"}</span>
                </label>
              ) : null}
            </div>
            <div className="web-add-photos-grid">
              {photos.map((photo) => (
                <article className="web-add-photo-card" key={photo.id}>
                  <img className="web-add-photo-thumb" src={photo.previewUrl} alt={photo.file.name} />
                  <div className="web-add-photo-body">
                    <span className="web-add-photo-name" title={photo.file.name}>{photo.file.name}</span>
                    {canChangeQuality && changeQuality ? (
                      <label className="web-add-photo-quality">
                        <span>{zh ? "本张画质" : "This photo"}</span>
                        <select aria-label={(zh ? "画质：" : "Quality: ") + photo.file.name}
                          value={photo.quality} disabled={uploading}
                          onChange={(event) => updatePhotoQuality(photo.id, event.target.value as PhotoQuality)}>
                          {photoQualities.map((q) => <option key={q} value={q}>{shortPhotoQualityLabel(q, language)}</option>)}
                        </select>
                      </label>
                    ) : null}
                    <button type="button" disabled={uploading} onClick={() => removePhoto(photo.id)}
                      className="web-add-photo-remove">{zh ? "移除" : "Remove"}</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {error ? <p role="alert" className="web-add-photos-error">{error}</p> : null}

        <footer className="web-add-photos-footer">
          <button type="button" onClick={onClose} disabled={uploading} className="web-add-photos-secondary">
            {zh ? "取消" : "Cancel"}
          </button>
          <button type="button" onClick={() => void upload()} disabled={uploading || !photos.length}
            className="web-add-photos-confirm">
            {uploading ? copy.adding : zh ? "确认添加" : "Add photos"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function MobileRecordLocalMenu({
  onEdit,
  onDelete,
}: {
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();

  return (
    <div data-ls-dropdown="record" style={mobileRecordMenuStyle}>
      <button type="button" onClick={onEdit} style={mobileRecordMenuItemStyle}>
        {t.record.edit_text}
      </button>
      <button
        type="button"
        onClick={onDelete}
        style={mobileRecordMenuDangerItemStyle}
      >
        {t.record.delete_local_record_title}
      </button>
    </div>
  );
}

function MobileLocalRecordMetaRow({ statusLabel }: { statusLabel?: string }) {
  const { t } = useLanguage();

  return (
    <div style={mobileRecordMetaWrapStyle}>
      <div style={mobileRecordMetaRowStyle}>
        <span style={mobileRecordMetaTextStyle}>{statusLabel ?? t.record.local}</span>
      </div>
    </div>
  );
}

function MobileRecordMetaRow({
  item,
  isPlantArchive,
  canEdit,
  tagEditorOpen,
  tagLinks,
  onToggleTagEditor,
  onRemoveTag,
  onAddTag,
}: {
  item: RecordItem;
  isPlantArchive: boolean;
  canEdit: boolean;
  tagEditorOpen: boolean;
  tagLinks?: Array<{tag: string; href: string}>;
  onToggleTagEditor: () => void;
  onRemoveTag: (recordId: string, tag: string) => void;
  onAddTag: (tag: string) => Promise<void>;
}) {
  const { t } = useLanguage();
  const copy = t.record;
  const tags = Array.isArray(item.display_tags) ? item.display_tags : [];

  if (!tags.length && !(canEdit && isPlantArchive)) return null;

  return (
    <div style={mobileRecordMetaWrapStyle}>
      <div style={mobileRecordMetaRowStyle}>
        {tagLinks && tags.length > 0 ? (
          <div style={{display:"flex",alignItems:"center",gap:4,flexWrap:"wrap"}}>
            <TagList tags={tags} editable={canEdit && tagEditorOpen} recordId={item.id} userTags={item.user_behavior_tags} onChange={(tag) => onRemoveTag(item.id, tag)} containerStyle={mobileRecordTagListStyle} tagStyle={mobileRecordTagPillStyle} />
            {canEdit && isPlantArchive ? <button type="button" onClick={onToggleTagEditor} style={androidAddTagStyle}>{copy.add_tag}</button> : null}
          </div>
        ) : isPlantArchive && tags.length > 0 ? (
          <button
            type="button"
            onClick={canEdit ? onToggleTagEditor : undefined}
            style={mobileRecordMetaTagsButtonStyle}
          >
            <TagList
              tags={tags}
              editable={canEdit && tagEditorOpen}
              recordId={item.id}
              userTags={item.user_behavior_tags}
              onChange={(tag) => onRemoveTag(item.id, tag)}
              containerStyle={mobileRecordTagListStyle}
              tagStyle={mobileRecordTagPillStyle}
            />
          </button>
        ) : canEdit && isPlantArchive ? (
          <button
            type="button"
            onClick={onToggleTagEditor}
            style={androidAddTagStyle}
          >
            {copy.add_tag}
          </button>
        ) : null}
      </div>

      {tagEditorOpen && canEdit && isPlantArchive ? (
        <select
          onChange={async (event) => {
            const newTag = event.target.value;
            event.target.value = "";
            event.target.blur();
            if (!newTag) return;
            await onAddTag(newTag);
          }}
          defaultValue=""
          style={mobileRecordTagEditorSelectStyle}
          aria-label={copy.select_tag}
        >
          <option value="">{copy.select_tag}</option>
          {RECORD_TAG_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function MobileRecordWebMetaRow({
  item,
  archive,
  isPlantArchive,
  statusBadge,
  canEdit,
  canChangeHelp,
  addPhotosAction,
  tagEditorOpen,
  onToggleTagEditor,
  onRemoveTag,
  onAddTag,
  onSetHelpStatus,
}: {
  item: RecordItem;
  archive: ArchiveDetailArchive;
  isPlantArchive: boolean;
  statusBadge: { label: string; kind: "help" | "resolved" } | null;
  canEdit: boolean;
  canChangeHelp: boolean;
  addPhotosAction?: React.ReactNode;
  tagEditorOpen: boolean;
  onToggleTagEditor: () => void;
  onRemoveTag: (recordId: string, tag: string) => void;
  onAddTag: (tag: string) => Promise<void>;
  onSetHelpStatus: (nextStatus: "help" | "resolved" | null) => Promise<void>;
}) {
  const { t } = useLanguage();
  const copy = t.record;
  const web = useWeb();
  const tags = Array.isArray(item.display_tags) ? item.display_tags : [];
  const visibility =
    item.visibility === "private" || !archive.is_public
      ? copy.private_only
      : copy.public_discover;

  return (
    <div style={mobileRecordMetaWrapStyle}>
      <div style={mobileRecordMetaRowStyle}>
        {addPhotosAction}
        {isPlantArchive && tags.length > 0 ? (
          <button
            type="button"
            onClick={canEdit ? onToggleTagEditor : undefined}
            style={mobileRecordMetaTagsButtonStyle}
          >
            <TagList
              tags={tags}
              editable={canEdit && tagEditorOpen}
              recordId={item.id}
              userTags={item.user_behavior_tags}
              onChange={(tag) => onRemoveTag(item.id, tag)}
              containerStyle={mobileRecordTagListStyle}
              tagStyle={mobileRecordTagPillStyle}
            />
          </button>
        ) : canEdit && isPlantArchive ? (
          <button
            type="button"
            onClick={onToggleTagEditor}
            style={web ? { ...mobileRecordAddTagButtonStyle, color:"#41633e" } : mobileRecordAddTagButtonStyle}
          >
            {copy.add_tag}
          </button>
        ) : null}

        {!web && <>
        {canChangeHelp ? (
          <select
            aria-label={copy.help_status}
            value={item.status_tag || ""}
            onChange={(event) => {
              const value = event.target.value;
              void onSetHelpStatus(value === "help" || value === "resolved" ? value : null);
            }}
            style={mobileRecordHelpSelectStyle(item.status_tag)}
          >
            <option value="">{copy.no_help}</option>
            <option value="help">{copy.help_in_progress}</option>
            <option value="resolved">{copy.resolved}</option>
          </select>
        ) : statusBadge ? (
          statusBadge.kind === "help" || statusBadge.kind === "resolved" ? <HelpMark state={statusBadge.kind} /> : <span style={mobileRecordInlineStatusStyle(statusBadge.kind)}>{statusBadge.label}</span>
        ) : (
          <span style={mobileRecordMetaTextStyle}>{copy.no_help}</span>
        )}
        <span style={mobileRecordMetaTextStyle}>{visibility}</span>
        </>}
      </div>

      {tagEditorOpen && canEdit && isPlantArchive ? (
        <select
          onChange={async (event) => {
            const newTag = event.target.value;
            event.target.value = "";
            event.target.blur();
            if (!newTag) return;
            await onAddTag(newTag);
          }}
          defaultValue=""
          style={mobileRecordTagEditorSelectStyle}
          aria-label={copy.select_tag}
        >
          <option value="">{copy.select_tag}</option>
          {RECORD_TAG_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function MobileSameTagLinks({
  sameTagLinks,
}: {
  sameTagLinks: Array<{ tag: string; count: number; href: string }>;
}) {
  const { language, t } = useLanguage();
  if (!sameTagLinks.length) return null;

  return (
    <div style={mobileSameTagLinksStyle}>
      <span style={mobileSameTagLinksLabelStyle}>{t.record.similar_records}</span>
      {sameTagLinks.map((linkItem) => (
        <InternalLink
          key={linkItem.tag}
          href={linkItem.href}
          style={mobileSameTagLinkStyle}
        >
          {getBehaviorTagLabel(linkItem.tag, language)}（{linkItem.count}）
          <UiIcon name="arrow-right" size={12} />
        </InternalLink>
      ))}
    </div>
  );
}

function MobileRecordEditPanel({
  androidEditPanel,
  quality,
  onQualityChange,
  item,
  onClose,
  onSaved,
  onRecordDeleted,
  onSaveOverride,
  onDeleteRequest,
  onCamera,
  onAlbum,
  onSavingPhotos,
  progressSlot,
  addingMedia = false,
}: {
  androidEditPanel: boolean;
  quality?: PhotoQuality;
  onQualityChange: (value: PhotoQuality) => void;
  item: RecordItem;
  onClose: () => void;
  onSaved: (patch: Partial<RecordItem>) => void;
  onRecordDeleted?: (recordId: string) => void;
  onSaveOverride?: (patch: Partial<RecordItem>) => Promise<void> | void;
  onDeleteRequest?: () => void;
  onCamera?: () => void;
  onAlbum?: () => void;
  onSavingPhotos?: (value:boolean)=>void;
  progressSlot?: React.ReactNode;
  addingMedia?: boolean;
}) {
  const { t, language } = useLanguage();
  const web = useWeb();
  const copy = t.record;
  const [note, setNote] = useState(item.note || "");
  const [saveFailure, setSaveFailure] = useState(false);
  const [timeValue, setTimeValue] = useState(toDateTimeLocalValue(item.record_time));
  const [adjustQuality, setAdjustQuality] = useState(false);
  const initialQuality = useRef(quality);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving || addingMedia) return;

    const recordTime = web || androidEditPanel ? item.record_time : localDateTimeInputToIso(timeValue, item.record_time);
    if (!recordTime) {
      showToast(copy.invalid_time);
      return;
    }

    const patch = {
      note: note.trim(),
      location: null,
      record_time: recordTime,
    };

    if (androidEditPanel && !onSaveOverride && patch.note === (item.note || "")) { onSaved(patch); return; }
    setSaving(true);
    onSavingPhotos?.(true);
    let error: unknown = null;
    if (onSaveOverride) {
      try {
        await onSaveOverride(patch);
      } catch (err) {
        error = err;
      }
    } else {
      try {
      const result = await supabase.rpc("save_record_details", {
        p_record_id: item.id, p_note: patch.note, p_record_time: patch.record_time,
        p_location: null,
      });
      error = result.error;
      } catch (cause) { error = cause; }
    }
    onSavingPhotos?.(false);
    setSaving(false);

    if (error) {
      if (androidEditPanel) setSaveFailure(true);
      else showToast(copy.save_failed);
      return;
    }

    showToast(copy.updated);
    onSaved(patch);
  }

  const contentField = (
    <label style={androidEditPanel ? { ...mobileEditFieldStyle, marginTop: 0, gap: 3, marginBottom: 8 } : mobileEditFieldStyle}>
      <span style={mobileEditLabelStyle}>{copy.record_content}</span>
      <textarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        rows={5}
        style={mobileEditTextareaStyle}
      />
    </label>
  );
  const saveButton = (
    <button
      type="button"
      onClick={() => void save()}
      disabled={saving}
      style={androidEditPanel ? { ...mobileEditSaveButtonStyle, marginTop: 0 } : mobileEditSaveButtonStyle}
    >
      {saving ? t.saving : t.save}
    </button>
  );
  const cancelButton = (
    <button type="button" disabled={saving} onClick={onClose} style={mobileEditCloseButtonStyle}>
      {t.cancel}
    </button>
  );

  if (web) return (
    <div style={mobileEditOverlayStyle} onClick={saving ? undefined : onClose}>
      <section className="web-edit-record" aria-label={copy.edit_record} onClick={e=>e.stopPropagation()}>
        <strong>{copy.edit_record}</strong>
        {contentField}
        {(onCamera || onAlbum) && <div>
          {quality && <select aria-label={language === "zh" ? "照片画质" : "Photo quality"} disabled={addingMedia || saving}
            value={quality} onChange={e=>onQualityChange(e.target.value as PhotoQuality)}>
            {photoQualities.map(q=><option key={q} value={q}>{shortPhotoQualityLabel(q,language)}</option>)}
          </select>}
          {onCamera && <button type="button" style={mobileEditMediaButtonStyle} disabled={addingMedia || saving} onClick={onCamera}>{copy.take_photo}</button>}
          {onAlbum && <button type="button" style={mobileEditMediaButtonStyle} disabled={addingMedia || saving} onClick={onAlbum}>{copy.add_from_album}</button>}
        </div>}
        <div>{copy.record_time}<time dateTime={item.record_time}>{formatDateTime(item.record_time)}</time></div>
        <footer>{cancelButton}{saveButton}</footer>
      </section>
    </div>
  );

  return (
    <div style={saving && onSavingPhotos ? {display:"none"} : mobileEditOverlayStyle} onClick={saving ? undefined : onClose}>
      <section
        style={mobileEditPanelStyle}
        onClick={(event) => event.stopPropagation()}
        aria-label={androidEditPanel && language === "zh" ? "修改记录" : copy.edit_record}
      >
        <div style={androidEditPanel ? { ...mobileEditHeaderStyle, marginBottom: 5 } : mobileEditHeaderStyle}>
          <div style={{ fontSize: 16, fontWeight: 800, color: "#233223" }}>
            {androidEditPanel && language === "zh" ? "修改记录" : copy.edit_record}
          </div>
          {!androidEditPanel && cancelButton}
        </div>

        {androidEditPanel && contentField}
        {androidEditPanel && saveFailure && <div role="alert">{copy.save_failed}</div>}
        {androidEditPanel && progressSlot}
        {onCamera || onAlbum ? (
          <>
            {androidEditPanel && quality && (
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", marginBottom:6 }}>
                <strong style={{fontSize:14}}>{language === "zh" ? "照片（选填）" : "Photos (optional)"}</strong>
                <button type="button" aria-pressed={adjustQuality} disabled={addingMedia || saving}
                  onClick={() => {
                    if (adjustQuality && initialQuality.current) onQualityChange(initialQuality.current);
                    setAdjustQuality(!adjustQuality);
                  }}
                  style={{display:"inline-flex",alignItems:"center",gap:5,padding:"2px 0",border:0,background:"transparent",color:"#40583d",fontSize:13,fontWeight:600}}>
                  <span aria-hidden="true" style={{width:18,height:18,boxSizing:"border-box",border:"2px solid " + (adjustQuality ? "#008577" : "#808080"),borderRadius:"50%",display:"inline-grid",placeItems:"center"}}>
                    {adjustQuality && <span style={{width:10,height:10,borderRadius:"50%",background:"#008577"}}/>}
                  </span>
                  {language === "zh" ? "修改清晰度" : "Adjust clarity"}
                </button>
              </div>
            )}
            {androidEditPanel && quality && adjustQuality ? (
              <select
                aria-label={language === "zh" ? "照片画质" : "Photo quality"}
                value={quality}
                onChange={event => onQualityChange(event.target.value as PhotoQuality)}
                disabled={addingMedia || saving}
                style={{...mobileEditMediaButtonStyle, width:"100%", marginBottom:6}}
              >
                {photoQualities.map(q => <option key={q} value={q}>{shortPhotoQualityLabel(q, language)}</option>)}
              </select>
            ) : null}
            <div style={androidEditPanel ? {display:"grid", gridTemplateColumns:"repeat(2,minmax(0,1fr))", gap:8, marginBottom:6} : mobileEditMediaActionsStyle}>
            {onCamera ? (
              <button type="button" onClick={onCamera} disabled={addingMedia || saving} style={androidEditPanel ? {...mobileEditMediaButtonStyle, minHeight:44} : mobileEditMediaButtonStyle}>
                {copy.take_photo}
              </button>
            ) : null}
            {onAlbum ? (
              <button type="button" onClick={onAlbum} disabled={addingMedia || saving} style={androidEditPanel ? {...mobileEditMediaButtonStyle, minHeight:44} : mobileEditMediaButtonStyle}>
                {copy.add_from_album}
              </button>
            ) : null}
          </div>
          </>
        ) : null}

        {androidEditPanel ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
              <span style={mobileEditLabelStyle}>{copy.record_time}</span>
              <time dateTime={item.record_time}>{formatDateTime(item.record_time)}</time>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
              {cancelButton}
              {saveButton}
            </div>
          </>
        ) : (
          <>
            <label style={mobileEditFieldStyle}>
              <span style={mobileEditLabelStyle}>{copy.record_time}</span>
              <input
                type="datetime-local"
                value={timeValue}
                onChange={(event) => setTimeValue(event.target.value)}
                style={mobileEditInputStyle}
              />
            </label>

            {contentField}
            {saveButton}
            <div style={mobileEditDeleteWrapStyle}>
              {onDeleteRequest ? (
                <button
                  type="button"
                  onClick={onDeleteRequest}
                  style={mobileEditDeleteButtonStyle}
                >
                  {copy.delete_local_record_title}
                </button>
              ) : (
                <DeleteRecordButton
                  id={item.id}
                  onDeleted={onRecordDeleted}
                  style={mobileEditDeleteButtonStyle}
                />
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function toDateTimeLocalValue(value?: string | null) {
  return value ? toLocalDateTimeInputValue(value) : "";
}

const mobileRecordMediaGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 8,
  marginBottom: 8,
} as const;

const mobileRecordMediaButtonStyle = {
  position:"relative",
  border: "none",
  background: "transparent",
  padding: 0,
  borderRadius: 10,
  overflow: "hidden",
  cursor: "pointer",
} as const;

const mobileRecordMediaImageStyle = {
  width: "100%",
  aspectRatio: "1 / 1",
  objectFit: "cover",
  borderRadius: 10,
  display: "block",
  background: "#f3f6f1",
} as const;

const mobileRecordTextMenuRowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 32px",
  alignItems: "start",
  gap: 6,
  marginTop: 2,
} as const;

const mobileRecordTextWrapStyle = {
  minWidth: 0,
} as const;

const mobileRecordMoreButtonStyle = {
  width: 30,
  height: 30,
  display: "inline-grid",
  placeItems: "center",
  border: "1px solid #dbe5d5",
  borderRadius: 999,
  background: "#f3f7f0",
  color: "#365333",
  padding: 0,
  cursor: "pointer",
} as const;

const mobileRecordMenuStyle = {
  position: "absolute",
  top: 34,
  right: 0,
  zIndex: 30,
  width: 190,
  border: "1px solid #e3eadf",
  borderRadius: 12,
  background: "#fff",
  boxShadow: "0 12px 30px rgba(39, 55, 36, 0.14)",
  padding: 5,
  display: "grid",
  gap: 2,
} as const;

const mobileRecordMenuItemStyle = {
  width: "100%",
  minHeight: 34,
  border: "none",
  borderRadius: 9,
  background: "transparent",
  color: "#2f3d2e",
  textAlign: "left",
  padding: "0 10px",
  fontSize: 13,
  fontWeight: 650,
  cursor: "pointer",
} as const;

const mobileRecordMenuLinkStyle = {
  ...mobileRecordMenuItemStyle,
  display: "flex",
  alignItems: "center",
  textDecoration: "none",
  boxSizing: "border-box",
} as const;

const webRecordMenuStyle = {
  ...mobileRecordMenuStyle,
  width: 224,
} as const;

const webRecordMenuActionRowStyle = {
  display: "flex",
  alignItems: "center",
  width: "100%",
  minHeight: 38,
  boxSizing: "border-box",
  padding: "0 10px",
  border: "none",
  borderRadius: 9,
  background: "transparent",
  color: "#2f3d2e",
  fontSize: 13,
  fontWeight: 650,
  fontFamily: "inherit",
  lineHeight: 1.2,
  textAlign: "left",
  textDecoration: "none",
  cursor: "pointer",
} as const;

const webAddPhotosButtonStyle = {
  fontSize: 12,
  borderRadius: 999,
  border: "1px solid #dfe5dc",
  padding: "6px 10px",
  background: "#fff",
  color: "#41633e",
  cursor: "pointer",
  fontFamily: "inherit",
} as const;

const recordVisibilitySwitchRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  minHeight: 38,
  padding: "0 10px",
  border: "none",
  borderRadius: 9,
  background: "transparent",
  color: "#2f3d2e",
  fontSize: 13,
  fontWeight: 650,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
} as const;

const recordVisibilitySwitchTrackStyle = {
  display: "inline-flex",
  alignItems: "center",
  width: 36,
  height: 20,
  padding: 2,
  boxSizing: "border-box",
  borderRadius: 999,
  transition: "background 160ms ease",
} as const;

const recordVisibilitySwitchThumbStyle = {
  display: "block",
  width: 16,
  height: 16,
  borderRadius: 999,
  background: "#fff",
  boxShadow: "0 1px 3px rgba(0,0,0,0.18)",
  transition: "transform 160ms ease",
} as const;

const helpSwipeTrackStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 30px minmax(0, 1fr)",
  alignItems: "center",
  gap: 2,
  padding: 2,
  minHeight: 38,
  boxSizing: "border-box",
  borderRadius: 999,
  background: "#f3f7f0",
  border: "1px solid #e2eadf",
  touchAction: "none",
  userSelect: "none",
} as const;

const helpSwipeThumbStyle = {
  width: 30,
  height: 30,
  border: "1px solid #afc7a7",
  borderRadius: 999,
  background: "#fff",
  color: "#41633e",
  boxShadow: "0 1px 4px #0002",
  cursor: "grab",
  zIndex: 2,
  touchAction: "none",
  fontSize: 16,
  padding: 0,
} as const;

const helpSwipeOptionStyle = {
  ...mobileRecordMenuItemStyle,
  minWidth: 0,
  minHeight: 32,
  padding: "0 4px",
  textAlign: "center",
  fontSize: 13,
  whiteSpace: "nowrap",
  cursor: "pointer",
} as const;

const mobileRecordHelpActionRowStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 4,
} as const;

const mobileRecordHelpActionStyle = {
  ...mobileRecordMenuItemStyle,
  minWidth: 0,
  padding: "0 6px",
  textAlign: "center",
  background: "#f7faf5",
  fontSize: 12,
} as const;

const mobileRecordMenuDangerItemStyle = {
  ...mobileRecordMenuItemStyle,
  color: "#a44848",
} as const;

const mobileRecordMenuDeleteButtonStyle = {
  ...mobileRecordMenuDangerItemStyle,
  position: "relative",
  zIndex: 10,
} as const;

const mobileRecordMenuCycleStyle = {
  display: "grid",
  gap: 4,
  padding: "5px 10px 7px",
  color: "#667462",
  fontSize: 12,
  fontWeight: 650,
} as const;

const mobileRecordMenuCycleSelectStyle = {
  width: "100%",
  minWidth: 0,
  height: 30,
  border: "1px solid #e1e9dd",
  borderRadius: 8,
  background: "#fbfdf9",
  color: "#42513f",
  padding: "0 7px",
  fontSize: 12,
} as const;

const mobileRecordVisibilitySelectStyle = {
  maxWidth: 132,
  height: 25,
  border: "1px solid #e6ece3",
  borderRadius: 999,
  background: "#fbfcfa",
  color: "#778373",
  padding: "0 7px",
  fontSize: 11,
  fontFamily: "inherit",
} as const;

const mobileRecordVisibilityTextStyle = {
  color: "#879184",
  fontSize: 11,
  whiteSpace: "nowrap",
} as const;

const mobileSameTagLinksStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 5,
  marginTop: 3,
} as const;

const mobileSameTagLinksLabelStyle = {
  color: "#98a293",
  fontSize: 11,
} as const;

const mobileSameTagLinkStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 3,
  border: "1px solid #e1ecdd",
  borderRadius: 999,
  background: "#f8fbf6",
  color: "#557d4e",
  padding: "3px 7px",
  fontSize: 11,
  lineHeight: 1.25,
  textDecoration: "none",
} as const;

const mobileRecordMetaWrapStyle = {
  display: "grid",
  gap: 5,
  marginTop: 4,
  marginBottom: 4,
} as const;

const mobileRecordMetaRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 6,
  color: "#7a8577",
  fontSize: 12,
  lineHeight: 1.35,
} as const;

const mobileRecordMetaTagsButtonStyle = {
  border: "none",
  background: "transparent",
  padding: 0,
  cursor: "pointer",
} as const;

const mobileRecordAddTagButtonStyle = {
  border: "none",
  background: "transparent",
  color: "#adb7a8",
  padding: 0,
  fontSize: 12,
  cursor: "pointer",
} as const;

const androidAddTagStyle = { ...mobileRecordAddTagButtonStyle, color: "#41633e" };

const mobileRecordMetaTextStyle = {
  color: "#7c8878",
} as const;

function mobileRecordInlineStatusStyle(kind: "help" | "resolved") {
  return {
    color: kind === "help" ? "#9a6232" : "#3f7a49",
    fontWeight: 650,
  } as const;
}

function mobileRecordHelpSelectStyle(status: RecordItem["status_tag"]) {
  const kind = status === "help" ? "help" : status === "resolved" ? "resolved" : null;
  return {
    width: "auto",
    maxWidth: 116,
    height: 28,
    borderRadius: 999,
    border: `1px solid ${kind === "help" ? "#ead3bd" : kind === "resolved" ? "#cfe0d1" : "#dfe8da"}`,
    background: kind === "help" ? "#fff8f1" : kind === "resolved" ? "#f2f8f2" : "#fff",
    color: kind === "help" ? "#8d5a2c" : kind === "resolved" ? "#3f7448" : "#6f7d6a",
    fontSize: 12,
    fontWeight: 650,
    padding: "0 8px",
    fontFamily: "inherit",
  } as const;
}

const mobileRecordTagEditorSelectStyle = {
  width: "fit-content",
  maxWidth: "100%",
  height: 28,
  borderRadius: 999,
  border: "1px solid #dfe8da",
  background: "#fff",
  color: "#536050",
  fontSize: 12,
  padding: "0 8px",
} as const;

const mobileEditMediaActionsStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  marginBottom: 10,
} as const;

const mobileEditMediaButtonStyle = {
  border: "1px solid #dbe9d6",
  borderRadius: 999,
  background: "#f8fbf6",
  color: "#4c7441",
  fontSize: 13,
  fontWeight: 600,
  padding: "8px 12px",
  cursor: "pointer",
} as const;

const mobileEditOverlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 2400,
  background: "rgba(30, 45, 30, 0.24)",
  display: "flex",
  alignItems: "flex-end",
  justifyContent: "center",
  padding: "64px 10px calc(68px + var(--app-safe-area-bottom))",
  boxSizing: "border-box",
} as const;

const mobileEditPanelStyle = {
  width: "100%",
  maxWidth: 560,
  maxHeight: "80vh",
  overflowY: "auto",
  border: "1px solid #dfe9d7",
  borderRadius: "22px 22px 18px 18px",
  background: "#fff",
  padding: 14,
  boxShadow: "0 -12px 36px rgba(41, 65, 35, 0.18)",
} as const;

const mobileEditHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  marginBottom: 10,
} as const;

const mobileEditCloseButtonStyle = {
  border: "1px solid #dfe7d9",
  borderRadius: 999,
  background: "#fff",
  color: "#5f6f5b",
  fontSize: 13,
  fontWeight: 700,
  padding: "7px 12px",
  cursor: "pointer",
} as const;

const mobileEditFieldStyle = {
  display: "grid",
  gap: 6,
  marginTop: 12,
} as const;

const mobileEditLabelStyle = {
  color: "#6f7b69",
  fontSize: 12,
  fontWeight: 700,
} as const;

const mobileEditInputStyle = {
  width: "100%",
  height: 38,
  borderRadius: 12,
  border: "1px solid #dfe8da",
  padding: "0 10px",
  fontSize: 14,
  boxSizing: "border-box",
} as const;

const mobileEditTextareaStyle = {
  width: "100%",
  minHeight: 120,
  borderRadius: 12,
  border: "1px solid #dfe8da",
  padding: 10,
  fontSize: 14,
  lineHeight: 1.6,
  resize: "vertical",
  boxSizing: "border-box",
} as const;

const mobileEditSaveButtonStyle = {
  width: "100%",
  height: 40,
  marginTop: 14,
  borderRadius: 999,
  border: "1px solid #b9d9b2",
  background: "#f2faef",
  color: "#2f6634",
  fontSize: 14,
  fontWeight: 800,
  cursor: "pointer",
} as const;

const mobileEditDeleteWrapStyle = {
  marginTop: 16,
  paddingTop: 12,
  borderTop: "1px solid #f1e1dd",
  display: "flex",
  justifyContent: "center",
} as const;

const mobileEditDeleteButtonStyle = {
  color: "#b33a2c",
  fontSize: "13px",
  fontWeight: 800,
  padding: "8px 12px",
} as const;

const mobileRecordTagListStyle = {
  gap: 5,
} as const;

const mobileRecordTagPillStyle = {
  fontSize: 11,
  padding: "3px 7px",
  borderRadius: 999,
  border: "1px solid #e4eadf",
  background: "#f8faf6",
  color: "#586656",
} as const;
