import { isConfirmedCloudSourceMissing } from "@/lib/confirmed-cloud-catalog";
import { normalizePlantingRegion, type PlantingRegion } from "@/lib/planting-region";
import { loadDefaultRecordLocation, normalizeRecordLocation, type RecordLocation } from "@/lib/record-location";
import type { ArchiveCategory } from "@/lib/archive-categories";
import { isLocalDateBefore, toLocalDateEndIso } from "@/lib/archive-cycle-dates";
import type { PhotoQuality } from "@/lib/record-photo-quality";
import { standardizeRecordPhotoFile } from "@/lib/image-compression";
import { localImageBlobForIndexedDb, normalizeLocalImageBlob } from "@/lib/local-image-blob";
import { commitSafContent, readSafCommitted, type SafContent, type SafState } from "@/lib/local-saf-repository";
import { chooseAndValidateSafDirectory, regrantSavedSafDirectory } from "@/lib/local-saf-directory";
import { createNativeSafStorage, getLocalSafDirectory, isAndroidSafAvailable } from "@/lib/local-saf-native";
import { hydrateSafGeneration, readActiveSafGeneration } from "@/lib/local-saf-generation";
import { classifyLegacySafArchive } from "@/lib/local-saf-contract";
import { executeSafMigration, planLegacySafMigration, safContentFingerprint } from "@/lib/local-saf-migration";
import { materializeCloudEntries, splitCloudMaterialization,
  type CloudMaterialization } from "@/lib/local-saf-cloud-partition";
import { safAccountKey, safPartition } from "@/lib/local-saf-contract";

const DB_NAME = "life-space-local-offline";
const DB_VERSION = 6;
const ARCHIVE_STORE = "archives";
const RECORD_STORE = "records";
const IMAGE_STORE = "images";
const TAXONOMY_STORE = "taxonomy";
const MAX_LOCAL_IMAGE_BYTES = 25 * 1024 * 1024;
const DEFAULT_LOCAL_ARCHIVE_CATEGORY: ArchiveCategory = "plant";
const LOCAL_ARCHIVE_CATEGORIES: ArchiveCategory[] = [
  "plant",
  "system",
  "insect_fish",
  "other",
];

export type LocalSyncStatus =
  | "local-only"
  | "pending-cloud-sync"
  | "uploading"
  | "failed"
  | "synced";

export type LocalSyncOperationKind =
  | "create-archive"
  | "create-record"
  | "update-record"
  | "upload-image"
  | "update-archive";

export type LocalArchiveRole =
  | "local-project"
  | "saved-local-copy"
  | "cloud-offline-cache";

export type LocalSyncAttemptOutcome =
  | "in-flight"
  | "definite-rejection"
  | "unknown"
  | "committed";

export type LocalSyncMeta = {
  status: LocalSyncStatus;
  cloud_archive_id?: string | null;
  cloud_record_id?: string | null;
  cloud_media_id?: string | null;
  cloud_media_url?: string | null;
  last_sync_at?: string | null;
  client_operation_id?: string | null;
  depends_on_operation_id?: string | null;
  operation_kind?: LocalSyncOperationKind | null;
  queued_at?: string | null;
  attempt_count?: number;
  last_attempt_outcome?: LocalSyncAttemptOutcome | null;
  last_error?: string | null;
  pending_fields?: string[];
};

export type LocalPendingSyncPromptMode = "ask" | "manual";

export type LocalCloudMigrationStatus = "migrating" | "failed" | "migrated";


export type LocalArchiveCycle = {
  id: string;
  archive_id: string;
  cycle_no: number;
  source_cloud_cycle_id?: string | null;
  display_name?: string | null;
  status: "active" | "ended";
  started_at: string;
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type LocalArchiveCycleTrash = {
  id: string;
  archive_id: string;
  cycle: LocalArchiveCycle;
  record_ids: string[];
  deleted_at: string;
};

export type LocalArchiveCycleTrashListItem = {
  archive_id: string;
  archive_title: string;
  trash: LocalArchiveCycleTrash;
};

export type LocalArchive = {
  id: string;
  /** Present only on an Android SAF mirror. Legacy IndexedDB projects have no value. */
  saf_local_space_id?: string;
  /** Source hash for an interrupted cloud IDB-to-SAF handoff. */
  saf_cloud_adoption_sha256?: string;
  /** Stable account-bound classification while a cloud create is finishing. */
  saf_cloud_pending_origin?: "create-archive";
  local_role?: LocalArchiveRole;
  title: string;
  category: ArchiveCategory;
  main_category: ArchiveCategory;
  // Local-only classification labels. They are never written to Supabase
  // sub_tags/group_tags; future sync must ask before mapping or copying them.
  subcategory?: string | null;
  group_name?: string | null;
  intended_cloud_sub_tag_id?: string | null;
  intended_cloud_group_tag_id?: string | null;
  source_cloud_sub_tag_id?: string | null;
  source_cloud_group_tag_id?: string | null;
  plant_id?: string | null;
  plant_slug?: string | null;
  system_name?: string | null;
  species_name?: string | null;
  source?: string | null;
  planting_region?: PlantingRegion | null;
  local_owner_user_id?: string | null;
  local_owner_email?: string | null;
  local_owner_marked_at?: string | null;
  source_cloud_archive_id?: string | null;
  source_cloud_saved_at?: string | null;
  source_cloud_updated_at?: string | null;
  source_cloud_cache_revision?: string | null;
  source_cloud_is_public?: boolean | null;
  pending_sync_prompt_mode?: LocalPendingSyncPromptMode | null;
  pending_sync_first_detected_at?: string | null;
  pending_sync_deferred_at?: string | null;
  migration_status?: LocalCloudMigrationStatus | null;
  migration_cloud_archive_id?: string | null;
  local_cloud_transfer?: {
    targetCloudArchiveId: string;
    localTransferToken: string;
    targetUserId: string;
    stage: "prepared" | "cloud-created" | "complete";
  } | null;
  migration_started_at?: string | null;
  migration_error?: string | null;
  migration_visibility?: "private" | "public" | null;
  migrated_at?: string | null;
  note?: string | null;
  archive_summary?: string | null;
  cycle_enabled?: boolean;
  next_cycle_name?: string | null;
  cycles?: LocalArchiveCycle[];
  trashed_cycles?: LocalArchiveCycleTrash[];
  status: "active" | "ended";
  trashed_at?: string | null;
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
  local_only: true;
  sync: LocalSyncMeta;
};

export type LocalRecord = {
  location?: RecordLocation | null;
  id: string;
  archive_id: string;
  cycle_id?: string | null;
  note: string;
  record_time: string;
  created_at: string;
  updated_at: string;
  source_cloud_visibility?: string | null;
  source_cloud_status_tag?: string | null;
  source_cloud_behavior_tags?: string[];
  local_only: true;
  sync: LocalSyncMeta;
};

export type LocalImage = {
  id: string;
  archive_id: string;
  record_id: string;
  blob: Blob;
  mime_type: string;
  name: string;
  original_size: number;
  metadata_stripped?: boolean;
  cached_size: number;
  width?: number | null;
  height?: number | null;
  captured_at?: string | null;
  sort_order: number;
  created_at: string;
  local_only: true;
  sync: LocalSyncMeta;
};

export type LocalArchiveSummary = LocalArchive & {
  record_count: number;
  image_count: number;
  pending_record_count: number;
  latest_record_time?: string | null;
  latest_record_note?: string | null;
  cover_image?: LocalImage | null;
};

export type LocalTaxonomyKind = "subcategory" | "group";

export type LocalTaxonomyItem = {
  id: string;
  saf_local_space_id?: string;
  kind: LocalTaxonomyKind;
  label: string;
  category?: ArchiveCategory | null;
  subcategory?: string | null;
  local_owner_user_id?: string | null;
  local_owner_email?: string | null;
  created_at: string;
  updated_at: string;
  local_only: true;
};

export type LocalRecordWithImages = LocalRecord & {
  images: LocalImage[];
};

export type LocalArchiveDetail = {
  archive: LocalArchive;
  records: LocalRecordWithImages[];
};

export type CloudOfflineCacheCycleInput = {
  id: string;
  cycle_no: number;
  display_name?: string | null;
  status: "active" | "ended";
  started_at: string;
  ended_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type CloudOfflineCacheRecordInput = {
  id: string;
  cycle_id?: string | null;
  note?: string | null;
  record_time: string;
  created_at?: string | null;
  updated_at?: string | null;
  visibility?: string | null;
  status_tag?: string | null;
  behavior_tags?: string[];
};

export type CloudOfflineCacheImageInput = {
  id: string;
  record_id: string;
  blob: Blob;
  mime_type?: string | null;
  name?: string | null;
  width?: number | null;
  height?: number | null;
  captured_at?: string | null;
  sort_order?: number | null;
  created_at?: string | null;
  cloud_media_url?: string | null;
};

export type LocalOriginBaseSnapshot = {
  archives: LocalArchive[];
  records: LocalRecord[];
  taxonomy: LocalTaxonomyItem[];
};

export type LocalArchiveOwnerContext = {
  userId?: string | null;
  email?: string | null;
  /** W5 private cache reads must not hydrate/migrate SAF or prepare a queue. */
  snapshotOnly?: boolean;
};

export type LocalArchiveVisibilityResult = {
  archives: LocalArchiveSummary[];
  safFolderDisconnected?: boolean;
  totalCount: number;
  unownedCount: number;
  ownedByCurrentCount: number;
  hiddenOwnedByOtherCount: number;
};

export type PendingCloudSyncSummary = {
  local_archive_id: string;
  cloud_archive_id: string | null;
  archive_create_pending: boolean;
  archive_failed: boolean;
  last_error: string | null;
  title: string;
  record_count: number;
  image_count: number;
  estimated_media_bytes: number;
  failed_record_count: number;
  failed_image_count: number;
  archive_update_pending: boolean;
  prompt_mode: LocalPendingSyncPromptMode;
  should_prompt: boolean;
  first_detected_at: string | null;
  deferred_at: string | null;
};

export type LocalCloudSyncOperationUpdate = {
  status: "uploading" | "failed" | "synced";
  cloud_archive_id?: string | null;
  cloud_record_id?: string | null;
  cloud_media_id?: string | null;
  cloud_media_url?: string | null;
  last_attempt_outcome?: LocalSyncAttemptOutcome | null;
  last_error?: string | null;
};


export type CloudArchiveLocalCycleInput = {
  cloud_cycle_id: string;
  cycle_no: number;
  display_name?: string | null;
  status: "active" | "ended";
  started_at: string;
  ended_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type CloudArchiveLocalImportSession = {
  staging_archive_id: string;
  cloud_archive_id: string;
  previous_local_archive_id: string | null;
  started_at: string;
  cycles: LocalArchiveCycle[];
  cloud_cycle_id_map: Record<string, string>;
};

export function assertLocalOfflineAvailable() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    throw new Error("当前浏览器无法保存本地数据。");
  }
}

function createId(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  return `${prefix}_${random}`;
}

function createOperationId() {
  const cryptoApi =
    typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoApi?.randomUUID) {
    return cryptoApi.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoApi) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeLocalArchiveCategory(value?: string | null): ArchiveCategory {
  return LOCAL_ARCHIVE_CATEGORIES.includes(value as ArchiveCategory)
    ? (value as ArchiveCategory)
    : DEFAULT_LOCAL_ARCHIVE_CATEGORY;
}

function normalizeLocalArchiveCycle(
  cycle: LocalArchiveCycle,
  archiveId: string
): LocalArchiveCycle | null {
  const cycleNo = Number(cycle?.cycle_no);
  if (!cycle?.id || !Number.isInteger(cycleNo) || cycleNo <= 0) return null;

  const status = cycle.status === "ended" ? "ended" : "active";
  const startedAt = normalizeOptionalText(cycle.started_at) || nowIso();
  const endedAt = status === "ended" ? normalizeOptionalText(cycle.ended_at) : null;
  if (status === "ended" && !endedAt) return null;

  return {
    ...cycle,
    archive_id: archiveId,
    cycle_no: cycleNo,
    source_cloud_cycle_id: normalizeOptionalText(cycle.source_cloud_cycle_id),
    display_name: normalizeOptionalText(cycle.display_name),
    status,
    started_at: startedAt,
    ended_at: endedAt,
    created_at: normalizeOptionalText(cycle.created_at) || startedAt,
    updated_at: normalizeOptionalText(cycle.updated_at) || startedAt,
  };
}

function normalizeLocalArchiveCycleTrash(
  item: LocalArchiveCycleTrash,
  archiveId: string
): LocalArchiveCycleTrash | null {
  const cycle = item?.cycle
    ? normalizeLocalArchiveCycle(item.cycle, archiveId)
    : null;
  if (!item?.id || !cycle) return null;

  return {
    id: item.id,
    archive_id: archiveId,
    cycle,
    record_ids: Array.isArray(item.record_ids)
      ? [...new Set(item.record_ids.filter((id): id is string => Boolean(id)))]
      : [],
    deleted_at: normalizeOptionalText(item.deleted_at) || nowIso(),
  };
}

function normalizeOptionalText(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed || null;
}

export function isCloudOfflineCacheArchiveId(archiveId?: string | null) {
  return Boolean(archiveId && archiveId.startsWith("cloud_cache_archive_"));
}

export function resolveLocalArchiveRole(
  archive: Pick<
    LocalArchive,
    "id" | "local_role" | "source_cloud_archive_id" | "source_cloud_cache_revision"
  >
): LocalArchiveRole {
  if (isCloudOfflineCacheArchiveId(archive.id) || archive.local_role === "cloud-offline-cache") {
    return "cloud-offline-cache";
  }

  if (normalizeOptionalText(archive.source_cloud_cache_revision)) {
    return "cloud-offline-cache";
  }

  if (archive.local_role === "local-project" || archive.local_role === "saved-local-copy") {
    return archive.local_role;
  }

  return normalizeOptionalText(archive.source_cloud_archive_id)
    ? "saved-local-copy"
    : "local-project";
}

function isUserLocalArchive(archive: LocalArchive) {
  return resolveLocalArchiveRole(archive) !== "cloud-offline-cache";
}

function assertWritableUserArchive(archive: LocalArchive, message: string) {
  if (resolveLocalArchiveRole(archive) === "cloud-offline-cache") {
    throw new Error(message);
  }
}

function assertWritableCachedCloudArchive(
  archive: LocalArchive, ownerContext?: LocalArchiveOwnerContext | null,
  changes?: { status?: "active" | "ended"; ended_at?: string | null },
  allowInFlightReceipt = false,
) {
  if (resolveLocalArchiveRole(archive) !== "cloud-offline-cache") return;
  if (!ownerContext?.userId || archive.local_owner_user_id !== ownerContext.userId ||
      archive.status !== "active" || !normalizeOptionalText(archive.source_cloud_archive_id) ||
      (archive.sync.cloud_archive_id && archive.sync.cloud_archive_id !== archive.source_cloud_archive_id)) {
    throw Error("云项目缓存缺少可信Owner或云端映射，不能编辑。");
  }
  // Historical cloud cache is read-only. Existing pending operations may
  // still receive their original authenticated receipts without data loss.
  if (!allowInFlightReceipt) {
    throw Error("已同步云项目离线只读；只有待上传新项目可以编辑。");
  }
  // Keep the previous operation and all its fields intact while a remote
  // response is unknown; editing during an in-flight write could replace its
  // operation ID and accidentally discard still-unacknowledged fields.
  if (!allowInFlightReceipt && archive.sync.status === "uploading") {
    throw Error("云端提交结果尚未确认，请保留待上传修改并先核账。");
  }
  // Ending/restoring a cloud project uses separate server RPCs; never let a
  // generic offline PATCH bypass those business transitions.
  if (changes?.status !== undefined || changes?.ended_at !== undefined) {
    throw Error("项目结束状态需联网使用原云端受控操作修改。");
  }
}

function stageCachedCloudCycleEdit(
  archive: LocalArchive, cycleId: string, cycles: LocalArchiveCycle[],
  ownerContext: LocalArchiveOwnerContext | null | undefined, timestamp: string,
): LocalArchive {
  const next: LocalArchive = { ...archive, cycles, updated_at: timestamp };
  if (resolveLocalArchiveRole(archive) !== "cloud-offline-cache") return next;
  assertWritableCachedCloudArchive(archive, ownerContext);
  const target = (archive.cycles || []).find((item) => item.id === cycleId);
  const cloudCycleId = normalizeOptionalText(target?.source_cloud_cycle_id);
  if (!cloudCycleId || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(cloudCycleId) ||
      !cycles.some((item) => item.id === cycleId && item.source_cloud_cycle_id === cloudCycleId)) {
    throw Error("期次云端身份不明确，不能离线修改或新建。");
  }
  const pending = markArchivePendingPrompt(next, timestamp);
  pending.sync = queueCloudSyncOperation(pending.sync, {
    cloudArchiveId: archive.source_cloud_archive_id,
    operationKind: "update-archive", timestamp,
    pendingFields: [`cycle:${cloudCycleId}`],
  });
  return pending;
}

function assertWritableCachedCloudRecord(
  archive: LocalArchive, record: LocalRecord,
  ownerContext?: LocalArchiveOwnerContext | null,
) {
  if (resolveLocalArchiveRole(archive) !== "cloud-offline-cache") return;
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId || archive.local_owner_user_id !== ownerId ||
      archive.status !== "active" || !normalizeOptionalText(archive.source_cloud_archive_id)) {
    throw Error("云端缓存没有已验证的本人Owner或云项目映射，不能离线编辑。");
  }
  if (!isPendingCloudSyncStatus(record.sync?.status)) {
    throw Error("云端记录缺少合法同步身份，不能离线编辑。");
  }
}

async function abortIfCloudOfflineCacheWrite(
  transaction: IDBTransaction,
  archive: LocalArchive,
  done: Promise<void>,
  message = "云项目离线缓存只读，不能修改。"
) {
  try {
    assertWritableUserArchive(archive, message);
  } catch (error) {
    transaction.abort();
    await done.catch(() => undefined);
    throw error;
  }
}

function normalizeLocalSyncMeta(sync?: Partial<LocalSyncMeta> | null): LocalSyncMeta {
  const validStatuses: LocalSyncStatus[] = [
    "local-only",
    "pending-cloud-sync",
    "uploading",
    "failed",
    "synced",
  ];
  const validOperationKinds: LocalSyncOperationKind[] = [
    "create-archive",
    "create-record",
    "update-record",
    "upload-image",
    "update-archive",
  ];
  const validAttemptOutcomes: LocalSyncAttemptOutcome[] = [
    "in-flight",
    "definite-rejection",
    "unknown",
    "committed",
  ];

  return {
    status: validStatuses.includes(sync?.status as LocalSyncStatus)
      ? (sync?.status as LocalSyncStatus)
      : "local-only",
    cloud_archive_id: normalizeOptionalText(sync?.cloud_archive_id),
    cloud_record_id: normalizeOptionalText(sync?.cloud_record_id),
    cloud_media_id: normalizeOptionalText(sync?.cloud_media_id),
    cloud_media_url: normalizeOptionalText(sync?.cloud_media_url),
    last_sync_at: normalizeOptionalText(sync?.last_sync_at),
    client_operation_id: normalizeOptionalText(sync?.client_operation_id),
    depends_on_operation_id: normalizeOptionalText(sync?.depends_on_operation_id),
    operation_kind: validOperationKinds.includes(
      sync?.operation_kind as LocalSyncOperationKind
    )
      ? (sync?.operation_kind as LocalSyncOperationKind)
      : null,
    queued_at: normalizeOptionalText(sync?.queued_at),
    attempt_count: Math.max(0, Math.floor(Number(sync?.attempt_count) || 0)),
    last_attempt_outcome: validAttemptOutcomes.includes(
      sync?.last_attempt_outcome as LocalSyncAttemptOutcome
    ) ? (sync?.last_attempt_outcome as LocalSyncAttemptOutcome) : null,
    last_error: normalizeOptionalText(sync?.last_error),
    pending_fields: Array.from(
      new Set(
        (Array.isArray(sync?.pending_fields) ? sync.pending_fields : [])
          .map((field) => normalizeOptionalText(field))
          .filter((field): field is string => Boolean(field))
      )
    ),
  };
}

function normalizeLocalArchiveRole(archive: LocalArchive): LocalArchiveRole {
  if (
    archive.local_role === "local-project" ||
    archive.local_role === "saved-local-copy" ||
    archive.local_role === "cloud-offline-cache"
  ) {
    return archive.local_role;
  }

  return normalizeOptionalText(archive.source_cloud_archive_id)
    ? "saved-local-copy"
    : "local-project";
}


function normalizeLocalArchive(archive: LocalArchive): LocalArchive {
  const category = normalizeLocalArchiveCategory(
    archive.category || archive.main_category
  );
  const cycles = Array.isArray(archive.cycles)
    ? archive.cycles
        .map((cycle) => normalizeLocalArchiveCycle(cycle, archive.id))
        .filter((cycle): cycle is LocalArchiveCycle => Boolean(cycle))
        .sort((a, b) => a.cycle_no - b.cycle_no)
    : [];
  const trashedCycles = Array.isArray(archive.trashed_cycles)
    ? archive.trashed_cycles
        .map((item) => normalizeLocalArchiveCycleTrash(item, archive.id))
        .filter((item): item is LocalArchiveCycleTrash => Boolean(item))
        .sort(
          (a, b) =>
            new Date(b.deleted_at).getTime() - new Date(a.deleted_at).getTime()
        )
    : [];

  return {
    ...archive,
    local_role: resolveLocalArchiveRole(archive),
    category,
    main_category: normalizeLocalArchiveCategory(
      archive.main_category || category
    ),
    subcategory: normalizeOptionalText(archive.subcategory),
    group_name: normalizeOptionalText(archive.group_name),
    intended_cloud_sub_tag_id: normalizeOptionalText(archive.intended_cloud_sub_tag_id),
    intended_cloud_group_tag_id: normalizeOptionalText(archive.intended_cloud_group_tag_id),
    source_cloud_sub_tag_id: normalizeOptionalText(archive.source_cloud_sub_tag_id),
    source_cloud_group_tag_id: normalizeOptionalText(archive.source_cloud_group_tag_id),
    plant_id: normalizeOptionalText(archive.plant_id),
    plant_slug: normalizeOptionalText(archive.plant_slug),
    system_name: normalizeOptionalText(archive.system_name),
    species_name: normalizeOptionalText(archive.species_name),
    source: normalizeOptionalText(archive.source),
    local_owner_user_id: normalizeOptionalText(archive.local_owner_user_id),
    local_owner_email: normalizeOptionalText(archive.local_owner_email),
    local_owner_marked_at: normalizeOptionalText(archive.local_owner_marked_at),
    source_cloud_archive_id: normalizeOptionalText(
      archive.source_cloud_archive_id
    ),
    source_cloud_saved_at: normalizeOptionalText(archive.source_cloud_saved_at),
    source_cloud_updated_at: normalizeOptionalText(
      archive.source_cloud_updated_at
    ),
    source_cloud_cache_revision: normalizeOptionalText(
      archive.source_cloud_cache_revision
    ),
    source_cloud_is_public:
      typeof archive.source_cloud_is_public === "boolean"
        ? archive.source_cloud_is_public
        : null,
    pending_sync_prompt_mode:
      archive.pending_sync_prompt_mode === "manual"
        ? "manual"
        : archive.pending_sync_prompt_mode === "ask"
          ? "ask"
          : null,
    pending_sync_first_detected_at: normalizeOptionalText(
      archive.pending_sync_first_detected_at
    ),
    pending_sync_deferred_at: normalizeOptionalText(
      archive.pending_sync_deferred_at
    ),
    migration_status: archive.migration_status || null,
    migration_cloud_archive_id: normalizeOptionalText(
      archive.migration_cloud_archive_id
    ),
    migration_started_at: normalizeOptionalText(archive.migration_started_at),
    migration_error: normalizeOptionalText(archive.migration_error),
    migration_visibility:
      archive.migration_visibility === "public" ? "public" :
      archive.migration_visibility === "private" ? "private" :
      null,
    migrated_at: normalizeOptionalText(archive.migrated_at),
    archive_summary: normalizeOptionalText(archive.archive_summary),
    cycle_enabled:
      typeof archive.cycle_enabled === "boolean"
        ? archive.cycle_enabled
        : cycles.length > 0,
    next_cycle_name: normalizeOptionalText(archive.next_cycle_name),
    cycles,
    trashed_cycles: trashedCycles,
    trashed_at: normalizeOptionalText(archive.trashed_at),
    sync: normalizeLocalSyncMeta(archive.sync),
  };
}

function getTrashedLocalCycleIds(archive: LocalArchive) {
  return new Set(
    (archive.trashed_cycles || []).map((item) => item.cycle.id)
  );
}

function getVisibleLocalRecordsForArchive(
  archive: LocalArchive,
  records: LocalRecord[]
) {
  const trashedCycleIds = getTrashedLocalCycleIds(archive);
  return records.filter(
    (record) =>
      record.archive_id === archive.id &&
      (!record.cycle_id || !trashedCycleIds.has(record.cycle_id))
  );
}

function normalizeLocalTaxonomyItem(item: LocalTaxonomyItem): LocalTaxonomyItem {
  return {
    ...item,
    kind: item.kind === "group" ? "group" : "subcategory",
    label: normalizeOptionalText(item.label) || "",
    category: item.category ? normalizeLocalArchiveCategory(item.category) : null,
    subcategory: normalizeOptionalText(item.subcategory),
    local_owner_user_id: normalizeOptionalText(item.local_owner_user_id),
    local_owner_email: normalizeOptionalText(item.local_owner_email),
    local_only: true,
  };
}

function getOwnerUserId(ownerContext?: LocalArchiveOwnerContext | null) {
  return normalizeOptionalText(ownerContext?.userId);
}

export function isLocalArchiveVisibleToOwner(
  archive: LocalArchive,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  if (archive.saf_local_space_id &&
      resolveLocalArchiveRole(archive) === "local-project" &&
      classifyLegacySafArchive(archive) === "local-project") return true;
  const ownerUserId = normalizeOptionalText(archive.local_owner_user_id);
  if ((resolveLocalArchiveRole(archive) === "cloud-offline-cache" ||
      isPendingCloudCreateArchive(archive)) && !ownerUserId) return false;
  if (!ownerUserId) return true;

  return ownerUserId === getOwnerUserId(ownerContext);
}

function isLocalTaxonomyVisibleToOwner(
  item: LocalTaxonomyItem,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  if (item.saf_local_space_id) return true;
  const ownerUserId = normalizeOptionalText(item.local_owner_user_id);
  if (!ownerUserId) return true;

  return ownerUserId === getOwnerUserId(ownerContext);
}

function localSyncMeta(extra?: Partial<LocalSyncMeta>): LocalSyncMeta {
  return {
    status: "local-only",
    cloud_archive_id: null,
    cloud_record_id: null,
    cloud_media_id: null,
    cloud_media_url: null,
    last_sync_at: null,
    client_operation_id: null,
    depends_on_operation_id: null,
    operation_kind: null,
    queued_at: null,
    attempt_count: 0,
    last_attempt_outcome: null,
    last_error: null,
    pending_fields: [],
    ...extra,
  };
}

export function isPendingCloudSyncStatus(status?: LocalSyncStatus | null) {
  return (
    status === "pending-cloud-sync" ||
    status === "uploading" ||
    status === "failed"
  );
}

export function isPendingCloudCreateArchive(archive: LocalArchive) {
  return (
    resolveLocalArchiveRole(archive) !== "cloud-offline-cache" &&
    archive.sync.operation_kind === "create-archive" &&
    isPendingCloudSyncStatus(archive.sync.status)
  );
}

export function canEditPendingCloudCreateArchive(
  archive: Pick<LocalArchive, "local_role" | "source_cloud_archive_id" | "sync">
) {
  return archive.local_role !== "cloud-offline-cache" &&
    archive.sync.operation_kind === "create-archive" &&
    archive.sync.status === "pending-cloud-sync" &&
    (archive.sync.attempt_count || 0) === 0 &&
    !archive.sync.last_attempt_outcome &&
    !normalizeOptionalText(archive.source_cloud_archive_id) &&
    Boolean(normalizeOptionalText(archive.sync.client_operation_id)) &&
    (!normalizeOptionalText(archive.sync.cloud_archive_id) ||
      normalizeOptionalText(archive.sync.cloud_archive_id) === normalizeOptionalText(archive.sync.client_operation_id));
}

function assertLocalArchiveFieldsEditable(
  archive: Pick<LocalArchive, "local_role" | "source_cloud_archive_id" | "migration_visibility" | "local_owner_user_id" | "local_cloud_transfer" | "sync">,
  updates: {
    migration_visibility?: "private" | "public" | null;
    subcategory?: string | null;
    group_name?: string | null;
    intended_cloud_sub_tag_id?: string | null;
    intended_cloud_group_tag_id?: string | null;
    cycle_enabled?: boolean;
    next_cycle_name?: string | null;
  },
  owner?: LocalArchiveOwnerContext | null,
) {
  const editablePendingCreate = canEditPendingCloudCreateArchive(archive) && !archive.local_cloud_transfer && Boolean(owner?.userId && owner.userId === archive.local_owner_user_id);
  if (isPendingCloudSyncStatus(archive.sync.status) && !editablePendingCreate) {
    throw Error("待上传项目只读，请先上传或安全删除。");
  }
  if (updates.migration_visibility !== undefined &&
      updates.migration_visibility !== archive.migration_visibility && !editablePendingCreate) {
    throw Error("待上传项目可见范围只能在首次上传前修改。");
  }
  if (editablePendingCreate && [
    updates.subcategory, updates.group_name, updates.intended_cloud_sub_tag_id,
    updates.intended_cloud_group_tag_id, updates.cycle_enabled, updates.next_cycle_name,
  ].some((value) => value !== undefined)) {
    throw Error("待上传项目的分组和分期只读。");
  }
}

export function localArchiveHasPendingCloudWork(
  archive: LocalArchive,
  records: Array<Pick<LocalRecord, "archive_id" | "sync">> = [],
  images: Array<Pick<LocalImage, "archive_id" | "sync">> = [],
) {
  return (
    isPendingCloudSyncStatus(archive.sync?.status) ||
    records.some(
      (record) =>
        record.archive_id === archive.id &&
        isPendingCloudSyncStatus(record.sync?.status),
    ) ||
    images.some(
      (image) =>
        image.archive_id === archive.id &&
        isPendingCloudSyncStatus(image.sync?.status),
    )
  );
}

export function resolveIntendedCloudArchiveId(archive: LocalArchive) {
  return (
    normalizeOptionalText(archive.source_cloud_archive_id) ||
    normalizeOptionalText(archive.sync.cloud_archive_id) ||
    (archive.sync.operation_kind === "create-archive"
      ? normalizeOptionalText(archive.sync.client_operation_id)
      : null)
  );
}

function archiveParticipatesInPendingCloudSync(archive: LocalArchive) {
  // A saved local copy keeps its cloud source only as provenance, not as a sync target.
  if (archive.local_role === "local-project" &&
      normalizeOptionalText(archive.source_cloud_saved_at)) return false;
  return Boolean(
    normalizeOptionalText(archive.source_cloud_archive_id) ||
      isPendingCloudCreateArchive(archive)
  );
}

function queueCloudSyncOperation(
  current: Partial<LocalSyncMeta> | null | undefined,
  input: {
    cloudArchiveId?: string | null;
    operationKind: LocalSyncOperationKind;
    timestamp: string;
    cloudRecordId?: string | null;
    dependsOnOperationId?: string | null;
    pendingFields?: string[];
  }
) {
  const normalized = normalizeLocalSyncMeta(current);
  // A successful operation is immutable. Edits made while another operation is
  // in flight also need their own identity so the older response cannot clear
  // newer pending fields. Images are immutable, so their retry identity stays
  // stable while uploading.
  const startNewOperation =
    normalized.status === "synced" ||
    (normalized.status === "uploading" && input.operationKind !== "upload-image");
  const base = startNewOperation
    ? normalizeLocalSyncMeta({
        ...normalized,
        client_operation_id: null,
        depends_on_operation_id: null,
        operation_kind: null,
        queued_at: null,
        attempt_count: 0,
        last_attempt_outcome: null,
        last_error: null,
        pending_fields: [],
      })
    : normalized;

  return normalizeLocalSyncMeta({
    ...base,
    status: "pending-cloud-sync",
    cloud_archive_id:
      input.cloudArchiveId === undefined
        ? base.cloud_archive_id
        : normalizeOptionalText(input.cloudArchiveId),
    cloud_record_id:
      input.cloudRecordId === undefined
        ? base.cloud_record_id
        : input.cloudRecordId,
    client_operation_id:
      base.client_operation_id || createOperationId(),
    depends_on_operation_id:
      input.dependsOnOperationId === undefined
        ? base.depends_on_operation_id
        : input.dependsOnOperationId,
    operation_kind: base.operation_kind || input.operationKind,
    queued_at: base.queued_at || input.timestamp,
    last_error: null,
    pending_fields: [
      ...(base.pending_fields || []),
      ...(input.pendingFields || []),
    ],
  });
}

