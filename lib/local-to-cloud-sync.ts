import { normalizePlantingRegion } from "@/lib/planting-region";
import { createImageThumbnailFile, standardizeRecordPhotoFile } from "@/lib/image-compression";
import { uploadMediaStorageObject, assertRecordPhotoAttachmentsVerified } from "@/lib/media-storage-upload";
import { mirrorCommittedRecordMedia } from "@/lib/r2-business-media-mirror";
import {
  completeLocalArchiveCloudTransfer,
  getLocalArchiveDetail,
  isLocalArchiveVisibleToOwner,
  updateLocalArchiveMigrationState,
  updateLocalImageSyncMeta,
  updateLocalRecordSyncMeta,
  type LocalArchive,
  type LocalArchiveCycle,
  type LocalArchiveOwnerContext,
  type LocalImage,
  type LocalRecordWithImages,
} from "@/lib/local-offline-db";
import {
  cancelStorageUploadReservation,
  reconcileMediaUploadCommit,
  reserveStorageUpload,
  settleStorageUploadReservation,
} from "@/lib/storage-usage";
import {
  isStorageUploadMaintenance,
  STORAGE_UPLOAD_MAINTENANCE_SYNC_MESSAGE,
  STORAGE_UPLOAD_MAINTENANCE_SYNC_NOT_STARTED_MESSAGE,
} from "@/lib/storage-upload-maintenance";
import { supabase } from "@/lib/supabase";
import { canCreateMembershipContent, normalizeMembershipRpcResult } from "@/lib/membership";
import { stableTransferRecordId, uniqueCloudArchiveTitle } from "@/lib/local-transfer-identity";
import { createNativeSafStorage, getLocalSafDirectory } from "@/lib/local-saf-native";
import { readSafCommitted } from "@/lib/local-saf-core";
import {
  advanceSafLocalCloudTransfer, ensurePreparedCloudArchive,
  prepareSafLocalCloudTransfer, type PreparedLocalCloudTransfer,
} from "@/lib/local-saf-cloud-transfer";
import {
  isMissingDatabaseColumn,
  withoutCapturedAt,
} from "@/lib/supabase-schema-compat";

export type LocalToCloudVisibility = "private" | "public";

export type LocalToCloudResult =
  | {
      success: true;
      cloudArchiveId: string;
    }
  | {
      success: false;
      cloudArchiveId?: string | null;
      error: string;
      partialFailure?: boolean;
    };

export type PendingCloudOfflineUploadResult =
  | { success: true; cloudArchiveId: string; uploadedCount: number }
  | { success: false; cloudArchiveId?: string | null; error: string; uploadedCount: number };

type CloudRecordRow = {
  id: string;
};

type CloudCycleRow = {
  id: string;
  cycle_no: number;
};

type SupabaseMutationError = {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string | null;
};

function cleanText(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed || null;
}

function isUuid(value?: string | null) {
  return Boolean(
    value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value
      )
  );
}

function safeFileName(value?: string | null) {
  return (value?.trim() || "local-image.jpg").replace(/[^\w.\-]+/g, "_");
}

function getLocalArchiveSystemName(archive: LocalArchive) {
  return cleanText(archive.system_name) || cleanText(archive.species_name);
}

function getUserFacingSyncError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "转到云空间失败，请稍后重试。";
}

function getSupabaseErrorMessage(error?: SupabaseMutationError | null) {
  return (
    cleanText(error?.message) ||
    cleanText(error?.details) ||
    cleanText(error?.hint) ||
    cleanText(error?.code) ||
    "未知错误"
  );
}

function logArchiveMutationError(
  label: string,
  error: SupabaseMutationError | null,
  payload: Record<string, unknown>
) {
  if (process.env.NODE_ENV === "production") return;

  console.error(label, {
    message: error?.message,
    details: error?.details,
    hint: error?.hint,
    code: error?.code,
    payload: {
      title: payload.title,
      category: payload.category,
      species_id: payload.species_id,
      species_name_snapshot: payload.species_name_snapshot,
      system_name: payload.system_name,
      source: payload.source,
      note: payload.note ? "[has note]" : null,
      archive_summary: payload.archive_summary ? "[has summary]" : null,
      user_id: payload.user_id,
      is_public: payload.is_public,
    },
  });
}

async function chooseNewCloudArchiveTitle(userId: string, original: string) {
  const names = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("archives").select("title")
      .eq("user_id", userId).range(offset, offset + 499);
    if (error) throw Error("无法核对云端项目名称，请稍后重试。");
    const page = data || [];
    for (const row of page) names.add(String(row.title || "").trim());
    if (page.length < 500) break;
  }
  return uniqueCloudArchiveTitle(original, names);
}

