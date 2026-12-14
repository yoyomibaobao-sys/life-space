"use client";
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
import { HelpButton } from "@/components/ui/WebCards";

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

export default function WebSimilarRecords({search}: {search: string}) {
  const {language, t} = useLanguage();
  const zh = language === "zh";
  const params = new URLSearchParams(search);
  const [filters, set] = useState(() => parseSearchFiltersFromUrl(search));
  const [regionOpen, setRegionOpen] = useState(false);
  const [rows, setRows] = useState<FeedItem[]>();
  const [failed, fail] = useState(false);
  const [users, setUsers] = useState<Set<string> | null>(null);
  const {countryCode, countryName, region, city} = filters;
  useEffect(() => {
    let active = true;
    guideRecords(parseSearchFiltersFromUrl(search), new URLSearchParams(search).get("fromRecord") || "")
      .then(data => { if (active) setRows(data); }).catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [search]);
  useEffect(() => {
    if (!(countryCode || countryName || region || city)) { setUsers(null); return; }
    let active = true;
    setUsers(new Set());
    const timer = setTimeout(() => {
      void findUserIdsByRegionFilters(supabase, {countryCode, countryName, regionName: region, cityName: city})
        .then(ids => { if (active) setUsers(new Set(ids)); }).catch(() => { if (active) setUsers(new Set()); });
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [countryCode, countryName, region, city]);
  const patch = (p: Partial<SearchFilters>) => set(old => ({...old, ...p}));
  const guide = params.get("guide") || filters.name || rows?.[0]?.species_name_snapshot || rows?.[0]?.system_name;
  const tags = new Set(rows?.flatMap(row => row.display_tags || []));
  // Never silently broaden a tag query when the last matching record disappears.
  const tag = filters.tag;
  const keyword = filters.content.trim().toLowerCase();
  const matches = (rows || []).filter(row => (!tag || row.display_tags?.includes(tag)) &&
    (!keyword || row.note?.toLowerCase().includes(keyword)) && (!users || users.has(row.user_id)) &&
    (!filters.helpOnly || row.status_tag === "help"));

  return <section className="web-similar" data-desktop-collection="">
    <h1>{guide && guide + " · "}{zh ? "同类记录" : "Similar records"}</h1>
    <div className="web-similar-filters">
      <select aria-label={zh ? "标签" : "Tag"} value={tag} onChange={e=>patch({tag:e.target.value})}>
        <option value="">{t.discover.search_ui.all}</option>
        {tag && !tags.has(tag) && <option hidden value={tag}>{getBehaviorTagLabel(tag,language)}</option>}
        {[...tags].map(v=><option key={v} value={v}>{getBehaviorTagLabel(v,language)}</option>)}
      </select>
      <input type="search" aria-label={t.discover.search_ui.record_search}
        placeholder={zh ? "搜索内容" : "Search text"} value={filters.content} onChange={e=>patch({content:e.target.value})}/>
      <button type="button" aria-expanded={regionOpen} onClick={()=>setRegionOpen(!regionOpen)}>
        {city || region || countryName || (zh ? "区域" : "Area")} ▾
      </button>
      <HelpButton active={filters.helpOnly} toggle={()=>patch({helpOnly:!filters.helpOnly})}/>
    </div>
    {regionOpen && <div className="web-region-fields">
      <SearchRegionFields filters={filters} patch={patch}/>
      <button type="button" onClick={()=>patch({countryCode:"",countryName:"",region:"",city:""})}>
        {zh ? "清除区域" : "Clear region"}
      </button>
    </div>}
    {failed ? <p role="alert">{zh ? "读取失败，请重试" : "Could not load records"}</p> :
      <Results kind="records" webSimilar recordItems={matches} projectItems={[]} experienceItems={[]}
        loading={!rows} hasRun hideHeader/>}
  </section>;
}
