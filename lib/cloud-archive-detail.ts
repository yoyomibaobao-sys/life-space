import { supabase } from "@/lib/supabase";
import { attachMediaDisplayUrls, resolveMediaDisplayPairs } from "@/lib/media-urls";
import { getCloudArchiveCategoryDepths } from "@/lib/archive-category-settings";
import type { ArchiveCycle, ArchiveDetailArchive, RecordItem, RecordQueryRow, RecordTagRow } from "@/lib/archive-detail-types";
import type { MediaItem } from "@/lib/domain-types";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";

export type ReadonlyPublicProjectSummary = Pick<DiscoveryProjectFeedItem,
  "archive_id" | "archive_title" | "profile_display_name" | "system_name" |
  "display_image_url" | "card_summary">;

/** On-demand playback only: the normal timeline stays unchanged. Re-read the
 * allowed metadata in pages; reuse matching URLs, not stale record content. */
export async function loadCompleteProjectPlaybackRecords(
  archive: Pick<ArchiveDetailArchive, "id" | "user_id">,
  isOwner: boolean,
  loaded: RecordItem[],
  signal: AbortSignal,
  client: typeof supabase = supabase,
): Promise<RecordItem[]> {
  if (isOwner) {
    const verified = await client.auth.getUser();
    if (verified.error || verified.data.user?.id !== archive.user_id) throw Error("playback_owner_unverified");
  }
  const authorizedArchive = await client.from("archives").select("id,user_id,is_public,trashed_at").eq("id", archive.id).abortSignal(signal).maybeSingle();
  if (authorizedArchive.error || !authorizedArchive.data || authorizedArchive.data.trashed_at ||
      (isOwner ? authorizedArchive.data.user_id !== archive.user_id : !authorizedArchive.data.is_public)) throw Error("playback_archive_unavailable");
  let countQuery = client.from("records").select("id", { count: "exact", head: true }).eq("archive_id", archive.id).is("trashed_at", null);
  if (!isOwner) countQuery = countQuery.eq("visibility", "public");
  const countResult = await countQuery.abortSignal(signal);
  if (countResult.error || countResult.count == null || signal.aborted) throw Error("playback_count_unavailable");
  const cached = new Map(loaded.flatMap(record => (record.media || []).map(media => [media.id, media] as const)));
  const records: RecordItem[] = [];
  const pageSize = 200;
  for (let from = 0; from < countResult.count; from += pageSize) {
    if (signal.aborted) throw Error("playback_cancelled");
    let query = client.from("records").select("id,cycle_id,note,record_time,visibility,status_tag,media!media_record_id_fkey(id,record_id,user_id,type,mime_type,sort_order,url,thumb_url,storage_path,thumb_path)")
      .eq("archive_id", archive.id).is("trashed_at", null).order("record_time", { ascending: true }).order("id", { ascending: true }).range(from, from + pageSize - 1);
    if (!isOwner) query = query.eq("visibility", "public");
    const result = await query.abortSignal(signal);
    if (result.error || signal.aborted) throw Error("playback_records_unavailable");
    const rows = (result.data || []) as (RecordQueryRow & { media?: MediaItem[] })[];
    if (rows.some(row => !Array.isArray(row.media))) throw Error("playback_media_unavailable");
    const media = rows.flatMap(row => row.media || []);
    const byRecord = new Map<string, MediaItem[]>();
    const pending: MediaItem[] = [];
    const append = (item: MediaItem) => {
      if (item.record_id) byRecord.set(item.record_id, [...(byRecord.get(item.record_id) || []), item]);
    };
    for (const item of media) {
      const previous = cached.get(item.id);
      if (previous && previous.record_id === item.record_id && previous.storage_path === item.storage_path &&
          previous.thumb_path === item.thumb_path && previous.url === item.url && previous.thumb_url === item.thumb_url &&
          (previous.display_url || previous.display_thumb_url)) {
        append({ ...item, display_url: previous.display_url, display_thumb_url: previous.display_thumb_url });
      } else pending.push(item);
    }
    for (let i = 0; i < pending.length; i += 100) {
      if (signal.aborted) throw Error("playback_cancelled");
      for (const item of await attachMediaDisplayUrls(client, pending.slice(i, i + 100))) append(item);
    }
    records.push(...rows.map(row => ({ ...row, media: byRecord.get(row.id) || [] })));
  }
  if (signal.aborted || records.length !== countResult.count || new Set(records.map(r => r.id)).size !== records.length) throw Error("playback_records_changed");
  if (isOwner) {
    const verified = await client.auth.getUser();
    if (verified.error || verified.data.user?.id !== archive.user_id) throw Error("playback_owner_unverified");
  }
  return records;
}