async function findExistingCloudRecord(params: {
  archiveId: string;
  userId: string;
  record: LocalRecordWithImages;
}) {
  let query = supabase
    .from("records")
    .select("id")
    .eq("archive_id", params.archiveId)
    .eq("user_id", params.userId)
    .eq("record_time", params.record.record_time)
    .limit(1);

  if (params.record.note) {
    query = query.eq("note", params.record.note);
  } else {
    query = query.or("note.is.null,note.eq.");
  }

  const { data, error } = await query;
  if (error) {
    console.error("find existing cloud record error:", error);
    return null;
  }

  return (data?.[0] as CloudRecordRow | undefined)?.id || null;
}

async function ensureCloudArchive(params: {
  archive: LocalArchive;
  userId: string;
  visibility: LocalToCloudVisibility;
  existingCloudArchiveId?: string | null;
  preparedTransfer?: PreparedLocalCloudTransfer | null;
}) {
  const systemName = getLocalArchiveSystemName(params.archive);
  if (!systemName) throw new Error("关联指引不能为空。");

  const isPublic = params.visibility === "public";
  const speciesId =
    params.archive.category === "plant" && isUuid(params.archive.plant_id)
      ? params.archive.plant_id
      : null;
  const basePayload = {
    title: params.preparedTransfer
      ? await chooseNewCloudArchiveTitle(params.userId, params.archive.title.trim())
      : params.archive.title.trim(),
    category: params.archive.category,
    species_id: speciesId,
    species_name_snapshot:
      params.archive.category === "plant"
        ? params.archive.species_name || systemName
        : null,
    system_name: params.archive.category === "plant" ? null : systemName,
    source: params.archive.source || null,
    planting_region: normalizePlantingRegion(params.archive.planting_region),
    note: params.archive.note || null,
    archive_summary: params.archive.archive_summary || null,
    cycle_enabled: Boolean(params.archive.cycle_enabled),
    next_cycle_name: params.archive.next_cycle_name || null,
    user_id: params.userId,
    is_public: isPublic,
    default_record_visibility: params.visibility,
  };

  if (params.preparedTransfer) {
    const transfer = params.preparedTransfer;
    const { data: currentIdentity, error: currentIdentityError } = await supabase.auth.getUser();
    if (currentIdentityError || currentIdentity.user?.id !== transfer.targetUserId ||
        params.userId !== transfer.targetUserId) {
      throw new Error("云账号已变更，请重新登录此次转云的原账号。");
    }
    const resolved = await ensurePreparedCloudArchive({
      async findById(id) {
        const { data, error } = await supabase.from("archives")
          .select("id,user_id,local_transfer_token").eq("id", id).maybeSingle();
        if (error) throw new Error(`核对转云目标失败：${getSupabaseErrorMessage(error)}`);
        return data;
      },
      async insert(payload) {
        const { error } = await supabase.from("archives").insert([payload]);
        if (error) throw new Error(`创建云端项目失败：${getSupabaseErrorMessage(error)}`);
      },
    }, transfer, params.userId, basePayload);
    // A retry preserves the already-created remote title and target identity.
    return resolved.id;
  }

  if (params.existingCloudArchiveId) {
    const { data, error } = await supabase
      .from("archives")
      .update(basePayload)
      .eq("id", params.existingCloudArchiveId)
      .eq("user_id", params.userId)
      .select("id")
      .maybeSingle();

    if (error) {
      logArchiveMutationError("update migrated cloud archive error", error, basePayload);
      throw new Error(`继续转云端项目失败：${getSupabaseErrorMessage(error)}`);
    }

    if (data?.id) return data.id as string;
  }

  const { data, error } = await supabase
    .from("archives")
    .insert([basePayload])
    .select("id")
    .single();

  if (error || !data?.id) {
    logArchiveMutationError("create migrated cloud archive error", error, basePayload);
    throw new Error(`创建云端项目失败：${getSupabaseErrorMessage(error)}`);
  }

  return data.id as string;
}