function applyCloudSyncOperationUpdate(
  current: Partial<LocalSyncMeta> | null | undefined,
  operationId: string,
  update: LocalCloudSyncOperationUpdate,
  timestamp: string
) {
  const normalized = normalizeLocalSyncMeta(current);
  if (normalized.client_operation_id !== operationId) {
    return normalized;
  }

  const withCloudIds = normalizeLocalSyncMeta({
    ...normalized,
    cloud_archive_id:
      update.cloud_archive_id === undefined
        ? normalized.cloud_archive_id
        : update.cloud_archive_id,
    cloud_record_id:
      update.cloud_record_id === undefined
        ? normalized.cloud_record_id
        : update.cloud_record_id,
    cloud_media_id:
      update.cloud_media_id === undefined
        ? normalized.cloud_media_id
        : update.cloud_media_id,
    cloud_media_url:
      update.cloud_media_url === undefined
        ? normalized.cloud_media_url
        : update.cloud_media_url,
  });

  if (update.status === "uploading") {
    return normalizeLocalSyncMeta({
      ...withCloudIds,
      status: "uploading",
      attempt_count: (withCloudIds.attempt_count || 0) + 1,
      last_attempt_outcome: "in-flight",
      last_error: null,
    });
  }

  if (update.status === "failed") {
    return normalizeLocalSyncMeta({
      ...withCloudIds,
      status: "failed",
      last_attempt_outcome: update.last_attempt_outcome || "unknown",
      last_error: update.last_error || "云端上传失败，请稍后重试。"
    });
  }

  return normalizeLocalSyncMeta({
    ...withCloudIds,
    status: "synced",
    last_attempt_outcome: "committed",
    last_sync_at: timestamp,
    client_operation_id: null,
    depends_on_operation_id: null,
    operation_kind: null,
    queued_at: null,
    last_error: null,
    pending_fields: [],
  });
}

function markArchivePendingPrompt(archive: LocalArchive, timestamp: string) {
  return {
    ...archive,
    pending_sync_prompt_mode: archive.pending_sync_prompt_mode || "ask",
    pending_sync_first_detected_at:
      archive.pending_sync_first_detected_at || timestamp,
  } satisfies LocalArchive;
}

function restoreIndexedDbImages<T>(result: T): T {
  const restore = (value: unknown): unknown => {
    if (!value || typeof value !== "object" ||
        !("blob" in value) || !("record_id" in value) ||
        !("archive_id" in value) || !("mime_type" in value)) return value;
    const image = value as LocalImage;
    if (image.blob instanceof Blob) return image;
    const blob = normalizeLocalImageBlob(image.blob, image.mime_type);
    return blob ? { ...image, blob } : image;
  };
  return (Array.isArray(result) ? result.map(restore) : restore(result)) as T;
}

function requestToPromise<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(restoreIndexedDbImages(request.result));
    request.onerror = () => reject(request.error || new Error("IndexedDB 操作失败"));
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error("IndexedDB 事务失败"));
    transaction.onabort = () =>
      reject(transaction.error || new Error("IndexedDB 事务已取消"));
  });
}

function openLocalDb() {
  assertLocalOfflineAvailable();

  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(ARCHIVE_STORE)) {
        const store = db.createObjectStore(ARCHIVE_STORE, { keyPath: "id" });
        store.createIndex("updated_at", "updated_at");
        store.createIndex("category", "category");
        store.createIndex("main_category", "main_category");
        store.createIndex("subcategory", "subcategory");
        store.createIndex("group_name", "group_name");
        store.createIndex("plant_id", "plant_id");
        store.createIndex("plant_slug", "plant_slug");
        store.createIndex("local_owner_user_id", "local_owner_user_id");
        store.createIndex("local_owner_email", "local_owner_email");
        store.createIndex("migration_status", "migration_status");
        store.createIndex("sync_status", "sync.status");
      } else {
        const store = request.transaction?.objectStore(ARCHIVE_STORE);

        if (store) {
          if (!store.indexNames.contains("category")) {
            store.createIndex("category", "category");
          }
          if (!store.indexNames.contains("main_category")) {
            store.createIndex("main_category", "main_category");
          }
          if (!store.indexNames.contains("subcategory")) {
            store.createIndex("subcategory", "subcategory");
          }
          if (!store.indexNames.contains("group_name")) {
            store.createIndex("group_name", "group_name");
          }
          if (!store.indexNames.contains("plant_id")) {
            store.createIndex("plant_id", "plant_id");
          }
          if (!store.indexNames.contains("plant_slug")) {
            store.createIndex("plant_slug", "plant_slug");
          }
          if (!store.indexNames.contains("local_owner_user_id")) {
            store.createIndex("local_owner_user_id", "local_owner_user_id");
          }
          if (!store.indexNames.contains("local_owner_email")) {
            store.createIndex("local_owner_email", "local_owner_email");
          }
          if (!store.indexNames.contains("migration_status")) {
            store.createIndex("migration_status", "migration_status");
          }

          const cursorRequest = store.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;

            const archive = cursor.value as LocalArchive;
            const normalized = normalizeLocalArchive(archive);
            const updateRequest = cursor.update(normalized);
            updateRequest.onsuccess = () => cursor.continue();
          };
        }
      }

      if (!db.objectStoreNames.contains(RECORD_STORE)) {
        const store = db.createObjectStore(RECORD_STORE, { keyPath: "id" });
        store.createIndex("archive_id", "archive_id");
        store.createIndex("record_time", "record_time");
        store.createIndex("sync_status", "sync.status");
      }

      if (!db.objectStoreNames.contains(IMAGE_STORE)) {
        const store = db.createObjectStore(IMAGE_STORE, { keyPath: "id" });
        store.createIndex("archive_id", "archive_id");
        store.createIndex("record_id", "record_id");
        store.createIndex("created_at", "created_at");
        store.createIndex("sync_status", "sync.status");
      }

      if (!db.objectStoreNames.contains(TAXONOMY_STORE)) {
        const store = db.createObjectStore(TAXONOMY_STORE, { keyPath: "id" });
        store.createIndex("kind", "kind");
        store.createIndex("category", "category");
        store.createIndex("subcategory", "subcategory");
        store.createIndex("local_owner_user_id", "local_owner_user_id");
      } else {
        const store = request.transaction?.objectStore(TAXONOMY_STORE);

        if (store) {
          if (!store.indexNames.contains("kind")) {
            store.createIndex("kind", "kind");
          }
          if (!store.indexNames.contains("category")) {
            store.createIndex("category", "category");
          }
          if (!store.indexNames.contains("subcategory")) {
            store.createIndex("subcategory", "subcategory");
          }
          if (!store.indexNames.contains("local_owner_user_id")) {
            store.createIndex("local_owner_user_id", "local_owner_user_id");
          }
        }
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB 打开失败"));
  });
}

/** Read the existing v6 mirror without creating/upgrading a database or invoking SAF. */
async function getSnapshotRows<T>(storeName: string): Promise<T[]> {
  assertLocalOfflineAvailable();
  return new Promise<T[]>((resolve, reject) => {
    let absent = false;
    const request = indexedDB.open(DB_NAME);
    request.onupgradeneeded = (event) => {
      absent = event.oldVersion === 0;
      request.transaction?.abort();
    };
    request.onerror = () => absent ? resolve([]) :
      reject(request.error || new Error("Local snapshot is unavailable."));
    request.onsuccess = () => {
      const db = request.result;
      if (db.version !== DB_VERSION || !db.objectStoreNames.contains(storeName)) {
        db.close(); reject(new Error("Local data requires a separately approved migration.")); return;
      }
      const transaction = db.transaction(storeName, "readonly");
      const query = transaction.objectStore(storeName).getAll();
      let rows: T[] = [];
      query.onsuccess = () => { rows = query.result as T[]; };
      transaction.oncomplete = () => { db.close(); resolve(rows); };
      transaction.onabort = transaction.onerror = () => {
        db.close(); reject(transaction.error || new Error("Local snapshot read failed."));
      };
    };
  });
}

async function getAllRows<T>(storeName: string, snapshotOnly = false) {
  if (snapshotOnly) return getSnapshotRows<T>(storeName);
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(storeName, "readonly");
    const done = transactionDone(transaction);
    const rows = await requestToPromise<T[]>(
      transaction.objectStore(storeName).getAll()
    );
    await done;
    return rows;
  } finally {
    db.close();
  }
}

/** Read-only legacy inventory for the explicit SAF migration engine. */
export async function readLegacySafRows() {
  const [archives, records, images, taxonomy] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
    getAllRows<LocalTaxonomyItem>(TAXONOMY_STORE),
  ]);
  const owners = new Set<string>(["device"]);
  for (const row of [...archives, ...taxonomy]) owners.add(row.local_owner_user_id || "device");
  const categoryDepths: Record<string, unknown> = {};
  for (const owner of owners) {
    const raw = window.localStorage.getItem(`lifespace:archive-category-depths:local:v1:${owner}`);
    if (raw) {
      try { categoryDepths[owner] = JSON.parse(raw); }
      catch { throw Error(`Corrupt legacy category depths for ${owner}; migration stopped.`); }
    }
  }
  return { archives, records, images, taxonomy, categoryDepths };
}

/** Explicit, on-demand migration of independent IDB projects. Cloud data stays in IDB. */
async function migrateLegacyLocalProjectsIfNeeded(allowUserInitiatedPicker = false) {
  if (!isAndroidSafAvailable()) return;
  const rows = await readLegacySafRows();
  const archives = rows.archives.filter((row) => !row.saf_local_space_id &&
    resolveLocalArchiveRole(row) === "local-project" &&
    classifyLegacySafArchive(row) === "local-project");
  if (!archives.length) return;
  const ids = new Set(archives.map((row) => row.id));
  const records = rows.records.filter((row) => ids.has(row.archive_id));
  const images = rows.images.filter((row) => ids.has(row.archive_id));
  if (archives.some((row) => isPendingCloudSyncStatus(row.sync?.status)) ||
      records.some((row) => isPendingCloudSyncStatus(row.sync?.status)) ||
      images.some((row) => isPendingCloudSyncStatus(row.sync?.status))) {
    throw Error("Legacy local project contains pending cloud data; migration stopped.");
  }
  const taxonomy = rows.taxonomy.filter((row) => row.local_only && !row.saf_local_space_id);
  const owners = new Set(["device", ...archives.map((row) => row.local_owner_user_id || "device"),
    ...taxonomy.map((row) => row.local_owner_user_id || "device")]);
  const depthValues = [...owners].map((owner) => rows.categoryDepths[owner]).filter((value) => value != null);
  const canonical = (value: unknown) => JSON.stringify(value, (_key, nested) =>
    nested instanceof Blob ? { size: nested.size, type: nested.type } :
    nested && typeof nested === "object" && !Array.isArray(nested)
      ? Object.fromEntries(Object.entries(nested).sort(([a], [b]) => a.localeCompare(b))) : nested);
  const sameRows = (current: Array<{ id: string }>, expected: Array<{ id: string }>) =>
    canonical([...current].sort((a, b) => a.id.localeCompare(b.id))) ===
    canonical([...expected].sort((a, b) => a.id.localeCompare(b.id)));
  if (depthValues.some((value) => canonical(value) !== canonical(depthValues[0]))) {
    throw Error("Conflicting legacy local category depths; migration stopped.");
  }
  const plan = await planLegacySafMigration({ archives, records, images, taxonomy,
    categoryDepths: depthValues.length ? { local: depthValues[0] } : {} });
  let status = await getLocalSafDirectory();
  // Ordinary reads/migrations never summon the picker. Only an explicit local create
  // operation may request SAF authorization before the migration begins.
  if (!status.available && allowUserInitiatedPicker) {
    await chooseAndValidateSafDirectory();
    status = await getLocalSafDirectory();
  }
  if (!status.available) throw Error("Reconnect your LifeSpace data folder before migrating local projects.");
  const storage = createNativeSafStorage();
  await executeSafMigration(storage, plan, async ({ localSpaceId }) => {
    const db = await openLocalDb();
    try {
      const tx = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE, TAXONOMY_STORE], "readwrite");
      const done = transactionDone(tx);
      void done.catch(() => undefined);
      try {
        const archiveStore = tx.objectStore(ARCHIVE_STORE);
        const recordStore = tx.objectStore(RECORD_STORE);
        const imageStore = tx.objectStore(IMAGE_STORE);
        const taxonomyStore = tx.objectStore(TAXONOMY_STORE);
        const [allArchives, allRecords, allImages, allTaxonomy] = await Promise.all([
          requestToPromise<LocalArchive[]>(archiveStore.getAll()),
          requestToPromise<LocalRecord[]>(recordStore.getAll()),
          requestToPromise<LocalImage[]>(imageStore.getAll()),
          requestToPromise<LocalTaxonomyItem[]>(taxonomyStore.getAll()),
        ]);
        const currentArchives = allArchives.filter((row) => ids.has(row.id));
        const currentRecords = allRecords.filter((row) => ids.has(row.archive_id));
        const currentImages = allImages.filter((row) => ids.has(row.archive_id));
        const currentTaxonomy = allTaxonomy.filter((row) => row.local_only && !row.saf_local_space_id);
        if (!sameRows(currentArchives, archives) || !sameRows(currentRecords, records) ||
            !sameRows(currentImages, images) || !sameRows(currentTaxonomy, taxonomy)) {
          throw Error("Legacy data changed during SAF handoff; old IndexedDB retained.");
        }
        for (const row of currentArchives) archiveStore.put({ ...row, saf_local_space_id: localSpaceId });
        for (const row of currentTaxonomy) taxonomyStore.put({ ...row, saf_local_space_id: localSpaceId });
        await done;
      } catch (error) {
        try { tx.abort(); } catch { /* Transaction may already have ended. */ }
        await done.catch(() => undefined);
        throw error;
      }
    } finally { db.close(); }
  });
  const committed = await readSafCommitted(storage);
  if (!committed) throw Error("SAF migration commit disappeared before mirror rebuild.");
  await mirrorCommittedLocalSaf(committed);
}

let safMirrorQueue: Promise<void> = Promise.resolve();
let mirroredSafHead: string | null = null;

/** Replace only SAF-owned rows in one business-IDB transaction. Legacy and cloud rows remain intact. */
async function mirrorCommittedLocalSaf(state: SafState) {
  const previous = safMirrorQueue;
  let release!: () => void;
  safMirrorQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const latest = await readSafCommitted(createNativeSafStorage());
    if (!latest || latest.manifest.localSpaceId !== state.manifest.localSpaceId) {
      throw Error("LifeSpace directory changed during mirror update.");
    }
    state = latest;
    const active = await readActiveSafGeneration();
    if (active?.pointer.localSpaceId !== state.manifest.localSpaceId ||
        active.pointer.revision !== state.commit.revision) {
      await hydrateSafGeneration(createNativeSafStorage());
    }
    const entries = state.source.entries.filter((entry) => entry.kind === "local-project" &&
      entry.partition === "local" && entry.archive.local_cloud_transfer?.stage !== "complete");
    const db = await openLocalDb();
    try {
      const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE, TAXONOMY_STORE], "readwrite");
      const done = transactionDone(transaction);
      void done.catch(() => undefined);
      const archives = transaction.objectStore(ARCHIVE_STORE);
      const records = transaction.objectStore(RECORD_STORE);
      const images = transaction.objectStore(IMAGE_STORE);
      const taxonomy = transaction.objectStore(TAXONOMY_STORE);
      try {
        const existingArchives = await requestToPromise<LocalArchive[]>(archives.getAll());
        const existingTaxonomy = await requestToPromise<LocalTaxonomyItem[]>(taxonomy.getAll());
        const managed = existingArchives.filter((row) => row.saf_local_space_id &&
          classifyLegacySafArchive(row) === "local-project");
        const incoming = new Set(entries.map((entry) => entry.id));
        if (existingArchives.some((row) => incoming.has(row.id) &&
            row.saf_local_space_id !== state.manifest.localSpaceId)) {
          throw Error("SAF project ID conflicts with existing local data; mirror unchanged.");
        }
        const incomingTaxonomy = new Set(state.source.taxonomy.map((row) => row.id));
        if (existingTaxonomy.some((row) => incomingTaxonomy.has(row.id) &&
            row.saf_local_space_id !== state.manifest.localSpaceId)) {
          throw Error("SAF taxonomy ID conflicts with existing local data; mirror unchanged.");
        }
        for (const row of managed) {
          const relatedRecords = await requestToPromise<LocalRecord[]>(records.index("archive_id").getAll(row.id));
          const relatedImages = await requestToPromise<LocalImage[]>(images.index("archive_id").getAll(row.id));
          for (const record of relatedRecords) records.delete(record.id);
          for (const image of relatedImages) images.delete(image.id);
          archives.delete(row.id);
        }
        for (const row of existingTaxonomy.filter((item) => item.saf_local_space_id)) taxonomy.delete(row.id);
        for (const entry of entries) {
          archives.add({ ...entry.archive, saf_local_space_id: state.manifest.localSpaceId });
          for (const record of entry.records) records.add(record);
          for (const image of entry.images) images.add(image);
        }
        for (const item of state.source.taxonomy) {
          taxonomy.add({ ...item, saf_local_space_id: state.manifest.localSpaceId });
        }
        await done;
        try {
          const safDepths = state.source.categoryDepths.local;
          if (safDepths) window.localStorage.setItem("lifespace:saf:category-depths", JSON.stringify(safDepths));
          else window.localStorage.removeItem?.("lifespace:saf:category-depths");
        } catch { /* Optional settings mirror; the immutable SAF snapshot is authoritative. */ }
      } catch (error) {
        try { transaction.abort(); } catch { /* Transaction may have ended. */ }
        await done.catch(() => undefined);
        throw error;
      }
    } finally { db.close(); }
    mirroredSafHead = `${state.manifest.localSpaceId}:${state.commit.revision}:${state.manifest.commitSha256}`;
  } finally { release(); }
}

const mirroredCloudHeads = new Map<string, string>();

async function fingerprintCloudSource(source: CloudMaterialization) {
  const owner = source.archive.local_owner_user_id;
  if (!owner) throw Error("Unknown cloud owner; handoff refused.");
  const entries = source.archive.local_role === "saved-local-copy" &&
      classifyLegacySafArchive(source.archive) === "local-project"
    ? [{ id: `pending_${source.archive.id}`, kind: "pending-cloud-user-data" as const,
        partition: safPartition("pending-cloud-user-data", await safAccountKey(owner)),
        ownerUserId: owner, ...source }]
    : await splitCloudMaterialization(source);
  return safContentFingerprint({ entries, taxonomy: [], categoryDepths: {} });
}

/** One account's cloud rows are a projection of its verified SAF partition. */
async function mirrorCommittedCloudSaf(state: SafState, ownerUserId: string,
  targetArchiveId?: string) {
  const latest = await readSafCommitted(createNativeSafStorage());
  if (!latest || latest.manifest.localSpaceId !== state.manifest.localSpaceId) {
    throw Error("LifeSpace directory changed during cloud mirror update.");
  }
  state = latest;
  const key = await safAccountKey(ownerUserId);
  const entries = state.source.entries.filter((entry) =>
    entry.partition.startsWith(`cloud/${key}/`) &&
    (!targetArchiveId || entry.archive.id === targetArchiveId));
  const materialized = materializeCloudEntries(entries, ownerUserId);
  const incoming = new Map(materialized.map((item) => [item.archive.id, item]));
  const [beforeArchives, beforeRecords, beforeImages] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE), getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  // A targeted upload is not a cloud-archive deletion operation. If the
  // SAF partition unexpectedly lacks an already-mirrored target, refuse to
  // mutate IndexedDB; never turn an uncertain read into a local delete.
  if (targetArchiveId && !incoming.has(targetArchiveId) &&
      beforeArchives.some((row) =>
        row.id === targetArchiveId && Boolean(row.saf_local_space_id))) {
    throw Error("SAF目标项目原件缺失，已停止队列准备并保留本机资料。");
  }
  const rowSignature = (rows: Array<{ id: string; blob?: Blob }>) => JSON.stringify(rows
    .map((row) => ({ ...row, ...(row.blob ? { blob: { size: row.blob.size,
      type: row.blob.type } } : {}) })).sort((a, b) => a.id.localeCompare(b.id)));
  for (const row of beforeArchives.filter((item) => incoming.has(item.id) && !item.saf_local_space_id)) {
    const stored = incoming.get(row.id)!.archive.saf_cloud_adoption_sha256;
    if (!stored) throw Error("Unknown same-ID cloud project; mirror handoff refused.");
    const source = { archive: row,
      records: beforeRecords.filter((record) => record.archive_id === row.id),
      images: beforeImages.filter((image) => image.archive_id === row.id) };
    if (await fingerprintCloudSource(source) !== stored) {
      throw Error("Legacy cloud project changed during SAF handoff; mirror unchanged.");
    }
  }
  const db = await openLocalDb();
  try {
    const tx = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(tx);
    void done.catch(() => undefined);
    try {
      const archives = tx.objectStore(ARCHIVE_STORE);
      const records = tx.objectStore(RECORD_STORE);
      const images = tx.objectStore(IMAGE_STORE);
      const existing = await requestToPromise<LocalArchive[]>(archives.getAll());
      const managed = existing.filter((row) => row.saf_local_space_id &&
        row.local_owner_user_id === ownerUserId &&
        (!targetArchiveId || row.id === targetArchiveId) &&
        (resolveLocalArchiveRole(row) === "cloud-offline-cache" ||
         classifyLegacySafArchive(row) === "pending-cloud-user-data"));
      for (const row of existing.filter((item) => incoming.has(item.id))) {
        if (row.local_owner_user_id !== ownerUserId ||
            (row.saf_local_space_id && classifyLegacySafArchive(row) === "local-project")) {
          throw Error("SAF cloud project ID conflicts with a different owner or directory.");
        }
        if (!row.saf_local_space_id) {
          // Prechecked against the original media bytes before opening this
          // transaction; a concurrent edit must still abort the handoff.
          if (JSON.stringify(row) !== JSON.stringify(beforeArchives.find((item) => item.id === row.id)) ||
              rowSignature(await requestToPromise<LocalRecord[]>(records.index("archive_id").getAll(row.id))) !==
                rowSignature(beforeRecords.filter((item) => item.archive_id === row.id)) ||
              rowSignature(await requestToPromise<LocalImage[]>(images.index("archive_id").getAll(row.id))) !==
                rowSignature(beforeImages.filter((item) => item.archive_id === row.id))) {
            throw Error("Legacy cloud project changed during SAF handoff; mirror unchanged.");
          }
        }
      }
      for (const row of existing.filter((item) => incoming.has(item.id) || managed.some((old) => old.id === item.id))) {
        const oldRecords = await requestToPromise<LocalRecord[]>(records.index("archive_id").getAll(row.id));
        const oldImages = await requestToPromise<LocalImage[]>(images.index("archive_id").getAll(row.id));
        for (const record of oldRecords) records.delete(record.id);
        for (const image of oldImages) images.delete(image.id);
        archives.delete(row.id);
      }
      for (const item of materialized) {
        archives.add({ ...item.archive, saf_local_space_id: state.manifest.localSpaceId });
        for (const record of item.records) records.add(record);
        for (const image of item.images) images.add(image);
      }
      await done;
    } catch (error) {
      try { tx.abort(); } catch { /* Already completed. */ }
      await done.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
  // A scoped mirror must not advertise that sibling projects were mirrored.
  if (!targetArchiveId) {
    mirroredCloudHeads.set(ownerUserId, `${state.manifest.localSpaceId}:${state.commit.revision}`);
  }
}

/** Adopt only known-owner legacy cloud rows; never prompt for a folder on reads. */
async function connectedCloudSafState(ownerUserId: string, attempt = 0,
  targetArchiveId?: string): Promise<SafState | null> {
  // A targeted queue read cannot trigger unrelated local SAF mirrors.
  const state = await connectedLocalSafState(false, Boolean(targetArchiveId));
  if (!state) return null;
  await safAccountKey(ownerUserId);
  const rows = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE), getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const [archives, records, images] = rows;
  const additions = [] as SafContent["entries"];
  for (const archive of archives) {
    if (targetArchiveId && archive.id !== targetArchiveId) continue;
    const ownRecords = records.filter((row) => row.archive_id === archive.id);
    const ownImages = images.filter((row) => row.archive_id === archive.id);
    const pendingSavedCopy = archive.local_role === "saved-local-copy" &&
      Boolean(archive.source_cloud_archive_id) &&
      (ownRecords.some((row) => isPendingCloudSyncStatus(row.sync?.status)) ||
       ownImages.some((row) => isPendingCloudSyncStatus(row.sync?.status)));
    const kind = pendingSavedCopy ? "pending-cloud-user-data" : classifyLegacySafArchive(archive);
    if (kind === "local-project") continue;
    if (!archive.local_owner_user_id) throw Error("Unknown cloud owner; SAF migration stopped.");
    if (archive.local_owner_user_id !== ownerUserId || archive.saf_local_space_id) continue;
    const partitionArchive = pendingSavedCopy &&
      classifyLegacySafArchive(archive) === "local-project"
      ? { ...archive, pending_sync_first_detected_at: archive.updated_at }
      : archive;
    const split = await splitCloudMaterialization({ archive: partitionArchive,
      records: ownRecords, images: ownImages });
    const fingerprint = await fingerprintCloudSource({ archive,
      records: ownRecords, images: ownImages });
    const existing = state.source.entries.filter((entry) => entry.archive.id === archive.id);
    if (existing.length) {
      if (existing.some((entry) => entry.ownerUserId !== ownerUserId) ||
          existing[0].archive.saf_cloud_adoption_sha256 !== fingerprint) {
        throw Error("Unknown same-ID SAF cloud data; migration stopped.");
      }
      continue; // SAF marker succeeded; retry only the interrupted mirror handoff.
    }
    additions.push(...split.map((entry) => ({ ...entry,
      archive: { ...entry.archive, saf_cloud_adoption_sha256: fingerprint } })));
  }
  if (additions.length) {
    const storage = createNativeSafStorage();
    try {
      await commitSafContent(storage, { ...state.source,
        entries: [...state.source.entries, ...additions] }, state.commit.revision);
    } catch (error) {
      // The local project commit can land while this read-path adoption still
      // holds the previous revision. Re-read once so the new head is kept.
      if (attempt < 1 && isSafRevisionConflict(error)) {
        return connectedCloudSafState(ownerUserId, attempt + 1, targetArchiveId);
      }
      throw error;
    }
    const committed = await readSafCommitted(storage);
    if (!committed || additions.some((entry) => !committed.source.entries.some((row) => row.id === entry.id))) {
      throw Error("SAF cloud migration commit could not be verified.");
    }
    await mirrorCommittedCloudSaf(committed, ownerUserId, targetArchiveId);
    return committed;
  }
  const cloudIds = new Set(state.source.entries.filter((entry) =>
    entry.ownerUserId === ownerUserId && (!targetArchiveId || entry.archive.id === targetArchiveId))
    .map((entry) => entry.archive.id));
  const mirrorMissing = [...cloudIds].some((id) => !archives.some((row) =>
    row.id === id && row.saf_local_space_id === state.manifest.localSpaceId));
  if (mirrorMissing || (targetArchiveId ? true : mirroredCloudHeads.get(ownerUserId) !==
      `${state.manifest.localSpaceId}:${state.commit.revision}`)) {
    await mirrorCommittedCloudSaf(state, ownerUserId, targetArchiveId);
  }
  return state;
}

async function ensureCloudSafReadable(ownerContext?: LocalArchiveOwnerContext | null,
  targetArchiveId?: string) {
  const owner = getOwnerUserId(ownerContext);
  if (!owner || !isAndroidSafAvailable()) return false;
  if (!(await getLocalSafDirectory()).available) return false;
  await connectedCloudSafState(owner, 0, targetArchiveId);
  return true;
}

async function commitCloudSaf<T>(ownerUserId: string, archiveId: string,
  mutation: (current: CloudMaterialization, baseline: LocalArchive | null) =>
    { value: T; next: CloudMaterialization; baselineArchive?: LocalArchive; unchanged?: boolean },
  scoped = false):
    Promise<{ handled: true; value: T } | null> {
  if (!isAndroidSafAvailable() || !(await getLocalSafDirectory()).available) {
    if ((await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId))?.saf_local_space_id) {
      throw Error("Reconnect your LifeSpace data folder before changing account cloud data.");
    }
    return null;
  }
  const state = await connectedCloudSafState(ownerUserId, 0, scoped ? archiveId : undefined);
  if (!state) {
    if ((await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId))?.saf_local_space_id) {
      throw Error("Reconnect your LifeSpace data folder before changing account cloud data.");
    }
    return null;
  }
  const entries = state.source.entries.filter((entry) => entry.archive.id === archiveId);
  if (entries.some((entry) => entry.ownerUserId !== ownerUserId)) {
    throw Error("SAF cloud project belongs to another account.");
  }
  const current = materializeCloudEntries(entries, ownerUserId)[0];
  if (!current) {
    const legacy = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
    if (!legacy || legacy.local_role !== "saved-local-copy" || !legacy.source_cloud_archive_id ||
        legacy.local_owner_user_id !== ownerUserId || legacy.saf_local_space_id) {
      throw Error("SAF cloud project is missing from committed state.");
    }
    const source = { archive: legacy,
      records: (await getAllRows<LocalRecord>(RECORD_STORE)).filter((row) => row.archive_id === archiveId),
      images: (await getAllRows<LocalImage>(IMAGE_STORE)).filter((row) => row.archive_id === archiveId) };
    const { value, next } = mutation(source, null);
    if (classifyLegacySafArchive(next.archive) !== "pending-cloud-user-data") {
      throw Error("Cloud mutation did not create a pending operation.");
    }
    if (!await createCloudSafMaterialization(next, source, scoped)) {
      throw Error("SAF cloud folder disconnected during pending commit.");
    }
    return { handled: true, value };
  }
  const cache = entries.find((entry) => entry.kind === "cloud-offline-cache");
  const { value, next, baselineArchive, unchanged } = mutation(current, cache?.archive || null);
  if (unchanged) return { handled: true, value };
  const split = await splitCloudMaterialization(next);
  if (cache && split.length > 1) {
    split[0] = { ...split[0], archive: baselineArchive || cache.archive };
  }
  const content = { ...state.source, entries: [
    ...state.source.entries.filter((entry) => entry.archive.id !== archiveId), ...split] };
  const storage = createNativeSafStorage();
  await commitSafContent(storage, content, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || committed.commit.revision === state.commit.revision) {
    throw Error("SAF cloud commit could not be verified.");
  }
  try { await mirrorCommittedCloudSaf(committed, ownerUserId, scoped ? archiveId : undefined); }
  catch (error) { console.error("SAF cloud committed; mirror will rebuild on next read:", error); }
  return { handled: true, value };
}

async function createCloudSafMaterialization(next: CloudMaterialization,
  legacySource?: CloudMaterialization, scoped = false) {
  const { archive } = next;
  const ownerUserId = archive.local_owner_user_id;
  if (!ownerUserId || !isAndroidSafAvailable() || !(await getLocalSafDirectory()).available) return false;
  const state = await connectedCloudSafState(ownerUserId, 0, scoped ? archive.id : undefined);
  if (!state) return false;
  const existing = await getRowById<LocalArchive>(ARCHIVE_STORE, archive.id);
  if (state.source.entries.some((entry) => entry.archive.id === archive.id) ||
      (existing && (!legacySource || existing.local_owner_user_id !== ownerUserId ||
        existing.saf_local_space_id))) {
    throw Error("Cloud pending project ID already exists.");
  }
  const sourceHash = legacySource ? await fingerprintCloudSource(legacySource) : null;
  const entries = await splitCloudMaterialization({ ...next, archive: sourceHash
    ? { ...next.archive, saf_cloud_adoption_sha256: sourceHash } : next.archive });
  const storage = createNativeSafStorage();
  await commitSafContent(storage, { ...state.source,
    entries: [...state.source.entries, ...entries] }, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || !committed.source.entries.some((entry) => entry.id === entries[0].id)) {
    throw Error("Pending cloud project was not durably committed.");
  }
  try { await mirrorCommittedCloudSaf(committed, ownerUserId, scoped ? archive.id : undefined); }
  catch (error) { console.error("SAF pending committed; mirror will rebuild on next read:", error); }
  return true;
}

async function createCloudSafArchive(archive: LocalArchive) {
  return createCloudSafMaterialization({ archive, records: [], images: [] });
}

async function removeCloudSafArchive(
  ownerUserId: string, archiveId: string,
  verifyBeforeDelete?: (materialization: CloudMaterialization) => void,
) {
  if (!isAndroidSafAvailable() || !(await getLocalSafDirectory()).available) {
    if ((await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId))?.saf_local_space_id) {
      throw Error("Reconnect your LifeSpace data folder before removing account cloud data.");
    }
    return false;
  }
  const state = await connectedCloudSafState(ownerUserId);
  if (!state) return false;
  const matching = state.source.entries.filter((entry) => entry.archive.id === archiveId);
  if (!matching.length || matching.some((entry) => entry.ownerUserId !== ownerUserId)) {
    throw Error("SAF cloud project identity changed; removal refused.");
  }
  if (verifyBeforeDelete) {
    // The check and deletion use the same CAS-protected SAF revision.
    const materialized = materializeCloudEntries(matching, ownerUserId);
    if (materialized.length !== 1) throw Error("待上传项目的SAF来源不唯一，已拒绝删除。");
    verifyBeforeDelete(materialized[0]);
  }
  const storage = createNativeSafStorage();
  await commitSafContent(storage, { ...state.source,
    entries: state.source.entries.filter((entry) => entry.archive.id !== archiveId) }, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || committed.commit.revision === state.commit.revision ||
      committed.source.entries.some((entry) => entry.archive.id === archiveId)) {
    throw Error("SAF cloud removal was not durably committed.");
  }
  try { await mirrorCommittedCloudSaf(committed, ownerUserId); }
  catch (error) { console.error("SAF cloud removal committed; mirror will rebuild on next read:", error); }
  return true;
}

function isSafRevisionConflict(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return message === "SAF revision conflict." || message === "SAF concurrent revision conflict.";
}

async function connectedLocalSafState(createIfMissing = false,
  skipGlobalMirror = false): Promise<SafState | null> {
  if (!isAndroidSafAvailable()) return null;
  let status = await getLocalSafDirectory();
  if (!status.available && createIfMissing) {
    // Only explicit local create/save actions may pass createIfMissing=true.
    await chooseAndValidateSafDirectory();
    status = await getLocalSafDirectory();
  }
  if (!status.available) return null;
  const state = await readSafCommitted(createNativeSafStorage());
  if (!state) throw Error("LifeSpace data directory has no valid committed revision.");
  const head = `${state.manifest.localSpaceId}:${state.commit.revision}:${state.manifest.commitSha256}`;
  const active = await readActiveSafGeneration();
  if (!skipGlobalMirror &&
      (mirroredSafHead !== head || active?.pointer.localSpaceId !== state.manifest.localSpaceId ||
       active.pointer.revision !== state.commit.revision)) {
    await mirrorCommittedLocalSaf(state);
  }
  return state;
}

