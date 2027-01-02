import { createImageThumbnailFile, standardizeRecordPhotoFile } from "@/lib/image-compression";
import {
  clearPendingCloudSyncPromptIfComplete,
  convertPendingCloudProjectToOfflineCache,
  getLocalArchiveDetail,
  isPendingCloudCreateArchive,
  isPendingCloudSyncStatus,
  listPendingCloudSyncSummaries,
  persistLocalCloudArchiveMapping,
  preparePendingCloudSyncQueue,
  updateLocalArchiveCloudSyncOperation,
  updateLocalImageCloudSyncOperation,
  updateLocalRecordCloudSyncOperation,
  type LocalArchive,
  discardVerifiedPendingArchiveEdit,
  type VerifiedCloudArchiveForDiscard,
  discardVerifiedPendingRecordEdit,
  type VerifiedCloudRecordForDiscard,
  type LocalArchiveDetail,
  type LocalArchiveOwnerContext,
  type LocalImage,
  type LocalRecordWithImages,
} from "@/lib/local-offline-db";
import { normalizePlantingRegion } from "@/lib/planting-region";
import { getAndroidConnectivitySnapshot, isAndroidOnline, recheckAndroidConnectivity } from "@/lib/android-connectivity";
import {
  assertRecordPhotoAttachmentsVerified,
  isDefiniteStorageUploadRejection,
  photoByteProgress, uploadMediaStorageObject,
} from "@/lib/media-storage-upload";
import {
  reserveStorageUpload,
  settleStorageUploadReservation,
  type StorageUploadReservation,
} from "@/lib/storage-usage";
import { supabase } from "@/lib/supabase";

// User-initiated undo for a *never attempted* project-field overlay. This
// fetches an authenticated cloud baseline and only changes its local copy.
export async function discardUnattemptedPendingArchiveEdit(
  localArchiveId: string, ownerContext: LocalArchiveOwnerContext
) {
  if (!isAndroidOnline()) throw Error("请联网核对云端原件后再放弃修改。");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user || auth.user.id !== ownerContext.userId) {
    throw Error("当前登录账号不匹配，已保留本机修改。");
  }
  const detail = await getLocalArchiveDetail(localArchiveId, ownerContext);
  const cloudId = cleanText(detail?.archive.source_cloud_archive_id);
  if (!cloudId) throw Error("云端项目身份不明确，不能放弃修改。");
  const { data, error } = await supabase.from("archives")
    .select("id,user_id,title,category,system_name,species_name_snapshot,species_id,source,planting_region,note,archive_summary,cycle_enabled,next_cycle_name,status,ended_at")
    .eq("id", cloudId).eq("user_id", ownerContext.userId)
    .maybeSingle();
  if (error || !data || data.user_id !== ownerContext.userId) {
    throw Error("不能验证云端原件，已保留待上传修改。");
  }
  return discardVerifiedPendingArchiveEdit(localArchiveId, ownerContext,
    data as VerifiedCloudArchiveForDiscard);
}

// Deliberate user action only. No remote DELETE, record trash or media mutation.
// Location and cycle overlays are conservatively rejected inside local DB.
export async function discardUnattemptedPendingRecordEdit(
  localArchiveId: string,
  localRecordId: string,
  ownerContext: LocalArchiveOwnerContext
) {
  if (!isAndroidOnline()) throw Error("请联网核对云端记录后再撤销修改。");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user || auth.user.id !== ownerContext.userId) {
    throw Error("当前账号与记录所有者不一致。");
  }
  const detail = await getLocalArchiveDetail(localArchiveId, ownerContext);
  const record = detail?.records.find((row) => row.id === localRecordId);
  const cloudArchiveId = cleanText(detail?.archive.source_cloud_archive_id);
  const cloudRecordId = cleanText(record?.sync.cloud_record_id);
  if (!cloudArchiveId || !isStableCloudOperationId(cloudRecordId)) {
    throw Error("原云记录身份不明确，已保留修改。");
  }
  const { data, error } = await supabase.from("records")
    .select("id,archive_id,user_id,note,record_time,visibility")
    .eq("id", cloudRecordId!)
    .eq("archive_id", cloudArchiveId)
    .eq("user_id", ownerContext.userId)
    .is("trashed_at", null)
    .maybeSingle();
  if (error || !data || data.user_id !== ownerContext.userId ||
      data.archive_id !== cloudArchiveId) {
    throw Error("不能确认远端原记录，已保留本机修改。");
  }
  return discardVerifiedPendingRecordEdit(localRecordId, ownerContext,
    data as VerifiedCloudRecordForDiscard);
}

// Safe, read-only reconciliation of a write whose remote receipt is unknown.
// Missing rows or metadata-only media hits NEVER authorize deletion: RLS,
// replication lag, object storage and reservations can hide a committed write.
export async function inspectUnknownPendingReceipt(params: {
  localArchiveId: string;
  ownerContext: LocalArchiveOwnerContext;
  type: "archive" | "record" | "image";
  localItemId?: string;
}): Promise<{ status: "confirmed" | "unconfirmed" | "conflict"; canDelete: false }> {
  const blocked = (status: "confirmed" | "unconfirmed" | "conflict") =>
    ({ status, canDelete: false as const });
  if (!isAndroidOnline()) return blocked("unconfirmed");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== params.ownerContext.userId) return blocked("conflict");
  const detail = await getLocalArchiveDetail(params.localArchiveId, params.ownerContext);
  if (!detail || detail.archive.local_owner_user_id !== auth.user.id)
    return blocked("conflict");
  const archive = detail.archive;
  const intendedCloudId = cleanText(archive.source_cloud_archive_id) ||
    cleanText(archive.sync.cloud_archive_id) ||
    cleanText(archive.sync.client_operation_id);
  if (!isStableCloudOperationId(intendedCloudId)) return blocked("unconfirmed");
  let table: "archives" | "records" | "media";
  let targetId: string | null = null;
  let expectedParent: string | null = null;
  if (params.type === "archive") {
    table = "archives";
    targetId = intendedCloudId;
  } else {
    const record = detail.records.find((item) =>
      item.id === params.localItemId ||
      item.images.some((image) => params.type === "image" && image.id === params.localItemId));
    if (!record) return blocked("unconfirmed");
    if (params.type === "record") {
      table = "records";
      targetId = cleanText(record.sync.cloud_record_id) ||
        cleanText(record.sync.client_operation_id);
      expectedParent = intendedCloudId;
    } else {
      table = "media";
      const image = record.images.find((row) => row.id === params.localItemId);
      targetId = cleanText(image?.sync.cloud_media_id) ||
        cleanText(image?.sync.client_operation_id);
      expectedParent = cleanText(image?.sync.cloud_record_id) ||
        cleanText(record.sync.cloud_record_id) ||
        cleanText(record.sync.client_operation_id);
      if (!isStableCloudOperationId(expectedParent)) return blocked("unconfirmed");
    }
  }
  if (!isStableCloudOperationId(targetId)) return blocked("unconfirmed");
  const { data, error } = await supabase.from(table)
    .select(table === "archives" ? "id,user_id" :
      table === "records" ? "id,user_id,archive_id" : "id,user_id,record_id,storage_path")
    .eq("id", targetId!)
    .maybeSingle();
  if (error || !data) return blocked("unconfirmed");
  const remote = data as unknown as { id: string; user_id: string; archive_id?: string; record_id?: string };
  if (remote.id !== targetId || remote.user_id !== auth.user.id ||
      (table === "records" && remote.archive_id !== expectedParent) ||
      (table === "media" && remote.record_id !== expectedParent)) {
    return blocked("conflict");
  }
  // For media this only verifies a metadata row; bytes and quota settlement
  // must still be checked through the existing media pipeline.
  return blocked("confirmed");
}
import {
  isMissingDatabaseColumn,
  withoutCapturedAt,
} from "@/lib/supabase-schema-compat";
import { ensureCloudCycles } from "@/lib/local-to-cloud-sync";
import { refreshCloudOfflineCacheForArchive } from "@/lib/cloud-offline-cache";
import { mirrorCommittedRecordMedia } from "@/lib/r2-business-media-mirror";
import { preparePendingSyncPhoto } from "@/lib/pending-sync-photo-guard";
import { loadCloudProjectTaxonomy } from "@/lib/android-project-taxonomy";
import { resolvePendingCloudTaxonomy } from "@/lib/pending-cloud-taxonomy";

