import { getDefaultSystemNames, type ArchiveCategory } from "@/lib/archive-categories";
import type { PlantParameterLite } from "@/lib/plant-env";
import type { SystemNameCandidate } from "@/lib/system-name-candidates";
import { findBundledPlantCategory } from "@/lib/offline-plant-category-snapshot";
import type { PublicGuideSection } from "@/lib/public-guide-library";

const KEY = "lifespace:guide-directory:v3";
// Separate, atomic authoritative snapshot. Do not mix it with additive lookup
// candidates or bundled names; a complete server catalogue may remove/rename IDs.
const PUBLIC_CATALOG_KEY = "lifespace:guide-directory:public-catalog:v1";
const PUBLIC_SECTIONS_KEY = "lifespace:guide-directory:public-sections:v1";
const LEGACY_KEYS = ["lifespace:guide-directory:v2", "lifespace:guide-directory:v1"];
const MAX_DIRECTORY_ROWS = 15_000;
const PUBLIC_SOURCES = new Set(["builtin", "plant_species", "public_guide"]);
const CATEGORIES = new Set<ArchiveCategory>([
  "plant",
  "system",
  "insect_fish",
  "other",
]);

export type OfflineGuideLanguage = "zh" | "en";

export type OfflineGuideParameter = {
  label: string;
  value: string;
  note?: string;
};

export type OfflineGuideCoreParameters = Pick<
  PlantParameterLite,
  | "sun_score"
  | "need_trellis"
  | "container_friendly_score"
  | "indoor_friendly_score"
  | "balcony_friendly_score"
>;

export type OfflineGuideDirectoryEntry = SystemNameCandidate & {
  nameEn?: string;
  sectionId?: string;
  guideSource?: "preset" | "approved";
  sortOrder?: number;
  contentTemplate?: string;
  plantCategory?: string;
  exactAliases?: string[];
  overviewZh?: string;
  overviewEn?: string;
  parametersZh?: OfflineGuideParameter[];
  parametersEn?: OfflineGuideParameter[];
  plantCoreParameters?: OfflineGuideCoreParameters;
};

// Names only: no generated species identifiers or unverified growing advice.
// Category recovery uses the public plant catalog snapshot, not a new taxonomy.
const PLANTS = "一品红 茶花 蓝莓 番茄 黄瓜 南瓜 丝瓜 冬瓜 苦瓜 辣椒 茄子 玉米 豌豆 蚕豆 毛豆 豇豆 四季豆 生菜 菠菜 油菜 苋菜 小白菜 萝卜 胡萝卜 土豆 红薯 葱 大蒜 韭菜 芦笋 香菜 罗勒 薄荷 草莓 葡萄 猕猴桃 无花果 石榴 杨梅 金桔 柠檬 月季 绣球 杜鹃 茉莉".split(" ");

export const BUNDLED_GUIDE_DIRECTORY: OfflineGuideDirectoryEntry[] = [
  ...PLANTS.map((label) => ({
    label,
    source: "builtin" as const,
    category: "plant" as const,
    plantCategory: findBundledPlantCategory(label),
  })),
  ...(["system", "insect_fish", "other"] as ArchiveCategory[]).flatMap(
    (category) =>
      getDefaultSystemNames(category).map((label) => ({
        label,
        category,
        source: "builtin" as const,
      })),
  ),
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, maxLength) : undefined;
}

function cleanAliases(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const aliases = Array.from(
    new Set(value.map((item) => cleanText(item, 160)).filter(Boolean)),
  ).slice(0, 20) as string[];
  return aliases.length ? aliases : undefined;
}

