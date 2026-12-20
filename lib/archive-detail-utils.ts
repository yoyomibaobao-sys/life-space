import { getArchiveNamePlaceholder } from "@/lib/archive-categories";
export { RECORD_TAG_OPTIONS } from "@/lib/record-tags";
import type {
  ArchiveDetailArchive,
  LightboxImage,
  PlantSpeciesLite,
} from "@/lib/archive-detail-types";
import type { MediaItem } from "@/lib/domain-types";
import { formatPreciseDateTime } from "@/lib/date-time";


export function formatDate(value?: string | null) {
  return formatPreciseDateTime(value);
}

export function formatDateTime(value?: string | null) {
  return formatPreciseDateTime(value);
}

function getLocalDayStartTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Count calendar dates: local midnights can be 23 or 25 hours apart at DST changes.
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getDayNumber(start: string, current: string) {
  const startDate = getLocalDayStartTime(start);
  const currentDate = getLocalDayStartTime(current);

  if (startDate === null || currentDate === null) return 1;

  const diff = currentDate - startDate;
  return Math.max(1, Math.floor(diff / (1000 * 60 * 60 * 24)) + 1);
}

// Use the visible timeline only, regardless of sort order or project edit time.
export function endedProjectDays(
  createdAt: string | null | undefined,
  records: readonly { record_time: string }[],
) {
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) return null;
  let latestTime = -Infinity;
  let latest: string | undefined;
  for (const record of records) {
    const time = Date.parse(record.record_time);
    if (time > latestTime) {
      latestTime = time;
      latest = record.record_time;
    }
  }
  return latest ? getDayNumber(createdAt, latest) : null;
}

export function getDisplayName(
  archive: ArchiveDetailArchive | null | undefined,
  species: PlantSpeciesLite | null | undefined
) {
  if (archive?.category === "plant") {
    return (
      archive?.species_name_snapshot ||
      species?.common_name ||
      species?.scientific_name ||
      "未命名"
    );
  }

  return (
    archive?.system_name ||
    archive?.species_name_snapshot ||
    getArchiveNamePlaceholder(archive?.category)
  );
}

export function buildMediaList(
  media: MediaItem[] | undefined,
  archiveTitle: string
): LightboxImage[] {
  return (media || [])
    .map((item) => ({
      id: item?.id,
      recordId: item?.record_id,
      url: item?.display_url || item?.display_thumb_url,
    }))
    .filter((item): item is typeof item & { url: string } => Boolean(item.url))
    .map((item, index: number) => ({
      id: item.id,
      recordId: item.recordId,
      url: item.url,
      alt: `${archiveTitle} 图片 ${index + 1}`,
    }));
}

type TouchPointList = {
  length: number;
  [index: number]: { clientX: number; clientY: number } | undefined;
};

export function getTouchDistance(touches: TouchPointList) {
  if (touches.length < 2) return null;

  const first = touches[0];
  const second = touches[1];

  if (!first || !second) return null;

  return Math.hypot(
    second.clientX - first.clientX,
    second.clientY - first.clientY
  );
}

export function smallActionButtonStyle(
  background = "#fff",
  color = "#667066",
  border = "#dfe5dc"
) {
  return {
    fontSize: 12,
    padding: "6px 10px",
    borderRadius: 999,
    border: `1px solid ${border}`,
    background,
    color,
    cursor: "pointer",
  } as const;
}
