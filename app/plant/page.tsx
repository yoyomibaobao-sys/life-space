"use client";

import MobileNetworkUnavailableState from "@/components/mobile/MobileNetworkUnavailableState";
import Link, { useInternalNavigate } from "@/components/navigation/InternalLink";
import { PlantDirectoryContext, type PlantIndexProps } from "@/components/plant/PlantDirectoryContext";
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { readMemberGuideLibrary, refreshMemberGuideLibrary } from "@/lib/member-guide-cache";
import {
  type EnvironmentFilters,
  type PlantParameterLite,
  getEnvironmentTags,
  matchesEnvironmentFilters,
} from "@/lib/plant-env";
import {
  loadPlantBasicOverviewsCompat,
  loadPublicPlantCatalogPage,
  type PlantBasicOverviewCompatRow,
  type PublicPlantCatalogRow,
} from "@/lib/plant-guide-compat";
import {
  rememberGuideDirectory,
  rememberPublicGuideCatalogRows,
  rememberPublicGuideSections,
  loadOfflinePublicGuideSections,
  loadOfflineGuideDirectory,
  getOfflineGuideKey,
  getOfflinePlantCategory,
  type OfflineGuideDirectoryEntry,
} from "@/lib/offline-guide-directory";
import UiIcon from "@/components/ui/UiIcon";
import { useWeb, WebCollectionControls } from "@/components/ui/WebCards";
import { useLanguage } from "@/lib/i18n/useLanguage";
import GuideCategoryTabs from "@/components/plant/GuideCategoryTabs";
import { findBundledPlantCategory } from "@/lib/offline-plant-category-snapshot";
import MobileSearchField from "@/components/search/MobileSearchField";
import GuideSearchResults from "@/components/plant/GuideSearchResults";
import GuideResultsBar from "@/components/plant/GuideResultsBar";
import { loadGuideDirectoryRows, searchGuideDirectory } from "@/lib/guide-directory-search";
import { getGuideInterestCount } from "@/lib/guide-interests";
import { buildLoginHref } from "@/lib/auth-return";
import { buildGuideDirectoryHref } from "@/lib/guide-directory-navigation";
import { isMissingDatabaseFunction } from "@/lib/supabase-schema-compat";
import HomeSectionTabs from "@/components/home/HomeSectionTabs";
import { type ArchiveCategory } from "@/lib/archive-categories";
import {
  getPublicGuideFilterLabel,
  getPublicGuideFilterTraits,
  getAquaticHabitatTraits,
  getPublicGuideName,
  getPublicGuideSectionName,
  getPublicGuideSummary,
  getPublicGuideTemperatureLabel,
  getPublicGuideAmbientTemperatureLabel,
  matchesPublicGuideFilters,
  publicGuideCopy,
  publicGuideWaterFilterOptions,
  sortPublicGuides,
  selectActivePublicGuideEntries,
  type PublicGuideEntry,
  type PublicGuideFilters,
  type PublicGuideSection,
} from "@/lib/public-guide-library";

const PLANT_SEARCH_HISTORY_KEY = "lifespace:plant-guide:recent-searches:v1";
const PLANT_SEARCH_STATE_KEY = "lifespace:plant-guide:search-state:v1";
const MAX_RECENT_SEARCHES = 8;
const INITIAL_VISIBLE_PLANT_COUNT = 24;
const PLANT_BATCH_SIZE = 24;
const GUIDE_REMOTE_TIMEOUT_MS = 7000;

function withGuideRemoteTimeout<T>(
  promise: PromiseLike<T>,
  timeoutMs = GUIDE_REMOTE_TIMEOUT_MS,
): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    Promise.resolve(promise).then((value) => finish(value)).catch(() => finish(null));
  });
}

function replaceGuideDirectoryUrl(section: ArchiveCategory, query = "", category = "all") {
  window.history.replaceState(window.history.state, "", buildGuideDirectoryHref(section, query, category));
}

let hasCheckedInitialPlantNavigation = false;

function isPageReload() {
  if (hasCheckedInitialPlantNavigation) return false;
  hasCheckedInitialPlantNavigation = true;

  try {
    const navigationEntry = window.performance.getEntriesByType(
      "navigation"
    )[0] as PerformanceNavigationTiming | undefined;

    if (!navigationEntry || navigationEntry.type !== "reload") return false;

    const initialUrl = new URL(navigationEntry.name, window.location.href);

    return (
      initialUrl.pathname === window.location.pathname &&
      initialUrl.search === window.location.search
    );
  } catch {
    return false;
  }
}

type PlantItem = {
  id: string;
  slug?: string | null;
  common_name?: string | null;
  scientific_name?: string | null;
  family?: string | null;
  category?: string | null;
  sub_category?: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
};

type AliasItem = {
  species_id: string;
  alias_name: string;
  relation_type?: string | null;
};

type BasicOverview = PlantBasicOverviewCompatRow;