async function ensureCloudRecord(params: {
  archiveId: string;
  userId: string;
  visibility: LocalToCloudVisibility;
  record: LocalRecordWithImages;
  cycleId?: string | null;
  stableTargetId?: string | null;
}) {
  const recordVisibility = params.record.source_cloud_visibility === "public" || params.record.source_cloud_visibility === "private"
    ? params.record.source_cloud_visibility
    : params.visibility;
  const currentPayload = {
    cycle_id: params.cycleId || null,
    note: params.record.note || "",
    visibility: recordVisibility,
    photo_time: params.record.record_time,
    record_time: params.record.record_time,
  };
  if (params.stableTargetId) {
    const targetId = params.stableTargetId;
    const verify = async () => {
      const result = await supabase.from("records").select("id,user_id,archive_id")
        .eq("id", targetId).maybeSingle();
      if (result.error) throw Error("核对转云记录失败，请重试。");
      if (result.data && (result.data.user_id !== params.userId ||
          result.data.archive_id !== params.archiveId)) {
        throw Error("转云记录身份冲突，已停止上传。");
      }
      return result.data;
    };
    let existing = await verify();
    if (!existing) {
      const insert = await supabase.from("records").insert([{
        id: targetId, archive_id: params.archiveId, cycle_id: params.cycleId || null,
        user_id: params.userId, note: params.record.note || "",
        visibility: recordVisibility, photo_time: params.record.record_time,
        record_time: params.record.record_time,
        upload_time: params.record.created_at || new Date().toISOString(),
        created_at: params.record.created_at || undefined, status_tag: null,
      }]);
      existing = await verify();
      if (!existing) throw Error(insert.error?.message || "创建转云记录失败，请重试。");
    }
    const update = await supabase.from("records").update(currentPayload)
      .eq("id", targetId).eq("archive_id", params.archiveId).eq("user_id", params.userId);
    if (update.error) throw Error("更新转云记录失败，请重试。");
    await updateLocalRecordSyncMeta(params.record.id, {
      status: "pending-cloud-sync", cloud_archive_id: params.archiveId,
      cloud_record_id: targetId, last_sync_at: new Date().toISOString(),
    });
    return targetId;
  }

  const existingRecordId = cleanText(params.record.sync?.cloud_record_id);
  if (existingRecordId) {
    const { error } = await supabase
      .from("records")
      .update(currentPayload)
      .eq("id", existingRecordId)
      .eq("archive_id", params.archiveId)
      .eq("user_id", params.userId);
    if (error) throw new Error("更新待上传云端记录失败，请稍后重试。");
    return existingRecordId;
  }

  const foundRecordId = await findExistingCloudRecord(params);
  if (foundRecordId) {
    const { error: cycleError } = await supabase
      .from("records")
      .update(currentPayload)
      .eq("id", foundRecordId)
      .eq("archive_id", params.archiveId)
      .eq("user_id", params.userId);
    if (cycleError) throw new Error("更新待上传云端记录失败，请稍后重试。");

    await updateLocalRecordSyncMeta(params.record.id, {
      status: "pending-cloud-sync",
      cloud_archive_id: params.archiveId,
      cloud_record_id: foundRecordId,
      last_sync_at: new Date().toISOString(),
    });
    return foundRecordId;
  }

  const { data, error } = await supabase
    .from("records")
    .insert([
      {
        archive_id: params.archiveId,
        cycle_id: params.cycleId || null,
        user_id: params.userId,
        note: params.record.note || "",
        visibility: recordVisibility,
        photo_time: params.record.record_time,
        record_time: params.record.record_time,
        upload_time: params.record.created_at || new Date().toISOString(),
        created_at: params.record.created_at || undefined,
        status_tag: null,
      },
    ])
    .select("id")
    .single();

  if (error || !data?.id) {
    console.error("create migrated cloud record error:", error);
    throw new Error("创建云端记录失败，请稍后重试。");
  }

  await updateLocalRecordSyncMeta(params.record.id, {
    status: "pending-cloud-sync",
    cloud_archive_id: params.archiveId,
    cloud_record_id: data.id,
    last_sync_at: new Date().toISOString(),
  });

  return data.id as string;
}

export async function ensureCloudCycles(params: {
  archiveId: string;
  cycles: LocalArchiveCycle[];
}) {
  const cycleIdMap = new Map<string, string>();
  if (params.cycles.length === 0) return cycleIdMap;

  const { data: existingRows, error: existingError } = await supabase
    .from("archive_cycles")
    .select("id, cycle_no")
    .eq("archive_id", params.archiveId);

  if (existingError) {
    console.error("load migrated archive cycles error:", existingError);
    throw new Error("读取云端周期失败，请稍后重试。");
  }

  const cloudByCycleNo = new Map(
    ((existingRows || []) as CloudCycleRow[]).map((cycle) => [cycle.cycle_no, cycle])
  );

  for (const cycle of [...params.cycles].sort((a, b) => a.cycle_no - b.cycle_no)) {
    const payload = {
      archive_id: params.archiveId,
      cycle_no: cycle.cycle_no,
      display_name: cycle.display_name || null,
      status: cycle.status,
      started_at: cycle.started_at,
      ended_at: cycle.status === "ended" ? cycle.ended_at || cycle.updated_at : null,
    };
    let cloudCycle = cloudByCycleNo.get(cycle.cycle_no) || null;

    if (cloudCycle) {
      const { error } = await supabase
        .from("archive_cycles")
        .update(payload)
        .eq("id", cloudCycle.id)
        .eq("archive_id", params.archiveId);
      if (error) {
        console.error("update migrated archive cycle error:", error);
        throw new Error(`更新云端第${cycle.cycle_no}个周期失败，请稍后重试。`);
      }
    } else {
      const { data, error } = await supabase
        .from("archive_cycles")
        .insert([payload])
        .select("id, cycle_no")
        .single();

      if (error || !data?.id) {
        const { data: racedCycle } = await supabase
          .from("archive_cycles")
          .select("id, cycle_no")
          .eq("archive_id", params.archiveId)
          .eq("cycle_no", cycle.cycle_no)
          .maybeSingle();
        if (!racedCycle?.id) {
          console.error("create migrated archive cycle error:", error);
          throw new Error(`创建云端第${cycle.cycle_no}个周期失败，请稍后重试。`);
        }
        cloudCycle = racedCycle as CloudCycleRow;
      } else {
        cloudCycle = data as CloudCycleRow;
      }

      cloudByCycleNo.set(cycle.cycle_no, cloudCycle);
    }

    cycleIdMap.set(cycle.id, cloudCycle.id);
  }

  return cycleIdMap;
}