function clean(rows: unknown, legacy = false): OfflineGuideDirectoryEntry[] {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, MAX_DIRECTORY_ROWS).flatMap((row) => {
    if (!isRecord(row)) return [];
    const label = cleanText(row.label, 160);
    if (
      !label ||
      !PUBLIC_SOURCES.has(String(row.source || "")) ||
      !CATEGORIES.has(row.category as ArchiveCategory)
    ) {
      return [];
    }

    const aliases = cleanAliases(row.aliases);
    const exactAliases = cleanAliases(row.exactAliases);
    const description = cleanText(row.description, 400);
    const nameEn = cleanText(row.nameEn, 160);
    const rawPlantCategory = row.category === "plant" ? cleanText(row.plantCategory, 80) : undefined;
    const plantCategory = rawPlantCategory && rawPlantCategory.toLowerCase() !== "all" ? rawPlantCategory : undefined;
    // The old plant-species overview came from the basic care summary. Other
    // old overviews came from the member-capable client generator.
    // Old public-guide summaries could be member-generated; drop them.
    // The historical plant_species source only carried public BASIC plant
    // overviews, which remain usable offline after the v3 migration.
    const keepOverview = !legacy || row.source === "plant_species";
    const overviewZh = keepOverview && typeof row.overviewZh === "string" && row.overviewZh.trim() ? row.overviewZh : undefined;
    const overviewEn = keepOverview && typeof row.overviewEn === "string" && row.overviewEn.trim() ? row.overviewEn : undefined;

    return [
      {
        label,
        category: row.category as ArchiveCategory,
        source: row.source === "plant_species" && row.plantId === label && row.id === label ? "builtin" : row.source as OfflineGuideDirectoryEntry["source"],
        id: row.source === "plant_species" && row.plantId === label && row.id === label ? undefined : cleanText(row.id, 100),
        plantId: row.source === "plant_species" && row.plantId === label && row.id === label ? undefined : cleanText(row.plantId, 100),
        plantSlug: cleanText(row.plantSlug, 160),
        sectionId: row.source === "public_guide" ? cleanText(row.sectionId, 100) : undefined,
        guideSource: row.source === "public_guide" && (row.guideSource === "preset" || row.guideSource === "approved") ? row.guideSource : undefined,
        sortOrder: row.source === "public_guide" && typeof row.sortOrder === "number" && Number.isFinite(row.sortOrder) ? row.sortOrder : undefined,
        contentTemplate: row.source === "public_guide" ? cleanText(row.contentTemplate, 100) : undefined,
        sectionName: cleanText(row.sectionName, 80),
        sectionNameEn: cleanText(row.sectionNameEn, 80),
        searchText: cleanText(row.searchText, 1_000),
        ...(aliases ? { aliases } : {}),
        ...(exactAliases ? { exactAliases } : {}),
        ...(description ? { description } : {}),
        ...(nameEn ? { nameEn } : {}),
        ...(plantCategory ? { plantCategory } : {}),
        ...(overviewZh ? { overviewZh } : {}),
        ...(overviewEn ? { overviewEn } : {}),
      },
    ];
  });
}

export function getOfflineGuideKey(
  entry: Pick<OfflineGuideDirectoryEntry, "category" | "label">,
) {
  return `${entry.category || "other"}:${entry.label.trim().toLowerCase()}`;
}

function mergeEntries(rows: OfflineGuideDirectoryEntry[]) {
  const entries = new Map<string, OfflineGuideDirectoryEntry>();
  rows.forEach((row) => {
    const key = getOfflineGuideKey(row);
    const previous = entries.get(key);
    if (!previous) {
      entries.set(key, row);
      return;
    }
    entries.set(key, {
      ...previous,
      ...Object.fromEntries(
        Object.entries(row).filter(([, value]) => value !== undefined),
      ),
      aliases: Array.from(
        new Set([...(previous.aliases || []), ...(row.aliases || [])]),
      ),
      exactAliases: Array.from(new Set([...(previous.exactAliases || []), ...(row.exactAliases || [])])),
    } as OfflineGuideDirectoryEntry);
  });
  const merged = Array.from(entries.values());
  const lastGuideById = new Map(merged.filter(row => row.source === "public_guide" && row.id).map(row => [row.id, row]));
  return merged.filter(row => {
    if (row.source === "public_guide" && row.id && lastGuideById.get(row.id) !== row) return false;
    if (row.source !== "builtin" || row.category !== "plant") return true;
    const name = row.label.normalize("NFKC").trim().toLowerCase();
    const matches = merged.filter(candidate => candidate.source === "plant_species" && candidate.category === "plant" && candidate.plantId &&
      (candidate.exactAliases || []).some(alias => alias.normalize("NFKC").trim().toLowerCase() === name));
    return matches.length !== 1;
  });
}