function normalize(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function normalizePlantCategoryKey(value?: string | null) {
  const key = String(value || "").trim().toLowerCase();

  if (key === "medicinal") return "herb";
  if (key === "field_crop") return "grain";

  return key === "all" ? "" : key;
}

function categoryLabel(
  value: string | null | undefined,
  labels: Record<string, string>,
  uncategorized: string
) {
  if (!value) return uncategorized;
  if (value === "all") return labels.all;
  const key = normalizePlantCategoryKey(value);
  return labels[key] || key || uncategorized;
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

function normalizeRecentSearches(items: unknown[]) {
  const seen = new Set<string>();

  return items
    .map((item) => String(item ?? "").trim())
    .filter((item) => {
      if (!item) return false;

      const key = item.toLowerCase();
      if (seen.has(key)) return false;

      seen.add(key);
      return true;
    })
    .slice(0, MAX_RECENT_SEARCHES);
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  compact = false,
  hideLabel = false,
  fill = false,
  toolbar = false,
  disabled = false,
  title,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  compact?: boolean;
  hideLabel?: boolean;
  fill?: boolean;
  toolbar?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label
      style={{
        display: "grid",
        gap: compact && hideLabel ? 0 : compact ? 4 : 6,
        minWidth: compact && !fill ? 118 : 0,
        maxWidth: compact && !fill ? 154 : undefined,
        width: fill ? "100%" : undefined,
        flex: compact && !fill ? "0 0 auto" : undefined,
      }}
    >
      {hideLabel ? null : (
        <span style={{ fontSize: compact ? 11 : 12, color: "#777" }}>{label}</span>
      )}
      <select
        aria-label={label}
        disabled={disabled}
        title={title}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{
          height: compact ? 36 : toolbar ? 42 : 38,
          minWidth: 0,
          width: fill ? "100%" : undefined,
          borderRadius: compact ? 10 : 12,
          border: "1px solid #e5e7eb",
          padding: compact ? toolbar ? "0 6px" : "0 10px" : "0 12px",
          background: "#fff",
          color: "#333",
          fontSize: compact ? 12.5 : 14,
          fontWeight: compact ? 650 : undefined,
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const EMPTY_OFFLINE_GUIDE_DIRECTORY: OfflineGuideDirectoryEntry[] = [];

export default function PlantIndexPage() {
  const props = useContext(PlantDirectoryContext);
  const navigate = useInternalNavigate();
  const directory = navigate && !props.offline && !props.offlineSignedIn
    ? EMPTY_OFFLINE_GUIDE_DIRECTORY
    : props.offlineDirectory;
  return <PlantDirectoryPage {...props} offlineDirectory={directory} />;
}

function PlantDirectoryPage({ initialGuideSearch, offline = false, offlineDirectory = EMPTY_OFFLINE_GUIDE_DIRECTORY, offlineSignedIn = false, cacheOwnerId }: PlantIndexProps) {
  const shellNavigate = useInternalNavigate();
  const { language, t } = useLanguage();
  const categoryLabels = t.plant.categories as Record<string, string>;
  const lightOptions = t.plant.light_options;
  const waterOptions = t.plant.water_options;
  const temperatureOptions = t.plant.temperature_options;
  const sceneOptions = t.plant.scene_options;
  const indoorOptions = t.plant.indoor_options;
  // Show the already bundled, public plant guide directory immediately on the
  // very first visit; cloud enrichment must not delay the initial plant tab.
  const [plants, setPlants] = useState<PlantItem[]>(() => offlineDirectory
    .filter((entry) => entry.category === "plant")
    .map((entry) => ({ id: entry.id || entry.plantId || entry.label,
      slug: entry.plantSlug, common_name: entry.label,
      scientific_name: entry.nameEn, category: getOfflinePlantCategory(entry), is_active: true })) as PlantItem[]);
  const [guideSection, setGuideSection] = useState<ArchiveCategory>("plant");
  const [publicGuides, setPublicGuides] = useState<PublicGuideEntry[]>([]);
  const [publicGuideSections, setPublicGuideSections] = useState<PublicGuideSection[]>([]);
  const [publicGuidesLoading, setPublicGuidesLoading] = useState(true);
  const [offlineAquaticOwner, setOfflineAquaticOwner] = useState<string | null>(null);
  const [publicGuidesError, setPublicGuidesError] = useState(false);
  const [plantCatalogError, setPlantCatalogError] = useState(false);
  const [aliases, setAliases] = useState<AliasItem[]>([]);
  const [basicOverviews, setBasicOverviews] = useState<BasicOverview[]>([]);
  const [basicOverviewsEn, setBasicOverviewsEn] = useState<BasicOverview[]>([]);
  const [parameters, setParameters] = useState<PlantParameterLite[]>([]);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [hasCloudAccess, setHasCloudAccess] = useState(false);
  const [interestCount, setInterestCount] = useState<number | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [publicGuideCategories, setPublicGuideCategories] = useState<Partial<Record<ArchiveCategory, string>>>({});
  const [searchStateRestored, setSearchStateRestored] = useState(false);
  const [activeCategory, setActiveCategory] = useState("all");
  const [visiblePlantCount, setVisiblePlantCount] = useState(
    INITIAL_VISIBLE_PLANT_COUNT,
  );
  const [loading, setLoading] = useState(() => !offline && !offlineDirectory.some(entry => entry.category === "plant"));
  const waitForPlantSnapshot = Boolean(shellNavigate && !offline && offlineSignedIn && cacheOwnerId);
  const [plantSnapshotOwner, setPlantSnapshotOwner] = useState<string | null>(null);
  const pendingPlantSnapshot = waitForPlantSnapshot && plantSnapshotOwner !== cacheOwnerId;
  const plantListLoading = loading || pendingPlantSnapshot;
  const [isMobileViewport, setIsMobileViewport] = useState(() => Boolean(shellNavigate && typeof window !== "undefined" && window.innerWidth < 760));
  const desktopWeb = useWeb() && !isMobileViewport;
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const desktopSearchWrapRef = useRef<HTMLDivElement>(null);
  const resultsSectionRef = useRef<HTMLElement>(null);
  const loadMorePlantsRef = useRef<HTMLDivElement>(null);
  const pendingScrollYRef = useRef<number | null>(null);
  const [filters, setFilters] = useState<EnvironmentFilters>({
    light: "all",
    water: "all",
    temperature: "all",
    scene: "all",
    indoor: "all",
  });

  useEffect(() => {
    function updateViewportMode() {
      setIsMobileViewport(window.innerWidth < 760);
    }

    updateViewportMode();
    window.addEventListener("resize", updateViewportMode);

    return () => window.removeEventListener("resize", updateViewportMode);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const storedRecent = JSON.parse(
          window.localStorage.getItem(PLANT_SEARCH_HISTORY_KEY) || "[]"
        );
        setRecentSearches(
          normalizeRecentSearches(Array.isArray(storedRecent) ? storedRecent : [])
        );
      } catch {
        setRecentSearches([]);
      }

      try {
        const initialParams = new URLSearchParams(initialGuideSearch ?? window.location.search);
        const initialSection = initialParams.get("section");
        const initialQuery = String(initialParams.get("q") || "").trim();
        if (
          initialSection === "plant" ||
          initialSection === "system" ||
          initialSection === "insect_fish" ||
          initialSection === "other"
        ) {
          setGuideSection(initialSection);
          if (initialSection === "plant" && initialParams.has("category")) {
            setActiveCategory(initialParams.get("category") || "all");
          }
          if (initialParams.has("q")) {
            setSearchInput(initialQuery);
            setQuery(initialQuery);
            const storedSearch = JSON.parse(window.sessionStorage.getItem(PLANT_SEARCH_STATE_KEY) || "null");
            if (initialSection === "plant") {
              setActiveCategory(initialParams.get("category") || storedSearch?.activeCategory || "all");
              if (storedSearch?.query === initialQuery && storedSearch?.filters) {
                const savedFilters = storedSearch.filters;
                setFilters({
                  light: String(savedFilters.light || "all"),
                  water: String(savedFilters.water || "all"),
                  temperature: String(savedFilters.temperature || "all"),
                  scene: String(savedFilters.scene || "all"),
                  indoor: String(savedFilters.indoor || "all"),
                });
              }
            } else {
              setPublicGuideCategories((current) => ({ ...current, [initialSection]: initialParams.get("category") || "all" }));
            }
            if (storedSearch?.query === initialQuery) {
              setVisiblePlantCount(Math.max(INITIAL_VISIBLE_PLANT_COUNT, Number(storedSearch.visiblePlantCount) || INITIAL_VISIBLE_PLANT_COUNT));
              if (Number.isFinite(Number(storedSearch.scrollY))) pendingScrollYRef.current = Math.max(0, Number(storedSearch.scrollY));
            }
            setSearchStateRestored(true);
            return;
          } else if (initialSection !== "plant") {
            setPublicGuideCategories((current) => ({ ...current, [initialSection]: initialParams.get("category") || "all" }));
            setSearchStateRestored(true);
            return;
          }
        }

        if (isPageReload()) {
          window.sessionStorage.removeItem(PLANT_SEARCH_STATE_KEY);
          setSearchStateRestored(true);
          return;
        }

        const storedState = JSON.parse(
          window.sessionStorage.getItem(PLANT_SEARCH_STATE_KEY) || "null"
        ) as {
          query?: unknown;
          searchInput?: unknown;
          activeCategory?: unknown;
          filters?: Partial<EnvironmentFilters>;
          scrollY?: unknown;
          visiblePlantCount?: unknown;
        } | null;

        if (!storedState) {
          setSearchStateRestored(true);
          return;
        }

        const restoredQuery = String(storedState.query ?? "").trim();
        const restoredInput = String(storedState.searchInput ?? restoredQuery).trim();
        const restoredCategory = initialSection === "plant" && initialParams.has("category")
          ? initialParams.get("category") || "all"
          : String(storedState.activeCategory ?? "all");
        const restoredFilters = storedState.filters || {};

        setQuery(restoredQuery);
        setSearchInput(restoredInput);
        setActiveCategory(restoredCategory || "all");
        setFilters({
          light: String(restoredFilters.light || "all"),
          water: String(restoredFilters.water || "all"),
          temperature: String(restoredFilters.temperature || "all"),
          scene: String(restoredFilters.scene || "all"),
          indoor: String(restoredFilters.indoor || "all"),
        });
        setVisiblePlantCount(
          Math.max(
            INITIAL_VISIBLE_PLANT_COUNT,
            Number(storedState.visiblePlantCount) || INITIAL_VISIBLE_PLANT_COUNT,
          ),
        );

        if (Number.isFinite(Number(storedState.scrollY))) {
          pendingScrollYRef.current = Math.max(0, Number(storedState.scrollY));
        }
        setSearchStateRestored(true);
      } catch {
        window.sessionStorage.removeItem(PLANT_SEARCH_STATE_KEY);
        setSearchStateRestored(true);
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const fallbackEntries = offlineDirectory.filter((entry) => entry.category === "plant");
    const fallbackPlants = fallbackEntries.map((entry) => ({
      id: entry.id || entry.plantId || entry.label,
      slug: entry.plantSlug,
      common_name: entry.label,
      scientific_name: entry.nameEn,
      category: getOfflinePlantCategory(entry),
      is_active: true,
    })) as PlantItem[];
    const fallbackAliases = fallbackEntries.flatMap((entry) => (entry.aliases || []).map((alias) => ({
      species_id: entry.id || entry.plantId || entry.label,
      alias_name: alias,
    }))) as AliasItem[];
    const fallbackOverviews = fallbackEntries.filter((entry) => entry.overviewZh).map((entry) => ({
      species_id: entry.id || entry.plantId || entry.label,
      summary: entry.overviewZh || "",
    })) as BasicOverview[];
    const fallbackOverviewsEn = fallbackEntries.filter((entry) => entry.overviewEn).map((entry) => ({
      species_id: entry.id || entry.plantId || entry.label,
      summary: entry.overviewEn || "",
    })) as BasicOverview[];
    // The bundled directory is the display baseline in both online and offline
    // modes. Remote data enriches it later and must never block the screen.
    {
      setPlantSnapshotOwner(null);
      setPlants(fallbackPlants);
      setAliases(fallbackAliases);
      setBasicOverviews(fallbackOverviews);
      setBasicOverviewsEn(fallbackOverviewsEn);
      setParameters([]);
      setLoading(!offline && fallbackPlants.length === 0);
    }
    setPlantCatalogError(false);

    // Fill only missing public categories on the rows returned by the catalog.
    const recoverCategories = <T extends PlantItem,>(rows: T[]): T[] => {
      const priorById = new Map(fallbackPlants.map(row => [row.id, row.category]));
      const priorByName = new Map(fallbackPlants.map(row => [row.common_name, row.category]));
      return rows.map(row => {
        const key = normalizePlantCategoryKey(row.category);
        if (key && key !== "all") return row;
        const candidates = [priorById.get(row.id), priorByName.get(row.common_name), findBundledPlantCategory(row.common_name || "")];
        const recovered = candidates.find(category => { const normalized = normalizePlantCategoryKey(category); return normalized && normalized !== "all"; });
        return recovered ? { ...row, category: recovered } : row;
      });
    };
    let cancelled = false;
    if (offline || (shellNavigate && offlineSignedIn && cacheOwnerId)) {
      setIsSignedIn(offlineSignedIn);
      // An offline view may keep the public basics but never inherit
      // an earlier online membership entitlement after connectivity changes.
      setHasCloudAccess(false);
      const showCached = async (rows: Awaited<ReturnType<typeof readMemberGuideLibrary>>) => {
        if (!cacheOwnerId) return;
        if (!rows && !offline && !cancelled) {
          await refreshMemberGuideLibrary(cacheOwnerId, "plant", language, () => !cancelled);
          rows = await readMemberGuideLibrary(cacheOwnerId,"plant",language);
        }
        if (!rows && !offline && !cancelled) { void load(); return; }
        if (cancelled || !rows) return;
        const catalog = rows.map(row => row.catalog as unknown as PublicPlantCatalogRow);
        setPlants(recoverCategories(catalog));
        setAliases(catalog.flatMap(row => row.aliases || []));
        const savedOverviewById = new Map(fallbackEntries.map(row => [row.plantId || row.id || row.label, row]));
        setBasicOverviews(catalog.map(row => ({species_id:row.id,summary:savedOverviewById.get(row.id)?.overviewZh ?? row.summary_zh})));
        setBasicOverviewsEn(catalog.map(row => ({species_id:row.id,summary:savedOverviewById.get(row.id)?.overviewEn ?? row.summary_en})));
        setParameters(rows.flatMap(row => row.detail.parameters ? [row.detail.parameters as PlantParameterLite] : []));
        setHasCloudAccess(true);
        setPlantSnapshotOwner(cacheOwnerId);
        setLoading(false);
      };
      if (offlineSignedIn && cacheOwnerId) void readMemberGuideLibrary(cacheOwnerId,"plant",language).then(showCached).catch(() => { if (!cancelled) {setLoading(false); setPlantSnapshotOwner(cacheOwnerId);} });
      if (offline) return () => { cancelled = true; };
      const count = () => cacheOwnerId && void getGuideInterestCount(cacheOwnerId).then(value => {if (!cancelled) setInterestCount(value);}).catch(() => {});
      count();
      return () => { cancelled = true; };
    }
    async function load() {
      const catalogRequest = withGuideRemoteTimeout(
        loadGuideDirectoryRows<PublicPlantCatalogRow>(loadPublicPlantCatalogPage),
      ).then((result) => {
        if (!cancelled && !result?.error && result?.data?.length) {
          // The catalog supplies names, categories, aliases and public summaries together.
          setPlants(recoverCategories(result.data));
          setAliases(result.data.flatMap(row => row.aliases || []));
          setBasicOverviews(result.data.map(row => ({species_id: row.id, summary: row.summary_zh})));
          setBasicOverviewsEn(result.data.map(row => ({species_id: row.id, summary: row.summary_en})));
          setLoading(false);
        }
        return result;
      });
      const authResult = await withGuideRemoteTimeout(supabase.auth.getUser());
      const user = authResult?.data.user || null;
      if (cancelled) return;

      setIsSignedIn(Boolean(user));
      if (!user || (cacheOwnerId && user.id !== cacheOwnerId)) {
        setHasCloudAccess(false);
        setParameters([]);
        setInterestCount(null);
      }

      const canReadFullGuide = Boolean(user);
      // Enable environment filters only after the corresponding parameter snapshot is ready.

      const catalogResult = await catalogRequest;
      if (cancelled) return;
      // Only the not-yet-applied migration uses the legacy column-limited path.
      const legacyCatalog = isMissingDatabaseFunction(catalogResult?.error, "get_public_plant_catalog");
      const catalogRows = legacyCatalog ? null : !catalogResult?.error ? catalogResult?.data || [] : [];
      if (catalogResult?.error && !isMissingDatabaseFunction(catalogResult.error, "get_public_plant_catalog")) {
        console.warn("load public plant catalog failed:", catalogResult.error);
      }

      const [
        plantResult,
        aliasResult,
        overviewResult,
        overviewEnResult,
        parameterResult,
        interestCountResult,
      ] = await Promise.all([
        catalogRows ? Promise.resolve({ data: catalogRows, error: null }) :
        withGuideRemoteTimeout(loadGuideDirectoryRows<PlantItem>((from, to) => supabase
          .from("plant_species")
          .select(
            "id, slug, common_name, scientific_name, family, category, sub_category, sort_order, is_active"
          )
          .eq("is_active", true)
          .order("sort_order", { ascending: true, nullsFirst: false })
          .order("common_name", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to))),

        catalogRows ? Promise.resolve({ data: catalogRows.flatMap((row) => row.aliases || []), error: null }) :
        withGuideRemoteTimeout(loadGuideDirectoryRows<AliasItem>((from, to) => supabase
          .from("plant_species_aliases")
          .select("species_id, alias_name, relation_type")
          .order("species_id", { ascending: true })
          .order("alias_name", { ascending: true })
          .range(from, to))),

        catalogRows ? Promise.resolve({ data: catalogRows.map((row) => ({
          species_id: row.id, summary: row.summary_zh,
        })) }) : withGuideRemoteTimeout(loadPlantBasicOverviewsCompat(null).then((data) => ({ data }))),

        catalogRows ? Promise.resolve({ data: catalogRows.map((row) => ({
          species_id: row.id, summary: row.summary_en,
        })) }) : withGuideRemoteTimeout(loadPlantBasicOverviewsCompat(null, "en").then((data) => ({ data }))),

        canReadFullGuide
          ? withGuideRemoteTimeout(Promise.resolve(supabase.from("plant_parameters").select(
              "species_id, sun_score, need_trellis, soil_moisture_score, drought_score, optimal_growth_temp_min, optimal_growth_temp_max, frost_damage_temp, lethal_low_temp, shade_tolerance, drought_tolerance, container_friendly_score, indoor_friendly_score, balcony_friendly_score, air_flow_score, soil_aeration_score, soil_fertility_score"
            )))
          : Promise.resolve(null),

        user ? withGuideRemoteTimeout(getGuideInterestCount(user.id)) : Promise.resolve(null),
      ]);

      if (cancelled) return;
      const plantData = plantResult?.data || [];
      const aliasData = aliasResult?.data || [];
      const overviewData = overviewResult?.data || [];
      const overviewDataEn = overviewEnResult?.data || [];
      const parameterData = parameterResult?.data || [];
      const plantError = (!legacyCatalog && (catalogResult?.error || (!catalogResult ? Error("plant_directory_timeout") : null)))
        || plantResult?.error || (!plantResult ? Error("plant_directory_timeout") : null);
      const aliasError = aliasResult?.error || (!aliasResult ? Error("plant_alias_timeout") : null);
      setPlants(recoverCategories((plantData || []).length ? plantData || [] : fallbackPlants));
      setAliases((aliasData || []).length ? aliasData || [] : fallbackAliases);
      setPlantCatalogError(Boolean(plantError || aliasError));
      setBasicOverviews((overviewData || []).length ? (overviewData || []) as BasicOverview[] : fallbackOverviews);
      setBasicOverviewsEn((overviewDataEn || []).length ? (overviewDataEn || []) as BasicOverview[] : fallbackOverviewsEn);
      setParameters(parameterData || []);
      setHasCloudAccess(canReadFullGuide && Boolean(parameterResult && !parameterResult.error && parameterResult.data));
      setInterestCount(interestCountResult);
      setPlantSnapshotOwner(cacheOwnerId ?? null);
      setLoading(false);
    }

    void load().catch(() => {
      if (cancelled) return;
      setLoading(false);
      setPlantCatalogError(true);
      setPlantSnapshotOwner(cacheOwnerId ?? null);
    });
    return () => { cancelled = true; };
  }, [offline, offline ? offlineDirectory : null, offlineSignedIn, cacheOwnerId, language]);

  // Online requests must not restart when saving their own directory cache.
  const offlinePublicDirectory = offline ? offlineDirectory : null;
  useEffect(() => {
    let cancelled = false;
    setOfflineAquaticOwner(null);
    const publicRows = (directory: OfflineGuideDirectoryEntry[]) => selectActivePublicGuideEntries(directory
      .filter(entry => entry.category !== "plant" || entry.source === "public_guide")
      .map(entry => ({ id: entry.id || getOfflineGuideKey(entry), category: entry.category || "other",
        name: entry.label, name_en: entry.nameEn, source: entry.guideSource || "preset" as const,
        section_id: entry.sectionId, content_template: entry.contentTemplate, sort_order: entry.sortOrder,
        summary: entry.overviewZh, summary_en: entry.overviewEn, is_active: true })));
    if (offlinePublicDirectory) {
      const cached = publicRows(offlinePublicDirectory);
      setPublicGuides(cached);
      setPublicGuideSections(loadOfflinePublicGuideSections());
      setPublicGuidesLoading(false);
      setPublicGuidesError(false);
      if (offlineSignedIn && cacheOwnerId) void readMemberGuideLibrary(cacheOwnerId, "guide", language).then(rows => {
        if (cancelled || !rows) return;
        const byId = new Map(rows.map(row => [row.id, row.catalog as unknown as PublicGuideEntry]));
        // Only enrich existing public IDs; never restore removed or renamed
        // entries from older member snapshots. No filters enter shared storage.
        setPublicGuides(cached.map(entry => {
          const member = byId.get(entry.id);
          if (!member || member.category !== entry.category) return entry;
          return {...entry, section_id: entry.section_id ?? member.section_id, content_template: entry.content_template ?? member.content_template, content: member.content};
        }));
        setOfflineAquaticOwner(cacheOwnerId);
      });
      return () => { cancelled = true; };
    }

    async function loadPublicGuides() {
      const [entryResolved, sectionResolved] = await Promise.all([
        withGuideRemoteTimeout(loadGuideDirectoryRows<PublicGuideEntry>((from, to) => supabase
          .rpc("get_public_guide_catalog", { p_offset: from, p_limit: to - from + 1 }))),
        withGuideRemoteTimeout(supabase
          .from("guide_sections")
          .select("id, category, slug, name, name_en, summary, summary_en, sort_order")
          .order("sort_order", { ascending: true })
          .order("name", { ascending: true })),
      ]);
      const entryResult = entryResolved || { data: [] as PublicGuideEntry[], error: Error("guide_entries_timeout") };
      const sectionResult = sectionResolved || { data: [] as PublicGuideSection[], error: Error("guide_sections_timeout") };

      let entryData = (entryResult.data || []) as PublicGuideEntry[];
      let entryError = entryResult.error;

      if (isMissingDatabaseFunction(entryError, "get_public_guide_catalog")) {
        // Staged migration: the older database still permits public metadata.
        const fallback = await withGuideRemoteTimeout(loadGuideDirectoryRows<PublicGuideEntry>((from, to) => supabase
          .from("guide_entries")
          .select("id, category, name, name_en, source, section_id, summary, summary_en, sort_order, is_active")
          .eq("is_active", true)
          .order("name", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to)));
        entryData = (fallback?.data || []) as PublicGuideEntry[];
        entryError = fallback ? fallback.error : entryError;
      }

      if (!cancelled) {
        setPublicGuidesError(Boolean(entryError || sectionResult.error));
        if (entryError) {
          // Older deployments do not have the public guide table yet. The
          // existing plant guide remains available until the migration lands.
          console.warn("load public guide library failed:", entryError);
          const cached = publicRows(loadOfflineGuideDirectory());
          setPublicGuides(previous => previous.length ? previous.map(({content, content_en, ...entry}) => entry) : cached);
        } else {
          setPublicGuides(selectActivePublicGuideEntries(entryData));
          // A successful full catalog read replaces the public snapshot, not
          // just appends names. No member filters or detail enter public storage.
          rememberPublicGuideCatalogRows("guide", entryData, true);
        }

        if (sectionResult.error) {
          console.warn("load public guide sections failed:", sectionResult.error);
          setPublicGuideSections(previous => previous.length ? previous : loadOfflinePublicGuideSections());
        } else {
          const sections = (sectionResult.data || []) as PublicGuideSection[];
          rememberPublicGuideSections(sections);
          setPublicGuideSections(sections);
        }
        setPublicGuidesLoading(false);
      }
    }

    void loadPublicGuides().catch(() => {
      if (!cancelled) {
        setPublicGuidesError(true);
        setPublicGuidesLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [offlinePublicDirectory, offlineSignedIn, cacheOwnerId, language, isSignedIn]);

  useEffect(() => {
    if (loading || (query && publicGuidesLoading) || !searchStateRestored || pendingScrollYRef.current === null) return;

    const scrollY = pendingScrollYRef.current;
    pendingScrollYRef.current = null;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => window.scrollTo({ top: scrollY }));
    });
  }, [loading, publicGuidesLoading, query, searchStateRestored, visiblePlantCount]);

  useEffect(() => {
    if (!searchPanelOpen || isMobileViewport) return;

    function closeOnOutsidePointer(event: PointerEvent) {
      if (!desktopSearchWrapRef.current?.contains(event.target as Node)) {
        setSearchPanelOpen(false);
      }
    }

    window.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => window.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [searchPanelOpen, isMobileViewport]);

  useEffect(() => {
    if (!searchStateRestored || searchInput.trim() === query) return;

    const timer = window.setTimeout(() => {
      const keyword = searchInput.trim();
      setQuery(keyword);
      setVisiblePlantCount(INITIAL_VISIBLE_PLANT_COUNT);
      persistSearchState(keyword, searchInput, INITIAL_VISIBLE_PLANT_COUNT);
      replaceGuideDirectoryUrl(guideSection, keyword, guideSection === "plant" ? activeCategory : publicGuideCategories[guideSection]);
    }, 260);

    return () => window.clearTimeout(timer);
    // persistSearchState deliberately reads the current filters and category.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideSection, searchStateRestored, searchInput]);

  const aliasMap = useMemo(() => {
    const map: Record<string, string[]> = {};

    aliases.forEach((alias) => {
      if (!alias.species_id || !alias.alias_name) return;

      if (!map[alias.species_id]) {
        map[alias.species_id] = [];
      }

      map[alias.species_id].push(alias.alias_name);
    });

    Object.keys(map).forEach((plantId) => {
      map[plantId] = uniqueTextList(map[plantId]);
    });

    return map;
  }, [aliases]);

  const guideMap = useMemo(() => {
    const map: Record<string, BasicOverview> = {};

    basicOverviews.forEach((overview) => {
      if (overview.species_id) {
        map[overview.species_id] = overview;
      }
    });

    return map;
  }, [basicOverviews]);

  const guideMapEn = useMemo(() => {
    const map: Record<string, BasicOverview> = {};

    basicOverviewsEn.forEach((overview) => {
      if (overview.species_id) {
        map[overview.species_id] = overview;
      }
    });

    return map;
  }, [basicOverviewsEn]);

  const globalSearchMatches = useMemo(
    () => searchGuideDirectory({ query, plants, aliases: aliasMap, entries: publicGuides, sections: publicGuideSections }),
    [query, plants, aliasMap, publicGuides, publicGuideSections],
  );

  const parameterMap = useMemo(() => {
    const map: Record<string, PlantParameterLite> = {};

    parameters.forEach((item) => {
      if (item?.species_id) {
        map[item.species_id] = item;
      }
    });

    return map;
  }, [parameters]);

  useEffect(() => {
    if (offline || loading || !plants.length) return;

    const rows: OfflineGuideDirectoryEntry[] = plants.flatMap((plant) => {
      const label = String(plant.common_name || plant.scientific_name || "").trim();
      if (!label || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(plant.id)) return [];
      const plantAliases = aliasMap[plant.id] || [];
      const row: OfflineGuideDirectoryEntry = {
        id: plant.id,
        plantId: plant.id,
        plantSlug: plant.slug || undefined,
        label,
        nameEn: plant.scientific_name || undefined,
        source: "plant_species",
        category: "plant",
        plantCategory: plant.category && plant.category !== "all" ? plant.category : undefined,
        aliases: plantAliases,
        exactAliases: aliases.filter(alias => alias.species_id === plant.id && alias.relation_type === "exact").map(alias => alias.alias_name),
        description: plant.scientific_name || undefined,
        searchText: [
          plant.common_name,
          plant.scientific_name,
          plant.slug,
          ...plantAliases,
        ]
          .filter(Boolean)
          .join(" "),
        overviewZh: guideMap[plant.id]?.summary || undefined,
        overviewEn: guideMapEn[plant.id]?.summary || undefined,
      };
      return [row];
    });

    rememberGuideDirectory(rows);
  }, [
    aliasMap,
    aliases,
    guideMap,
    guideMapEn,
    loading,
    offline,
    plants,
  ]);

  const categories = useMemo(() => {
    const existing = Array.from(
      new Set(
        plants
          .map((plant) => normalizePlantCategoryKey(plant.category))
          .filter(category => Boolean(category) && category !== "all") as string[]
      )
    );

    const preferred = [
      "vegetable",
      "fruit",
      "herb",
      "flower",
      "houseplant",
      "succulent",
      "grain",
      "tree",
    ];

    return [
      "all",
      ...(offline ? preferred.filter((item) => existing.includes(item)) : preferred),
      ...existing.filter((item) => !preferred.includes(item)),
    ];
  }, [plants, offline]);

  // A saved online subcategory may not exist in the reduced offline index.
  // Preserve the preference, but display all bundled plants until that category
  // becomes available; never show an empty first visit caused by stale filters.
  const visibleActiveCategory = categories.includes(activeCategory) ? activeCategory : "all";

  const categoryFilterOptions = useMemo(
    () => categories.map((category) => ({
      value: category,
      label: categoryLabel(category, categoryLabels, t.plant.uncategorized),
    })),
    [categories, categoryLabels, t.plant.uncategorized]
  );

  const mobileCategoryFilterOptions = useMemo(
    () =>
      categoryFilterOptions.map((option) => ({
        ...option,
        label:
          option.value === "all"
            ? publicGuideCopy[language].allCategories
            : language === "zh" ? option.label.replace(/\s*\/\s*/g, "/") : option.label,
      })),
    [categoryFilterOptions, language]
  );

  const filteredPlants = useMemo(() => {
    const keyword = normalize(query);

    return plants.filter((plant) => {
      const plantAliases = aliasMap[plant.id] || [];
      const inCategory =
        visibleActiveCategory === "all" || normalizePlantCategoryKey(plant.category) === visibleActiveCategory;

      if (!inCategory) return false;
      if (
        hasCloudAccess &&
        !matchesEnvironmentFilters(parameterMap[plant.id], filters)
      ) {
        return false;
      }

      if (!keyword) return true;

      const searchable = [
        plant.common_name,
        plant.scientific_name,
        plant.family,
        plant.slug,
        plant.category,
        normalizePlantCategoryKey(plant.category),
        plant.sub_category,
        ...plantAliases,
      ];

      return searchable.some((item) => normalize(item).includes(keyword));
    });
  }, [
    plants,
    aliasMap,
    query,
    visibleActiveCategory,
    parameterMap,
    filters,
    hasCloudAccess,
  ]);

  const visiblePlants = useMemo(
    () => filteredPlants.slice(0, visiblePlantCount),
    [filteredPlants, visiblePlantCount],
  );
  const hasMoreVisiblePlants = visiblePlants.length < filteredPlants.length;

  useEffect(() => {
    const node = loadMorePlantsRef.current;
    if (
      !node ||
      !hasMoreVisiblePlants ||
      typeof window.IntersectionObserver === "undefined"
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisiblePlantCount((current) =>
          Math.min(current + PLANT_BATCH_SIZE, filteredPlants.length),
        );
      },
      { rootMargin: "320px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [filteredPlants.length, hasMoreVisiblePlants]);

  const searchSuggestions = useMemo(() => {
    return searchGuideDirectory({ query: searchInput, plants, aliases: aliasMap, entries: publicGuides, sections: publicGuideSections }).slice(0, 6);
  }, [plants, aliasMap, publicGuides, publicGuideSections, searchInput]);

  const hasActiveEnvironmentFilters =
    hasCloudAccess &&
    (filters.light !== "all" ||
      filters.water !== "all" ||
      filters.temperature !== "all" ||
      filters.scene !== "all" ||
      filters.indoor !== "all");
  const activeEnvironmentFilterCount = Object.values(filters).filter(
    (value) => value !== "all",
  ).length;

  function updateFilter<K extends keyof EnvironmentFilters>(key: K, value: EnvironmentFilters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
    setVisiblePlantCount(INITIAL_VISIBLE_PLANT_COUNT);
  }

  function changeCategory(value: string) {
    setActiveCategory(value);
    setVisiblePlantCount(INITIAL_VISIBLE_PLANT_COUNT);
    replaceGuideDirectoryUrl(guideSection, query, value);
  }

  function resetFilters() {
    setFilters({
      light: "all",
      water: "all",
      temperature: "all",
      scene: "all",
      indoor: "all",
    });
    setVisiblePlantCount(INITIAL_VISIBLE_PLANT_COUNT);
  }

  function toggleMobileFilters() {
    if (mobileFiltersOpen) resetFilters();
    setMobileFiltersOpen((open) => !open);
  }

  function persistSearchState(
    nextQuery = query,
    nextInput = searchInput,
    nextVisiblePlantCount = visiblePlantCount,
  ) {
    try {
      window.sessionStorage.setItem(
        PLANT_SEARCH_STATE_KEY,
        JSON.stringify({
          query: nextQuery,
          searchInput: nextInput,
          activeCategory,
          filters,
          scrollY: window.scrollY,
          visiblePlantCount: nextVisiblePlantCount,
        })
      );
    } catch {
      // Search still works if browser storage is unavailable.
    }
  }

  function rememberSearch(value: string) {
    const keyword = value.trim();
    if (!keyword) return;

    setRecentSearches((current) => {
      const next = normalizeRecentSearches([keyword, ...current]);

      try {
        window.localStorage.setItem(PLANT_SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Keep the in-memory list when browser storage is unavailable.
      }

      return next;
    });
  }

  function executeSearch(value = searchInput) {
    const keyword = value.trim();

    setSearchInput(keyword);
    setQuery(keyword);
    setVisiblePlantCount(INITIAL_VISIBLE_PLANT_COUNT);
    setSearchPanelOpen(false);
    rememberSearch(keyword);
    persistSearchState(keyword, keyword, INITIAL_VISIBLE_PLANT_COUNT);
    replaceGuideDirectoryUrl(guideSection, keyword, guideSection === "plant" ? activeCategory : publicGuideCategories[guideSection]);

    window.requestAnimationFrame(() => {
      if (desktopWeb) window.scrollTo({ top: 0, behavior: "smooth" });
      else resultsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function openSearch() {
    setSearchPanelOpen(true);
  }

  function removeRecentSearch(value: string) {
    setRecentSearches((current) => {
      const next = current.filter((item) => item !== value);

      try {
        window.localStorage.setItem(PLANT_SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Keep the in-memory list when browser storage is unavailable.
      }

      return next;
    });
  }

  function clearRecentSearches() {
    setRecentSearches([]);

    try {
      window.localStorage.removeItem(PLANT_SEARCH_HISTORY_KEY);
    } catch {
      // The visible list is still cleared when browser storage is unavailable.
    }
  }

  function changeGuideSection(section: ArchiveCategory) {
    persistSearchState("", "", INITIAL_VISIBLE_PLANT_COUNT);
    setGuideSection(section);
    setSearchInput("");
    setQuery("");
    setSearchPanelOpen(false);
    replaceGuideDirectoryUrl(section, "", section === "plant" ? activeCategory : publicGuideCategories[section]);
  }

  function renderSearchAssist() {
    if (searchInput.trim()) {
      return (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ color: "#71806d", fontSize: 12, fontWeight: 700 }}>
            {t.plant.name_suggestions}
          </div>
          {searchSuggestions.length > 0 ? (
            searchSuggestions.map((match) => {
              const displayName = match.kind === "plant" ? match.plant.common_name || match.plant.scientific_name || t.plant.unnamed : getPublicGuideName(match.entry, language);

              return (
                <Link
                  key={match.key}
                  href={match.kind === "plant" ? `/plant/${match.plant.id}` : `/plant/guide/${match.entry.id}?from=${match.category}`}
                  onClick={() => {
                    rememberSearch(searchInput);
                    persistSearchState(searchInput.trim(), searchInput.trim());
                    replaceGuideDirectoryUrl(guideSection, searchInput.trim(), guideSection === "plant" ? activeCategory : publicGuideCategories[guideSection]);
                  }}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 11px",
                    borderRadius: 10,
                    color: "#2f3c2d",
                    textDecoration: "none",
                    background: "#f7faf5",
                  }}
                >
                  <span style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: 14 }}>{displayName}</strong>
                    {match.kind === "plant" && match.plant.scientific_name && match.plant.scientific_name !== displayName ? (
                      <span
                        style={{
                          display: "block",
                          marginTop: 2,
                          color: "#7b8578",
                          fontSize: 12,
                          fontStyle: "italic",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {match.plant.scientific_name}
                      </span>
                    ) : null}
                  </span>
                  <UiIcon name="arrow-right" size={14} style={{ color: "#789174" }} />
                </Link>
              );
            })
          ) : (
            <div style={{ color: "#7b8578", fontSize: 13, lineHeight: 1.6 }}>
              {t.plant.no_suggestions}
            </div>
          )}
        </div>
      );
    }

    return (
      <div style={{ display: "grid", gap: 8 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ color: "#71806d", fontSize: 12, fontWeight: 700 }}>{t.plant.recent_searches}</span>
          {recentSearches.length > 0 ? (
            <button
              type="button"
              onClick={clearRecentSearches}
              style={{
                border: 0,
                padding: 0,
                background: "transparent",
                color: "#8a9287",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {t.plant.clear}
            </button>
          ) : null}
        </div>

        {recentSearches.length > 0 ? (
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            {recentSearches.map((item) => (
              <span
                key={item}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  border: "1px solid #dfe8dc",
                  borderRadius: 999,
                  background: "#f8fbf7",
                  overflow: "hidden",
                }}
              >
                <button
                  type="button"
                  onClick={() => executeSearch(item)}
                  style={{
                    border: 0,
                    padding: "7px 5px 7px 10px",
                    background: "transparent",
                    color: "#496345",
                    cursor: "pointer",
                    fontSize: 13,
                  }}
                >
                  {item}
                </button>
                <button
                  type="button"
                  aria-label={`${t.plant.delete_recent_prefix}${item}`}
                  onClick={() => removeRecentSearch(item)}
                  style={{
                    border: 0,
                    padding: "7px 9px 7px 4px",
                    background: "transparent",
                    color: "#98a095",
                    cursor: "pointer",
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                >
                  <UiIcon name="close" size={14} />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <div style={{ color: "#929990", fontSize: 13 }}>{t.plant.no_recent_searches}</div>
        )}
      </div>
    );
  }

  const categoryTabs = <GuideCategoryTabs value={guideSection} onChange={changeGuideSection} />;
  const globalResultsBar = desktopWeb && query ? (
    <GuideResultsBar count={globalSearchMatches.length} loading={loading || publicGuidesLoading} global onClear={() => executeSearch("")} savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobileViewport} category={guideSection} />} />
  ) : null;
  const globalResults = query ? (
    <GuideSearchResults
      matches={globalSearchMatches}
      loading={loading || publicGuidesLoading}
      loadError={plantCatalogError || publicGuidesError}
      visibleCount={visiblePlantCount}
      signedIn={isSignedIn}
      plantSummaries={guideMap}
      onOpen={() => { rememberSearch(query); persistSearchState(); }}
      onClear={() => executeSearch("")}
      onLoadMore={() => setVisiblePlantCount((current) => current + PLANT_BATCH_SIZE)}
      savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobileViewport} category={guideSection} />}
      sectionRef={resultsSectionRef}
      hideResultsBar={desktopWeb}
    />
  ) : null;

  return (
    <>
      <HomeSectionTabs
        active="guide"
        searchEnabled={false}
        showGuestLanguageSwitcher={!shellNavigate}
      />
      <main data-desktop-collection="" style={{ padding: isMobileViewport ? "6px 10px 10px" : "10px 12px 24px", maxWidth: 1080, margin: "0 auto" }}>
      {!desktopWeb && categoryTabs}
      {guideSection === "plant" ? (
      <>
      <WebCollectionControls name="guide">
      {desktopWeb && categoryTabs}
      <section data-guide-controls
        style={{
          padding: isMobileViewport ? "6px 10px 8px" : 14,
          border: "1px solid #eee",
          borderRadius: 16,
          background: "#fff",
          boxShadow: "0 8px 24px rgba(0,0,0,0.04)",
        }}
      >
        {!isMobileViewport ? <div
          ref={desktopSearchWrapRef}
          style={{
            position: "relative",
            display: "grid",
            gridTemplateColumns: hasCloudAccess && !query ? `minmax(110px, 1.6fr) repeat(6, minmax(0, 1fr))${hasActiveEnvironmentFilters ? " auto" : ""}` : "minmax(0, 1fr) minmax(130px, 200px)",
            alignItems: "center",
            gap: 7,
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              executeSearch();
            }}
            style={{ display: "flex", gap: isMobileViewport ? 7 : 8, minWidth: 0, flex: 1 }}
          >
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              onFocus={() => {
                if (!isMobileViewport) openSearch();
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSearchPanelOpen(false);
              }}
              placeholder={t.plant.global_search}
              aria-label={t.plant.global_search}
              style={{
                width: "100%",
                minWidth: 0,
                height: 38,
                borderRadius: 12,
                border: "1px solid #dfe5dc",
                padding: isMobileViewport ? "0 11px" : "0 12px",
                background: "#fff",
                fontSize: isMobileViewport ? 13 : 14,
                boxSizing: "border-box",
                outlineColor: "#89ad82",
              }}
            />
          </form>
          <FilterSelect
            label={t.plant.category}
            value={query ? "__global" : visibleActiveCategory}
            onChange={changeCategory}
            disabled={Boolean(query)}
            title={query ? t.plant.global_search_filter_hint : undefined}
            options={query ? [{ value: "__global", label: t.plant.global_scope }] : categoryFilterOptions}
            compact hideLabel fill toolbar
          />

          {hasCloudAccess && !query ? <>
            <FilterSelect label={t.plant.light} value={filters.light} onChange={(value) => updateFilter("light", value)} options={lightOptions} compact hideLabel fill toolbar />
            <FilterSelect label={t.plant.water} value={filters.water} onChange={(value) => updateFilter("water", value)} options={waterOptions} compact hideLabel fill toolbar />
            <FilterSelect label={t.plant.temperature} value={filters.temperature} onChange={(value) => updateFilter("temperature", value)} options={temperatureOptions} compact hideLabel fill toolbar />
            <FilterSelect label={t.plant.scene} value={filters.scene} onChange={(value) => updateFilter("scene", value)} options={sceneOptions} compact hideLabel fill toolbar />
            <FilterSelect label={t.plant.indoor_reference} value={filters.indoor} onChange={(value) => updateFilter("indoor", value)} options={indoorOptions} compact hideLabel fill toolbar />
            {hasActiveEnvironmentFilters ? <button type="button" onClick={resetFilters} style={desktopFilterClearStyle}>{t.plant.clear_environment_filters}</button> : null}
          </> : null}

          {!isMobileViewport && searchPanelOpen ? (
            <div
              style={{
                position: "absolute",
                top: 46,
                left: 0,
                right: 80,
                zIndex: 20,
                padding: 13,
                border: "1px solid #dfe5dc",
                borderRadius: 14,
                background: "#fff",
                boxShadow: "0 14px 32px rgba(35,50,32,0.12)",
              }}
            >
              {renderSearchAssist()}
            </div>
          ) : null}
        </div> : null}

        <div data-guide-mobile-controls
          hidden={!isMobileViewport}
          style={{
            marginTop: isMobileViewport ? 2 : 8,
            paddingTop: isMobileViewport ? 4 : 8,
            borderTop: "1px solid #f0f0f0",
            display: isMobileViewport ? "grid" : "none",
            gap: isMobileViewport ? 6 : 8,
          }}
        >
          {isMobileViewport ? (
            <>
              <div data-guide-toolbar
                style={{
                  display: "grid",
                  gridTemplateColumns: hasCloudAccess || pendingPlantSnapshot
                    ? "minmax(0, 1fr) 100px auto"
                    : "minmax(0, 1fr) 100px",
                  alignItems: "center",
                  gap: 6,
                  width: "100%",
                }}
              >
                <MobileSearchField
                  value={searchInput}
                  onChange={setSearchInput}
                  onClear={() => setSearchInput("")}
                  placeholder={publicGuideCopy[language].searchPlaceholder}
                  ariaLabel={t.plant.global_search}
                  clearAriaLabel={t.plant.clear_search}
                />
                <FilterSelect
                  label={t.plant.category}
                  value={query ? "__global" : visibleActiveCategory}
                  onChange={changeCategory}
                  options={query ? [{ value: "__global", label: t.plant.global_scope }] : mobileCategoryFilterOptions}
                  disabled={Boolean(query)}
                  title={query ? t.plant.global_search_filter_hint : undefined}
                  compact
                  hideLabel
                  fill
                  toolbar
                />
                {hasCloudAccess || pendingPlantSnapshot ? (
                  <button
                    type="button"
                    onClick={toggleMobileFilters}
                    disabled={pendingPlantSnapshot || Boolean(query)}
                    title={query ? t.plant.global_search_filter_hint : undefined}
                    aria-expanded={!query && mobileFiltersOpen}
                    aria-label={!query && mobileFiltersOpen ? t.plant.hide_filters : t.plant.show_filters}
                    style={query ? { ...mobileFilterToggleStyle, opacity: 0.5, cursor: "default" } : mobileFilterToggleStyle}
                  >
                    {!query && mobileFiltersOpen ? t.plant.hide_filters_short : t.plant.show_filters}
                    {!query && activeEnvironmentFilterCount > 0 ? ` (${activeEnvironmentFilterCount})` : ""}
                  </button>
                ) : null}
              </div>

              {!query && hasCloudAccess && mobileFiltersOpen ? (
                <div style={mobileAdvancedFiltersStyle}>
                  <FilterSelect label={t.plant.light} value={filters.light} onChange={(value) => updateFilter("light", value)} options={lightOptions} compact hideLabel fill />
                  <FilterSelect label={t.plant.water} value={filters.water} onChange={(value) => updateFilter("water", value)} options={waterOptions} compact hideLabel fill />
                  <FilterSelect label={t.plant.temperature} value={filters.temperature} onChange={(value) => updateFilter("temperature", value)} options={temperatureOptions} compact hideLabel fill />
                  <FilterSelect label={t.plant.scene} value={filters.scene} onChange={(value) => updateFilter("scene", value)} options={sceneOptions} compact hideLabel fill />
                  <FilterSelect label={t.plant.indoor_reference} value={filters.indoor} onChange={(value) => updateFilter("indoor", value)} options={indoorOptions} compact hideLabel fill />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </section>
      {desktopWeb && (globalResultsBar || <GuideResultsBar count={filteredPlants.length} loading={plantListLoading} savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobileViewport} />} />)}
      </WebCollectionControls>

      {globalResults || <section
        data-guide-list
        ref={resultsSectionRef}
        style={{ marginTop: desktopWeb ? 0 : isMobileViewport ? 10 : 8, scrollMarginTop: 12 }}
      >
        {!desktopWeb && <GuideResultsBar count={filteredPlants.length} loading={plantListLoading} savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobileViewport} />} />}
        {plantCatalogError ? <p role="alert" style={{ color: "#71806d", fontSize: 13 }}>{t.plant.search_load_error}</p> : null}

        {plantListLoading ? (
          <div
            style={{
              padding: 20,
              border: "1px solid #eee",
              borderRadius: 16,
              background: "#fff",
              color: "#888",
            }}
          >
            {t.plant.loading}
          </div>
        ) : filteredPlants.length === 0 ? (
          <div
            style={{
              padding: 20,
              border: "1px solid #eee",
              borderRadius: 16,
              background: "#fff",
              color: "#888",
              lineHeight: 1.75,
            }}
          >
            {plantCatalogError ? t.plant.search_retry : t.plant.no_results}
          </div>
        ) : (
          <div data-guide-grid style={publicGuideGridStyle(isMobileViewport)}>
            {visiblePlants.map((plant) => {
              const plantAliases = uniqueTextList(aliasMap[plant.id] || []);
              const summary = (language === "en" ? guideMapEn : guideMap)[plant.id]?.summary;
              const envTags = hasCloudAccess
                ? getEnvironmentTags(
                    parameterMap[plant.id],
                    { includeIndoor: true },
                    language
                  ).slice(0, 6)
                : [];

              return (
                <Link
                  key={plant.id}
                  href={`/plant/${plant.id}`}
                  onClick={() => persistSearchState()}
                  style={publicGuideCardStyle(isMobileViewport)}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: language === "en" ? 6 : 12,
                      alignItems: "flex-start",
                      flexWrap: language === "en" ? "wrap" : undefined,
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: isMobileViewport ? 16 : 18, lineHeight: 1.3, maxWidth: language === "en" ? "100%" : undefined, overflowWrap: language === "en" ? "break-word" : undefined }}>
                      {plant.common_name ||
                        plant.scientific_name ||
                        t.plant.unnamed}
                    </h3>

                    <span
                      style={{
                        whiteSpace: "nowrap",
                        fontSize: 12,
                        padding: "4px 8px",
                        borderRadius: 999,
                        background: "#f0fff4",
                        color: "#2e7d32",
                        flexShrink: 0,
                      }}
                    >
                      {categoryLabel(plant.category, categoryLabels, t.plant.uncategorized)}
                    </span>
                  </div>

                  {isMobileViewport ? (
                    plant.scientific_name || plantAliases.length > 0 ? (
                      <div data-guide-secondary style={mobilePlantSecondaryNameStyle}>
                        {uniqueTextList([plant.scientific_name, ...plantAliases]).join(" · ")}
                      </div>
                    ) : null
                  ) : plant.scientific_name ? (
                    <div
                      style={{
                        marginTop: 6,
                        color: "#666",
                        fontSize: 13,
                        fontStyle: "italic",
                        lineHeight: 1.6,
                      }}
                    >
                      {t.plant.scientific_name}{plant.scientific_name}
                    </div>
                  ) : null}

                  {!isMobileViewport && plantAliases.length > 0 ? (
                    <div
                      style={{
                        marginTop: 4,
                        color: "#777",
                        fontSize: 13,
                        lineHeight: 1.6,
                      }}
                    >
                      {t.plant.aliases}{plantAliases.join(t.plant.alias_separator)}
                    </div>
                  ) : null}

                  {envTags.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        gap: 6,
                        flexWrap: isMobileViewport ? "nowrap" : "wrap",
                        marginTop: isMobileViewport ? 6 : 12,
                        overflow: "hidden",
                      }}
                    >
                      {envTags.slice(0, isMobileViewport ? 2 : 5).map((tag) => (
                        <span
                          key={`${plant.id}-${tag}`}
                          style={{
                            fontSize: 12,
                            color: "#2e7d32",
                            background: "#f6fbf6",
                            border: "1px solid #dfeedd",
                            borderRadius: 999,
                            padding: isMobileViewport ? "2px 7px" : "3px 8px",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <p
                    style={{
                      display: "-webkit-box",
                      overflow: "hidden",
                      margin: isMobileViewport ? "6px 0 0" : "12px 0 0",
                      color: summary ? "#444" : "#999",
                      fontSize: isMobileViewport ? 13 : 14,
                      lineHeight: isMobileViewport ? 1.4 : 1.65,
                      whiteSpace: isMobileViewport ? "normal" : "pre-wrap",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: isMobileViewport ? 2 : undefined,
                    }}
                  >
                    {summary || t.plant.summary_pending}
                  </p>
                </Link>
              );
            })}
          </div>
        )}

        {!loading && hasMoreVisiblePlants ? (
          <div
            ref={loadMorePlantsRef}
            style={{
              display: "flex",
              justifyContent: "center",
              padding: "16px 0 4px",
            }}
          >
            <button
              type="button"
              onClick={() =>
                setVisiblePlantCount((current) =>
                  Math.min(current + PLANT_BATCH_SIZE, filteredPlants.length),
                )
              }
              style={{
                minHeight: 40,
                padding: "8px 18px",
                border: "1px solid #d7e5d1",
                borderRadius: 999,
                background: "#fff",
                color: "#456b40",
                fontSize: 13,
                fontWeight: 750,
                cursor: "pointer",
              }}
            >
              {t.plant.load_more}
            </button>
          </div>
        ) : null}
      </section>}
      </>
      ) : offline && !publicGuidesLoading && !publicGuides.some(entry => entry.category === guideSection) ? (
        <>{desktopWeb && <WebCollectionControls name="guide">{categoryTabs}</WebCollectionControls>}<MobileNetworkUnavailableState /></>
      ) : (
        <PublicGuideLibrary
          category={guideSection}
          entries={selectActivePublicGuideEntries(publicGuides, guideSection)}
          sections={publicGuideSections.filter((section) => section.category === guideSection)}
          loading={publicGuidesLoading}
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          globalResults={globalResults}
          desktopWeb={desktopWeb}
          categoryTabs={desktopWeb ? categoryTabs : null}
          globalResultsBar={globalResultsBar}
          selectedSection={publicGuideCategories[guideSection] || "all"}
          onSectionChange={(category) => {
            setPublicGuideCategories((current) => ({ ...current, [guideSection]: category }));
            replaceGuideDirectoryUrl(guideSection, query, category);
          }}
          isMobile={isMobileViewport}
          language={language}
          isSignedIn={isSignedIn}
          hasCloudAccess={offline ? Boolean(offlineSignedIn && cacheOwnerId && offlineAquaticOwner === cacheOwnerId) : hasCloudAccess}
          interestCount={interestCount}
        />
      )}
      </main>
    </>
  );
}

function PublicGuideLibrary({
  category,
  entries,
  sections,
  loading,
  searchInput,
  onSearchInputChange,
  selectedSection,
  onSectionChange,
  isMobile,
  language,
  isSignedIn,
  hasCloudAccess,
  interestCount,
  globalResults,
  desktopWeb,
  categoryTabs,
  globalResultsBar,
}: {
  category: ArchiveCategory;
  entries: PublicGuideEntry[];
  sections: PublicGuideSection[];
  loading: boolean;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  selectedSection: string;
  onSectionChange: (value: string) => void;
  isMobile: boolean;
  language: "zh" | "en";
  isSignedIn: boolean;
  hasCloudAccess: boolean;
  interestCount: number | null;
  globalResults: ReactNode;
  desktopWeb: boolean;
  categoryTabs: ReactNode;
  globalResultsBar: ReactNode;
}) {
  const { t } = useLanguage();
  const globalSearchActive = Boolean(globalResults);
  const copy = publicGuideCopy[language];
  const orderedEntries = sortPublicGuides(selectActivePublicGuideEntries(entries, category));
  const orderedSections = sortPublicGuides(sections).filter((section) =>
    orderedEntries.some((entry) => entry.section_id === section.id),
  );
  const [waterFilters, setWaterFilters] = useState<PublicGuideFilters>({
    light: [],
    temperature: [],
    waterType: [],
    waterTemperature: [],
    ambientTemperature: [],
    growthForm: "all",
    difficulty: "all",
  });
  const [waterFiltersOpen, setWaterFiltersOpen] = useState(false);
  const requestedSectionId = selectedSection;
  const activeSectionId =
    requestedSectionId === "all" ||
    orderedSections.some((section) => section.id === requestedSectionId)
      ? requestedSectionId
      : "all";
  const activeSection = orderedSections.find(
    (section) => section.id === activeSectionId,
  );
  const waterPlants = activeSection?.slug === "aquatic_plants";
  const waterAnimals = activeSection?.slug === "fish_crustaceans";
  const mixedHabitat = activeSection?.slug === "mollusks" || activeSection?.slug === "amphibians" || activeSection?.slug === "reptiles";
  const showWaterFilters = category === "insect_fish" && Boolean(activeSection) && hasCloudAccess;
  const habitatKeys = waterPlants ? [...(["temperature", "waterType", "light"] as const), "waterTemperature" as const]
    : waterAnimals ? [...(["temperature", "waterType"] as const), "waterTemperature" as const]
    : mixedHabitat ? (["waterType", "waterTemperature", "ambientTemperature"] as const)
    : (["ambientTemperature"] as const);
  const filterDimensions: PublicGuideFilters = {
    light: waterPlants ? waterFilters.light : [],
    temperature: waterPlants || waterAnimals ? waterFilters.temperature : [],
    waterType: waterPlants || waterAnimals || mixedHabitat ? waterFilters.waterType : [],
    waterTemperature: waterPlants || waterAnimals || mixedHabitat ? waterFilters.waterTemperature : [],
    ambientTemperature: waterPlants || waterAnimals ? [] : waterFilters.ambientTemperature,
    growthForm: waterPlants ? waterFilters.growthForm : "all",
    difficulty: waterPlants ? waterFilters.difficulty : "all",
  };
  const activeWaterFilterCount = showWaterFilters ? Object.values(filterDimensions).filter(
    (value) => typeof value === "string" ? value !== "all" : Boolean(value?.length),
  ).length : 0;
  const visibleEntries = orderedEntries.filter((entry) => {
    if (activeSectionId !== "all" && entry.section_id !== activeSectionId) {
      return false;
    }
    if (
      showWaterFilters &&
      entry.section_id === activeSectionId &&
      !matchesPublicGuideFilters(entry, filterDimensions)
    ) {
      return false;
    }
    return true;
  });

  function resetWaterFilters() {
    setWaterFilters({
      light: [],
      temperature: [],
      waterType: [],
      waterTemperature: [],
      ambientTemperature: [],
      growthForm: "all",
      difficulty: "all",
    });
  }

  function changeSection(sectionId: string) {
    onSectionChange(sectionId);
    if (sectionId !== activeSection?.id) {
      resetWaterFilters();
      setWaterFiltersOpen(false);
    }
  }

  function renderGuideCard(entry: PublicGuideEntry) {
    const name = getPublicGuideName(entry, language);
    const summary = getPublicGuideSummary(entry, language) || copy.contentPending;
    const section = orderedSections.find(
      (candidate) => candidate.id === entry.section_id,
    );
    const traits = getPublicGuideFilterTraits(entry);
    const habitat = getAquaticHabitatTraits(entry);
    const ecology = category === "insect_fish";
    const traitLabels = ecology && hasCloudAccess
      ? [
          ...habitat.temperature.map(value => getPublicGuideFilterLabel("temperature", value, language)),
          ...habitat.waterType.map(value => getPublicGuideFilterLabel("waterType", value, language)),
          getPublicGuideTemperatureLabel(entry, language),
          getPublicGuideAmbientTemperatureLabel(entry, language),
          ...(section?.slug === "aquatic_plants" ? [getPublicGuideFilterLabel("light", traits.light, language)] : []),
        ].filter(Boolean)
      : [];

    return (
      <Link
        key={`${category}:${entry.id}`}
        href={`/plant/guide/${entry.id}?from=${encodeURIComponent(category)}`}
        aria-label={name}
        style={publicGuideCardStyle(isMobile)}
      >
        <span style={publicGuideCardTitleRowStyle}>
          <strong style={publicGuideNameStyle(isMobile)}>{name}</strong>
          {section ? (
            <span style={publicGuideCategoryBadgeStyle}>
              {getPublicGuideSectionName(section, language)}
            </span>
          ) : null}
        </span>
        {entry.name_en && entry.name_en !== name ? (
          <span data-guide-secondary style={publicGuideSecondaryNameStyle}>{entry.name_en}</span>
        ) : null}
        {hasCloudAccess && traitLabels.length > 0 ? (
          <span style={publicGuideTraitRowStyle}>
            {traitLabels.map((label) => (
              <span key={`${entry.id}-${label}`} style={publicGuideTraitStyle}>
                {label}
              </span>
            ))}
          </span>
        ) : null}
        <span style={publicGuideSummaryStyle(isMobile, isSignedIn)}>{summary}</span>
      </Link>
    );
  }

  const habitatFields = <>
            {habitatKeys.map((key) => {
              const value = waterFilters[key];
              const selected = typeof value === "string" ? value === "all" ? [] : [value] : value ?? [];
              const choices = (
                <fieldset key={key} style={{ margin: 0, padding: 0, border: 0, minWidth: 0, gridColumn: isMobile ? "1 / -1" : undefined }}>
                  <legend hidden={!isMobile} style={{ padding: 0, marginBottom: 6, fontSize: 13, fontWeight: 700 }}>{copy[key]} · {copy.multiSelect}</legend>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {publicGuideWaterFilterOptions[language][key].map((option) => {
                      const checked = option.value === "all" ? selected.length === 0 : selected.includes(option.value);
                      return (
                        <label key={option.value} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "7px 9px", border: `1px solid ${checked ? "#96b78b" : "#dce5d8"}`, borderRadius: 10, background: checked ? "#eef6e9" : "#fff", fontSize: 13, cursor: "pointer" }}>
                          <input type="checkbox" checked={checked} onChange={() => setWaterFilters((current) => {
                            const currentValue = current[key];
                            const choices = typeof currentValue === "string" ? currentValue === "all" ? [] : [currentValue] : currentValue ?? [];
                            return { ...current, [key]: option.value === "all" ? [] : choices.includes(option.value) ? choices.filter((choice) => choice !== option.value) : [...choices, option.value] };
                          })} />
                          {option.label}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
              if (isMobile) return choices;
              return (
                <details key={key} name="guide-habitat" style={{ position: "relative", minWidth: 0 }}>
                  <summary style={habitatSummaryStyle} title={copy[key]}>
                    {copy[key]}{selected.length ? ` (${selected.length})` : ""}
                  </summary>
                  <div style={habitatChoicesStyle}>{choices}</div>
                </details>
              );
            })}
            {waterPlants && (["growthForm", "difficulty"] as const).map((key) => (
                <FilterSelect
                  key={key}
                  label={copy[key]}
                  value={typeof waterFilters[key] === "string" ? waterFilters[key] : "all"}
                  onChange={(value) =>
                    setWaterFilters((current) => ({ ...current, [key]: value }))
                  }
                  options={[...publicGuideWaterFilterOptions[language][key]]}
                  compact hideLabel={!isMobile} toolbar={!isMobile}
                  fill
                />
              ))}
  </>;

  return (
    <section>
      <WebCollectionControls name="guide">
      {categoryTabs}
      <div data-guide-controls data-guide-directory style={publicGuidePanelStyle(isMobile)}>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? showWaterFilters ? "minmax(0, 1fr) 100px auto" : "minmax(0, 1fr) 100px" : showWaterFilters && !globalSearchActive ? `minmax(100px, 1.5fr) repeat(${1 + habitatKeys.length + (waterPlants ? 2 : 0)}, minmax(0, 1fr))${activeWaterFilterCount ? " auto" : ""}` : "minmax(0, 1fr) minmax(90px, .8fr)", alignItems: "center", gap: 6 }}>
        <MobileSearchField
          value={searchInput}
          onChange={onSearchInputChange}
          onClear={() => onSearchInputChange("")}
          placeholder={copy.searchPlaceholder}
          ariaLabel={t.plant.global_search}
          clearAriaLabel={t.plant.clear_search}
        />
        <FilterSelect
          label={t.plant.category}
          value={globalSearchActive ? "__global" : activeSectionId}
          onChange={changeSection}
          disabled={globalSearchActive}
          title={globalSearchActive ? t.plant.global_search_filter_hint : undefined}
          options={globalSearchActive ? [{ value: "__global", label: t.plant.global_scope }] : [
            { value: "all", label: copy.allCategories },
            ...orderedSections.map((section) => ({ value: section.id, label: getPublicGuideSectionName(section, language) })),
          ]}
          compact={isMobile || desktopWeb}
          hideLabel
          fill
          toolbar
        />
        {!isMobile && showWaterFilters && !globalSearchActive ? <>
          {habitatFields}
          {activeWaterFilterCount > 0 ? <button type="button" style={publicGuideFilterTextButtonStyle} onClick={resetWaterFilters}>{copy.clearFilters}</button> : null}
        </> : null}
        {isMobile && showWaterFilters ? (
          <button type="button" onClick={() => setWaterFiltersOpen((open) => !open)} disabled={globalSearchActive} title={globalSearchActive ? t.plant.global_search_filter_hint : undefined} aria-expanded={!globalSearchActive && waterFiltersOpen} style={globalSearchActive ? { ...mobileFilterToggleStyle, opacity: 0.5, cursor: "default" } : mobileFilterToggleStyle}>
            {!globalSearchActive && waterFiltersOpen ? t.plant.hide_filters_short : t.plant.show_filters}
            {!globalSearchActive && activeWaterFilterCount > 0 ? ` (${activeWaterFilterCount})` : ""}
          </button>
        ) : null}
      </div>

      {isMobile && !globalSearchActive && showWaterFilters && waterFiltersOpen ? (
        <div style={publicGuideWaterFilterPanelStyle}>
          <div style={publicGuideWaterFilterHeadingStyle}>
            <strong>{waterAnimals ? copy.aquaticAnimalFilters : copy.waterPlantFilters}</strong>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              {activeWaterFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={resetWaterFilters}
                  style={publicGuideFilterTextButtonStyle}
                >
                  {copy.clearFilters}
                </button>
              ) : null}
            </div>
          </div>
          <p style={{ margin: "8px 0", fontSize: 12, color: "#647360", lineHeight: 1.55 }}>{copy.waterFilterHint}</p>
          <div style={publicGuideWaterFilterGridStyle(isMobile)}>
            {habitatFields}
          </div>
        </div>
      ) : null}

      </div>
      {desktopWeb && (globalResultsBar || <GuideResultsBar count={visibleEntries.length} loading={loading} savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobile} category={category} />} />)}
      </WebCollectionControls>

      {globalResults || <>
      {!desktopWeb && <GuideResultsBar count={visibleEntries.length} loading={loading} savedLink={<PlantMenu signedIn={isSignedIn} interestCount={interestCount} compact={isMobile} category={category} />} />}

      {loading ? (
        <div style={publicGuideEmptyStyle}>{copy.loading}</div>
      ) : visibleEntries.length === 0 ? (
        <div style={publicGuideEmptyStyle}>
          {activeSectionId !== "all" || activeWaterFilterCount > 0 ? copy.noMatch : copy.empty}
        </div>
      ) : (
        <div key={category} data-guide-grid style={publicGuideGridStyle(isMobile)}>
          {visibleEntries.map(renderGuideCard)}
        </div>
      )}
      </>}
    </section>
  );
}

function PlantMenu({
  signedIn,
  interestCount,
  compact = false,
  category = "plant",
}: {
  signedIn: boolean;
  interestCount: number | null;
  compact?: boolean;
  category?: ArchiveCategory;
}) {
  const { t, language } = useLanguage();

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      {category === "plant" ? (
        <Link
          href={signedIn ? "/planting-timing" : buildLoginHref("/planting-timing")}
          onClick={() => { try { sessionStorage.removeItem("lifespace-timing-return-v28"); } catch {} }}
          style={plantMenuSummaryStyle(compact)}
        >
          {language === "zh" ? "今日适种" : "Plant today"}
        </Link>
      ) : null}
    <Link
      href={signedIn ? `/archive/interests?section=${category}` : buildLoginHref(`/archive/interests?section=${category}`)}
      style={plantMenuSummaryStyle(compact)}
      aria-label={`${t.plant.my_saved}${signedIn && interestCount !== null ? ` (${interestCount})` : ""}`}
    >
      {compact ? null : <UiIcon name="bookmark" size={14} style={{ marginRight: 4 }} />}
      {compact ? t.plant.saved_short : t.plant.my_saved}{signedIn && interestCount !== null ? ` (${interestCount})` : ""}
    </Link>
    </span>
  );
}

function plantMenuSummaryStyle(compact: boolean): CSSProperties {
  return {
    minHeight: 34,
    display: "inline-flex",
    alignItems: "center",
    padding: compact ? "0 9px" : "5px 12px",
    border: compact ? "1px solid #bcd3b5" : "1px solid #dbe7d7",
    borderRadius: 999,
    background: compact ? "#f3f8ef" : "#fbfdf9",
    color: "#42663f",
    fontSize: compact ? 12.5 : 13,
    fontWeight: compact ? 700 : 750,
    whiteSpace: "nowrap",
    cursor: "pointer",
    boxSizing: "border-box",
    textDecoration: "none",
  };
}

const mobileFilterToggleStyle: CSSProperties = {
  minHeight: 36,
  padding: "0 10px",
  border: "1px solid #d6e4d2",
  borderRadius: 10,
  background: "#f8fbf6",
  color: "#42633e",
  fontSize: 12.5,
  fontWeight: 650,
  whiteSpace: "nowrap",
  cursor: "pointer",
};

const mobileAdvancedFiltersStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 6,
  paddingTop: 7,
  borderTop: "1px solid #edf1e9",
};

const desktopFilterClearStyle: CSSProperties = {
  border: "1px solid #eee",
  background: "#fff",
  borderRadius: 999,
  padding: "6px 12px",
  fontSize: 12,
  color: "#666",
  cursor: "pointer",
};

const mobilePlantSecondaryNameStyle: CSSProperties = {
  marginTop: 3,
  overflow: "hidden",
  color: "#747d71",
  fontSize: 12,
  fontStyle: "italic",
  lineHeight: 1.3,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

function publicGuidePanelStyle(isMobile: boolean): CSSProperties {
  return {
    padding: isMobile ? "6px 10px 8px" : 14,
    border: "1px solid #e0e8dc",
    borderRadius: 16,
    background: "#fff",
    boxShadow: "0 8px 24px rgba(36, 58, 34, 0.04)",
  };
}

function publicGuideGridStyle(isMobile: boolean): CSSProperties {
  return {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: isMobile ? 8 : 12,
  };
}

function publicGuideCardStyle(isMobile: boolean): CSSProperties {
  return {
    minWidth: 0,
    minHeight: isMobile ? 112 : 196,
    display: "block",
    padding: isMobile ? 10 : 16,
    border: "1px solid #e1e9de",
    borderRadius: isMobile ? 14 : 18,
    background: "#fff",
    boxShadow: "0 4px 14px rgba(0,0,0,0.03)",
    color: "inherit",
    textDecoration: "none",
  };
}

const publicGuideCardTitleRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
};

function publicGuideNameStyle(isMobile: boolean): CSSProperties {
  return {
    minWidth: 0,
    overflow: "hidden",
    color: "#2b3e2a",
    fontSize: isMobile ? 16 : 18,
    lineHeight: 1.3,
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  };
}

const publicGuideCategoryBadgeStyle: CSSProperties = {
  flexShrink: 0,
  maxWidth: "42%",
  overflow: "hidden",
  padding: "4px 8px",
  borderRadius: 999,
  background: "#f0fff4",
  color: "#2e7d32",
  fontSize: 12,
  lineHeight: 1.2,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const publicGuideSecondaryNameStyle: CSSProperties = {
  display: "block",
  marginTop: 4,
  overflow: "hidden",
  color: "#747d71",
  fontSize: 12,
  fontStyle: "italic",
  lineHeight: 1.3,
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const publicGuideTraitRowStyle: CSSProperties = {
  display: "flex",
  gap: 6,
  marginTop: 7,
  overflow: "hidden",
};

const publicGuideTraitStyle: CSSProperties = {
  flexShrink: 0,
  padding: "2px 7px",
  border: "1px solid #dfeedd",
  borderRadius: 999,
  background: "#f6fbf6",
  color: "#2e7d32",
  fontSize: 12,
  whiteSpace: "nowrap",
};

function publicGuideSummaryStyle(
  isMobile: boolean,
  hasSummaryAccess: boolean,
): CSSProperties {
  return {
    display: "-webkit-box",
    marginTop: isMobile ? 7 : 12,
    overflow: "hidden",
    color: hasSummaryAccess ? "#444" : "#999",
    fontSize: isMobile ? 13 : 14,
    lineHeight: isMobile ? 1.4 : 1.65,
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: isMobile ? 2 : 4,
  };
}

const habitatSummaryStyle: CSSProperties = {
  padding: "8px", border: "1px solid #dce5d8", borderRadius: 10,
  background: "#fff", color: "#354932", fontSize: 13, cursor: "pointer",
  whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
};
const habitatChoicesStyle: CSSProperties = {
  position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 5,
  width: 210, padding: 8, background: "#fff", border: "1px solid #dce5d8",
  borderRadius: 10, boxShadow: "0 4px 12px rgba(35,55,35,.12)",
};

const publicGuideWaterFilterPanelStyle: CSSProperties = {
  marginTop: 10,
  padding: 10,
  border: "1px solid #e0eadb",
  borderRadius: 12,
  background: "#f8fbf6",
};

const publicGuideWaterFilterHeadingStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  color: "#496345",
  fontSize: 12.5,
};

const publicGuideFilterTextButtonStyle: CSSProperties = {
  border: 0,
  padding: 0,
  background: "transparent",
  color: "#477044",
  fontSize: 12,
  fontWeight: 750,
  cursor: "pointer",
};

function publicGuideWaterFilterGridStyle(isMobile: boolean): CSSProperties {
  return {
    display: "grid",
    gridTemplateColumns: isMobile
      ? "repeat(2, minmax(0, 1fr))"
      : "repeat(4, minmax(0, 1fr))",
    gap: isMobile ? 6 : 10,
    marginTop: 9,
  };
}

const publicGuideEmptyStyle: CSSProperties = {
  padding: 28,
  border: "1px dashed #dce5d8",
  borderRadius: 14,
  color: "#7a8776",
  textAlign: "center",
  background: "#fafcf9",
};