// Upload only an absent object, or resume the exact previously staged bytes.
// A rejected/ambiguous read is never evidence of absence.
async function stageLocalTransferObject(path: string, file: Blob, ownerId: string) {
  const assertOwner = async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || data.user?.id !== ownerId || !path.startsWith(ownerId + "/"))
      throw new Error("图片上传账号已变化，请重新登录。");
  };
  const state = async () => {
    await assertOwner();
    const { data, error } = await supabase.storage.from("media").download(path);
    if (error) {
      const code = Number((error as { statusCode?: string | number }).statusCode || 0);
      if ([400, 404].includes(code) && /not.found|does.not.exist/i.test(error.message)) return "missing" as const;
      throw new Error("无法确认已上传图片，请稍后重试。");
    }
    if (!data || data.size !== file.size) throw new Error("已上传图片与本机素材不一致，原资料已保留。");
    const [a,b] = await Promise.all([data.arrayBuffer(),file.arrayBuffer()]);
    const aa = new Uint8Array(a), bb = new Uint8Array(b);
    if (!aa.every((byte,index) => byte === bb[index]))
      throw new Error("已上传图片与本机素材不一致，原资料已保留。");
    return "present" as const;
  };
  if (await state() === "present") return;
  await assertOwner();
  const result = await uploadMediaStorageObject(path,file,{contentType:file.type || "image/jpeg",upsert:false});
  if (result.error) {
    if (await state() === "present") return;
    throw result.error;
  }
  if (await state() !== "present") throw new Error("图片上传状态待确认，原资料已保留。");
}