export const PENDING_CLOUD_SYNC_UPDATED_EVENT =
  "lifespace:pending-cloud-sync-updated";

export type PendingCloudSyncProgress = {
  recordId?: string;
  batchIndex?: number;
  batchTotal?: number;
  imageId?: string;
  imageFraction?: number;
  confirmedImageIds?: readonly string[];
  completed: number;
  total: number;
  label: "archive" | "record" | "image";
};

export type PendingCloudSyncResult = {
  success: boolean;
  cloudArchiveId: string | null;
  archiveUpdated: boolean;
  confirmedRecords?: number;
  cacheRefreshFailed?: boolean;
  recordCount: number;
  imageCount: number;
  failedCount: number;
  error?: string;
  taxonomyWarning?: string;
};

type CloudArchiveRow = {
  id: string;
  user_id: string;
  is_public?: boolean | null;
  default_record_visibility?: string | null;
};

type CloudCycleRow = {
  id: string;
  cycle_no: number;
};

type CloudRecordRow = {
  id: string;
  archive_id: string;
  user_id: string;
};

type CloudMediaRow = {
  id: string;
  record_id: string;
  user_id: string;
  storage_path: string;
  thumb_path?: string | null;
  size_bytes?: number | null;
};

type SupabaseError = {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string | null;
};

function cleanText(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed || null;
}

function assertUploadClaim(
  row: { sync: { client_operation_id?: string | null; status: string } } | null | undefined,
  operationId: string
) {
  if (!row || row.sync.client_operation_id !== operationId ||
      row.sync.status !== "uploading") {
    throw Error("待上传对象已被取消或替换，已阻止旧任务继续写入云端。");
  }
}

export function isStableCloudOperationId(value?: string | null) {
  return Boolean(
    value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value
      )
  );
}

function safeFileName(value?: string | null) {
  return (value?.trim() || "offline-image.jpg").replace(/[^\w.\-]+/g, "_");
}

export function buildPendingMediaStoragePaths(params: {
  userId: string;
  recordId: string;
  operationId: string;
  fileName?: string | null;
  thumbnailName?: string | null;
}) {
  const name = safeFileName(params.fileName);
  const storagePath = `${params.userId}/${params.recordId}/offline-${params.operationId}-${name}`;
  const thumbPath = params.thumbnailName
    ? `${params.userId}/${params.recordId}/thumbs/offline-${params.operationId}-${safeFileName(params.thumbnailName)}`
    : null;
  return { storagePath, thumbPath };
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  const candidate = error as SupabaseError | null;
  return (
    cleanText(candidate?.message) ||
    cleanText(candidate?.details) ||
    cleanText(candidate?.hint) ||
    fallback
  );
}

function dispatchPendingSyncUpdated(localArchiveId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(PENDING_CLOUD_SYNC_UPDATED_EVENT, {
      detail: { localArchiveId },
    })
  );
}

function getOperationId(item: { sync: { client_operation_id?: string | null } }) {
  const operationId = cleanText(item.sync.client_operation_id);
  if (!isStableCloudOperationId(operationId)) {
    throw new Error("本地上传标识无效，请保留本机内容并稍后重试。");
  }
  return operationId!;
}

async function loadCloudArchive(
  cloudArchiveId: string,
  userId: string
): Promise<CloudArchiveRow> {
  const { data, error } = await supabase
    .from("archives")
    .select("id,user_id,is_public,default_record_visibility")
    .eq("id", cloudArchiveId)
    .eq("user_id", userId)
    .is("trashed_at", null)
    .maybeSingle();

  if (error) {
    throw new Error(`读取原云端项目失败：${errorMessage(error, "请稍后重试。")}`);
  }
  if (!data?.id) {
    throw new Error("原云端项目不存在、已进入回收站，或当前账号无权修改。");
  }
  return data as CloudArchiveRow;
}

async function loadCloudCycleMap(detail: LocalArchiveDetail, cloudArchiveId: string) {
  const result = new Map<string, string>();
  if (!(detail.archive.cycles || []).length) return result;

  const { data, error } = await supabase
    .from("archive_cycles")
    .select("id,cycle_no")
    .eq("archive_id", cloudArchiveId);
  if (error) {
    throw new Error("读取云端项目分期失败，请稍后重试。");
  }

  const cloudByNumber = new Map(
    ((data || []) as CloudCycleRow[]).map((cycle) => [cycle.cycle_no, cycle.id])
  );
  for (const localCycle of detail.archive.cycles || []) {
    const cloudId = cloudByNumber.get(localCycle.cycle_no);
    if (cloudId) result.set(localCycle.id, cloudId);
  }
  return result;
}

function resolveCloudCycleId(
  record: LocalRecordWithImages,
  cycleMap: Map<string, string>
) {
  if (!record.cycle_id) return null;
  const cloudCycleId = cycleMap.get(record.cycle_id);
  if (!cloudCycleId) {
    throw new Error("记录所属的本地分期在云端不存在，请先调整记录分期。");
  }
  return cloudCycleId;
}

export function buildPendingArchivePatch(
  archive: LocalArchive,
  pendingFields: string[]
) {
  const fields = new Set(pendingFields);
  const patch: Record<string, unknown> = {};

  if (fields.has("title")) patch.title = archive.title.trim();
  if (fields.has("source")) patch.source = archive.source || null;
  if (fields.has("planting_region")) {
    patch.planting_region = normalizePlantingRegion(archive.planting_region);
  }
  if (fields.has("note")) patch.note = archive.note || null;
  if (fields.has("archive_summary")) {
    patch.archive_summary = archive.archive_summary || null;
  }
  if (fields.has("cycle_enabled")) {
    patch.cycle_enabled = Boolean(archive.cycle_enabled);
  }
  if (fields.has("next_cycle_name")) {
    patch.next_cycle_name = archive.next_cycle_name || null;
  }

  if (
    ["category", "system_name", "species_name", "plant_id"].some((field) =>
      fields.has(field)
    )
  ) {
    const isPlant = archive.category === "plant";
    patch.category = archive.category;
    patch.species_id =
      isPlant && isStableCloudOperationId(archive.plant_id)
        ? archive.plant_id
        : null;
    patch.species_name_snapshot = isPlant
      ? archive.species_name || archive.system_name || null
      : null;
    patch.system_name = isPlant
      ? null
      : archive.system_name || archive.species_name || null;
  }

  if (fields.has("status") || fields.has("ended_at")) {
    patch.status = archive.status;
    patch.ended_at = archive.status === "ended" ? archive.ended_at || null : null;
  }

  return patch;
}

async function syncArchiveUpdate(params: {
  detail: LocalArchiveDetail;
  cloudArchiveId: string;
  userId: string;
  ownerContext: LocalArchiveOwnerContext;
}) {
  const { archive } = params.detail;
  if (!isPendingCloudSyncStatus(archive.sync.status)) return false;
  const operationId = getOperationId(archive);
  const claimed = await updateLocalArchiveCloudSyncOperation(
    archive.id,
    operationId,
    {
      status: "uploading",
      cloud_archive_id: params.cloudArchiveId,
    },
    params.ownerContext
  );
  assertUploadClaim(claimed, operationId);

  try {
    const patch = buildPendingArchivePatch(
      archive,
      archive.sync.pending_fields || []
    );
    if (Object.keys(patch).length > 0) {
      const { data, error } = await supabase
        .from("archives")
        .update(patch)
        .eq("id", params.cloudArchiveId)
        .eq("user_id", params.userId)
        .is("trashed_at", null)
        .select("id")
        .maybeSingle();
      if (error || !data?.id) {
        throw new Error(
          `更新云端项目失败：${errorMessage(error, "项目不可编辑。")}`
        );
      }
    }

    // Update only existing, explicitly modified cloud cycles; never INSERT.
    const cycleIds = [...new Set((archive.sync.pending_fields || [])
      .filter((field) => field.startsWith("cycle:")).map((field) => field.slice(6)))];
    for (const cloudCycleId of cycleIds) {
      if (!isStableCloudOperationId(cloudCycleId)) throw Error("期次云端身份无效，修改仍留在本机。");
      const cycle = (archive.cycles || []).find((item) => item.source_cloud_cycle_id === cloudCycleId);
      if (!cycle || cycle.id !== "cloud_cache_cycle_" + cloudCycleId) {
        throw Error("期次云端来源不一致，修改仍留在本机。");
      }
      const { data, error } = await supabase.from("archive_cycles")
        .update({ display_name: cycle.display_name || null, status: cycle.status,
          started_at: cycle.started_at, ended_at: cycle.status === "ended" ? cycle.ended_at : null })
        .eq("id", cloudCycleId)
        .eq("archive_id", params.cloudArchiveId)
        .select("id").maybeSingle();
      if (error || data?.id !== cloudCycleId) {
        throw Error("期次更新回执未确认，保留本机pending供核账及重试。");
      }
    }

    await updateLocalArchiveCloudSyncOperation(
      archive.id,
      operationId,
      {
        status: "synced",
        cloud_archive_id: params.cloudArchiveId,
      },
      params.ownerContext
    );
    return true;
  } catch (error) {
    await updateLocalArchiveCloudSyncOperation(
      archive.id,
      operationId,
      {
        status: "failed",
        cloud_archive_id: params.cloudArchiveId,
        last_error: errorMessage(error, "更新云端项目失败，请稍后重试。"),
      },
      params.ownerContext
    ).catch(() => undefined);
    throw error;
  }
}