export function loadOfflineGuideDirectory(): OfflineGuideDirectoryEntry[] {
  let cached: OfflineGuideDirectoryEntry[] = [];
  try {
    if (typeof localStorage !== "undefined") {
      const current = localStorage.getItem(KEY);
      if (current !== null) {
        cached = clean(JSON.parse(current));
        LEGACY_KEYS.forEach((key) => localStorage.removeItem?.(key));
      } else {
        const previous = LEGACY_KEYS.map((key) => localStorage.getItem(key)).find((value) => value !== null);
        if (previous !== undefined) {
          // Preserve known public names/IDs only. v1/v2 member text and
          // parameters never cross into offline v3, regardless of login.
          cached = clean(JSON.parse(previous), true);
          localStorage.setItem(KEY, JSON.stringify(cached));
          LEGACY_KEYS.forEach((key) => localStorage.removeItem?.(key));
        }
      }
    }
  } catch {
    // Use bundled names.
  }
  const complete = readCompletePublicGuideCatalog();
  if (complete !== null) {
    // The confirmed catalog, including an empty one, is authoritative for
    // public_guide rows. Plant-species fallbacks remain independently available.
    const plants = mergeEntries([...BUNDLED_GUIDE_DIRECTORY, ...cached]
      .filter(row => row.category === "plant" && row.source !== "public_guide"));
    return [...plants, ...complete];
  }
  return mergeEntries([...BUNDLED_GUIDE_DIRECTORY, ...cached]);
}

function readCompletePublicGuideCatalog(): OfflineGuideDirectoryEntry[] | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const stored = localStorage.getItem(PUBLIC_CATALOG_KEY);
    if (stored === null) return null;
    const raw: unknown = JSON.parse(stored);
    if (!Array.isArray(raw)) return null;
    const rows = clean(raw);
    if (rows.length !== raw.length || rows.some(row => row.source !== "public_guide" || !row.id) ||
        new Set(rows.map(row => row.id)).size !== rows.length) return null;
    return rows;
  } catch {
    return null;
  }
}

function cleanPublicGuideSections(raw: unknown): PublicGuideSection[] | null {
  if (!Array.isArray(raw)) return null;
  const rows: PublicGuideSection[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    if (!isRecord(row)) return null;
    const id = cleanText(row.id, 100), slug = cleanText(row.slug, 100), name = cleanText(row.name, 160);
    if (!id || !slug || !name || seen.has(id) || !CATEGORIES.has(row.category as ArchiveCategory)) return null;
    seen.add(id);
    rows.push({ id, slug, name, category: row.category as ArchiveCategory,
      name_en: cleanText(row.name_en, 160), summary: cleanText(row.summary, 1000),
      summary_en: cleanText(row.summary_en, 1000),
      sort_order: typeof row.sort_order === "number" && Number.isFinite(row.sort_order) ? row.sort_order : undefined });
  }
  return rows;
}
export function loadOfflinePublicGuideSections(): PublicGuideSection[] {
  try {
    const stored = localStorage.getItem(PUBLIC_SECTIONS_KEY);
    return stored ? cleanPublicGuideSections(JSON.parse(stored)) ?? [] : [];
  } catch { return []; }
}
export function rememberPublicGuideSections(sections: readonly PublicGuideSection[]) {
  try {
    const rows = cleanPublicGuideSections(sections);
    if (rows === null) return;
    const serialized = JSON.stringify(rows);
    if (localStorage.getItem(PUBLIC_SECTIONS_KEY) !== serialized) localStorage.setItem(PUBLIC_SECTIONS_KEY, serialized);
  } catch { /* Keep the previous public section snapshot. */ }
}

function rememberCompletePublicGuideCatalog(rows: readonly OfflineGuideDirectoryEntry[]) {
  try {
    if (typeof localStorage === "undefined") return;
    const cleaned = clean(rows);
    if (cleaned.length !== rows.length || cleaned.some(row => row.source !== "public_guide" || !row.id) ||
        new Set(cleaned.map(row => row.id)).size !== cleaned.length) return;
    const serialized = JSON.stringify(cleaned);
    if (localStorage.getItem(PUBLIC_CATALOG_KEY) === serialized) return;
    localStorage.setItem(PUBLIC_CATALOG_KEY, serialized);
    if (typeof window !== "undefined") window.dispatchEvent(new Event("lifespace-guide-directory-updated"));
  } catch {
    // Retain the previous complete snapshot if storage is unavailable.
  }
}

