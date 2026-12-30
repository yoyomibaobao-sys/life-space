"use client";
import WebSimilarRecords from "@/components/discover-search/WebSimilarRecords";
import { useWeb } from "@/components/ui/WebCards";
import UiIcon from "@/components/ui/UiIcon";

import { useContext, useEffect, useRef, useState } from "react";
import { DiscoverSearchContext } from "@/components/discover-search/DiscoverSearchContext";
import DiscoverSearchForm from "@/components/discover-search/DiscoverSearchForm";
import DiscoverSearchFromArchiveNotice from "@/components/discover-search/DiscoverSearchFromArchiveNotice";
import DiscoverSearchHeader from "@/components/discover-search/DiscoverSearchHeader";
import DiscoverSearchResults from "@/components/discover-search/DiscoverSearchResults";
import type { ActivitySearchScope } from "@/components/discover-search/DiscoverSearchTabs";
import {
  fetchDiscoverProjectSearchResults,
  fetchDiscoverSearchResults,
} from "@/lib/discover-search-data";
import {
  emptySearchFilters,
  type SearchFilters,
} from "@/lib/discover-search-types";
import {
  buildDiscoverSearchUrl,
  parseDiscoverSearchKind,
  parseSearchFiltersFromUrl,
} from "@/lib/discover-search-utils";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";
import type { FeedItem } from "@/lib/discover-types";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function DiscoverSearchPage() {
  const { onBack, onOpenProject, initialSearch, offlineContent } = useContext(DiscoverSearchContext);
  const offline = Boolean(offlineContent);
  const { t, language } = useLanguage();
  const web = useWeb();
  const [similarQuery, setSimilarQuery] = useState("");
  const [sourceRecord, setSourceRecord] = useState("");
  const [filters, setFilters] = useState<SearchFilters>(emptySearchFilters);
  const [searchKind, setSearchKind] = useState<ActivitySearchScope>("all");
  const [projectResults, setProjectResults] =
    useState<DiscoveryProjectFeedItem[]>([]);
  const [recordResults, setRecordResults] = useState<FeedItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchHasRun, setSearchHasRun] = useState(false);
  const [fromArchiveId, setFromArchiveId] = useState("");
  const [fromArchiveTitle, setFromArchiveTitle] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const skipNextUrlSyncRef = useRef(false);
  const searchEpoch = useRef(0);

async function performSearch(
  nextFilters: SearchFilters,
  nextKind: ActivitySearchScope,
  options?: { syncUrl?: boolean }
) {
  if (options?.syncUrl) {
    const extraParams: Record<string, string> = {};

    if (fromArchiveId) extraParams.fromArchive = fromArchiveId;
    if (fromArchiveTitle) extraParams.fromTitle = fromArchiveTitle;

    const url = buildDiscoverSearchUrl(
      nextFilters,
      extraParams,
      nextKind === "records" ? "records" : "projects"
    );
    window.history.replaceState(
      null,
      "",
      nextKind === "all" ? url.replace("type=projects", "type=all") : url
    );
  }

  const epoch = ++searchEpoch.current;
  setSearchLoading(true);
  setSearchHasRun(true);
  if (nextKind === "all") {
    const [projects, records] = await Promise.all([
      fetchDiscoverProjectSearchResults(nextFilters, web),
      fetchDiscoverSearchResults(nextFilters),
    ]);
    if (epoch !== searchEpoch.current) return;
    setProjectResults(projects);
    setRecordResults(records);
  } else if (nextKind === "projects") {
    const projects = await fetchDiscoverProjectSearchResults(nextFilters, web);
    if (epoch !== searchEpoch.current) return;
    setProjectResults(projects);
  } else {
    const records = await fetchDiscoverSearchResults(nextFilters, related ? { sourceRecord } : undefined);
    if (epoch !== searchEpoch.current) return;
    setRecordResults(records);
  }
  setSearchLoading(false);
}

function changeSearchKind(nextKind: ActivitySearchScope) {
  const nextFilters =
    nextKind === "projects"
      ? { ...filters, tag: "", content: "", helpOnly: false }
      : filters;
  setSearchKind(nextKind);
  setFilters(nextFilters);
}

function clearSearchFilters() {
  setFilters(emptySearchFilters);
  setFromArchiveId("");
  setFromArchiveTitle("");
}