async function findCloudRecord(recordId: string) {
  const { data, error } = await supabase
    .from("records")
    .select("id,archive_id,user_id")
    .eq("id", recordId)
    .maybeSingle();
  if (error) throw new Error("无法确认记录的云端状态，请稍后重试。");
  return (data || null) as CloudRecordRow | null;
}

function assertMatchingCloudRecord(
  row: CloudRecordRow,
  archiveId: string,
  userId: string
) {
  if (row.archive_id !== archiveId || row.user_id !== userId) {
    throw new Error("云端记录标识发生冲突，已停止上传以保护现有内容。");
  }
}

async function syncRecord(params: {
  record: LocalRecordWithImages;
  cloudArchive: CloudArchiveRow;
  userId: string;
  cycleMap: Map<string, string>;
}) {
  const { record, cloudArchive, userId } = params;
  const operationId = getOperationId(record);
  const isCreate = record.sync.operation_kind === "create-record";
  const cloudRecordId = isCreate
    ? operationId
    : cleanText(record.sync.cloud_record_id);
  if (!isStableCloudOperationId(cloudRecordId)) {
    throw new Error("找不到这条记录对应的云端标识，已停止上传。");
  }

  const claimed = await updateLocalRecordCloudSyncOperation(record.id, operationId, {
    status: "uploading",
    cloud_archive_id: cloudArchive.id,
    cloud_record_id: cloudRecordId,
  });
  assertUploadClaim(claimed, operationId);

  try {
    const pendingFields = new Set(record.sync.pending_fields || []);
    const cloudCycleId =
      isCreate || pendingFields.has("cycle_id")
        ? resolveCloudCycleId(record, params.cycleMap)
        : null;
    let existing = await findCloudRecord(cloudRecordId!);

    if (existing) {
      assertMatchingCloudRecord(existing, cloudArchive.id, userId);
    } else if (isCreate) {
      const visibility =
        record.source_cloud_visibility === "public" || record.source_cloud_visibility === "private"
          ? record.source_cloud_visibility
          : cloudArchive.default_record_visibility === "public" ||
              cloudArchive.default_record_visibility === "private"
            ? cloudArchive.default_record_visibility
            : cloudArchive.is_public
              ? "public"
              : "private";
      const payload = {
        id: cloudRecordId,
        archive_id: cloudArchive.id,
        cycle_id: cloudCycleId,
        user_id: userId,
        note: record.note || "",
        visibility,
        photo_time: record.record_time,
        record_time: record.record_time,
        upload_time: record.created_at || new Date().toISOString(),
        created_at: record.created_at || undefined,
        status_tag: record.source_cloud_status_tag || null,
      };
      const inserted = await supabase
        .from("records")
        .insert([payload])
        .select("id,archive_id,user_id")
        .maybeSingle();
      existing = inserted.data as CloudRecordRow | null;
      if (inserted.error || !existing?.id) {
        existing = await findCloudRecord(cloudRecordId!);
      }
      if (!existing?.id) {
        throw new Error(
          `创建云端记录失败：${errorMessage(inserted.error, "请稍后重试。")}`
        );
      }
      assertMatchingCloudRecord(existing, cloudArchive.id, userId);
    } else {
      throw new Error("原云端记录不存在，已保留本机修改。");
    }

    if (!isCreate) {
      const patch: Record<string, unknown> = {};
      if (pendingFields.has("note")) patch.note = record.note || "";
      if (pendingFields.has("record_time")) patch.record_time = record.record_time;
      if (pendingFields.has("cycle_id")) patch.cycle_id = cloudCycleId;
      if (pendingFields.has("visibility") && (record.source_cloud_visibility === "public" || record.source_cloud_visibility === "private")) {
        patch.visibility = record.source_cloud_visibility;
      }

      if (Object.keys(patch).length > 0) {
        const { data, error } = await supabase
          .from("records")
          .update(patch)
          .eq("id", cloudRecordId!)
          .eq("archive_id", cloudArchive.id)
          .eq("user_id", userId)
          .is("trashed_at", null)
          .select("id")
          .maybeSingle();
        if (error || !data?.id) {
          throw new Error(
            `更新云端记录失败：${errorMessage(error, "记录不可编辑。")}`
          );
        }
      }
    }

    if (isCreate || pendingFields.has("location")) {
      const { error } = await supabase.rpc("set_record_location", {
        p_record_id: cloudRecordId,
        p_location: record.location || null,
      });
      if (error) {
        throw new Error(
          `保存记录位置失败：${errorMessage(error, "请稍后重试。")}`
        );
      }
    }

    await updateLocalRecordCloudSyncOperation(record.id, operationId, {
      status: "synced",
      cloud_archive_id: cloudArchive.id,
      cloud_record_id: cloudRecordId,
    });
    return cloudRecordId!;
  } catch (error) {
    await updateLocalRecordCloudSyncOperation(record.id, operationId, {
      status: "failed",
      cloud_archive_id: cloudArchive.id,
      cloud_record_id: cloudRecordId,
      last_error: errorMessage(error, "云端记录上传失败，请稍后重试。"),
    }).catch(() => undefined);
    throw error;
  }
}

async function findCloudMediaById(mediaId: string) {
  const { data, error } = await supabase
    .from("media")
    .select("id,record_id,user_id,storage_path,thumb_path,size_bytes")
    .eq("id", mediaId)
    .maybeSingle();
  if (error) throw new Error("无法确认图片的云端状态，请稍后重试。");
  return (data || null) as CloudMediaRow | null;
}

async function findCloudMediaByPath(storagePath: string) {
  const { data, error } = await supabase
    .from("media")
    .select("id,record_id,user_id,storage_path,thumb_path,size_bytes")
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (error) throw new Error("无法确认图片文件状态，请稍后重试。");
  return (data || null) as CloudMediaRow | null;
}

async function findCloudMediaByThumbPath(thumbPath: string) {
  const { data, error } = await supabase
    .from("media")
    .select("id,record_id,user_id,storage_path,thumb_path,size_bytes")
    .eq("thumb_path", thumbPath)
    .maybeSingle();
  if (error) throw new Error("无法确认缩略图对应的云端媒体状态，请稍后重试。");
  return (data || null) as CloudMediaRow | null;
}

function assertMatchingCloudMedia(params: {
  row: CloudMediaRow;
  mediaId: string;
  recordId: string;
  userId: string;
  storagePath: string;
  thumbPath?: string | null;
}) {
  if (
    params.row.id !== params.mediaId ||
    params.row.record_id !== params.recordId ||
    params.row.user_id !== params.userId ||
    params.row.storage_path !== params.storagePath ||
    (params.thumbPath && params.row.thumb_path &&
      params.row.thumb_path !== params.thumbPath)
  ) {
    throw new Error("云端图片标识发生冲突，已停止上传以保护现有内容。");
  }
}

async function settleStableMediaReservation(params: {
  mediaId: string;
  reservedBytes: number;
  actualBytes: number;
}) {
  const reservation: StorageUploadReservation = {
    reservation_id: params.mediaId,
    reservation_mode: "reservation",
    reserved_bytes: params.reservedBytes,
  };
  const result = await settleStorageUploadReservation({
    reservation,
    targetType: "media",
    targetId: params.mediaId,
    legacyActualBytes: params.actualBytes,
  });
  if (!result.ok) {
    throw new Error("图片已保存，但容量结算尚未确认；请稍后重试。");
  }
}

