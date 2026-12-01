"use client";

import type { ReactNode } from "react";
import ArchiveDetailHeaderView, {
  type ArchiveProfileFieldSave,
  type ArchiveProfileSystemNameValue,
  type ArchiveSystemNameCandidate,
} from "@/components/archive-ui/ArchiveDetailHeaderView";
import ArchiveStatusBadge from "@/components/archive-detail/ArchiveStatusBadge";
import { formatDate } from "@/lib/archive-detail-utils";
import {
  getArchiveCategoryIcon,
  type ArchiveCategory,
} from "@/lib/archive-categories";
import type { ArchiveDetailArchive, ArchiveMode } from "@/lib/archive-detail-types";
import { useLanguage } from "@/lib/i18n/useLanguage";
import PlantingRegionEditor from "@/components/archive/PlantingRegionEditor";
import { normalizePlantingRegion, type PlantingRegion } from "@/lib/planting-region";

export default function ArchiveDetailHeader({
  mode,
  canWriteCloud = true,
  archive,
  username,
  archiveDisplayName,
  archiveCategoryLabel,
  archiveSubcategoryLabel,
  archiveGroupLabel,
  latestUpdate,
  recordCount,
  encyclopediaHref,
  systemNameCandidates,
  systemNameCandidatesLoading,
  systemNameMode,
  onToggleArchiveVisibility,
  onToggleArchiveStatus,
  onSaveToLocal,
  saveToLocalLabel,
  saveToLocalDisabled,
  onDeleteArchive,
  onSaveTitle,
  onSaveCategory,
  onSaveSystemName,
  onSaveSource,
  onSaveNote,
  onSaveArchiveSummary,
  onSavePlantingRegion,
  profileExtra,
  showPageChrome = true,
  showProfileActions = true,
  storageLabel,
  storageTone,
  visibilityLabel,
}: {
  mode: ArchiveMode;
  canWriteCloud?: boolean;
  archive: ArchiveDetailArchive;
  username: string;
  archiveDisplayName: string;
  archiveCategoryLabel: string;
  archiveSubcategoryLabel?: string | null;
  archiveGroupLabel?: string | null;
  latestUpdate?: string | null;
  recordCount: number;
  encyclopediaHref?: string | null;
  systemNameCandidates?: ArchiveSystemNameCandidate[];
  systemNameCandidatesLoading?: boolean;
  systemNameMode?: "candidate" | "text";
  onToggleArchiveVisibility: () => void;
  onToggleArchiveStatus?: () => void;
  onSaveToLocal?: () => void;
  saveToLocalLabel?: string;
  saveToLocalDisabled?: boolean;
  onDeleteArchive?: () => void;
  onSaveTitle?: (value: string) => Promise<void> | void;
  onSaveCategory?: (value: ArchiveCategory) => Promise<void> | void;
  onSaveSystemName?: (value: ArchiveProfileSystemNameValue) => Promise<void> | void;
  onSaveSource?: (value: string) => Promise<void> | void;
  onSaveNote?: (value: string) => Promise<void> | void;
  onSaveArchiveSummary?: (value: string) => Promise<void> | void;
  onSavePlantingRegion?: (region: PlantingRegion) => Promise<void>;
  profileExtra?: ReactNode;
  showPageChrome?: boolean;
  showProfileActions?: boolean;
  storageLabel?: string;
  storageTone?: "cloud" | "device";
  visibilityLabel?: string | null;
}) {
  const { language, t } = useLanguage();
  const copy = t.archive;
  const archiveCategory = normalizeArchiveCategory(archive.category);
  const createdAtText = formatDate(archive.created_at) || copy.none;
  const latestUpdateDisplay = formatDate(latestUpdate) || copy.none;
  const ongoingDays = getOngoingDays(archive.created_at);
  const durationText = ongoingDays
    ? language === "en"
      ? `${copy.ongoing_days_prefix} ${ongoingDays} ${copy.days_suffix}`
      : `${copy.ongoing_days_prefix} ${ongoingDays} ${copy.days_suffix}`
    : copy.none;
  const systemNameText = archiveDisplayName || copy.not_filled;
  const systemNameLabel =
    archiveCategory === "plant"
      ? copy.system_plant_name_required
      : copy.system_name_required;
  const localizedCategoryLabel =
    language === "zh" && archiveCategoryLabel
      ? archiveCategoryLabel
      : getLocalizedCategoryLabel(archiveCategory, copy);

  const projectView = {
    id: archive.id,
    mode: "cloud" as const,
    title: archive.title || copy.unnamed_project,
    category: archiveCategory,
    plantId: archive.species_id,
    categoryLabel: localizedCategoryLabel,
    categoryIcon: getArchiveCategoryIcon(archiveCategory),
    systemName: systemNameText,
    subcategoryLabel: archiveSubcategoryLabel,
    groupLabel: archiveGroupLabel,
    badges: archive.status === "ended" ? [copy.ended] : [],
    footerItems: [`${copy.created_on} ${createdAtText}`],
    visibilityLabel: visibilityLabel ?? null,
    visibilityTone: archive.is_public ? ("public" as const) : ("private" as const),
    storageLabel: storageLabel || copy.cloud,
    storageTone: storageTone || "cloud",
    recordCount,
    durationDays: ongoingDays,
    latestTime: latestUpdate,
    ended: archive.status === "ended",
  };

  const profileRows = [
    { label: copy.project_name_required, value: archive.title || copy.unnamed_project, field: "title" as const },
    {
      label: systemNameLabel,
      value: systemNameText,
      field: "systemName" as const,
    },
    { label: copy.category_required, value: localizedCategoryLabel, field: "category" as const },
    ...(archiveCategory === "plant"
      ? [{
          label: copy.planting_region_required,
          content: (
            <PlantingRegionEditor
              layout="attribute"
              language={language}
              value={archive.planting_region}
              canEdit={mode === "owner" && canWriteCloud}
              onSave={onSavePlantingRegion}
            />
          ),
        }]
      : []),
    { label: copy.source, value: archive.source || copy.not_filled, field: "source" as const },
    { label: copy.note, value: archive.note || copy.not_filled, field: "note" as const },
    {
      label: copy.summary,
      value: archive.archive_summary || copy.not_filled,
      field: "archiveSummary" as const,
    },
    { label: copy.created_time, value: createdAtText },
    { label: copy.latest_update, value: latestUpdateDisplay },
    { label: copy.record_count, value: `${recordCount}` },
    { label: copy.duration_days, value: durationText },
  ];

  async function saveProfileField(change: ArchiveProfileFieldSave) {
    if (change.field === "title") {
      const cleanValue = change.value.trim();
      if (!cleanValue) throw new Error(copy.project_name_empty);
      if (cleanValue !== (archive.title || "")) await onSaveTitle?.(cleanValue);
      return;
    }

    if (change.field === "category") {
      if (
        change.value === "plant" &&
        !normalizePlantingRegion(archive.planting_region)
      ) {
        throw new Error(
          language === "zh"
            ? "种植地区为必填项，请先填写种植地区。"
            : "Planting region is required. Fill it in before changing this project to Planting."
        );
      }
      if (change.value !== archiveCategory) await onSaveCategory?.(change.value);
      return;
    }

    if (change.field === "systemName") {
      const cleanValue = change.value.name.trim();
      if (!cleanValue) throw new Error(copy.system_name_empty);
      if (cleanValue !== systemNameText || change.value.candidateId || (change.value.category && change.value.category !== archiveCategory)) {
        await onSaveSystemName?.({ ...change.value, name: cleanValue });
      }
      return;
    }

    if (change.field === "source") {
      const cleanValue = change.value.trim();
      if (cleanValue !== (archive.source || "")) await onSaveSource?.(cleanValue);
      return;
    }

    if (change.field === "note") {
      const cleanValue = change.value.trim();
      if (cleanValue !== (archive.note || "")) await onSaveNote?.(cleanValue);
      return;
    }

    if (change.field === "archiveSummary") {
      const cleanValue = change.value.trim();
      if (cleanValue !== (archive.archive_summary || "")) await onSaveArchiveSummary?.(cleanValue);
    }
  }

  return (
    <ArchiveDetailHeaderView
      project={projectView}
      eyebrow={
        <>
          <span>
            {mode === "owner"
              ? copy.project_archive
              : `${username}${copy.user_project_archive_suffix}`}
          </span>
          {archive.status === "ended" ? (
            <ArchiveStatusBadge kind="ended">{copy.ended}</ArchiveStatusBadge>
          ) : null}
        </>
      }
      latestUpdateText={`${copy.latest_update} ${latestUpdateDisplay}`}
      recordCountText={`${copy.records} ${recordCount}`}
      durationText={ongoingDays ? durationText : undefined}
      encyclopediaHref={encyclopediaHref}
      profileRows={profileRows}
      profileEditor={
        mode === "owner" && canWriteCloud
          ? {
              values: {
                title: archive.title || "",
                category: archiveCategory,
                systemName: systemNameText,
                source: archive.source || "",
                note: archive.note || "",
                archiveSummary: archive.archive_summary || "",
              },
              onSaveField: saveProfileField,
              systemNameMode,
              systemNameCandidates,
              systemNameCandidatesLoading,
              systemNameHint:
                systemNameMode === "text"
                  ? copy.other_system_hint
                  : copy.candidate_system_hint,
            }
          : undefined
      }
      profileActions={
        showProfileActions && mode === "owner" ? (
          <>
            {onSaveToLocal && saveToLocalLabel ? (
              <button
                type="button"
                onClick={onSaveToLocal}
                disabled={saveToLocalDisabled}
                style={{
                  ...profileActionButtonStyle,
                  opacity: saveToLocalDisabled ? 0.55 : 1,
                  cursor: saveToLocalDisabled ? "not-allowed" : "pointer",
                }}
              >
                {saveToLocalLabel}
              </button>
            ) : null}
            {canWriteCloud ? (
              <button type="button" onClick={onToggleArchiveStatus} style={profileActionButtonStyle}>
                {archive.status === "ended" ? copy.restore : copy.end}
              </button>
            ) : null}
            {canWriteCloud || archive.is_public ? (
              <button type="button" onClick={onToggleArchiveVisibility} style={profileActionButtonStyle}>
                {archive.is_public ? copy.set_private : copy.set_public}
              </button>
            ) : null}
            <button type="button" onClick={onDeleteArchive} style={profileDangerButtonStyle}>
              {copy.move_to_trash}
            </button>
          </>
        ) : null
      }
      profileExtra={profileExtra}
      profileAlwaysOpen
      showPageChrome={showPageChrome}
      showSystemNameInTitle={false}
    />
  );
}

