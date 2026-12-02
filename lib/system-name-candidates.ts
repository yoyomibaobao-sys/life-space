import { loadOfflineGuideDirectory, rememberGuideDirectory } from "@/lib/offline-guide-directory";
import {
  archiveCategoryOptions,
  getDefaultSystemNames,
  isNonPlantArchiveCategory,
  type ArchiveCategory,
} from "@/lib/archive-categories";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SystemNameCandidateSource =
  | "plant_species"
  | "builtin"
  | "public_guide"
  | "cloud_archive"
  | "local_archive"
  | "current";

export type SystemNameCandidate = {
  id?: string | null;
  label: string;
  source: SystemNameCandidateSource;
  description?: string;
  plantId?: string | null;
  plantSlug?: string | null;
  aliasType?: string | null;
  relationType?: string | null;
  aliases?: string[];
  searchText?: string;
  category?: ArchiveCategory;
  sectionName?: string;
  sectionNameEn?: string;
};

export type SystemNameCandidateMode = "cloud" | "local";

export type SystemNameCandidateSupabase = Pick<SupabaseClient, "from">;

type PlantSpeciesCandidateRow = {
  id?: string | null;
  common_name?: string | null;
  scientific_name?: string | null;
  slug?: string | null;
  is_active?: boolean | null;
  aliases?: string[];
  display_name?: string | null;
  search_text?: string | null;
};

type PlantSpeciesAliasRow = {
  species_id?: string | null;
  alias_name?: string | null;
  normalized_name?: string | null;
  alias_type?: string | null;
  relation_type?: string | null;
};

type PublicGuideCandidateRow = {
  id?: string | null;
  name?: string | null;
  name_en?: string | null;
  category?: ArchiveCategory;
  guide_sections?: { name?: string | null; name_en?: string | null } | null;
};

export type GetSystemNameCandidatesParams = {
  category?: ArchiveCategory | string | null;
  query?: string | null;
  currentValue?: string | null;
  mode?: SystemNameCandidateMode;
  includeUserArchives?: boolean;
  includeOtherCategories?: boolean;
  supabase?: SystemNameCandidateSupabase | null;
  userId?: string | null;
  cloudExistingNames?: Array<string | null | undefined>;
  localExistingNames?: Array<string | null | undefined>;
  plantSpeciesRows?: PlantSpeciesCandidateRow[];
  plantAliasRows?: PlantSpeciesAliasRow[];
  limit?: number | null;
};

export function normalizeSystemName(value?: string | null) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function getCandidateKey(value: string) {
  return normalizeSystemName(value).toLowerCase();
}

function addCandidate(
  map: Map<string, SystemNameCandidate>,
  candidate: Omit<SystemNameCandidate, "label"> & { label?: string | null }
) {
  const label = normalizeSystemName(candidate.label);
  if (!label) return;

  const key = `${candidate.category || ""}:${getCandidateKey(label)}`;
  const existing = map.get(key);
  if (existing) {
    const aliases = Array.from(new Set([...(existing.aliases || []), ...(candidate.aliases || [])]));
    map.set(key, {
      ...existing,
      aliases,
      sectionName: existing.sectionName || candidate.sectionName,
      sectionNameEn: existing.sectionNameEn || candidate.sectionNameEn,
      searchText: buildSearchText(existing.searchText, candidate.searchText, aliases),
    });
    return;
  }

  map.set(key, {
    ...candidate,
    label,
    searchText: candidate.searchText || buildSearchText(label, candidate.description, candidate.aliases),
  });
}