export async function uploadLocalImageToCloud(params: {
  image: LocalImage;
  cloudRecordId: string;
  cloudArchiveId: string;
  userId: string;
}) {
  if (
    params.image.sync?.status === "synced" &&
    params.image.sync?.cloud_record_id === params.cloudRecordId &&
    params.image.sync?.cloud_media_id
  ) {
    return;
  }

  const originalFile = new File(
    [params.image.blob],
    params.image.name || `${params.image.id}.jpg`,
    {
      type: params.image.mime_type || params.image.blob.type || "image/jpeg",
      lastModified: new Date(
        params.image.captured_at || params.image.created_at || Date.now()
      ).getTime(),
    }
  );
  // Reuse photos known to have been re-encoded locally. Legacy files may
  // retain EXIF GPS; process a copy before cloud upload, keeping local bytes intact.
  const standard = params.image.metadata_stripped ? null
    : await standardizeRecordPhotoFile(originalFile, { requireSanitized: true });
  const uploadFile = standard?.file || originalFile;
  const thumbnail = await createImageThumbnailFile(uploadFile);
  const thumbFile = thumbnail.wasGenerated ? thumbnail.file : null;
  const safeName = safeFileName(uploadFile.name);
  const fileName = `${params.userId}/${params.cloudRecordId}/local-${params.image.id}-${safeName}`;
  const thumbName = thumbFile
    ? `${params.userId}/${params.cloudRecordId}/thumbs/local-${params.image.id}-${safeFileName(thumbFile.name)}`
    : null;

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== params.userId) throw new Error("图片上传账号已变化，请重新登录。");
  const existingMedia = await reconcileMediaUploadCommit({ storagePath: fileName });
  if (existingMedia.status === "unknown") {
    throw new Error("无法确认图片云端状态，请稍后重试。");
  }
  if (existingMedia.status === "found") {
    await updateLocalImageSyncMeta(params.image.id, {
      status: "synced",
      cloud_archive_id: params.cloudArchiveId,
      cloud_record_id: params.cloudRecordId,
      cloud_media_id: existingMedia.mediaId,
      cloud_media_url: null,
      last_sync_at: new Date().toISOString(),
    });
    return;
  }

  const reservedBytes = uploadFile.size + (thumbFile?.size || 0);
  const prior = await supabase.rpc("get_my_r03_record_photo_reservation", {
    p_record_id: params.cloudRecordId, p_path: fileName,
    p_thumb_path: thumbName, p_bytes: uploadFile.size, p_thumb_bytes: thumbFile?.size || 0,
  });
  if (prior.error || !Array.isArray(prior.data) || prior.data.length > 1)
    throw new Error("无法确认图片上传预约，请稍后重试。");
  const priorReservation = prior.data[0] as { reservation_id?: string; media_id?: string } | undefined;
  if (priorReservation && (!priorReservation.reservation_id || !priorReservation.media_id))
    throw new Error("图片上传预约不完整，原资料已保留。");
  const targetMediaId = priorReservation?.media_id || crypto.randomUUID();
  const reserveResult = await reserveStorageUpload({
    reservationId: priorReservation?.reservation_id,
    preserveOnUncertainError: true,
    requireIdempotentReservation: true,
    targetType: "media",
    targetId: targetMediaId,
    targetParentId: params.cloudRecordId,
    storagePath: fileName,
    storageBytes: uploadFile.size,
    thumbPath: thumbName,
    thumbBytes: thumbFile?.size || 0,
  });

  if (!reserveResult.ok) {
    if (reserveResult.message === "storage_limit_exceeded") {
      throw new Error("存储空间不足，请删除部分图片或升级云空间容量。");
    }
    if (reserveResult.message === "membership_inactive") {
      throw new Error("当前云空间状态暂不能上传图片。");
    }
    if (reserveResult.message === "upload_maintenance") {
      throw new Error(STORAGE_UPLOAD_MAINTENANCE_SYNC_MESSAGE);
    }
    throw new Error("容量检查失败，请稍后重试。");
  }

  const reservation = {
    reservation_id: reserveResult.reservation_id,
    reservation_mode: reserveResult.reservation_mode,
    reserved_bytes: reservedBytes,
  } as const;

  let uploadedThumbPath: string | null = null;
  let uploadedThumbBytes = 0;
  let mediaCommitted = false;
  // From the first staging read onward, an uncertain outcome must keep the
  // exact reservation and local bytes. Cancellation is allowed only before
  // staging starts on a newly reserved operation.
  let cleanupAllowed = !priorReservation;

  try {
    const { data: verifiedAuth, error: verifiedAuthError } = await supabase.auth.getUser();
    if (verifiedAuthError || verifiedAuth.user?.id !== params.userId) {
      cleanupAllowed = false;
      throw new Error("图片上传账号已变化，请重新登录。");
    }
    if (await isStorageUploadMaintenance()) throw new Error(STORAGE_UPLOAD_MAINTENANCE_SYNC_MESSAGE);
    cleanupAllowed = false;
    await stageLocalTransferObject(fileName, uploadFile, params.userId);
    if (thumbFile && thumbName) {
      await stageLocalTransferObject(thumbName, thumbFile, params.userId);
      uploadedThumbPath = thumbName;
      uploadedThumbBytes = thumbFile.size;
    }
    await assertRecordPhotoAttachmentsVerified([fileName, uploadedThumbPath]);
    const { data: finalAuth, error: finalAuthError } = await supabase.auth.getUser();
    if (finalAuthError || finalAuth.user?.id !== params.userId) throw new Error("图片上传账号已变化，请重新登录。");
    const actualBytes = uploadFile.size + uploadedThumbBytes;
    const mediaPayload = {
      id: targetMediaId,
      record_id: params.cloudRecordId,
      type: "image",
      url: null,
      user_id: params.userId,
      size_mb: actualBytes / (1024 * 1024),
      size_bytes: actualBytes,
      storage_path: fileName,
      thumb_url: null,
      thumb_path: uploadedThumbPath,
      mime_type: uploadFile.type || "image/jpeg",
      width: standard?.width ?? params.image.width ?? null,
      height: standard?.height ?? params.image.height ?? null,
      original_filename: originalFile.name,
      captured_at: params.image.captured_at || null,
      sort_order: params.image.sort_order || 0,
      storage_class: "hot",
      ...(reservation.reservation_id
        ? { upload_reservation_id: reservation.reservation_id }
        : {}),
    };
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
      mediaInsertResult = await supabase
        .from("media")
        .insert([withoutCapturedAt(mediaPayload)])
        .select("id")
        .single();
    }

    const { data: mediaRow, error: mediaError } = mediaInsertResult;
    let mediaId = mediaRow?.id ? String(mediaRow.id) : null;

    if (mediaError || !mediaId) {
      console.error("migrate local media insert error:", mediaError);
      const reconciliation = await reconcileMediaUploadCommit({ storagePath: fileName });
      if (reconciliation.status === "found") {
        mediaId = reconciliation.mediaId;
      } else if (reconciliation.status === "unknown") {
        cleanupAllowed = false;
        throw new Error("图片保存状态待确认，已保留上传内容，请稍后重试。");
      } else {
        throw new Error("图片云端记录保存失败，请稍后重试。");
      }
    }
    mediaCommitted = true;

    const settled = await settleStorageUploadReservation({
      reservation,
      targetType: "media",
      targetId: mediaId,
      legacyActualBytes: actualBytes,
    });
    if (settled.ok) {
      const mirror = await mirrorCommittedRecordMedia({
        mediaId, ownerId: params.userId, thumbPath: uploadedThumbPath,
      });
      if (mirror.endsWith("_pending")) console.warn("R2 local-sync mirror pending:", mirror);
    }

    await updateLocalImageSyncMeta(params.image.id, {
      status: "synced",
      cloud_archive_id: params.cloudArchiveId,
      cloud_record_id: params.cloudRecordId,
      cloud_media_id: mediaId,
      cloud_media_url: null,
      last_sync_at: new Date().toISOString(),
    });
  } catch (error) {
    // No object deletion on staging, verification or attachment uncertainty.
    if (!mediaCommitted && cleanupAllowed) {
      await cancelStorageUploadReservation(reservation);
    }
    throw error;
  }
}