// Used by the website and the bundled Android controller. This module has no
// Next route or document dependency; Supabase RLS remains the access boundary.
export async function loadCloudArchiveTimeline(
  archiveId: string,
  isOwner: boolean,
  client: typeof supabase = supabase,
) {
  const cycleQuery = client.from("archive_cycles")
    .select("id, archive_id, cycle_no, display_name, status, started_at, ended_at, created_at, updated_at")
    .eq("archive_id", archiveId).order("cycle_no", { ascending: false });

  let query = client.from("records")
    .select("*, record_tags (tag, tag_type, source, is_active), media!media_record_id_fkey(*)")
    .eq("archive_id", archiveId).order("record_time", { ascending: false });
  if (!isOwner) query = query.eq("visibility", "public");
  const [recordResult, cycleResult] = await Promise.all([query, cycleQuery]);
  if (cycleResult.error) throw cycleResult.error;
  if (recordResult.error) throw recordResult.error;
  return formatTimeline(client, recordResult.data || [], cycleResult.data || []);
}

type TimelineRow = RecordQueryRow & { media?: MediaItem[] };

// Ephemeral only. A row object is reused only after the owner RPC confirms its
// full version (including all media). Changed rows always get a new object.
let prepared = new WeakMap<TimelineRow, { until: number; media: MediaItem[] }>();

async function formatTimeline(client: typeof supabase, rows: TimelineRow[], cycles: ArchiveCycle[], warm = false) {
  const mediaMap = new Map<string, MediaItem[]>();
  if (rows.length) {
    const now = Date.now();
    const missing = rows.filter(row => {
      const ready = prepared.get(row);
      if (!ready || ready.until <= now) return true;
      mediaMap.set(row.id, ready.media);
      return false;
    });
    let sources = missing.flatMap(row => row.media ?? []);
    if (rows.some(row => !Array.isArray(row.media))) {
      const fallback = await client.from("media").select("*").in("record_id", rows.map(row => row.id));
      if (fallback.error) throw fallback.error;
      sources = (fallback.data || []) as MediaItem[];
    }
    const media = sources.length ? await attachMediaDisplayUrls(client, sources) : [];
    for (const item of media) {
      if (!item.record_id) continue;
      mediaMap.set(item.record_id, [...(mediaMap.get(item.record_id) || []), item]);
    }
    if (warm) {
      for (const row of missing) {
        const items = mediaMap.get(row.id);
        if (items?.length && items.length === row.media?.length && items.every(item => item.display_url)) {
          prepared.set(row, { until: Date.now() + 30000, media: items });
        }
      }
    }
  }
  const records: RecordItem[] = rows.map((row) => {
    const tags = row.record_tags || [];
    const active = tags.filter((tag): tag is RecordTagRow & { tag: string } =>
      tag.tag_type === "behavior" && tag.is_active !== false && typeof tag.tag === "string");
    const display = Array.from(new Set(active.map((tag) => tag.tag)));
    return {
      ...row,
      media: mediaMap.get(row.id) || [],
      parsed_actions: display,
      display_tags: display,
      user_behavior_tags: Array.from(new Set(active.filter((tag) => tag.source === "user").map((tag) => tag.tag))),
    };
  });
  return { records, cycles };
}

