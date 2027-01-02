"use client";

import { useEffect, useState } from "react";
import { normalizeLocalImageBlob } from "@/lib/local-image-blob";
import { supabase } from "@/lib/supabase";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import ArchiveRecordCard from "@/components/archive-detail/ArchiveRecordCard";
import PendingUploadRail, { type UploadFeedback } from "@/components/mobile/PendingUploadRail";
import ArchiveLightbox from "@/components/archive-detail/ArchiveLightbox";
import { localArchiveToDetailArchive, localRecordToRecordItem } from "@/lib/local-archive-detail-adapters";
import type { LightboxImage } from "@/lib/archive-detail-types";
import {
  cancelNeverUploadedCloudRecord,
  getLocalArchiveDetail,
  isPendingCloudSyncStatus,
  type LocalArchiveDetail,
  type LocalArchiveOwnerContext,
  type LocalRecordWithImages,
} from "@/lib/local-offline-db";

function pendingRecord(record: LocalRecordWithImages) {
  return isPendingCloudSyncStatus(record.sync.status) ||
    record.images.some((image) => isPendingCloudSyncStatus(image.sync.status));
}

// A new record may be cancelled only before ANY server attempt or cloud receipt.
// The local storage operation re-validates these conditions atomically.
function safelyCancelable(record: LocalRecordWithImages) {
  return record.sync.status === "pending-cloud-sync" &&
    record.sync.operation_kind === "create-record" &&
    (record.sync.attempt_count || 0) === 0 &&
    !record.sync.cloud_record_id &&
    record.images.every((image) =>
      image.sync.status === "pending-cloud-sync" &&
      image.sync.operation_kind === "upload-image" &&
      (image.sync.attempt_count || 0) === 0 &&
      !image.sync.cloud_media_id &&
      !image.sync.cloud_media_url);
}