async function markRecordSynced(params: {
  record: LocalRecordWithImages;
  cloudArchiveId: string;
  cloudRecordId: string;
}) {
  await updateLocalRecordSyncMeta(params.record.id, {
    status: "synced",
    cloud_archive_id: params.cloudArchiveId,
    cloud_record_id: params.cloudRecordId,
    last_sync_at: new Date().toISOString(),
  });
}

export async function uploadPendingCloudOfflineRecords(params: {
  localArchiveId: string;
  ownerContext: LocalArchiveOwnerContext;
}): Promise<PendingCloudOfflineUploadResult> {
  const userId = cleanText(params.ownerContext.userId);
  if (!userId) {
    return { success: false, error: "请先登录，再上传离线记录。", uploadedCount: 0 };
  }

  const detail = await getLocalArchiveDetail(
    params.localArchiveId,
    params.ownerContext
  );
  if (!detail || detail.archive.local_role !== "cloud-offline-cache") {
    return {
      success: false,
      error: "离线副本不存在，或当前账号无权查看。",
      uploadedCount: 0,
    };
  }

  const cloudArchiveId = cleanText(detail.archive.source_cloud_archive_id);
  if (!cloudArchiveId) {
    return {
      success: false,
      error: "无法确认原云端项目，待上传记录仍保留在本机。",
      uploadedCount: 0,
    };
  }

  const { data: cloudArchive, error: cloudArchiveError } = await supabase
    .from("archives")
    .select("id, status, is_public")
    .eq("id", cloudArchiveId)
    .eq("user_id", userId)
    .maybeSingle();

  if (cloudArchiveError) {
    return {
      success: false,
      cloudArchiveId,
      error: "暂时无法确认原云端项目状态，待上传记录仍保留在本机。",
      uploadedCount: 0,
    };
  }
  if (!cloudArchive?.id) {
    return {
      success: false,
      cloudArchiveId,
      error: "原云端项目已不存在，待上传记录仍保留在本机。",
      uploadedCount: 0,
    };
  }
  if (cloudArchive.status === "ended") {
    return {
      success: false,
      cloudArchiveId,
      error: "原云端项目已结束，待上传记录仍保留在本机。",
      uploadedCount: 0,
    };
  }

  const pendingRecords = detail.records
    .filter((record) => record.sync?.status === "pending-cloud-sync")
    .sort(
      (a, b) =>
        new Date(a.record_time || a.created_at).getTime() -
        new Date(b.record_time || b.created_at).getTime()
    );
  if (pendingRecords.length === 0) {
    return { success: true, cloudArchiveId, uploadedCount: 0 };
  }

  if (
    pendingRecords.some((record) =>
      record.images.some((image) => image.sync?.status === "pending-cloud-sync")
    ) &&
    (await isStorageUploadMaintenance())
  ) {
    return {
      success: false,
      cloudArchiveId,
      error: STORAGE_UPLOAD_MAINTENANCE_SYNC_NOT_STARTED_MESSAGE,
      uploadedCount: 0,
    };
  }

  const visibility: LocalToCloudVisibility =
    cloudArchive.is_public === false ? "private" : "public";
  let uploadedCount = 0;

  try {
    for (const record of pendingRecords) {
      const localCycle = record.cycle_id
        ? detail.archive.cycles?.find((cycle) => cycle.id === record.cycle_id)
        : null;
      if (record.cycle_id && !localCycle?.source_cloud_cycle_id) {
        throw new Error("无法确认记录所属的云端期次，待上传内容仍保留在本机。");
      }

      const cloudRecordId = await ensureCloudRecord({
        archiveId: cloudArchiveId,
        userId,
        visibility,
        record,
        cycleId: localCycle?.source_cloud_cycle_id || null,
      });

      if (record.location) {
        const { error: locationError } = await supabase.rpc(
          "set_record_location",
          { p_record_id: cloudRecordId, p_location: record.location }
        );
        if (locationError) {
          throw new Error("记录地点上传失败，待上传内容仍保留在本机。");
        }
      }

      for (const image of [...record.images]
        .filter((item) => item.sync?.status === "pending-cloud-sync")
        .sort((a, b) => a.sort_order - b.sort_order)) {
        await uploadLocalImageToCloud({
          image,
          cloudRecordId,
          cloudArchiveId,
          userId,
        });
      }

      await markRecordSynced({
        record,
        cloudArchiveId,
        cloudRecordId,
      });
      uploadedCount += 1;
    }

    return { success: true, cloudArchiveId, uploadedCount };
  } catch (error) {
    return {
      success: false,
      cloudArchiveId,
      uploadedCount,
      error:
        error instanceof Error
          ? error.message
          : "上传离线记录失败，未完成内容仍保留在本机。",
    };
  }
}