async function assertPendingImageRetryTarget(params: {
  image: LocalImage;
  cloudArchiveId: string;
  cloudRecordId: string;
  userId: string;
}) {
  const { image, cloudArchiveId, cloudRecordId, userId } = params;
  if (!isAndroidOnline()) {
    throw new Error("网络不可用，无法核对失败图片的云端状态。");
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== userId) {
    throw new Error("当前登录账号与图片Owner不一致，已阻止重试。");
  }
  await loadCloudArchive(cloudArchiveId, userId);
  const { data: record, error: recordError } = await supabase
    .from("records")
    .select("id,archive_id,user_id")
    .eq("id", cloudRecordId)
    .eq("archive_id", cloudArchiveId)
    .eq("user_id", userId)
    .is("trashed_at", null)
    .maybeSingle();
  if (recordError || !record?.id ||
      record.archive_id !== cloudArchiveId || record.user_id !== userId) {
    throw new Error("无法确认失败图片所属的云端记录，已阻止重试。");
  }
  if (
    (cleanText(image.sync.cloud_archive_id) &&
      cleanText(image.sync.cloud_archive_id) !== cloudArchiveId) ||
    (cleanText(image.sync.cloud_record_id) &&
      cleanText(image.sync.cloud_record_id) !== cloudRecordId) ||
    (cleanText(image.sync.cloud_media_id) &&
      cleanText(image.sync.cloud_media_id) !== getOperationId(image))
  ) {
    throw new Error("失败图片的云端项目、记录或媒体标识不一致，已阻止重试。");
  }
}

// The Owner SELECT policy permits this Owner's UID-prefixed unreferenced
// media objects. Errors are UNKNOWN; an empty exact-name result is required.
async function hasPendingMediaStorageObject(storagePath: string) {
  const separator = storagePath.lastIndexOf("/");
  const folder = separator > 0 ? storagePath.slice(0, separator) : "";
  const name = storagePath.slice(separator + 1);
  if (!folder || !name) {
    throw new Error("图片存储路径无效，无法安全核账。");
  }
  const { data, error } = await supabase.storage.from("media").list(folder, {
    limit: 100,
    search: name,
  });
  // A full page cannot prove absence of an exact object. Fail closed if the
  // search is truncated instead of treating a missing first-page hit as safe.
  if (error || !Array.isArray(data) || data.length >= 100) {
    throw new Error("无法完整核对云端图片对象，已阻止重试。");
  }
  return data.some((entry) => entry.name === name);
}

// Both object uploads returned success. Never replay either Storage write.
function pendingPhotoVerification(sync: LocalImage["sync"]) {
  return sync.status === "failed" && sync.operation_kind === "upload-image" &&
    (sync.attempt_count || 0) > 0 && sync.last_attempt_outcome === "unknown" &&
    sync.last_error === "record_photo_verification_pending" &&
    !!sync.cloud_archive_id && !!sync.cloud_record_id &&
    !!sync.client_operation_id && sync.cloud_media_id === sync.client_operation_id;
}

async function requireMatchingPhoto(path: string, local: Blob) {
  const { data, error } = await supabase.storage.from("media").download(path);
  if (error || !data || data.size !== local.size) throw Error("record_photo_verification_pending");
  const remote = new Uint8Array(await data.arrayBuffer());
  const bytes = new Uint8Array(await local.arrayBuffer());
  if (!bytes.every((value, i) => remote[i] === value)) throw Error("record_photo_verification_pending");
}