function getLocalizedCategoryLabel(
  category: ArchiveCategory,
  copy: ReturnType<typeof useLanguage>["t"]["archive"]
) {
  if (category === "plant") return copy.categories.plant_label;
  if (category === "system") return copy.categories.system_label;
  if (category === "insect_fish") return copy.categories.insect_fish_label;
  return copy.categories.other_label;
}

function normalizeArchiveCategory(value?: string | null): ArchiveCategory {
  if (value === "plant" || value === "system" || value === "insect_fish" || value === "other") {
    return value;
  }

  return "other";
}

function getOngoingDays(createdAt?: string | null) {
  if (!createdAt) return null;

  const startedAt = new Date(createdAt);
  if (Number.isNaN(startedAt.getTime())) return null;

  const startDate = new Date(
    startedAt.getFullYear(),
    startedAt.getMonth(),
    startedAt.getDate()
  ).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  return Math.max(1, Math.floor((today - startDate) / dayMs) + 1);
}

const profileActionButtonStyle = {
  border: "1px solid #d6dfd1",
  borderRadius: 999,
  background: "#fff",
  color: "#52624b",
  fontSize: 13,
  fontWeight: 800,
  padding: "7px 12px",
  cursor: "pointer",
} as const;

const profileDangerButtonStyle = {
  ...profileActionButtonStyle,
  color: "#c85f5a",
  border: "1px solid #efd8d5",
} as const;
