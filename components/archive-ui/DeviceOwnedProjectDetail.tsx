"use client";
import { useOwnerCounts } from "@/lib/owner-project-counts";
import { getDurationDays } from "@/lib/project-duration";

import { useLayoutEffect, useEffect, useState, type ReactNode } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import ArchiveCycleSettings from "@/components/archive-detail/ArchiveCycleSettings";
import ArchiveOwnerSettingsFields from "@/components/archive-detail/ArchiveOwnerSettingsFields";
import ArchiveRecordCard from "@/components/archive-detail/ArchiveRecordCard";
import PendingUploadRail, { type UploadFeedback } from "@/components/mobile/PendingUploadRail";
import ArchiveProjectDetailView from "@/components/archive-ui/ArchiveProjectDetailView";
import {
  archiveProjectDetailEmptyStateStyle,
  type ArchiveProjectDetailTabId,
} from "@/components/archive-ui/archiveProjectDetailLayout";
import type { LightboxImage, RecordItem } from "@/lib/archive-detail-types";
import { formatDate, getDayNumber } from "@/lib/archive-detail-utils";
import { formatLocalCycleDate } from "@/lib/archive-cycle-dates";
import { getArchiveCycleTerminology } from "@/lib/archive-cycle-terminology";
import type { MediaItem } from "@/lib/domain-types";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { LocalPhotoUrls } from "@/lib/local-photo-urls";
import {
  canAddLocalArchiveRecord,
  canEditLocalArchiveFields,
  canEditLocalArchiveRecord,
  isCloudOfflineCacheArchive,
  localArchiveToDetailArchive,
  localRecordToRecordItem,
} from "@/lib/local-archive-detail-adapters";
import {
  createLocalArchiveCycle,
  canEditPendingCloudCreateArchive,
  deleteLocalArchiveCycle,
  endLocalArchiveCycle,
  isPendingCloudSyncStatus,
  updateLocalArchiveCycleDates,
  updateLocalArchiveCycleName,
  updateLocalArchiveFields,
  updateLocalRecordFields,
  listVisibleLocalTaxonomyItems,
  type LocalTaxonomyItem,
  type LocalArchiveDetail,
  type LocalArchiveOwnerContext,
  type LocalRecordWithImages,
} from "@/lib/local-offline-db";
import { getLocalArchiveCategoryDepths } from "@/lib/archive-category-settings";
import { findOfflineGuideEntry, loadOfflineGuideDirectory } from "@/lib/offline-guide-directory";

