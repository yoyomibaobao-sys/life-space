"use client";

import MobileNetworkUnavailableState from "@/components/mobile/MobileNetworkUnavailableState";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/navigation/InternalLink";
import ExperienceCardListCard from "@/components/experience-card/ExperienceCardListCard";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import SavedGuideStatus from "@/components/plant-detail/SavedGuideStatus";
import UiIcon from "@/components/ui/UiIcon";
import { useParams, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { formatCardDate } from "@/lib/date-time";
import { hydrateExperienceCardListItems } from "@/lib/experience-cards";
import { guideAssociationPreview } from "@/lib/guide-association-limits";
import { scanGuidePages } from "@/lib/guide-association-pages";
import type { ExperienceCardListItem, ExperienceCardRow } from "@/lib/experience-card-types";
import { guideText, guideTextItems } from "@/lib/guide-content-display";
import { getEnvironmentDetailItems, getEnvironmentTags } from "@/lib/plant-env";
import { getPlantGrowthTypeLabel } from "@/lib/plant-shared";
import { plantPhCard } from "@/lib/plant-detail-utils";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import {
  loadPlantBasicOverviewsCompat,
  loadPublicPlantCatalogDetail,
  type PublicPlantCatalogRow,
} from "@/lib/plant-guide-compat";
import { isMissingDatabaseFunction } from "@/lib/supabase-schema-compat";
import { isStrongSystemNameAliasRelationType } from "@/lib/system-name-candidates";
import { readMemberGuideDetail, rememberMemberGuideDetail } from "@/lib/member-guide-cache";
import { getOfflinePlantCategory, getOfflineGuideOverview, rememberGuideDirectory, type OfflineGuideDirectoryEntry } from "@/lib/offline-guide-directory";
import type { TranslationDictionary } from "@/lib/i18n";
import { appCardDate } from "@/components/ui/AppCardContext";
import { useWeb } from "@/components/ui/WebCards";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { buildLoginHref, getCurrentInternalPath } from "@/lib/auth-return";
import { GUIDE_INTERESTS_CHANGED } from "@/lib/guide-interests";
import { useGuideInterestRefresh } from "@/lib/use-guide-interest-refresh";
import type {
  ActionMessage,
  PlantAliasRow,
  PlantCareGuideRow,
  PlantParametersRow,
  PlantRelatedArchiveItem,
  PlantSpeciesI18nRow,
  PlantSpeciesRow,
} from "@/lib/plant-detail-types";
import styles from "./page.module.css";
import { plantGuideThumbnail } from "@/lib/plant-guide-thumbnail";

type PlantGrowthCycleRow = {
  species_id: string;
  germination_days?: number | null;
  seedling_days?: number | null;
  vegetative_days?: number | null;
  flowering_days?: number | null;
  harvest_days?: number | null;
  cycle_unit?: "day" | "year" | "hidden" | null;
  cycle_min?: number | null;
  cycle_max?: number | null;
  cycle_note?: string | null;
};

type RelatedArchiveSourceRow = {
  id: string;
  user_id?: string | null;
  title?: string | null;
  system_name?: string | null;
  species_id?: string | null;
  species_name_snapshot?: string | null;
  is_public?: boolean | null;
  status?: string | null;
  ended_at?: string | null;
  help_status?: string | null;
  cover_image_url?: string | null;
  cover_image_path?: string | null;
  cover_thumb_path?: string | null;
  created_at?: string | null;
};

type RelatedArchiveRecordRow = {
  id?: string | null;
  archive_id?: string | null;
  note?: string | null;
  record_time?: string | null;
  primary_image_url?: string | null;
};

type RelatedArchiveMediaRow = {
  record_id?: string | null;
  url?: string | null;
  thumb_url?: string | null;
  storage_path?: string | null;
  thumb_path?: string | null;
};

type PlantAliasSearchRow = PlantAliasRow & {
  relation_type?: string | null;
};

type PlantDetailTab = "guide" | "experience" | "records";

type PlantExperienceCardItem = ExperienceCardListItem;
type PlantCopy = TranslationDictionary["plant"];
type PlantDetailCopy = PlantCopy["detail"];

const RELATED_ARCHIVE_LIMIT = 24;

function isEmpty(value: unknown) {
  return value === null || value === undefined || value === "";
}

function hasText(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function formatRange(
  min: unknown,
  max: unknown,
  copy: PlantDetailCopy,
  suffix = ""
) {
  if (isEmpty(min) && isEmpty(max)) return null;

  if (!isEmpty(min) && !isEmpty(max)) {
    if (String(min) === String(max)) return `${min}${suffix}`;
    return `${min}–${max}${suffix}`;
  }

  if (!isEmpty(min)) {
    return `${copy.range_min_prefix}${min}${suffix}${copy.range_min_suffix}`;
  }
  return `${copy.range_max_prefix}${max}${suffix}${copy.range_max_suffix}`;
}

function scoreLabel(value: unknown) {
  if (isEmpty(value)) return null;
  return `${value}/10`;
}

function difficultyMeta(value: unknown, copy: PlantDetailCopy) {
  if (isEmpty(value)) return null;

  const score = Number(value);
  if (Number.isNaN(score)) return null;

  if (score <= 1) return { rating: 0, label: copy.difficulty_wild, detail: `${score}/10` };
  if (score <= 3) return { rating: 1, label: copy.difficulty_very_easy, detail: `${score}/10` };
  if (score <= 5) return { rating: 2, label: copy.difficulty_easy, detail: `${score}/10` };
  if (score <= 7) return { rating: 3, label: copy.difficulty_moderate, detail: `${score}/10` };
  if (score <= 9) return { rating: 4, label: copy.difficulty_hard, detail: `${score}/10` };

  return { rating: 5, label: copy.difficulty_professional, detail: `${score}/10` };
}

function localizedMapValue(labels: object, value: string) {
  return (labels as Record<string, string>)[value] || value;
}

function categoryLabel(
  value: string | null | undefined,
  labels: PlantCopy["categories"],
  uncategorized: string
) {
  if (!value) return uncategorized;
  return localizedMapValue(labels, value);
}

function subCategoryLabel(
  value: string | null | undefined,
  labels: PlantCopy["subcategories"]
) {
  if (!value) return "";
  return localizedMapValue(labels, value);
}

function uniqueTextList(items: unknown[]) {
  const seen = new Set<string>();

  return items
    .map((item) => String(item ?? "").trim())
    .filter((item) => {
      if (!item) return false;

      const key = item.toLowerCase();
      if (seen.has(key)) return false;

      seen.add(key);
      return true;
    });
}

function buildPlantNameTerms(
  plant: PlantSpeciesRow | null,
  i18nRows: PlantSpeciesI18nRow[],
  aliasRows: PlantAliasSearchRow[]
) {
  return uniqueTextList([
    plant?.common_name,
    plant?.scientific_name,
    ...i18nRows.map((item) => item.common_name),
    ...aliasRows
      .filter((item) => isStrongSystemNameAliasRelationType(item.relation_type))
      .map((item) => item.alias_name),
  ]).slice(0, 8);
}

function buildArchiveMatchFilter(plantId: string, terms: string[]) {
  const filters = ["species_id.eq." + plantId];
  for (const term of new Set(terms.map(name => name.trim()).filter(Boolean))) {
    // Only legacy projects without a species ID may use an exact guide name.
    const value = JSON.stringify(term);
    filters.push("and(species_id.is.null,system_name.eq." + value + ")");
    filters.push("and(species_id.is.null,system_name.is.null,species_name_snapshot.eq." + value + ")");
  }
  return filters.join(",");
}

async function buildArchiveItemsFromRows(
  rows: RelatedArchiveSourceRow[],
  currentUserId?: string | null,
  options: { recordScope?: "public" | "all" } = {}
) {
  const archiveIds = uniqueTextList(rows.map((row) => row.id));
  const publicRecordCountMap = new Map<string, number>();
  const latestPublicRecordMap = new Map<string, RelatedArchiveRecordRow>();
  const latestPublicMediaMap = new Map<string, RelatedArchiveMediaRow>();

  if (archiveIds.length > 0) {
    const recordQuery = options.recordScope === "all"
      ? supabase.from("records")
          .select("id, archive_id, note, record_time, primary_image_url")
          .in("archive_id", archiveIds)
      : (supabase as any).from("public_guide_record_projection")
          .select("id, archive_id, note, record_time, primary_image_url, visibility, created_at")
          .in("archive_id", archiveIds)
          .eq("visibility", "public");
    const { data: recordRows, error } = await recordQuery
      .order("record_time", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false, nullsFirst: false });

    if (error) {
      console.error("load related archive records error:", error);
    } else {
      const relatedRecords = (recordRows || []) as RelatedArchiveRecordRow[];
      relatedRecords.forEach((record) => {
        if (!record.archive_id) return;

        publicRecordCountMap.set(
          record.archive_id,
          (publicRecordCountMap.get(record.archive_id) || 0) + 1
        );

        if (!latestPublicRecordMap.has(record.archive_id)) {
          latestPublicRecordMap.set(record.archive_id, record);
        }
      });

      const latestRecordIds = Array.from(latestPublicRecordMap.values())
        .map((record) => record.id)
        .filter((recordId): recordId is string => Boolean(recordId));

      if (latestRecordIds.length > 0) {
        const { data: mediaRows, error: mediaError } = await supabase
          .from("media")
          .select("record_id, url, thumb_url, storage_path, thumb_path, sort_order, created_at")
          .in("record_id", latestRecordIds)
          .eq("type", "image")
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true });

        if (mediaError) {
          console.error("load related archive media error:", mediaError);
        } else {
          ((mediaRows || []) as RelatedArchiveMediaRow[]).forEach((media) => {
            if (!media.record_id || latestPublicMediaMap.has(media.record_id)) return;
            latestPublicMediaMap.set(media.record_id, media);
          });
        }
      }
    }
  }

  return rows.map((row) => {
    const latestRecord = latestPublicRecordMap.get(row.id);
    const latestMedia = latestRecord?.id
      ? latestPublicMediaMap.get(latestRecord.id)
      : null;

    return {
      archive_id: row.id,
      user_id: row.user_id,
      archive_title: row.title,
      system_name: row.system_name,
      species_id: row.species_id,
      species_name_snapshot: row.species_name_snapshot,
      archive_is_public: row.is_public,
      is_own_archive: Boolean(currentUserId && row.user_id === currentUserId),
      archive_status: row.status,
      ended_at: row.ended_at,
      archive_help_status: row.help_status,
      cover_image_url: row.cover_image_url,
      cover_image_path: row.cover_image_path,
      cover_thumb_path: row.cover_thumb_path,
      public_record_count: publicRecordCountMap.get(row.id) || 0,
      last_public_record_time: latestRecord?.record_time || null,
      last_public_record_note: latestRecord?.note || null,
      last_public_record_image_url:
        latestRecord?.primary_image_url || latestMedia?.url || null,
      last_public_record_image_path: latestMedia?.storage_path || null,
      last_public_record_thumb_path: latestMedia?.thumb_path || null,
    } satisfies PlantRelatedArchiveItem;
  });
}