/** First local-space access uses the same verified source and mirror as ordinary reads. */
export async function connectLocalSafDirectory() {
  if (!isAndroidSafAvailable()) throw Error("Android SAF storage is required.");
  const saved = await getLocalSafDirectory();
  if (!saved.available) {
    if (saved.uri) await regrantSavedSafDirectory();
    else await chooseAndValidateSafDirectory();
  }
  const state = await connectedLocalSafState();
  if (!state) throw Error("LifeSpace data directory has no valid committed revision.");
  return { localSpaceId: state.manifest.localSpaceId, revision: state.commit.revision };
}

/** A read must recover a committed SAF revision before showing the business mirror. */
async function ensureLocalSafReadable(skipGlobalMirror = false) {
  if (!isAndroidSafAvailable()) return true;
  const state = await connectedLocalSafState(false, skipGlobalMirror);
  if (!state && (await getAllRows<LocalArchive>(ARCHIVE_STORE)).some((row) => row.saf_local_space_id)) {
    return false;
  }
  return true;
}

async function commitManagedLocalSaf<T>(archiveId: string,
  mutation: (content: SafContent, index: number) => T): Promise<{ handled: true; value: T } | null> {
  if (!isAndroidSafAvailable()) return null;
  const legacy = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (legacy && !legacy.saf_local_space_id && resolveLocalArchiveRole(legacy) === "local-project" &&
      classifyLegacySafArchive(legacy) === "local-project") {
    // This helper is reached only from an explicit local mutation action.
    await migrateLegacyLocalProjectsIfNeeded(true);
  }
  const state = await connectedLocalSafState();
  if (!state) {
    const row = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
    if (row?.saf_local_space_id) throw Error("Reconnect your LifeSpace data folder before editing this project.");
    return null;
  }
  const index = state.source.entries.findIndex((entry) =>
    entry.id === archiveId && entry.kind === "local-project" && entry.partition === "local");
  if (index < 0) {
    const row = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
    if (row?.saf_local_space_id) throw Error("SAF project is missing from the committed revision.");
    return null;
  }
  const entry = state.source.entries[index];
  if (entry.archive.local_cloud_transfer?.stage === "complete") throw Error("This local project was already transferred.");
  const next: SafContent = { ...state.source, entries: [...state.source.entries] };
  const result = mutation(next, index);
  const storage = createNativeSafStorage();
  await commitSafContent(storage, next, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || committed.commit.revision === state.commit.revision) throw Error("SAF commit could not be verified.");
  try { await mirrorCommittedLocalSaf(committed); }
  catch (error) { console.error("SAF committed; business mirror will rebuild on next read:", error); }
  return { handled: true, value: result };
}

async function commitLocalSafTaxonomy<T>(
  mutate: (content: SafContent, localSpaceId: string) => T,
  createIfMissing = false,
) {
  const state = await connectedLocalSafState(createIfMissing);
  if (!state) throw Error("Reconnect your LifeSpace data folder before changing local taxonomy.");
  const content: SafContent = { ...state.source,
    entries: [...state.source.entries], taxonomy: [...state.source.taxonomy] };
  const result = mutate(content, state.manifest.localSpaceId);
  const storage = createNativeSafStorage();
  await commitSafContent(storage, content, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || committed.commit.revision === state.commit.revision) {
    throw Error("SAF taxonomy commit could not be verified.");
  }
  try { await mirrorCommittedLocalSaf(committed); }
  catch (error) { console.error("SAF taxonomy committed; business mirror will rebuild on next read:", error); }
  return result;
}

/** Category depth settings for a connected localSpace, never keyed by cloud account. */
export async function saveSafLocalCategoryDepths(depths: Record<string, number>) {
  return commitLocalSafTaxonomy((content) => {
    content.categoryDepths = { ...content.categoryDepths, local: { ...depths } };
  }, true);
}

async function getRowById<T>(storeName: string, id: string, snapshotOnly = false) {
  if (snapshotOnly) return (await getSnapshotRows<T & { id: string }>(storeName))
    .find((row) => row.id === id) || null;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(storeName, "readonly");
    const done = transactionDone(transaction);
    const row = await requestToPromise<T | undefined>(
      transaction.objectStore(storeName).get(id)
    );
    await done;
    return row || null;
  } finally {
    db.close();
  }
}

function updateLocalUsageHints(archiveCount: number, recordCount: number) {
  if (typeof window === "undefined") return;

  try {
  window.localStorage.setItem("lifespace_local_project_count", String(archiveCount));
  window.localStorage.setItem("lifespace_local_record_count", String(recordCount));
  if (!window.localStorage.getItem("lifespace_first_local_used_at")) {
    window.localStorage.setItem("lifespace_first_local_used_at", nowIso());
  }
  } catch { /* Usage badges are optional; a committed record must remain successful. */ }
}

async function refreshLocalUsageHints() {
  const [archives, records] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
  ]);
  const normalizedArchives = archives.map(normalizeLocalArchive);
  const userLocalArchives = normalizedArchives.filter(isUserLocalArchive);
  const visibleRecordCount = userLocalArchives.reduce(
    (total, archive) =>
      total + getVisibleLocalRecordsForArchive(archive, records).length,
    0
  );

  updateLocalUsageHints(userLocalArchives.length, visibleRecordCount);
}

async function refreshOptionalSafUsageHints() {
  try { await refreshLocalUsageHints(); }
  catch (error) { console.error("SAF committed; usage hints will refresh after the mirror recovers:", error); }
}

function buildSummary(
  archive: LocalArchive,
  records: LocalRecord[],
  images: LocalImage[]
): LocalArchiveSummary {
  const archiveRecords = getVisibleLocalRecordsForArchive(archive, records)
    .sort(
      (a, b) =>
        new Date(b.record_time || b.created_at).getTime() -
        new Date(a.record_time || a.created_at).getTime()
    );
  const visibleRecordIds = new Set(archiveRecords.map((record) => record.id));
  const archiveImages = images.filter(
    (image) =>
      image.archive_id === archive.id && visibleRecordIds.has(image.record_id)
  );
  const latestRecord = archiveRecords[0] || null;
  const coverRecord = archiveRecords.find((record) =>
    archiveImages.some((image) => image.record_id === record.id)
  );
  const coverImage =
    (coverRecord &&
      archiveImages
        .filter((image) => image.record_id === coverRecord.id)
        .sort((a, b) => a.sort_order - b.sort_order)[0]) ||
    archiveImages.sort((a, b) => a.sort_order - b.sort_order)[0] ||
    null;

  return {
    ...archive,
    record_count: archiveRecords.length,
    image_count: archiveImages.length,
    pending_record_count: archiveRecords.filter(
      (record) => record.sync?.status === "pending-cloud-sync"
    ).length,
    latest_record_time: latestRecord?.record_time || null,
    latest_record_note: latestRecord?.note || null,
    cover_image: coverImage,
  };
}

export async function listLocalArchiveSummaries() {
  const safConnected = await ensureLocalSafReadable();
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);

  const normalizedArchives = archives.filter((row) => safConnected || !row.saf_local_space_id)
    .map(normalizeLocalArchive);
  const userLocalArchives = normalizedArchives.filter((archive) =>
    isUserLocalArchive(archive) && classifyLegacySafArchive(archive) === "local-project");
  updateLocalUsageHints(
    userLocalArchives.length,
    userLocalArchives.reduce(
      (total, archive) =>
        total + getVisibleLocalRecordsForArchive(archive, records).length,
      0
    )
  );

  return userLocalArchives
    .map((archive) => buildSummary(archive, records, images))
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at).getTime() -
        new Date(a.updated_at || a.created_at).getTime()
    );
}

export async function inferSingleLocalArchiveOwnerContext(): Promise<LocalArchiveOwnerContext | null> {
  const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE);
  const owners = new Map<string, string | null>();

  for (const archive of archives.map(normalizeLocalArchive)) {
    const userId = normalizeOptionalText(archive.local_owner_user_id);
    if (!userId) continue;
    owners.set(userId, normalizeOptionalText(archive.local_owner_email));
    if (owners.size > 1) return null;
  }

  if (owners.size !== 1) return null;
  const [[userId, email]] = owners;
  return { userId, email };
}

export async function listLocalArchiveCycleTrash(
  ownerContext?: LocalArchiveOwnerContext | null
): Promise<LocalArchiveCycleTrashListItem[]> {
  const safConnected = await ensureLocalSafReadable();
  const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE);

  return archives.filter((row) => safConnected || !row.saf_local_space_id)
    .map(normalizeLocalArchive)
    .filter((archive) => isUserLocalArchive(archive) && isLocalArchiveVisibleToOwner(archive, ownerContext))
    .flatMap((archive) =>
      (archive.trashed_cycles || []).map((trash) => ({
        archive_id: archive.id,
        archive_title: archive.title,
        trash,
      }))
    )
    .sort(
      (a, b) =>
        new Date(b.trash.deleted_at).getTime() -
        new Date(a.trash.deleted_at).getTime()
    );
}

function isOwnerCloudSnapshot(row: LocalArchive, owner?: LocalArchiveOwnerContext | null) {
  return Boolean(owner?.snapshotOnly && owner.userId && row.local_owner_user_id === owner.userId &&
    classifyLegacySafArchive(row) !== "local-project");
}

export async function listVisibleLocalArchiveSummaries(
  ownerContext?: LocalArchiveOwnerContext | null,
  options: { includePendingCloud?: boolean } = {},
): Promise<LocalArchiveVisibilityResult> {
  if (!ownerContext?.snapshotOnly && options.includePendingCloud !== false) ownerContext?.snapshotOnly ? false : await ensureCloudSafReadable(ownerContext);
  const safConnected = ownerContext?.snapshotOnly ? false : await ensureLocalSafReadable();
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalRecord>(RECORD_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalImage>(IMAGE_STORE, ownerContext?.snapshotOnly),
  ]);
  const currentUserId = getOwnerUserId(ownerContext);

  const normalizedArchives = archives.filter((row) => (safConnected || !row.saf_local_space_id || isOwnerCloudSnapshot(row, ownerContext)) &&
      !(row.saf_local_space_id && classifyLegacySafArchive(row) !== "local-project" &&
        row.local_owner_user_id !== currentUserId))
    .map(normalizeLocalArchive);
  if (!ownerContext?.snapshotOnly && !safConnected && normalizedArchives.length === 0) {
    throw Error("Reconnect your LifeSpace data folder to read local projects.");
  }
  if (!ownerContext?.snapshotOnly) updateLocalUsageHints(
    normalizedArchives.length,
    normalizedArchives.reduce(
      (total, archive) =>
        total + getVisibleLocalRecordsForArchive(archive, records).length,
      0
    )
  );
  const summaries = normalizedArchives
    .filter(isUserLocalArchive)
    .filter((archive) => !archive.trashed_at)
    .filter((archive) => options.includePendingCloud !== false ||
      !(archive.saf_local_space_id && classifyLegacySafArchive(archive) !== "local-project"))
    .filter(
      (archive) =>
        options.includePendingCloud !== false ||
        !localArchiveHasPendingCloudWork(archive, records, images),
    )
    .map((archive) => buildSummary(archive, records, images));
  const visible = summaries.filter((archive) =>
    isLocalArchiveVisibleToOwner(archive, ownerContext)
  );

  return {
    safFolderDisconnected: !safConnected,
    archives: visible.sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at).getTime() -
        new Date(a.updated_at || a.created_at).getTime()
    ),
    totalCount: summaries.length,
    unownedCount: summaries.filter((archive) => !archive.local_owner_user_id && !archive.saf_local_space_id).length,
    ownedByCurrentCount: currentUserId
      ? summaries.filter((archive) => archive.local_owner_user_id === currentUserId ||
          Boolean(archive.saf_local_space_id)).length
      : 0,
    hiddenOwnedByOtherCount: summaries.filter(
      (archive) => !isLocalArchiveVisibleToOwner(archive, ownerContext)
    ).length,
  };
}

export async function listPendingCloudSyncSummaries(
  ownerContext?: LocalArchiveOwnerContext | null
): Promise<PendingCloudSyncSummary[]> {
  const safConnected = ownerContext?.snapshotOnly ? false : await ensureCloudSafReadable(ownerContext);
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalRecord>(RECORD_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalImage>(IMAGE_STORE, ownerContext?.snapshotOnly),
  ]);

  if (!ownerContext?.snapshotOnly && !safConnected && archives.some((archive) => archive.saf_local_space_id &&
      archive.local_owner_user_id === getOwnerUserId(ownerContext) &&
      classifyLegacySafArchive(archive) !== "local-project")) {
    throw Error("Reconnect your LifeSpace data folder to read pending cloud data.");
  }
  return archives
    .filter(row => !row.saf_local_space_id || safConnected || isOwnerCloudSnapshot(row, ownerContext))
    .map(normalizeLocalArchive)
    .filter(
      (archive) =>
        archiveParticipatesInPendingCloudSync(archive) &&
        isLocalArchiveVisibleToOwner(archive, ownerContext)
    )
    .map((archive) => {
      const pendingRecords = records
        .filter((record) => record.archive_id === archive.id)
        .map((record) => ({
          ...record,
          sync: normalizeLocalSyncMeta(record.sync),
        }))
        .filter((record) => isPendingCloudSyncStatus(record.sync.status));
      const pendingImages = images
        .filter((image) => image.archive_id === archive.id)
        .map((image) => ({
          ...image,
          sync: normalizeLocalSyncMeta(image.sync),
        }))
        .filter((image) => isPendingCloudSyncStatus(image.sync.status));
      const archiveUpdatePending = isPendingCloudSyncStatus(
        archive.sync.status
      );

      if (
        !archiveUpdatePending &&
        pendingRecords.length === 0 &&
        pendingImages.length === 0
      ) {
        return null;
      }

      const promptMode = archive.pending_sync_prompt_mode || "ask";
      return {
        local_archive_id: archive.id,
        cloud_archive_id:
          archive.source_cloud_archive_id ||
          resolveIntendedCloudArchiveId(archive),
        archive_create_pending: isPendingCloudCreateArchive(archive) && !archive.source_cloud_archive_id,
        archive_failed: archive.sync.status === "failed",
        last_error: archive.sync.last_error || null,
        title: archive.title,
        record_count: pendingRecords.length,
        image_count: pendingImages.length,
        estimated_media_bytes: pendingImages.reduce(
          (total, image) => total + Math.max(0, Number(image.cached_size) || 0),
          0
        ),
        failed_record_count: pendingRecords.filter(
          (record) => record.sync.status === "failed"
        ).length,
        failed_image_count: pendingImages.filter(
          (image) => image.sync.status === "failed"
        ).length,
        archive_update_pending: archiveUpdatePending,
        prompt_mode: promptMode,
        should_prompt: promptMode === "ask",
        first_detected_at: archive.pending_sync_first_detected_at || null,
        deferred_at: archive.pending_sync_deferred_at || null,
      } satisfies PendingCloudSyncSummary;
    })
    .filter((summary): summary is PendingCloudSyncSummary => Boolean(summary))
    .sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    );
}

export async function preparePendingCloudSyncQueue(
  ownerContext?: LocalArchiveOwnerContext | null,
  scope?: { targetArchiveId: string; targetRecordId?: string }
) {
  const targetArchiveId = scope?.targetArchiveId;
  const targetRecordId = scope?.targetRecordId;
  if (scope) {
    const ownerId = getOwnerUserId(ownerContext);
    const archive = targetArchiveId && await getRowById<LocalArchive>(ARCHIVE_STORE, targetArchiveId);
    if (!ownerId || !archive || archive.local_owner_user_id !== ownerId || archive.trashed_at ||
        isConfirmedCloudSourceMissing(ownerId, archive.source_cloud_archive_id)) {
      throw Error("待上传目标或Owner未经确认，队列保持不变。");
    }
    if (targetRecordId) {
      let record = await getRowById<LocalRecord>(RECORD_STORE, targetRecordId);
      if ((!record || record.archive_id !== targetArchiveId) &&
          isAndroidSafAvailable() && (await getLocalSafDirectory()).available) {
        // A valid SAF commit may precede its IndexedDB mirror. Verify the
        // exact target within the immutable commit without adopting siblings.
        const committed = await readSafCommitted(createNativeSafStorage());
        const entries = committed?.source.entries.filter((entry) =>
          entry.archive.id === targetArchiveId) || [];
        if (entries.some((entry) => entry.ownerUserId !== ownerId)) {
          throw Error("SAF待上传记录Owner不匹配，队列保持不变。");
        }
        const materialized = materializeCloudEntries(entries, ownerId);
        record = materialized.flatMap((item) => item.records)
          .find((item) => item.id === targetRecordId) || null;
      }
      if (!record || record.archive_id !== targetArchiveId) {
        throw Error("待上传记录不属于目标项目，队列保持不变。");
      }
    }
  }
  if (isAndroidSafAvailable() && !(await getLocalSafDirectory()).available &&
      (await getAllRows<LocalArchive>(ARCHIVE_STORE)).some((row) => row.saf_local_space_id &&
        (!targetArchiveId || row.id === targetArchiveId) &&
        row.local_owner_user_id === getOwnerUserId(ownerContext) &&
        classifyLegacySafArchive(row) !== "local-project")) {
    throw Error("Reconnect your LifeSpace data folder before preparing pending cloud data.");
  }
  const handled = new Set<string>();
  let durableRecords = 0;
  let durableImages = 0;
  if (await ensureCloudSafReadable(ownerContext, targetArchiveId)) {
    const owner = getOwnerUserId(ownerContext)!;
    const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE);
    const [candidateRecords, candidateImages] = await Promise.all([
      getAllRows<LocalRecord>(RECORD_STORE), getAllRows<LocalImage>(IMAGE_STORE),
    ]);
    for (const row of archives) {
      if ((targetArchiveId && row.id !== targetArchiveId) ||
          row.local_owner_user_id !== owner ||
          (classifyLegacySafArchive(row) === "local-project" &&
           !(row.local_role === "saved-local-copy" && row.source_cloud_archive_id)) ||
          !archiveParticipatesInPendingCloudSync(row)) continue;
      if (!candidateRecords.some((record) => record.archive_id === row.id &&
            (!targetRecordId || record.id === targetRecordId) &&
            record.sync.status === "local-only" && !record.sync.cloud_record_id) &&
          !candidateImages.some((image) => image.archive_id === row.id &&
            (!targetRecordId || image.record_id === targetRecordId) &&
            image.sync.status === "local-only" && !image.sync.cloud_media_id)) continue;
      const saved = await commitCloudSaf(owner, row.id, (current) => {
        const archive = current.archive;
        const cloudId = resolveIntendedCloudArchiveId(archive);
        const timestamp = nowIso();
        let recordCount = 0;
        let imageCount = 0;
        const records = current.records.map((record) => {
          if ((targetRecordId && record.id !== targetRecordId) ||
              record.sync.status !== "local-only" || record.sync.cloud_record_id) return record;
          recordCount++;
          return { ...record, sync: queueCloudSyncOperation(record.sync, {
            cloudArchiveId: cloudId, operationKind: "create-record", timestamp }) };
        });
        const byId = new Map(records.map((record) => [record.id, record]));
        const images = current.images.map((image) => {
          if ((targetRecordId && image.record_id !== targetRecordId) ||
              image.sync.status !== "local-only" || image.sync.cloud_media_id) return image;
          const parent = byId.get(image.record_id);
          if (!parent) return image;
          imageCount++;
          return { ...image, sync: queueCloudSyncOperation(image.sync, {
            cloudArchiveId: cloudId, operationKind: "upload-image", timestamp,
            cloudRecordId: parent.sync.cloud_record_id,
            dependsOnOperationId: parent.sync.cloud_record_id ? null : parent.sync.client_operation_id }) };
        });
        durableRecords += recordCount;
        durableImages += imageCount;
        return { value: undefined, next: { archive: recordCount || imageCount
          ? markArchivePendingPrompt(archive, timestamp) : archive, records, images } };
      }, Boolean(targetArchiveId));
      if (saved) handled.add(row.id);
    }
  }
  const db = await openLocalDb();
  const timestamp = nowIso();
  let queuedRecordCount = 0;
  let queuedImageCount = 0;

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const [archives, records, images] = await Promise.all([
      requestToPromise<LocalArchive[]>(archiveStore.getAll()),
      requestToPromise<LocalRecord[]>(recordStore.getAll()),
      requestToPromise<LocalImage[]>(imageStore.getAll()),
    ]);

    for (const rawArchive of archives) {
      const archive = normalizeLocalArchive(rawArchive);
      if ((targetArchiveId && archive.id !== targetArchiveId) || handled.has(archive.id)) continue;
      const cloudArchiveId = resolveIntendedCloudArchiveId(archive);
      if (
        !archiveParticipatesInPendingCloudSync(archive) ||
        !isLocalArchiveVisibleToOwner(archive, ownerContext) ||
        (targetArchiveId && archive.local_owner_user_id !== getOwnerUserId(ownerContext))
      ) {
        continue;
      }

      let archiveHasNewPending = false;
      const archiveRecords = records.filter(
        (record) => record.archive_id === archive.id &&
          (!targetRecordId || record.id === targetRecordId)
      );
      const recordSyncById = new Map<string, LocalSyncMeta>();

      for (const record of archiveRecords) {
        let sync = normalizeLocalSyncMeta(record.sync);
        if (sync.status === "local-only" && !sync.cloud_record_id) {
          sync = queueCloudSyncOperation(sync, {
            cloudArchiveId: cloudArchiveId || null,
            operationKind: "create-record",
            timestamp,
          });
          await requestToPromise(recordStore.put({ ...record, sync }));
          queuedRecordCount += 1;
          archiveHasNewPending = true;
        }
        recordSyncById.set(record.id, sync);
      }

      for (const image of images.filter(
        (candidate) => candidate.archive_id === archive.id &&
          (!targetRecordId || candidate.record_id === targetRecordId)
      )) {
        const currentSync = normalizeLocalSyncMeta(image.sync);
        if (
          currentSync.status !== "local-only" ||
          currentSync.cloud_media_id
        ) {
          continue;
        }

        const parentSync = recordSyncById.get(image.record_id);
        if (!parentSync) continue;
        const sync = queueCloudSyncOperation(currentSync, {
          cloudArchiveId: cloudArchiveId || null,
          operationKind: "upload-image",
          timestamp,
          cloudRecordId: parentSync.cloud_record_id,
          dependsOnOperationId: parentSync.cloud_record_id
            ? null
            : parentSync.client_operation_id,
        });
        await requestToPromise(imageStore.put({ ...image, sync }));
        queuedImageCount += 1;
        archiveHasNewPending = true;
      }

      if (archiveHasNewPending) {
        await requestToPromise(
          archiveStore.put(markArchivePendingPrompt(archive, timestamp))
        );
      }
    }

    await done;
    return { queuedRecordCount: queuedRecordCount + durableRecords,
      queuedImageCount: queuedImageCount + durableImages };
  } finally {
    db.close();
  }
}

export async function deferPendingCloudSyncPrompt(
  archiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, archiveId, (current) => {
      const archive = current.archive;
      if (!archiveParticipatesInPendingCloudSync(archive) ||
          !isLocalArchiveVisibleToOwner(archive, ownerContext) ||
          !localArchiveHasPendingCloudWork(archive, current.records, current.images)) {
        throw Error("这个项目没有可延后的云端待上传内容。");
      }
      const timestamp = nowIso();
      const next = { ...archive, pending_sync_prompt_mode: "manual" as const,
        pending_sync_first_detected_at: archive.pending_sync_first_detected_at || timestamp,
        pending_sync_deferred_at: timestamp };
      return { value: next, next: { ...current, archive: next } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (
      !archiveParticipatesInPendingCloudSync(normalizedArchive) ||
      !isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)
    ) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个项目没有可延后的云端待上传内容。");
    }

    const [records, images] = await Promise.all([
      requestToPromise<LocalRecord[]>(
        transaction.objectStore(RECORD_STORE).getAll()
      ),
      requestToPromise<LocalImage[]>(
        transaction.objectStore(IMAGE_STORE).getAll()
      ),
    ]);
    const hasPendingRecord = records.some(
      (record) =>
        record.archive_id === archiveId &&
        isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)
    );
    const hasPendingImage = images.some(
      (image) =>
        image.archive_id === archiveId &&
        isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)
    );
    if (
      !hasPendingRecord &&
      !hasPendingImage &&
      !isPendingCloudSyncStatus(normalizedArchive.sync.status)
    ) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个项目目前没有待上传内容。");
    }

    const nextArchive: LocalArchive = {
      ...normalizedArchive,
      pending_sync_prompt_mode: "manual",
      pending_sync_first_detected_at:
        normalizedArchive.pending_sync_first_detected_at || timestamp,
      pending_sync_deferred_at: timestamp,
    };
    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    return nextArchive;
  } finally {
    db.close();
  }
}

function localTaxonomyKey(item: Pick<LocalTaxonomyItem, "kind" | "label"> & {
  category?: ArchiveCategory | null;
  subcategory?: string | null;
}) {
  return [
    item.kind,
    item.category || "",
    item.subcategory || "",
    normalizeOptionalText(item.label) || "",
  ].join("::");
}

export async function listVisibleCloudOfflineArchiveSummaries(
  ownerContext?: LocalArchiveOwnerContext | null
): Promise<LocalArchiveSummary[]> {
  const safConnected = ownerContext?.snapshotOnly ? false : await ensureCloudSafReadable(ownerContext);
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalRecord>(RECORD_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalImage>(IMAGE_STORE, ownerContext?.snapshotOnly),
  ]);

  if (!ownerContext?.snapshotOnly && !safConnected && archives.some((archive) => archive.saf_local_space_id &&
      archive.local_owner_user_id === getOwnerUserId(ownerContext) &&
      resolveLocalArchiveRole(archive) === "cloud-offline-cache")) {
    throw Error("Reconnect your LifeSpace data folder to read cloud offline data.");
  }
  const summaries = archives
    .filter(row => !row.saf_local_space_id || safConnected || isOwnerCloudSnapshot(row, ownerContext))
    .map(normalizeLocalArchive)
    .filter(
      (archive) =>
        archive.local_role === "cloud-offline-cache" &&
        !archive.trashed_at &&
        isLocalArchiveVisibleToOwner(archive, ownerContext)
    )
    .map((archive) => buildSummary(archive, records, images))
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at).getTime() -
        new Date(a.updated_at || a.created_at).getTime()
    );
  const seen = new Set<string>();
  return summaries.filter((archive) => {
    const source = archive.source_cloud_archive_id || archive.id;
    if (seen.has(source)) return false;
    seen.add(source);
    return true;
  });
}

// Read-only device diagnosis. Never remove rows or pending user content here.
export async function diagnoseCloudOfflineCache(ownerContext?: LocalArchiveOwnerContext | null) {
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const rows = archives.map(normalizeLocalArchive).filter((archive) =>
    archive.local_role === "cloud-offline-cache" && isLocalArchiveVisibleToOwner(archive, ownerContext));
  const sources = new Map<string, number>();
  const details = rows.map((archive) => {
    const source = archive.source_cloud_archive_id || "unknown";
    sources.set(source, (sources.get(source) || 0) + 1);
    const archiveRecords = records.filter((record) => record.archive_id === archive.id);
    const pendingRecordIds = new Set(archiveRecords.filter((record) =>
      isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)).map((record) => record.id));
    return {
      cacheId: archive.id, sourceId: source, ownerId: archive.local_owner_user_id,
      status: archive.status, updatedAt: archive.updated_at,
      pendingRecords: pendingRecordIds.size,
      pendingImages: images.filter((image) => image.archive_id === archive.id &&
        (pendingRecordIds.has(image.record_id) ||
          isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status))).length,
    };
  });
  return {
    rawCount: rows.length, uniqueSourceCount: sources.size,
    sourceCounts: [...sources].map(([sourceId, count]) => ({ sourceId, count })),
    rows: details,
  };
}