export default function DeviceOwnedProjectDetail({
  detail,
  pendingPhotos,
  ownerContext,
  onBack,
  onChanged,
  onAddRecord,
  onDeleteArchive,
  onDeleteRecord,
  onEditPendingRecord, onUploadPendingRecord, uploadingPending, uploadFeedback,
  onTransferToCloud,
  extra,
  recordComposer,
  showFloatingAdd = true,
  androidCompactChrome = false,
  ownerLabel,
  loadingPreview,
  view: View = ArchiveProjectDetailView,
}: {
  detail: LocalArchiveDetail;
  pendingPhotos?: LocalArchiveDetail | null;
  ownerContext: LocalArchiveOwnerContext | null;
  loadingPreview?: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onAddRecord: () => void;
  onDeleteArchive: () => void;
  onDeleteRecord: (recordId: string) => void;
  onEditPendingRecord?: (id: string) => void;
  onUploadPendingRecord?: (id: string) => Promise<void>;
  uploadingPending?: boolean;
  uploadFeedback?: UploadFeedback;
  onTransferToCloud?: () => void;
  extra?: ReactNode;
  recordComposer?: ReactNode;
  showFloatingAdd?: boolean;
  androidCompactChrome?: boolean;
  ownerLabel?: string;
  view?: typeof ArchiveProjectDetailView;
}) {
  const { language, t } = useLanguage();
  const archiveCopy = t.archive;
  const workspaceCopy = t.archive_workspace;
  const recordCopy = t.record;
  const archive = detail.archive;
  const relatedName = archive.system_name || archive.species_name || "";
  const relatedPlant = archive.category === "plant" && relatedName ? findOfflineGuideEntry(loadOfflineGuideDirectory().filter(item => item.category === "plant"), encodeURIComponent(relatedName)) : undefined;
  const encyclopediaHref = archive.plant_id
    ? `/plant/${encodeURIComponent(archive.plant_id)}`
    : archive.plant_slug
      ? `/plant/${encodeURIComponent(archive.plant_slug)}`
      : relatedPlant ? `/plant/${encodeURIComponent(relatedPlant.plantId || relatedPlant.plantSlug || relatedPlant.label)}` : null;
  const isCloudCache = isCloudOfflineCacheArchive(archive);
  const counts = useOwnerCounts(ownerContext?.userId, isCloudCache && archive.local_owner_user_id === ownerContext?.userId ? archive.source_cloud_archive_id : null);
  const pendingCreate = archive.sync?.operation_kind === "create-archive" && !archive.source_cloud_archive_id;
  const projectBadge = pendingCreate ? (language === "zh" ? "项目待上传" : "Project pending upload")
    : isCloudCache ? workspaceCopy.cloud_cache_copy : archiveCopy.local_project;
  const canEditArchive = canEditLocalArchiveFields(archive, ownerContext) && (!pendingCreate || (
    canEditPendingCloudCreateArchive(archive) && !archive.local_cloud_transfer &&
    Boolean(ownerContext?.userId && ownerContext.userId === archive.local_owner_user_id)
  ));
  const canAddRecord = canAddLocalArchiveRecord(archive);
  const cycleEnabled = !pendingCreate && Boolean(archive.cycle_enabled);
  const [activeDetailTab, setActiveDetailTab] = useState<ArchiveProjectDetailTabId>("records");
  const [busy, setBusy] = useState(false);
  const [recordItems, setRecordItems] = useState<RecordItem[]>([]);
  const [lightboxImages, setLightboxImages] = useState<LightboxImage[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxRecord, setLightboxRecord] = useState<RecordItem | null>(null);
  const [recordToDelete, setRecordToDelete] = useState<LocalRecordWithImages | null>(null);
  const [deleteArchiveTarget, setDeleteArchiveTarget] = useState<{ archiveId: string; ownerId: string | null } | null>(null);
  const [recordDeleteScope, setRecordDeleteScope] = useState<{ archiveId: string; ownerId: string | null } | null>(null);
  const currentOwnerId = ownerContext?.userId || null;
  const canConfirmArchiveDelete = !isCloudCache && canEditArchive && !busy &&
    deleteArchiveTarget?.archiveId === archive.id && deleteArchiveTarget.ownerId === currentOwnerId;
  const confirmedRecord = (!isCloudCache || recordToDelete?.sync.operation_kind === "create-record") && !busy && recordToDelete &&
    recordDeleteScope?.archiveId === archive.id && recordDeleteScope.ownerId === currentOwnerId
    ? detail.records.find((item) => item.id === recordToDelete.id &&
        canEditLocalArchiveRecord(archive, item, ownerContext))
    : undefined;
  useEffect(() => {
    setDeleteArchiveTarget(null);
    setRecordDeleteScope(null);
    setRecordToDelete(null);
  }, [archive.id, currentOwnerId]);
  const [taxonomy, setTaxonomy] = useState<LocalTaxonomyItem[]>([]);
  useEffect(() => {
    let active = true;
    void listVisibleLocalTaxonomyItems(ownerContext).then((rows) => { if (active) setTaxonomy(rows); });
    return () => { active = false; };
  }, [ownerContext, detail]);
  const subTags = taxonomy.filter((row) => row.kind === "subcategory" && row.category === archive.category)
    .map((row) => ({ id: row.label, name: row.label, category: archive.category,
      user_id: ownerContext?.userId || "", created_at: row.created_at }));
  const groupTags = taxonomy.filter((row) => row.kind === "group" && row.category === archive.category)
    .map((row) => ({ id: row.label, name: row.label, sub_tag_id: row.subcategory || "",
      user_id: ownerContext?.userId || "", created_at: row.created_at }));
  const maxDepth = isCloudCache ? 3 : getLocalArchiveCategoryDepths(ownerContext?.userId)[archive.category];

  const [photos] = useState(() => new LocalPhotoUrls());
  useLayoutEffect(() => () => photos.releaseExcept(), [photos]);
  useLayoutEffect(() => {
    const urls = photos.begin(currentOwnerId || "", archive.id);
    // The cloud cache and the upload queue can have different local IDs.
    // Join only for display. All edit/delete actions still use the original detail.
    const queue = androidCompactChrome && isCloudCache && ownerContext?.userId &&
      archive.local_owner_user_id === ownerContext.userId &&
      pendingPhotos?.archive.local_owner_user_id === ownerContext.userId &&
      archive.source_cloud_archive_id && pendingPhotos.archive.source_cloud_archive_id === archive.source_cloud_archive_id &&
      pendingPhotos.archive.id !== archive.id ? pendingPhotos : null;
    const items = detail.records.map((record) => {
      const cloudId = record.sync.cloud_record_id;
      const queued = cloudId && queue ? queue.records.find(r =>
        r.archive_id === queue.archive.id && r.sync.cloud_record_id === cloudId) : undefined;
      const images = [...record.images];
      for (const photo of queued?.images || []) {
        if (photo.archive_id !== queue?.archive.id || photo.record_id !== queued?.id ||
            !isPendingCloudSyncStatus(photo.sync.status) ||
            (photo.sync.cloud_record_id && photo.sync.cloud_record_id !== cloudId)) continue;
        const existing = images.findIndex(i => i.id === photo.id ||
          (i.sync.cloud_media_id && i.sync.cloud_media_id === (photo.sync.cloud_media_id || photo.sync.client_operation_id)));
        if (existing < 0) images.push(photo);
        else if (!images[existing].blob?.size) images[existing] = photo;
      }
      images.sort((a,b) => a.sort_order - b.sort_order);
      const imageUrls = images.map(urls.read);
      return localRecordToRecordItem({ ...record, images }, imageUrls);
    });
    setRecordItems(items);
    urls.finish();
  }, [photos, currentOwnerId, detail, pendingPhotos, ownerContext?.userId, androidCompactChrome, isCloudCache, archive]);

  const cycleTerminology = getArchiveCycleTerminology(archive.category, language);
  const startTime = detail.records.length
    ? detail.records[detail.records.length - 1]?.record_time || archive.created_at
    : archive.created_at;
  const latestUpdate = detail.records[0]?.record_time || archive.updated_at || archive.created_at;
  const ongoingDays = getDurationDays(archive.created_at, archive.ended_at, archive.status);
  const localCategoryLabel =
    archive.category === "plant"
      ? archiveCopy.categories.plant_label
      : archive.category === "system"
        ? archiveCopy.categories.system_label
        : archive.category === "insect_fish"
          ? archiveCopy.categories.insect_fish_label
          : archiveCopy.categories.other_label;
  const localArchiveRecordShell = localArchiveToDetailArchive(
    archive,
    detail.records.length,
    projectBadge,
  );
  const cycleOptions = (archive.cycles || []).map((cycle) => ({
    id: cycle.id,
    label: `${cycle.display_name || cycleTerminology.cycleLabel(cycle.cycle_no)} (${cycle.status === "active" ? archiveCopy.ongoing : archiveCopy.ended} · ${formatLocalCycleDate(cycle.started_at)})`,
  }));
  const lightboxMetaText = lightboxRecord ? formatDate(lightboxRecord.record_time) : "";
  const lightboxDayText = lightboxRecord
    ? `${recordCopy.day_prefix} ${getDayNumber(startTime, lightboxRecord.record_time)}${recordCopy.day_suffix ? ` ${recordCopy.day_suffix}` : ""}`
    : "";

  async function change(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  function openLightbox(mediaItems: MediaItem[], imageIndex: number, record: RecordItem) {
    if (isCloudCache) return;
    const images = mediaItems
      .map((item, index) => ({
        id: item.id,
        recordId: item.record_id,
        url: item.display_url || item.url || item.file_url || "",
        alt: item.original_filename || `${recordCopy.local_image_alt} ${index + 1}`,
      }))
      .filter((item) => Boolean(item.url));
    if (!images.length) return;
    setLightboxImages(images);
    setLightboxIndex(Math.max(0, Math.min(imageIndex, images.length - 1)));
    setLightboxRecord(record);
  }

  const pendingRecordCount = detail.records.filter((record) =>
    isPendingCloudSyncStatus(record.sync.status) ||
    record.images.some(image => isPendingCloudSyncStatus(image.sync.status)),
  ).length;
  const archiveDisplayName = archive.system_name || archive.species_name || "";

  return (
    <View
      archive={localArchiveRecordShell}
      loadingPreview={loadingPreview}
      records={recordItems}
      cycles={cycleEnabled ? ((archive.cycles || []) as never) : []}
      cycleEnabled={cycleEnabled}
      mode="owner"
      capabilities={{
        canFollow: false,
        canWriteArchive: canEditArchive,
        canAddRecord,
        canManageCycle: canEditArchive && cycleEnabled,
        canDeleteArchive: canEditArchive && !isCloudCache,
        canToggleVisibility: false,
      }}
      isMobileViewport
      stickyMobileChrome={androidCompactChrome}
      pendingTitleLabel={androidCompactChrome && pendingCreate && isPendingCloudSyncStatus(archive.sync.status) ? projectBadge : undefined}
      language={language}
      copy={archiveCopy}
      username={ownerLabel || ownerContext?.email || archiveCopy.default_user}
      profileExtra={androidCompactChrome ? <span style={{color:"#285637"}}>{ownerLabel || archiveCopy.default_user}</span> : undefined}
      archiveDisplayName={archiveDisplayName}
      archiveCategoryLabel={localCategoryLabel}
      archiveSubcategoryLabel={archive.subcategory || null}
      archiveGroupLabel={archive.group_name || null}
      encyclopediaHref={encyclopediaHref}
      systemNameMode="text"
      latestUpdate={latestUpdate}
      recordCount={detail.records.length}
      viewCount={counts?.views ?? 0}
      followerCount={counts?.followers ?? 0}
      durationDays={ongoingDays}
      statusDetail={pendingRecordCount > 0
        ? (language === "zh" ? `${pendingRecordCount}条记录待上传` : `${pendingRecordCount} ${pendingRecordCount === 1 ? "record" : "records"} pending upload`)
        : null}
      activeTab={activeDetailTab}
      onTabChange={setActiveDetailTab}
      experienceTabLabel={
        language === "en"
          ? `${archiveCopy.experience_cards} (0)`
          : `${archiveCopy.experience_cards}（0）`
      }
      experienceContent={
        <div style={archiveProjectDetailEmptyStateStyle}>
          <div>{t.experience.no_cards}</div>
        </div>
      }
      headerFallbackHref="/archive"
      headerBackLabel={t.nav.back}
      onHeaderBack={onBack}
      onToggleArchiveVisibility={() => undefined}
      onToggleArchiveStatus={() => {
        if (isCloudCache) return;
        void change(() => updateLocalArchiveFields(archive.id, {
          status: archive.status === "ended" ? "active" : "ended",
          ended_at: archive.status === "ended" ? null : new Date().toISOString(),
        }, ownerContext));
      }}
      onDeleteArchive={() => { if (!isCloudCache && canEditArchive && !busy) setDeleteArchiveTarget({ archiveId: archive.id, ownerId: currentOwnerId }); }}
      onSaveTitle={async (nextTitle) => {
        await updateLocalArchiveFields(archive.id, { title: nextTitle }, ownerContext);
        await onChanged();
      }}
      onSaveCategory={async (nextCategory) => {
        await updateLocalArchiveFields(archive.id, { category: nextCategory }, ownerContext);
        await onChanged();
      }}
      onSaveSystemName={async (value) => {
        await updateLocalArchiveFields(archive.id, {
          system_name: value.name,
          species_name: value.name,
        }, ownerContext);
        await onChanged();
      }}
      onSaveSource={async (nextSource) => {
        await updateLocalArchiveFields(archive.id, { source: nextSource }, ownerContext);
        await onChanged();
      }}
      onSaveNote={async (nextNote) => {
        await updateLocalArchiveFields(archive.id, { note: nextNote }, ownerContext);
        await onChanged();
      }}
      onSaveArchiveSummary={async (nextSummary) => {
        await updateLocalArchiveFields(archive.id, { archive_summary: nextSummary }, ownerContext);
        await onChanged();
      }}
      onSavePlantingRegion={async (region) => {
        await updateLocalArchiveFields(archive.id, { planting_region: region }, ownerContext);
        await onChanged();
      }}
      storageLabel={isCloudCache ? archiveCopy.device : undefined}
      storageTone="device"
      visibilityLabel={projectBadge}
      mobileOwnerSettings={
        <>
          <ArchiveOwnerSettingsFields
            category={archive.category}
            subTagId={archive.subcategory || null}
            groupTagId={archive.group_name || null}
            subTags={subTags}
            groupTags={groupTags}
            maxDepth={pendingCreate ? 1 : maxDepth}
            ended={archive.status === "ended"}
            isPublic={pendingCreate && archive.migration_visibility === "public"}
            canWrite={canEditArchive && !busy}
            busy={busy}
            showVisibility={pendingCreate}
            onTogglePublic={() => void change(() => updateLocalArchiveFields(archive.id, { migration_visibility: archive.migration_visibility === "public" ? "private" : "public" }, ownerContext))}
            footerAction={onTransferToCloud && !isCloudCache ? {
              label: language === "zh" ? "上传到云端" : "Upload to cloud",
              onClick: onTransferToCloud,
              disabled: busy,
            } : undefined}
            onChangeSubcategory={(value) => { void change(() => updateLocalArchiveFields(archive.id,
              { subcategory: value || null, group_name: null }, ownerContext)); }}
            onChangeGroup={(value) => { void change(() => updateLocalArchiveFields(archive.id,
              { group_name: value || null }, ownerContext)); }}
            onToggleEnded={() => {
              if (isCloudCache) return;
              void change(() => updateLocalArchiveFields(archive.id, {
                status: archive.status === "ended" ? "active" : "ended",
                ended_at: archive.status === "ended" ? null : new Date().toISOString(),
              }, ownerContext));
            }}
          />
          {canEditArchive && !pendingCreate ? (
            <ArchiveCycleSettings
              key={archive.id}
              enabled={cycleEnabled}
              busy={busy}
              onSave={async ({ enabled }) => {
                await change(() => updateLocalArchiveFields(archive.id, { cycle_enabled: enabled }, ownerContext));
              }}
            />
          ) : null}
        </>
      }
      timelineBusy={busy}
      onStartCycle={canEditArchive && cycleEnabled && !isCloudCache
        ? (startedAt) => change(() => createLocalArchiveCycle(archive.id, startedAt, ownerContext))
        : undefined}
      onEndCycle={canEditArchive && cycleEnabled
        ? (cycle, endedAt) => change(() => endLocalArchiveCycle(archive.id, cycle.id, endedAt, ownerContext))
        : undefined}
      onUpdateCycleDates={canEditArchive && cycleEnabled
        ? (cycle, dates) => change(() => updateLocalArchiveCycleDates(
          archive.id,
          cycle.id,
          { started_at: dates.startedAt, ended_at: dates.endedAt },
          ownerContext,
        ))
        : undefined}
      onRenameCycle={canEditArchive && cycleEnabled
        ? (cycle, displayName) => change(() => updateLocalArchiveCycleName(archive.id, cycle.id, displayName, ownerContext))
        : undefined}
      onDeleteCycle={canEditArchive && cycleEnabled && !isCloudCache
        ? async (cycle) => {
            await deleteLocalArchiveCycle(archive.id, cycle.id, ownerContext);
            await onChanged();
            return true;
          }
        : undefined}
      emptyRecordsText={pendingCreate || isCloudCache ? (language === "zh" ? "还没有记录，添加第一条记录。" : "Add the first record.") : recordCopy.no_local_records}
      renderRecord={(record, index) => {
        const source = detail.records.find((item) => item.id === record.id);
        const feedback = uploadFeedback && (uploadFeedback.recordId === record.id || uploadFeedback.progress?.recordId === record.id) ? uploadFeedback : undefined;
        const editable = source ? canEditLocalArchiveRecord(archive, source, ownerContext) : false;
        const pending = source && (isPendingCloudSyncStatus(source.sync.status) || source.images.some(image => isPendingCloudSyncStatus(image.sync.status)));
        const unattempted = pending && source.sync.status === "pending-cloud-sync" && !source.sync.attempt_count;
        return (<div key={record.id}>
          <ArchiveRecordCard
            key={record.id}
            variant="local"
            androidEditPanel={androidCompactChrome}
            showLocalStatus={!isCloudCache && archive.sync?.operation_kind !== "create-archive"}
            archive={localArchiveRecordShell}
            item={record}
            index={index}
            latestProgressLabel={androidCompactChrome ? (language === "zh" ? "最新" : "Latest") : undefined}
            mode={editable && !pending ? "owner" : "viewer"}
            imageTransfer={feedback?.progress}
            pendingUploadSlot={pending ? <PendingUploadRail language={language} label={language === "zh" ? "上传" : "Upload"} pendingLabel={language === "zh" ? "记录待上传" : "Record pending upload"} busy={uploadingPending} onUpload={onUploadPendingRecord ? () => void onUploadPendingRecord(record.id) : undefined} feedback={feedback} /> : undefined}
            pendingActions={pending && onEditPendingRecord ? [
              {label: language === "zh" ? "编辑" : "Edit", disabled: !unattempted || uploadingPending, onClick: () => onEditPendingRecord(record.id)},
              {label: language === "zh" ? "删除" : "Delete", danger: true, disabled: !unattempted || source.sync.operation_kind !== "create-record" || uploadingPending,
                onClick: () => { setRecordDeleteScope({ archiveId: archive.id, ownerId: currentOwnerId }); setRecordToDelete(source); }}
            ] : undefined}
            startTime={startTime}
            isHighlighted={false}
            sameTagLinks={[]}
            isMobileViewport
            canOpenMediaLightbox={!isCloudCache}
            onOpenLightbox={openLightbox}
            onDeleteMedia={async () => undefined}
            onVisibilityChange={async () => undefined}
            onSetHelpStatus={async () => undefined}
            onRemoveTag={() => undefined}
            onAddTag={async () => undefined}
            onRecordUpdated={editable ? async (recordId, patch) => {
              await updateLocalRecordFields(recordId, {
                location: patch.location,
                note: typeof patch.note === "string" ? patch.note : undefined,
                record_time: typeof patch.record_time === "string" ? patch.record_time : undefined,
              }, ownerContext);
              await onChanged();
            } : undefined}
            onNoteSaved={async () => undefined}
            onRecordDeleted={editable && !isCloudCache ? (recordId) => {
              const target = detail.records.find((item) => item.id === recordId);
              if (target && !busy) {
                setRecordDeleteScope({ archiveId: archive.id, ownerId: currentOwnerId });
                setRecordToDelete(target);
              }
            } : undefined}
            cycleOptions={cycleOptions}
            onCycleChange={editable ? async (recordId, cycleId) => {
              await updateLocalRecordFields(recordId, { cycle_id: cycleId }, ownerContext);
              await onChanged();
            } : undefined}
          />
        </div>);
      }}
      lightbox={lightboxImages.length > 0 ? {
        images: lightboxImages,
        index: lightboxIndex,
        onChange: setLightboxIndex,
        metaText: lightboxMetaText,
        dayText: lightboxDayText,
        note: lightboxRecord?.note || "",
        onClose: () => {
          setLightboxImages([]);
          setLightboxIndex(0);
          setLightboxRecord(null);
        },
      } : null}
      recordComposer={recordComposer}
      extra={extra}
      floatingAddLabel={recordCopy.add_record_short}
      onFloatingAdd={showFloatingAdd ? onAddRecord : undefined}
      dialogs={
        <>
          <ConfirmDialog
            open={Boolean(confirmedRecord)}
            title={recordCopy.delete_local_record_title}
            message={recordCopy.delete_local_record_message}
            confirmText={recordCopy.confirm_delete}
            danger
            onClose={() => { setRecordToDelete(null); setRecordDeleteScope(null); }}
            onConfirm={() => {
              const target = confirmedRecord;
              setRecordToDelete(null);
              setRecordDeleteScope(null);
              if (target) onDeleteRecord(target.id);
            }}
          />
          <ConfirmDialog
            open={Boolean(canConfirmArchiveDelete)}
            title={archiveCopy.delete_local_project}
            message={archiveCopy.delete_local_project_message}
            confirmText={archiveCopy.confirm_delete_project}
            danger
            onClose={() => setDeleteArchiveTarget(null)}
            onConfirm={() => {
              setDeleteArchiveTarget(null);
              if (canConfirmArchiveDelete) onDeleteArchive();
            }}
          />
        </>
      }
    />
  );
}
