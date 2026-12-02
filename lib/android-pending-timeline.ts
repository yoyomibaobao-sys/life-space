import { isPendingCloudSyncStatus, type LocalArchiveDetail, type LocalRecordWithImages } from "@/lib/local-offline-db";
import { localRecordToRecordItem } from "@/lib/local-archive-detail-adapters";
import type { RecordItem } from "@/lib/archive-detail-types";

export function hasPendingRecordWork(record: LocalRecordWithImages) {
  return isPendingCloudSyncStatus(record.sync.status) || record.images.some(image => isPendingCloudSyncStatus(image.sync.status));
}

export function canCancelPendingTimelineRecord(record: LocalRecordWithImages) {
  return record.sync.status === "pending-cloud-sync" && record.sync.operation_kind === "create-record" &&
    !record.sync.attempt_count && !record.sync.cloud_record_id &&
    record.images.every(image => image.sync.status === "pending-cloud-sync" && image.sync.operation_kind === "upload-image" &&
      !image.sync.attempt_count && !image.sync.cloud_media_id && !image.sync.cloud_media_url);
}

// Projection only: neither the queue nor cached/cloud records are mutated.
export function mergeAndroidPendingTimeline(cloud: RecordItem[], detail: LocalArchiveDetail | null | undefined, ownerId: string, archiveId: string) {
  const pending = new Map<string, LocalRecordWithImages>();
  const rows = new Map(cloud.map(record => [record.id, record]));
  if (detail?.archive.local_owner_user_id === ownerId && detail.archive.source_cloud_archive_id === archiveId && !detail.archive.trashed_at) {
    for (const record of detail.records) {
      if (record.archive_id !== detail.archive.id || !hasPendingRecordWork(record)) continue;
      const id = record.sync.cloud_record_id || record.id;
      const existing = rows.get(id);
      const local = localRecordToRecordItem(record, []);
      const cycle = detail.archive.cycles?.find(item => item.id === record.cycle_id);
      const cycleId = cycle?.source_cloud_cycle_id || record.cycle_id || null;
      rows.set(id, { ...existing, ...local, id, cycle_id: cycleId, media: existing?.media || [] });
      pending.set(id, record);
    }
  }
  const records = [...rows.values()].sort((a,b) => (Date.parse(b.record_time)||0) - (Date.parse(a.record_time)||0) || a.id.localeCompare(b.id));
  return { records, pending };
}