export async function listVisibleLocalTaxonomyItems(
  ownerContext?: LocalArchiveOwnerContext | null
): Promise<LocalTaxonomyItem[]> {
  const safConnected = ownerContext?.snapshotOnly ? false : await ensureLocalSafReadable();
  const [taxonomyRows, archiveRows] = await Promise.all([
    getAllRows<LocalTaxonomyItem>(TAXONOMY_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalArchive>(ARCHIVE_STORE, ownerContext?.snapshotOnly),
  ]);
  const timestamp = nowIso();
  const visibleItems = taxonomyRows.filter((row) => safConnected || !row.saf_local_space_id)
    .map(normalizeLocalTaxonomyItem)
    .filter((item) => item.label && isLocalTaxonomyVisibleToOwner(item, ownerContext));
  const visibleArchives = archiveRows.filter((row) => safConnected || !row.saf_local_space_id)
    .map(normalizeLocalArchive)
    .filter((archive) => isLocalArchiveVisibleToOwner(archive, ownerContext));
  const merged = new Map<string, LocalTaxonomyItem>();

  for (const item of visibleItems) {
    merged.set(localTaxonomyKey(item), item);
  }

  for (const archive of visibleArchives) {
    if (archive.subcategory) {
      const item: LocalTaxonomyItem = {
        id: `derived_subcategory_${archive.category}_${archive.subcategory}`,
        saf_local_space_id: archive.saf_local_space_id,
        kind: "subcategory",
        label: archive.subcategory,
        category: archive.category,
        subcategory: null,
        local_owner_user_id: archive.local_owner_user_id || null,
        local_owner_email: archive.local_owner_email || null,
        created_at: archive.created_at || timestamp,
        updated_at: archive.updated_at || archive.created_at || timestamp,
        local_only: true,
      };
      if (!merged.has(localTaxonomyKey(item))) {
        merged.set(localTaxonomyKey(item), item);
      }
    }

    if (archive.group_name) {
      const item: LocalTaxonomyItem = {
        id: `derived_group_${archive.category}_${archive.subcategory || "none"}_${archive.group_name}`,
        saf_local_space_id: archive.saf_local_space_id,
        kind: "group",
        label: archive.group_name,
        category: archive.category,
        subcategory: archive.subcategory || null,
        local_owner_user_id: archive.local_owner_user_id || null,
        local_owner_email: archive.local_owner_email || null,
        created_at: archive.created_at || timestamp,
        updated_at: archive.updated_at || archive.created_at || timestamp,
        local_only: true,
      };
      if (!merged.has(localTaxonomyKey(item))) {
        merged.set(localTaxonomyKey(item), item);
      }
    }
  }

  return Array.from(merged.values()).sort((a, b) => {
    const categoryCompare = String(a.category || "").localeCompare(String(b.category || ""), "zh-CN");
    if (categoryCompare !== 0) return categoryCompare;
    const kindCompare = a.kind.localeCompare(b.kind);
    if (kindCompare !== 0) return kindCompare;
    return a.label.localeCompare(b.label, "zh-CN");
  });
}

export async function createLocalTaxonomyItem(
  input: {
    kind: LocalTaxonomyKind;
    label: string;
    category?: ArchiveCategory | null;
    subcategory?: string | null;
  },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const label = normalizeOptionalText(input.label);
  if (!label) throw new Error("请填写本地分类名称");
  if (isAndroidSafAvailable()) await connectedLocalSafState(true);

  const timestamp = nowIso();
  const item: LocalTaxonomyItem = {
    id: createId(`local_${input.kind}`),
    kind: input.kind === "group" ? "group" : "subcategory",
    label,
    category: input.category ? normalizeLocalArchiveCategory(input.category) : null,
    subcategory: normalizeOptionalText(input.subcategory),
    local_owner_user_id: getOwnerUserId(ownerContext),
    local_owner_email: normalizeOptionalText(ownerContext?.email),
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
  };
  const existingItems = await getAllRows<LocalTaxonomyItem>(TAXONOMY_STORE);
  const existing = existingItems
    .map(normalizeLocalTaxonomyItem)
    .find(
      (row) =>
        isLocalTaxonomyVisibleToOwner(row, ownerContext) &&
        localTaxonomyKey(row) === localTaxonomyKey(item)
    );
  if (existing) {
    if (isAndroidSafAvailable() && existing.saf_local_space_id) throw Error("此分组已存在");
    return existing;
  }

  if (isAndroidSafAvailable()) {
    return commitLocalSafTaxonomy((content, localSpaceId) => {
      const managedItem = { ...item, saf_local_space_id: localSpaceId };
      if (content.taxonomy.some((row) => localTaxonomyKey(row) === localTaxonomyKey(managedItem))) {
        throw Error("This LifeSpace category already exists.");
      }
      content.taxonomy.push(managedItem);
      return managedItem;
    });
  }

  const db = await openLocalDb();
  try {
    const transaction = db.transaction(TAXONOMY_STORE, "readwrite");
    const done = transactionDone(transaction);
    await requestToPromise(transaction.objectStore(TAXONOMY_STORE).add(item));
    await done;
    return item;
  } finally {
    db.close();
  }
}

export async function deleteLocalTaxonomyItem(
  input: {
    kind: LocalTaxonomyKind;
    label: string;
    category?: ArchiveCategory | null;
    subcategory?: string | null;
  },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const label = normalizeOptionalText(input.label);
  if (!label) return;
  await ensureLocalSafReadable();

  const category = input.category ? normalizeLocalArchiveCategory(input.category) : null;
  const subcategory = normalizeOptionalText(input.subcategory);
  const [taxonomyRows, archiveRows] = await Promise.all([
    getAllRows<LocalTaxonomyItem>(TAXONOMY_STORE),
    getAllRows<LocalArchive>(ARCHIVE_STORE),
  ]);
  const matchingTaxonomyIds = taxonomyRows
    .map(normalizeLocalTaxonomyItem)
    .filter(
      (item) =>
        item.kind === input.kind &&
        item.label === label &&
        (category ? item.category === category : true) &&
        (input.kind === "group" && subcategory ? item.subcategory === subcategory : true) &&
        isLocalTaxonomyVisibleToOwner(item, ownerContext)
    )
    .map((item) => item.id);
  const matchingArchives = archiveRows
    .map(normalizeLocalArchive)
    .filter((archive) => {
      if (!isUserLocalArchive(archive)) return false;
      if (!isLocalArchiveVisibleToOwner(archive, ownerContext)) return false;
      if (category && archive.category !== category) return false;
      if (input.kind === "subcategory") return archive.subcategory === label;
      if (subcategory && archive.subcategory !== subcategory) return false;
      return archive.group_name === label;
    });

  if (isAndroidSafAvailable() &&
      (matchingTaxonomyIds.some((id) => taxonomyRows.some((row) => row.id === id && row.saf_local_space_id)) ||
       matchingArchives.some((row) => row.saf_local_space_id))) {
    await commitLocalSafTaxonomy((content) => {
      const ids = new Set(matchingTaxonomyIds.filter((id) =>
        taxonomyRows.some((row) => row.id === id && row.saf_local_space_id)));
      content.taxonomy = content.taxonomy.filter((row) => !ids.has(row.id));
      const timestamp = nowIso();
      content.entries = content.entries.map((entry) => {
        if (!matchingArchives.some((row) => row.id === entry.id)) return entry;
        const archive = entry.archive;
        return { ...entry, archive: input.kind === "subcategory"
          ? { ...archive, subcategory: null, group_name: null, updated_at: timestamp }
          : { ...archive, group_name: null, updated_at: timestamp } };
      });
    });
    return;
  }

  const db = await openLocalDb();
  try {
    const transaction = db.transaction([TAXONOMY_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const taxonomyStore = transaction.objectStore(TAXONOMY_STORE);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const timestamp = nowIso();

    for (const id of matchingTaxonomyIds) {
      await requestToPromise(taxonomyStore.delete(id));
    }

    for (const archive of matchingArchives) {
      const nextArchive: LocalArchive =
        input.kind === "subcategory"
          ? { ...archive, subcategory: null, group_name: null, updated_at: timestamp }
          : { ...archive, group_name: null, updated_at: timestamp };
      await requestToPromise(archiveStore.put(nextArchive));
    }

    await done;
  } finally {
    db.close();
  }
}

export async function renameLocalTaxonomyItem(
  input: {
    kind: LocalTaxonomyKind;
    oldLabel: string;
    newLabel: string;
    category?: ArchiveCategory | null;
    subcategory?: string | null;
  },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const oldLabel = normalizeOptionalText(input.oldLabel);
  const newLabel = normalizeOptionalText(input.newLabel);
  if (!oldLabel || !newLabel || oldLabel === newLabel) return;
  await ensureLocalSafReadable();

  const category = input.category ? normalizeLocalArchiveCategory(input.category) : null;
  const subcategory = normalizeOptionalText(input.subcategory);
  const [taxonomyRows, archiveRows] = await Promise.all([
    getAllRows<LocalTaxonomyItem>(TAXONOMY_STORE),
    getAllRows<LocalArchive>(ARCHIVE_STORE),
  ]);
  if (isAndroidSafAvailable() &&
      (taxonomyRows.some((row) => row.saf_local_space_id && row.kind === input.kind && row.label === oldLabel) ||
       archiveRows.some((row) => row.saf_local_space_id &&
         (input.kind === "subcategory" ? row.subcategory === oldLabel : row.group_name === oldLabel)))) {
    await commitLocalSafTaxonomy((content) => {
      const timestamp = nowIso();
      content.taxonomy = content.taxonomy.map((row) => {
        if (category && row.category !== category) return row;
        if (input.kind === "subcategory") {
          if (row.kind === "subcategory" && row.label === oldLabel) return { ...row, label: newLabel, updated_at: timestamp };
          if (row.kind === "group" && row.subcategory === oldLabel) return { ...row, subcategory: newLabel, updated_at: timestamp };
        } else if (row.kind === "group" && row.label === oldLabel &&
          (!subcategory || row.subcategory === subcategory)) return { ...row, label: newLabel, updated_at: timestamp };
        return row;
      });
      content.entries = content.entries.map((entry) => {
        const archive = entry.archive;
        if (category && archive.category !== category) return entry;
        if (input.kind === "subcategory" && archive.subcategory === oldLabel) {
          return { ...entry, archive: { ...archive, subcategory: newLabel, updated_at: timestamp } };
        }
        if (input.kind === "group" && archive.group_name === oldLabel &&
            (!subcategory || archive.subcategory === subcategory)) {
          return { ...entry, archive: { ...archive, group_name: newLabel, updated_at: timestamp } };
        }
        return entry;
      });
    });
    return;
  }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction([TAXONOMY_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const taxonomyStore = transaction.objectStore(TAXONOMY_STORE);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const timestamp = nowIso();

    for (const rawItem of taxonomyRows) {
      const item = normalizeLocalTaxonomyItem(rawItem);
      if (!isLocalTaxonomyVisibleToOwner(item, ownerContext)) continue;
      if (category && item.category !== category) continue;

      if (input.kind === "subcategory") {
        if (item.kind === "subcategory" && item.label === oldLabel) {
          await requestToPromise(
            taxonomyStore.put({ ...item, label: newLabel, updated_at: timestamp })
          );
        }
        if (item.kind === "group" && item.subcategory === oldLabel) {
          await requestToPromise(
            taxonomyStore.put({ ...item, subcategory: newLabel, updated_at: timestamp })
          );
        }
      } else if (
        item.kind === "group" &&
        item.label === oldLabel &&
        (!subcategory || item.subcategory === subcategory)
      ) {
        await requestToPromise(
          taxonomyStore.put({ ...item, label: newLabel, updated_at: timestamp })
        );
      }
    }

    for (const rawArchive of archiveRows) {
      const archive = normalizeLocalArchive(rawArchive);
      if (!isUserLocalArchive(archive)) continue;
      if (!isLocalArchiveVisibleToOwner(archive, ownerContext)) continue;
      if (category && archive.category !== category) continue;

      if (input.kind === "subcategory" && archive.subcategory === oldLabel) {
        await requestToPromise(
          archiveStore.put({ ...archive, subcategory: newLabel, updated_at: timestamp })
        );
      }
      if (
        input.kind === "group" &&
        archive.group_name === oldLabel &&
        (!subcategory || archive.subcategory === subcategory)
      ) {
        await requestToPromise(
          archiveStore.put({ ...archive, group_name: newLabel, updated_at: timestamp })
        );
      }
    }

    await done;
  } finally {
    db.close();
  }
}

export async function updateLocalArchiveFields(
  archiveId: string,
  updates: {
    title?: string | null;
    category?: ArchiveCategory | null;
    subcategory?: string | null;
    group_name?: string | null;
    intended_cloud_sub_tag_id?: string | null;
    intended_cloud_group_tag_id?: string | null;
    system_name?: string | null;
    species_name?: string | null;
    plant_id?: string | null;
    plant_slug?: string | null;
    source?: string | null;
    planting_region?: PlantingRegion | null;
    note?: string | null;
    archive_summary?: string | null;
    cycle_enabled?: boolean;
    next_cycle_name?: string | null;
    status?: "active" | "ended";
    ended_at?: string | null;
    migration_visibility?: "private" | "public" | null;
  },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  if (updates.planting_region != null && !normalizePlantingRegion(updates.planting_region)) {
    throw new Error("种植地区无效 / Invalid planting region.");
  }
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  const savedCloudCopy = cloud?.local_role === "saved-local-copy" && Boolean(cloud.source_cloud_archive_id);
  if (cloud) assertLocalArchiveFieldsEditable(cloud, updates, ownerContext);
  if (cloud?.local_owner_user_id && (savedCloudCopy ||
      classifyLegacySafArchive(cloud) === "pending-cloud-user-data") &&
      isAndroidSafAvailable() && (await getLocalSafDirectory()).available) {
    const apply = (current: CloudMaterialization): { value: LocalArchive; next: CloudMaterialization } => {
      const archive = current.archive;
      if (!isLocalArchiveVisibleToOwner(archive, ownerContext)) throw Error("没有权限修改这个本地项目。");
      assertLocalArchiveFieldsEditable(archive, updates, ownerContext);
      const optional = (key: "subcategory" | "group_name" | "system_name" | "species_name" |
        "plant_id" | "plant_slug" | "source" | "note" | "archive_summary" |
        "intended_cloud_sub_tag_id" | "intended_cloud_group_tag_id") =>
        updates[key] === undefined ? archive[key] : normalizeOptionalText(updates[key]);
      const category = updates.category == null ? archive.category : normalizeLocalArchiveCategory(updates.category);
      let next: LocalArchive = { ...archive,
        title: updates.title === undefined ? archive.title : normalizeOptionalText(updates.title) || archive.title,
        category, main_category: category,
        subcategory: optional("subcategory"), group_name: optional("group_name"),
        system_name: optional("system_name"), species_name: optional("species_name"),
        plant_id: optional("plant_id"), plant_slug: optional("plant_slug"),
        source: optional("source"), note: optional("note"), archive_summary: optional("archive_summary"),
        intended_cloud_sub_tag_id: optional("intended_cloud_sub_tag_id"),
        intended_cloud_group_tag_id: optional("intended_cloud_group_tag_id"),
        planting_region: updates.planting_region === undefined ? archive.planting_region
          : normalizePlantingRegion(updates.planting_region),
        migration_visibility: updates.migration_visibility === undefined ? archive.migration_visibility || null
          : updates.migration_visibility,
        cycle_enabled: updates.cycle_enabled === undefined ? archive.cycle_enabled : Boolean(updates.cycle_enabled),
        next_cycle_name: updates.next_cycle_name === undefined ? archive.next_cycle_name
          : normalizeOptionalText(updates.next_cycle_name)?.slice(0, 80) || null,
        status: updates.status === undefined ? archive.status : updates.status,
        ended_at: updates.ended_at === undefined ? archive.ended_at : normalizeOptionalText(updates.ended_at),
        updated_at: nowIso() };
      const cloudId = normalizeOptionalText(archive.source_cloud_archive_id);
      if (cloudId) {
        const fields = (["title", "category", "system_name", "species_name", "plant_id", "source",
          "planting_region", "note", "archive_summary", "cycle_enabled", "next_cycle_name",
          "status", "ended_at"] as const).filter((field) => updates[field] !== undefined &&
          JSON.stringify(next[field] ?? null) !== JSON.stringify(archive[field] ?? null));
        if (fields.length) {
          next = markArchivePendingPrompt(next, next.updated_at);
          next.sync = queueCloudSyncOperation(next.sync, { cloudArchiveId: cloudId,
            operationKind: "update-archive", timestamp: next.updated_at, pendingFields: [...fields] });
        }
      }
      return { value: next, next: { ...current, archive: next } };
    };
    if (classifyLegacySafArchive(cloud) === "pending-cloud-user-data") {
      const saved = await commitCloudSaf(cloud.local_owner_user_id, archiveId, (current) => apply(current));
      if (saved) return saved.value;
    } else if (savedCloudCopy) {
      const legacySource = { archive: cloud,
        records: (await getAllRows<LocalRecord>(RECORD_STORE)).filter((row) => row.archive_id === archiveId),
        images: (await getAllRows<LocalImage>(IMAGE_STORE)).filter((row) => row.archive_id === archiveId) };
      const change = apply(legacySource);
      if (change.next.archive.sync.status !== "pending-cloud-sync") {
        // No cloud mutation is required; preserve the original local behavior.
      } else if (await createCloudSafMaterialization(change.next, legacySource)) {
        return change.value;
      }
    }
  }
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const archive = entry.archive;
    assertLocalArchiveFieldsEditable(archive, updates, ownerContext);
    const optional = (key: "subcategory" | "group_name" | "system_name" | "species_name" |
      "plant_id" | "plant_slug" | "source" | "note" | "archive_summary" |
      "intended_cloud_sub_tag_id" | "intended_cloud_group_tag_id") =>
      updates[key] === undefined ? archive[key] : normalizeOptionalText(updates[key]);
    const category = updates.category == null ? archive.category : normalizeLocalArchiveCategory(updates.category);
    const next: LocalArchive = {
      ...archive,
      title: updates.title === undefined ? archive.title : normalizeOptionalText(updates.title) || archive.title,
      category, main_category: category,
      subcategory: optional("subcategory"), group_name: optional("group_name"),
      system_name: optional("system_name"), species_name: optional("species_name"),
      plant_id: optional("plant_id"), plant_slug: optional("plant_slug"),
      source: optional("source"), note: optional("note"), archive_summary: optional("archive_summary"),
      intended_cloud_sub_tag_id: optional("intended_cloud_sub_tag_id"),
      intended_cloud_group_tag_id: optional("intended_cloud_group_tag_id"),
      planting_region: updates.planting_region === undefined
        ? archive.planting_region : normalizePlantingRegion(updates.planting_region),
      migration_visibility: updates.migration_visibility === undefined ? archive.migration_visibility || null
        : updates.migration_visibility,
      cycle_enabled: updates.cycle_enabled === undefined ? archive.cycle_enabled : Boolean(updates.cycle_enabled),
      next_cycle_name: updates.next_cycle_name === undefined ? archive.next_cycle_name
        : normalizeOptionalText(updates.next_cycle_name)?.slice(0, 80) || null,
      status: updates.status === undefined ? archive.status : updates.status,
      ended_at: updates.ended_at === undefined ? archive.ended_at : normalizeOptionalText(updates.ended_at),
      updated_at: nowIso(),
    };
    content.entries[index] = { ...entry, archive: next };
    return next;
  });
  if (durable) { await refreshOptionalSafUsageHints(); return durable.value; }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      assertLocalArchiveFieldsEditable(normalizedArchive, updates, ownerContext);
      assertWritableCachedCloudArchive(normalizedArchive, ownerContext, updates);
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    let nextArchive: LocalArchive = {
      ...normalizedArchive,
      title:
        updates.title === undefined
          ? normalizedArchive.title
          : normalizeOptionalText(updates.title) || normalizedArchive.title,
      category:
        updates.category === undefined || updates.category === null
          ? normalizedArchive.category
          : normalizeLocalArchiveCategory(updates.category),
      main_category:
        updates.category === undefined || updates.category === null
          ? normalizedArchive.main_category
          : normalizeLocalArchiveCategory(updates.category),
      subcategory:
        updates.subcategory === undefined
          ? normalizedArchive.subcategory
          : normalizeOptionalText(updates.subcategory),
      group_name:
        updates.group_name === undefined
          ? normalizedArchive.group_name
          : normalizeOptionalText(updates.group_name),
      intended_cloud_sub_tag_id: updates.intended_cloud_sub_tag_id === undefined
        ? normalizedArchive.intended_cloud_sub_tag_id
        : normalizeOptionalText(updates.intended_cloud_sub_tag_id),
      intended_cloud_group_tag_id: updates.intended_cloud_group_tag_id === undefined
        ? normalizedArchive.intended_cloud_group_tag_id
        : normalizeOptionalText(updates.intended_cloud_group_tag_id),
      system_name:
        updates.system_name === undefined
          ? normalizedArchive.system_name
          : normalizeOptionalText(updates.system_name),
      species_name:
        updates.species_name === undefined
          ? normalizedArchive.species_name
          : normalizeOptionalText(updates.species_name),
      plant_id:
        updates.plant_id === undefined
          ? normalizedArchive.plant_id
          : normalizeOptionalText(updates.plant_id),
      plant_slug:
        updates.plant_slug === undefined
          ? normalizedArchive.plant_slug
          : normalizeOptionalText(updates.plant_slug),
      source:
        updates.source === undefined
          ? normalizedArchive.source
          : normalizeOptionalText(updates.source),
      planting_region: updates.planting_region === undefined ? normalizedArchive.planting_region : normalizePlantingRegion(updates.planting_region),
      migration_visibility: updates.migration_visibility === undefined
        ? normalizedArchive.migration_visibility || null : updates.migration_visibility,
      note:
        updates.note === undefined
          ? normalizedArchive.note
          : normalizeOptionalText(updates.note),
      archive_summary:
        updates.archive_summary === undefined
          ? normalizedArchive.archive_summary
          : normalizeOptionalText(updates.archive_summary),
      cycle_enabled:
        updates.cycle_enabled === undefined
          ? normalizedArchive.cycle_enabled
          : Boolean(updates.cycle_enabled),
      next_cycle_name:
        updates.next_cycle_name === undefined
          ? normalizedArchive.next_cycle_name
          : normalizeOptionalText(updates.next_cycle_name)?.slice(0, 80) || null,
      status:
        updates.status === undefined
          ? normalizedArchive.status
          : updates.status,
      ended_at:
        updates.ended_at === undefined
          ? normalizedArchive.ended_at
          : normalizeOptionalText(updates.ended_at),
      updated_at: nowIso(),
    };

    const cloudArchiveId = normalizeOptionalText(
      normalizedArchive.source_cloud_archive_id
    );
    const pendingFieldChecks: Array<[string, boolean]> = [
      ["title", updates.title !== undefined && nextArchive.title !== normalizedArchive.title],
      ["category", updates.category !== undefined && nextArchive.category !== normalizedArchive.category],
      ["system_name", updates.system_name !== undefined && nextArchive.system_name !== normalizedArchive.system_name],
      ["species_name", updates.species_name !== undefined && nextArchive.species_name !== normalizedArchive.species_name],
      ["plant_id", updates.plant_id !== undefined && nextArchive.plant_id !== normalizedArchive.plant_id],
      ["source", updates.source !== undefined && nextArchive.source !== normalizedArchive.source],
      ["planting_region", updates.planting_region !== undefined && JSON.stringify(nextArchive.planting_region || null) !== JSON.stringify(normalizedArchive.planting_region || null)],
      ["note", updates.note !== undefined && nextArchive.note !== normalizedArchive.note],
      ["archive_summary", updates.archive_summary !== undefined && nextArchive.archive_summary !== normalizedArchive.archive_summary],
      ["cycle_enabled", updates.cycle_enabled !== undefined && nextArchive.cycle_enabled !== normalizedArchive.cycle_enabled],
      ["next_cycle_name", updates.next_cycle_name !== undefined && nextArchive.next_cycle_name !== normalizedArchive.next_cycle_name],
      ["status", updates.status !== undefined && nextArchive.status !== normalizedArchive.status],
      ["ended_at", updates.ended_at !== undefined && nextArchive.ended_at !== normalizedArchive.ended_at],
    ];
    const pendingFields = pendingFieldChecks
      .filter((item) => item[1])
      .map((item) => item[0]);

    if (cloudArchiveId && pendingFields.length > 0) {
      nextArchive = markArchivePendingPrompt(nextArchive, nextArchive.updated_at);
      nextArchive.sync = queueCloudSyncOperation(nextArchive.sync, {
        cloudArchiveId,
        operationKind: "update-archive",
        timestamp: nextArchive.updated_at,
        pendingFields,
      });
    }

    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    await refreshLocalUsageHints();
    return nextArchive;
  } finally {
    db.close();
  }
}

export async function updateLocalArchiveMigrationState(
  archiveId: string,
  updates: {
    migration_status?: LocalCloudMigrationStatus | null;
    migration_cloud_archive_id?: string | null;
    local_cloud_transfer?: LocalArchive["local_cloud_transfer"];
    migration_started_at?: string | null;
    migration_error?: string | null;
    migration_visibility?: "private" | "public" | null;
    migrated_at?: string | null;
    sync?: Partial<LocalSyncMeta>;
  },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (cloud && classifyLegacySafArchive(cloud) === "pending-cloud-user-data" &&
      cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, archiveId, (current) => {
      const archive = current.archive;
      if (!isLocalArchiveVisibleToOwner(archive, ownerContext)) throw Error("没有权限修改这个本地项目。");
      if (updates.migration_visibility !== undefined &&
          updates.migration_visibility !== archive.migration_visibility &&
          (archive.sync.status === "uploading" || Boolean(archive.source_cloud_archive_id))) {
        throw Error("云端公开状态必须在原项目中修改，不能覆盖创建回执。");
      }
      const next: LocalArchive = { ...archive,
        migration_status: updates.migration_status === undefined ? archive.migration_status || null : updates.migration_status,
        migration_cloud_archive_id: updates.migration_cloud_archive_id === undefined
          ? archive.migration_cloud_archive_id || null : normalizeOptionalText(updates.migration_cloud_archive_id),
        migration_started_at: updates.migration_started_at === undefined ? archive.migration_started_at || null
          : normalizeOptionalText(updates.migration_started_at),
        migration_error: updates.migration_error === undefined ? archive.migration_error || null
          : normalizeOptionalText(updates.migration_error),
        migration_visibility: updates.migration_visibility === undefined ? archive.migration_visibility || null
          : updates.migration_visibility,
        migrated_at: updates.migrated_at === undefined ? archive.migrated_at || null
          : normalizeOptionalText(updates.migrated_at),
        sync: normalizeLocalSyncMeta({ ...archive.sync, ...updates.sync }), updated_at: nowIso() };
      return { value: next, next: { ...current, archive: next } };
    });
    if (saved) return saved.value;
  }
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const archive = entry.archive;
    if (updates.migration_visibility !== undefined &&
        updates.migration_visibility !== archive.migration_visibility &&
        (archive.sync.status === "uploading" || Boolean(archive.source_cloud_archive_id))) {
      throw Error("云端公开状态必须在原项目中修改，不能覆盖创建回执。");
    }
    if (updates.local_cloud_transfer && archive.local_cloud_transfer &&
        (updates.local_cloud_transfer.targetCloudArchiveId !== archive.local_cloud_transfer.targetCloudArchiveId ||
         updates.local_cloud_transfer.localTransferToken !== archive.local_cloud_transfer.localTransferToken ||
         updates.local_cloud_transfer.targetUserId !== archive.local_cloud_transfer.targetUserId)) {
      throw Error("SAF cloud transfer identity changed; update refused.");
    }
    const next: LocalArchive = { ...archive,
      migration_status: updates.migration_status === undefined ? archive.migration_status || null : updates.migration_status,
      migration_cloud_archive_id: updates.migration_cloud_archive_id === undefined
        ? archive.migration_cloud_archive_id || null : normalizeOptionalText(updates.migration_cloud_archive_id),
      local_cloud_transfer: updates.local_cloud_transfer === undefined
        ? archive.local_cloud_transfer || null : updates.local_cloud_transfer,
      migration_started_at: updates.migration_started_at === undefined
        ? archive.migration_started_at || null : normalizeOptionalText(updates.migration_started_at),
      migration_error: updates.migration_error === undefined
        ? archive.migration_error || null : normalizeOptionalText(updates.migration_error),
      migration_visibility: updates.migration_visibility === undefined
        ? archive.migration_visibility || null : updates.migration_visibility,
      migrated_at: updates.migrated_at === undefined ? archive.migrated_at || null
        : normalizeOptionalText(updates.migrated_at),
      sync: normalizeLocalSyncMeta({ ...archive.sync, ...updates.sync }), updated_at: nowIso() };
    content.entries[index] = { ...entry, archive: next };
    return next;
  });
  if (durable) return durable.value;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    await abortIfCloudOfflineCacheWrite(transaction, normalizedArchive, done);
    if (updates.migration_visibility !== undefined &&
        updates.migration_visibility !== normalizedArchive.migration_visibility &&
        (normalizedArchive.sync.status === "uploading" ||
          Boolean(normalizedArchive.source_cloud_archive_id))) {
      transaction.abort();
      await done.catch(() => undefined);
      throw Error("云端公开状态必须在原项目中修改，不能覆盖创建回执。");
    }

    const nextArchive: LocalArchive = {
      ...normalizedArchive,
      migration_status:
        updates.migration_status === undefined
          ? normalizedArchive.migration_status || null
          : updates.migration_status,
      migration_cloud_archive_id:
        updates.migration_cloud_archive_id === undefined
          ? normalizedArchive.migration_cloud_archive_id || null
          : normalizeOptionalText(updates.migration_cloud_archive_id),
      local_cloud_transfer:
        updates.local_cloud_transfer === undefined
          ? normalizedArchive.local_cloud_transfer || null
          : updates.local_cloud_transfer,
      migration_started_at:
        updates.migration_started_at === undefined
          ? normalizedArchive.migration_started_at || null
          : normalizeOptionalText(updates.migration_started_at),
      migration_error:
        updates.migration_error === undefined
          ? normalizedArchive.migration_error || null
          : normalizeOptionalText(updates.migration_error),
      migration_visibility:
        updates.migration_visibility === undefined
          ? normalizedArchive.migration_visibility || null
          : updates.migration_visibility,
      migrated_at:
        updates.migrated_at === undefined
          ? normalizedArchive.migrated_at || null
          : normalizeOptionalText(updates.migrated_at),
      sync: updates.sync
        ? normalizeLocalSyncMeta({ ...normalizedArchive.sync, ...updates.sync })
        : normalizeLocalSyncMeta(normalizedArchive.sync),
      updated_at: nowIso(),
    };

    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    await refreshLocalUsageHints();
    return nextArchive;
  } finally {
    db.close();
  }
}

export async function updateLocalArchiveCloudSyncOperation(
  archiveId: string,
  operationId: string,
  update: LocalCloudSyncOperationUpdate,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, archiveId, (current) => {
      if (!isLocalArchiveVisibleToOwner(current.archive, ownerContext)) {
        throw Error("没有权限修改这个本地项目。");
      }
      assertWritableCachedCloudArchive(current.archive, ownerContext, undefined, true);
      const timestamp = nowIso();
      const next = { ...current.archive, sync: applyCloudSyncOperationUpdate(
        current.archive.sync, operationId, update, timestamp), updated_at: timestamp };
      return { value: next, next: { ...current, archive: next } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try { assertWritableCachedCloudArchive(normalizedArchive, ownerContext, undefined, true); }
    catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const nextArchive: LocalArchive = {
      ...normalizedArchive,
      sync: applyCloudSyncOperationUpdate(
        normalizedArchive.sync,
        operationId,
        update,
        timestamp
      ),
      updated_at: timestamp,
    };
    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    return nextArchive;
  } finally {
    db.close();
  }
}

const CREATE_ARCHIVE_EDIT_FIELDS = [
  "title", "category", "system_name", "species_name", "plant_id", "source",
  "planting_region", "note", "archive_summary", "cycle_enabled",
  "next_cycle_name", "status", "ended_at",
] as const;

function preserveEditsAfterCreateAck(
  current: LocalArchive, submitted: LocalArchive, operationId: string,
  cloudArchiveId: string, timestamp: string
): LocalSyncMeta {
  // Recovered create receipts may be observed twice. Never clear a newer update.
  if (current.source_cloud_archive_id === cloudArchiveId &&
      current.sync.operation_kind !== "create-archive") return current.sync;
  if (current.source_cloud_archive_id && current.source_cloud_archive_id !== cloudArchiveId) {
    throw Error("云端项目映射不一致，已保留本机原件。");
  }
  if (current.sync.client_operation_id !== operationId ||
      current.sync.operation_kind !== "create-archive") {
    throw Error("创建回执与当前操作不一致，已保留本机数据。");
  }
  if (current.migration_visibility !== submitted.migration_visibility) {
    throw Error("创建期间可见性发生改变，必须核对云端权限。");
  }
  const fields = CREATE_ARCHIVE_EDIT_FIELDS.filter((field) =>
    JSON.stringify(current[field] ?? null) !== JSON.stringify(submitted[field] ?? null)
  );
  const ack = applyCloudSyncOperationUpdate(current.sync, operationId,
    { status: "synced", cloud_archive_id: cloudArchiveId }, timestamp);
  return fields.length ? queueCloudSyncOperation(ack, {
    cloudArchiveId, operationKind: "update-archive", timestamp, pendingFields: fields,
  }) : ack;
}

export async function persistLocalCloudArchiveMapping(
  localArchiveId: string,
  cloudArchiveId: string,
  operationId: string,
  ownerContext: LocalArchiveOwnerContext | null | undefined,
  submittedArchive: LocalArchive
) {
  const mappedCloudId = normalizeOptionalText(cloudArchiveId);
  if (!mappedCloudId) {
    throw new Error("云端项目标识无效，本机内容已保留。");
  }

  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, localArchiveId);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, localArchiveId, (current) => {
      if (!isLocalArchiveVisibleToOwner(current.archive, ownerContext)) throw Error("没有权限修改这个本地项目。");
      const timestamp = nowIso();
      const archive = current.archive;
      const next = markArchivePendingPrompt({ ...archive, source_cloud_archive_id: mappedCloudId,
        migration_cloud_archive_id: mappedCloudId, migration_status: archive.migration_status || "migrating",
        migration_error: null,
        sync: preserveEditsAfterCreateAck(archive, submittedArchive,
          operationId, mappedCloudId, timestamp),
        updated_at: timestamp }, timestamp);
      const records = current.records.map((row) => ({ ...row,
        sync: { ...row.sync, cloud_archive_id: mappedCloudId } }));
      const images = current.images.map((row) => ({ ...row,
        sync: { ...row.sync, cloud_archive_id: mappedCloudId } }));
      return { value: next, next: { archive: next, records, images } };
    });
    if (saved) return saved.value;
  }

  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(localArchiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }

    const nextArchive: LocalArchive = markArchivePendingPrompt(
      {
        ...normalizedArchive,
        source_cloud_archive_id: mappedCloudId,
        migration_cloud_archive_id: mappedCloudId,
        migration_status: normalizedArchive.migration_status || "migrating",
        migration_error: null,
        sync: preserveEditsAfterCreateAck(normalizedArchive, submittedArchive,
          operationId, mappedCloudId, timestamp),
        updated_at: timestamp,
      },
      timestamp
    );
    await requestToPromise(archiveStore.put(nextArchive));

    const [records, images] = await Promise.all([
      requestToPromise<LocalRecord[]>(recordStore.getAll()),
      requestToPromise<LocalImage[]>(imageStore.getAll()),
    ]);
    for (const record of records.filter((item) => item.archive_id === localArchiveId)) {
      const sync = normalizeLocalSyncMeta(record.sync);
      await requestToPromise(
        recordStore.put({
          ...record,
          sync: {
            ...sync,
            cloud_archive_id: mappedCloudId,
          },
        })
      );
    }
    for (const image of images.filter((item) => item.archive_id === localArchiveId)) {
      const sync = normalizeLocalSyncMeta(image.sync);
      await requestToPromise(
        imageStore.put({
          ...image,
          sync: {
            ...sync,
            cloud_archive_id: mappedCloudId,
          },
        })
      );
    }

    await done;
    return nextArchive;
  } finally {
    db.close();
  }
}

export async function convertPendingCloudProjectToOfflineCache(
  localArchiveId: string,
  cloudArchiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const mappedCloudId = normalizeOptionalText(cloudArchiveId);
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, localArchiveId);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, localArchiveId, (current) => {
      if (!isLocalArchiveVisibleToOwner(current.archive, ownerContext)) throw Error("没有权限修改这个本地项目。");
      if (current.archive.local_role === "cloud-offline-cache") return { value: current.archive,
        next: current, unchanged: true };
      const timestamp = nowIso();
      const next: LocalArchive = { ...current.archive, local_role: "cloud-offline-cache",
        saf_cloud_pending_origin: undefined,
        source_cloud_archive_id: mappedCloudId || current.archive.source_cloud_archive_id,
        migration_status: "migrated", migrated_at: timestamp, migration_error: null,
        updated_at: timestamp };
      return { value: next, next: { ...current, archive: next } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(localArchiveId)
    );
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }
    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    if (resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache") {
      await done;
      return normalizedArchive;
    }
    const nextArchive: LocalArchive = {
      ...normalizedArchive,
      local_role: "cloud-offline-cache",
      saf_cloud_pending_origin: undefined,
      source_cloud_archive_id:
        mappedCloudId || normalizedArchive.source_cloud_archive_id,
      migration_status: "migrated",
      migrated_at: timestamp,
      migration_error: null,
      updated_at: timestamp,
    };
    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    return nextArchive;
  } finally {
    db.close();
  }
}