async function syncImage(params: {
  onBytes?: (fraction: number) => void;
  resumeVerifiedObjects?: boolean;
  image: LocalImage;
  cloudArchiveId: string;
  cloudRecordId: string;
  userId: string;
}) {
  const { image, cloudArchiveId, cloudRecordId, userId } = params;
  const operationId = getOperationId(image);
  const mediaId = operationId;
  const attemptCount = Number(image.sync.attempt_count || 0);
  const isFailedRetry = image.sync.status === "failed" && attemptCount > 0;
  if (image.sync.status === "failed" && !isFailedRetry) {
    throw new Error("失败图片缺少有效尝试记录，已阻止自动重试。");
  }
  const verifyOnly = params.resumeVerifiedObjects && pendingPhotoVerification(image.sync);
  if (isFailedRetry && !verifyOnly && image.sync.last_attempt_outcome !== "definite-rejection") {
    throw new Error("上次上传结果不确定，必须先核账，禁止自动重试。");
  }
  if (isFailedRetry) {
    await assertPendingImageRetryTarget({
      image,
      cloudArchiveId,
      cloudRecordId,
      userId,
    });
  }

  // Validate real stored bytes and prepare the thumbnail before reserving,
  // uploading or inserting any cloud media object. Retain local queue on error.
  const { originalFile, uploadFile, thumbFile, standardized } =
    await preparePendingSyncPhoto(image, {
      standardize: standardizeRecordPhotoFile,
      thumbnail: createImageThumbnailFile,
    });
  const { storagePath, thumbPath } = buildPendingMediaStoragePaths({
    userId,
    recordId: cloudRecordId,
    operationId,
    fileName: uploadFile.name,
    thumbnailName: thumbFile?.name,
  });
  const reservedBytes = uploadFile.size + (thumbFile?.size || 0);

  const [byId, byPath, byThumb] = await Promise.all([
    findCloudMediaById(mediaId),
    findCloudMediaByPath(storagePath),
    thumbPath ? findCloudMediaByThumbPath(thumbPath) : null,
  ]);
  let existing = byId || byPath || byThumb;
  if ([byId, byPath, byThumb].some(row => row && row.id !== existing?.id)) {
    throw new Error("图片与云端记录不一致，已保留本机照片。");
  }
  if (existing) {
    if (isFailedRetry) {
      throw new Error("云端已存在媒体记录，禁止失败任务再次写入。");
    }
    assertMatchingCloudMedia({
      row: existing,
      mediaId,
      recordId: cloudRecordId,
      userId,
      storagePath,
      thumbPath,
    });
    await settleStableMediaReservation({
      mediaId,
      reservedBytes,
      actualBytes: Number(existing.size_bytes || reservedBytes),
    });
    await updateLocalImageCloudSyncOperation(image.id, operationId, {
      status: "synced",
      cloud_archive_id: cloudArchiveId,
      cloud_record_id: cloudRecordId,
      cloud_media_id: mediaId,
      cloud_media_url: null,
    });
    return;
  }

  if (verifyOnly) {
    await requireMatchingPhoto(storagePath, uploadFile);
    if (thumbPath && thumbFile) await requireMatchingPhoto(thumbPath, thumbFile);
    await assertRecordPhotoAttachmentsVerified([storagePath, thumbPath]);
    await assertPendingImageRetryTarget(params);
  } else if (isFailedRetry) {
    const paths = [storagePath, ...(thumbPath ? [thumbPath] : [])];
    const objectStates = await Promise.all(
      paths.map(async (path) => ({
        path,
        exists: await hasPendingMediaStorageObject(path),
      }))
    );
    if (objectStates.some((item) => item.exists)) {
      throw new Error("云端已存在部分图片对象，必须先完成独立核账，禁止覆盖。");
    }
  }

  const claimed = await updateLocalImageCloudSyncOperation(image.id, operationId, {
    status: "uploading",
    cloud_archive_id: cloudArchiveId,
    cloud_record_id: cloudRecordId,
  });
  assertUploadClaim(claimed, operationId);

  let attemptOutcome: "definite-rejection" | "unknown" = "unknown";
  try {
    const reserveResult = await reserveStorageUpload({
      reservationId: operationId,
      preserveOnUncertainError: true,
      requireIdempotentReservation: true,
      targetType: "media",
      targetId: mediaId,
      targetParentId: cloudRecordId,
      storagePath,
      storageBytes: uploadFile.size,
      thumbPath,
      thumbBytes: thumbFile?.size || 0,
    });
    if (!reserveResult.ok) {
      if (["storage_limit_exceeded", "membership_inactive", "upload_maintenance"]
        .includes(reserveResult.message)) {
        attemptOutcome = "definite-rejection";
      }
      if (reserveResult.message === "storage_limit_exceeded") {
        throw new Error("云空间容量不足，照片仍保留在本机。");
      }
      if (reserveResult.message === "membership_inactive") {
        throw new Error("当前云会员状态不能上传照片，照片仍保留在本机。");
      }
      if (reserveResult.message === "upload_maintenance") {
        throw new Error("云端图片上传正在维护，请稍后重试。");
      }
      if (reserveResult.message === "idempotent_reservation_unavailable") {
        throw new Error("当前云端暂不支持安全续传，已停止上传并保留本机照片。");
      }
      throw new Error("图片容量检查失败，请稍后重试。");
    }
    const reusableReservation =
      reserveResult.status === "reserved" &&
      (reserveResult.message === "reserved" ||
        (isFailedRetry && reserveResult.message === "already_reserved"));
    if (
      reserveResult.reservation_mode !== "reservation" ||
      reserveResult.reservation_id !== operationId ||
      !reusableReservation
    ) {
      throw new Error("容量预约状态未证明可安全使用，已停止图片上传。");
    }

    let uploadedThumbPath: string | null = verifyOnly ? thumbPath : null;
    let uploadedThumbBytes = verifyOnly ? thumbFile?.size || 0 : 0;
    if (!verifyOnly) {
      const bytes = params.onBytes ? photoByteProgress(uploadFile, thumbFile, params.onBytes) : {};
      const mainUpload = await uploadMediaStorageObject(storagePath, uploadFile, {
        onBytes: bytes.primary,
        contentType: uploadFile.type || "image/jpeg",
        upsert: !isFailedRetry,
      });
      if (mainUpload.error) {
        attemptOutcome =
          mainUpload.failure_kind === "definite-rejection" &&
          (mainUpload.status_code === undefined ||
            isDefiniteStorageUploadRejection(mainUpload.status_code))
            ? "definite-rejection"
            : "unknown";
        throw new Error("图片上传未获成功回执，已保留本机照片。");
      }

      if (thumbFile && thumbPath) {
        const thumbUpload = await uploadMediaStorageObject(thumbPath, thumbFile, {
          onBytes: bytes.thumbnail,
          contentType: thumbFile.type || "image/jpeg",
          upsert: !isFailedRetry,
        });
        if (thumbUpload.error) {
          // Main object may exist; never publish a media row without its thumb.
          // Keep the original and operation for conservative Owner reconciliation.
          attemptOutcome = "unknown";
          throw new Error("缩略图上传未获确认，已保留本机原图及待上传任务，需先核账。");
        } else {
          uploadedThumbPath = thumbPath;
          uploadedThumbBytes = thumbFile.size;
        }
      }

      await assertRecordPhotoAttachmentsVerified([storagePath, uploadedThumbPath]);
    }
    const actualBytes = uploadFile.size + uploadedThumbBytes;
    const mediaPayload = {
      id: mediaId,
      record_id: cloudRecordId,
      type: "image",
      url: null,
      user_id: userId,
      size_mb: actualBytes / (1024 * 1024),
      size_bytes: actualBytes,
      storage_path: storagePath,
      thumb_url: null,
      thumb_path: uploadedThumbPath,
      mime_type: uploadFile.type || "image/jpeg",
      width: standardized?.width ?? image.width ?? null,
      height: standardized?.height ?? image.height ?? null,
      original_filename: originalFile.name,
      captured_at: image.captured_at || null,
      sort_order: image.sort_order || 0,
      storage_class: "hot",
      upload_reservation_id: operationId,
    };
    let inserted = await supabase
      .from("media")
      .insert([mediaPayload])
      .select("id,record_id,user_id,storage_path,thumb_path,size_bytes")
      .maybeSingle();
    if (isMissingDatabaseColumn(inserted.error, "media", "captured_at")) {
      inserted = await supabase
        .from("media")
        .insert([withoutCapturedAt(mediaPayload)])
        .select("id,record_id,user_id,storage_path,thumb_path,size_bytes")
        .maybeSingle();
    }

    existing = inserted.data as CloudMediaRow | null;
    if (inserted.error || !existing?.id) {
      existing = await findCloudMediaById(mediaId);
      if (!existing) existing = await findCloudMediaByPath(storagePath);
      if (!existing && thumbPath) {
        existing = await findCloudMediaByThumbPath(thumbPath);
      }
    }
    if (!existing?.id) {
      throw new Error(
        `图片文件已保留，云端记录尚未确认：${errorMessage(
          inserted.error,
          "稍后重试即可继续。"
        )}`
      );
    }
    assertMatchingCloudMedia({
      row: existing,
      mediaId,
      recordId: cloudRecordId,
      userId,
      storagePath,
      thumbPath,
    });
    await settleStableMediaReservation({
      mediaId,
      reservedBytes,
      actualBytes,
    });
    const mirror = await mirrorCommittedRecordMedia({
      mediaId, ownerId: userId, thumbPath: uploadedThumbPath,
    });
    if (process.env.NEXT_PUBLIC_R2_MEDIA_MIRROR_ENABLED === "true" &&
        !["mirrored", "full_pending", "thumb_pending"].includes(mirror)) {
      // No durable journal exists for auth/journal/configuration errors.
      // Preserve local bytes and the exact operation for independent audit.
      throw new Error("R2镜像无法确认安全恢复点，已保留本机原图，须先按操作ID核账。");
    }
    if (mirror.endsWith("_pending")) console.warn("R2 pending-sync mirror pending:", mirror);
    await updateLocalImageCloudSyncOperation(image.id, operationId, {
      status: "synced",
      cloud_archive_id: cloudArchiveId,
      cloud_record_id: cloudRecordId,
      cloud_media_id: mediaId,
      cloud_media_url: null,
    });
    return mirror;
  } catch (error) {
    await updateLocalImageCloudSyncOperation(image.id, operationId, {
      status: "failed",
      cloud_archive_id: cloudArchiveId,
      cloud_record_id: cloudRecordId,
      cloud_media_id: mediaId,
      last_attempt_outcome: attemptOutcome,
      last_error: errorMessage(error, "图片上传失败，请稍后重试。"),
    }).catch(() => undefined);
    throw error;
  }
}

async function findCloudArchiveById(archiveId: string) {
  const { data, error } = await supabase
    .from("archives")
    .select("id,user_id,is_public,default_record_visibility")
    .eq("id", archiveId)
    .maybeSingle();
  if (error) {
    throw new Error(`无法确认云端项目状态：${errorMessage(error, "请稍后重试。")}`);
  }
  return (data || null) as CloudArchiveRow | null;
}

async function syncCreateArchive(params: {
  detail: LocalArchiveDetail;
  userId: string;
  ownerContext: LocalArchiveOwnerContext;
}) {
  const initialArchive = params.detail.archive;
  const operationId = getOperationId(initialArchive);
  if (!cleanText(initialArchive.system_name) && !cleanText(initialArchive.species_name)) {
    throw new Error("关联指引不能为空。");
  }

  const claimed = await updateLocalArchiveCloudSyncOperation(
    initialArchive.id,
    operationId,
    {
      status: "uploading",
      cloud_archive_id: operationId,
    },
    params.ownerContext
  );
  assertUploadClaim(claimed, operationId);
  // The atomic upload claim returns the latest archive row. Use it rather than
  // the earlier list snapshot so edits completed just before the claim are
  // included in the create payload; edits after the claim are rejected locally.
  const archive = claimed;
  const visibility = archive.migration_visibility === "private" ? "private" : "public";
  const isPublic = visibility === "public";
  const speciesId = archive.category === "plant" && isStableCloudOperationId(archive.plant_id)
    ? archive.plant_id : null;
  const systemName = cleanText(archive.system_name) || cleanText(archive.species_name);
  if (!systemName) throw new Error("关联指引不能为空。");

  try {
    const taxonomy = resolvePendingCloudTaxonomy(archive, await loadCloudProjectTaxonomy(params.userId));
    let existing = await findCloudArchiveById(operationId);
    if (existing) {
      if (existing.user_id !== params.userId) {
        throw new Error("云端项目标识发生冲突，已停止上传以保护现有内容。");
      }
    } else {
      const payload = {
        id: operationId,
        title: archive.title.trim(),
        category: archive.category,
        species_id: speciesId,
        species_name_snapshot:
          archive.category === "plant"
            ? archive.species_name || systemName
            : null,
        system_name: archive.category === "plant" ? null : systemName,
        source: archive.source || null,
        planting_region: normalizePlantingRegion(archive.planting_region),
        note: archive.note || null,
        archive_summary: archive.archive_summary || null,
        cycle_enabled: Boolean(archive.cycle_enabled),
        next_cycle_name: archive.next_cycle_name || null,
        status: archive.status === "ended" ? "ended" : "active",
        ended_at: archive.status === "ended" ? archive.ended_at || null : null,
        user_id: params.userId,
        is_public: isPublic,
        default_record_visibility: visibility,
        sub_tag_id: taxonomy.sub_tag_id,
        group_tag_id: taxonomy.group_tag_id,
      };
      const inserted = await supabase
        .from("archives")
        .insert([payload])
        .select("id,user_id,is_public,default_record_visibility")
        .maybeSingle();
      existing = inserted.data as CloudArchiveRow | null;
      if (inserted.error || !existing?.id) {
        existing = await findCloudArchiveById(operationId);
      }
      if (!existing?.id) {
        throw new Error(
          `创建云端项目失败：${errorMessage(inserted.error, "请稍后重试。")}`
        );
      }
      if (existing.user_id !== params.userId) {
        throw new Error("云端项目标识发生冲突，已停止上传以保护现有内容。");
      }
    }

    if (existing.is_public !== isPublic ||
        existing.default_record_visibility !== visibility) {
      throw new Error("云端项目可见性与本次选择不符，已保留本机数据等待核对。");
    }
    const mapped = await persistLocalCloudArchiveMapping(
      archive.id,
      existing.id,
      operationId,
      params.ownerContext,
      archive
    );
    return { cloudArchiveId: mapped.source_cloud_archive_id || existing.id, taxonomyWarning: taxonomy.warning };
  } catch (error) {
    await updateLocalArchiveCloudSyncOperation(
      archive.id,
      operationId,
      {
        status: "failed",
        cloud_archive_id: operationId,
        last_error: errorMessage(error, "创建云端项目失败，请稍后重试。"),
      },
      params.ownerContext
    ).catch(() => undefined);
    throw error;
  }
}