export function findOfflineGuideEntry(rows: OfflineGuideDirectoryEntry[], key: string) {
  const normalized = decodeURIComponent(key).trim().toLocaleLowerCase();
  return rows.find((row) => [getOfflineGuideKey(row), row.id, row.plantId,
    row.plantSlug, row.label, row.nameEn, ...(row.aliases || [])]
    .some((value) => String(value || "").toLocaleLowerCase() === normalized));
}

export function getOfflinePlantCategory(entry: OfflineGuideDirectoryEntry): string | undefined {
  if (entry.category !== "plant") return undefined;
  const category = entry.plantCategory?.trim();
  return category && category.toLowerCase() !== "all" ? category : findBundledPlantCategory(entry.label);
}

export function rememberGuideDirectory(rows: readonly OfflineGuideDirectoryEntry[]) {
  try {
    if (typeof localStorage === "undefined") return;
    const merged = mergeEntries([
      ...loadOfflineGuideDirectory(),
      ...clean(rows),
    ]);
    const serialized = JSON.stringify(clean(merged));
    if (localStorage.getItem(KEY) === serialized) return;
    localStorage.setItem(KEY, serialized);
    if (typeof window !== "undefined") window.dispatchEvent(new Event("lifespace-guide-directory-updated"));
  } catch {
    // Local recording does not depend on the guide cache.
  }
}

// Only the public catalog projection can populate shared overview metadata.
// This helper must never receive or copy the protected member-detail payload.
export function rememberPublicGuideCatalogRows(kind: "plant" | "guide", catalogs: readonly Record<string, unknown>[], complete = false, bootstrapOnly = false) {
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value : undefined;
  const rows: OfflineGuideDirectoryEntry[] = [];
  for (const catalog of catalogs) {
    const id = text(catalog.id);
    const label = text(kind === "plant" ? catalog.common_name : catalog.name);
    const category = kind === "plant" ? "plant" : catalog.category as ArchiveCategory;
    if (!id || !label || catalog.is_active !== true || !CATEGORIES.has(category)) continue;
    const aliases = kind === "plant" && Array.isArray(catalog.aliases) ? catalog.aliases.filter(isRecord) : [];
    const guideNameEn = kind === "guide" ? text(catalog.name_en) : undefined;
    rows.push({id, label, category, source: kind === "plant" ? "plant_species" : "public_guide",
      ...(kind === "plant" ? {plantId:id, plantSlug:text(catalog.slug), plantCategory:text(catalog.category)} : {}),
      nameEn: text(kind === "plant" ? catalog.scientific_name : catalog.name_en),
      aliases: kind === "guide" ? (guideNameEn ? [guideNameEn] : []) : aliases.flatMap(alias => text(alias.alias_name) ? [text(alias.alias_name)!] : []),
      ...(kind === "guide" ? {searchText: [label, guideNameEn].filter(Boolean).join(" "), sectionId: text(catalog.section_id),
        guideSource: catalog.source === "preset" || catalog.source === "approved" ? catalog.source : undefined,
        sortOrder: typeof catalog.sort_order === "number" ? catalog.sort_order : undefined,
        contentTemplate: text(catalog.content_template)} : {}),
      exactAliases: aliases.flatMap(alias => alias.relation_type === "exact" && text(alias.alias_name) ? [text(alias.alias_name)!] : []),
      overviewZh: text(kind === "plant" ? catalog.summary_zh : catalog.summary),
      overviewEn: text(catalog.summary_en),
    });
  }
  if (kind === "guide" && complete) {
    // Only callers that successfully read ALL pages may request replacement.
    // Reject malformed/partial projections rather than deleting cached entries.
    if (rows.length === catalogs.length && (!bootstrapOnly || readCompletePublicGuideCatalog() === null)) rememberCompletePublicGuideCatalog(rows);
    return;
  }
  if (rows.length) rememberGuideDirectory(rows);
}