export async function updateLocalRecordFields(recordId: string, updates: {
  note?: string | null; record_time?: string | null; cycle_id?: string | null;
  remove_image_ids?: string[];
  visibility?: "public" | "private" | null;
  location?: RecordLocation | null; image_files?: File[]; image_qualities?: PhotoQuality[]; image_captured_at?: Array<string | null>;
}, ownerContext?: LocalArchiveOwnerContext | null) {
  await ensureLocalSafReadable();
  const files = updates.image_files || [];
  const removed = new Set(updates.remove_image_ids || []);
  function checkDraft(archive: LocalArchive, record: LocalRecord, images: LocalImage[]) {
    if (isPendingCloudSyncStatus(record.sync.status) || removed.size) {
      if (!ownerContext?.userId || archive.local_owner_user_id !== ownerContext.userId ||
          archive.status !== "active" || record.sync.status !== "pending-cloud-sync" || record.sync.attempt_count) {
        throw Error("待上传记录只读，请核对账号和上传状态。");
      }
      const attached = images.filter(image => image.record_id === recordId && image.archive_id === archive.id);
      for (const id of removed) {
        const image = attached.find(image => image.id === id);
        if (!image) throw Error("照片已变更，请重新打开记录。");
        const sync = normalizeLocalSyncMeta(image.sync);
        if (sync.cloud_record_id && sync.cloud_record_id !== record.sync.cloud_record_id) throw Error("照片归属不匹配。");
        // On an unsent photo the record ID identifies its parent, not a media receipt.
        assertNeverUploaded({ ...sync, cloud_record_id: null }, "upload-image");
      }
      const count = attached.length - removed.size + files.length;
      if (count > 10 || (!count && !(updates.note ?? record.note)?.trim())) throw Error("请保留文字或照片，照片最多10张。");
    }
  }
  if (files.length > 10) throw new Error("每次最多添加10张照片。");
  // Decode before the transaction. Conversion failure must not commit partial edits.
  const prepared = await Promise.all(files.map((file, index) => prepareLocalImage(file, index, updates.image_qualities?.[index])));
  const currentRecord = await getRowById<LocalRecord>(RECORD_STORE, recordId);
  if (currentRecord) {
    const cloudParent = await getRowById<LocalArchive>(ARCHIVE_STORE, currentRecord.archive_id);
    if (cloudParent && (classifyLegacySafArchive(cloudParent) !== "local-project" ||
        (cloudParent.local_role === "saved-local-copy" && cloudParent.source_cloud_archive_id)) &&
        cloudParent.local_owner_user_id) {
      const saved = await commitCloudSaf(cloudParent.local_owner_user_id, currentRecord.archive_id, (current) => {
        const record = current.records.find((row) => row.id === recordId);
        if (!record) throw Error("本地记录不存在。");
        const archive = current.archive;
        const cycleId = updates.cycle_id === undefined ? record.cycle_id || null
          : normalizeOptionalText(updates.cycle_id);
        checkDraft(archive, record, current.images);
        assertWritableCachedCloudRecord(archive, record, ownerContext);
        if (cycleId && !archive.cycles?.some((cycle) => cycle.id === cycleId)) {
          throw Error("选择的期次不属于这个本地项目。");
        }
        const timestamp = nowIso();
        const nextRecord: LocalRecord = { ...record,
          location: updates.location === undefined ? record.location : normalizeRecordLocation(updates.location),
          note: updates.note === undefined ? record.note : normalizeOptionalText(updates.note) || "",
          record_time: updates.record_time === undefined ? record.record_time
            : normalizeOptionalText(updates.record_time) || record.record_time,
          source_cloud_visibility: updates.visibility === undefined ? record.source_cloud_visibility
            : (updates.visibility === "public" || updates.visibility === "private" ? updates.visibility : null),
          cycle_id: cycleId, updated_at: timestamp };
        const checks: Array<[string, boolean]> = [
          ["note", updates.note !== undefined && nextRecord.note !== record.note],
          ["record_time", updates.record_time !== undefined && nextRecord.record_time !== record.record_time],
          ["cycle_id", updates.cycle_id !== undefined && cycleId !== (record.cycle_id || null)],
          ["visibility", updates.visibility !== undefined && nextRecord.source_cloud_visibility !== (record.source_cloud_visibility || null)],
          ["location", updates.location !== undefined && JSON.stringify(nextRecord.location || null) !== JSON.stringify(record.location || null)],
        ];
        const fields = checks.filter((item) => item[1]).map((item) => item[0]);
        if (archiveParticipatesInPendingCloudSync(archive) && !nextRecord.sync.cloud_record_id) {
          nextRecord.sync = queueCloudSyncOperation(nextRecord.sync, { cloudArchiveId: resolveIntendedCloudArchiveId(archive),
            operationKind: "create-record", timestamp, pendingFields: fields });
        } else if (archiveParticipatesInPendingCloudSync(archive) && fields.length) {
          nextRecord.sync = queueCloudSyncOperation(nextRecord.sync, { cloudArchiveId: resolveIntendedCloudArchiveId(archive),
            operationKind: "update-record", timestamp, cloudRecordId: nextRecord.sync.cloud_record_id,
            pendingFields: fields });
        }
        const order = Math.max(-1, ...current.images.filter((image) => image.record_id === recordId)
          .map((image) => image.sort_order || 0)) + 1;
        const added: LocalImage[] = prepared.map((image, index) => {
          const capturedAt = updates.image_captured_at?.[index];
          return { ...image, id: createId("local_image"), archive_id: record.archive_id,
            record_id: recordId, sort_order: order + index, created_at: timestamp,
            captured_at: capturedAt && !Number.isNaN(new Date(capturedAt).getTime())
              ? new Date(capturedAt).toISOString() : null,
            local_only: true, sync: queueCloudSyncOperation(null, {
              cloudArchiveId: resolveIntendedCloudArchiveId(archive), operationKind: "upload-image", timestamp,
              cloudRecordId: nextRecord.sync.cloud_record_id,
              dependsOnOperationId: nextRecord.sync.cloud_record_id ? null : nextRecord.sync.client_operation_id,
            }) };
        });
        const nextArchive = (added.length || isPendingCloudSyncStatus(nextRecord.sync.status))
          ? markArchivePendingPrompt({ ...archive, updated_at: timestamp }, timestamp)
          : { ...archive, updated_at: timestamp };
        return { value: nextRecord, next: { archive: nextArchive,
          records: current.records.map((row) => row.id === recordId ? nextRecord : row),
          images: [...current.images.filter(image => !removed.has(image.id)), ...added] } };
      });
      if (saved) { await refreshOptionalSafUsageHints(); return saved.value; }
    }
    const durable = await commitManagedLocalSaf(currentRecord.archive_id, (content, index) => {
      const entry = content.entries[index];
      const record = entry.records.find((row) => row.id === recordId);
      if (!record) throw Error("本地记录不存在。");
      if (isPendingCloudSyncStatus(record.sync?.status)) {
        throw Error("待上传记录只读，请先上传或安全删除。");
      }
      const cycleId = updates.cycle_id === undefined ? record.cycle_id || null
        : normalizeOptionalText(updates.cycle_id);
      if (cycleId && !entry.archive.cycles?.some((cycle) => cycle.id === cycleId)) {
        throw Error("选择的期次不属于这个本地项目。");
      }
      const timestamp = nowIso();
      const nextRecord: LocalRecord = {
        ...record,
        location: updates.location === undefined ? record.location : normalizeRecordLocation(updates.location),
        note: updates.note === undefined ? record.note : normalizeOptionalText(updates.note) || "",
        record_time: updates.record_time === undefined ? record.record_time
          : normalizeOptionalText(updates.record_time) || record.record_time,
        source_cloud_visibility: updates.visibility === undefined ? record.source_cloud_visibility
          : (updates.visibility === "public" || updates.visibility === "private" ? updates.visibility : null),
        cycle_id: cycleId, updated_at: timestamp,
      };
      const order = Math.max(-1, ...entry.images.filter((image) => image.record_id === recordId)
        .map((image) => image.sort_order || 0)) + 1;
      const added: LocalImage[] = prepared.map((image, itemIndex) => {
        const capturedAt = updates.image_captured_at?.[itemIndex];
        return { ...image, id: createId("local_image"), archive_id: record.archive_id,
          record_id: recordId, sort_order: order + itemIndex, created_at: timestamp,
          captured_at: capturedAt && !Number.isNaN(new Date(capturedAt).getTime())
            ? new Date(capturedAt).toISOString() : null,
          local_only: true, sync: localSyncMeta() };
      });
      content.entries[index] = { ...entry, archive: { ...entry.archive, updated_at: timestamp },
        records: entry.records.map((row) => row.id === recordId ? nextRecord : row),
        images: [...entry.images, ...added] };
      return nextRecord;
    });
    if (durable) { await refreshOptionalSafUsageHints(); return durable.value; }
  }
  const storedImageBlobs = await Promise.all(prepared.map(image => localImageBlobForIndexedDb(image.blob)));
  const db = await openLocalDb();
  const transaction = db.transaction([RECORD_STORE, ARCHIVE_STORE, IMAGE_STORE], "readwrite");
  const done = transactionDone(transaction);
  void done.catch(() => undefined);
  try {
    const recordStore = transaction.objectStore(RECORD_STORE);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const record = await requestToPromise<LocalRecord | undefined>(recordStore.get(recordId));
    if (!record) throw new Error("本地记录不存在。");
    const archive = await requestToPromise<LocalArchive | undefined>(archiveStore.get(record.archive_id));
    if (!archive) throw new Error("本地项目不存在。");
    const normalizedArchive = normalizeLocalArchive(archive);
    if (isPendingCloudSyncStatus(record.sync.status) || removed.size) {
      checkDraft(normalizedArchive, record, await requestToPromise<LocalImage[]>(imageStore.getAll()));
      for (const id of removed) await requestToPromise(imageStore.delete(id));
    }
    const nextCycleId = updates.cycle_id === undefined ? record.cycle_id || null : normalizeOptionalText(updates.cycle_id);
    assertWritableCachedCloudRecord(normalizedArchive, record, ownerContext);
    if (updates.cycle_id !== undefined && nextCycleId && !normalizedArchive.cycles?.some((cycle) => cycle.id === nextCycleId)) throw new Error("选择的期次不属于这个本地项目。");
    const timestamp = nowIso();
    const nextRecord: LocalRecord = {
      ...record, location: updates.location === undefined ? record.location : normalizeRecordLocation(updates.location),
      note: updates.note === undefined ? record.note : normalizeOptionalText(updates.note) || "",
      record_time: updates.record_time === undefined ? record.record_time : normalizeOptionalText(updates.record_time) || record.record_time,
      source_cloud_visibility: updates.visibility === undefined
        ? record.source_cloud_visibility
        : (updates.visibility === "public" || updates.visibility === "private" ? updates.visibility : null),
      cycle_id: nextCycleId,
      sync: normalizeLocalSyncMeta(record.sync),
      updated_at: timestamp,
    };
    const recordFieldChecks: Array<[string, boolean]> = [
      ["note", updates.note !== undefined && nextRecord.note !== record.note],
      ["record_time", updates.record_time !== undefined && nextRecord.record_time !== record.record_time],
      ["cycle_id", updates.cycle_id !== undefined && nextRecord.cycle_id !== (record.cycle_id || null)],
      ["visibility", updates.visibility !== undefined && nextRecord.source_cloud_visibility !== (record.source_cloud_visibility || null)],
      ["location", updates.location !== undefined && JSON.stringify(nextRecord.location || null) !== JSON.stringify(record.location || null)],
    ];
    const changedRecordFields = recordFieldChecks
      .filter((item) => item[1])
      .map((item) => item[0]);
    const cloudArchiveId = resolveIntendedCloudArchiveId(normalizedArchive);

    if (archiveParticipatesInPendingCloudSync(normalizedArchive) && !nextRecord.sync.cloud_record_id) {
      nextRecord.sync = queueCloudSyncOperation(nextRecord.sync, {
        cloudArchiveId: cloudArchiveId || null,
        operationKind: "create-record",
        timestamp,
        pendingFields: changedRecordFields,
      });
    } else if (archiveParticipatesInPendingCloudSync(normalizedArchive) && changedRecordFields.length > 0) {
      nextRecord.sync = queueCloudSyncOperation(nextRecord.sync, {
        cloudArchiveId: cloudArchiveId || null,
        operationKind: "update-record",
        timestamp,
        cloudRecordId: nextRecord.sync.cloud_record_id,
        pendingFields: changedRecordFields,
      });
    }
    if (prepared.length) {
      const previous = await requestToPromise<LocalImage[]>(imageStore.getAll());
      const order = Math.max(-1, ...previous.filter((image) => image.record_id === recordId).map((image) => image.sort_order || 0)) + 1;
      for (let index = 0; index < prepared.length; index++) {
        const capturedAt = updates.image_captured_at?.[index];
        await requestToPromise(imageStore.add({ ...prepared[index], blob: storedImageBlobs[index], id: createId("local_image"), archive_id: record.archive_id, record_id: recordId,
          sort_order: order + index, created_at: timestamp, captured_at: capturedAt && !Number.isNaN(new Date(capturedAt).getTime()) ? new Date(capturedAt).toISOString() : null,
          local_only: true,
          sync: archiveParticipatesInPendingCloudSync(normalizedArchive)
            ? queueCloudSyncOperation(null, {
                cloudArchiveId: cloudArchiveId || null,
                operationKind: "upload-image",
                timestamp,
                cloudRecordId: nextRecord.sync.cloud_record_id,
                dependsOnOperationId: nextRecord.sync.cloud_record_id
                  ? null
                  : nextRecord.sync.client_operation_id,
              })
            : localSyncMeta(),
        } satisfies Omit<LocalImage, "blob"> & { blob: typeof storedImageBlobs[number] }));
      }
    }
    await requestToPromise(recordStore.put(nextRecord));
    const nextArchive =
      archiveParticipatesInPendingCloudSync(normalizedArchive) &&
      (prepared.length > 0 || isPendingCloudSyncStatus(nextRecord.sync.status))
        ? markArchivePendingPrompt(
            { ...normalizedArchive, updated_at: timestamp },
            timestamp,
          )
        : { ...normalizedArchive, updated_at: timestamp };
    await requestToPromise(archiveStore.put(nextArchive));
    await done;
    await refreshLocalUsageHints();
    return nextRecord;
  } catch (error) {
    try { transaction.abort(); } catch { /* Already completed. */ }
    await done.catch(() => undefined);
    throw error;
  } finally { db.close(); }
}

export async function updateLocalRecordSyncMeta(
  recordId: string,
  syncUpdates: Partial<LocalSyncMeta>
) {
  await ensureLocalSafReadable();
  const current = await getRowById<LocalRecord>(RECORD_STORE, recordId);
  if (current) {
    const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, current.archive_id);
    if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
      const saved = await commitCloudSaf(cloud.local_owner_user_id, current.archive_id, (state) => {
        const record = state.records.find((row) => row.id === recordId);
        if (!record) throw Error("本地记录不存在。");
        const next = { ...record, sync: normalizeLocalSyncMeta({ ...record.sync, ...syncUpdates }),
          updated_at: nowIso() };
        return { value: next, next: { ...state,
          records: state.records.map((row) => row.id === recordId ? next : row) } };
      });
      if (saved) return saved.value;
    }
    const durable = await commitManagedLocalSaf(current.archive_id, (content, index) => {
      const entry = content.entries[index];
      const record = entry.records.find((row) => row.id === recordId);
      if (!record) throw Error("本地记录不存在。");
      const next: LocalRecord = { ...record,
        sync: normalizeLocalSyncMeta({ ...record.sync, ...syncUpdates }), updated_at: nowIso() };
      content.entries[index] = { ...entry,
        records: entry.records.map((row) => row.id === recordId ? next : row) };
      return next;
    });
    if (durable) return durable.value;
  }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction([RECORD_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const record = await requestToPromise<LocalRecord | undefined>(
      recordStore.get(recordId)
    );

    if (!record) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地记录不存在。");
    }

    const archive = await requestToPromise<LocalArchive | undefined>(
      transaction.objectStore(ARCHIVE_STORE).get(record.archive_id)
    );
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const nextRecord: LocalRecord = {
      ...record,
      sync: normalizeLocalSyncMeta({ ...record.sync, ...syncUpdates }),
      updated_at: nowIso(),
    };

    await requestToPromise(recordStore.put(nextRecord));
    await done;
    return nextRecord;
  } finally {
    db.close();
  }
}

export async function updateLocalImageSyncMeta(
  imageId: string,
  syncUpdates: Partial<LocalSyncMeta>
) {
  await ensureLocalSafReadable();
  const current = await getRowById<LocalImage>(IMAGE_STORE, imageId);
  if (current) {
    const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, current.archive_id);
    if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
      const saved = await commitCloudSaf(cloud.local_owner_user_id, current.archive_id, (state) => {
        const image = state.images.find((row) => row.id === imageId);
        if (!image) throw Error("本地图片缓存不存在。");
        const next = { ...image, sync: normalizeLocalSyncMeta({ ...image.sync, ...syncUpdates }) };
        return { value: next, next: { ...state,
          images: state.images.map((row) => row.id === imageId ? next : row) } };
      });
      if (saved) return saved.value;
    }
    const durable = await commitManagedLocalSaf(current.archive_id, (content, index) => {
      const entry = content.entries[index];
      const image = entry.images.find((row) => row.id === imageId);
      if (!image) throw Error("本地图片缓存不存在。");
      const next: LocalImage = { ...image, sync: normalizeLocalSyncMeta({ ...image.sync, ...syncUpdates }) };
      content.entries[index] = { ...entry, images: entry.images.map((row) => row.id === imageId ? next : row) };
      return next;
    });
    if (durable) return durable.value;
  }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction([IMAGE_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const image = await requestToPromise<LocalImage | undefined>(
      imageStore.get(imageId)
    );

    if (!image) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地图片缓存不存在。");
    }

    const archive = await requestToPromise<LocalArchive | undefined>(
      transaction.objectStore(ARCHIVE_STORE).get(image.archive_id)
    );
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const nextImage: LocalImage = {
      ...image,
      sync: normalizeLocalSyncMeta({ ...image.sync, ...syncUpdates }),
    };

    await requestToPromise(imageStore.put(nextImage));
    await done;
    return nextImage;
  } finally {
    db.close();
  }
}

export async function updateLocalRecordCloudSyncOperation(
  recordId: string,
  operationId: string,
  update: LocalCloudSyncOperationUpdate
) {
  const currentRecord = await getRowById<LocalRecord>(RECORD_STORE, recordId);
  const cloud = currentRecord && await getRowById<LocalArchive>(ARCHIVE_STORE, currentRecord.archive_id);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, cloud.id, (state) => {
      const record = state.records.find((row) => row.id === recordId);
      if (!record) throw Error("本地记录不存在。");
      const timestamp = nowIso();
      const next = { ...record, sync: applyCloudSyncOperationUpdate(
        record.sync, operationId, update, timestamp), updated_at: timestamp };
      return { value: next, next: { ...state,
        records: state.records.map((row) => row.id === recordId ? next : row) } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction([RECORD_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const record = await requestToPromise<LocalRecord | undefined>(
      recordStore.get(recordId)
    );

    if (!record) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地记录不存在。");
    }

    const archive = await requestToPromise<LocalArchive | undefined>(
      transaction.objectStore(ARCHIVE_STORE).get(record.archive_id)
    );
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const nextRecord: LocalRecord = {
      ...record,
      sync: applyCloudSyncOperationUpdate(
        record.sync,
        operationId,
        update,
        timestamp
      ),
      updated_at: timestamp,
    };
    await requestToPromise(recordStore.put(nextRecord));
    await done;
    return nextRecord;
  } finally {
    db.close();
  }
}

export async function updateLocalImageCloudSyncOperation(
  imageId: string,
  operationId: string,
  update: LocalCloudSyncOperationUpdate
) {
  const currentImage = await getRowById<LocalImage>(IMAGE_STORE, imageId);
  const cloud = currentImage && await getRowById<LocalArchive>(ARCHIVE_STORE, currentImage.archive_id);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, cloud.id, (state) => {
      const image = state.images.find((row) => row.id === imageId);
      if (!image) throw Error("本地图片缓存不存在。");
      const next = { ...image, sync: applyCloudSyncOperationUpdate(
        image.sync, operationId, update, nowIso()) };
      return { value: next, next: { ...state,
        images: state.images.map((row) => row.id === imageId ? next : row) } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction([IMAGE_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const image = await requestToPromise<LocalImage | undefined>(
      imageStore.get(imageId)
    );

    if (!image) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地图片缓存不存在。");
    }

    const archive = await requestToPromise<LocalArchive | undefined>(
      transaction.objectStore(ARCHIVE_STORE).get(image.archive_id)
    );
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const nextImage: LocalImage = {
      ...image,
      sync: applyCloudSyncOperationUpdate(
        image.sync,
        operationId,
        update,
        timestamp
      ),
    };
    await requestToPromise(imageStore.put(nextImage));
    await done;
    return nextImage;
  } finally {
    db.close();
  }
}

export async function clearPendingCloudSyncPromptIfComplete(
  archiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, archiveId, (current) => {
      if (!isLocalArchiveVisibleToOwner(current.archive, ownerContext) ||
          current.archive.local_role === "cloud-offline-cache" &&
          !archiveParticipatesInPendingCloudSync(current.archive)) {
        throw Error("没有权限修改这个本地项目。");
      }
      if (localArchiveHasPendingCloudWork(current.archive, current.records, current.images)) {
        return { value: false, next: current, unchanged: true };
      }
      const archive = { ...current.archive, pending_sync_prompt_mode: null,
        pending_sync_first_detected_at: null, pending_sync_deferred_at: null };
      return { value: true, next: { ...current, archive } };
    });
    if (saved) return saved.value;
  }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    await abortIfCloudOfflineCacheWrite(transaction, normalizedArchive, done);

    const [records, images] = await Promise.all([
      requestToPromise<LocalRecord[]>(
        transaction.objectStore(RECORD_STORE).getAll()
      ),
      requestToPromise<LocalImage[]>(
        transaction.objectStore(IMAGE_STORE).getAll()
      ),
    ]);
    const hasPending =
      isPendingCloudSyncStatus(normalizedArchive.sync.status) ||
      records.some(
        (record) =>
          record.archive_id === archiveId &&
          isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)
      ) ||
      images.some(
        (image) =>
          image.archive_id === archiveId &&
          isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)
      );

    if (hasPending) {
      await done;
      return false;
    }

    await requestToPromise(
      archiveStore.put({
        ...normalizedArchive,
        pending_sync_prompt_mode: null,
        pending_sync_first_detected_at: null,
        pending_sync_deferred_at: null,
      } satisfies LocalArchive)
    );
    await done;
    return true;
  } finally {
    db.close();
  }
}

export async function completeLocalArchiveCloudTransfer(
  archiveId: string,
  cloudArchiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  if (isAndroidSafAvailable() && (await getLocalSafDirectory()).available) {
    const state = await readSafCommitted(createNativeSafStorage());
    const entry = state?.source.entries.find((row) => row.id === archiveId && row.kind === "local-project");
    if (entry) {
      const transfer = entry.archive.local_cloud_transfer;
      if (transfer?.stage !== "complete" || transfer.targetCloudArchiveId !== cloudArchiveId) {
        throw Error("SAF transfer completion has not been durably committed.");
      }
      await mirrorCommittedLocalSaf(state!);
      await refreshLocalUsageHints();
      return;
    }
  }
  const [records, images] = await Promise.all([
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限移除这个本地项目。");
    }
    await abortIfCloudOfflineCacheWrite(transaction, normalizedArchive, done);

    for (const image of images.filter((item) => item.archive_id === archiveId)) {
      await requestToPromise(
        imageStore.put({
          ...image,
          sync: normalizeLocalSyncMeta({
            ...image.sync,
            status: "synced",
            cloud_archive_id: cloudArchiveId,
            last_sync_at: timestamp,
          }),
        } satisfies LocalImage)
      );
    }

    for (const record of records.filter((item) => item.archive_id === archiveId)) {
      await requestToPromise(recordStore.delete(record.id));
    }

    await requestToPromise(archiveStore.delete(archiveId));
    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

export async function markUnownedLocalArchivesForOwner(ownerContext: {
  userId: string;
  email?: string | null;
}) {
  const userId = normalizeOptionalText(ownerContext.userId);
  if (!userId) throw new Error("请先登录后再标记本地项目归属");

  const db = await openLocalDb();
  const timestamp = nowIso();
  let markedCount = 0;

  try {
    const transaction = db.transaction([ARCHIVE_STORE, TAXONOMY_STORE], "readwrite");
    const done = transactionDone(transaction);
    const cursorRequest = transaction.objectStore(ARCHIVE_STORE).openCursor();

    await new Promise<void>((resolve, reject) => {
      cursorRequest.onerror = () =>
        reject(cursorRequest.error || new Error("无法读取本地项目"));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }

        const archive = normalizeLocalArchive(cursor.value as LocalArchive);
        if (!archive.saf_local_space_id && !archive.local_owner_user_id &&
            isUserLocalArchive(archive) && classifyLegacySafArchive(archive) === "local-project") {
          markedCount += 1;
          const updateRequest = cursor.update({
            ...archive,
            local_owner_user_id: userId,
            local_owner_email: normalizeOptionalText(ownerContext.email),
            local_owner_marked_at: timestamp,
          } satisfies LocalArchive);
          updateRequest.onerror = () =>
            reject(updateRequest.error || new Error("标记本地项目失败"));
          updateRequest.onsuccess = () => cursor.continue();
          return;
        }

        cursor.continue();
      };
    });

    const taxonomyCursorRequest = transaction.objectStore(TAXONOMY_STORE).openCursor();
    await new Promise<void>((resolve, reject) => {
      taxonomyCursorRequest.onerror = () =>
        reject(taxonomyCursorRequest.error || new Error("无法读取本地分类"));
      taxonomyCursorRequest.onsuccess = () => {
        const cursor = taxonomyCursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }

        const item = normalizeLocalTaxonomyItem(cursor.value as LocalTaxonomyItem);
        if (!item.saf_local_space_id && !item.local_owner_user_id) {
          const updateRequest = cursor.update({
            ...item,
            local_owner_user_id: userId,
            local_owner_email: normalizeOptionalText(ownerContext.email),
            updated_at: timestamp,
          } satisfies LocalTaxonomyItem);
          updateRequest.onerror = () =>
            reject(updateRequest.error || new Error("标记本地分类失败"));
          updateRequest.onsuccess = () => cursor.continue();
          return;
        }

        cursor.continue();
      };
    });

    await done;
    return markedCount;
  } finally {
    db.close();
  }
}

export async function markLocalArchiveForOwner(
  archiveId: string,
  ownerContext: {
    userId: string;
    email?: string | null;
  }
) {
  const userId = normalizeOptionalText(ownerContext.userId);
  if (!userId) throw new Error("请先登录后再标记本地项目归属");

  const db = await openLocalDb();
  const timestamp = nowIso();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (classifyLegacySafArchive(normalizedArchive) !== "local-project") {
      transaction.abort();
      await done.catch(() => undefined);
      throw Error("Cloud pending ownership cannot be inferred from a later login.");
    }
    if (normalizedArchive.saf_local_space_id) {
      transaction.abort();
      await done.catch(() => undefined);
      throw Error("This SAF local project belongs to the connected LifeSpace directory, not a cloud account.");
    }
    await abortIfCloudOfflineCacheWrite(transaction, normalizedArchive, done);
    if (
      normalizedArchive.local_owner_user_id &&
      normalizedArchive.local_owner_user_id !== userId
    ) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个本地项目已归属其他账号。");
    }

    await requestToPromise(
      archiveStore.put({
        ...normalizedArchive,
        local_owner_user_id: userId,
        local_owner_email: normalizeOptionalText(ownerContext.email),
        local_owner_marked_at: normalizedArchive.local_owner_marked_at || timestamp,
        updated_at: timestamp,
      } satisfies LocalArchive)
    );

    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

export async function createLocalArchive(input: {
  title: string;
  category: ArchiveCategory;
  subcategory?: string | null;
  group_name?: string | null;
  intended_cloud_sub_tag_id?: string | null;
  intended_cloud_group_tag_id?: string | null;
  plant_id?: string | null;
  plant_slug?: string | null;
  system_name?: string | null;
  species_name?: string | null;
  source?: string | null;
  planting_region?: PlantingRegion | null;
  local_owner_user_id?: string | null;
  local_owner_email?: string | null;
  local_owner_marked_at?: string | null;
  note?: string | null;
  archive_summary?: string | null;
  cycle_enabled?: boolean;
  next_cycle_name?: string | null;
  sync_destination?: "local-only" | "pending-cloud";
  migration_visibility?: "private" | "public" | null;
}) {
  const timestamp = nowIso();
  const category = normalizeLocalArchiveCategory(input.category);
  if (category === "plant" && !normalizePlantingRegion(input.planting_region)) {
    throw new Error("请填写项目种植地区 / Enter the planting region.");
  }
  const ownerUserId = normalizeOptionalText(input.local_owner_user_id);
  const wantsPendingCloud =
    input.sync_destination === "pending-cloud" && Boolean(ownerUserId);
  const createArchiveOperationId = wantsPendingCloud ? createOperationId() : null;
  const archive: LocalArchive = {
    id: createId("local_archive"),
    local_role: "local-project",
    ...(wantsPendingCloud ? { saf_cloud_pending_origin: "create-archive" as const } : {}),
    title: input.title.trim(),
    category,
    main_category: category,
    subcategory: normalizeOptionalText(input.subcategory),
    group_name: normalizeOptionalText(input.group_name),
    intended_cloud_sub_tag_id: wantsPendingCloud ? normalizeOptionalText(input.intended_cloud_sub_tag_id) : null,
    intended_cloud_group_tag_id: wantsPendingCloud ? normalizeOptionalText(input.intended_cloud_group_tag_id) : null,
    plant_id: normalizeOptionalText(input.plant_id),
    plant_slug: normalizeOptionalText(input.plant_slug),
    system_name: normalizeOptionalText(input.system_name),
    species_name: normalizeOptionalText(input.species_name),
    source: normalizeOptionalText(input.source),
    planting_region: normalizePlantingRegion(input.planting_region),
    local_owner_user_id: ownerUserId,
    local_owner_email: normalizeOptionalText(input.local_owner_email),
    local_owner_marked_at: normalizeOptionalText(input.local_owner_marked_at),
    migration_status: wantsPendingCloud ? "migrating" : null,
    migration_cloud_archive_id: createArchiveOperationId,
    migration_started_at: wantsPendingCloud ? timestamp : null,
    migration_error: null,
    migration_visibility: wantsPendingCloud
      ? input.migration_visibility || "public"
      : null,
    migrated_at: null,
    note: normalizeOptionalText(input.note),
    archive_summary: normalizeOptionalText(input.archive_summary),
    cycle_enabled: Boolean(input.cycle_enabled),
    next_cycle_name: normalizeOptionalText(input.next_cycle_name)?.slice(0, 80) || null,
    cycles: [],
    status: "active",
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: wantsPendingCloud
      ? localSyncMeta({
          status: "pending-cloud-sync",
          cloud_archive_id: createArchiveOperationId,
          client_operation_id: createArchiveOperationId,
          operation_kind: "create-archive",
          queued_at: timestamp,
        })
      : localSyncMeta(),
  };
  const storedArchive = wantsPendingCloud
    ? markArchivePendingPrompt(archive, timestamp)
    : archive;
  if (!wantsPendingCloud && isAndroidSafAvailable()) {
    // This explicit local-project creation may request SAF authorization.
    await migrateLegacyLocalProjectsIfNeeded(true);
    const state = await connectedLocalSafState(true);
    if (!state) throw Error("Select a LifeSpace data folder before creating a local project.");
    const oldRow = await getRowById<LocalArchive>(ARCHIVE_STORE, storedArchive.id);
    if (oldRow || state.source.entries.some((entry) => entry.id === storedArchive.id)) {
      throw Error("Local project ID already exists; no data was changed.");
    }
    const entry = { id: storedArchive.id, kind: "local-project" as const,
      partition: "local" as const,
      archive: { ...storedArchive, saf_local_space_id: state.manifest.localSpaceId },
      records: [], images: [] };
    const storage = createNativeSafStorage();
    await commitSafContent(storage, { ...state.source, entries: [...state.source.entries, entry] },
      state.commit.revision);
    const committed = await readSafCommitted(storage);
    if (!committed?.source.entries.some((row) => row.id === entry.id)) {
      throw Error("SAF project creation was not durably committed.");
    }
    try { await mirrorCommittedLocalSaf(committed); }
    catch (error) { console.error("SAF project committed; business mirror will rebuild on next read:", error); }
    await refreshOptionalSafUsageHints();
    return entry.archive;
  }
  if (wantsPendingCloud && await createCloudSafArchive(storedArchive)) {
    await refreshOptionalSafUsageHints();
    return storedArchive;
  }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    await requestToPromise(transaction.objectStore(ARCHIVE_STORE).add(storedArchive));
    await done;
    await refreshLocalUsageHints();
    return storedArchive;
  } finally {
    db.close();
  }
}

export async function getLocalArchiveDetail(
  archiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null,
  skipGlobalSafMirror = false
) {
  const result = await resolveLocalArchiveDetail(archiveId, ownerContext, skipGlobalSafMirror);
  return result.detail;
}

export async function resolveLocalArchiveDetail(
  archiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null,
  skipGlobalSafMirror = false
) {
  const safConnected = ownerContext?.snapshotOnly ? false : await ensureLocalSafReadable(skipGlobalSafMirror);
  const [archive, records, images] = await Promise.all([
    getRowById<LocalArchive>(ARCHIVE_STORE, archiveId, ownerContext?.snapshotOnly),
    getAllRows<LocalRecord>(RECORD_STORE, ownerContext?.snapshotOnly),
    getAllRows<LocalImage>(IMAGE_STORE, ownerContext?.snapshotOnly),
  ]);

  if (!archive) return { status: "not-found" as const, detail: null };
  if (archive.saf_local_space_id && !safConnected && !isOwnerCloudSnapshot(archive, ownerContext)) {
    throw Error("Reconnect your LifeSpace data folder to read this project.");
  }
  const normalizedArchive = normalizeLocalArchive(archive);
  if (normalizedArchive.trashed_at) return { status: "not-found" as const, detail: null };
  if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
    return { status: "forbidden" as const, detail: null };
  }

  const imageMap = new Map<string, LocalImage[]>();
  images
    .filter((image) => image.archive_id === archiveId)
    .forEach((image) => {
      const list = imageMap.get(image.record_id) || [];
      list.push({ ...image, sync: normalizeLocalSyncMeta(image.sync) });
      imageMap.set(image.record_id, list);
    });

  const detailRecords = getVisibleLocalRecordsForArchive(normalizedArchive, records)
    .sort(
      (a, b) =>
        new Date(b.record_time || b.created_at).getTime() -
        new Date(a.record_time || a.created_at).getTime()
    )
    .map((record) => ({
      ...record,
      sync: normalizeLocalSyncMeta(record.sync),
      images: (imageMap.get(record.id) || []).sort(
        (a, b) => a.sort_order - b.sort_order
      ),
    }));

  return {
    status: "ready" as const,
    detail: { archive: normalizedArchive, records: detailRecords } satisfies LocalArchiveDetail,
  };
}

export async function getLocalArchiveByCloudSource(
  cloudArchiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const sourceId = normalizeOptionalText(cloudArchiveId);
  if (!sourceId) return null;

  await ensureCloudSafReadable(ownerContext);

  const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE);
  return (
    archives
      .map(normalizeLocalArchive)
      .find(
        (archive) =>
          archive.source_cloud_archive_id === sourceId &&
          resolveLocalArchiveRole(archive) !== "cloud-offline-cache" &&
          isLocalArchiveVisibleToOwner(archive, ownerContext)
      ) || null
  );
}