export default function AndroidPendingRecordReview({
  archiveId, owner, language, onChanged, defaultExpanded = false, focused = false, onEditRecord, onUploadRecord, uploadFeedback,
}: {
  archiveId: string;
  owner: LocalArchiveOwnerContext;
  language: "zh" | "en";
  onChanged?: () => void | Promise<void>;
  defaultExpanded?: boolean;
  focused?: boolean;
  onEditRecord?: (recordId: string) => void;
  onUploadRecord?: (recordId: string) => Promise<void>;
  uploadFeedback?: UploadFeedback;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded || focused);
  const [detail, setDetail] = useState<LocalArchiveDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ recordId: string; archiveId: string; ownerId: string } | null>(null);
  const [error, setError] = useState("");
  const [imageUrls, setImageUrls] = useState<Map<string, string>>(() => new Map());
  const [lightbox, setLightbox] = useState<{ images: LightboxImage[]; index: number; note: string } | null>(null);

  useEffect(() => {
    const urls = new Map<string, string>();
    for (const record of detail?.records || []) {
      if (!pendingRecord(record)) continue;
      for (const image of record.images) {
        const blob = normalizeLocalImageBlob(image.blob, image.mime_type);
        if (blob) {
          urls.set(image.id, URL.createObjectURL(blob));
        }
      }
    }
    setImageUrls(urls);
    return () => { for (const url of urls.values()) URL.revokeObjectURL(url); };
  }, [detail]);

  useEffect(() => {
    if (!expanded || !owner.userId) return;
    let active = true;
    setLoading(true);
    setError("");
    void getLocalArchiveDetail(archiveId, owner).then((value) => {
      if (active) setDetail(value?.archive.local_owner_user_id === owner.userId ? value : null);
    }).catch((reason) => {
      if (active) setError(language === "zh" ? "待上传记录读取失败，请重新打开。" : "Unable to load pending records. Reopen this page.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [expanded, archiveId, owner.userId]);

  const pending = (detail?.records || []).filter(pendingRecord);
  const confirmRecord = confirmTarget && owner.userId &&
    confirmTarget.ownerId === owner.userId && confirmTarget.archiveId === archiveId &&
    detail?.archive.id === archiveId && detail.archive.local_owner_user_id === owner.userId && !busyId
    ? pending.find((record) => record.id === confirmTarget.recordId && safelyCancelable(record))
    : undefined;

  useEffect(() => { setConfirmTarget(null); setLightbox(null); }, [archiveId, owner.userId]);
  async function upload(record: LocalRecordWithImages) {
    if (!onUploadRecord || busyId) return;
    setBusyId(record.id);
    setError("");
    try {
      await onUploadRecord(record.id);
      const next = await getLocalArchiveDetail(archiveId, owner);
      setDetail(next?.archive.local_owner_user_id === owner.userId ? next : null);
      await onChanged?.();
    } catch (reason) {
      setError(language === "zh" ? "暂时无法更新，本机记录已保留。" : "Could not refresh. Your local record is still saved.");
    } finally { setBusyId(null); }
  }

  async function cancel(record: LocalRecordWithImages) {
    if (!owner.userId || busyId || !safelyCancelable(record) ||
      detail?.archive.id !== archiveId || detail.archive.local_owner_user_id !== owner.userId) return;
    setBusyId(record.id);
    setError("");
    try {
      // Owner must be the current verified cloud user; never use remembered identity.
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || data.user?.id !== owner.userId) {
        throw Error(language === "zh" ? "登录账号未通过验证，已保留记录。" : "Account not verified; record retained.");
      }
      await cancelNeverUploadedCloudRecord(record.id, owner);
      const next = await getLocalArchiveDetail(archiveId, owner);
      setDetail(next?.archive.local_owner_user_id === owner.userId ? next : null);
      setSelectedId(null);
      await onChanged?.();
    } catch (reason) {
      setError((language === "zh" ? "未能确认安全删除，记录已保留。" : "Cancellation was not verified; record retained."));
    } finally {
      setBusyId(null);
    }
  }

  return <section data-w5-pending-record-review="true">
    {!focused ? <button type="button" aria-expanded={expanded}
      onClick={() => { setExpanded((open) => !open); setSelectedId(null); setConfirmTarget(null); }}>
      {language === "zh"
        ? (expanded ? "收起待上传记录" : "查看待上传记录")
        : (expanded ? "Hide pending records" : "View pending records only")}
    </button> : null}
    {expanded ? (
      <div style={{ padding: "8px 0" }}>
        {!loading && !error && pending.length === 0 ? (
          <p role="status">{language === "zh" ? "暂无待上传记录。" : "No pending records; project changes may still be pending."}</p>
        ) : null}
        {pending.map((record) => {
          const opened = focused || selectedId === record.id;
          const outstandingPhotos = record.images.filter((image) =>
            isPendingCloudSyncStatus(image.sync.status)).length;
          const feedback = uploadFeedback && (uploadFeedback.recordId === record.id || uploadFeedback.progress?.recordId === record.id) ? uploadFeedback : undefined;
          return <div key={record.id} data-w5-pending-record-id={record.id}
            style={focused ? undefined : { borderTop: "1px solid #dfe7dc", padding: "9px 0" }}>
            {!focused && <button type="button" onClick={() => setSelectedId(opened ? null : record.id)}
              aria-expanded={opened} style={{ display: "block", textAlign: "left", width: "100%" }}>
              {(record.note || "").trim().slice(0, 45) ||
                (language === "zh" ? "未填写文字的记录" : "Record without text")}
              {" · "}{outstandingPhotos}{language === "zh" ? "张照片待上传" : " photos pending"}
              {" · "}{language === "zh" ? "待上传" : "Pending upload"}
            </button>}
            {opened && detail ? <ArchiveRecordCard
              archive={localArchiveToDetailArchive(detail.archive, detail.records.length, detail.archive.title)}
              item={localRecordToRecordItem(record, record.images.map(image => imageUrls.get(image.id) || ""))}
              index={pending.indexOf(record)}
              mode="viewer" variant="local" showLocalStatus={false} isMobileViewport
              startTime={detail.archive.created_at} isHighlighted={false} sameTagLinks={[]}
              onOpenLightbox={(media, index, item) => {
                const images = media.map(m => ({id: m.id, recordId: m.record_id, url: m.display_url || m.url || "", alt: m.original_filename || ""})).filter(m => m.url);
                if (images.length) setLightbox({images, index, note: item.note || ""});
              }}
              onDeleteMedia={async () => {}} onVisibilityChange={async () => {}} onSetHelpStatus={async () => {}}
              onRemoveTag={() => {}} onAddTag={async () => {}}
              imageTransfer={feedback?.progress}
              pendingUploadSlot={<PendingUploadRail language={language} label={language === "zh" ? "上传" : "Upload"} pendingLabel={language === "zh" ? "记录待上传" : "Record pending upload"} busy={Boolean(busyId)} onUpload={onUploadRecord ? () => void upload(record) : undefined} feedback={feedback} />}
              pendingActions={[
                {label: language === "zh" ? "编辑" : "Edit", disabled: !onEditRecord || record.sync.status !== "pending-cloud-sync" || Boolean(record.sync.attempt_count) || Boolean(busyId), onClick: () => onEditRecord?.(record.id)},
                {label: language === "zh" ? "删除" : "Delete", danger: true, disabled: !safelyCancelable(record) || Boolean(busyId), onClick: () => {
                  if (owner.userId && !busyId && safelyCancelable(record)) setConfirmTarget({ recordId: record.id, archiveId, ownerId: owner.userId });
                }}
              ]} /> : null}
          </div>;
        })}
        {error ? <p role="alert">{error}</p> : null}
      </div>
    ) : null}
    {lightbox && <ArchiveLightbox images={lightbox.images} index={lightbox.index} isMobileViewport note={lightbox.note}
      onChange={index => setLightbox(value => value ? {...value, index} : null)} onClose={() => setLightbox(null)} />}
    <AppConfirmDialog
      open={Boolean(confirmRecord)}
      title={language === "zh" ? "删除待上传记录" : "Delete pending record"}
      message={language === "zh"
        ? "确定取消这条从未上传的记录及其照片？删除后不能恢复。"
        : "Cancel this never-uploaded record and photos? This cannot be undone."}
      cancelLabel={language === "zh" ? "取消" : "Cancel"}
      confirmLabel={language === "zh" ? "删除" : "Delete"}
      destructive
      onCancel={() => setConfirmTarget(null)}
      onConfirm={() => {
        const record = confirmRecord;
        setConfirmTarget(null);
        if (record) void cancel(record);
      }}
    />
  </section>;
}