export function getOfflineGuideName(
  entry: OfflineGuideDirectoryEntry,
  language: OfflineGuideLanguage,
) {
  return language === "en" && entry.nameEn ? entry.nameEn : entry.label;
}

export function getOfflineGuideOverview(
  entry: OfflineGuideDirectoryEntry,
  language: OfflineGuideLanguage,
) {
  const exact = language === "en" ? entry.overviewEn : entry.overviewZh;
  if (exact) return exact;

  const name = getOfflineGuideName(entry, language);
  if (language === "en") {
    const messages: Record<ArchiveCategory, string> = {
      plant: `${name} does not yet have a cached species overview. Use the basic checks below as a general starting framework, then reconnect to refresh verified details.`,
      system: `${name} does not yet have a cached overview. Start by checking its purpose, scale, materials, and operating safety, then reconnect for verified details.`,
      insect_fish: `${name} does not yet have a cached overview. Start by checking habitat, capacity, compatibility, and observation needs, then reconnect for verified details.`,
      other: `${name} does not yet have a cached overview. Use the basic checks below as a general starting framework, then reconnect for verified details.`,
    };
    return messages[entry.category || "other"];
  }

  const messages: Record<ArchiveCategory, string> = {
    plant: `${name} 暂无已缓存的物种概要。可先按下方基础项做通用核对，联网后再刷新经核实的详细资料。`,
    system: `${name} 暂无已缓存的概要。可先核对用途、规模、材料与操作安全，联网后再刷新经核实的详细资料。`,
    insect_fish: `${name} 暂无已缓存的概要。可先核对生境、承载量、相容性与观察要求，联网后再刷新经核实的详细资料。`,
    other: `${name} 暂无已缓存的概要。可先按下方基础项做通用核对，联网后再刷新经核实的详细资料。`,
  };
  return messages[entry.category || "other"];
}

export function getOfflineGuideParameters(
  entry: OfflineGuideDirectoryEntry,
  language: OfflineGuideLanguage,
): OfflineGuideParameter[] {
  const generic: Record<ArchiveCategory, Record<OfflineGuideLanguage, OfflineGuideParameter[]>> = {
    plant: {
      zh: [
        { label: "光照", value: "以实际种类资料与现场光照为准" },
        { label: "栽培场景", value: "先核对地栽、盆栽或阳台条件" },
        { label: "室内", value: "先核对自然光、通风与可用空间" },
      ],
      en: [
        { label: "Light", value: "Check the exact species and actual site light" },
        { label: "Growing setting", value: "Confirm ground, container, or balcony conditions" },
        { label: "Indoors", value: "Check natural light, airflow, and available space" },
      ],
    },
    system: {
      zh: [
        { label: "用途", value: "先明确目标与适用场景" },
        { label: "规模", value: "按空间与维护能力确定" },
        { label: "安全", value: "核对材料、承载与操作要求" },
      ],
      en: [
        { label: "Purpose", value: "Define the goal and intended setting first" },
        { label: "Scale", value: "Match available space and maintenance capacity" },
        { label: "Safety", value: "Check materials, loads, and operating requirements" },
      ],
    },
    insect_fish: {
      zh: [
        { label: "生境", value: "先核对温度、空间与基础环境" },
        { label: "相容性", value: "确认物种、数量与混养关系" },
        { label: "观察", value: "建立稳定的状态与异常记录" },
      ],
      en: [
        { label: "Habitat", value: "Check temperature, space, and baseline conditions" },
        { label: "Compatibility", value: "Confirm species, stocking, and cohabitation" },
        { label: "Observation", value: "Keep consistent health and exception notes" },
      ],
    },
    other: {
      zh: [
        { label: "目标", value: "先明确用途与期望结果" },
        { label: "条件", value: "核对空间、材料与环境限制" },
        { label: "记录", value: "保留关键步骤与结果供复盘" },
      ],
      en: [
        { label: "Goal", value: "Define the purpose and expected outcome" },
        { label: "Conditions", value: "Check space, materials, and environmental limits" },
        { label: "Records", value: "Keep key steps and outcomes for review" },
      ],
    },
  };
  return generic[entry.category || "other"][language];
}
