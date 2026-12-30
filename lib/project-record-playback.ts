import type { ArchiveCycle, ArchiveDetailArchive, RecordItem } from "@/lib/archive-detail-types";
import type { MediaItem } from "@/lib/domain-types";
import { getDayNumber } from "@/lib/archive-detail-utils";
import { formatCardDate } from "@/lib/date-time";
import { splitExperienceCardVideoText, getExperienceCardSceneTextDuration } from "@/lib/experience-card-playback";

export const UNGROUPED_PLAYBACK = "__ungrouped__";
export const ALL_PLAYBACK = "__all__";
export const PLAYBACK_PREFETCH_IMAGES = 4;
export type PlaybackCycle = Pick<ArchiveCycle, "id" | "cycle_no" | "display_name" | "started_at" | "status">;

export function projectPlaybackRecords(records: RecordItem[], owner: boolean) {
  return records.filter(record => owner || record.visibility === "public")
    .sort((a, b) => (Date.parse(a.record_time) - Date.parse(b.record_time)) || a.id.localeCompare(b.id));
}

export function projectPlaybackPeriods(cycles: PlaybackCycle[], records: RecordItem[], enabled: boolean, language: string) {
  const zh = language === "zh";
  if (!enabled) return [{ id: ALL_PLAYBACK, label: zh ? "全部记录" : "All records", start: null as string | null }];
  const ordered = cycles.slice().sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || b.cycle_no - a.cycle_no);
  const ids = new Set(ordered.map(c => c.id));
  const options = ordered.map(c => ({ id: c.id, label: c.display_name || (zh ? `第${c.cycle_no}期` : `Cycle ${c.cycle_no}`), start: c.started_at || null }));
  if (records.some(r => !r.cycle_id || !ids.has(r.cycle_id)) || !options.length) options.push({ id: UNGROUPED_PLAYBACK, label: zh ? "未分期" : "Unassigned", start: null });
  return options;
}

export function selectProjectPlaybackRecords(records: RecordItem[], cycles: PlaybackCycle[], periodId: string) {
  if (periodId === ALL_PLAYBACK) return records;
  const known = new Set(cycles.map(c => c.id));
  return periodId === UNGROUPED_PLAYBACK
    ? records.filter(r => !r.cycle_id || !known.has(r.cycle_id))
    : records.filter(r => r.cycle_id === periodId);
}

function imageMedia(media: MediaItem) {
  const mime = String(media.mime_type || "").toLowerCase();
  const type = String(media.type || "").toLowerCase();
  return (mime ? mime.startsWith("image/") : !type || type === "image" || type === "photo") &&
    Boolean(media.display_thumb_url || media.display_url);
}

export type ProjectPlaybackScene = {
  id: string; text: string; date: string; duration: number;
  image: { id: string; thumb: string; full: string } | null;
  imageIndex: number; imageCount: number;
};

export function buildProjectPlaybackScenes(archive: Pick<ArchiveDetailArchive, "created_at">, records: RecordItem[], timelineStart: string | null, language: string): ProjectPlaybackScene[] {
  const mediaByRecord = records.map(record => {
    const seen = new Set<string>();
    return (record.media || []).filter(m => {
      if (!imageMedia(m) || seen.has(m.id)) return false;
      seen.add(m.id); return true;
    }).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  });
  const total = mediaByRecord.reduce((sum, media) => sum + media.length, 0);
  // Match the details timeline: the oldest visible record, not project creation
  // or the selected cycle start, is day one (including backdated records).
  const start = timelineStart || records[0]?.record_time || archive.created_at;
  let offset = 0;
  return records.flatMap((record, recordIndex) => {
    const media = mediaByRecord[recordIndex];
    const chunks = splitExperienceCardVideoText(record.note);
    const day = start ? getDayNumber(start, record.record_time) : 1;
    const date = [language === "zh" ? `第${day}天` : `Day ${day}`, formatCardDate(record.record_time)].filter(Boolean).join(" · ");
    const scenes = Array.from({ length: Math.max(chunks.length, media.length, 1) }, (_, i) => {
      const image = media[Math.min(i, media.length - 1)];
      const text = chunks[Math.min(i, chunks.length - 1)] || "";
      return {
        id: `${record.id}:${i}`, text, date,
        duration: image ? 3 : text ? getExperienceCardSceneTextDuration(text) : 3.8,
        image: image ? { id: image.id, thumb: image.display_thumb_url || image.display_url!, full: image.display_url || image.display_thumb_url! } : null,
        imageIndex: image ? offset + Math.min(i + 1, media.length) : offset,
        imageCount: total,
      };
    });
    offset += media.length;
    return scenes;
  });
}

export function projectPlaybackTimeline(scenes: ProjectPlaybackScene[]) {
  let duration = 0;
  const ends = scenes.map(scene => duration += scene.duration);
  return { duration, ends };
}

export function projectPlaybackIndex(ends: number[], playhead: number) {
  let low = 0, high = ends.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (playhead < ends[mid]) high = mid; else low = mid + 1;
  }
  return ends.length ? low : -1;
}

/** Current image plus at most four distinct following images; never mount the entire album. */
export function projectPlaybackImageWindow(scenes: ProjectPlaybackScene[], index: number) {
  const images = new Map<string, NonNullable<ProjectPlaybackScene["image"]>>();
  for (let i = Math.max(0, index); i < scenes.length && images.size < PLAYBACK_PREFETCH_IMAGES + 1; i++) {
    const image = scenes[i].image;
    if (image && !images.has(image.id)) images.set(image.id, image);
  }
  return [...images.values()];
}