type ActiveArchiveSync = {
  scope: string;
  promise: Promise<PendingCloudSyncResult>;
};
const activeArchiveSyncs = new Map<string, ActiveArchiveSync>();

export function syncPendingCloudArchive(params: {
  resumeVerifiedObjects?: boolean;
  localArchiveId: string;
  ownerContext: LocalArchiveOwnerContext;
  /** Explicit record-only scope; never runs sibling records or unrelated images. */
  targetRecordId?: string;
  /** Upload only the project row and its project-level structure, never records or images. */
  projectOnly?: boolean;
  onProgress?: (progress: PendingCloudSyncProgress) => void;
}): Promise<PendingCloudSyncResult> {
  const key = `${params.ownerContext.userId}:${params.localArchiveId}`;
  const scope = params.projectOnly ? "project" : params.targetRecordId ? `record:${params.targetRecordId}` : "all";
  const active = activeArchiveSyncs.get(key);
  if (active) {
    if (active.scope === scope && !scope.startsWith("record:")) return active.promise;
    return Promise.resolve({
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "当前项目已有上传任务，请等待结果核验后再操作。",
    });
  }
  const work = syncPendingCloudArchiveUnlocked(params);
  activeArchiveSyncs.set(key, { scope, promise: work });
  void work.finally(() => {
    if (activeArchiveSyncs.get(key)?.promise === work) activeArchiveSyncs.delete(key);
  }).catch(() => undefined);
  return work;
}