/** Commit a downloaded cloud project as an independent local SAF copy.
 * The caller supplies complete media bytes; IDB changes only after the
 * immutable SAF commit marker has been read back and validated.
 */
export async function commitCloudArchiveSafCopy(input: {
  archive: LocalArchive;
  records: LocalRecord[];
  images: LocalImage[];
}) {
  if (!isAndroidSafAvailable()) throw Error("Android SAF storage is required for this copy.");
  const sourceId = normalizeOptionalText(input.archive.source_cloud_archive_id);
  if (!sourceId || input.archive.local_role !== "local-project" ||
      !input.archive.source_cloud_saved_at ||
      input.archive.sync.status !== "local-only") {
    throw Error("Invalid independent cloud copy identity.");
  }
  const state = await connectedLocalSafState(true);
  if (!state) throw Error("Connect the LifeSpace data folder before saving.");
  const existing = state.source.entries.find((entry) =>
    entry.kind === "local-project" && entry.partition === "local" &&
    entry.archive.source_cloud_archive_id === sourceId);
  if (existing) return { archive: existing.archive, alreadySaved: true };
  if (state.source.entries.some((entry) => entry.id === input.archive.id) ||
      (await getRowById<LocalArchive>(ARCHIVE_STORE, input.archive.id))) {
    throw Error("Local project ID conflict; no copy was saved.");
  }
  const recordIds = new Set(input.records.map((record) => record.id));
  if (recordIds.size !== input.records.length ||
      input.records.some((record) => record.archive_id !== input.archive.id) ||
      new Set(input.images.map((image) => image.id)).size !== input.images.length ||
      input.images.some((image) => image.archive_id !== input.archive.id ||
        !recordIds.has(image.record_id) || !image.blob || image.blob.size <= 0)) {
    throw Error("Cloud copy record or media verification failed.");
  }
  const archive = { ...input.archive, saf_local_space_id: state.manifest.localSpaceId };
  const entry = { id: archive.id, kind: "local-project" as const,
    partition: "local" as const, archive, records: input.records, images: input.images };
  const storage = createNativeSafStorage();
  await commitSafContent(storage,
    { ...state.source, entries: [...state.source.entries, entry] }, state.commit.revision);
  const committed = await readSafCommitted(storage);
  if (!committed || committed.commit.revision === state.commit.revision ||
      !committed.source.entries.some((row) => row.id === entry.id &&
        row.records.length === entry.records.length && row.images.length === entry.images.length)) {
    throw Error("Cloud copy SAF commit could not be verified.");
  }
  try { await mirrorCommittedLocalSaf(committed); }
  catch (error) { console.error("SAF copy committed; mirror will rebuild on next read:", error); }
  return { archive, alreadySaved: false };
}

export async function getCloudOfflineCacheByCloudSource(
  cloudArchiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const sourceId = normalizeOptionalText(cloudArchiveId);
  if (!sourceId || isConfirmedCloudSourceMissing(ownerContext?.userId, sourceId)) return null;

  if (!ownerContext?.snapshotOnly) await ensureCloudSafReadable(ownerContext);

  const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE, ownerContext?.snapshotOnly);
  return (
    archives
      .map(normalizeLocalArchive)
      .find(
        (archive) =>
          archive.source_cloud_archive_id === sourceId &&
          archive.trashed_at == null &&
          resolveLocalArchiveRole(archive) === "cloud-offline-cache" &&
          isLocalArchiveVisibleToOwner(archive, ownerContext)
      ) || null
  );
}


export async function setCloudOfflineCacheTrashed(
  cloudArchiveId: string,
  trashed: boolean,
  ownerContext: LocalArchiveOwnerContext,
) {
  const sourceId = normalizeOptionalText(cloudArchiveId);
  const ownerUserId = normalizeOptionalText(ownerContext.userId);
  if (!sourceId || !ownerUserId || ownerContext.snapshotOnly) return false;

  await ensureCloudSafReadable(ownerContext);
  const archives = await getAllRows<LocalArchive>(ARCHIVE_STORE);
  const cache = archives.map(normalizeLocalArchive).find((archive) =>
    archive.source_cloud_archive_id === sourceId &&
    resolveLocalArchiveRole(archive) === "cloud-offline-cache" &&
    archive.local_owner_user_id === ownerUserId &&
    isLocalArchiveVisibleToOwner(archive, ownerContext)
  );
  if (!cache) return false;

  const updatedAt = nowIso();
  const trashedAt = trashed ? updatedAt : null;
  const committed = await commitCloudSaf(ownerUserId, cache.id, (current) => {
    const currentArchive = normalizeLocalArchive(current.archive);
    if (resolveLocalArchiveRole(currentArchive) !== "cloud-offline-cache" ||
        currentArchive.source_cloud_archive_id !== sourceId ||
        currentArchive.local_owner_user_id !== ownerUserId) {
      throw Error("Cloud offline cache owner or source changed during trash reconciliation.");
    }
    if (Boolean(currentArchive.trashed_at) === trashed) {
      return { value: true, next: current, unchanged: true };
    }
    const nextArchive = { ...currentArchive, trashed_at: trashedAt, updated_at: updatedAt };
    return {
      value: true,
      next: { ...current, archive: nextArchive },
      baselineArchive: nextArchive,
    };
  }, true);
  if (committed) return committed.value;

  const existing = await getRowById<LocalArchive>(ARCHIVE_STORE, cache.id);
  if (!existing) return false;
  const normalized = normalizeLocalArchive(existing);
  if (resolveLocalArchiveRole(normalized) !== "cloud-offline-cache" ||
      normalized.source_cloud_archive_id !== sourceId ||
      normalized.local_owner_user_id !== ownerUserId) {
    throw Error("Cloud offline cache owner or source changed before local trash update.");
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(ARCHIVE_STORE).put({ ...existing, trashed_at: trashedAt, updated_at: updatedAt });
    await done;
  } finally {
    db.close();
  }
  return true;
}

async function deleteCloudOfflineCacheRows(
  cache: LocalArchive,
  records: LocalRecord[],
  images: LocalImage[]
) {
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    for (const record of records.filter((item) => item.archive_id === cache.id)) {
      await requestToPromise(recordStore.delete(record.id));
    }
    for (const image of images.filter((item) => item.archive_id === cache.id)) {
      await requestToPromise(imageStore.delete(image.id));
    }
    await requestToPromise(archiveStore.delete(cache.id));
    await done;
  } finally {
    db.close();
  }
}


export async function clearCloudOfflineCachesForOwner(
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const ownerUserId = getOwnerUserId(ownerContext);
  if (!ownerUserId) return { removed: 0 };
  mirroredCloudHeads.delete(ownerUserId);

  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const caches = archives
    .map(normalizeLocalArchive)
    .filter(
      (archive) =>
        resolveLocalArchiveRole(archive) === "cloud-offline-cache" &&
        isLocalArchiveVisibleToOwner(archive, ownerContext)
    );
  for (const cache of caches) {
    if (cache.saf_local_space_id) {
      await deleteCloudOfflineCacheRows(cache, records, images);
      continue;
    }
    const archiveRecords = records.filter((item) => item.archive_id === cache.id);
    const pendingRecords = archiveRecords.filter((record) =>
      isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)
    );
    const pendingRecordIds = new Set(pendingRecords.map((record) => record.id));
    const archiveImages = images.filter((item) => item.archive_id === cache.id);
    const pendingImages = archiveImages.filter(
      (image) =>
        isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status) ||
        pendingRecordIds.has(image.record_id)
    );
    const keepUserCreated =
      pendingRecords.length > 0 ||
      pendingImages.length > 0 ||
      isPendingCloudSyncStatus(cache.sync.status) ||
      isPendingCloudCreateArchive(cache);
    if (keepUserCreated) {
      await stripSyncedCloudOfflineCacheRows(
        cache,
        archiveRecords,
        archiveImages,
        pendingRecordIds
      );
      continue;
    }
    await deleteCloudOfflineCacheRows(cache, records, images);
  }
  // Logout discards the account's runtime mirror, including pending projects.
  // The immutable cloud/<accountKey> partition and pending media remain intact.
  for (const row of archives.filter((archive) => archive.saf_local_space_id &&
      archive.local_owner_user_id === ownerUserId &&
      classifyLegacySafArchive(archive) !== "local-project" &&
      !caches.some((cache) => cache.id === archive.id))) {
    await deleteCloudOfflineCacheRows(row, records, images);
  }
  return { removed: caches.length };
}

async function stripSyncedCloudOfflineCacheRows(
  cache: LocalArchive,
  archiveRecords: LocalRecord[],
  archiveImages: LocalImage[],
  pendingRecordIds: Set<string>
) {
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const pendingImageParents = new Set(archiveImages.filter((image) =>
      isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)).map((image) => image.record_id));
    for (const record of archiveRecords) {
      if (!isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status) &&
          !pendingImageParents.has(record.id)) {
        await requestToPromise(recordStore.delete(record.id));
      }
    }
    for (const image of archiveImages) {
      if (
        !isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status) &&
        !pendingRecordIds.has(image.record_id)
      ) {
        await requestToPromise(imageStore.delete(image.id));
      }
    }
    await requestToPromise(
      archiveStore.put({
        ...cache,
        updated_at: nowIso(),
      } satisfies LocalArchive)
    );
    await done;
  } finally {
    db.close();
  }
}

async function removeAbandonedCloudArchiveLocalImportRows(
  cloudArchiveId: string
) {
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const archiveIds = new Set(archives.map((archive) => archive.id));
  const abandonedRecords = records.filter(
    (record) =>
      !archiveIds.has(record.archive_id) &&
      normalizeOptionalText(record.sync?.cloud_archive_id) === cloudArchiveId
  );
  const abandonedImages = images.filter(
    (image) =>
      !archiveIds.has(image.archive_id) &&
      normalizeOptionalText(image.sync?.cloud_archive_id) === cloudArchiveId
  );

  if (abandonedRecords.length === 0 && abandonedImages.length === 0) return;

  const db = await openLocalDb();
  try {
    const transaction = db.transaction([RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);

    for (const record of abandonedRecords) {
      await requestToPromise(recordStore.delete(record.id));
    }
    for (const image of abandonedImages) {
      await requestToPromise(imageStore.delete(image.id));
    }

    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

export async function beginCloudArchiveLocalImport(input: {
  cloud_archive_id: string;
  cycles: CloudArchiveLocalCycleInput[];
  owner_context: LocalArchiveOwnerContext;
}): Promise<CloudArchiveLocalImportSession> {
  const cloudArchiveId = normalizeOptionalText(input.cloud_archive_id);
  const ownerUserId = getOwnerUserId(input.owner_context);
  if (!cloudArchiveId || !ownerUserId) {
    throw new Error("请先登录，再将云端项目保存到本机。");
  }

  await removeAbandonedCloudArchiveLocalImportRows(cloudArchiveId);
  await preparePendingCloudSyncQueue(input.owner_context);
  const previous = await getLocalArchiveByCloudSource(
    cloudArchiveId,
    input.owner_context
  );
  if (previous) {
    const pending = (await listPendingCloudSyncSummaries(input.owner_context))
      .find((summary) => summary.local_archive_id === previous.id);
    if (pending) {
      throw new Error(
        "本机副本还有待上传内容，不能用云端快照覆盖。请先处理待上传内容。"
      );
    }
  }
  const stagingArchiveId = createId("local_archive");
  const timestamp = nowIso();
  const cloudCycleIdMap: Record<string, string> = {};
  const cycles = input.cycles
    .map((cycle) => {
      const cloudCycleId = normalizeOptionalText(cycle.cloud_cycle_id);
      const cycleNo = Number(cycle.cycle_no);
      if (!cloudCycleId || !Number.isInteger(cycleNo) || cycleNo <= 0) {
        return null;
      }

      const localCycleId = createId("local_cycle");
      cloudCycleIdMap[cloudCycleId] = localCycleId;
      return normalizeLocalArchiveCycle(
        {
          id: localCycleId,
          archive_id: stagingArchiveId,
          cycle_no: cycleNo,
          display_name: normalizeOptionalText(cycle.display_name),
          status: cycle.status === "ended" ? "ended" : "active",
          started_at: cycle.started_at,
          ended_at: cycle.status === "ended" ? cycle.ended_at || null : null,
          created_at: cycle.created_at || cycle.started_at,
          updated_at: cycle.updated_at || cycle.created_at || cycle.started_at,
        },
        stagingArchiveId
      );
    })
    .filter((cycle): cycle is LocalArchiveCycle => Boolean(cycle))
    .sort((a, b) => a.cycle_no - b.cycle_no);

  return {
    staging_archive_id: stagingArchiveId,
    cloud_archive_id: cloudArchiveId,
    previous_local_archive_id: previous?.id || null,
    started_at: timestamp,
    cycles,
    cloud_cycle_id_map: cloudCycleIdMap,
  };
}

export async function stageCloudArchiveLocalRecord(input: {
  location?: RecordLocation | null;
  session: CloudArchiveLocalImportSession;
  cloud_record_id: string;
  cloud_cycle_id?: string | null;
  note?: string | null;
  record_time: string;
  created_at?: string | null;
  updated_at?: string | null;
  visibility?: string | null;
  status_tag?: string | null;
  behavior_tags?: string[];
}) {
  const cloudRecordId = normalizeOptionalText(input.cloud_record_id);
  if (!cloudRecordId) throw new Error("云端记录编号无效。");

  const timestamp = nowIso();
  const record: LocalRecord = {
    id: createId("local_record"),
    archive_id: input.session.staging_archive_id,
    location: normalizeRecordLocation(input.location),
    cycle_id: input.cloud_cycle_id
      ? input.session.cloud_cycle_id_map[input.cloud_cycle_id] || null
      : null,
    note: normalizeOptionalText(input.note) || "",
    record_time: normalizeOptionalText(input.record_time) || timestamp,
    created_at: normalizeOptionalText(input.created_at) || timestamp,
    updated_at: normalizeOptionalText(input.updated_at) || timestamp,
    source_cloud_visibility: normalizeOptionalText(input.visibility),
    source_cloud_status_tag: normalizeOptionalText(input.status_tag),
    source_cloud_behavior_tags: Array.from(
      new Set(
        (input.behavior_tags || [])
          .map((tag) => normalizeOptionalText(tag))
          .filter((tag): tag is string => Boolean(tag))
      )
    ),
    local_only: true,
    sync: localSyncMeta({
      status: "local-only",
      cloud_archive_id: input.session.cloud_archive_id,
      cloud_record_id: cloudRecordId,
      last_sync_at: input.session.started_at,
    }),
  };

  const db = await openLocalDb();
  try {
    const transaction = db.transaction(RECORD_STORE, "readwrite");
    const done = transactionDone(transaction);
    await requestToPromise(transaction.objectStore(RECORD_STORE).add(record));
    await done;
    return record;
  } finally {
    db.close();
  }
}

export async function stageCloudArchiveLocalImage(input: {
  session: CloudArchiveLocalImportSession;
  local_record_id: string;
  cloud_record_id: string;
  cloud_media_id: string;
  blob: Blob;
  mime_type?: string | null;
  name?: string | null;
  original_size?: number | null;
  width?: number | null;
  height?: number | null;
  captured_at?: string | null;
  sort_order?: number | null;
  created_at?: string | null;
  cloud_media_url?: string | null;
}) {
  const cloudMediaId = normalizeOptionalText(input.cloud_media_id);
  if (!cloudMediaId || !(input.blob instanceof Blob) || input.blob.size <= 0) {
    throw new Error("云端图片内容无效。");
  }

  const timestamp = nowIso();
  const image: LocalImage = {
    id: createId("local_image"),
    archive_id: input.session.staging_archive_id,
    record_id: input.local_record_id,
    blob: input.blob,
    mime_type:
      normalizeOptionalText(input.mime_type) ||
      normalizeOptionalText(input.blob.type) ||
      "image/jpeg",
    name: normalizeOptionalText(input.name) || `${cloudMediaId}.jpg`,
    original_size: Math.max(
      Number(input.original_size || 0),
      input.blob.size
    ),
    cached_size: input.blob.size,
    width: Number.isFinite(Number(input.width)) ? Number(input.width) : null,
    height: Number.isFinite(Number(input.height)) ? Number(input.height) : null,
    captured_at: normalizeOptionalText(input.captured_at),
    sort_order: Number.isFinite(Number(input.sort_order))
      ? Number(input.sort_order)
      : 0,
    created_at: normalizeOptionalText(input.created_at) || timestamp,
    local_only: true,
    sync: localSyncMeta({
      status: "local-only",
      cloud_archive_id: input.session.cloud_archive_id,
      cloud_record_id: normalizeOptionalText(input.cloud_record_id),
      cloud_media_id: cloudMediaId,
      cloud_media_url: normalizeOptionalText(input.cloud_media_url),
      last_sync_at: input.session.started_at,
    }),
  };

  const db = await openLocalDb();
  try {
    const transaction = db.transaction(IMAGE_STORE, "readwrite");
    const done = transactionDone(transaction);
    await requestToPromise(transaction.objectStore(IMAGE_STORE).add(image));
    await done;
    return image;
  } finally {
    db.close();
  }
}

export async function abortCloudArchiveLocalImport(
  session: CloudArchiveLocalImportSession
) {
  const [records, images] = await Promise.all([
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const db = await openLocalDb();

  try {
    const transaction = db.transaction([RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    for (const record of records.filter(
      (item) => item.archive_id === session.staging_archive_id
    )) {
      await requestToPromise(recordStore.delete(record.id));
    }
    for (const image of images.filter(
      (item) => item.archive_id === session.staging_archive_id
    )) {
      await requestToPromise(imageStore.delete(image.id));
    }
    await done;
  } finally {
    db.close();
  }
}

export async function verifyCloudArchiveLocalImport(input: {
  session: CloudArchiveLocalImportSession;
  expected_record_count: number;
  expected_image_count: number;
}) {
  const [allRecords, allImages] = await Promise.all([
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const stagedRecords = allRecords.filter(
    (item) => item.archive_id === input.session.staging_archive_id
  );
  const stagedImages = allImages.filter(
    (item) => item.archive_id === input.session.staging_archive_id
  );

  if (
    stagedRecords.length !== input.expected_record_count ||
    stagedImages.length !== input.expected_image_count ||
    stagedImages.some((image) => !image.blob || image.blob.size <= 0)
  ) {
    throw new Error("保存到本机的内容校验未通过，请重新操作。");
  }
}

export async function completeCloudArchiveLocalImport(input: {
  session: CloudArchiveLocalImportSession;
  cloud_archive_id: string;
  title: string;
  category: ArchiveCategory;
  subcategory?: string | null;
  group_name?: string | null;
  plant_id?: string | null;
  plant_slug?: string | null;
  system_name?: string | null;
  species_name?: string | null;
  source?: string | null;
  planting_region?: PlantingRegion | null;
  note?: string | null;
  archive_summary?: string | null;
  cycle_enabled?: boolean;
  next_cycle_name?: string | null;
  status?: "active" | "ended";
  ended_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  is_public?: boolean;
  owner_context: LocalArchiveOwnerContext;
  expected_record_count: number;
  expected_image_count: number;
  retain_cloud_source?: boolean;
}) {
  const cloudArchiveId = normalizeOptionalText(input.cloud_archive_id);
  const ownerUserId = getOwnerUserId(input.owner_context);
  if (!cloudArchiveId || !ownerUserId) {
    throw new Error("无法确认云端项目归属。");
  }

  await verifyCloudArchiveLocalImport({
    session: input.session,
    expected_record_count: input.expected_record_count,
    expected_image_count: input.expected_image_count,
  });

  const [allArchives, allRecords, allImages] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const timestamp = nowIso();
  const retainCloudSource = input.retain_cloud_source !== false;
  const previous = allArchives
    .map(normalizeLocalArchive)
    .find(
      (archive) =>
        archive.id === input.session.previous_local_archive_id &&
        archive.source_cloud_archive_id === cloudArchiveId &&
        isUserLocalArchive(archive) &&
        isLocalArchiveVisibleToOwner(archive, input.owner_context)
    );
  const category = normalizeLocalArchiveCategory(input.category);
  const archive: LocalArchive = {
    id: input.session.staging_archive_id,
    local_role: "saved-local-copy",
    title: normalizeOptionalText(input.title) || "未命名项目",
    category,
    main_category: category,
    subcategory: normalizeOptionalText(input.subcategory),
    group_name: normalizeOptionalText(input.group_name),
    plant_id: normalizeOptionalText(input.plant_id),
    plant_slug: normalizeOptionalText(input.plant_slug),
    system_name: normalizeOptionalText(input.system_name),
    species_name: normalizeOptionalText(input.species_name),
    source: normalizeOptionalText(input.source),
    planting_region: normalizePlantingRegion(input.planting_region),
    local_owner_user_id: ownerUserId,
    local_owner_email: normalizeOptionalText(input.owner_context.email),
    local_owner_marked_at: timestamp,
    source_cloud_archive_id: retainCloudSource ? cloudArchiveId : null,
    source_cloud_saved_at: retainCloudSource ? timestamp : null,
    source_cloud_updated_at: retainCloudSource
      ? normalizeOptionalText(input.updated_at)
      : null,
    source_cloud_is_public: retainCloudSource ? Boolean(input.is_public) : null,
    migration_status: null,
    migration_cloud_archive_id: null,
    migration_started_at: null,
    migration_error: null,
    migration_visibility: null,
    migrated_at: null,
    note: normalizeOptionalText(input.note),
    archive_summary: normalizeOptionalText(input.archive_summary),
    cycle_enabled: Boolean(input.cycle_enabled || input.session.cycles.length),
    next_cycle_name: normalizeOptionalText(input.next_cycle_name)?.slice(0, 80) || null,
    cycles: input.session.cycles,
    trashed_cycles: [],
    status: input.status === "ended" ? "ended" : "active",
    ended_at: input.status === "ended" ? normalizeOptionalText(input.ended_at) : null,
    created_at: normalizeOptionalText(input.created_at) || timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: localSyncMeta({
      status: "local-only",
      cloud_archive_id: retainCloudSource ? cloudArchiveId : null,
      last_sync_at: timestamp,
    }),
  };

  const db = await openLocalDb();
  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);

    if (previous) {
      for (const record of allRecords.filter(
        (item) => item.archive_id === previous.id
      )) {
        await requestToPromise(recordStore.delete(record.id));
      }
      for (const image of allImages.filter(
        (item) => item.archive_id === previous.id
      )) {
        await requestToPromise(imageStore.delete(image.id));
      }
      await requestToPromise(archiveStore.delete(previous.id));
    }

    if (!retainCloudSource) {
      for (const record of allRecords.filter(
        (item) => item.archive_id === input.session.staging_archive_id
      )) {
        await requestToPromise(
          recordStore.put({
            ...record,
            sync: localSyncMeta({ last_sync_at: timestamp }),
          })
        );
      }
      for (const image of allImages.filter(
        (item) => item.archive_id === input.session.staging_archive_id
      )) {
        await requestToPromise(
          imageStore.put({
            ...image,
            sync: localSyncMeta({ last_sync_at: timestamp }),
          })
        );
      }
    }

    await requestToPromise(archiveStore.add(archive));
    await done;
    await refreshLocalUsageHints();
    return archive;
  } finally {
    db.close();
  }
}

async function replaceCloudOfflineCacheUnlocked(input: {
  cloud_archive_id: string;
  owner_context: LocalArchiveOwnerContext;
  title: string;
  category: ArchiveCategory;
  subcategory?: string | null;
  group_name?: string | null;
  source_cloud_sub_tag_id?: string | null;
  source_cloud_group_tag_id?: string | null;
  plant_id?: string | null;
  plant_slug?: string | null;
  system_name?: string | null;
  species_name?: string | null;
  source?: string | null;
  planting_region?: PlantingRegion | null;
  note?: string | null;
  archive_summary?: string | null;
  cycle_enabled?: boolean;
  next_cycle_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  is_public?: boolean;
  cycles: CloudOfflineCacheCycleInput[];
  status?: "active" | "ended";
  cache_revision?: string | null;
  records: CloudOfflineCacheRecordInput[];
  images: CloudOfflineCacheImageInput[];
}) {
  const cloudArchiveId = normalizeOptionalText(input.cloud_archive_id);
  const ownerUserId = getOwnerUserId(input.owner_context);
  if (!cloudArchiveId || !ownerUserId) {
    throw new Error("无法确认云端离线副本归属。");
  }

  const cloudSafConnected = await ensureCloudSafReadable(input.owner_context);

  const [allArchives, allRecords, allImages] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const previous = allArchives
    .map(normalizeLocalArchive)
    .find(
      (archive) =>
        resolveLocalArchiveRole(archive) === "cloud-offline-cache" &&
        archive.source_cloud_archive_id === cloudArchiveId &&
        isLocalArchiveVisibleToOwner(archive, input.owner_context)
    );
  const archiveId = previous?.id || `cloud_cache_archive_${ownerUserId}_${cloudArchiveId}`;
  if (!cloudSafConnected && previous?.saf_local_space_id) {
    throw Error("Reconnect your LifeSpace data folder before refreshing the cloud cache.");
  }
  const timestamp = nowIso();
  const category = normalizeLocalArchiveCategory(input.category);
  const cycleIdByCloudId = new Map<string, string>();
  const cycles: LocalArchiveCycle[] = input.cycles.map((cycle) => {
    const localCycleId = "cloud_cache_cycle_" + cycle.id;
    cycleIdByCloudId.set(cycle.id, localCycleId);
    return {
      id: localCycleId,
      archive_id: archiveId,
      source_cloud_cycle_id: cycle.id,
      cycle_no: cycle.cycle_no,
      display_name: normalizeOptionalText(cycle.display_name),
      status: cycle.status === "ended" ? "ended" : "active",
      started_at: cycle.started_at,
      ended_at: cycle.status === "ended" ? normalizeOptionalText(cycle.ended_at) : null,
      created_at: normalizeOptionalText(cycle.created_at) || cycle.started_at,
      updated_at: normalizeOptionalText(cycle.updated_at) || cycle.started_at,
    };
  });
  const localRecordIdByCloudId = new Map<string, string>();
  const cachedRecords: LocalRecord[] = input.records.map((record) => {
    const localRecordId = "cloud_cache_record_" + record.id;
    localRecordIdByCloudId.set(record.id, localRecordId);
    return {
      id: localRecordId,
      archive_id: archiveId,
      cycle_id: record.cycle_id
        ? cycleIdByCloudId.get(record.cycle_id) || null
        : null,
      note: normalizeOptionalText(record.note) || "",
      record_time: record.record_time,
      created_at: normalizeOptionalText(record.created_at) || record.record_time,
      updated_at:
        normalizeOptionalText(record.updated_at) ||
        normalizeOptionalText(record.created_at) ||
        record.record_time,
      source_cloud_visibility: normalizeOptionalText(record.visibility),
      source_cloud_status_tag: normalizeOptionalText(record.status_tag),
      source_cloud_behavior_tags: Array.isArray(record.behavior_tags)
        ? record.behavior_tags.filter((tag): tag is string => Boolean(tag))
        : [],
      local_only: true,
      sync: localSyncMeta({
        status: "synced",
        cloud_archive_id: cloudArchiveId,
        cloud_record_id: record.id,
        last_sync_at: timestamp,
      }),
    };
  });
  const cachedImages: LocalImage[] = [];
  for (const image of input.images) {
    const localRecordId = localRecordIdByCloudId.get(image.record_id);
    if (!localRecordId || !image.blob || image.blob.size <= 0) continue;
    cachedImages.push({
      id: "cloud_cache_media_" + image.id,
      archive_id: archiveId,
      record_id: localRecordId,
      blob: image.blob,
      mime_type: normalizeOptionalText(image.mime_type) || image.blob.type || "image/jpeg",
      name: normalizeOptionalText(image.name) || "cloud-thumb-" + image.id + ".jpg",
      original_size: image.blob.size,
      cached_size: image.blob.size,
      metadata_stripped: true,
      width: image.width ?? null,
      height: image.height ?? null,
      captured_at: normalizeOptionalText(image.captured_at),
      sort_order: Number.isFinite(Number(image.sort_order))
        ? Number(image.sort_order)
        : 0,
      created_at: normalizeOptionalText(image.created_at) || timestamp,
      local_only: true,
      sync: localSyncMeta({
        status: "synced",
        cloud_archive_id: cloudArchiveId,
        cloud_record_id: image.record_id,
        cloud_media_id: image.id,
        cloud_media_url: normalizeOptionalText(image.cloud_media_url),
        last_sync_at: timestamp,
      }),
    });
  }
  // A synced upload receipt is not itself permission to discard the original.
  // Only a matching cloud snapshot (including a downloaded replacement image)
  // may replace a non-cache local row. Ordinary cached rows remain disposable.
  // Check before either SAF or IndexedDB starts replacing the snapshot.
  const remoteRecordIdsForCleanup = new Set(input.records.map((record) => record.id));
  const remoteImagesForCleanup = new Map(cachedImages.map((image) => [image.sync.cloud_media_id, image]));
  const localRecordsForCleanup = new Map(allRecords.filter((record) =>
    record.archive_id === archiveId).map((record) => [record.id, record]));
  const retainedRecordIdsForCleanup = new Set(allImages.filter((image) =>
    image.archive_id === archiveId &&
    isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)).map((image) => image.record_id));
  for (const record of localRecordsForCleanup.values()) {
    if (isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)) retainedRecordIdsForCleanup.add(record.id);
  }
  const originalRecordMappings = new Set<string>();
  const originalMediaMappings = new Set<string>();
  const unsafeCleanup = () => new Error("云端记录或照片未逐一核对，原始本地记录和照片保持保留。");
  if (remoteRecordIdsForCleanup.size !== input.records.length ||
      remoteImagesForCleanup.size !== cachedImages.length) throw unsafeCleanup();
  for (const record of localRecordsForCleanup.values()) {
    const sync = normalizeLocalSyncMeta(record.sync);
    if (retainedRecordIdsForCleanup.has(record.id) ||
        (sync.cloud_record_id && record.id === "cloud_cache_record_" + sync.cloud_record_id)) continue;
    if (sync.status !== "synced" || sync.cloud_archive_id !== cloudArchiveId ||
        !sync.cloud_record_id || !remoteRecordIdsForCleanup.has(sync.cloud_record_id) ||
        originalRecordMappings.has(sync.cloud_record_id)) {
      throw unsafeCleanup();
    }
    originalRecordMappings.add(sync.cloud_record_id);
  }
  for (const image of allImages.filter((row) => row.archive_id === archiveId)) {
    const sync = normalizeLocalSyncMeta(image.sync);
    if (isPendingCloudSyncStatus(sync.status) || retainedRecordIdsForCleanup.has(image.record_id) ||
        (sync.cloud_media_id && image.id === "cloud_cache_media_" + sync.cloud_media_id)) continue;
    const parent = localRecordsForCleanup.get(image.record_id);
    const parentSync = parent && normalizeLocalSyncMeta(parent.sync);
    const replacement = remoteImagesForCleanup.get(sync.cloud_media_id);
    if (sync.status !== "synced" || sync.cloud_archive_id !== cloudArchiveId ||
        !sync.cloud_media_id || !sync.cloud_record_id || !parentSync ||
        parentSync.cloud_archive_id !== cloudArchiveId ||
        parentSync.cloud_record_id !== sync.cloud_record_id ||
        !remoteRecordIdsForCleanup.has(sync.cloud_record_id) ||
        !replacement || replacement.sync.cloud_record_id !== sync.cloud_record_id ||
        replacement.blob.size <= 0 || originalMediaMappings.has(sync.cloud_media_id)) {
      throw unsafeCleanup();
    }
    originalMediaMappings.add(sync.cloud_media_id);
  }

  const archive: LocalArchive = {
    id: archiveId,
    local_role: "cloud-offline-cache",
    title: normalizeOptionalText(input.title) || "未命名项目",
    category,
    main_category: category,
    subcategory: normalizeOptionalText(input.subcategory),
    group_name: normalizeOptionalText(input.group_name),
    source_cloud_sub_tag_id: normalizeOptionalText(input.source_cloud_sub_tag_id),
    source_cloud_group_tag_id: normalizeOptionalText(input.source_cloud_group_tag_id),
    plant_id: normalizeOptionalText(input.plant_id),
    plant_slug: normalizeOptionalText(input.plant_slug),
    system_name: normalizeOptionalText(input.system_name),
    species_name: normalizeOptionalText(input.species_name),
    source: normalizeOptionalText(input.source),
    planting_region: normalizePlantingRegion(input.planting_region),
    local_owner_user_id: ownerUserId,
    local_owner_email: normalizeOptionalText(input.owner_context.email),
    local_owner_marked_at: previous?.local_owner_marked_at || timestamp,
    source_cloud_archive_id: cloudArchiveId,
    source_cloud_saved_at: previous?.source_cloud_saved_at || timestamp,
    source_cloud_updated_at: normalizeOptionalText(input.updated_at),
    source_cloud_cache_revision: normalizeOptionalText(input.cache_revision),
    source_cloud_is_public: Boolean(input.is_public),
    pending_sync_prompt_mode: previous?.pending_sync_prompt_mode || null,
    pending_sync_first_detected_at: previous?.pending_sync_first_detected_at || null,
    pending_sync_deferred_at: previous?.pending_sync_deferred_at || null,
    migration_status: null,
    migration_cloud_archive_id: null,
    migration_started_at: null,
    migration_error: null,
    migration_visibility: null,
    migrated_at: null,
    note: normalizeOptionalText(input.note),
    archive_summary: normalizeOptionalText(input.archive_summary),
    cycle_enabled: Boolean(input.cycle_enabled || cycles.length),
    next_cycle_name: normalizeOptionalText(input.next_cycle_name)?.slice(0, 80) || null,
    cycles,
    trashed_cycles: [],
    status: input.status || "active",
    ended_at: input.status === "ended" ? previous?.ended_at || null : null,
    created_at: normalizeOptionalText(input.created_at) || previous?.created_at || timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: localSyncMeta({
      status: "synced",
      cloud_archive_id: cloudArchiveId,
      last_sync_at: timestamp,
    }),
  };

  // Refresh must not overwrite an unacknowledged edit to an existing cloud
  // cycle. All cycle IDs remain the original cached source UUIDs.
  const pendingCycleIds = new Set(
    previous && isPendingCloudSyncStatus(previous.sync.status)
      ? (previous.sync.pending_fields || []).filter((field) => field.startsWith("cycle:")).map((field) => field.slice(6))
      : [],
  );
  if (pendingCycleIds.size && previous) {
    const currentCloudCycleIds = new Set(cycles.map((cycle) => cycle.source_cloud_cycle_id));
    archive.cycles = [
      ...cycles.map((cycle) =>
        pendingCycleIds.has(cycle.source_cloud_cycle_id || "")
          ? previous.cycles?.find((old) => old.source_cloud_cycle_id === cycle.source_cloud_cycle_id) || cycle
          : cycle
      ),
      // A missing remote cycle must not erase the only local unacknowledged
      // edit. It remains pending until an explicit owner-reviewed resolution.
      ...(previous.cycles || []).filter((old) =>
        pendingCycleIds.has(old.source_cloud_cycle_id || "") &&
        !currentCloudCycleIds.has(old.source_cloud_cycle_id)),
    ];
  }

  const pendingImageParents = new Set(allImages.filter((image) =>
    image.archive_id === archiveId &&
    isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)).map((image) => image.record_id));
  const pendingRecords = allRecords.filter(
    (record) =>
      record.archive_id === archiveId &&
      (isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status) || pendingImageParents.has(record.id))
  );
  const pendingRecordIds = new Set(pendingRecords.map((record) => record.id));
  const pendingImages = allImages.filter(
    (image) =>
      image.archive_id === archiveId &&
      (isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status) ||
        pendingRecordIds.has(image.record_id))
  );
  if (cloudSafConnected) {
    const recordMap = new Map(cachedRecords.map((row) => [row.id, row]));
    for (const row of pendingRecords) {
      if (isPendingCloudSyncStatus(row.sync.status) || !recordMap.has(row.id)) recordMap.set(row.id, row);
    }
    const imageMap = new Map(cachedImages.map((row) => [row.id, row]));
    const remoteRecordIds = new Set(cachedRecords.map((row) => row.id));
    for (const row of pendingImages) {
      if (isPendingCloudSyncStatus(row.sync.status) || !remoteRecordIds.has(row.record_id)) {
        imageMap.set(row.id, row);
      }
    }
    const pendingFields = previous && isPendingCloudSyncStatus(previous.sync.status)
      ? previous.sync.pending_fields || [] : [];
    const mergedArchive: LocalArchive = pendingFields.length && previous
      ? { ...archive, ...Object.fromEntries(pendingFields.map((field) =>
          [field, (previous as unknown as Record<string, unknown>)[field]])),
          sync: previous.sync,
          pending_sync_prompt_mode: previous.pending_sync_prompt_mode,
          pending_sync_first_detected_at: previous.pending_sync_first_detected_at,
          pending_sync_deferred_at: previous.pending_sync_deferred_at }
      : archive;
    const next = { archive: mergedArchive, records: [...recordMap.values()], images: [...imageMap.values()] };
    if (previous) {
      const saved = await commitCloudSaf(ownerUserId, archiveId, () => ({ value: mergedArchive,
        next, baselineArchive: archive }));
      if (!saved) throw Error("SAF cloud folder disconnected during cache refresh.");
    } else if (!await createCloudSafMaterialization(next)) {
      throw Error("SAF cloud folder disconnected during cache refresh.");
    }
    return mergedArchive;
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);

    for (const record of allRecords.filter(
      (item) =>
        item.archive_id === archiveId &&
        !isPendingCloudSyncStatus(normalizeLocalSyncMeta(item.sync).status) &&
        !pendingImageParents.has(item.id)
    )) {
      await requestToPromise(recordStore.delete(record.id));
    }
    for (const image of allImages.filter(
      (item) =>
        item.archive_id === archiveId &&
        !isPendingCloudSyncStatus(normalizeLocalSyncMeta(item.sync).status) &&
        !pendingRecordIds.has(item.record_id)
    )) {
      await requestToPromise(imageStore.delete(image.id));
    }
    for (const record of cachedRecords) {
      await requestToPromise(recordStore.put(record));
    }
    for (const image of cachedImages) {
      await requestToPromise(imageStore.put(image));
    }
    for (const record of pendingRecords) {
      await requestToPromise(recordStore.put(record));
    }
    for (const image of pendingImages) {
      await requestToPromise(imageStore.put(image));
    }
    const pendingFieldsForCache = previous && isPendingCloudSyncStatus(previous.sync.status)
      ? [...new Set(previous.sync.pending_fields || [])] : [];
    const mergedCacheArchive: LocalArchive = pendingFieldsForCache.length && previous
      ? { ...archive, ...Object.fromEntries(pendingFieldsForCache.filter((field) =>
          field !== "cycles" && Object.hasOwn(previous, field)).map((field) =>
          [field, (previous as unknown as Record<string, unknown>)[field]])),
          sync: previous.sync,
          pending_sync_prompt_mode: previous.pending_sync_prompt_mode,
          pending_sync_first_detected_at: previous.pending_sync_first_detected_at,
          pending_sync_deferred_at: previous.pending_sync_deferred_at }
      : archive;
    await requestToPromise(archiveStore.put(mergedCacheArchive));
    await done;
    return mergedCacheArchive;
  } finally {
    db.close();
  }
}

const cacheWrites = new Map<string, Promise<unknown>>();
export function replaceCloudOfflineCache(input: Parameters<typeof replaceCloudOfflineCacheUnlocked>[0]) {
  const key = `${input.owner_context.userId}\u0000${input.cloud_archive_id}`;
  const prior = cacheWrites.get(key) || Promise.resolve();
  const current = prior.catch(() => undefined).then(() => replaceCloudOfflineCacheUnlocked(input));
  cacheWrites.set(key, current);
  void current.finally(() => { if (cacheWrites.get(key) === current) cacheWrites.delete(key); }).catch(() => undefined);
  return current;
}

// Explicit, diagnosis-gated maintenance only. Never invoke this on startup or
// during refresh: a device owner must inspect the read-only diagnosis first.
export async function repairDiagnosedCloudCacheDuplicates(input: {
  ownerContext: LocalArchiveOwnerContext;
  sourceId: string;
  expectedCacheIds: string[];
}) {
  const ownerId = getOwnerUserId(input.ownerContext);
  if (!ownerId || input.expectedCacheIds.length < 2) throw new Error("diagnosis_required");
  const key = `${ownerId}\u0000${input.sourceId}`;
  const prior = cacheWrites.get(key) || Promise.resolve();
  const repair = prior.catch(() => undefined).then(async () => {
    const db = await openLocalDb();
    try {
      const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
      const done = transactionDone(transaction);
      const archiveStore = transaction.objectStore(ARCHIVE_STORE);
      const recordStore = transaction.objectStore(RECORD_STORE);
      const imageStore = transaction.objectStore(IMAGE_STORE);
      const archives = (await requestToPromise<LocalArchive[]>(archiveStore.getAll()))
        .map(normalizeLocalArchive).filter((archive) =>
          resolveLocalArchiveRole(archive) === "cloud-offline-cache" &&
          archive.source_cloud_archive_id === input.sourceId &&
          archive.local_owner_user_id === ownerId);
      const expected = [...input.expectedCacheIds].sort();
      if (archives.length < 2 || JSON.stringify(archives.map((archive) => archive.id).sort()) !== JSON.stringify(expected)) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new Error("diagnosis_changed");
      }
      if (archives.some((archive) => archive.saf_local_space_id)) {
        transaction.abort();
        await done.catch(() => undefined);
        throw Error("SAF cloud cache repair requires a durable revision; runtime-only repair refused.");
      }
      const records = await requestToPromise<LocalRecord[]>(recordStore.getAll());
      const images = await requestToPromise<LocalImage[]>(imageStore.getAll());
      const sorted = archives.sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
      const canonical = sorted[0];
      const duplicateIds = new Set(sorted.slice(1).map((archive) => archive.id));
      const pendingRecordIds = new Set(records.filter((record) =>
        (duplicateIds.has(record.archive_id) || record.archive_id === canonical.id) &&
        isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)).map((record) => record.id));
      const pendingImageRecordIds = new Set(images.filter((image) =>
        duplicateIds.has(image.archive_id) &&
        isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)).map((image) => image.record_id));
      let preservedRecords = 0;
      let preservedImages = 0;
      for (const record of records.filter((row) => duplicateIds.has(row.archive_id))) {
        if (pendingRecordIds.has(record.id) || pendingImageRecordIds.has(record.id)) {
          await requestToPromise(recordStore.put({ ...record, archive_id: canonical.id }));
          preservedRecords++;
        } else await requestToPromise(recordStore.delete(record.id));
      }
      for (const image of images.filter((row) => duplicateIds.has(row.archive_id))) {
        if (pendingRecordIds.has(image.record_id) || isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)) {
          await requestToPromise(imageStore.put({ ...image, archive_id: canonical.id }));
          preservedImages++;
        } else await requestToPromise(imageStore.delete(image.id));
      }
      const cycleMap = new Map(sorted.flatMap((archive) => archive.cycles || []).map((cycle) => [cycle.id, cycle]));
      await requestToPromise(archiveStore.put({ ...canonical, cycles: [...cycleMap.values()] }));
      for (const duplicateId of duplicateIds) await requestToPromise(archiveStore.delete(duplicateId));
      await done;
      return { canonicalId: canonical.id, removedSyncedOnlyCopies: duplicateIds.size, preservedRecords, preservedImages };
    } finally { db.close(); }
  });
  cacheWrites.set(key, repair);
  void repair.finally(() => { if (cacheWrites.get(key) === repair) cacheWrites.delete(key); }).catch(() => undefined);
  return repair;
}