function buildSearchText(...parts: Array<string | string[] | null | undefined>) {
  return parts
    .flatMap((part) => (Array.isArray(part) ? part : [part]))
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

type SearchableSystemNameCandidate = {
  label: string;
  description?: unknown;
  searchText?: string;
  aliases?: string[];
  category?: ArchiveCategory;
  source?: string;
};

function matchesQuery(candidate: SearchableSystemNameCandidate, query?: string | null) {
  const keyword = normalizeSystemName(query).toLowerCase();
  if (!keyword) return true;

  return (
    candidate.label.toLowerCase().includes(keyword) ||
    (typeof candidate.description === "string" && candidate.description.toLowerCase().includes(keyword)) ||
    String(candidate.searchText || "").toLowerCase().includes(keyword) ||
    Boolean(candidate.aliases?.some((alias) => alias.toLowerCase().includes(keyword)))
  );
}

function normalizeCategory(value?: ArchiveCategory | string | null): ArchiveCategory {
  if (value === "plant" || value === "system" || value === "insect_fish" || value === "other") {
    return value;
  }

  return "other";
}

const STRONG_ALIAS_RELATION_TYPES = new Set(["exact", "common_name", "old_scientific_name"]);

export function isStrongSystemNameAliasRelationType(value?: string | null) {
  return !value || STRONG_ALIAS_RELATION_TYPES.has(value);
}

function buildPlantCandidatesFromRows(
  speciesRows: PlantSpeciesCandidateRow[] = [],
  aliasRows: PlantSpeciesAliasRow[] = []
) {
  const aliasesBySpecies = new Map<string, string[]>();

  aliasRows.forEach((alias) => {
    if (!alias.species_id) return;
    if (!isStrongSystemNameAliasRelationType(alias.relation_type)) return;

    const list = aliasesBySpecies.get(alias.species_id) || [];
    if (alias.alias_name) list.push(alias.alias_name);
    if (alias.normalized_name && alias.normalized_name !== alias.alias_name) {
      list.push(alias.normalized_name);
    }
    aliasesBySpecies.set(alias.species_id, list);
  });

  return speciesRows.map((species) => {
    const aliases = Array.from(new Set([...(species.aliases || []), ...(aliasesBySpecies.get(species.id || "") || [])]));
    const displayName =
      normalizeSystemName(species.display_name) ||
      normalizeSystemName(species.common_name) ||
      normalizeSystemName(species.scientific_name) ||
      "未命名植物";

    return {
      id: species.id || null,
      plantId: species.id || null,
      plantSlug: species.slug || null,
      label: displayName,
      source: "plant_species" as const,
      category: "plant" as const,
      aliases,
      description: [
        normalizeSystemName(species.scientific_name),
        aliases.length ? `别名：${aliases.slice(0, 4).join("、")}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      searchText: buildSearchText(
        displayName,
        species.common_name,
        species.scientific_name,
        species.slug,
        aliases
      ),
    } satisfies SystemNameCandidate;
  });
}

async function loadPlantSpeciesCandidates(supabase?: SystemNameCandidateSupabase | null) {
  if (!supabase) return [];

  try {
    const [{ data: speciesData, error: speciesError }, { data: aliasData, error: aliasError }] =
      await Promise.all([
        supabase
          .from("plant_species")
          .select("id, common_name, scientific_name, slug, is_active")
          .eq("is_active", true)
          .order("common_name", { ascending: true }),
        supabase
          .from("plant_species_aliases")
          .select("species_id, alias_name, normalized_name, alias_type, relation_type, plant_species!inner(is_active)")
          .eq("plant_species.is_active", true),
      ]);

    if (speciesError) {
      console.warn("load system name plant candidates failed:", speciesError);
      return [];
    }

    if (aliasError) {
      console.warn("load system name plant aliases failed:", aliasError);
    }

    return buildPlantCandidatesFromRows(
      (speciesData || []) as PlantSpeciesCandidateRow[],
      aliasError ? [] : ((aliasData || []) as PlantSpeciesAliasRow[])
    );
  } catch (error) {
    console.warn("load system name plant candidates failed:", error);
    return [];
  }
}

async function loadCloudExistingNames(
  params: GetSystemNameCandidatesParams,
  category: ArchiveCategory
) {
  if (!params.includeUserArchives || !params.supabase || !params.userId || !isNonPlantArchiveCategory(category)) {
    return [];
  }

  try {
    const { data, error } = await params.supabase
      .from("archives")
      .select("system_name")
      .eq("user_id", params.userId)
      .eq("category", category);

    if (error) {
      console.warn("load existing archive system names failed:", error);
      return [];
    }

    return ((data || []) as Array<{ system_name?: string | null }>).map((row) => row.system_name);
  } catch (error) {
    console.warn("load existing archive system names failed:", error);
    return [];
  }
}

async function loadPublicGuideCandidates(
  supabase: SystemNameCandidateSupabase | null | undefined,
  category?: ArchiveCategory,
) {
  if (!supabase) return [];
  try {
    let query = supabase
      .from("guide_entries")
      .select("id, name, name_en, category, guide_sections(name, name_en)")
      .eq("is_active", true)
      .order("name", { ascending: true });
    if (category) query = query.eq("category", category);
    const { data, error } = await query;

    if (error) {
      console.warn("load public related guides failed:", error);
      return [];
    }
    return ((data || []) as PublicGuideCandidateRow[]).map((row) => ({
      id: row.id || null,
      label: row.name,
      source: "public_guide" as const,
      category: row.category || category,
      sectionName: row.guide_sections?.name || undefined,
      sectionNameEn: row.guide_sections?.name_en || undefined,
      aliases: row.name_en ? [row.name_en] : [],
      searchText: buildSearchText(row.name, row.name_en),
    }));
  } catch (error) {
    console.warn("load public related guides failed:", error);
    return [];
  }
}

export function dedupeSystemNameCandidates(
  candidates: Array<Omit<SystemNameCandidate, "label"> & { label?: string | null }>,
  currentValue?: string | null
) {
  const map = new Map<string, SystemNameCandidate>();

  candidates.forEach((candidate) => addCandidate(map, candidate));
  if (!Array.from(map.values()).some((candidate) => getCandidateKey(candidate.label) === getCandidateKey(currentValue || ""))) {
    addCandidate(map, { label: currentValue, source: "current" });
  }

  return Array.from(map.values());
}

type GuideCandidateIdentity = {
  label: string;
  category?: ArchiveCategory;
  source?: string;
  aliases?: string[];
  exactAliases?: string[];
};

export function resolveExactSystemNameCandidate<T extends GuideCandidateIdentity>(
  candidates: readonly T[],
  value: string,
): T | null {
  const key = getCandidateKey(value);
  if (!key) return null;
  const known = candidates.filter((candidate) => candidate.category &&
    ["plant_species", "public_guide", "builtin"].includes(candidate.source || ""));
  const canonical = known.filter((candidate) => getCandidateKey(candidate.label) === key);
  const matches = canonical.length ? canonical : known.filter((candidate) =>
    candidate.aliases?.some((alias) => getCandidateKey(alias) === key));
  const unique = new Map(matches.map((candidate) => [`${candidate.category}:${getCandidateKey(candidate.label)}`, candidate]));
  return unique.size === 1 ? Array.from(unique.values())[0] : null;
}

// Project titles may contain a guide name (e.g. 阳台番茄). Only associate a
// unique known guide in the chosen category; ambiguous titles remain editable.
export function inferProjectGuide<T extends GuideCandidateIdentity>(
  candidates: readonly T[], title: string, category: ArchiveCategory | null,
): T | null {
  if (!category) return null;
  const known = candidates.filter((candidate) => candidate.category === category &&
    ["plant_species", "public_guide", "builtin"].includes(candidate.source || ""));
  const exact = resolveExactSystemNameCandidate(known, title);
  if (exact) return exact;
  const key = getCandidateKey(title);
  if (!key) return null;
  const matches = known.filter((candidate) =>
    [candidate.label, ...(candidate.exactAliases || [])].some(value => {
      const name = getCandidateKey(value);
      return /[\u3400-\u9fff]/.test(name)
        ? name.length >= 2 && key.includes(name)
        : name.length >= 3 && (" " + key.replace(/[^\p{L}\p{N}]+/gu, " ") + " ").includes(" " + name + " ");
    }));
  const distinct = new Map(matches.map((candidate) => [getCandidateKey(candidate.label), candidate]));
  return distinct.size === 1 ? Array.from(distinct.values())[0] : null;
}

export function filterSystemNameCandidates<T extends SearchableSystemNameCandidate>(
  candidates: readonly T[],
  query: string,
  category?: ArchiveCategory | null,
  limit = 10,
): T[] {
  const key = getCandidateKey(query);
  const rank = (candidate: T) => getCandidateKey(candidate.label) === key ? 0
    : candidate.aliases?.some((alias) => getCandidateKey(alias) === key) ? 1 : 2;
  return candidates
    .filter((candidate) => matchesQuery(candidate, query) &&
      (key || !category || !candidate.category || candidate.category === category))
    .sort((left, right) => rank(left) - rank(right) ||
      Number(right.category === category) - Number(left.category === category) ||
      Number(left.source === "current") - Number(right.source === "current"))
    .slice(0, limit);
}

export type SystemNameSelection = {
  name: string;
  candidateId?: string | null;
  category?: ArchiveCategory;
  isNewCandidate?: boolean;
};

export function resolveSystemNameSelection(
  candidates: readonly SystemNameCandidate[],
  selection: SystemNameSelection,
  currentCategory: ArchiveCategory,
) {
  const name = normalizeSystemName(selection.name);
  const selected = candidates.find((candidate) =>
    getCandidateKey(candidate.label) === getCandidateKey(name) &&
    (selection.candidateId ? candidate.id === selection.candidateId
      : Boolean(selection.category && candidate.category === selection.category)));
  const candidate = selected || resolveExactSystemNameCandidate(candidates, name);
  const category = candidate?.category || currentCategory;
  return {
    name: candidate?.label || name,
    category,
    // A public guide ID is not a plant_species foreign key.
    plantId: category === "plant" ? candidate?.plantId || null : null,
    plantSlug: category === "plant" ? candidate?.plantSlug || null : null,
    candidate,
  };
}

export function hasExactSystemNameCandidate(
  candidates: SystemNameCandidate[],
  value?: string | null
) {
  const key = getCandidateKey(value || "");
  if (!key) return false;

  return candidates.some((candidate) => getCandidateKey(candidate.label) === key);
}

export function getSystemNameCandidateLabels(candidates: SystemNameCandidate[]) {
  return candidates.map((candidate) => candidate.label);
}

export async function getSystemNameCandidates(
  params: GetSystemNameCandidatesParams
): Promise<SystemNameCandidate[]> {
  if (params.mode === "local" && typeof navigator !== "undefined" && !navigator.onLine) {
    params = { ...params, supabase: null };
  }
  const category = normalizeCategory(params.category);
  const limit = params.limit === null ? undefined : params.limit ?? 10;
  const candidates: Array<Omit<SystemNameCandidate, "label"> & { label?: string | null }> = [];
  const categories = params.includeOtherCategories ? archiveCategoryOptions.map((item) => item.value) : [category];
  const publicGuidePromise = loadPublicGuideCandidates(params.supabase, params.includeOtherCategories ? undefined : category);

  if (categories.includes("plant")) {
    const plantCandidates = params.plantSpeciesRows
      ? buildPlantCandidatesFromRows(params.plantSpeciesRows, params.plantAliasRows || [])
      : await loadPlantSpeciesCandidates(params.supabase);

    candidates.push(...plantCandidates);
  }
  candidates.push(...await publicGuidePromise);
  for (const candidateCategory of categories) {
    getDefaultSystemNames(candidateCategory).forEach((name) => {
      candidates.push({ label: name, source: "builtin", category: candidateCategory });
    });
  }

  if (isNonPlantArchiveCategory(category)) {
    (params.cloudExistingNames || []).forEach((name) => {
      candidates.push({ label: name, source: "cloud_archive", category });
    });
    (params.localExistingNames || []).forEach((name) => {
      candidates.push({ label: name, source: "local_archive", category });
    });

    const remoteNames = await loadCloudExistingNames(params, category);
    remoteNames.forEach((name) => {
      candidates.push({ label: name, source: "cloud_archive", category });
    });
  }

  rememberGuideDirectory(candidates as SystemNameCandidate[]);
  if (params.mode === "local") candidates.push(...loadOfflineGuideDirectory().filter((row) => params.includeOtherCategories || row.category === category));
  return dedupeSystemNameCandidates(candidates, params.currentValue)
    .filter((candidate) => matchesQuery(candidate, params.query))
    .slice(0, limit);
}
