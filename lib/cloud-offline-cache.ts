"use client";

import type { ArchiveItem } from "@/lib/archive-page-types";
import type { MediaItem } from "@/lib/domain-types";
import type { PlantingRegion } from "@/lib/planting-region";
import { attachMediaDisplayUrls } from "@/lib/media-urls";
import { createImageThumbnailFile } from "@/lib/image-compression";
import { supabase } from "@/lib/supabase";
import {
  getCloudOfflineCacheByCloudSource,
  getLocalArchiveDetail,
  diagnoseCloudOfflineCache,
  replaceCloudOfflineCache,
  type CloudOfflineCacheCycleInput,
  type CloudOfflineCacheImageInput,
  type CloudOfflineCacheRecordInput,
  type LocalArchiveOwnerContext,
} from "@/lib/local-offline-db";
import { logLifespaceStorageDiagnostic } from "@/lib/local-storage-diagnostic";
import { readCloudTaxonomySnapshot } from "@/lib/cloud-taxonomy-snapshot";
import { loadCloudProjectTaxonomy, type ProjectTaxonomyEntry } from "@/lib/android-project-taxonomy";

const CLOUD_CACHE_PAGE_SIZE = 500;
const CLOUD_CACHE_MEDIA_BATCH_SIZE = 100;
const THUMBNAIL_TIMEOUT_MS = 12_000;
const MAX_CLOUD_CACHE_THUMB_BYTES = 220 * 1024;

export type CloudOfflineCacheArchiveSource = ArchiveItem & {
  updated_at?: string | null;
  source?: string | null;
  archive_summary?: string | null;
  planting_region?: PlantingRegion | null;
  cycle_enabled?: boolean | null;
  next_cycle_name?: string | null;
};

type CloudCacheRecordRow = {
  id: string;
  archive_id: string;
  cycle_id?: string | null;
  note?: string | null;
  record_time: string;
  created_at?: string | null;
  visibility?: string | null;
  status_tag?: string | null;
  record_tags?: Array<{
    tag?: string | null;
    tag_type?: string | null;
    is_active?: boolean | null;
  }> | null;
};

type CloudCacheMediaRow = MediaItem & {
  id: string;
  record_id: string;
  type?: string | null;
  captured_at?: string | null;
  sort_order?: number | null;
  created_at?: string | null;
};

function cacheRevision(archive: CloudOfflineCacheArchiveSource, taxonomy: ProjectTaxonomyEntry[]) {
  return [
    "taxonomy-identity-v3-all-projects",
    archive.created_at || "",
    archive.updated_at ?? "",
    archive.title || "",
    archive.category || "",
    archive.system_name || "",
    archive.species_name_snapshot || "",
    archive.source || "",
    archive.archive_summary || "",
    JSON.stringify(archive.planting_region || null),
    archive.cycle_enabled ? "1" : "0",
    archive.next_cycle_name || "",
    archive.is_public ? "1" : "0",
    archive.record_count || 0,
    archive.last_record_time || "",
    archive.status === "ended" ? "ended:" + (archive.ended_at || "") : archive.status || "active",
    archive.sub_tag_id || "",
    archive.group_tag_id || "",
    archive.cover_image_url || "",
    archive.cover_image_path || "",
    archive.cover_thumb_path || "",
    taxonomy.find((entry) => entry.id === archive.sub_tag_id)?.label || "",
    taxonomy.find((entry) => entry.id === archive.group_tag_id)?.label || "",
  ].join("|");
}

async function readCloudRecords(archiveId: string) {
  const rows: CloudCacheRecordRow[] = [];
  for (let offset = 0; ; offset += CLOUD_CACHE_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("records")
      .select(
        "id, archive_id, cycle_id, note, record_time, created_at, visibility, status_tag, record_tags(tag, tag_type, is_active)"
      )
      .eq("archive_id", archiveId)
      .order("record_time", { ascending: true })
      .range(offset, offset + CLOUD_CACHE_PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data || []) as CloudCacheRecordRow[];
    rows.push(...page);
    if (page.length < CLOUD_CACHE_PAGE_SIZE) break;
  }
  return rows;
}