export async function syncLocalArchiveToCloud(params: {
  localArchiveId: string;
  ownerContext: LocalArchiveOwnerContext;
  visibility: LocalToCloudVisibility;
}): Promise<LocalToCloudResult> {
  const userId = cleanText(params.ownerContext.userId);
  if (!userId) {
    return {
      success: false,
      error: "请先登录，再转到云空间。",
    };
  }
  const { data: authenticated, error: authError } = await supabase.auth.getUser();
  if (authError || authenticated.user?.id !== userId) {
    return { success: false, error: "请用当前云账号重新验证身份后转云。" };
  }
  const { data: membershipData, error: membershipError } = await supabase.rpc("get_my_membership");
  if (membershipError || !canCreateMembershipContent(normalizeMembershipRpcResult(membershipData))) {
    return { success: false, error: "当前云权益不可用，本地项目和待上传内容已保留。" };
  }

  const detail = await getLocalArchiveDetail(params.localArchiveId, params.ownerContext);
  if (!detail) {
    return {
      success: false,
      error: "本地项目不存在，或当前账号无权查看。",
    };
  }

  const archive = detail.archive;
  if (archive.local_role === "cloud-offline-cache") {
    return {
      success: false,
      error: "云项目离线副本不能作为新的本地项目转云；请使用待上传记录入口。",
    };
  }
  if (!isLocalArchiveVisibleToOwner(archive, params.ownerContext)) {
    return {
      success: false,
      error: "当前账号无权转出这个本地项目。",
    };
  }
  if (!archive.title?.trim()) {
    return {
      success: false,
      error: "项目名称不能为空。",
    };
  }
  if (!getLocalArchiveSystemName(archive)) {
    return {
      success: false,
      error: "关联指引不能为空。",
    };
  }
  let safStorage: ReturnType<typeof createNativeSafStorage> | null = null;
  let preparedTransfer: PreparedLocalCloudTransfer | null = null;
  if ((await getLocalSafDirectory()).available) {
    try {
      safStorage = createNativeSafStorage();
      const committed = await readSafCommitted(safStorage);
      const safEntry = committed?.source.entries.find((entry) => entry.id === params.localArchiveId);
      if (safEntry) {
        // Old partially transferred IDB data has no proof that a fresh SAF target
        // is the same remote project. Do not prepare a second target for it.
        if (archive.migration_cloud_archive_id && !safEntry.archive.local_cloud_transfer) {
          return { success: false, error: "已有转云目标缺少 SAF 身份凭据，已停止重新创建。" };
        }
        const { data: identity, error: identityError } = await supabase.auth.getUser();
        if (identityError || identity.user?.id !== userId) {
          return { success: false, error: "请用当前云账号重新验证身份后继续转云。" };
        }
        preparedTransfer = await prepareSafLocalCloudTransfer(safStorage, params.localArchiveId, userId);
        if (archive.migration_cloud_archive_id &&
            archive.migration_cloud_archive_id !== preparedTransfer.targetCloudArchiveId) {
          return { success: false, error: "已有转云目标与 SAF 提交记录不一致，已停止转云。" };
        }
        await updateLocalArchiveMigrationState(params.localArchiveId,
          { local_cloud_transfer: preparedTransfer }, params.ownerContext);
      }
    } catch (error) {
      return { success: false, error: getUserFacingSyncError(error) };
    }
  }
  if (archive.migration_status === "migrating" && !preparedTransfer) {
    return {
      success: false,
      cloudArchiveId: archive.migration_cloud_archive_id || null,
      error: "这个本地项目正在转到云空间，请稍后再试。",
    };
  }

  const sourceCloudArchiveId = cleanText(archive.source_cloud_archive_id);
  if (sourceCloudArchiveId && !archive.migration_cloud_archive_id && !preparedTransfer) {
    const { data: sourceArchive, error: sourceArchiveError } = await supabase
      .from("archives")
      .select("id")
      .eq("id", sourceCloudArchiveId)
      .eq("user_id", userId)
      .maybeSingle();

    if (sourceArchiveError) {
      return {
        success: false,
        cloudArchiveId: sourceCloudArchiveId,
        error: "暂时无法确认原云端项目状态，请稍后重试。",
      };
    }

    if (sourceArchive?.id) {
      return {
        success: false,
        cloudArchiveId: sourceCloudArchiveId,
        error: "原云端项目仍然保留。开通或续费后请直接打开原项目继续记录；为避免重复，本机副本不会再次新建云端项目。",
      };
    }
  }

  const hasLocalImages = detail.records.some((record) => record.images.length > 0);
  if (hasLocalImages && (await isStorageUploadMaintenance())) {
    return {
      success: false,
      cloudArchiveId: archive.migration_cloud_archive_id || null,
      partialFailure: false,
      error: STORAGE_UPLOAD_MAINTENANCE_SYNC_NOT_STARTED_MESSAGE,
    };
  }

  let cloudArchiveId = preparedTransfer?.targetCloudArchiveId || cleanText(archive.migration_cloud_archive_id);
  let cloudCreated = false;
  const startedAt = new Date().toISOString();

  try {
    if (cloudArchiveId) {
      await updateLocalArchiveMigrationState(
        params.localArchiveId,
        {
          migration_status: "migrating",
          migration_started_at: startedAt,
          migration_error: null,
          migration_visibility: params.visibility,
          sync: {
            status: "pending-cloud-sync",
            cloud_archive_id: cloudArchiveId,
            last_sync_at: startedAt,
          },
        },
        params.ownerContext
      );
    }

    cloudArchiveId = await ensureCloudArchive({
      archive,
      userId,
      visibility: params.visibility,
      existingCloudArchiveId: cloudArchiveId,
      preparedTransfer,
    });
    cloudCreated = true;
    if (preparedTransfer && safStorage) {
      await advanceSafLocalCloudTransfer(safStorage, params.localArchiveId,
        preparedTransfer, "cloud-created");
    }

    await updateLocalArchiveMigrationState(
      params.localArchiveId,
      {
        migration_status: "migrating",
        migration_cloud_archive_id: cloudArchiveId,
        local_cloud_transfer: preparedTransfer
          ? { ...preparedTransfer, stage: "cloud-created" }
          : undefined,
        migration_started_at: startedAt,
        migration_error: null,
        migration_visibility: params.visibility,
        sync: {
          status: "pending-cloud-sync",
          cloud_archive_id: cloudArchiveId,
          last_sync_at: new Date().toISOString(),
        },
      },
      params.ownerContext
    );

    const cycleIdMap = await ensureCloudCycles({
      archiveId: cloudArchiveId,
      cycles: archive.cycles || [],
    });

    const sortedRecords = [...detail.records].sort(
      (a, b) =>
        new Date(a.record_time || a.created_at).getTime() -
        new Date(b.record_time || b.created_at).getTime()
    );

    for (const record of sortedRecords) {
      const cloudCycleId = record.cycle_id
        ? cycleIdMap.get(record.cycle_id)
        : null;
      if (record.cycle_id && !cloudCycleId) {
        throw new Error("记录所属周期迁移失败，请重试。");
      }

      const cloudRecordId = await ensureCloudRecord({
        archiveId: cloudArchiveId,
        userId,
        visibility: params.visibility,
        record,
        cycleId: cloudCycleId,
        stableTargetId: preparedTransfer
          ? await stableTransferRecordId(preparedTransfer.targetCloudArchiveId, record.id)
          : null,
      });
      if (record.location) {
        const { error: locationError } = await supabase.rpc("set_record_location", { p_record_id: cloudRecordId, p_location: record.location });
        if (locationError) throw new Error("记录地点保存失败，本地资料已保留，请稍后重试。");
      }


      for (const image of [...record.images].sort((a, b) => a.sort_order - b.sort_order)) {
        await uploadLocalImageToCloud({
          image,
          cloudRecordId,
          cloudArchiveId,
          userId,
        });
      }

      await markRecordSynced({
        record,
        cloudArchiveId,
        cloudRecordId,
      });
    }

    await updateLocalArchiveMigrationState(
      params.localArchiveId,
      {
        migration_status: "migrated",
        migration_cloud_archive_id: cloudArchiveId,
        migration_error: null,
        migration_visibility: params.visibility,
        migrated_at: new Date().toISOString(),
        sync: {
          status: "synced",
          cloud_archive_id: cloudArchiveId,
          last_sync_at: new Date().toISOString(),
        },
      },
      params.ownerContext
    );

    if (preparedTransfer && safStorage) {
      await advanceSafLocalCloudTransfer(safStorage, params.localArchiveId,
        preparedTransfer, "complete");
    }
    await completeLocalArchiveCloudTransfer(
      params.localArchiveId,
      cloudArchiveId,
      params.ownerContext
    );

    return {
      success: true,
      cloudArchiveId,
    };
  } catch (error) {
    const message = getUserFacingSyncError(error);
    await updateLocalArchiveMigrationState(
      params.localArchiveId,
      {
        migration_status: "failed",
        migration_cloud_archive_id: preparedTransfer && !cloudCreated
          ? archive.migration_cloud_archive_id || null : cloudArchiveId,
        migration_error: message,
        migration_visibility: params.visibility,
        sync: {
          status: "pending-cloud-sync",
          cloud_archive_id: cloudArchiveId,
          last_sync_at: new Date().toISOString(),
        },
      },
      params.ownerContext
    ).catch((stateError) => {
      console.error("save local migration failure state error:", stateError);
    });

    return {
      success: false,
      cloudArchiveId,
      partialFailure: preparedTransfer ? cloudCreated : Boolean(cloudArchiveId),
      error: message,
    };
  }
}
