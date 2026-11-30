import { normalizePlantCategoryKey } from "@/lib/plant-shared";
import { getTranslations, type Language } from "@/lib/i18n";

type PlantPhParameters = {
  ph_sensitivity_score?: unknown;
  ph_min?: unknown;
  ph_max?: unknown;
  ph_medium?: unknown;
};

type PlantGuideSource = {
  category?: string | null;
  sub_category?: string | null;
};

export function isEmpty(value: unknown) {
  return value === null || value === undefined || value === "";
}

export function hasText(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

export function formatRange(
  min: unknown,
  max: unknown,
  suffix = "",
  language: Language = "zh"
) {
  const copy = getTranslations(language).plant.detail;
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

export function scoreLabel(value: unknown) {
  if (isEmpty(value)) return null;
  return `${value}/10`;
}

export function phRequirementLabel(value: unknown, language: Language = "zh") {
  const copy = getTranslations(language).plant.detail;
  if (isEmpty(value)) return null;

  const score = Number(value);
  if (Number.isNaN(score)) return null;

  if (score <= 2) return copy.ph_very_broad;
  if (score <= 4) return copy.ph_broad;
  if (score <= 6) return copy.ph_moderate;
  if (score <= 8) return copy.ph_sensitive;
  return copy.ph_very_sensitive;
}

export function phRequirementText(
  parameters?: PlantPhParameters | null,
  language: Language = "zh"
) {
  // The sensitivity score is retained for existing filters, not presented as
  // a qualitative conclusion about the numerical pH range.
  const valid = (value: unknown): number | undefined => {
    if (typeof value !== "number" && typeof value !== "string") return undefined;
    if (typeof value === "string" && !value.trim()) return undefined;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= 14 ? n : undefined;
  };
  const min = valid(parameters?.ph_min);
  const max = valid(parameters?.ph_max);
  if (min !== undefined && max !== undefined && min > max) return null;
  const phRange = formatRange(min, max, "", language);
  return phRange ? `pH ${phRange}` : null;
}

// The historical numeric column does not record a measurement medium.
// Never treat a terrestrial/root-medium value as a water-column pH.
export function plantPhCard(parameters: PlantPhParameters | null | undefined, speciesId: string | null | undefined, language: Language = "zh") {
  const labels = getTranslations(language).plant.detail.parameter_labels;
  const value = phRequirementText(parameters, language);
  const medium = parameters?.ph_medium;
  const waterRooted = speciesId === "d7233ec3-78eb-4f91-a03c-1cd0acc32f05" || speciesId === "67dc884b-f357-4bf1-a30e-cc85f98692cf";
  const orchid = speciesId === "fe348e91-fbd1-4428-a40a-5b2bf37fe896" || speciesId === "376c3541-fe3a-44ac-ae55-9405404cf281";
  const label = medium === "water" ? labels.water_ph : medium === "substrate" ? labels.substrate_ph :
    medium === "soil" ? labels.soil_ph : waterRooted || orchid ? labels.unspecified_ph : labels.soil_ph;
  // These two established species have explicit acid-soil care guidance;
  // do not infer an exception merely from a sensitivity score.
  const acid = speciesId === "9e7bd8ee-ab72-46e0-82b1-1946f2930ad7" || speciesId === "1be82aea-64b4-44fc-b8b3-707abe8ccb68";
  return {label, value: value && acid && medium !== "water" ? `${value} · ${labels.acidic_soil}` : value};
}

export function difficultyMeta(value: unknown, language: Language = "zh") {
  const copy = getTranslations(language).plant.detail;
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

export function categoryLabel(value?: string | null, language: Language = "zh") {
  const plantCopy = getTranslations(language).plant;
  if (!value) return plantCopy.uncategorized;
  return (plantCopy.categories as Record<string, string>)[value] || value;
}

export function guideTitle(
  plant?: PlantGuideSource | null,
  language: Language = "zh"
) {
  const labels = getTranslations(language).plant.detail.guide_titles;
  const category = normalizePlantCategoryKey(plant?.category);
  const subCategory = plant?.sub_category;

  if (category === "flower") {
    return subCategory === "flowering_tree" || subCategory === "flowering_shrub"
      ? labels.flowering_pruning
      : labels.flowering;
  }

  if (category === "houseplant") return labels.foliage_propagation;
  if (category === "succulent") return labels.propagation;
  if (category === "fruit") return labels.harvest_pruning;

  return labels.harvest;
}

export function getPhotoperiodTypeLabel(
  value?: string | null,
  language: Language = "zh"
) {
  if (!value || value === "unknown") return null;
  const labels = getTranslations(language).plant.detail.photoperiod_types;
  return (labels as Record<string, string>)[value] || value;
}

export function getPhotoperiodStageLabel(
  value?: string[] | null,
  language: Language = "zh"
) {
  if (!Array.isArray(value) || value.length === 0) return null;
  const plantCopy = getTranslations(language).plant;
  const labels = plantCopy.detail.photoperiod_stages;
  return value
    .map((stage) => (labels as Record<string, string>)[stage] || stage)
    .join(plantCopy.alias_separator);
}