type Entry = [string, string, TimelineRow | null];
type Snapshot = { archive: ArchiveDetailArchive; cycles: ArchiveCycle[]; entries: Entry[] };
type CachedRow = { version: string; row: TimelineRow };
const unavailable = new WeakSet<typeof supabase>();
// Snapshot lifetime follows the exact owner RPC result, including row and media versions.
type OwnerPreview = { archive: ArchiveDetailArchive; records: RecordItem[]; cycles: ArchiveCycle[]; until: number };
let previews = new WeakMap<Map<string, CachedRow>, OwnerPreview>();

export function readOwnerPreview(archiveId:string, userId:string, client:typeof supabase = supabase) {
  const rows = sessions.get(client)?.get(userId + ":" + archiveId);
  const preview = rows && previews.get(rows);
  return preview && preview.until > Date.now() && preview.archive.id === archiveId &&
    preview.archive.user_id === userId && !preview.archive.trashed_at ? preview : undefined;
}

export function invalidateOwnerPreview(archiveId:string, userId:string) {
  const rows = sessions.get(supabase)?.get(userId + ":" + archiveId);
  if (rows) previews.delete(rows);
}

let sessions = new WeakMap<typeof supabase, Map<string, Map<string, CachedRow>>>();

export function clearOwnerTimelineCache() {
  previews = new WeakMap();
  sessions = new WeakMap();
  prepared = new WeakMap();
}

export async function prepareOwnerTimeline(archiveId: string, userId: string, signal: AbortSignal, client: typeof supabase = supabase) {
  if (signal.aborted) return;
  await readDelta(client, archiveId, userId, signal);
}

async function readDelta(client: typeof supabase, archiveId: string, userId: string, signal?: AbortSignal) {
  if (unavailable.has(client) || typeof client.rpc !== "function") return undefined;
  let cache = sessions.get(client);
  if (!cache) {
    cache = new Map();
    sessions.set(client, cache);
  }
  const key = userId + ":" + archiveId;
  const previous = cache.get(key);
  const known = Object.fromEntries(Array.from(previous || [], ([id, item]) => [id, item.version]));
  const query = client.rpc("owner_record_delta", { p_archive: archiveId, p_known: known });
  const result = await (signal ? query.abortSignal(signal) : query);
  if (signal && (signal.aborted || sessions.get(client) !== cache || cache.get(key) !== previous)) return undefined;
  if (result.error) {
    if (["PGRST202", "42883"].includes(result.error.code)) {
      unavailable.add(client);
      return undefined;
    }
    throw result.error;
  }
  const snapshot = result.data as Snapshot | null;
  if (!snapshot || snapshot.archive?.id !== archiveId || snapshot.archive.user_id !== userId || snapshot.archive.trashed_at) {
    cache.delete(key);
    return null;
  }
  if (!Array.isArray(snapshot.entries) || !Array.isArray(snapshot.cycles)) return undefined;
  const current = new Map<string, CachedRow>();
  const rows: TimelineRow[] = [];
  for (const [id, version, changed] of snapshot.entries) {
    const old = previous?.get(id);
    const row = changed ?? (old?.version === version ? old?.row : undefined);
    if (!row || row.id !== id || row.archive_id !== archiveId || current.has(id) ||
        !Array.isArray(row.media) || !Array.isArray(row.record_tags)) return undefined;
    current.set(id, { version, row });
    rows.push(row);
  }
  cache.delete(key);
  if (current.size <= 1000) cache.set(key, current);
  if (cache.size > 5) cache.delete(cache.keys().next().value!);
  const timeline = { archive: snapshot.archive, ...await formatTimeline(client, rows, snapshot.cycles, Boolean(signal)) };
  if (signal && !signal.aborted && cache.get(key) === current && sessions.get(client) === cache) {
    previews.set(current, { ...timeline, until: Date.now() + 10000 });
  }
  return timeline;
}

