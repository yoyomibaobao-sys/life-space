import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { enrichDiscoverFeedItems } from "@/lib/discover-data";
import type { FeedItem } from "@/lib/discover-types";
import { parseSearchFiltersFromUrl } from "@/lib/discover-search-utils";
import type { SearchFilters } from "@/lib/discover-search-types";
import { findUserIdsByRegionFilters } from "@/lib/region-shared";
import { getBehaviorTagLabel } from "@/lib/record-tags";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { SearchRegionFields } from "@/components/discover-search/DiscoverSearchForm";
import Results from "@/components/discover-search/DiscoverSearchResults";
import UiIcon from "@/components/ui/UiIcon";

export async function guideRecords(scope: SearchFilters, source: string) {
  const rows: FeedItem[] = [];
  for (let offset = 0; ; offset += 60) {
    let query = supabase.from("discovery_feed_view").select("*");
    if (source) query = query.neq("record_id", source);
    if (scope.speciesId) query = query.eq("species_id", scope.speciesId);
    else if (!scope.name) return [];
    else if (scope.category === "plant" || scope.category === "all") {
      query = query.eq("archive_category", "plant").eq("species_name_snapshot", scope.name);
    } else query = query.eq("archive_category", scope.category).eq("system_name", scope.name);
    const { data, error } = await query.order("record_time", { ascending: false })
      .order("record_id").range(offset, offset + 59);
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...await enrichDiscoverFeedItems(data as FeedItem[]));
    if (data.length < 60) break;
  }
  return rows;
}

export default function SimilarRecords({search, onBack, offlineContent}: {search: string; onBack?: () => void; offlineContent?: React.ReactNode}) {
  const offline = Boolean(offlineContent);
  const {language, t} = useLanguage();
  const zh = language === "zh";
  const params = new URLSearchParams(search);
  const [filters, set] = useState(() => parseSearchFiltersFromUrl(search));
  const [rows, setRows] = useState<FeedItem[]>();
  const [failed, fail] = useState(false);
  const [users, setUsers] = useState<Set<string> | null>(null);
  const {countryCode, countryName, region, city} = filters;
  useEffect(() => {
    if (offline) return;
    fail(false);
    let active = true;
    guideRecords(parseSearchFiltersFromUrl(search), new URLSearchParams(search).get("fromRecord") || "")
      .then(data => { if (active) setRows(data); }).catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [search, offline]);
  useEffect(() => {
    if (offline) return;
    if (!(countryCode || countryName || region || city)) { setUsers(null); return; }
    let active = true;
    setUsers(new Set());
    const timer = setTimeout(() => {
      void findUserIdsByRegionFilters(supabase, {countryCode, countryName, regionName: region, cityName: city})
        .then(ids => { if (active) setUsers(new Set(ids)); }).catch(() => { if (active) setUsers(new Set()); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [countryCode, countryName, region, city, offline]);
  const patch = (p: Partial<SearchFilters>) => set(old => ({...old, ...p}));
  const guide = params.get("guide") || filters.name || rows?.[0]?.species_name_snapshot || rows?.[0]?.system_name;
  const tags = new Set(rows?.flatMap(row => row.display_tags || []));
  // Never silently broaden a tag query when the last matching record disappears.
  const tag = filters.tag;
  const keyword = filters.content.trim().toLowerCase();
  const matches = (rows || []).filter(row => (!tag || row.display_tags?.includes(tag)) &&
    (!keyword || row.note?.toLowerCase().includes(keyword)) && (!users || users.has(row.user_id)) &&
    (!filters.helpOnly || row.status_tag === "help"));
  return <main style={{padding: "0 10px 14px"}}>
    <header className="similar-title">
      <button type="button" aria-label={t.nav.back} onClick={onBack}><UiIcon name="arrow-left" size={20}/></button>
      <strong>{guide && guide + " · "}{zh ? "同类记录" : "Similar records"}</strong>
    </header>
    {offlineContent ?? <><div className="similar-filters">
      <select aria-label={zh ? "标签" : "Tag"} value={tag} onChange={e => patch({tag:e.target.value})}>
        <option value="">{t.discover.search_ui.all}</option>
        {tag && !tags.has(tag) && <option hidden value={tag}>{getBehaviorTagLabel(tag, language)}</option>}
        {[...tags].map(v => <option key={v} value={v}>{getBehaviorTagLabel(v, language)}</option>)}
      </select>
      <input type="search" value={filters.content} placeholder={zh ? "搜索内容" : "Search text"}
        onChange={e => patch({content:e.target.value})}/>
      <details><summary>{zh ? "区域" : "Area"} ▾</summary>
        <div data-ls-dropdown="region"><SearchRegionFields filters={filters} patch={patch}/></div>
      </details>
      <button type="button" aria-pressed={filters.helpOnly} onClick={() => patch({helpOnly:!filters.helpOnly})}>
        <UiIcon name="help-circle" size={15}/>{zh ? "求助" : "Help"}
      </button>
    </div>
    {failed ? <p role="alert">{zh ? "读取失败，请重试" : "Could not load records"}</p> :
      <Results kind="records" androidRecord="similar" recordItems={matches} projectItems={[]} experienceItems={[]}
        loading={!rows} hasRun hideHeader/>}
    </>}
  </main>;
}