function mergeRelatedArchiveItems(items: PlantRelatedArchiveItem[]) {
  const itemMap = new Map<string, PlantRelatedArchiveItem>();

  items.forEach((item) => {
    const previous = itemMap.get(item.archive_id);

    if (!previous) {
      itemMap.set(item.archive_id, item);
      return;
    }

    itemMap.set(item.archive_id, {
      ...item,
      ...previous,
      archive_is_public: previous.archive_is_public ?? item.archive_is_public ?? null,
      is_own_archive: Boolean(previous.is_own_archive || item.is_own_archive),
    });
  });

  return Array.from(itemMap.values()).slice(0, RELATED_ARCHIVE_LIMIT);
}

async function hydrateRelatedArchiveImages(archives: PlantRelatedArchiveItem[]) {
  const archiveCount = archives.length;
  const displayPairs = await resolveMediaDisplayPairs(supabase, [
    ...archives.map((archive) => ({
      url: archive.cover_image_url,
      path: archive.cover_image_path,
      thumb_path: archive.cover_thumb_path,
    })),
    ...archives.map((archive) => ({
      url: archive.last_public_record_image_url,
      path: archive.last_public_record_image_path,
      thumb_path: archive.last_public_record_thumb_path,
    })),
  ]);
  const coverImagePairs = displayPairs.slice(0, archiveCount);
  const lastRecordImagePairs = displayPairs.slice(archiveCount);

  return archives.map((archive, index) => ({
    ...archive,
    display_cover_image_url:
      coverImagePairs[index]?.display_thumb_url ||
      coverImagePairs[index]?.display_url ||
      null,
    display_last_public_record_image_url:
      lastRecordImagePairs[index]?.display_thumb_url ||
      lastRecordImagePairs[index]?.display_url ||
      null,
  }));
}

function TextBlock({ text }: { text?: string | null }) {
  if (!hasText(text)) return null;

  return (
    <div className={styles.textBlock}>
      {text}
    </div>
  );
}

function splitGuideItems(...values: unknown[]) {
  // Separate editorial fields can give identical wording a different purpose.
  return values.flatMap(guideTextItems);
}

function formatShortDate(value?: string | null) {
  return formatCardDate(value) || null;
}

function Card({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string | null;
}) {
  if (
    value === null ||
    value === undefined ||
    value === "" ||
    value === false
  ) {
    return null;
  }

  return (
    <div className={styles.parameterCard}>
      <div className={styles.parameterLabel}>
        {label}
      </div>
      <div className={styles.parameterValue}>{value}</div>
      {hint && <div style={{ marginTop: 4, color: "#999", fontSize: 12 }}>{hint}</div>}
    </div>
  );
}

function StarRating({ rating }: { rating: number }) {
  return (
    <span
      aria-label={`${rating} / 5`}
      style={{ display: "inline-flex", alignItems: "center", gap: 1 }}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <UiIcon
          key={index}
          name={index < rating ? "star-filled" : "star"}
          size={13}
          strokeWidth={1.6}
        />
      ))}
    </span>
  );
}

function Subsection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  if (!children) return null;

  return (
    <div className={styles.subsection}>
      <h3 className={styles.subsectionTitle}>
        {title}
      </h3>
      {children}
    </div>
  );
}