const related = Boolean(fromArchiveId && filters.tag && searchKind === "records");
const hasFilters = Object.entries(filters).some(([key, value]) =>
  key === "category" ? value !== "all" : Boolean(value)
);

 useEffect(() => {
  function loadFromUrl() {
    const mobile = window.innerWidth < 760;
    const search = initialSearch ?? window.location.search;
    const initialFilters = parseSearchFiltersFromUrl(search);
    const params = new URLSearchParams(search);
    const rawKind = params.get("type");
    const parsedKind = parseDiscoverSearchKind(search);
    const initialKind: ActivitySearchScope = mobile
      ? parsedKind === "records"
        ? "records"
        : "projects"
      : rawKind === "all"
        ? "all"
        : parsedKind === "records"
          ? "records"
          : rawKind === "projects"
            ? "projects"
            : "all";

    skipNextUrlSyncRef.current = true;
    setIsMobileViewport(mobile);
    setSimilarQuery(web && params.has("fromArchive") && params.get("tag") && initialKind === "records" ? search : "");
    setSourceRecord(params.get("fromRecord") || "");
    setFromArchiveId(params.get("fromArchive") || "");
    setFromArchiveTitle(params.get("fromTitle") || "");
    setFilters(initialFilters);
    setSearchKind(initialKind);
    setInitialized(true);
  }

  loadFromUrl();

  function updateViewportMode() {
    const mobile = window.innerWidth < 760;
    setIsMobileViewport(mobile);
    if (mobile) {
      setSearchKind((current) => current === "all" ? "projects" : current);
    }
  }

  window.addEventListener("popstate", loadFromUrl);
  window.addEventListener("resize", updateViewportMode);

  return () => {
    window.removeEventListener("popstate", loadFromUrl);
    window.removeEventListener("resize", updateViewportMode);
  };

}, [initialSearch, web]);

 useEffect(() => {
  if (!initialized || similarQuery || offline) return;
  let active = true;
  const timer = window.setTimeout(() => {
    const syncUrl = initialSearch === undefined && !skipNextUrlSyncRef.current;
    skipNextUrlSyncRef.current = false;
    void performSearch(filters, searchKind, { syncUrl }).catch(() => { if (active) { setRecordResults([]); setSearchLoading(false); } });
  }, related ? 0 : 280);

  return () => { active = false; ++searchEpoch.current; window.clearTimeout(timer); };
  // performSearch intentionally runs from the latest filter snapshot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [filters, initialized, searchKind, similarQuery, offline]);

  if (similarQuery) return <WebSimilarRecords search={similarQuery} key={similarQuery}/>;

  return (
    <>
      {initialized && (related ? <header style={{padding: 12, display: "flex", alignItems: "center", gap: 12}}><button type="button" aria-label={t.nav.back} onClick={onBack ?? (() => window.history.back())}><UiIcon name="arrow-left" size={20} /></button><strong>{language === "zh" ? "相关记录" : "Related records"} · {filters.tag}</strong></header> : <DiscoverSearchHeader
        searchKind={searchKind}
        onSearchKindChange={changeSearchKind}
        onBack={onBack}
      />)}
      {offlineContent ?? <main data-desktop-collection=""
      style={{
        padding: "10px 14px 14px",
        maxWidth: 960,
        margin: "0 auto",
      }}
    >
      {!related && searchKind === "records" ? (
        <DiscoverSearchFromArchiveNotice
          fromArchiveId={fromArchiveId}
          fromArchiveTitle={fromArchiveTitle}
        />
      ) : null}

      {initialized && !related && <DiscoverSearchForm
        searchKind={searchKind}
        filters={filters}
        onFiltersChange={setFilters}
        onSearchKindChange={changeSearchKind}
      />}

      {!related && hasFilters ? (
        <button type="button" onClick={clearSearchFilters} style={clearFiltersStyle}>
          {t.discover.search_ui.clear_filters}
        </button>
      ) : null}

      {initialized && searchKind !== "records" ? (
        <DiscoverSearchResults
          kind="projects"
          onOpenProject={onOpenProject}
          projectItems={projectResults}
          recordItems={[]}
          experienceItems={[]}
          loading={searchLoading}
          hasRun={searchHasRun}
          hideHeader={isMobileViewport}
        />
      ) : null}
      {initialized && searchKind !== "projects" ? (
        <DiscoverSearchResults
          kind="records"
          androidRecord={onOpenProject ? "search" : undefined}
          projectItems={[]}
          recordItems={related ? recordResults.filter(item => item.record_id !== sourceRecord) : recordResults}
          experienceItems={[]}
          loading={searchLoading}
          hasRun={searchHasRun}
          hideHeader={isMobileViewport}
        />
      ) : null}
      </main>}
    </>
  );
}

const clearFiltersStyle = {
  display: "block",
  margin: "-4px 0 10px auto",
  padding: "4px 2px",
  border: 0,
  background: "transparent",
  color: "#587552",
  fontSize: 13,
  cursor: "pointer",
} as const;