async function readCloudMedia(recordIds: string[]) {
  const rows: CloudCacheMediaRow[] = [];
  for (let offset = 0; offset < recordIds.length; offset += CLOUD_CACHE_MEDIA_BATCH_SIZE) {
    const batch = recordIds.slice(offset, offset + CLOUD_CACHE_MEDIA_BATCH_SIZE);
    const { data, error } = await supabase
      .from("media")
      .select(
        "id, record_id, type, url, storage_path, thumb_url, thumb_path, captured_at, sort_order, created_at"
      )
      .in("record_id", batch)
      .order("sort_order", { ascending: true });
    if (error) throw error;
    rows.push(...((data || []) as CloudCacheMediaRow[]));
  }
  if (rows.length === 0) return rows;
  return (await attachMediaDisplayUrls(supabase, rows)) as CloudCacheMediaRow[];
}

// Only app-created thumbnails with the same immutable storage objects qualify.
function thumbnailSource(media: CloudCacheMediaRow) {
  if (!media.storage_path || (!media.thumb_path && media.thumb_url)) return undefined;
  return JSON.stringify([media.record_id, media.id, media.storage_path, media.thumb_path || "", media.created_at]);
}

async function downloadThumbnail(
  media: CloudCacheMediaRow
): Promise<CloudOfflineCacheImageInput | null> {
  const thumbUrl = media.display_thumb_url || media.thumb_url || null;
  if (!thumbUrl) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), THUMBNAIL_TIMEOUT_MS);
  try {
    const response = await fetch(thumbUrl, {
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.size) return null;

    let cachedBlob = blob;
    let mimeType = blob.type || "image/jpeg";
    if (blob.size > MAX_CLOUD_CACHE_THUMB_BYTES) {
      const sourceFile = new File([blob], `cloud-source-${media.id}`, {
        type: mimeType,
        lastModified: Date.now(),
      });
      const thumbnail = await createImageThumbnailFile(sourceFile);
      if (!thumbnail.wasGenerated || !thumbnail.file.size || thumbnail.file.size > MAX_CLOUD_CACHE_THUMB_BYTES) {
        return null;
      }
      cachedBlob = thumbnail.file;
      mimeType = thumbnail.file.type || "image/jpeg";
    }

    return {
      id: media.id,
      record_id: media.record_id,
      blob: cachedBlob,
      thumbnailSource: thumbnailSource(media),
      mime_type: mimeType,
      name: "cloud-thumb-" + media.id + ".jpg",
      captured_at: media.captured_at || null,
      sort_order: media.sort_order ?? 0,
      created_at: media.created_at || null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshOneCloudOfflineCache(
  archive: CloudOfflineCacheArchiveSource,
  ownerContext: LocalArchiveOwnerContext,
  taxonomy: ProjectTaxonomyEntry[],
  options: { force?: boolean; requireCompleteMedia?: boolean; missingOnly?: boolean; stillOwner?: () => boolean } = {}
) {
  const revision = cacheRevision(archive, taxonomy);

  const existing = await getCloudOfflineCacheByCloudSource(
    archive.id,
    ownerContext
  );
  // A failed taxonomy read may populate new copies but must never replace
  // a previously readable project with incomplete classification data.
  if (existing && options.missingOnly) return;
  if (
    !options.force &&
    existing?.status === (archive.status === "ended" ? "ended" : "active") &&
    existing.source_cloud_cache_revision === revision
  ) {
    const existingDetail = await getLocalArchiveDetail(existing.id, ownerContext, true);
    const cachedAt = Date.parse(existing.updated_at || existing.source_cloud_saved_at || "");
    const hasNewerSyncedLocalCopies = Boolean(existingDetail?.records.some((record) => {
      const recordSyncAt = Date.parse(record.updated_at || record.sync?.last_sync_at || "");
      if (
        record.sync?.status === "synced" &&
        record.sync.cloud_record_id &&
        Number.isFinite(cachedAt) &&
        recordSyncAt > cachedAt
      ) return true;
      return record.images.some((image) =>
        image.sync?.status === "synced" &&
        Boolean(image.sync.cloud_media_id) &&
        Number.isFinite(cachedAt) &&
        Date.parse(image.sync.last_sync_at || "") > cachedAt
      );
    }));
    if (!hasNewerSyncedLocalCopies) return;
  }

  const [{ data: cycleRows, error: cycleError }, records] = await Promise.all([
    supabase
      .from("archive_cycles")
      .select(
        "id, archive_id, cycle_no, display_name, status, started_at, ended_at, created_at, updated_at"
      )
      .eq("archive_id", archive.id)
      .order("cycle_no", { ascending: true }),
    readCloudRecords(archive.id),
  ]);
  if (cycleError) throw cycleError;

  const media = (await readCloudMedia(records.map((record) => record.id)))
    .filter((item) => !item.type || item.type === "image");
  const reusable = new Map<string, Blob>();
  if (existing && media.length && options.force) {
    const detail = await getLocalArchiveDetail(existing.id, ownerContext, true);
    for (const row of detail?.records || []) {
      for (const image of row.images) {
        if (image.thumbnailSource && image.sync.status === "synced" &&
            image.id === "cloud_cache_media_" + image.sync.cloud_media_id &&
            image.sync.cloud_archive_id === archive.id && image.blob instanceof Blob && image.blob.size) {
          reusable.set(image.thumbnailSource, image.blob);
        }
      }
    }
  }
  const images: CloudOfflineCacheImageInput[] = [];
  for (let offset = 0; offset < media.length; offset += 6) {
    const batch = await Promise.all(
      media.slice(offset, offset + 6).map(async (item): Promise<CloudOfflineCacheImageInput | null> => {
        if (!reusable.size) return downloadThumbnail(item);
        const source = thumbnailSource(item);
        const blob = source && reusable.get(source);
        if (!blob) return downloadThumbnail(item);
        return {
          id: item.id, record_id: item.record_id, blob, thumbnailSource: source,
          mime_type: blob.type || "image/jpeg", sort_order: item.sort_order,
          created_at: item.created_at, captured_at: item.captured_at,
        };
      })
    );
    images.push(
      ...batch.filter(
        (image): image is CloudOfflineCacheImageInput => Boolean(image)
      )
    );
  }

  const cacheRecords: CloudOfflineCacheRecordInput[] = records.map((record) => ({
    id: record.id,
    cycle_id: record.cycle_id || null,
    note: record.note || "",
    record_time: record.record_time,
    created_at: record.created_at || null,
    updated_at: record.created_at || record.record_time,
    visibility: record.visibility || null,
    status_tag: record.status_tag || null,
    behavior_tags: (record.record_tags || [])
      .filter(
        (tag) =>
          tag.tag_type === "behavior" &&
          tag.is_active !== false &&
          typeof tag.tag === "string"
      )
      .map((tag) => String(tag.tag)),
  }));

  if (options.requireCompleteMedia && images.length < media.length) {
    throw new Error("云端图片缓存未完整下载，原始本地照片保持保留。");
  }

  const storedRevision = images.length < media.length
    ? `${revision}|thumbs-incomplete:${images.length}/${media.length}`
    : revision;

  if (options.stillOwner && !options.stillOwner()) return;
  await replaceCloudOfflineCache({
    cloud_archive_id: archive.id,
    owner_context: ownerContext,
    title: archive.title || "未命名项目",
    category: archive.category,
    subcategory: taxonomy.find((entry) => entry.id === archive.sub_tag_id)?.label || null,
    group_name: taxonomy.find((entry) => entry.id === archive.group_tag_id)?.label || null,
    source_cloud_sub_tag_id: archive.sub_tag_id || null,
    source_cloud_group_tag_id: archive.group_tag_id || null,
    plant_id: archive.species_id || null,
    system_name: archive.system_name || null,
    species_name: archive.species_name_snapshot || null,
    source: archive.source || null,
    planting_region: archive.planting_region || null,
    archive_summary: archive.archive_summary || null,
    cycle_enabled: Boolean(archive.cycle_enabled),
    next_cycle_name: archive.next_cycle_name || null,
    created_at: archive.created_at || null,
    updated_at: archive.updated_at || archive.last_record_time || archive.created_at || null,
    is_public: Boolean(archive.is_public),
    status: archive.status === "ended" ? "ended" : "active",
    ended_at: archive.ended_at ?? null,
    cache_revision: storedRevision,
    cycles: (cycleRows || []) as CloudOfflineCacheCycleInput[],
    records: cacheRecords,
    images,
  });
}

const ownerRefreshQueues = new Map<string, Promise<void>>();

function enqueueOwnerRefresh(ownerId: string, task: () => Promise<void>) {
  const prior = ownerRefreshQueues.get(ownerId) || Promise.resolve();
  const current = prior.catch(() => undefined).then(task);
  ownerRefreshQueues.set(ownerId, current);
  void current.finally(() => {
    if (ownerRefreshQueues.get(ownerId) === current) ownerRefreshQueues.delete(ownerId);
  }).catch(() => undefined);
  return current;
}

export function refreshCloudOfflineCacheForArchive(
  cloudArchiveId: string,
  ownerContext: LocalArchiveOwnerContext,
  stillOwner: () => boolean = () => true,
) {
  const ownerId = ownerContext?.userId?.trim();
  const archiveId = cloudArchiveId?.trim();
  if (!ownerId || !archiveId) {
    return Promise.reject(new Error("无法确认云端项目和缓存所有者。"));
  }

  return enqueueOwnerRefresh(ownerId, async () => {
    if (!stillOwner()) return;
    const { data, error } = await supabase
      .from("archives")
      .select("*")
      .eq("id", archiveId)
      .eq("user_id", ownerId)
      .is("trashed_at", null)
      .maybeSingle();
    if (error) throw error;
    if (!data || data.user_id !== ownerId) {
      throw new Error("无法确认云端项目，原始本地记录和照片保持保留。");
    }
    const taxonomy = await loadCloudProjectTaxonomy(ownerId);
    await refreshOneCloudOfflineCache(
      data as CloudOfflineCacheArchiveSource,
      ownerContext,
      taxonomy,
      { force: true, requireCompleteMedia: true, stillOwner }
    );
  });
}

export function refreshCloudOfflineCaches(
  archives: CloudOfflineCacheArchiveSource[],
  ownerContext: LocalArchiveOwnerContext | null,
  stillOwner: () => boolean = () => true,
) {
  const ownerId = ownerContext?.userId;
  if (!ownerId) return Promise.resolve();
  // Each batch can contain different projects. Serialize by owner and let
  // the per-project revision check skip copies already completed in a prior batch.
  return enqueueOwnerRefresh(ownerId, () =>
    stillOwner() ? refreshCloudOfflineCachesUnlocked(archives, ownerContext, stillOwner) : Promise.resolve()
  );
}

async function refreshCloudOfflineCachesUnlocked(
  archives: CloudOfflineCacheArchiveSource[],
  ownerContext: LocalArchiveOwnerContext,
  stillOwner: () => boolean,
) {
  const endedArchives = archives.filter((archive) => archive.status === "ended").length;
  const activeArchives = archives.length - endedArchives;
  const userId = ownerContext?.userId || null;

  console.info("[lifespace-cloud-cache]", "refresh start", {
    userId,
    cloudArchives: archives.length,
    activeArchives,
    endedArchives,
  });
  await logLifespaceStorageDiagnostic(ownerContext);
  console.info("[lifespace-cloud-cache] read-only rows before refresh", await diagnoseCloudOfflineCache(ownerContext));

  if (!ownerContext?.userId) return;

  let taxonomy: ProjectTaxonomyEntry[];
  let missingOnly = false;
  try {
    taxonomy = await loadCloudProjectTaxonomy(ownerContext.userId);
  } catch {
    missingOnly = true;
    taxonomy = typeof localStorage === "undefined" ? [] : readCloudTaxonomySnapshot(ownerContext.userId);
  }

  let successCount = 0;
  let failedCount = 0;
  for (const archive of archives) {
    try {
      if (!stillOwner()) return;
      await refreshOneCloudOfflineCache(archive, ownerContext, taxonomy, { missingOnly, stillOwner });
      successCount += 1;
      console.info("[lifespace-cloud-cache]", "archive success", {
        id: archive.id,
        status: archive.status || null,
      });
    } catch (error) {
      failedCount += 1;
      console.warn("[lifespace-cloud-cache]", "archive failed", {
        id: archive.id,
        status: archive.status || null,
        error,
      });
    }
  }

  const diagnosis = await logLifespaceStorageDiagnostic(ownerContext);
  console.info("[lifespace-cloud-cache] read-only rows after refresh", await diagnoseCloudOfflineCache(ownerContext));
  console.info("[lifespace-cloud-cache]", "refresh done", {
    userId,
    cloudArchives: archives.length,
    activeArchives,
    endedArchives,
    successCount,
    failedCount,
    cloudOfflineCacheCount: diagnosis.counts.cloudOfflineCache,
    visibleCloudCacheCount: diagnosis.counts.visibleCloudCache,
  });
}