export async function pruneCloudOfflineCacheForEndedSource(
  cloudArchiveId: string,
  ownerContext?: LocalArchiveOwnerContext | null,
  sourceUpdatedAt?: string | null
) {
  const cache = await getCloudOfflineCacheByCloudSource(
    cloudArchiveId,
    ownerContext
  );
  if (!cache) return { removed: false, preservedPending: false };

  if (cache.saf_local_space_id && cache.local_owner_user_id) {
    const owner = cache.local_owner_user_id;
    const state = await connectedCloudSafState(owner);
    if (!state) throw Error("Reconnect your LifeSpace data folder before pruning the cloud cache.");
    const current = materializeCloudEntries(state.source.entries.filter((entry) =>
      entry.archive.id === cache.id), owner)[0];
    if (!current) throw Error("SAF cloud cache is missing from committed state.");
    const pendingIds = new Set(current.records.filter((record) =>
      isPendingCloudSyncStatus(record.sync.status) || current.images.some((image) =>
        image.record_id === record.id && isPendingCloudSyncStatus(image.sync.status)))
      .map((record) => record.id));
    if (!pendingIds.size && !isPendingCloudSyncStatus(current.archive.sync.status)) {
      await removeCloudSafArchive(owner, cache.id);
      return { removed: true, preservedPending: false };
    }
    const saved = await commitCloudSaf(owner, cache.id, (item) => ({
      value: { removed: false, preservedPending: true },
      next: { archive: { ...item.archive, status: "ended" as const,
        source_cloud_updated_at: normalizeOptionalText(sourceUpdatedAt) ||
          item.archive.source_cloud_updated_at || null, updated_at: nowIso() },
        records: item.records.filter((record) => pendingIds.has(record.id)),
        images: item.images.filter((image) => pendingIds.has(image.record_id)) } }));
    if (!saved) throw Error("SAF cloud folder disconnected during cache pruning.");
    return saved.value;
  }

  const [records, images] = await Promise.all([
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const archiveRecords = records.filter((record) => record.archive_id === cache.id);
  const pendingRecords = archiveRecords.filter(
    (record) => isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status)
  );
  const pendingRecordIds = new Set(pendingRecords.map((record) => record.id));
  const archiveImages = images.filter((image) => image.archive_id === cache.id);
  const pendingImages = archiveImages.filter(
    (image) =>
      isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status) ||
      pendingRecordIds.has(image.record_id)
  );
  const hasPending = pendingRecords.length > 0 || pendingImages.length > 0;
  const pendingImageParents = new Set(pendingImages.filter((image) =>
    isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status)).map((image) => image.record_id));
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);

    for (const record of archiveRecords) {
      if (!hasPending || (!isPendingCloudSyncStatus(normalizeLocalSyncMeta(record.sync).status) &&
        !pendingImageParents.has(record.id))) {
        await requestToPromise(recordStore.delete(record.id));
      }
    }
    for (const image of archiveImages) {
      if (
        !hasPending ||
        (!isPendingCloudSyncStatus(normalizeLocalSyncMeta(image.sync).status) &&
          !pendingRecordIds.has(image.record_id))
      ) {
        await requestToPromise(imageStore.delete(image.id));
      }
    }

    if (hasPending) {
      await requestToPromise(
        archiveStore.put({
          ...cache,
          status: "ended",
          source_cloud_updated_at:
            normalizeOptionalText(sourceUpdatedAt) ||
            cache.source_cloud_updated_at ||
            null,
          updated_at: nowIso(),
        } satisfies LocalArchive)
      );
    } else {
      await requestToPromise(archiveStore.delete(cache.id));
    }
    await done;
    return { removed: !hasPending, preservedPending: hasPending };
  } finally {
    db.close();
  }
}

function ensureLocalImageFile(file: File) {
  if (!file.type.startsWith("image/")) {
    throw new Error(`${file.name} 不是图片文件。`);
  }

  if (file.size > MAX_LOCAL_IMAGE_BYTES) {
    throw new Error(`${file.name} 超过 25MB，请先选择较小的图片。`);
  }
}

async function prepareLocalImage(file: File, sortOrder: number, quality: PhotoQuality = "standard") {
  ensureLocalImageFile(file);

  const standard = await standardizeRecordPhotoFile(file, { quality, requireSanitized: quality !== "standard" });

  return {
    blob: standard.file,
    metadata_stripped: standard.wasCompressed,
    mime_type: standard.file.type || file.type,
    original_size: file.size,
    cached_size: standard.file.size,
    name: standard.file.name || file.name || `local-image-${sortOrder + 1}.jpg`,
    width: standard.width ?? null,
    height: standard.height ?? null,
  };
}

export async function createLocalArchiveCycle(
  archiveId: string,
  startedAt: string,
  ownerContext?: LocalArchiveOwnerContext | null,
  displayName?: string | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const started = normalizeOptionalText(startedAt);
    if (!started || Number.isNaN(new Date(started).getTime())) throw Error("请选择有效的开始日期。");
    const archive = entry.archive;
    const timestamp = nowIso();
    const cycle: LocalArchiveCycle = { id: createId("local_cycle"), archive_id: archiveId,
      cycle_no: [...(archive.cycles || []), ...(archive.trashed_cycles || []).map((row) => row.cycle)]
        .reduce((max, row) => Math.max(max, row.cycle_no), 0) + 1,
      display_name: normalizeOptionalText(displayName)?.slice(0, 80) || null,
      status: "active", started_at: started, ended_at: null, created_at: timestamp, updated_at: timestamp };
    content.entries[index] = { ...entry, archive: { ...archive,
      cycles: [...(archive.cycles || []), cycle], updated_at: timestamp } };
    return cycle;
  });
  if (durable) return durable.value;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    if (normalizedArchive.local_role === "cloud-offline-cache") {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("云端期次离线时只读，请联网后修改。");
    }

    const normalizedStartedAt = normalizeOptionalText(startedAt);
    if (!normalizedStartedAt || Number.isNaN(new Date(normalizedStartedAt).getTime())) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("请选择有效的开始日期。");
    }

    const cycles = normalizedArchive.cycles || [];
    const trashedCycles = normalizedArchive.trashed_cycles || [];
    const timestamp = nowIso();
    const cycle: LocalArchiveCycle = {
      id: createId("local_cycle"),
      archive_id: archiveId,
      cycle_no: [...cycles, ...trashedCycles.map((item) => item.cycle)].reduce(
        (max, item) => Math.max(max, item.cycle_no),
        0
      ) + 1,
      display_name: normalizeOptionalText(displayName)?.slice(0, 80) || null,
      status: "active",
      started_at: normalizedStartedAt,
      ended_at: null,
      created_at: timestamp,
      updated_at: timestamp,
    };

    await requestToPromise(
      store.put({
        ...normalizedArchive,
        cycles: [...cycles, cycle],
        updated_at: timestamp,
      } satisfies LocalArchive)
    );
    await done;
    return cycle;
  } finally {
    db.close();
  }
}

export async function endLocalArchiveCycle(
  archiveId: string,
  cycleId: string,
  endedAt: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const target = entry.archive.cycles?.find((row) => row.id === cycleId);
    if (!target || target.status !== "active") throw Error("这个周期已经结束或不存在。");
    const ended = normalizeOptionalText(endedAt);
    if (!ended || Number.isNaN(new Date(ended).getTime()) ||
        new Date(ended).getTime() < new Date(target.started_at).getTime()) {
      throw Error("结束日期不能早于开始日期。");
    }
    const timestamp = nowIso();
    const cycles = entry.archive.cycles!.map((row) => row.id === cycleId
      ? { ...row, status: "ended" as const, ended_at: ended, updated_at: timestamp } : row);
    content.entries[index] = { ...entry, archive: { ...entry.archive, cycles, updated_at: timestamp } };
    return cycles.find((row) => row.id === cycleId) || null;
  });
  if (durable) return durable.value;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      if (resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache") { assertWritableCachedCloudArchive(normalizedArchive, ownerContext); } else assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const cycles = normalizedArchive.cycles || [];

    const target = cycles.find((cycle) => cycle.id === cycleId);
    if (!target || target.status !== "active") {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个周期已经结束或不存在。");
    }

    const normalizedEndedAt = normalizeOptionalText(endedAt);
    if (
      !normalizedEndedAt ||
      Number.isNaN(new Date(normalizedEndedAt).getTime()) ||
      new Date(normalizedEndedAt).getTime() < new Date(target.started_at).getTime()
    ) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("结束日期不能早于开始日期。");
    }

    const timestamp = nowIso();
    const nextCycles = cycles.map((cycle) =>
      cycle.id === cycleId
        ? {
            ...cycle,
            status: "ended" as const,
            ended_at: normalizedEndedAt,
            updated_at: timestamp,
          }
        : cycle
    );

    await requestToPromise(
      store.put(stageCachedCloudCycleEdit(
        normalizedArchive, cycleId, nextCycles, ownerContext, timestamp
      ))
    );
    await done;
    return nextCycles.find((cycle) => cycle.id === cycleId) || null;
  } finally {
    db.close();
  }
}

export async function updateLocalArchiveCycleDates(
  archiveId: string,
  cycleId: string,
  dates: { started_at: string; ended_at: string | null },
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const target = entry.archive.cycles?.find((row) => row.id === cycleId);
    if (!target) throw Error("这个周期不存在。");
    const started = normalizeOptionalText(dates.started_at);
    const ended = target.status === "ended" ? normalizeOptionalText(dates.ended_at) : null;
    if (!started || Number.isNaN(new Date(started).getTime())) throw Error("请选择有效的开始日期。");
    if (target.status === "ended" && (!ended || Number.isNaN(new Date(ended).getTime()) ||
        new Date(ended).getTime() < new Date(started).getTime())) {
      throw Error("结束日期不能早于开始日期。");
    }
    const timestamp = nowIso();
    const cycles = entry.archive.cycles!.map((row) => row.id === cycleId
      ? { ...row, started_at: started, ended_at: ended, updated_at: timestamp } : row);
    content.entries[index] = { ...entry, archive: { ...entry.archive, cycles, updated_at: timestamp } };
    return cycles.find((row) => row.id === cycleId) || null;
  });
  if (durable) return durable.value;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      if (resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache") { assertWritableCachedCloudArchive(normalizedArchive, ownerContext); } else assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const cycles = normalizedArchive.cycles || [];
    const target = cycles.find((cycle) => cycle.id === cycleId);
    if (!target) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个周期不存在。");
    }

    const startedAt = normalizeOptionalText(dates.started_at);
    const endedAt = target.status === "ended" ? normalizeOptionalText(dates.ended_at) : null;
    if (!startedAt || Number.isNaN(new Date(startedAt).getTime())) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("请选择有效的开始日期。");
    }
    if (
      target.status === "ended" &&
      (!endedAt ||
        Number.isNaN(new Date(endedAt).getTime()) ||
        new Date(endedAt).getTime() < new Date(startedAt).getTime())
    ) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("结束日期不能早于开始日期。");
    }

    const timestamp = nowIso();
    const nextCycles = cycles.map((cycle) =>
      cycle.id === cycleId
        ? {
            ...cycle,
            started_at: startedAt,
            ended_at: target.status === "ended" ? endedAt : null,
            updated_at: timestamp,
          }
        : cycle
    );

    await requestToPromise(
      store.put(stageCachedCloudCycleEdit(
        normalizedArchive, cycleId, nextCycles, ownerContext, timestamp
      ))
    );
    await done;
    return nextCycles.find((cycle) => cycle.id === cycleId) || null;
  } finally {
    db.close();
  }
}

export async function updateLocalArchiveCycleName(
  archiveId: string,
  cycleId: string,
  displayName: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    if (!entry.archive.cycles?.some((row) => row.id === cycleId)) throw Error("这个周期不存在。");
    const timestamp = nowIso();
    const cycles = entry.archive.cycles!.map((row) => row.id === cycleId
      ? { ...row, display_name: normalizeOptionalText(displayName)?.slice(0, 80) || null,
        updated_at: timestamp } : row);
    content.entries[index] = { ...entry, archive: { ...entry.archive, cycles, updated_at: timestamp } };
    return cycles.find((row) => row.id === cycleId) || null;
  });
  if (durable) return durable.value;
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      if (resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache") { assertWritableCachedCloudArchive(normalizedArchive, ownerContext); } else assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const cycles = normalizedArchive.cycles || [];
    if (!cycles.some((cycle) => cycle.id === cycleId)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个周期不存在。");
    }

    const cleanName = normalizeOptionalText(displayName)?.slice(0, 80) || null;
    const timestamp = nowIso();
    const nextCycles = cycles.map((cycle) =>
      cycle.id === cycleId
        ? { ...cycle, display_name: cleanName, updated_at: timestamp }
        : cycle
    );

    await requestToPromise(
      store.put(stageCachedCloudCycleEdit(
        normalizedArchive, cycleId, nextCycles, ownerContext, timestamp
      ))
    );
    await done;
    return nextCycles.find((cycle) => cycle.id === cycleId) || null;
  } finally {
    db.close();
  }
}

export async function deleteLocalArchiveCycle(
  archiveId: string,
  cycleId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const archive = entry.archive;
    const cycle = archive.cycles?.find((row) => row.id === cycleId);
    if (!cycle) throw Error("这个周期不存在。");
    const records = entry.records.filter((row) => row.cycle_id === cycleId);
    const timestamp = nowIso();
    const trash: LocalArchiveCycleTrash = { id: createId("local_cycle_trash"), archive_id: archiveId,
      cycle, record_ids: records.map((row) => row.id), deleted_at: timestamp };
    content.entries[index] = { ...entry, archive: { ...archive,
      cycles: (archive.cycles || []).filter((row) => row.id !== cycleId),
      trashed_cycles: [trash, ...(archive.trashed_cycles || [])], updated_at: timestamp } };
    return records.length;
  });
  if (durable) { await refreshOptionalSafUsageHints(); return durable.value; }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE], "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const cycles = normalizedArchive.cycles || [];
    const targetCycle = cycles.find((cycle) => cycle.id === cycleId);
    if (!targetCycle) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个周期不存在。");
    }

    const archiveRecords = await requestToPromise<LocalRecord[]>(
      recordStore.index("archive_id").getAll(archiveId)
    );
    const recordsToTrash = archiveRecords.filter(
      (record) => record.cycle_id === cycleId
    );
    const timestamp = nowIso();
    const trashEntry: LocalArchiveCycleTrash = {
      id: createId("local_cycle_trash"),
      archive_id: archiveId,
      cycle: targetCycle,
      record_ids: recordsToTrash.map((record) => record.id),
      deleted_at: timestamp,
    };

    await requestToPromise(
      archiveStore.put({
        ...normalizedArchive,
        cycles: cycles.filter((cycle) => cycle.id !== cycleId),
        trashed_cycles: [
          trashEntry,
          ...(normalizedArchive.trashed_cycles || []),
        ],
        updated_at: timestamp,
      } satisfies LocalArchive)
    );

    await done;
    await refreshLocalUsageHints();
    return recordsToTrash.length;
  } finally {
    db.close();
  }
}

export async function restoreLocalArchiveCycle(
  archiveId: string,
  trashEntryId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const archive = entry.archive;
    const trash = archive.trashed_cycles?.find((row) => row.id === trashEntryId);
    if (!trash) throw Error("这个已删除期次不存在。");
    if (archive.cycles?.some((row) => row.id === trash.cycle.id)) throw Error("这个期次已经恢复。");
    const cycle = { ...trash.cycle, archive_id: archiveId, updated_at: nowIso() };
    content.entries[index] = { ...entry, archive: { ...archive,
      cycles: [...(archive.cycles || []), cycle].sort((a, b) => a.cycle_no - b.cycle_no),
      trashed_cycles: archive.trashed_cycles!.filter((row) => row.id !== trashEntryId),
      updated_at: nowIso() } };
    return { cycle, recordCount: trash.record_ids.length };
  });
  if (durable) { await refreshOptionalSafUsageHints(); return durable.value; }
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      store.get(archiveId)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    try {
      assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }

    const trashedCycles = normalizedArchive.trashed_cycles || [];
    const trashEntry = trashedCycles.find((item) => item.id === trashEntryId);
    if (!trashEntry) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个已删除期次不存在。");
    }

    const cycles = normalizedArchive.cycles || [];
    if (cycles.some((cycle) => cycle.id === trashEntry.cycle.id)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个期次已经恢复。");
    }

    const timestamp = nowIso();
    const restoredCycle = {
      ...trashEntry.cycle,
      archive_id: archiveId,
      updated_at: timestamp,
    } satisfies LocalArchiveCycle;

    await requestToPromise(
      store.put({
        ...normalizedArchive,
        cycles: [...cycles, restoredCycle].sort(
          (a, b) => a.cycle_no - b.cycle_no
        ),
        trashed_cycles: trashedCycles.filter(
          (item) => item.id !== trashEntryId
        ),
        updated_at: timestamp,
      } satisfies LocalArchive)
    );
    await done;
    await refreshLocalUsageHints();
    return {
      cycle: restoredCycle,
      recordCount: trashEntry.record_ids.length,
    };
  } finally {
    db.close();
  }
}

export async function purgeLocalArchiveCycleTrash(
  archiveId: string,
  trashEntryId: string,
  ownerContext?: LocalArchiveOwnerContext | null
) {
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    const trash = entry.archive.trashed_cycles?.find((row) => row.id === trashEntryId);
    if (!trash) throw Error("这个已删除期次不存在。");
    const ids = new Set(trash.record_ids);
    content.entries[index] = { ...entry,
      archive: { ...entry.archive, trashed_cycles: entry.archive.trashed_cycles!
        .filter((row) => row.id !== trashEntryId), updated_at: nowIso() },
      records: entry.records.filter((row) => !ids.has(row.id)),
      images: entry.images.filter((image) => !ids.has(image.record_id)) };
  });
  if (durable) { await refreshOptionalSafUsageHints(); return; }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(archiveStore.get(archiveId));
    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }
    const normalizedArchive = normalizeLocalArchive(archive);
    if (!isLocalArchiveVisibleToOwner(normalizedArchive, ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    assertWritableUserArchive(normalizedArchive, "云端期次离线时只读");
    const trashedCycles = normalizedArchive.trashed_cycles || [];
    const trashEntry = trashedCycles.find((item) => item.id === trashEntryId);
    if (!trashEntry) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个已删除期次不存在。");
    }
    const recordIds = new Set(trashEntry.record_ids);
    const images = await requestToPromise<LocalImage[]>(imageStore.index("archive_id").getAll(archiveId));
    for (const image of images) {
      if (recordIds.has(image.record_id)) await requestToPromise(imageStore.delete(image.id));
    }
    for (const recordId of recordIds) await requestToPromise(recordStore.delete(recordId));
    await requestToPromise(archiveStore.put({
      ...normalizedArchive,
      trashed_cycles: trashedCycles.filter((item) => item.id !== trashEntryId),
      updated_at: nowIso(),
    } satisfies LocalArchive));
    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

export async function createLocalRecord(input: {
  location?: RecordLocation | null;
  archive_id: string;
  cycle_id?: string | null;
  end_cycle_after_record?: boolean;
  note: string;
  image_files?: File[];
  image_qualities?: PhotoQuality[];
  image_captured_at?: Array<string | null>;
  record_time?: string;
  visibility?: "public" | "private" | null;
}) {
  const note = input.note.trim();
  const files = input.image_files || [];

  if (!note && files.length === 0) {
    throw new Error("请填写记录内容，或至少选择一张图片。");
  }

  const timestamp = nowIso();
  const recordTime =
    input.record_time && !Number.isNaN(new Date(input.record_time).getTime())
      ? new Date(input.record_time).toISOString()
      : timestamp;
  const record: LocalRecord = {
    id: createId("local_record"),
    archive_id: input.archive_id,
    location: input.location === undefined ? loadDefaultRecordLocation() : normalizeRecordLocation(input.location),
    cycle_id: normalizeOptionalText(input.cycle_id),
    note,
    record_time: recordTime,
    source_cloud_visibility: input.visibility === "public" || input.visibility === "private" ? input.visibility : null,
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: localSyncMeta(),
  };
  const preparedImages = await Promise.all(
    files.map((file, index) => prepareLocalImage(file, index, input.image_qualities?.[index]))
  );
  const images: LocalImage[] = preparedImages.map((image, index) => ({
    id: createId("local_image"),
    archive_id: input.archive_id,
    record_id: record.id,
    blob: image.blob,
    mime_type: image.mime_type,
    name: image.name,
    original_size: image.original_size,
    cached_size: image.cached_size,
    metadata_stripped: image.metadata_stripped,
    width: image.width,
    height: image.height,
    captured_at:
      input.image_captured_at?.[index] &&
      !Number.isNaN(new Date(input.image_captured_at[index]!).getTime())
        ? new Date(input.image_captured_at[index]!).toISOString()
        : null,
    sort_order: index,
    created_at: timestamp,
    local_only: true,
    sync: localSyncMeta(),
  }));
  const cloudParent = await getRowById<LocalArchive>(ARCHIVE_STORE, input.archive_id);
  if (cloudParent && (classifyLegacySafArchive(cloudParent) !== "local-project" ||
      (cloudParent.local_role === "saved-local-copy" && cloudParent.source_cloud_archive_id)) &&
      cloudParent.local_owner_user_id) {
    const saved = await commitCloudSaf(cloudParent.local_owner_user_id, input.archive_id, (current) => {
      const archive = current.archive;
      const isCache = resolveLocalArchiveRole(archive) === "cloud-offline-cache";
      if (isCache && archive.status !== "active") throw Error("这个云项目已经结束，不能继续新增离线记录。");
      const cloudId = resolveIntendedCloudArchiveId(archive);
      if (archiveParticipatesInPendingCloudSync(archive)) {
        record.sync = queueCloudSyncOperation(record.sync, { cloudArchiveId: cloudId,
          operationKind: "create-record", timestamp });
        for (const image of images) image.sync = queueCloudSyncOperation(image.sync, {
          cloudArchiveId: cloudId, operationKind: "upload-image", timestamp,
          dependsOnOperationId: record.sync.client_operation_id });
      }
      const cycle = archive.cycles?.find((item) => item.id === record.cycle_id && item.status === "active");
      record.cycle_id = cycle?.id || null;
      if (input.end_cycle_after_record) throw Error("云端期次离线时只读，请联网后结束期次。");
      return { value: record, next: { archive: markArchivePendingPrompt({ ...archive,
        updated_at: timestamp }, timestamp), records: [...current.records, record],
        images: [...current.images, ...images] } };
    });
    if (saved) { await refreshOptionalSafUsageHints(); return saved.value; }
  }
  const durable = await commitManagedLocalSaf(input.archive_id, (content, index) => {
    const entry = content.entries[index];
    const archive = entry.archive;
    const requestedCycle = archive.cycles?.find((cycle) =>
      cycle.id === record.cycle_id && cycle.status === "active");
    record.cycle_id = requestedCycle?.id || null;
    let nextArchive: LocalArchive = { ...archive, updated_at: timestamp };
    if (input.end_cycle_after_record) {
      if (!requestedCycle) throw Error("所选周期已结束或不存在，请重新选择。");
      if (isLocalDateBefore(recordTime, requestedCycle.started_at)) {
        throw Error("记录日期不能早于所选周期开始日期。");
      }
      nextArchive = { ...nextArchive, cycles: (archive.cycles || []).map((cycle) =>
        cycle.id === requestedCycle.id ? { ...cycle, status: "ended" as const,
          ended_at: toLocalDateEndIso(recordTime), updated_at: timestamp } : cycle) };
    }
    content.entries[index] = { ...entry, archive: nextArchive,
      records: [...entry.records, record], images: [...entry.images, ...images] };
    return record;
  });
  if (durable) { await refreshOptionalSafUsageHints(); return durable.value; }
  // The Android WebView may be unable to create persistent Blob backing files
  // while offline. Keep the same image metadata, IDs and pending ordering, but
  // store byte-backed objects instead of Blob handles in this IDB fallback.
  const storedImageBlobs = await Promise.all(
    images.map((image) => localImageBlobForIndexedDb(image.blob))
  );
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(input.archive_id)
    );

    if (!archive) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("本地项目不存在。");
    }

    const normalizedArchive = normalizeLocalArchive(archive);
    const isCloudOfflineCache =
      resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache";
    if (isCloudOfflineCache && normalizedArchive.status !== "active") {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("这个云项目已经结束，不能继续新增离线记录。");
    }
    const cloudArchiveId = resolveIntendedCloudArchiveId(normalizedArchive);
    if (archiveParticipatesInPendingCloudSync(normalizedArchive)) {
      record.sync = queueCloudSyncOperation(record.sync, {
        cloudArchiveId: cloudArchiveId || null,
        operationKind: "create-record",
        timestamp,
      });
      for (const image of images) {
        image.sync = queueCloudSyncOperation(image.sync, {
          cloudArchiveId: cloudArchiveId || null,
          operationKind: "upload-image",
          timestamp,
          dependsOnOperationId: record.sync.client_operation_id,
        });
      }
    }
    const requestedCycle = normalizedArchive.cycles?.find(
      (cycle) => cycle.id === record.cycle_id && cycle.status === "active"
    );
    record.cycle_id = requestedCycle?.id || null;

    if (input.end_cycle_after_record) {
      if (isCloudOfflineCache) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new Error("云端期次离线时只读，请联网后结束期次。");
      }
      if (!requestedCycle) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new Error("所选周期已结束或不存在，请重新选择。");
      }
      if (isLocalDateBefore(recordTime, requestedCycle.started_at)) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new Error("记录日期不能早于所选周期开始日期。");
      }

      const endedAt = toLocalDateEndIso(recordTime);
      normalizedArchive.cycles = (normalizedArchive.cycles || []).map((cycle) =>
        cycle.id === requestedCycle.id
          ? {
              ...cycle,
              status: "ended" as const,
              ended_at: endedAt,
              updated_at: timestamp,
            }
          : cycle
      );
    }

    try {
      await requestToPromise(recordStore.add(record));
      for (const [index, image] of images.entries()) {
        await requestToPromise(imageStore.add({ ...image, blob: storedImageBlobs[index] }));
      }

      const nextArchive = archiveParticipatesInPendingCloudSync(normalizedArchive)
        ? markArchivePendingPrompt(
            { ...normalizedArchive, updated_at: timestamp }, timestamp,
          )
        : { ...normalizedArchive, updated_at: timestamp };
      await requestToPromise(archiveStore.put(nextArchive));
      await done;
    } catch (error) {
      // A synchronous add() exception must not leave a record without its media.
      try { transaction.abort(); } catch { /* transaction may already be aborted */ }
      await done.catch(() => undefined);
      throw error;
    }
    await refreshLocalUsageHints();

    return record;
  } finally {
    db.close();
  }
}