async function syncPendingCloudArchiveUnlocked(params: {
  resumeVerifiedObjects?: boolean;
  localArchiveId: string;
  ownerContext: LocalArchiveOwnerContext;
  targetRecordId?: string;
  projectOnly?: boolean;
  onProgress?: (progress: PendingCloudSyncProgress) => void;
}): Promise<PendingCloudSyncResult> {
  const userId = cleanText(params.ownerContext.userId);
  if (!userId) {
    return {
      success: false,
      cloudArchiveId: null,
      archiveUpdated: false,
      recordCount: 0,
      imageCount: 0,
      failedCount: 1,
      error: "请先登录，再上传本机改动。",
    };
  }
  if (!isAndroidOnline() && !(await recheckAndroidConnectivity())) {
    const connected = getAndroidConnectivitySnapshot().transportStatus === "connected";
    return {
      success: false,
      cloudArchiveId: null,
      archiveUpdated: false,
      recordCount: 0,
      imageCount: 0,
      failedCount: 1,
      error: connected
        ? "手机已连接网络，但云端服务校验未通过；本机记录已保留，请检查网络后再试。"
        : "当前无网络连接，本机记录已保留，请联网后重试。",
    };
  }

  // Verify the real Supabase identity before any writable queue preparation,
  // including the SAF adoption/mirror path.
  const { data: verifiedAuth, error: verifiedAuthError } = await supabase.auth.getUser();
  if (verifiedAuthError || verifiedAuth.user?.id !== userId) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "当前登录Owner与待上传资料不一致，已停止操作。",
    };
  }
  let detail = await getLocalArchiveDetail(
    params.localArchiveId,
    params.ownerContext,
    true
  );
  if (!detail) {
    return {
      success: false,
      cloudArchiveId: null,
      archiveUpdated: false,
      recordCount: 0,
      imageCount: 0,
      failedCount: 1,
      error: "找不到可上传的本机项目。",
    };
  }
  // Unknown and in-flight receipts never authorize a second remote create.
  // Require an explicit matching Owner, not an unowned legacy local archive.
  if (detail.archive.local_owner_user_id !== userId) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "当前登录Owner与待上传资料不一致，已停止操作。",
    };
  }
  if (params.targetRecordId &&
      (!detail.archive.source_cloud_archive_id || isPendingCloudCreateArchive(detail.archive))) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "请先明确上传待创建项目，再单独上传记录。",
    };
  }
  const candidateRecords = params.targetRecordId
    ? detail.records.filter((record) => record.id === params.targetRecordId)
    : detail.records;
  if (params.targetRecordId && candidateRecords.length !== 1) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "记录归属不匹配，已保留本机原件。",
    };
  }
  const unsafe = (sync: { status: string; attempt_count?: number }) =>
    sync.status === "uploading" ||
    ((sync.attempt_count || 0) > 0 && sync.status !== "synced");
  const unsafeImage = (sync: LocalImage["sync"]) =>
    sync.status === "uploading" ||
    (sync.status === "failed" &&
      ((sync.attempt_count || 0) <= 0 ||
        (sync.last_attempt_outcome !== "definite-rejection" && !(params.resumeVerifiedObjects && pendingPhotoVerification(sync))))) ||
    ((sync.attempt_count || 0) > 0 &&
      sync.status !== "synced" && sync.status !== "failed");
  const candidateImages = candidateRecords.flatMap((record) => record.images);
  if (!params.targetRecordId && detail.archive.sync.status === "failed" &&
      isPendingCloudCreateArchive(detail.archive) && !detail.archive.source_cloud_archive_id) {
    const archive = detail.archive;
    const operation = archive.sync.client_operation_id;
    if (operation && isStableCloudOperationId(operation) && (!archive.sync.cloud_archive_id || archive.sync.cloud_archive_id === operation)) {
      const existing = await findCloudArchiveById(operation);
      const visibility = archive.migration_visibility === "private" ? "private" : "public";
      if (existing?.id === operation && existing.user_id === userId && existing.is_public === (visibility === "public") &&
          existing.default_record_visibility === visibility) {
        await persistLocalCloudArchiveMapping(archive.id, operation, operation, params.ownerContext, archive);
        detail = (await getLocalArchiveDetail(archive.id, params.ownerContext, true)) || detail;
      }
    }
  }
  if ((!params.targetRecordId && unsafe(detail.archive.sync)) ||
      (!params.projectOnly && candidateRecords.some((record) => unsafe(record.sync))) ||
      (!params.projectOnly && candidateImages.some((image) => unsafeImage(image.sync)))) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "已有上传尝试或回执未确认，需先核账，禁止重复上传。",
    };
  }


  // Queue local-only children so they remain visible as pending after a
  // project-only upload; this is local preparation, not a record/media upload.
  await preparePendingCloudSyncQueue(params.ownerContext, {
    targetArchiveId: params.localArchiveId,
    ...(params.targetRecordId ? { targetRecordId: params.targetRecordId } : {}),
  });
  detail = (await getLocalArchiveDetail(
    params.localArchiveId, params.ownerContext, true
  )) || detail;
  const refreshedCandidates = params.targetRecordId
    ? detail.records.filter((record) => record.id === params.targetRecordId)
    : detail.records;
  if ((!params.targetRecordId && unsafe(detail.archive.sync)) ||
      (!params.projectOnly && refreshedCandidates.some((record) => unsafe(record.sync) ||
        record.images.some((image) => unsafeImage(image.sync))))) {
    return {
      success: false, cloudArchiveId: null, archiveUpdated: false,
      recordCount: 0, imageCount: 0, failedCount: 1,
      error: "上传状态已变化或回执尚未确认，已停止重复上传。",
    };
  }

  let cloudArchiveId = cleanText(detail.archive.source_cloud_archive_id);
  let archiveUpdated = false;
  const confirmedRecords = new Set<string>();
  let recordCount = 0;
  let imageCount = 0;
  let failedCount = 0;
  let lastError = "";
  let cacheRefreshFailed = false;
  let taxonomyWarning: string | null = null;

  try {
    if (!params.targetRecordId && !cloudArchiveId && isPendingCloudCreateArchive(detail.archive)) {
      const created = await syncCreateArchive({
        detail,
        userId,
        ownerContext: params.ownerContext,
      });
      cloudArchiveId = created.cloudArchiveId;
      taxonomyWarning = created.taxonomyWarning;
      archiveUpdated = true;
      const childSteps = params.projectOnly ? 0 : detail.records.reduce((sum, row) =>
        sum + 1 + row.images.length, 0);
      params.onProgress?.({ completed: 1, total: 1 + childSteps, label: "archive" });
      const mapped = await getLocalArchiveDetail(
        params.localArchiveId,
        params.ownerContext,
        true
      );
      if (!mapped?.archive.source_cloud_archive_id) {
        return {
          success: false,
          cloudArchiveId: cloudArchiveId,
          archiveUpdated: true,
          recordCount: 0,
          imageCount: 0,
          failedCount: 1,
          error: "云端项目已创建，但本机尚未保存对应关系。请保留本机内容并重试。",
        };
      }
      cloudArchiveId = mapped.archive.source_cloud_archive_id;
      detail = mapped;
      await ensureCloudCycles({
        archiveId: cloudArchiveId,
        cycles: mapped.archive.cycles || [],
      });
      if (!params.projectOnly) {
        await preparePendingCloudSyncQueue(params.ownerContext, {
          targetArchiveId: params.localArchiveId,
        });
        detail =
          (await getLocalArchiveDetail(
            params.localArchiveId,
            params.ownerContext,
            true
          )) || mapped;
      }
    } else if (!params.targetRecordId && cloudArchiveId && detail.archive.local_role !== "cloud-offline-cache" &&
               (detail.archive.cycles || []).length) {
      // A cached cloud project must never replay the full cycle snapshot as
      // unrequested remote writes. Its existing cycle identities are immutable.
      await ensureCloudCycles({
        archiveId: cloudArchiveId,
        cycles: detail.archive.cycles || [],
      });
    }

    if (!cloudArchiveId) {
      return {
        success: false,
        cloudArchiveId: null,
        archiveUpdated: false,
        recordCount: 0,
        imageCount: 0,
        failedCount: 1,
        error: "找不到可上传到的原云端项目。",
      };
    }
    if (params.projectOnly) {
      if (
        isPendingCloudSyncStatus(detail.archive.sync.status) &&
        detail.archive.sync.operation_kind === "update-archive" &&
        (detail.archive.local_role !== "cloud-offline-cache" ||
          (detail.archive.local_owner_user_id === userId &&
            detail.archive.source_cloud_archive_id === cloudArchiveId))
      ) {
        archiveUpdated = await syncArchiveUpdate({
          detail,
          cloudArchiveId,
          userId,
          ownerContext: params.ownerContext,
        });
        params.onProgress?.({ completed: 1, total: 1, label: "archive" });
      }
      const latest = await getLocalArchiveDetail(
        params.localArchiveId, params.ownerContext, true
      );
      if (!latest || isPendingCloudSyncStatus(latest.archive.sync.status)) {
        return {
          success: false,
          cloudArchiveId,
          archiveUpdated,
          recordCount: 0,
          imageCount: 0,
          failedCount: 1,
          error: "项目上传状态尚未确认，待上传记录仍保留在本机。",
        };
      }
      if (!archiveUpdated && !isPendingCloudCreateArchive(detail.archive) &&
          detail.archive.sync.operation_kind !== "update-archive") {
        return {
          success: false,
          cloudArchiveId,
          archiveUpdated: false,
          recordCount: 0,
          imageCount: 0,
          failedCount: 1,
          error: "项目本身没有待上传修改，待上传记录仍保留在本机。",
        };
      }
      await clearPendingCloudSyncPromptIfComplete(
        params.localArchiveId, params.ownerContext
      );
      return {
        success: true,
        cloudArchiveId,
        archiveUpdated: archiveUpdated || isPendingCloudCreateArchive(detail.archive),
        recordCount: 0,
        imageCount: 0,
        failedCount: 0,
        ...(taxonomyWarning ? { taxonomyWarning } : {}),
      };
    }

    const pendingRecords = detail.records
      .filter((record) => !params.targetRecordId || record.id === params.targetRecordId)
      .filter((record) => isPendingCloudSyncStatus(record.sync.status))
      .sort((left, right) => {
        const leftCreate = left.sync.operation_kind === "create-record" ? 0 : 1;
        const rightCreate = right.sync.operation_kind === "create-record" ? 0 : 1;
        return leftCreate - rightCreate;
      });
    const cloudArchive = await loadCloudArchive(cloudArchiveId, userId);
    const needsCycleMap = pendingRecords.some(
      (record) =>
        Boolean(record.cycle_id) &&
        (record.sync.operation_kind === "create-record" ||
          (record.sync.pending_fields || []).includes("cycle_id"))
    );
    const cycleMap = needsCycleMap
      ? await loadCloudCycleMap(detail, cloudArchiveId)
      : new Map<string, string>();
    const pendingImageCount = detail.records
      .filter((record) => !params.targetRecordId || record.id === params.targetRecordId)
      .reduce(
      (total, record) =>
        total +
        record.images.filter((image) =>
          isPendingCloudSyncStatus(image.sync.status)
        ).length,
      0
    );
    const total = Number(archiveUpdated) +
      (!params.targetRecordId && isPendingCloudSyncStatus(detail.archive.sync.status) ? 1 : 0) +
      pendingRecords.length +
      pendingImageCount;
    let completed = Number(archiveUpdated);

    if (
      !params.targetRecordId &&
      isPendingCloudSyncStatus(detail.archive.sync.status) &&
      detail.archive.sync.operation_kind === "update-archive" &&
      (detail.archive.local_role !== "cloud-offline-cache" ||
        (detail.archive.local_owner_user_id === userId &&
         detail.archive.source_cloud_archive_id === cloudArchiveId))
    ) {
      try {
        archiveUpdated = await syncArchiveUpdate({
          detail,
          cloudArchiveId,
          userId,
          ownerContext: params.ownerContext,
        });
      } catch (error) {
        failedCount += 1;
        lastError = errorMessage(error, "项目资料上传失败。");
      }
      completed += 1;
      params.onProgress?.({ completed, total, label: "archive" });
    }

    for (const record of pendingRecords) {
      if (!isAndroidOnline()) {
        lastError = "网络已断开，剩余内容保留在本机。";
        break;
      }
      try {
        params.onProgress?.({ completed, total, label: "record", recordId: record.id });
        await syncRecord({ record, cloudArchive, userId, cycleMap });
        recordCount += 1;
        if (!record.images.some(image => isPendingCloudSyncStatus(image.sync.status))) confirmedRecords.add(record.id);
      } catch (error) {
        failedCount += 1;
        lastError = errorMessage(error, "记录上传失败。");
      }
      completed += 1;
      params.onProgress?.({ completed, total, label: "record", recordId: record.id });
    }

    const refreshed = await getLocalArchiveDetail(
      params.localArchiveId,
      params.ownerContext,
      true
    );
    for (const record of (refreshed?.records || [])
      .filter((record) => !params.targetRecordId || record.id === params.targetRecordId)) {
      // A reserved ID alone does not mean the server accepted the parent record.
      if (params.resumeVerifiedObjects && record.sync.operation_kind === "create-record" && record.sync.status !== "synced") continue;
      const photos = record.images.filter(candidate => isPendingCloudSyncStatus(candidate.sync.status));
      if (photos.length) confirmedRecords.delete(record.id);
      const failuresBefore = failedCount;
      const confirmedImageIds:string[] = [];
      const imagesBefore = imageCount;
      for (const image of photos) {
        if (!isAndroidOnline()) {
          lastError = "网络已断开，剩余照片保留在本机。";
          break;
        }
        const cloudRecordId =
          cleanText(image.sync.cloud_record_id) ||
          cleanText(record.sync.cloud_record_id);
        if (!isStableCloudOperationId(cloudRecordId)) {
          failedCount += 1;
          lastError = "照片依赖的记录尚未上传，照片仍保留在本机。";
          const imageOperationId = cleanText(image.sync.client_operation_id);
          if (isStableCloudOperationId(imageOperationId)) {
            await updateLocalImageCloudSyncOperation(
              image.id,
              imageOperationId!,
              {
                status: "failed",
                cloud_archive_id: cloudArchiveId,
                last_error: lastError,
              }
            ).catch(() => undefined);
          }
          completed += 1;
          params.onProgress?.({ completed, total, label: "image", confirmedImageIds: [...confirmedImageIds], recordId: record.id });
          continue;
        }
        try {
          params.onProgress?.({ completed, total, label: "image", confirmedImageIds: [...confirmedImageIds], recordId: record.id, imageId: image.id, imageFraction: 0 });
          const mirrorOutcome = await syncImage({
            onBytes: fraction => params.onProgress?.({ completed: completed + fraction, total, label: "image", confirmedImageIds: [...confirmedImageIds], recordId: record.id, imageId: image.id, imageFraction: fraction }),
            resumeVerifiedObjects: params.resumeVerifiedObjects,
            image,
            cloudArchiveId,
            cloudRecordId: cloudRecordId!,
            userId,
          });
          imageCount += 1;
          confirmedImageIds.push(image.id);
          // The cloud source is committed, but an R2 full/thumb journal
          // may still need user-directed verification. Never report PASS here.
          if (process.env.NEXT_PUBLIC_R2_MEDIA_MIRROR_ENABLED === "true" &&
              (mirrorOutcome === "full_pending" || mirrorOutcome === "thumb_pending")) {
            failedCount += 1;
            lastError = "云端原图已保存，R2镜像仍待核实；请使用手动补镜像，不要重新上传原图。";
          }
        } catch (error) {
          failedCount += 1;
          lastError = errorMessage(error, "照片上传失败。");
        }
        completed += 1;
        params.onProgress?.({ completed, total, label: "image", confirmedImageIds: [...confirmedImageIds], recordId: record.id });
      }
      // A retry with only photos pending counts once, after the last receipt.
      if (photos.length && imageCount - imagesBefore === photos.length && failedCount === failuresBefore &&
          !isPendingCloudSyncStatus(record.sync.status)) confirmedRecords.add(record.id);
    }

    if (detail.archive.local_role === "cloud-offline-cache" && cloudArchiveId) {
      const latestDetail = await getLocalArchiveDetail(
        params.localArchiveId,
        params.ownerContext,
        true
      );
      const cacheUpdatedAt = Date.parse(
        latestDetail?.archive.updated_at || detail.archive.updated_at || ""
      );
      const hasSyncedLocalOriginals = Boolean(latestDetail?.records.some((record) => {
        const recordSyncedAt = Date.parse(record.updated_at || record.sync.last_sync_at || "");
        if (
          record.sync.status === "synced" &&
          cleanText(record.sync.cloud_record_id) &&
          Number.isFinite(cacheUpdatedAt) &&
          recordSyncedAt > cacheUpdatedAt
        ) return true;
        return record.images.some((image) =>
          image.sync.status === "synced" &&
          cleanText(image.sync.cloud_media_id) &&
          Number.isFinite(cacheUpdatedAt) &&
          Date.parse(image.sync.last_sync_at || "") > cacheUpdatedAt
        );
      }));

      if (recordCount > 0 || imageCount > 0 || hasSyncedLocalOriginals) {
        try {
          // Refresh the cloud-backed offline copy before removing any synced
          // upload originals. The cache writer preserves every pending row.
          await refreshCloudOfflineCacheForArchive(cloudArchiveId, params.ownerContext);
        } catch (error) {
          failedCount += 1;
          cacheRefreshFailed = true;
          const cacheError = errorMessage(error, "离线缓存更新失败。");
          const cacheWarning = "云端已保存的成功内容未完成本机缓存替换，原始记录和照片已保留。";
          lastError = lastError
            ? `${lastError}；${cacheWarning}`
            : `${cacheWarning}${cacheError}`;
        }
      }
    }

    await clearPendingCloudSyncPromptIfComplete(
      params.localArchiveId,
      params.ownerContext
    );
    const remaining = params.targetRecordId
      ? (await getLocalArchiveDetail(params.localArchiveId, params.ownerContext, true))
        ?.records.find((record) => record.id === params.targetRecordId &&
          (isPendingCloudSyncStatus(record.sync.status) ||
           record.images.some((image) => isPendingCloudSyncStatus(image.sync.status))))
      : (await listPendingCloudSyncSummaries(params.ownerContext))
        .find((summary) => summary.local_archive_id === params.localArchiveId);
    if (remaining && !lastError) {
      lastError = "还有新的本机改动待上传，请再次上传。";
    }

    const success = !remaining && failedCount === 0;
    if (
      success &&
      detail.archive.local_role === "local-project" &&
      detail.archive.migration_cloud_archive_id
    ) {
      await convertPendingCloudProjectToOfflineCache(
        params.localArchiveId,
        cloudArchiveId,
        params.ownerContext
      );
    }
    return {
      success,
      cacheRefreshFailed: cacheRefreshFailed && !remaining && failedCount === 1,
      cloudArchiveId,
      archiveUpdated,
      confirmedRecords: confirmedRecords.size,
      recordCount,
      imageCount,
      failedCount,
      ...(taxonomyWarning ? { taxonomyWarning } : {}),
      ...(success
        ? {}
        : { error: lastError || "部分内容尚未上传，请稍后重试。" }),
    };
  } catch (error) {
    return {
      success: false,
      cloudArchiveId,
      archiveUpdated,
      confirmedRecords: confirmedRecords.size,
      recordCount,
      imageCount,
      failedCount: Math.max(1, failedCount),
      error: errorMessage(error, "上传本机改动失败，请稍后重试。"),
    };
  } finally {
    dispatchPendingSyncUpdated(params.localArchiveId);
  }
}