// Read children through their owner-scoped parent, under the same RLS snapshot.
async function readOwnerTimeline(client: typeof supabase, archiveId: string, userId: string) {
  const result = await client.from("archives")
    .select(`*,
      records!records_archive_id_fkey(*, record_tags(tag, tag_type, source, is_active), media!media_record_id_fkey(*)),
      archive_cycles!archive_cycles_archive_id_fkey(id, archive_id, cycle_no, display_name, status, started_at, ended_at, created_at, updated_at)`)
    .eq("id", archiveId).eq("user_id", userId).is("trashed_at", null)
    .order("record_time", { referencedTable: "records", ascending: false })
    .order("cycle_no", { referencedTable: "archive_cycles", ascending: false })
    .maybeSingle();
  if (result.error) throw result.error;
  const data = result.data as (ArchiveDetailArchive & {
    records?: TimelineRow[]; archive_cycles?: ArchiveCycle[];
  }) | null;
  if (!data || data.id !== archiveId || data.user_id !== userId || data.trashed_at) return null;
  const { records, archive_cycles: cycles, ...archive } = data;
  const timeline = Array.isArray(records) && Array.isArray(cycles)
    ? await formatTimeline(client, records, cycles)
    : await loadCloudArchiveTimeline(archiveId, true, client);
  return { archive, ...timeline };
}

export async function loadCloudArchiveDetail(
  archiveId: string,
  userId: string,
  client: typeof supabase = supabase,
) {
  const [detail, profileResult, subTags, groupTags, depths] = await Promise.all([
    readDelta(client, archiveId, userId).then(value => value === undefined ? readOwnerTimeline(client, archiveId, userId) : value),
    client.from("public_profiles").select("username").eq("id", userId).maybeSingle(),
    client.from("sub_tags").select("id, user_id, name, category").eq("user_id", userId).order("created_at", { ascending: true }),
    client.from("group_tags").select("id, user_id, name, sub_tag_id").eq("user_id", userId).order("created_at", { ascending: true }),
    getCloudArchiveCategoryDepths(userId),
  ]);
  if (!detail) return null;
  if (profileResult.error) throw profileResult.error;
  if (subTags.error) throw subTags.error;
  if (groupTags.error) throw groupTags.error;
  return {
    ...detail,
    username: profileResult.data?.username || "",
    subTags: subTags.data || [],
    groupTags: groupTags.data || [],
    depths,
  };
}

// A followed project's URL is not necessarily in the home feed or the
// signed-in owner's cloud list. Resolve the archive before choosing the
// Android owner controller or the existing public read-only presentation.
export async function resolveCloudArchiveRoute(
  archiveId: string,
  client: typeof supabase = supabase,
): Promise<{ ownerId: string; publicSummary: ReadonlyPublicProjectSummary | null } | null> {
  const result = await client.from("archives")
    .select("id, user_id, title, system_name, species_name_snapshot, archive_summary, is_public, trashed_at, cover_image_url, cover_image_path, cover_thumb_path")
    .eq("id", archiveId).maybeSingle();
  if (result.error) throw result.error;
  const archive = result.data;
  if (!archive || archive.trashed_at) return null;
  if (!archive.is_public) return { ownerId: archive.user_id, publicSummary: null };

  const [profile, covers] = await Promise.all([
    client.from("public_profiles").select("username").eq("id", archive.user_id).maybeSingle(),
    resolveMediaDisplayPairs(client, [{
      url: archive.cover_image_url,
      path: archive.cover_image_path,
      thumb_path: archive.cover_thumb_path,
    }]),
  ]);
  if (profile.error) throw profile.error;
  return {
    ownerId: archive.user_id,
    publicSummary: {
      archive_id: archive.id,
      archive_title: archive.title,
      profile_display_name: profile.data?.username || null,
      system_name: archive.system_name || archive.species_name_snapshot || null,
      display_image_url: covers[0]?.display_thumb_url || covers[0]?.display_url || archive.cover_image_url || null,
      card_summary: archive.archive_summary || null,
    },
  };
}