export async function deleteLocalRecord(recordId: string) {
  await ensureLocalSafReadable();
  const record = await getRowById<LocalRecord>(RECORD_STORE, recordId);
  if (!record) return;
  const cloud = await getRowById<LocalArchive>(ARCHIVE_STORE, record.archive_id);
  if (cloud && archiveParticipatesInPendingCloudSync(normalizeLocalArchive(cloud)) &&
      isPendingCloudSyncStatus(record.sync.status)) {
    throw Error("待上传记录须通过安全取消操作处理，不能直接删除或触发云端回收站。");
  }
  if (cloud && classifyLegacySafArchive(cloud) !== "local-project" && cloud.local_owner_user_id) {
    const saved = await commitCloudSaf(cloud.local_owner_user_id, record.archive_id, (current) => {
      const parent = current.records.find((row) => row.id === recordId);
      if (!parent) return { value: undefined, next: current };
      if (current.archive.local_role === "cloud-offline-cache" &&
          parent.sync.status !== "pending-cloud-sync") {
        throw Error("云端已有记录离线时只读，不能删除。");
      }
      return { value: undefined, next: { archive: { ...current.archive, updated_at: nowIso() },
        records: current.records.filter((row) => row.id !== recordId),
        images: current.images.filter((image) => image.record_id !== recordId) } };
    });
    if (saved) { await refreshOptionalSafUsageHints(); return; }
  }
  const durable = await commitManagedLocalSaf(record.archive_id, (content, index) => {
    const entry = content.entries[index];
    if (!entry.records.some((row) => row.id === recordId)) return;
    content.entries[index] = { ...entry,
      archive: { ...entry.archive, updated_at: nowIso() },
      records: entry.records.filter((row) => row.id !== recordId),
      images: entry.images.filter((image) => image.record_id !== recordId) };
  });
  if (durable) { await refreshOptionalSafUsageHints(); return; }
  const images = await getAllRows<LocalImage>(IMAGE_STORE);
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);
    const archive = await requestToPromise<LocalArchive | undefined>(
      archiveStore.get(record.archive_id)
    );
    if (archive) {
      const normalizedArchive = normalizeLocalArchive(archive);
      if (
        resolveLocalArchiveRole(normalizedArchive) === "cloud-offline-cache" &&
        record.sync?.status !== "pending-cloud-sync"
      ) {
        transaction.abort();
        await done.catch(() => undefined);
        throw new Error("云端已有记录离线时只读，不能删除。");
      }
    }

    await requestToPromise(recordStore.delete(recordId));
    for (const image of images.filter((item) => item.record_id === recordId)) {
      await requestToPromise(imageStore.delete(image.id));
    }

    if (archive) {
      const normalizedArchive = normalizeLocalArchive(archive);
      normalizedArchive.updated_at = nowIso();
      await requestToPromise(archiveStore.put(normalizedArchive));
    }

    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

export async function listLocalProjectTrash(ownerContext?: LocalArchiveOwnerContext | null) {
  const safConnected = await ensureLocalSafReadable();
  const [archives, records, images] = await Promise.all([
    getAllRows<LocalArchive>(ARCHIVE_STORE),
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  return archives.filter((row) => safConnected || !row.saf_local_space_id).map(normalizeLocalArchive)
    .filter((archive) => archive.trashed_at && isUserLocalArchive(archive) && isLocalArchiveVisibleToOwner(archive, ownerContext))
    .map((archive) => buildSummary(archive, records, images))
    .sort((a, b) => String(b.trashed_at).localeCompare(String(a.trashed_at)));
}

export async function setLocalProjectTrashed(archiveId: string, trashed: boolean, ownerContext?: LocalArchiveOwnerContext | null) {
  await ensureLocalSafReadable();
  const archive = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (!archive) throw new Error("本地项目不存在。");
  const normalized = normalizeLocalArchive(archive);
  if (!isLocalArchiveVisibleToOwner(normalized, ownerContext)) throw new Error("没有权限修改这个本地项目。");
  assertWritableUserArchive(normalized, "云项目离线缓存只读，不能修改。");
  if (trashed) {
    const [records, images] = await Promise.all([getAllRows<LocalRecord>(RECORD_STORE), getAllRows<LocalImage>(IMAGE_STORE)]);
    if (localArchiveHasPendingCloudWork(normalized, records, images)) {
      throw new Error("请先处理云端待同步内容，再移动此项目。");
    }
  }
  if (classifyLegacySafArchive(normalized) === "pending-cloud-user-data" &&
      normalized.local_owner_user_id) {
    const saved = await commitCloudSaf(normalized.local_owner_user_id, archiveId, (current) => ({
      value: undefined, next: { ...current, archive: { ...current.archive,
        trashed_at: trashed ? nowIso() : null, updated_at: nowIso() } } }));
    if (saved) { await refreshOptionalSafUsageHints(); return; }
  }
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    const entry = content.entries[index];
    if (entry.archive.local_cloud_transfer) {
      throw Error("Finish or resolve this cloud transfer before moving the local project to trash.");
    }
    content.entries[index] = { ...entry, archive: { ...entry.archive,
      trashed_at: trashed ? nowIso() : null, updated_at: nowIso() } };
  });
  if (durable) { await refreshOptionalSafUsageHints(); return; }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(ARCHIVE_STORE);
    const current = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));
    if (!current || !isLocalArchiveVisibleToOwner(normalizeLocalArchive(current), ownerContext)) {
      transaction.abort();
      await done.catch(() => undefined);
      throw new Error("没有权限修改这个本地项目。");
    }
    await requestToPromise(store.put({ ...current, trashed_at: trashed ? nowIso() : null, updated_at: nowIso() }));
    await done;
    await refreshLocalUsageHints();
  } finally { db.close(); }
}

// Pending cancellation is deliberately separate from cloud trash and ordinary
// local deletion. It never guesses whether a failed or in-flight write reached
// the server. These guarded functions only operate on private-IDB originals;
// SAF-backed originals need an equivalent atomic SAF cancellation contract.
function assertNeverUploaded(sync: LocalSyncMeta, operation: LocalSyncOperationKind) {
  if (sync.status !== "pending-cloud-sync" ||
      sync.operation_kind !== operation ||
      sync.attempt_count !== 0 ||
      !sync.client_operation_id ||
      sync.last_sync_at ||
      sync.cloud_record_id ||
      sync.cloud_media_id || sync.cloud_media_url) {
    throw Error("无法证明尚未上传，已保留本机数据，请先核对远端状态。");
  }
}

// The sync layer authenticates and reads this real cloud row before invoking
// the IDB-only discard operation. No remote delete is ever performed.
export type VerifiedCloudArchiveForDiscard = {
  id: string; user_id: string; title: string; category: ArchiveCategory;
  system_name?: string | null; species_name_snapshot?: string | null;
  species_id?: string | null; source?: string | null;
  planting_region?: PlantingRegion | null; note?: string | null;
  archive_summary?: string | null; cycle_enabled?: boolean | null;
  next_cycle_name?: string | null; status: "active" | "ended";
  ended_at?: string | null;
};

export async function discardVerifiedPendingArchiveEdit(
  archiveId: string, ownerContext: LocalArchiveOwnerContext,
  verifiedCloud: VerifiedCloudArchiveForDiscard
) {
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId || verifiedCloud.user_id !== ownerId) {
    throw Error("云端身份与本机账号不一致，不能放弃修改。");
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction(ARCHIVE_STORE, "readwrite");
    const done = transactionDone(transaction);
    try {
      const store = transaction.objectStore(ARCHIVE_STORE);
      const raw = await requestToPromise<LocalArchive | undefined>(store.get(archiveId));
      if (!raw || raw.local_owner_user_id !== ownerId || raw.saf_local_space_id ||
          raw.local_role === "saved-local-copy" ||
          raw.source_cloud_archive_id !== verifiedCloud.id) {
        throw Error("项目身份或持久化来源无法验证，保留待上传修改。");
      }
      const archive = normalizeLocalArchive(raw);
      const sync = archive.sync;
      const pending = sync.pending_fields || [];
      const safeFields = new Set<string>(CREATE_ARCHIVE_EDIT_FIELDS);
      if (sync.operation_kind !== "update-archive" ||
          sync.status !== "pending-cloud-sync" ||
          !sync.client_operation_id || sync.attempt_count !== 0 ||
          pending.length === 0 || pending.some((field) => !safeFields.has(field))) {
        throw Error("修改已尝试上传或包含未知字段，须先核对远端结果。");
      }
      const cloudFields: Partial<LocalArchive> = {
        title: verifiedCloud.title,
        category: verifiedCloud.category, main_category: verifiedCloud.category,
        system_name: verifiedCloud.system_name || null,
        species_name: verifiedCloud.species_name_snapshot || null,
        plant_id: verifiedCloud.species_id || null,
        source: verifiedCloud.source || null,
        planting_region: normalizePlantingRegion(verifiedCloud.planting_region),
        note: verifiedCloud.note || null,
        archive_summary: verifiedCloud.archive_summary || null,
        cycle_enabled: Boolean(verifiedCloud.cycle_enabled),
        next_cycle_name: verifiedCloud.next_cycle_name || null,
        status: verifiedCloud.status, ended_at: verifiedCloud.ended_at || null,
      };
      const now = nowIso();
      const next = { ...archive, updated_at: now,
        sync: applyCloudSyncOperationUpdate(sync, sync.client_operation_id,
          { status: "synced", cloud_archive_id: verifiedCloud.id }, now) };
      for (const field of pending) {
        if (field === "category") {
          next.category = verifiedCloud.category;
          next.main_category = verifiedCloud.category;
        } else {
          (next as unknown as Record<string, unknown>)[field] =
            (cloudFields as unknown as Record<string, unknown>)[field];
        }
      }
      await requestToPromise(store.put(next));
      await done;
      return next;
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
}

// Only local, never-attempted record-field overlays may be discarded.
// The caller must first fetch and authenticate the real cloud row.
export type VerifiedCloudRecordForDiscard = {
  id: string;
  archive_id: string;
  user_id: string;
  note: string | null;
  record_time: string;
  visibility: "public" | "private";
};

export async function discardVerifiedPendingRecordEdit(
  localRecordId: string,
  ownerContext: LocalArchiveOwnerContext,
  cloudRow: VerifiedCloudRecordForDiscard
) {
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId || cloudRow.user_id !== ownerId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cloudRow.id)) {
    throw Error("无法确认云记录身份，已保留本机修改。");
  }
  await ensureCloudSafReadable(ownerContext);
  const sourceRecord = await getRowById<LocalRecord>(RECORD_STORE, localRecordId);
  const sourceArchive = sourceRecord
    ? await getRowById<LocalArchive>(ARCHIVE_STORE, sourceRecord.archive_id) : null;
  if (sourceArchive?.saf_local_space_id) {
    if (sourceArchive.local_owner_user_id !== ownerId) throw Error("SAF记录Owner不匹配。");
    const saved = await commitCloudSaf(ownerId, sourceArchive.id, (state) => {
      const record = state.records.find((item) => item.id === localRecordId);
      if (!record || state.archive.local_owner_user_id !== ownerId ||
          state.archive.source_cloud_archive_id !== cloudRow.archive_id ||
          record.sync.cloud_record_id !== cloudRow.id) {
        throw Error("SAF记录Owner或云端映射不符，已保留修改。");
      }
      const sync = normalizeLocalSyncMeta(record.sync);
      const pending = sync.pending_fields || [];
      const allowed = new Set(["note", "record_time", "visibility"]);
      if (sync.status !== "pending-cloud-sync" ||
          sync.operation_kind !== "update-record" ||
          !sync.client_operation_id || sync.attempt_count !== 0 ||
          !pending.length || pending.some((field) => !allowed.has(field))) {
        throw Error("SAF记录修改曾经尝试上传或含无法恢复字段，已保留修改。");
      }
      if (cloudRow.visibility !== "public" && cloudRow.visibility !== "private") {
        throw Error("云端可见性无法核实。");
      }
      const now = nowIso();
      const next: LocalRecord = {
        ...record,
        note: pending.includes("note") ? cloudRow.note || "" : record.note,
        record_time: pending.includes("record_time") ? cloudRow.record_time : record.record_time,
        source_cloud_visibility: pending.includes("visibility")
          ? cloudRow.visibility : record.source_cloud_visibility,
        updated_at: now,
        sync: applyCloudSyncOperationUpdate(sync, sync.client_operation_id, {
          status: "synced", cloud_record_id: cloudRow.id,
        }, now),
      };
      return { value: next, next: { ...state,
        records: state.records.map((item) => item.id === localRecordId ? next : item),
      } };
    });
    if (!saved) throw Error("SAF撤销修改未确认，已保留原件。");
    await refreshOptionalSafUsageHints();
    return saved.value;
  }
  const db = await openLocalDb();
  try {
    const tx = db.transaction([ARCHIVE_STORE, RECORD_STORE], "readwrite");
    const done = transactionDone(tx);
    try {
      const records = tx.objectStore(RECORD_STORE);
      const raw = await requestToPromise<LocalRecord | undefined>(records.get(localRecordId));
      if (!raw) throw Error("本机记录不存在，无法安全撤销。");
      const archive = await requestToPromise<LocalArchive | undefined>(
        tx.objectStore(ARCHIVE_STORE).get(raw.archive_id)
      );
      if (!archive || archive.local_owner_user_id !== ownerId ||
          archive.saf_local_space_id ||
          archive.source_cloud_archive_id !== cloudRow.archive_id ||
          raw.sync.cloud_record_id !== cloudRow.id) {
        throw Error("记录归属或原始数据源不符，已保留本机修改。");
      }
      const sync = normalizeLocalSyncMeta(raw.sync);
      const pending = sync.pending_fields || [];
      // Location is written through a distinct RPC; cloud cycle IDs can be
      // remapped. Reject both, rather than silently losing edits.
      const allowed = new Set(["note", "record_time", "visibility"]);
      if (sync.status !== "pending-cloud-sync" ||
          sync.operation_kind !== "update-record" ||
          !sync.client_operation_id || sync.attempt_count !== 0 ||
          !pending.length || pending.some((field) => !allowed.has(field))) {
        throw Error("记录已尝试上传或含未经核验字段，不能安全撤销。");
      }
      if (cloudRow.visibility !== "public" && cloudRow.visibility !== "private") {
        throw Error("云端可见性未核实，不能覆盖本机隐私。");
      }
      const now = nowIso();
      const next: LocalRecord = {
        ...raw,
        note: pending.includes("note") ? cloudRow.note || "" : raw.note,
        record_time: pending.includes("record_time") ? cloudRow.record_time : raw.record_time,
        source_cloud_visibility: pending.includes("visibility")
          ? cloudRow.visibility : raw.source_cloud_visibility,
        updated_at: now,
        sync: applyCloudSyncOperationUpdate(sync, sync.client_operation_id, {
          status: "synced", cloud_record_id: cloudRow.id
        }, now),
      };
      await requestToPromise(records.put(next));
      await done;
      return next;
    } catch (error) {
      tx.abort();
      await done.catch(() => undefined);
      throw error;
    }
  } finally {
    db.close();
  }
}


function assertSafNeverUploadedCloudArchive(
  state: CloudMaterialization, archiveId: string, ownerId: string,
) {
  const archive = state.archive;
  if (archive.id !== archiveId || archive.local_owner_user_id !== ownerId ||
      archive.source_cloud_archive_id || archive.local_cloud_transfer) {
    throw Error("SAF云项目归属或云端映射不允许删除，已保留原件。");
  }
  assertNeverUploaded(normalizeLocalSyncMeta(archive.sync), "create-archive");
  for (const record of state.records) {
    if (record.archive_id !== archiveId) throw Error("子记录归属不符，已保留原件。");
    const sync = normalizeLocalSyncMeta(record.sync);
    if (sync.status === "pending-cloud-sync") assertNeverUploaded(sync, "create-record");
    else if (sync.status !== "local-only" || sync.attempt_count !== 0 || sync.cloud_record_id) {
      throw Error("记录上传状态无法确认，已保留原件。");
    }
  }
  for (const image of state.images) {
    if (image.archive_id !== archiveId || !state.records.some((row) => row.id === image.record_id)) {
      throw Error("照片依赖关系不完整，已保留原件。");
    }
    const sync = normalizeLocalSyncMeta(image.sync);
    if (sync.status === "pending-cloud-sync") assertNeverUploaded(sync, "upload-image");
    else if (sync.status !== "local-only" || sync.attempt_count !== 0 ||
             sync.cloud_media_id || sync.cloud_media_url) {
      throw Error("照片上传状态无法确认，已保留原件。");
    }
  }
}
export async function cancelNeverUploadedCloudArchive(
  archiveId: string, ownerContext: LocalArchiveOwnerContext, discardFailedEmptyDraft = false
) {
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId) throw Error("必须使用当前登录账号才能删除待上传项目。");
  await ensureCloudSafReadable(ownerContext);
  function isFailedEmptyDraft(archive: LocalArchive, records: LocalRecord[], images: LocalImage[]) {
    return discardFailedEmptyDraft && archive.id === archiveId && archive.local_owner_user_id === ownerId &&
      !archive.source_cloud_archive_id && !archive.local_cloud_transfer && archive.sync.status === "failed" &&
      archive.sync.operation_kind === "create-archive" && records.length === 0 && images.length === 0;
  }
  const source = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (source?.saf_local_space_id) {
    const removed = await removeCloudSafArchive(ownerId, archiveId, (state) => {
      if (!isFailedEmptyDraft(state.archive, state.records, state.images)) assertSafNeverUploadedCloudArchive(state, archiveId, ownerId);
    });
    if (!removed) throw Error("SAF原件未能安全删除，已保留数据。");
    await refreshOptionalSafUsageHints();
    return;
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    try {
      const archives = transaction.objectStore(ARCHIVE_STORE);
      const recordsStore = transaction.objectStore(RECORD_STORE);
      const imagesStore = transaction.objectStore(IMAGE_STORE);
      const [raw, records, images] = await Promise.all([
        requestToPromise<LocalArchive | undefined>(archives.get(archiveId)),
        requestToPromise<LocalRecord[]>(recordsStore.getAll()),
        requestToPromise<LocalImage[]>(imagesStore.getAll()),
      ]);
      if (!raw || raw.local_owner_user_id !== ownerId || raw.saf_local_space_id ||
          raw.source_cloud_archive_id || raw.local_cloud_transfer) {
        throw Error("项目归属或持久化来源不允许安全取消，已保留原件。");
      }
      const archive = normalizeLocalArchive(raw);
      const children = records.filter((item) => item.archive_id === archiveId);
      const photos = images.filter((item) => item.archive_id === archiveId);
      if (!isFailedEmptyDraft(archive, children, photos)) assertNeverUploaded(archive.sync, "create-archive");
      for (const item of children) {
        const sync = normalizeLocalSyncMeta(item.sync);
        if (sync.status === "pending-cloud-sync") assertNeverUploaded(sync, "create-record");
        else if (sync.status !== "local-only" || sync.attempt_count !== 0 || sync.cloud_record_id) {
          throw Error("子记录可能已上传，已保留项目及全部照片。");
        }
      }
      for (const photo of photos) {
        const sync = normalizeLocalSyncMeta(photo.sync);
        if (sync.status === "pending-cloud-sync") assertNeverUploaded(sync, "upload-image");
        else if (sync.status !== "local-only" || sync.attempt_count !== 0 ||
            sync.cloud_media_id || sync.cloud_media_url) {
          throw Error("照片上传状态尚未确认，已保留项目及全部照片。");
        }
      }
      for (const photo of photos) await requestToPromise(imagesStore.delete(photo.id));
      for (const item of children) await requestToPromise(recordsStore.delete(item.id));
      await requestToPromise(archives.delete(archiveId));
      await done;
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
  await refreshLocalUsageHints();
}

export async function cancelNeverUploadedCloudRecord(
  recordId: string, ownerContext: LocalArchiveOwnerContext
) {
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId) throw Error("必须使用当前登录账号才能删除待上传记录。");
  await ensureCloudSafReadable(ownerContext);
  const sourceRecord = await getRowById<LocalRecord>(RECORD_STORE, recordId);
  const sourceArchive = sourceRecord
    ? await getRowById<LocalArchive>(ARCHIVE_STORE, sourceRecord.archive_id) : null;
  if (sourceArchive?.saf_local_space_id) {
    if (sourceArchive.local_owner_user_id !== ownerId) throw Error("记录Owner不匹配，已保留数据。");
    const saved = await commitCloudSaf(ownerId, sourceArchive.id, (state) => {
      if (state.archive.local_owner_user_id !== ownerId) throw Error("云项目Owner不匹配。");
      const target = state.records.find((record) => record.id === recordId);
      if (!target || target.archive_id !== state.archive.id) throw Error("待上传记录归属不符。");
      assertNeverUploaded(normalizeLocalSyncMeta(target.sync), "create-record");
      const photos = state.images.filter((image) => image.record_id === recordId);
      for (const photo of photos) {
        if (photo.archive_id !== state.archive.id) throw Error("照片归属不符。");
        assertNeverUploaded(normalizeLocalSyncMeta(photo.sync), "upload-image");
      }
      return { value: undefined, next: {
        ...state,
        records: state.records.filter((record) => record.id !== recordId),
        images: state.images.filter((image) => image.record_id !== recordId),
      } };
    });
    if (!saved) throw Error("SAF记录删除未确认，已保留原件。");
    await refreshOptionalSafUsageHints();
    return;
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    try {
      const archiveStore = transaction.objectStore(ARCHIVE_STORE);
      const recordStore = transaction.objectStore(RECORD_STORE);
      const imageStore = transaction.objectStore(IMAGE_STORE);
      const record = await requestToPromise<LocalRecord | undefined>(recordStore.get(recordId));
      if (!record) throw Error("待上传记录不存在。");
      const archive = await requestToPromise<LocalArchive | undefined>(archiveStore.get(record.archive_id));
      if (!archive || archive.local_owner_user_id !== ownerId || archive.saf_local_space_id ||
          !archiveParticipatesInPendingCloudSync(normalizeLocalArchive(archive))) {
        throw Error("记录归属或存储来源不允许安全取消。");
      }
      assertNeverUploaded(normalizeLocalSyncMeta(record.sync), "create-record");
      const images = (await requestToPromise<LocalImage[]>(imageStore.getAll()))
        .filter((image) => image.record_id === recordId);
      for (const image of images) assertNeverUploaded(normalizeLocalSyncMeta(image.sync), "upload-image");
      for (const image of images) await requestToPromise(imageStore.delete(image.id));
      await requestToPromise(recordStore.delete(recordId));
      await done;
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
  await refreshLocalUsageHints();
}

export async function cancelNeverUploadedCloudImage(
  imageId: string, ownerContext: LocalArchiveOwnerContext
) {
  const ownerId = getOwnerUserId(ownerContext);
  if (!ownerId) throw Error("必须使用当前登录账号才能删除待上传照片。");
  await ensureCloudSafReadable(ownerContext);
  const sourceImage = await getRowById<LocalImage>(IMAGE_STORE, imageId);
  const sourceArchive = sourceImage
    ? await getRowById<LocalArchive>(ARCHIVE_STORE, sourceImage.archive_id) : null;
  if (sourceArchive?.saf_local_space_id) {
    if (sourceArchive.local_owner_user_id !== ownerId) throw Error("照片Owner不匹配，已保留原件。");
    const saved = await commitCloudSaf(ownerId, sourceArchive.id, (state) => {
      if (state.archive.local_owner_user_id !== ownerId) throw Error("云项目Owner不符。");
      const target = state.images.find((image) => image.id === imageId);
      if (!target || target.archive_id !== state.archive.id ||
          !state.records.some((record) => record.id === target.record_id)) {
        throw Error("SAF照片依赖不完整，已保留原件。");
      }
      assertNeverUploaded(normalizeLocalSyncMeta(target.sync), "upload-image");
      return { value: undefined, next: {
        ...state, images: state.images.filter((image) => image.id !== imageId),
      } };
    });
    if (!saved) throw Error("SAF照片删除未确认，已保留原件。");
    await refreshOptionalSafUsageHints();
    return;
  }
  const db = await openLocalDb();
  try {
    const transaction = db.transaction([ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE], "readwrite");
    const done = transactionDone(transaction);
    try {
      const archiveStore = transaction.objectStore(ARCHIVE_STORE);
      const recordStore = transaction.objectStore(RECORD_STORE);
      const imageStore = transaction.objectStore(IMAGE_STORE);
      const image = await requestToPromise<LocalImage | undefined>(imageStore.get(imageId));
      if (!image) throw Error("待上传照片不存在。");
      const [archive, record] = await Promise.all([
        requestToPromise<LocalArchive | undefined>(archiveStore.get(image.archive_id)),
        requestToPromise<LocalRecord | undefined>(recordStore.get(image.record_id)),
      ]);
      if (!archive || !record || record.archive_id !== image.archive_id ||
          archive.local_owner_user_id !== ownerId || archive.saf_local_space_id ||
          !archiveParticipatesInPendingCloudSync(normalizeLocalArchive(archive))) {
        throw Error("照片归属或持久化来源不允许安全取消。");
      }
      assertNeverUploaded(normalizeLocalSyncMeta(image.sync), "upload-image");
      await requestToPromise(imageStore.delete(imageId));
      await done;
    } catch (error) {
      transaction.abort();
      await done.catch(() => undefined);
      throw error;
    }
  } finally { db.close(); }
  await refreshLocalUsageHints();
}

export async function deleteLocalArchive(archiveId: string) {
  await ensureLocalSafReadable();
  const existing = await getRowById<LocalArchive>(ARCHIVE_STORE, archiveId);
  if (existing) {
    if (archiveParticipatesInPendingCloudSync(normalizeLocalArchive(existing))) {
      throw Error("云端待上传项目须通过安全取消操作处理，不能直接删除。");
    }
    assertWritableUserArchive(
      normalizeLocalArchive(existing),
      "云项目离线缓存只读，不能删除。"
    );
  }
  if (existing && classifyLegacySafArchive(existing) === "pending-cloud-user-data" &&
      existing.local_owner_user_id && await removeCloudSafArchive(existing.local_owner_user_id, archiveId)) {
    await refreshOptionalSafUsageHints();
    return;
  }
  const durable = await commitManagedLocalSaf(archiveId, (content, index) => {
    if (content.entries[index].archive.local_cloud_transfer) {
      throw Error("Finish or resolve this cloud transfer before permanently deleting the local project.");
    }
    content.entries.splice(index, 1);
  });
  if (durable) { await refreshOptionalSafUsageHints(); return; }
  const [records, images] = await Promise.all([
    getAllRows<LocalRecord>(RECORD_STORE),
    getAllRows<LocalImage>(IMAGE_STORE),
  ]);
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, IMAGE_STORE],
      "readwrite"
    );
    const done = transactionDone(transaction);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const imageStore = transaction.objectStore(IMAGE_STORE);

    for (const record of records.filter((item) => item.archive_id === archiveId)) {
      await requestToPromise(recordStore.delete(record.id));
    }
    for (const image of images.filter((item) => item.archive_id === archiveId)) {
      await requestToPromise(imageStore.delete(image.id));
    }
    await requestToPromise(transaction.objectStore(ARCHIVE_STORE).delete(archiveId));
    await done;
    await refreshLocalUsageHints();
  } finally {
    db.close();
  }
}

function getMigrationRowTime(value: {
  updated_at?: string | null;
  created_at?: string | null;
}) {
  const timestamp = new Date(value.updated_at || value.created_at || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

async function putNewerMigrationRow<T extends {
  id: string;
  updated_at?: string | null;
  created_at?: string | null;
}>(store: IDBObjectStore, incoming: T) {
  if (!incoming?.id) return;

  const existing = await requestToPromise<T | undefined>(store.get(incoming.id));
  if (!existing || getMigrationRowTime(incoming) > getMigrationRowTime(existing)) {
    await requestToPromise(store.put(incoming));
  }
}

/**
 * Merges the non-image portion of the one-time Android origin migration.
 * Existing production-origin rows win unless the legacy copy is newer, so a
 * retry cannot roll back edits made after the domain switch.
 */
export async function mergeLocalOriginBaseSnapshot(
  snapshot: LocalOriginBaseSnapshot,
) {
  const db = await openLocalDb();

  try {
    const transaction = db.transaction(
      [ARCHIVE_STORE, RECORD_STORE, TAXONOMY_STORE],
      "readwrite",
    );
    const done = transactionDone(transaction);
    const archiveStore = transaction.objectStore(ARCHIVE_STORE);
    const recordStore = transaction.objectStore(RECORD_STORE);
    const taxonomyStore = transaction.objectStore(TAXONOMY_STORE);

    const skippedCacheArchiveIds = new Set<string>();
    for (const archive of Array.isArray(snapshot.archives)
      ? snapshot.archives
      : []) {
      if (!archive?.id) continue;
      const normalized = normalizeLocalArchive(archive);
      if (resolveLocalArchiveRole(normalized) === "cloud-offline-cache") {
        skippedCacheArchiveIds.add(normalized.id);
        continue;
      }
      await putNewerMigrationRow(archiveStore, normalized);
    }

    for (const record of Array.isArray(snapshot.records)
      ? snapshot.records
      : []) {
      if (!record?.id || !record.archive_id) continue;
      if (
        skippedCacheArchiveIds.has(record.archive_id) ||
        isCloudOfflineCacheArchiveId(record.archive_id)
      ) {
        continue;
      }
      await putNewerMigrationRow(recordStore, {
        ...record,
        note: normalizeOptionalText(record.note) || "",
        local_only: true,
        sync: normalizeLocalSyncMeta(record.sync),
      } satisfies LocalRecord);
    }

    for (const taxonomy of Array.isArray(snapshot.taxonomy)
      ? snapshot.taxonomy
      : []) {
      if (!taxonomy?.id) continue;
      await putNewerMigrationRow(
        taxonomyStore,
        normalizeLocalTaxonomyItem(taxonomy),
      );
    }

    await done;
  } finally {
    db.close();
  }
}

/** Images are streamed one at a time to avoid holding every photo in memory. */
export async function mergeLocalOriginImage(image: LocalImage) {
  if (!image?.id || !image.archive_id || !image.record_id) {
    throw new Error("Legacy image migration is missing its archive or record identity.");
  }
  if (isCloudOfflineCacheArchiveId(image.archive_id)) return;
  const blob = normalizeLocalImageBlob(image.blob, image.mime_type);
  if (!blob) {
    throw new Error("Legacy image migration could not decode image bytes.");
  }

  const db = await openLocalDb();
  try {
    const transaction = db.transaction([IMAGE_STORE, ARCHIVE_STORE], "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(IMAGE_STORE);
    const parent = await requestToPromise<LocalArchive | undefined>(
      transaction.objectStore(ARCHIVE_STORE).get(image.archive_id),
    );
    if (
      parent &&
      resolveLocalArchiveRole(normalizeLocalArchive(parent)) === "cloud-offline-cache"
    ) {
      await done;
      return;
    }
    const existing = await requestToPromise<LocalImage | undefined>(
      store.get(image.id),
    );
    if (!existing) {
      await requestToPromise(
        store.put({
          ...image,
          blob,
          local_only: true,
          sync: normalizeLocalSyncMeta(image.sync),
        } satisfies LocalImage),
      );
    }
    await done;
  } finally {
    db.close();
  }
}

export async function finalizeLocalOriginMigration() {
  await refreshLocalUsageHints();
}