function GuideList({ items }: { items: string[] }) {
  if (items.length === 0) return null;

  return (
    <div className={styles.guideList}>
      {items.map((item, index) => (
        <div
          key={index}
          style={{
            display: "grid",
            gridTemplateColumns: "10px minmax(0, 1fr)",
            gap: 8,
            alignItems: "start",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 5,
              height: 5,
              marginTop: 10,
              borderRadius: 999,
              background: "#7b9474",
            }}
          />
          <span style={{ minWidth: 0, overflowWrap: "break-word", whiteSpace: "pre-line" }}>
            {item}
          </span>
        </div>
      ))}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  if (!children) return null;

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function TempCard({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  if (!value) return null;
  return <Card label={label} value={value} />;
}
function toPositiveDay(value: unknown) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return null;
  return Math.round(numberValue);
}

function toPositiveNumber(value: unknown) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return null;
  return numberValue;
}

function hasMeaningfulGrowthCycle(
  cycle: PlantGrowthCycleRow | null,
  growthType?: string | null,
) {
  if (!cycle || cycle.cycle_unit === "hidden") return false;

  // Respect the editor-specified cycle unit, not a client-side species heuristic.
  if (hasText(cycle.cycle_note)) return true;

  if (cycle.cycle_unit === "year") {
    return Boolean(toPositiveNumber(cycle.cycle_min) || toPositiveNumber(cycle.cycle_max));
  }

  return [
    cycle.germination_days,
    cycle.seedling_days,
    cycle.vegetative_days,
    cycle.flowering_days,
    cycle.harvest_days,
  ].some((value) => toPositiveDay(value) !== null);
}

function GrowthCycleBlock({
  cycle,
  growthType,
  copy,
}: {
  cycle: PlantGrowthCycleRow | null;
  growthType?: string | null;
  copy: PlantDetailCopy;
}) {
  if (!hasMeaningfulGrowthCycle(cycle, growthType)) return null;

  if (cycle?.cycle_unit === "year") {
    const minimum = toPositiveNumber(cycle.cycle_min);
    const maximum = toPositiveNumber(cycle.cycle_max);
    const range = minimum && maximum
      ? minimum === maximum
        ? `${minimum}`
        : `${minimum}${copy.year_range_separator}${maximum}`
      : `${minimum || maximum}`;

    return (
      <div
        style={{
          display: "grid",
          gap: 9,
          padding: 15,
          border: "1px solid #dce8d5",
          borderRadius: 14,
          background: "#fbfdf9",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, color: "#555" }}>
          <span>{copy.total_cycle}</span>
          {(minimum || maximum) ? <strong style={{ color: "#315a2f", fontSize: 18 }}>
            {copy.approx_prefix}{range}{copy.year_unit}
          </strong> : null}
        </div>
        {hasText(cycle.cycle_note) ? (
          <div style={{ color: "#70806c", fontSize: 13, lineHeight: 1.7 }}>
            {cycle.cycle_note}
          </div>
        ) : null}
      </div>
    );
  }

  const rawStages = [
    {
      label: copy.growth_stages.germination,
      days: toPositiveDay(cycle?.germination_days),
    },
    {
      label: copy.growth_stages.seedling,
      days: toPositiveDay(cycle?.seedling_days),
    },
    {
      label: copy.growth_stages.vegetative,
      days: toPositiveDay(cycle?.vegetative_days),
    },
    {
      label: copy.growth_stages.flowering,
      days: toPositiveDay(cycle?.flowering_days),
    },
    {
      label: copy.growth_stages.harvest,
      days: toPositiveDay(cycle?.harvest_days),
    },
  ].filter((stage) => stage.days !== null);

  if (rawStages.length === 0) return <TextBlock text={cycle?.cycle_note} />;

  let cursor = 0;

  const stages = rawStages.map((stage) => {
    const start = cursor;
    const end = cursor + (stage.days || 0);
    cursor = end;

    return {
      ...stage,
      start,
      end,
      duration: stage.days || 0,
    };
  });

  const totalDays = stages[stages.length - 1]?.end || 0;
  if (totalDays <= 0) return null;

  const columnWidths = stages.map((stage) => Math.max(96, stage.duration * 4));
  const tableWidth = columnWidths.reduce((sum, width) => sum + width, 0);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          color: "#555",
          fontSize: 15,
        }}
      >
        <span>{copy.total_cycle}</span>
        <strong style={{ color: "#315a2f", fontSize: 18 }}>
          {copy.approx_prefix}{totalDays}{copy.day_unit}
        </strong>
      </div>

      <div
        style={{
          overflowX: "auto",
          paddingBottom: 4,
        }}
      >
        <table
          style={{
            width: tableWidth,
            minWidth: "100%",
            borderCollapse: "separate",
            borderSpacing: 0,
            tableLayout: "fixed",
            border: "1px solid #dce8d5",
            borderRadius: 16,
            overflow: "hidden",
            background: "#fbfdf9",
          }}
        >
          <colgroup>
            {stages.map((stage, index) => (
              <col
                key={`${stage.label}-block-col`}
                style={{
                  width: columnWidths[index],
                }}
              />
            ))}
          </colgroup>

          <tbody>
            <tr>
              {stages.map((stage, index) => (
                <td
                  key={`${stage.label}-block-name`}
                  style={{
                    padding: "14px 10px 12px",
                    textAlign: "center",
                    background: index % 2 === 0 ? "#eef6e9" : "#f8fbf5",
                    borderRight:
                      index === stages.length - 1 ? "none" : "1px solid #dce8d5",
                    whiteSpace: "nowrap",
                  }}
                >
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 700,
                      color: "#315a2f",
                      lineHeight: 1.5,
                    }}
                  >
                    {stage.label}
                  </div>

                  <div
                    style={{
                      marginTop: 2,
                      fontSize: 13,
                      fontWeight: 600,
                      color: "#5f7f55",
                      lineHeight: 1.5,
                    }}
                  >
                    {copy.duration_prefix}{stage.duration}{copy.duration_suffix}
                  </div>
                </td>
              ))}
            </tr>

            <tr>
              {stages.map((stage, index) => (
                <td
                  key={`${stage.label}-block-range`}
                  style={{
                    padding: "9px 10px",
                    textAlign: "center",
                    fontSize: 12,
                    color: "#777",
                    background: "#fff",
                    borderTop: "1px solid #dce8d5",
                    borderRight:
                      index === stages.length - 1 ? "none" : "1px solid #edf0e9",
                    whiteSpace: "nowrap",
                  }}
                >
                  {copy.day_range_prefix}
                  {stage.start === 0 ? 0 : stage.start + 1}–{stage.end}
                  {copy.day_range_suffix}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <TextBlock text={cycle?.cycle_note} />
    </div>
  );
}

function PlantingGuideSection({
  parameters,
  careGuide,
  copy,
}: {
  parameters: PlantParametersRow | null;
  careGuide: PlantCareGuideRow | null;
  copy: PlantDetailCopy;
}) {
  const startItems = splitGuideItems(
    careGuide?.summary,
    careGuide?.planting_guide,
    parameters?.care_note
  );
  const careItems = splitGuideItems(careGuide?.care_guide);
  const harvestItems = splitGuideItems(careGuide?.harvest_guide);
  const problemItems = splitGuideItems(careGuide?.common_problem_guide);
  const rotationItems = splitGuideItems(
    careGuide?.rotation_intercrop_guide,
    parameters?.good_companions,
    parameters?.avoid_rotation_with
  );
  const hasGuide =
    startItems.length > 0 ||
    careItems.length > 0 ||
    harvestItems.length > 0 ||
    problemItems.length > 0 ||
    rotationItems.length > 0;

  if (!hasGuide) return null;

  return (
    <Section title={copy.planting_guide}>
      {startItems.length > 0 && (
        <Subsection title={copy.start_growing}>
          <GuideList items={startItems} />
        </Subsection>
      )}
      {careItems.length > 0 && (
        <Subsection title={copy.daily_care}>
          <GuideList items={careItems} />
        </Subsection>
      )}
      {harvestItems.length > 0 && (
        <Subsection title={copy.harvest_signs}>
          <GuideList items={harvestItems} />
        </Subsection>
      )}
      {problemItems.length > 0 && (
        <Subsection title={copy.common_problems}>
          <GuideList items={problemItems} />
        </Subsection>
      )}
      {rotationItems.length > 0 && (
        <Subsection title={copy.rotation_companions}>
          <GuideList items={rotationItems} />
        </Subsection>
      )}
    </Section>
  );
}

function PlantArchiveList({
  archives,
  emptyText,
  entryLabel,
  hrefForArchive,
  countLabel,
  showOwner,
  showVisibility,
  copy,
}: {
  archives: PlantRelatedArchiveItem[];
  emptyText: string;
  entryLabel: string;
  hrefForArchive: (archive: PlantRelatedArchiveItem) => string;
  countLabel: string;
  showOwner?: boolean;
  showVisibility?: boolean;
  copy: PlantDetailCopy;
}) {
  const web = useWeb();
  if (archives.length === 0) {
    return (
      <div
        style={{
          padding: 18,
          border: "1px solid #eee",
          borderRadius: 14,
          color: "#888",
          background: "#fff",
        }}
      >
        {emptyText}
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {archives.map((archive) => {
        const imageUrl =
          archive.display_cover_image_url ||
          archive.display_last_public_record_image_url;
        const date = formatShortDate(archive.last_public_record_time);
        const latestDate = web && date ? appCardDate(date) : date;
        const metaParts = [
          showVisibility
            ? archive.archive_is_public
              ? copy.public_discovery
              : copy.private_only
            : null,
          `${countLabel} ${Number(archive.public_record_count || 0)}`,
          latestDate ? `${copy.latest_prefix}${latestDate}` : copy.no_records,
        ].filter(Boolean);

        return (
          <Link
            key={archive.archive_id}
            href={hrefForArchive(archive)}
            style={{
              display: "grid",
              gridTemplateColumns: imageUrl ? "96px minmax(0, 1fr)" : "1fr",
              gap: 12,
              padding: 14,
              border: "1px solid #eee",
              borderRadius: 14,
              background: "#fff",
              color: "inherit",
              textDecoration: "none",
            }}
          >
            {imageUrl ? (
              <img
                src={imageUrl}
                alt=""
                style={{
                  width: 96,
                  height: 96,
                  objectFit: "cover",
                  borderRadius: 10,
                  background: "#f4f6f1",
                }}
              />
            ) : null}

            <div className={web ? "web-guide-project" : undefined} style={{ minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  alignItems: "flex-start",
                }}
              >
                <div style={{ fontWeight: 700, color: "#263326" }}>
                  {archive.archive_title || copy.planting_project}
                </div>
                <span
                  style={{
                    flex: "0 0 auto",
                    color: "#2f6f35",
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {entryLabel}
                </span>
              </div>
              <div style={{ marginTop: 8, color: "#6a7564", fontSize: 13 }}>
                {metaParts.join(" · ")}
              </div>
              <div
                style={{
                  marginTop: 6,
                  color: "#555",
                  fontSize: 14,
                  lineHeight: 1.6,
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {archive.last_public_record_note || copy.no_record_summary}
              </div>
              {showOwner && archive.username ? (
                <div style={{ marginTop: 8, color: "#8a9584", fontSize: 12 }}>
                  {copy.from_prefix}{archive.username}
                </div>
              ) : null}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function PlantRecordsSection({
  parameters,
  ownArchives,
  publicArchives,
  isLoggedIn,
  copy,
}: {
  parameters: PlantParametersRow | null;
  ownArchives: PlantRelatedArchiveItem[];
  publicArchives: PlantRelatedArchiveItem[];
  isLoggedIn: boolean;
  copy: PlantDetailCopy;
}) {
  const recordFocus = guideText(parameters?.record_focus);
  const uniqueOwnArchives = Array.from(
    new Map(ownArchives.map((archive) => [archive.archive_id, archive])).values()
  );
  const uniquePublicArchives = Array.from(
    new Map(publicArchives.map((archive) => [archive.archive_id, archive])).values()
  );

  return (
    <Section title={copy.growing_records}>
      {recordFocus && (
        <Subsection title={copy.record_focus}>
          <div style={{ color: "#555", fontSize: 15, lineHeight: 1.85 }}>
            {copy.record_focus_prefix}{recordFocus}
          </div>
        </Subsection>
      )}

      <Subsection title={copy.my_related_projects}>
        {!isLoggedIn ? (
          <div
            style={{
              padding: 18,
              border: "1px solid #eee",
              borderRadius: 14,
              color: "#888",
              background: "#fff",
            }}
          >
            {copy.login_to_view_projects}
          </div>
        ) : (
          <PlantArchiveList
            archives={uniqueOwnArchives}
            emptyText={copy.own_projects_empty}
            entryLabel={copy.view_project}
            hrefForArchive={(archive) => `/archive/${archive.archive_id}`}
            countLabel={copy.record_count_label}
            showVisibility
            copy={copy}
          />
        )}
      </Subsection>

      <Subsection title={copy.public_growing_records}>
        <PlantArchiveList
          archives={uniquePublicArchives}
          emptyText={copy.public_records_empty}
          entryLabel={copy.view_public_project}
          hrefForArchive={(archive) => `/archive/${archive.archive_id}?mode=viewer`}
          countLabel={copy.public_record_count_label}
          showOwner
          copy={copy}
        />
      </Subsection>
    </Section>
  );
}

function PlantExperienceCardsSection({
  cards,
  currentUserId,
  copy,
}: {
  cards: PlantExperienceCardItem[];
  currentUserId: string | null;
  copy: PlantDetailCopy;
}) {
  const myCards = currentUserId
    ? cards.filter((card) => card.user_id === currentUserId)
    : [];
  const otherCards = cards.filter((card) => card.user_id !== currentUserId);

  function renderCards(items: PlantExperienceCardItem[], showAuthor: boolean) {
    if (items.length === 0) {
      return (
        <div style={{ padding: 14, color: "#7f8a7b", fontSize: 13 }}>
          {copy.no_experience_cards}
        </div>
      );
    }
    return (
      <div style={{ display: "grid", gap: 10 }}>
        {items.map((card) => (
          <ExperienceCardListCard
            key={card.id}
            item={card}
            dateValue={card.published_at}
            showAuthor={showAuthor}
          />
        ))}
      </div>
    );
  }

  return (
    <Section title={copy.experience_cards}>
      {currentUserId ? (
        <Subsection title={copy.my_experience_cards}>{renderCards(myCards, false)}</Subsection>
      ) : null}
      <Subsection title={copy.others_experience_cards}>
        {renderCards(otherCards, true)}
      </Subsection>
    </Section>
  );
}

function PlantTabAccessNotice({
  label,
  copy,
}: {
  label: string;
  copy: PlantDetailCopy;
}) {
  return (
    <section
      style={{
        marginTop: 16,
        padding: 18,
        border: "1px solid #e1e8dd",
        borderRadius: 16,
        background: "#fff",
        color: "#687565",
        fontSize: 14,
        lineHeight: 1.7,
      }}
    >
      {label}：{copy.plus_visible}
    </section>
  );
}

export default function PlantDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  return <PlantDetailContent id={params?.id} search={searchParams.toString()} />;
}

export function PlantDetailContent({ id, search = "", onBack, offline = false, offlineGuide, onCreate, cacheOwnerId }: {
  id?: string;
  search?: string;
  onBack?: () => void;
  offline?: boolean;
  offlineGuide?: OfflineGuideDirectoryEntry;
  cacheOwnerId?: string | null;
  onCreate?: (guide: OfflineGuideDirectoryEntry) => void;
}) {
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const { language, t } = useLanguage();
  const copy = t.plant.detail;

  const cachedPlant = useMemo(() => offlineGuide ? {
      id: offlineGuide.plantId || offlineGuide.id || id || offlineGuide.label,
      common_name: offlineGuide.label, scientific_name: offlineGuide.nameEn || null,
      slug: offlineGuide.plantSlug || null, category: getOfflinePlantCategory(offlineGuide), is_active: true,
    } as PlantSpeciesRow : null, [offlineGuide, id]);
  const [plant, setPlant] = useState<PlantSpeciesRow | null>(cachedPlant);
  const [i18n, setI18n] = useState<PlantSpeciesI18nRow[]>([]);
  const [aliases, setAliases] = useState<PlantAliasRow[]>([]);
  const [basicOverview, setBasicOverview] = useState<string | null>(() => offlineGuide ? getOfflineGuideOverview(offlineGuide, language) : null);
  const [parameters, setParameters] = useState<PlantParametersRow | null>(null);
  const [growthCycle, setGrowthCycle] = useState<PlantGrowthCycleRow | null>(null);
  const [careGuide, setCareGuide] = useState<PlantCareGuideRow | null>(null);
  const [relatedArchives, setRelatedArchives] = useState<PlantRelatedArchiveItem[]>([]);
  const [ownArchives, setOwnArchives] = useState<PlantRelatedArchiveItem[]>([]);
  const [relatedExperienceCards, setRelatedExperienceCards] = useState<PlantExperienceCardItem[]>([]);
  const [freeRelatedRecords, setFreeRelatedRecords] = useState<Array<{ id: string; archive_id: string; note: string | null }>>([]);
  const [moreFreeCards, setMoreFreeCards] = useState(false);
  const [moreFreeRecords, setMoreFreeRecords] = useState(false);
  const [activeTab, setActiveTab] = useState<PlantDetailTab>("guide");
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [hasCloudAccess, setHasCloudAccess] = useState(false);
  const [guideReadState, setGuideReadState] = useState<"loading" | "guest" | "ready" | "unavailable" | "offline">("loading");
  const [retryRevision, setRetryRevision] = useState(0);
  const observedOwner = useRef<string | null | undefined>(undefined);
  const [interestAdded, setInterestAdded] = useState(false);
  const [actionLoading, setActionLoading] = useState<"interest" | null>(null);
  const [actionMessage, setActionMessage] = useState<ActionMessage | null>(null);
  const [loading, setLoading] = useState(!cachedPlant);
  const [visibleCards, setVisibleCards] = useState(RELATED_ARCHIVE_LIMIT);
  const [visibleRecords, setVisibleRecords] = useState(RELATED_ARCHIVE_LIMIT);
  const [authRevision, setAuthRevision] = useState(0);
  useEffect(() => {
    if (typeof supabase.auth.onAuthStateChange !== "function") return;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const nextOwner = session?.user.id || null;
      if (event === "INITIAL_SESSION") { observedOwner.current = nextOwner; return; }
      if (observedOwner.current === nextOwner && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) return;
      observedOwner.current = nextOwner;
      setGuideReadState("loading");
      setIsSignedIn(Boolean(nextOwner));
      setCurrentUserId(nextOwner);
      setInterestAdded(false);
      setHasCloudAccess(false);
      setParameters(null);
      setGrowthCycle(null);
      setCareGuide(null);
      setRelatedExperienceCards([]);
      setFreeRelatedRecords([]);
      setOwnArchives([]);
      setRelatedArchives([]);
      setAuthRevision((revision) => revision + 1);
    });
    return () => subscription.unsubscribe();
  }, []);
  useGuideInterestRefresh(currentUserId, plant?.id || (typeof id === "string" ? id : undefined), true, setInterestAdded);

  useEffect(() => {
    let cancelled = false;
    if (cachedPlant) {
      setPlant(cachedPlant);
      setBasicOverview(getOfflineGuideOverview(offlineGuide!, language));
      setLoading(false);
    }
    async function restoreMemberCache(owner: string | null | undefined, restorePublicOverview = true) {
      if (!owner || !id) return null;
      const cached = await readMemberGuideDetail(owner,"plant",language,offlineGuide?.plantId || id);
      if (!cached || cancelled) return null;
      const row = cached.row.catalog as unknown as PublicPlantCatalogRow;
      const full = cached.row.detail;
      setPlant(row);
      setI18n((row.translations || []) as PlantSpeciesI18nRow[]);
      setAliases((row.aliases || []) as PlantAliasSearchRow[]);
      if (restorePublicOverview) setBasicOverview((language === "en" ? row.summary_en : row.summary_zh) || null);
      setParameters((Array.isArray(full.parameters) ? full.parameters[0] : full.parameters || null) as PlantParametersRow | null);
      setGrowthCycle((full.growth_cycle || null) as PlantGrowthCycleRow | null);
      setCareGuide((full.care_guide || null) as PlantCareGuideRow | null);
      setCurrentUserId(owner);
      setIsSignedIn(true);
      setHasCloudAccess(true);
      setGuideReadState("ready");
      setLoading(false);
      return cached;
    }
    if (offline) {
      setGuideReadState("offline");
      setVisibleCards(RELATED_ARCHIVE_LIMIT);
      setVisibleRecords(RELATED_ARCHIVE_LIMIT);
      setHasCloudAccess(false);
      setCurrentUserId(null);
      setParameters(null);
      setGrowthCycle(null);
      setCareGuide(null);
      setRelatedArchives([]);
      setOwnArchives([]);
      setRelatedExperienceCards([]);
      setFreeRelatedRecords([]);
      setMoreFreeCards(false);
      setMoreFreeRecords(false);
      if (!cachedPlant) { setPlant(null); setBasicOverview(null); setLoading(false); }
      void restoreMemberCache(cacheOwnerId, !(offlineGuide && (language === "en" ? offlineGuide.overviewEn : offlineGuide.overviewZh)));
      return () => { cancelled = true; };
    }
    async function load() {
      if (!id) return;
      setVisibleCards(RELATED_ARCHIVE_LIMIT);
      setVisibleRecords(RELATED_ARCHIVE_LIMIT);

      if (!cachedPlant) { setPlant(null); setLoading(true); }
      setGuideReadState("loading");
      setActionMessage(null);
      const authPromise = supabase.auth.getUser().catch(() => ({ data: { user: null }, error: true }));
      setHasCloudAccess(false);
      setParameters(null);
      setGrowthCycle(null);
      setCareGuide(null);
      setRelatedArchives([]);
      setOwnArchives([]);
      setRelatedExperienceCards([]);
      setFreeRelatedRecords([]);
      setMoreFreeCards(false);
      setMoreFreeRecords(false);

      // Android passes its existing verified/offline Owner; web verifies before reading.
      let cacheIdentity = cacheOwnerId;
      let localDetail = cacheIdentity ? await restoreMemberCache(cacheIdentity) : null;
      if (cancelled) return;
      const lookupId = localDetail?.row.id || offlineGuide?.plantId || id;
      const knownUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lookupId);
      const earlyMember = knownUuid && !localDetail?.fresh ? authPromise.then(async result => result.data.user && !result.error && !cancelled
        ? await supabase.rpc("get_plus_plant_guide", {p_species_id:lookupId,p_language:language}) : {data:null,error:null}).catch(() => ({data:null,error:true})) : null;
      const plantSelect =
        "id, common_name, scientific_name, family, slug, category, sub_category, growth_type, entry_type, is_active, sort_order";
      const isPlantUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
      // Always reconcile the displayed public overview with the catalog when online.
      // Full member text may use the independently versioned local cache.
      const catalogResult = await loadPublicPlantCatalogDetail(lookupId);
      // The legacy reads are only for the staged interval before this RPC exists.
      const catalogAvailable = !isMissingDatabaseFunction(catalogResult.error, "get_public_plant_catalog");
      if (catalogAvailable && catalogResult.error) {
        console.warn("load public plant detail failed:", catalogResult.error);
      }
      const catalogRow = (catalogAvailable && !catalogResult.error ? catalogResult.data?.[0] : null) as PublicPlantCatalogRow | null;
      let plantRow: PlantSpeciesRow | null = catalogRow;
      if (!catalogAvailable && isPlantUuid) {
        const byId = await supabase
          .from("plant_species")
          .select(plantSelect)
          .eq("id", id)
          .maybeSingle();
        plantRow = (byId.data || null) as PlantSpeciesRow | null;
      }
      if (!catalogAvailable && !plantRow) {
        const bySlug = await supabase
          .from("plant_species")
          .select(plantSelect)
          .eq("slug", id)
          .eq("is_active", true)
          .maybeSingle();
        plantRow = (bySlug.data || null) as PlantSpeciesRow | null;
      }
      if (!catalogAvailable && !plantRow) {
        const byName = await supabase
          .from("plant_species")
          .select(plantSelect)
          .eq("common_name", id)
          .eq("is_active", true)
          .maybeSingle();
        plantRow = (byName.data || null) as PlantSpeciesRow | null;
      }
      const resolvedPlantId = plantRow?.id || localDetail?.row.id || lookupId;
      const publicOverview = catalogAvailable
        ? catalogRow ? [{
          species_id: catalogRow.id,
          summary: language === "en" ? catalogRow.summary_en : catalogRow.summary_zh,
        }] : []
        : await loadPlantBasicOverviewsCompat(resolvedPlantId, language);
      // Public reading must not wait for Android auth or membership requests.
      if (cancelled) return;
      setPlant(plantRow || (localDetail?.row.catalog as unknown as PlantSpeciesRow | undefined) || cachedPlant);
      setBasicOverview(catalogRow ? publicOverview[0]?.summary || null : publicOverview[0]?.summary || (localDetail ? (language === "en" ? localDetail.row.catalog.summary_en : localDetail.row.catalog.summary_zh) as string | null : null) || (offlineGuide ? getOfflineGuideOverview(offlineGuide, language) : null));
      if (catalogRow?.id && catalogRow.common_name) rememberGuideDirectory([{id:catalogRow.id, plantId:catalogRow.id, plantSlug:catalogRow.slug || undefined,
        label:catalogRow.common_name, nameEn:catalogRow.scientific_name || undefined, category:"plant", source:"plant_species", plantCategory:catalogRow.category || undefined,
        aliases:(catalogRow.aliases || []).map(alias => alias.alias_name),
        exactAliases:(catalogRow.aliases || []).filter(alias => alias.relation_type === "exact").map(alias => alias.alias_name),
        overviewZh:catalogRow.summary_zh || undefined, overviewEn:catalogRow.summary_en || undefined}]);
      setLoading(false);

      const authResult = await authPromise;
      const user = authResult.data.user;
      if (cancelled) return;
      if (user && !authResult.error) {
        observedOwner.current = user.id;
        if (!localDetail || cacheIdentity !== user.id) {
          cacheIdentity = user.id;
          localDetail = await restoreMemberCache(user.id, !catalogRow);
          if (cancelled) return;
        }
      }
      setIsSignedIn(Boolean(user && !authResult.error));
      setCurrentUserId(user?.id || null);
      const plusResult = user && !authResult.error
        ? localDetail?.fresh && user.id === cacheIdentity && localDetail.row.id === resolvedPlantId
          ? {data:localDetail.row.detail,error:null}
          : await (earlyMember && lookupId === resolvedPlantId ? earlyMember : Promise.resolve(supabase.rpc("get_plus_plant_guide", {
              p_species_id: resolvedPlantId, p_language: language,
            })).catch(() => ({ data: null, error: true })))
        : { data: null, error: null };
      if (cancelled) return;
      const plusDetail = !plusResult.error && plusResult.data && typeof plusResult.data === "object"
        && !Array.isArray(plusResult.data)
        && Object.prototype.hasOwnProperty.call(plusResult.data, "parameters")
        && Object.prototype.hasOwnProperty.call(plusResult.data, "growth_cycle")
        && Object.prototype.hasOwnProperty.call(plusResult.data, "care_guide")
        ? plusResult.data as {
            parameters?: PlantParametersRow | null;
            growth_cycle?: PlantGrowthCycleRow | null;
            care_guide?: PlantCareGuideRow | null;
          }
        : null;
      const usableDetail = plusDetail || (user && !authResult.error && user.id === cacheIdentity && localDetail?.row.id === resolvedPlantId && plusResult.error ? localDetail.row.detail as unknown as {parameters?:PlantParametersRow | null; growth_cycle?:PlantGrowthCycleRow | null; care_guide?:PlantCareGuideRow | null} : null);
      const canReadFullGuide = Boolean(usableDetail);
      setHasCloudAccess(canReadFullGuide);
      if (user && !authResult.error && plusDetail && catalogRow?.id === resolvedPlantId && !localDetail?.fresh) {
        void rememberMemberGuideDetail(user.id,"plant",language,{id:resolvedPlantId,catalog:catalogRow,detail:plusDetail});
      }
      const missingSession = typeof authResult.error === "object" && authResult.error !== null &&
        "name" in authResult.error && authResult.error.name === "AuthSessionMissingError";
      setGuideReadState(canReadFullGuide ? "ready" : user || (authResult.error && !missingSession) ? "unavailable" : "guest");

      const parameterData = usableDetail?.parameters || null;
      const growthCycleData = usableDetail?.growth_cycle || null;
      const careGuideData = usableDetail?.care_guide || null;
      setParameters(
        (Array.isArray(parameterData) ? parameterData[0] : parameterData || null) as
          | PlantParametersRow
          | null
      );
      setGrowthCycle((growthCycleData || null) as PlantGrowthCycleRow | null);
      setCareGuide((careGuideData || null) as PlantCareGuideRow | null);

      const [{ data: i18nData }, { data: aliasData }] = await Promise.all([
        catalogAvailable ? Promise.resolve({ data: catalogRow?.translations || [] }) : supabase
          .from("plant_species_i18n")
          .select("plant_id, language_code, common_name, family")
          .eq("plant_id", resolvedPlantId)
          .order("language_code", { ascending: true }),
        catalogAvailable ? Promise.resolve({ data: catalogRow?.aliases || [] }) : supabase
          .from("plant_species_aliases")
          .select("species_id, alias_name, relation_type")
          .eq("species_id", resolvedPlantId)
          .order("alias_name", { ascending: true }),
      ]);
      if (cancelled) return;
      const i18nRows = (i18nData || []) as PlantSpeciesI18nRow[];
      const aliasRows = (aliasData || []) as PlantAliasSearchRow[];

      setPlant(plantRow || (localDetail?.row.catalog as unknown as PlantSpeciesRow | undefined) || cachedPlant);
      setI18n(i18nRows);
      setAliases(aliasRows);
      // Render the core guide before optional related projects/cards finish loading.
      setLoading(false);
      if (!user) { setInterestAdded(false); return; }

      // Favorites are independent of the paginated related-content lookup.
      void Promise.resolve(supabase.from("user_plant_interests").select("id")
        .eq("user_id", user.id).eq("species_id", resolvedPlantId).maybeSingle())
        .then((result) => { if (!cancelled && !result.error) setInterestAdded(Boolean(result.data)); })
        .catch(() => undefined);

      if (activeTab === "guide") return;
      const plantNameTerms = buildPlantNameTerms(plantRow, i18nRows, aliasRows);
      const archiveMatchFilter = buildArchiveMatchFilter(resolvedPlantId, plantNameTerms);
      const archiveSelect =
        "id, user_id, title, system_name, species_id, species_name_snapshot, is_public, status, ended_at, help_status, cover_image_url, cover_image_path, cover_thumb_path, created_at";

      // Resolve all matching *public* archive IDs with stable paged reads.
      // This is the common source for both guide record and card collections.
      const publicScan = await scanGuidePages<RelatedArchiveSourceRow>({
        loadPage: async (from, to) => {
          const result = await supabase.from("archives").select(archiveSelect).eq("category", "plant")
            .eq("is_public", true).is("trashed_at", null)
            .or(archiveMatchFilter)
            .order("last_record_time", { ascending: false, nullsFirst: false })
            .order("created_at", { ascending: false, nullsFirst: false })
            .order("id", { ascending: true }).range(from, to);
          return { data: result.data as unknown as RelatedArchiveSourceRow[], error: result.error };
        },
      });
      const publicRows = publicScan.items;
      if (cancelled) return;
      if (canReadFullGuide) {
        const ownRows = user ? (await scanGuidePages<RelatedArchiveSourceRow>({
          loadPage: async (from, to) => {
            const result = await supabase.from("archives").select(archiveSelect).eq("category", "plant")
              .eq("user_id", user.id).is("trashed_at", null).or(archiveMatchFilter)
              .order("last_record_time", { ascending: false, nullsFirst: false })
              .order("created_at", { ascending: false, nullsFirst: false })
              .order("id", { ascending: true }).range(from, to);
            return { data: result.data as unknown as RelatedArchiveSourceRow[], error: result.error };
          },
        })).items : [];
        const publicRelatedRows = (await buildArchiveItemsFromRows(publicRows, user?.id || null))
          .filter((archive) => !user?.id || archive.user_id !== user.id);
        const ownRelatedRows = user
          ? mergeRelatedArchiveItems(await buildArchiveItemsFromRows(ownRows, user.id, { recordScope: "all" }))
          : [];
        const hydratedRelatedRows = await hydrateRelatedArchiveImages([...publicRelatedRows, ...ownRelatedRows]);
        if (cancelled) return;
        setRelatedArchives(hydratedRelatedRows.slice(0, publicRelatedRows.length));
        setOwnArchives(hydratedRelatedRows.slice(publicRelatedRows.length));
      } else {
        setRelatedArchives([]);
        setOwnArchives([]);
      }

      if (publicRows.length) {
        const publicIds = publicRows.map((archive) => archive.id);
        const target = Infinity;
        const records = user ? await scanGuidePages<{ id: string; archive_id: string; note: string | null }>({
          target,
          loadPage: async (from, to) => {
            const result = await (supabase as any).from("public_guide_record_projection").select("id, archive_id, note")
              .in("archive_id", publicIds).eq("visibility", "public")
              .order("record_time", { ascending: false, nullsFirst: false })
              .order("created_at", { ascending: false, nullsFirst: false })
              .order("id", { ascending: true }).range(from, to);
            return { data: result.data, error: result.error };
          },
        }) : { items: [] as { id: string; archive_id: string; note: string | null }[] };
        const cards = await scanGuidePages<{ id: string }>({
          target,
          loadPage: async (from, to) => {
            const result = await supabase.from("experience_cards").select("id")
              .in("archive_id", publicIds).eq("status", "published")
              .order("published_at", { ascending: false, nullsFirst: false })
              .order("id", { ascending: true }).range(from, to);
            return { data: result.data, error: result.error };
          },
          accept: async (card) => {
            const { data, error } = await supabase.rpc("is_experience_card_public", { p_card_id: card.id });
            return !error && Boolean(Array.isArray(data) ? data[0] : data);
          },
        });
        const cardPreview = guideAssociationPreview(cards.items, true);
        const recordPreview = guideAssociationPreview(records.items, true);
        const publicCards: ExperienceCardRow[] = [];
        for (let offset = 0; offset < cardPreview.items.length; offset += RELATED_ARCHIVE_LIMIT) {
          const batchIds = cardPreview.items.slice(offset, offset + RELATED_ARCHIVE_LIMIT).map((card) => card.id);
          const { data, error } = await supabase.from("experience_cards").select("*").in("id", batchIds);
          if (error) throw Error("Plant guide card detail request failed");
          const byId = new Map(((data || []) as ExperienceCardRow[]).map((card) => [card.id, card]));
          for (const id of batchIds) { const card = byId.get(id); if (card) publicCards.push(card); }
        }
        const hydratedCards = await hydrateExperienceCardListItems(publicCards, language);
        if (cancelled) return;
        setRelatedExperienceCards(hydratedCards);
        setFreeRelatedRecords(recordPreview.items);
        setMoreFreeCards(cardPreview.hasMore);
        setMoreFreeRecords(recordPreview.hasMore);
      } else {
        setRelatedExperienceCards([]);
        setFreeRelatedRecords([]);
        setMoreFreeCards(false);
        setMoreFreeRecords(false);
      }

      setLoading(false);
    }

    void load().catch((error) => {
      console.warn("load plant guide detail failed:", error);
      if (!cancelled) { setLoading(false); setGuideReadState((previous) => previous === "loading" ? "unavailable" : previous); }
    });
    return () => { cancelled = true; };
  }, [id, language, offline, offlineGuide, authRevision, retryRevision, cacheOwnerId, activeTab]);

  const zh = useMemo(
    () => i18n.find((item: PlantSpeciesI18nRow) => item.language_code === "zh"),
    [i18n]
  );

  const en = useMemo(
    () => i18n.find((item: PlantSpeciesI18nRow) => item.language_code === "en"),
    [i18n]
  );

  const aliasNames = useMemo(
    () => uniqueTextList(aliases.map((alias: PlantAliasRow) => alias.alias_name)),
    [aliases]
  );

  const localizedPlant = language === "en" ? en : zh;
  const displayName =
    localizedPlant?.common_name ||
    (language === "en" ? plant?.scientific_name : plant?.common_name) ||
    plant?.common_name ||
    plant?.scientific_name ||
    copy.default_title;
  const thumbnail = plantGuideThumbnail(plant?.scientific_name,plant?.common_name);
  const guideImage = thumbnail ? <img width={60} height={60} alt={displayName} src={thumbnail}
    title={language==="zh" ? "AI 植物示意图" : "AI plant illustration"}
    style={{float:"right",marginLeft:8,borderRadius:12,objectFit:"cover"}} /> : null;
  const subtype = subCategoryLabel(plant?.sub_category, t.plant.subcategories);
  const showSubtype = !!subtype && subtype !== plant?.sub_category &&
    subtype !== categoryLabel(plant?.category, t.plant.categories, t.plant.uncategorized);
  const displayFamily = localizedPlant?.family || plant?.family;
  const displayGrowthType = getPlantGrowthTypeLabel(plant?.growth_type, copy.growth_types);
  const guideHome = searchParams.get("from") === "planting-timing" ? "/planting-timing" : "/plant";
  const fromArchive = searchParams.get("fromArchive");
  const fromRecord = searchParams.get("fromRecord");
  const returnRecordHref = fromArchive
    ? `/archive/${encodeURIComponent(fromArchive)}${
        fromRecord ? `?record=${encodeURIComponent(fromRecord)}` : ""
      }`
    : null;
  const plantProjectId = encodeURIComponent(plant?.id || id || "");
  const handleCreateProject = onCreate && plant ? (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onCreate(offlineGuide || { label: plant.common_name || displayName, category: "plant", source: "plant_species", plantId: plant.id });
  } : undefined;
  const guideReturnPath = `/plant/${encodeURIComponent(id || plant?.id || "")}${searchParams.size ? `?${searchParams.toString()}` : ""}`;
  const rawProjectHref = `/archive/new?species=${plantProjectId}&returnTo=${encodeURIComponent(guideReturnPath)}`;
  const createProjectHref = isSignedIn ? rawProjectHref : buildLoginHref(rawProjectHref);

  const difficulty = difficultyMeta(parameters?.management_difficulty_score, copy);
  const environmentTags = getEnvironmentTags(
    parameters,
    { includeIndoor: true },
    language
  );
  const environmentCards = getEnvironmentDetailItems(parameters, language);
  const parameterCards = [
    { label: copy.parameter_labels.sunlight, value: scoreLabel(parameters?.sun_score) },
    { label: copy.parameter_labels.air_humidity, value: scoreLabel(parameters?.air_humidity_score) },
    { label: copy.parameter_labels.airflow, value: scoreLabel(parameters?.air_flow_score) },
    { label: copy.parameter_labels.soil_moisture, value: scoreLabel(parameters?.soil_moisture_score) },
    { label: copy.parameter_labels.soil_aeration, value: scoreLabel(parameters?.soil_aeration_score) },
    { label: copy.parameter_labels.soil_fertility, value: scoreLabel(parameters?.soil_fertility_score) },
    plantPhCard(parameters, plant?.id, language),
    { label: copy.parameter_labels.drought, value: scoreLabel(parameters?.drought_score) },
    { label: copy.parameter_labels.growth_speed, value: scoreLabel(parameters?.growth_speed_score) },
    { label: copy.parameter_labels.disease_risk, value: scoreLabel(parameters?.disease_risk_score) },
    { label: copy.parameter_labels.container_fit, value: scoreLabel(parameters?.container_friendly_score) },
    { label: copy.parameter_labels.indoor_fit, value: scoreLabel(parameters?.indoor_friendly_score) },
    { label: copy.parameter_labels.balcony_fit, value: scoreLabel(parameters?.balcony_friendly_score) },
    {
      label: copy.parameter_labels.management_difficulty,
      value: difficulty
        ? <span><StarRating rating={difficulty.rating} />（{difficulty.detail}，{difficulty.label}）</span>
        : null,
    },
  ].filter((item) => item.value);

  const temperatureCards = [
    {
      label: copy.temperature_labels.germination,
      value: formatRange(
        parameters?.best_germ_temp_min,
        parameters?.best_germ_temp_max,
        copy,
        "℃"
      ),
    },
    {
      label: copy.temperature_labels.optimal_growth,
      value: formatRange(
        parameters?.optimal_growth_temp_min,
        parameters?.optimal_growth_temp_max,
        copy,
        "℃"
      ),
    },
    {
      label: copy.temperature_labels.vigorous_growth,
      value: isEmpty(parameters?.vigorous_growth_temp)
        ? null
        : `${parameters?.vigorous_growth_temp}℃`,
    },
    {
      label: copy.temperature_labels.growth_slow,
      value: isEmpty(parameters?.growth_slow_temp)
        ? null
        : `${parameters?.growth_slow_temp}℃`,
    },
    {
      label: copy.temperature_labels.frost_damage,
      value: isEmpty(parameters?.frost_damage_temp)
        ? null
        : `${parameters?.frost_damage_temp}℃`,
    },
    {
      label: copy.temperature_labels.lethal_low,
      value: isEmpty(parameters?.lethal_low_temp)
        ? null
        : `${parameters?.lethal_low_temp}℃`,
    },
    {
      label: copy.temperature_labels.stop_low,
      value: isEmpty(parameters?.stop_low_temp)
        ? null
        : `${parameters?.stop_low_temp}℃`,
    },
    {
      label: copy.temperature_labels.stop_high,
      value: isEmpty(parameters?.stop_high_temp)
        ? null
        : `${parameters?.stop_high_temp}℃`,
    },
    {
      label: copy.temperature_labels.heat_scorch,
      value: isEmpty(parameters?.heat_scorch_temp)
        ? null
        : `${parameters?.heat_scorch_temp}℃`,
    },
    {
      label: copy.temperature_labels.lethal_high,
      value: isEmpty(parameters?.lethal_high_temp)
        ? null
        : `${parameters?.lethal_high_temp}℃`,
    },
  ].filter((item) => item.value);

  const climateTimingNote = guideText(careGuide?.climate_timing_note);
  const temperatureNote = guideText(parameters?.temperature_note);
  const hasTemperatureSection =
    temperatureCards.length > 0 || hasText(temperatureNote);

  const photoperiodType =
    parameters?.photoperiod_type &&
    parameters.photoperiod_type !== "unknown"
      ? localizedMapValue(copy.photoperiod_types, parameters.photoperiod_type)
      : null;

  const photoperiodStages =
    Array.isArray(parameters?.photoperiod_trigger_stage) &&
    parameters.photoperiod_trigger_stage.length > 0
      ? parameters.photoperiod_trigger_stage
          .map((stage: string) => localizedMapValue(copy.photoperiod_stages, stage))
          .join(t.plant.alias_separator)
      : null;

  const photoperiodCards = [
    { label: copy.photoperiod_labels.type, value: photoperiodType },
    {
      label: copy.photoperiod_labels.sensitivity,
      value: scoreLabel(parameters?.photoperiod_sensitivity_score),
    },
    {
      label: copy.photoperiod_labels.critical_day_length,
      value: isEmpty(parameters?.critical_day_length_hours)
        ? null
        : `${parameters?.critical_day_length_hours}${copy.hour_unit}`,
    },
    {
      label: copy.photoperiod_labels.trigger_stage,
      value: photoperiodStages,
    },
  ].filter((item) => item.value);

  const hasPhotoperiodSection =
    photoperiodCards.length > 0 || hasText(parameters?.photoperiod_note);
  const showGrowthCycle = hasMeaningfulGrowthCycle(growthCycle, plant?.growth_type);

  async function handleAddInterest() {
    if (!plant || actionLoading || interestAdded) return;

    if (!isSignedIn) {
      setActionMessage({
        type: "error",
        text: copy.login_before_interest,
        href: buildLoginHref(getCurrentInternalPath()),
        hrefText: copy.go_login,
      });
      return;
    }

    if (!hasCloudAccess) {
      setActionMessage({
        type: "error",
        text: language === "zh" ? "指引尚未加载完成，请稍后重试。" : "The guide is not available yet. Please retry.",
      });
      return;
    }

    setActionLoading("interest");
    setActionMessage(null);

    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        setActionMessage({ type: "error", text: copy.login_before_interest, href: buildLoginHref(getCurrentInternalPath()), hrefText: copy.go_login });
        return;
      }
      const { error } = await supabase.from("user_plant_interests").upsert(
        { user_id: user.id, species_id: plant.id },
        { onConflict: "user_id,species_id", ignoreDuplicates: true },
      );
      if (error) throw error;
      setInterestAdded(true);
      setActionMessage(null);
      window.dispatchEvent(new Event(GUIDE_INTERESTS_CHANGED));
    } catch (error) {
      setActionMessage({
        type: "error",
        text: (error as { code?: string } | null)?.code === "42501"
          ? (language === "zh" ? "当前账号没有收藏此指引的权限。" : "This account cannot save this guide.")
          : (language === "zh" ? "收藏失败，请稍后重试。" : "Could not save this guide. Please try again."),
      });
    } finally {
      setActionLoading(null);
    }
  }

  const experienceCardTabCount = relatedExperienceCards.length;
  const plantingRecordTabCount = Array.from(
    new Map(
      [...ownArchives, ...relatedArchives].map((archive) => [
        archive.archive_id,
        archive,
      ])
    ).values()
  ).reduce(
    (count, archive) => count + Number(archive.public_record_count || 0),
    0
  );

  if (loading) {
    return <main style={{ padding: 20 }}>{t.plant.loading}</main>;
  }

  if (!plant) {
    return (
      <main style={{ padding: "16px", maxWidth: 760, margin: "0 auto" }}>
        <Link href="/plant" style={{ color: "#666", fontSize: 14 }}>
          <UiIcon name="arrow-left" size={15} /> {t.plant.back_to_guide}
        </Link>
        <div
          style={{
            marginTop: 24,
            padding: 20,
            border: "1px solid #eee",
            borderRadius: 16,
            background: "#fff",
          }}
        >
          {copy.not_found}
        </div>
      </main>
    );
  }

  return (
    <>
      {onBack ? (
        <MobilePageHeaderView
          className="mobile-app-grid-only"
          title={displayName}
          titleText={displayName}
          showBack
          onBack={onBack}
          ariaLabel={t.nav.back}
          right={
            <Link data-shell-handled={handleCreateProject ? "true" : undefined} onClick={handleCreateProject} href={createProjectHref} className={styles.mobileNewProjectLink}>
              {copy.new_project}
            </Link>
          }
        />
      ) : (
        <MobilePageHeader
          title={displayName}
          titleText={displayName}
          fallbackHref={returnRecordHref || guideHome}
          ariaLabel={t.nav.back}
          right={
            <Link data-shell-handled={handleCreateProject ? "true" : undefined} onClick={handleCreateProject} href={createProjectHref} className={styles.mobileNewProjectLink}>
              {copy.new_project}
            </Link>
          }
        />
      )}

      <main className={styles.page}>
      <div className={`${styles.backRow} mobile-app-desktop-only`}>
        <Link href={guideHome} className={styles.backLink}>
          <UiIcon name="arrow-left" size={15} /> {t.plant.back_to_guide}
        </Link>
        <Link href="/archive" style={{ color: "#666", fontSize: 14 }}>
          {copy.back_to_space}
        </Link>
      </div>

      <section className={styles.hero}>
        <div className="mobile-app-block-only">
          <div className={styles.mobileBreadcrumbs}>
            <Link href="/plant?section=plant" className={styles.mobileCategoryBadge}>
              <UiIcon name="sprout" size={15} />
              {t.archive.categories.plant_label}
            </Link>
            <UiIcon name="arrow-right" size={13} />
            <span>
              {categoryLabel(plant.category, t.plant.categories, t.plant.uncategorized)}
              {showSubtype
                ? ` · ${subtype}`
                : ""}
            </span>
          </div>
          <div className={styles.mobileHeroTitleRow}>
            <h1 className={styles.mobileHeroTitle}>{displayName}</h1>
            {interestAdded ? <Link className={styles.mobileSaveButton} href="/archive/interests?section=plant" style={{display:"inline-flex",alignItems:"center",textDecoration:"none"}}>{language==="zh"?"已收藏":"Saved"}</Link> : (
              <button
                type="button"
                onClick={handleAddInterest}
                disabled={actionLoading !== null}
                className={styles.mobileSaveButton}
              >
                {actionLoading === "interest" ? copy.adding : copy.add_to_saved}
              </button>
            )}
          </div>
        </div>
        <div className={`${styles.heroHeadingRow} mobile-app-desktop-only`}>
          <h1 className={styles.heroTitle}>{displayName}</h1>
          <Link
            href={createProjectHref} data-shell-handled={handleCreateProject ? "true" : undefined} onClick={handleCreateProject}
            className={styles.heroAction}
          >
            {copy.new_project}
          </Link>

          {interestAdded ? <SavedGuideStatus category="plant" /> : hasCloudAccess ? (
            <button
              type="button"
              onClick={handleAddInterest}
              disabled={actionLoading !== null}
              className={styles.heroAction}
              style={{
                background: interestAdded ? "#f5faf5" : "#fff",
                color: interestAdded ? "#5f7f5f" : "#2f6f35",
                cursor: actionLoading !== null ? "default" : "pointer",
              }}
            >
              {interestAdded
                ? copy.saved
                : actionLoading === "interest"
                  ? copy.adding
                  : copy.add_to_saved}
            </button>
          ) : null}
        </div>

        <div className={styles.heroMeta}>
          {guideImage}
          {plant.scientific_name && <div>{t.plant.scientific_name}{plant.scientific_name}</div>}
          {aliasNames.length > 0 && <div>{t.plant.aliases}{aliasNames.join(t.plant.alias_separator)}</div>}
          {displayFamily && <div>{copy.family}{displayFamily}</div>}
          <div className="mobile-app-desktop-only">
            {copy.classification}{categoryLabel(
              plant.category,
              t.plant.categories,
              t.plant.uncategorized
            )}
            {showSubtype
              ? ` · ${subtype}`
              : ""}
          </div>
          {displayGrowthType && <div>{copy.growth_type}{displayGrowthType}</div>}
          {en?.common_name && <div>{copy.english_name}{en.common_name}</div>}
        </div>

        {!hasCloudAccess ? (
          <div
            style={{
              marginTop: 14,
              padding: "11px 13px",
              borderRadius: 12,
              border: "1px solid #e4eadf",
              background: "#fafcf8",
              color: "#667260",
              fontSize: 14,
              lineHeight: 1.7,
            }}
          >
            {guideReadState === "loading" ? t.loading : guideReadState === "guest" ? copy.plus_visible : guideReadState === "offline" ? (language === "zh" ? "联网后查看完整指引" : "Connect to view the full guide") : <>{language === "zh" ? "指引暂未加载成功" : "Guide could not be loaded"} <button type="button" onClick={() => setRetryRevision((value) => value + 1)}>{language === "zh" ? "重试" : "Retry"}</button></>}
          </div>
        ) : null}

        {hasCloudAccess && environmentTags.length > 0 && (
          <div className={styles.environmentTagList}>
            {environmentTags.map((tag) => (
              <span
                key={`${plant.id}-hero-env-${tag}`}
                className={styles.environmentTag}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        {actionMessage && (
          <div
            style={{
              marginTop: 12,
              padding: "9px 12px",
              borderRadius: 12,
              border:
                actionMessage.type === "success"
                  ? "1px solid #d6ead6"
                  : "1px solid #ffe0e0",
              background:
                actionMessage.type === "success" ? "#f8fff8" : "#fff7f7",
              color: actionMessage.type === "success" ? "#4b6b4b" : "#c44",
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            {actionMessage.text}
            {actionMessage.href && (
              <Link
                href={actionMessage.href}
                style={{
                  marginLeft: 8,
                  color: actionMessage.type === "success" ? "#4CAF50" : "#c44",
                  fontWeight: 650,
                  textDecoration: "none",
                }}
              >
                {actionMessage.hrefText || copy.view}
              </Link>
            )}
          </div>
        )}
      </section>

      <nav aria-label={copy.content_aria} className={styles.contentTabs}>
        {([
          ["guide", copy.guide_tab],
          [
            "experience",
            experienceCardTabCount > 0
              ? `${copy.experience_cards} (${experienceCardTabCount})`
              : copy.experience_cards,
          ],
          [
            "records",
            plantingRecordTabCount > 0
              ? `${copy.growing_records} (${plantingRecordTabCount})`
              : copy.growing_records,
          ],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setActiveTab(value)}
            aria-pressed={activeTab === value}
            style={{
              minHeight: 42,
              padding: "8px 9px",
              border:
                activeTab === value
                  ? "1px solid #8eb083"
                  : "1px solid #dde6d9",
              borderRadius: 12,
              background: activeTab === value ? "#edf5e9" : "#fff",
              color: activeTab === value ? "#315f30" : "#657061",
              fontSize: 13,
              fontWeight: 750,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeTab === "guide" ? (
        <>
      {basicOverview ? (
        <Section title={copy.summary}>
          <TextBlock text={basicOverview} />
        </Section>
      ) : null}

      {hasCloudAccess && (environmentCards.length > 0 ||
        hasText(climateTimingNote) ||
        hasTemperatureSection) && (
        <Section title={copy.climate_environment}>
          {environmentCards.length > 0 && (
            <Subsection title={copy.environment_setting}>
              <div className={styles.parameterGrid}>
                {environmentCards.map((item) => (
                  <Card key={item.label} label={item.label} value={item.value} />
                ))}
              </div>
            </Subsection>
          )}

          {hasText(climateTimingNote) && (
            <Subsection title={copy.climate_timing}>
              <TextBlock text={climateTimingNote} />
            </Subsection>
          )}

          {hasTemperatureSection && (
            <Subsection title={copy.temperature_nodes}>
              {temperatureCards.length > 0 && (
                <div className={styles.parameterGrid}>
                  {temperatureCards.map((item) => (
                    <TempCard key={item.label} label={item.label} value={item.value} />
                  ))}
                </div>
              )}

              {hasText(temperatureNote) && (
                <div style={{ marginTop: 12, color: "#555", fontSize: 15, lineHeight: 1.9 }}>
                  {temperatureNote}
                </div>
              )}
            </Subsection>
          )}
        </Section>
      )}

      {hasCloudAccess && (showGrowthCycle || parameterCards.length > 0 || hasPhotoperiodSection) && (
        <Section title={copy.growth_parameters}>
          {showGrowthCycle ? (
            <Subsection title={copy.growth_cycle}>
              <GrowthCycleBlock
                cycle={growthCycle}
                growthType={plant?.growth_type}
                copy={copy}
              />
            </Subsection>
          ) : null}

          {parameterCards.length > 0 && (
            <Subsection title={copy.parameter_details}>
              <div className={styles.parameterGrid}>
                {parameterCards.map((item) => (
                  <Card key={item.label} label={item.label} value={item.value} />
                ))}
              </div>
            </Subsection>
          )}

          {hasPhotoperiodSection && (
            <Subsection title={copy.photoperiod}>
              {photoperiodCards.length > 0 && (
                <div className={styles.parameterGrid}>
                  {photoperiodCards.map((item) => (
                    <Card key={item.label} label={item.label} value={item.value} />
                  ))}
                </div>
              )}

              {hasText(parameters?.photoperiod_note) && (
                <div style={{ marginTop: 12, color: "#555", fontSize: 15, lineHeight: 1.9 }}>
                  {parameters?.photoperiod_note}
                </div>
              )}
            </Subsection>
          )}
        </Section>
      )}

      {hasCloudAccess ? (
        <PlantingGuideSection
          parameters={parameters}
          careGuide={careGuide}
          copy={copy}
        />
      ) : null}
        </>
      ) : null}

      {activeTab === "experience" ? (
        !offline ? (
          <>
            <PlantExperienceCardsSection
              cards={relatedExperienceCards.slice(0, visibleCards)}
              currentUserId={currentUserId}
              copy={copy}
            />
            {relatedExperienceCards.length > visibleCards ? <button type="button"
              onClick={() => setVisibleCards((n) => n + RELATED_ARCHIVE_LIMIT)}>
              {language === "zh" ? "加载更多经验卡" : "Load more experience cards"}
            </button> : null}
          </>
        ) : <MobileNetworkUnavailableState />
      ) : null}

      {activeTab === "records" ? (
        isSignedIn && !offline ? (
          <>
            <PlantRecordsSection parameters={parameters} ownArchives={ownArchives}
              publicArchives={relatedArchives.slice(0, visibleRecords)} isLoggedIn={isSignedIn} copy={copy} />
            {!hasCloudAccess && freeRelatedRecords.slice(0, visibleRecords).map((record) => (
              <Link style={{display:"block",padding:"10px 0",textDecoration:"none",color:"var(--accent-strong)"}} key={record.id} href={`/archive/${record.archive_id}?mode=viewer`}>
                {record.note?.trim() || (language === "zh" ? "查看公开种植记录" : "View public growing record")}
              </Link>
            ))}
            {(hasCloudAccess ? relatedArchives.length : freeRelatedRecords.length) > visibleRecords ? <button type="button"
              onClick={() => setVisibleRecords((n) => n + RELATED_ARCHIVE_LIMIT)}>
              {language === "zh" ? "加载更多种植记录" : "Load more growing records"}
            </button> : null}
          </>
        ) : offline ? <MobileNetworkUnavailableState /> : (
          <section className={styles.sectionCard}>
            <h2>{copy.related_growing_records}</h2>
            {freeRelatedRecords.length ? freeRelatedRecords.map((record) => (
              <Link style={{display:"block",padding:"10px 0",textDecoration:"none",color:"var(--accent-strong)"}} key={record.id} href={`/archive/${record.archive_id}?mode=viewer`}>
                {record.note?.trim() || (language === "zh" ? "查看公开种植记录" : "View public growing record")}
              </Link>
            )) : <p>{copy.public_records_empty}</p>}
            {moreFreeRecords ? <PlantTabAccessNotice label={copy.related_growing_records} copy={copy} /> : null}
          </section>
        )
      ) : null}

      </main>
    </>
  );
}