export async function syncAllPendingCloudArchives(params: {
  ownerContext: LocalArchiveOwnerContext;
  onProgress?: (
    localArchiveId: string,
    progress: PendingCloudSyncProgress
  ) => void;
}): Promise<PendingCloudSyncResult[]> {
  // Full-queue preparation writes IndexedDB. Verify the server-side Owner
  // before that first write, not only inside each later archive upload.
  const userId = cleanText(params.ownerContext?.userId);
  const blocked = (error: string): PendingCloudSyncResult[] => [{
    success: false, cloudArchiveId: null, archiveUpdated: false,
    recordCount: 0, imageCount: 0, failedCount: 1, error,
  }];
  if (!userId) return blocked("请先登录，再上传本机改动。");
  if (!isAndroidOnline() && !(await recheckAndroidConnectivity())) {
    return blocked(getAndroidConnectivitySnapshot().transportStatus === "connected"
      ? "手机已连接网络，但云端服务校验未通过；待上传资料已保留。"
      : "当前无网络连接，待上传资料已保留。");
  }
  let verifiedUserId: string | null = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error) verifiedUserId = data.user?.id || null;
  } catch {
    // An unavailable or timed-out identity check is not permission to queue.
  }
  if (verifiedUserId !== userId) {
    return blocked("当前登录Owner与待上传资料不一致，队列保持不变。");
  }
  await preparePendingCloudSyncQueue(params.ownerContext);
  const summaries = await listPendingCloudSyncSummaries(params.ownerContext);
  const results: PendingCloudSyncResult[] = [];
  for (const summary of summaries) {
    results.push(
      await syncPendingCloudArchive({
        localArchiveId: summary.local_archive_id,
        ownerContext: params.ownerContext,
        onProgress: (progress) =>
          params.onProgress?.(summary.local_archive_id, progress),
      })
    );
  }
  return results;
}
