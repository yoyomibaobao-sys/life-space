"use client";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";

import { listenForRefresh } from "@/lib/android-list-refresh";
import { fitMarketToolbar } from "@/lib/fit-market-toolbar";
import { marketHead, saveMarketPreview } from "@/lib/android-personal-previews";
import { firstScreen, observeFeedEnd } from "@/lib/android-first-screen";
import InternalLink, { useInternalNavigate } from "@/components/navigation/InternalLink";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  getMarketItemCategoryOptions,
  getMarketPostTypeOptions,
  type MarketItemCategory,
  type MarketPostType,
} from "@/lib/market-types";
import {
  fetchMarketFeed,
  type MarketPostDisplayRow,
  type MarketProfileBrief as ProfileBrief,
} from "@/lib/market-feed";
import { useLanguage } from "@/lib/i18n/useLanguage";
import MobileContentTopBar from "@/components/mobile/MobileContentTopBar";
import MobileNetworkUnavailableState from "@/components/mobile/MobileNetworkUnavailableState";
import MarketMessageLink from "@/components/market/MarketMessageLink";
import MobileMarketFeedCard from "@/components/market/MobileMarketFeedCard";
import { MarketFavoriteButton, useMarketFavorites, type Favorite } from "@/components/market/MarketFavorite";
import { supabase } from "@/lib/supabase";
import { WebCollectionControls } from "@/components/ui/WebCards";
import { scoreMarketRegion } from "@/lib/market-region";
import { useAndroidConnectivity } from "@/lib/android-connectivity";

export default function MarketPage() {
  const { feedNotice, cacheOwner, verifiedUserId, onReconnect } = useShellPageOptions();
  const shellNavigate = useInternalNavigate();
  const { language, t } = useLanguage();
  const cache = firstScreen(cacheOwner, language, "market");
  const [preview] = useState(() => cache.read<{items: MarketPostDisplayRow[]; profiles: [string,ProfileBrief][]}>());
  const marketEnd = useRef<HTMLDivElement | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const generation = useRef(0);
  const [showingPreview, setShowingPreview] = useState(Boolean(preview));
  const [items, setItems] = useState<MarketPostDisplayRow[]>(preview?.items ?? []);
  const [profiles, setProfiles] = useState<Map<string, ProfileBrief>>(new Map(preview?.profiles));
  const [loading, setLoading] = useState(!preview);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(verifiedUserId ?? null);

  const [typeFilter, setTypeFilter] = useState<"all" | MarketPostType>("all");
  const [categoryFilter, setCategoryFilter] =
    useState<"all" | MarketItemCategory>("all");
  const [locationFilter, setLocationFilter] = useState("");
  const [contentFilter, setContentFilter] = useState("");
  const [isMobileViewport, setIsMobileViewport] = useState(() => Boolean(shellNavigate && typeof window !== "undefined" && window.innerWidth < 760));
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const online = useAndroidConnectivity();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { rows, reload } = useMarketFavorites(currentUserId, online);
  const favorites = useMemo(() => rows ? new Map(rows.flatMap(row =>
    row.post_id ? [[row.post_id, row] as const] : [])) : undefined, [rows]);
  const [saved, setSaved] = useState<{
    source: Favorite[]; items: MarketPostDisplayRow[]; profiles: Map<string, ProfileBrief>;
    unavailable: Favorite[]; failed?: boolean;
  }>();

  useEffect(() => {
    const {data:{subscription}} = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" || event === "SIGNED_OUT" || event === "SIGNED_IN") {
        setCurrentUserId(session?.user.id ?? null);
        if (!session) { setFavoritesOnly(false); setSaved(undefined); }
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!favoritesOnly || !rows || !favorites || !currentUserId) return;
    let cancelled = false;
    const source = rows;
    const ids = [...favorites.keys()];
    async function readSaved() {
      const posts = new Map<string, MarketPostDisplayRow>();
      const authors = new Map<string, ProfileBrief>();
      for (let i = 0; i < ids.length; i += 60) {
        const result = await fetchMarketFeed({sessionManagedByPage:true, favoriteIds: ids.slice(i, i + 60)});
        if (cancelled) return;
        if (result.error) throw result.error;
        result.items.forEach(post => posts.set(post.id, post));
        result.profiles.forEach((profile, key) => authors.set(key, profile));
      }
      if (!cancelled) setSaved({
        source, profiles: authors,
        items: ids.flatMap(id => posts.get(id) ?? []).sort((a,b) =>
          Number(a.status === "ended") - Number(b.status === "ended")),
        unavailable: source.filter(row => !row.post_id || !posts.has(row.post_id)),
      });
    }
    void readSaved().catch(() => {
      if (!cancelled) setSaved({source, items:[], profiles:new Map(), unavailable:[], failed:true});
    });
    return () => { cancelled = true; };
  }, [favoritesOnly, rows, favorites, currentUserId]);

  useEffect(() => {
    function updateViewportMode() {
      setIsMobileViewport(window.innerWidth < 760);
    }

    updateViewportMode();
    window.addEventListener("resize", updateViewportMode);

    return () => window.removeEventListener("resize", updateViewportMode);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadMarketPosts(refresh = false) {
      const request = shellNavigate ? ++generation.current : generation.current;
      setNextOffset(null);
      if (!online) {
        if (cancelled) return;
        setItems([]);
        setProfiles(new Map());
        setLoading(false);
        setLoadError(false);
        return;
      }

      if (!refresh && !preview) setLoading(true);
      setLoadError(false);
      const headOnly = typeFilter === "all" && categoryFilter === "all";
      if (!headOnly) setShowingPreview(false);
      const preserveRows = shellNavigate && (showingPreview || refresh) && items.length > 8;
      const fetchRows = () => fetchMarketFeed({sessionManagedByPage:true, typeFilter, categoryFilter, ...(headOnly ? {limit:8,offset:0}: {})});
      let result;
      try {
        result = headOnly && cacheOwner ? await marketHead(cacheOwner, language) : await fetchRows();
      } catch {
        if (!cancelled) { setLoadError(true); setLoading(false); }
        return;
      }
      if (request !== generation.current) return;
      if (!result) { if (!cancelled) setLoading(false); return; }

      if (cancelled) return;

      if (result.error) {
        console.error("load market feed error:", result.error);
        if (shellNavigate) {setLoadError(true); setLoading(false); return;}
      }
      setLoadError(Boolean(result.error));

      let mergedItems = result.items;
      let mergedProfiles = new Map(result.profiles);
      if (shellNavigate && headOnly && result.items.length === 8 && !preserveRows) {
        setNextOffset(8);
      } else if (headOnly && result.items.length === 8) {
        // Do not briefly collapse a restored long list to eight rows.
        if (!preserveRows) {
          setItems(result.items);
          setProfiles(new Map(result.profiles));
        }
        setLoading(false);
        const tail = await fetchMarketFeed({sessionManagedByPage:true, typeFilter, categoryFilter, limit: 72, offset: 8}).catch(() => null);
        if (preserveRows && (!tail || tail.error)) {
          if (!cancelled) setLoadError(true);
          return;
        }
        if (!cancelled && tail && !tail.error) {
          mergedProfiles = new Map([...result.profiles, ...tail.profiles]);
          mergedItems = [...result.items, ...tail.items.filter(item => !result.items.some(row => row.id === item.id))];
        }
      }
      if (cancelled || request !== generation.current) return;
      setShowingPreview(false);
      setItems(mergedItems);
      setProfiles(mergedProfiles);
      setLoading(false);
      if (headOnly && cacheOwner) {
        saveMarketPreview(cacheOwner, language, mergedItems, mergedProfiles);
      }
    }

    const stop = shellNavigate ? listenForRefresh("market", () => { reload(); return loadMarketPosts(true); }) : undefined;
    void loadMarketPosts();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [typeFilter, categoryFilter, online, retryKey]);

  useEffect(() => {
    if (!shellNavigate || !online || nextOffset === null || favoritesOnly || typeFilter !== "all" || categoryFilter !== "all") return;
    let active = true;
    const request = generation.current;
    const stop = observeFeedEnd(marketEnd.current, async () => {
      const tail = await fetchMarketFeed({sessionManagedByPage:true, typeFilter, categoryFilter,
        limit: Math.min(16, 80 - nextOffset), offset: nextOffset}).catch(() => null);
      if (!active || request !== generation.current) return;
      if (!tail || tail.error) { setLoadError(true); return; }
      const ids = new Set(items.map(item => item.id));
      const merged = [...items, ...tail.items.filter(item => !ids.has(item.id))];
      const people = new Map([...profiles, ...tail.profiles]);
      setItems(merged);
      setProfiles(people);
      if (cacheOwner) saveMarketPreview(cacheOwner, language, merged, people);
      const next = nextOffset + tail.items.length;
      setNextOffset(tail.items.length === 16 && next < 80 ? next : null);
    });
    return () => { active = false; stop?.(); };
  }, [shellNavigate, online, nextOffset, favoritesOnly, typeFilter, categoryFilter, items, profiles, cacheOwner, language]);

  const hasFilter =
    typeFilter !== "all" ||
    categoryFilter !== "all" ||
    locationFilter.trim() !== "" ||
    contentFilter.trim() !== "";
  const mobileFilterCount =
    Number(categoryFilter !== "all") +
    Number(locationFilter.trim() !== "") +
    Number(contentFilter.trim() !== "");

  const activeSaved = saved && saved.source === rows ? saved : undefined;
  const displayProfiles = favoritesOnly ? activeSaved?.profiles : profiles;
  const invalid = favoritesOnly && !hasFilter ? activeSaved?.unavailable ?? [] : [];
  const visibleItems = useMemo(() => {
    const contentKeyword = contentFilter.trim().toLocaleLowerCase();
    const feed = favoritesOnly ? (activeSaved?.items ?? []).filter(item =>
      (typeFilter === "all" || item.post_type === typeFilter) &&
      (categoryFilter === "all" || item.item_category === categoryFilter)) : items;
    return feed.map(item => ({
      item,
      score: scoreMarketRegion(item, displayProfiles?.get(item.user_id), locationFilter),
    })).filter(({ item, score }) => score > 0 && (!contentKeyword ||
      [item.title, item.description].some(value => value?.toLocaleLowerCase().includes(contentKeyword))))
      .sort((a, b) => favoritesOnly ? 0 : b.score - a.score).map(({ item }) => item);
  }, [items, displayProfiles, locationFilter, contentFilter, favoritesOnly, activeSaved, typeFilter, categoryFilter]);

  const stableDesktopHeader = !shellNavigate && !isMobileViewport;

  return (
    <>
      {isMobileViewport ? (
        <MobileContentTopBar
          ariaLabel={t.market.type}
          showGuestLanguageSwitcher={!shellNavigate}
          items={[
            { key: "all", label: t.market.all, active: typeFilter === "all", onClick: () => setTypeFilter("all") },
            ...getMarketPostTypeOptions(language).map((item) => ({
              key: item.value,
              label: shellNavigate && language === "en" ? ({offer:"Sale", gift:"Free", wanted:"Wanted", exchange:"Swap"})[item.value] : item.label,
              active: typeFilter === item.value,
              onClick: () => setTypeFilter(item.value),
            })),
          ]}
        />
      ) : null}
      <main data-desktop-collection="" style={isMobileViewport ? mobilePageStyle : pageStyle}>
      <div className="desktop-market-shell" style={shellStyle}>
        <WebCollectionControls name="market">
        <header data-app-filter-header ref={shellNavigate && isMobileViewport ? fitMarketToolbar : undefined} style={isMobileViewport ? mobileHeaderStyle : stableDesktopHeader ? { ...headerStyle, minHeight: 44 } : headerStyle}>
          {isMobileViewport ? (
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((open) => !open)}
              aria-expanded={mobileFiltersOpen}
              style={mobileFilterToggleStyle}
            >
              {mobileFiltersOpen ? t.market.hide_filters : t.market.show_filters}
              {mobileFilterCount > 0 ? ` (${mobileFilterCount})` : ""}
            </button>
          ) : (
            <div style={marketIntroRowStyle}>
              <div style={marketIntroStyle}>{t.market.intro_title}</div>
              <div style={marketSubIntroStyle}>
                {t.market.intro_subtitle}
              </div>
            </div>
          )}

          {currentUserId || stableDesktopHeader ? (
            <div style={isMobileViewport ? {...headerActionStyle, gap:4, flexWrap:"nowrap"} : headerActionStyle}>
              <button type="button" aria-pressed={favoritesOnly} disabled={!currentUserId}
                onClick={() => { if (!favoritesOnly) reload(); setFavoritesOnly(value => !value); }}
                style={{...(isMobileViewport ? mobileMineButtonStyle : mineButtonStyle),
                  cursor:"pointer", visibility:currentUserId ? "visible" : "hidden",
                  ...(favoritesOnly ? {background:"#52794c",color:"#fff"} : {})}}>
                {language === "zh" ? "我的收藏" : "Favorites"}
              </button>
              {currentUserId ? (
                <InternalLink
                  href="/market/mine"
                  style={isMobileViewport ? mobileMineButtonStyle : mineButtonStyle}
                >
                  {t.market.my_posts}
                </InternalLink>
              ) : (
                <span aria-hidden="true" style={{ ...mineButtonStyle, visibility: "hidden" }}>
                  {t.market.my_posts}
                </span>
              )}
              <MarketMessageLink compact={isMobileViewport} reserveLayout={stableDesktopHeader} enabled={Boolean(currentUserId)} />
            </div>
          ) : null}
        </header>

        {isMobileViewport ? (
          mobileFiltersOpen ? (
            <MobileMarketFilters
              categoryFilter={categoryFilter}
              locationFilter={locationFilter}
              contentFilter={contentFilter}
              onCategoryChange={setCategoryFilter}
              onLocationChange={setLocationFilter}
              onContentChange={setContentFilter}
            />
          ) : null
        ) : (
          <section className="desktop-market-filters" style={filterPanelStyle}>
            <div style={filterGroupStyle}>
              <span style={filterLabelStyle}>{t.market.type}</span>
              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                style={filterButtonStyle(typeFilter === "all")}
              >
                {t.market.all}
              </button>

              {getMarketPostTypeOptions(language).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setTypeFilter(item.value)}
                  style={filterButtonStyle(typeFilter === item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div style={filterGroupStyle}>
              <span style={filterLabelStyle}>{t.market.category}</span>
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                style={filterButtonStyle(categoryFilter === "all")}
              >
                {t.market.all}
              </button>

              {getMarketItemCategoryOptions(language).map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setCategoryFilter(item.value)}
                  style={filterButtonStyle(categoryFilter === item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div style={filterGroupStyle}>
              <span style={filterLabelStyle}>{t.market.area}</span>
              <input
                value={locationFilter}
                onChange={(event) => setLocationFilter(event.target.value)}
                placeholder={t.market.area_placeholder}
                style={locationInputStyle}
              />

              <span style={filterLabelStyle}>{t.market.content}</span>
              <input aria-label={t.market.content} value={contentFilter}
                onChange={event => setContentFilter(event.target.value)}
                placeholder={t.market.content_placeholder} style={locationInputStyle} />
            </div>
          </section>
        )}

        </WebCollectionControls>

        {online && (favoritesOnly ? rows === null || activeSaved?.failed : loadError) ? <section role="alert" style={emptyStyle}>
          {language === "zh" ? "集市暂时无法读取，请重试。" : "Market could not load. Please retry."}
          <button type="button" onClick={() => favoritesOnly ? reload() : setRetryKey((key) => key + 1)}>
            {language === "zh" ? "重试" : "Retry"}
          </button>
        </section> : null}
        {feedNotice}
        {shellNavigate && !online ? <MobileNetworkUnavailableState onReconnect={onReconnect} /> : (favoritesOnly ? online && rows !== null && !activeSaved : loading) ? (
          shellNavigate ? <section className="app-list-frame" aria-busy="true" /> : <section style={emptyStyle}>{t.market.loading}</section>
        ) : !online ? (
          <MobileNetworkUnavailableState onReconnect={onReconnect} />
        ) : (favoritesOnly ? rows === null || activeSaved?.failed : loadError && visibleItems.length === 0) ? null : visibleItems.length === 0 && !invalid.length ? (
          <section style={emptyStyle}>
            {hasFilter ? t.market.empty_filtered : favoritesOnly ? (language === "zh" ? "还没有收藏的集市信息" : "No favorites yet") : t.market.empty}
          </section>
        ) : (
          <section data-market-posts style={listStyle}>
            {visibleItems.map((item, index) => (
              <MobileMarketFeedCard eager={index < 3} key={item.id} item={item} profile={displayProfiles?.get(item.user_id)}
                favorites={favorites} favoritesOnly={favoritesOnly} showStatus={favoritesOnly && item.status === "ended"}
                compact={isMobileViewport} currentUserId={currentUserId} online={online}
                onChanged={() => setRetryKey(key => key + 1)} />
            ))}
            {currentUserId && invalid.map(row => (
              <article key={row.id} style={{...emptyStyle,display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                {language === "zh" ? "信息已失效" : "Listing unavailable"}
                <MarketFavoriteButton userId={currentUserId} postId={row.post_id} saved={row} confirmRemove />
              </article>
            ))}
          </section>
        )}
        {shellNavigate && nextOffset !== null && !favoritesOnly ? <div ref={marketEnd} aria-hidden="true" /> : null}
      </div>
      </main>
    </>
  );
}

function MobileMarketFilters({
  categoryFilter,
  locationFilter,
  contentFilter,
  onCategoryChange,
  onLocationChange,
  onContentChange,
}: {
  categoryFilter: "all" | MarketItemCategory;
  locationFilter: string;
  contentFilter: string;
  onCategoryChange: (value: "all" | MarketItemCategory) => void;
  onLocationChange: (value: string) => void;
  onContentChange: (value: string) => void;
}) {
  const { language, t } = useLanguage();

  return (
    <section style={mobileFilterPanelStyle}>
      <div style={mobileFilterTopGridStyle}>
        <label style={mobileFilterFieldStyle} aria-label={t.market.category}>
          <select
            value={categoryFilter}
            onChange={(event) => onCategoryChange(event.target.value as "all" | MarketItemCategory)}
            style={mobileFilterControlStyle}
          >
            <option value="all">{t.market.all_categories}</option>
            {getMarketItemCategoryOptions(language).map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        <label style={mobileFilterFieldStyle} aria-label={t.market.area}>
          <input
            value={locationFilter}
            onChange={(event) => onLocationChange(event.target.value)}
            placeholder={t.market.area_short_placeholder}
            style={mobileFilterControlStyle}
          />
        </label>

        <label style={mobileFilterContentFieldStyle} aria-label={t.market.content}>
          <input
            value={contentFilter}
            onChange={(event) => onContentChange(event.target.value)}
            placeholder={t.market.content_placeholder}
            style={mobileFilterControlStyle}
          />
        </label>
      </div>
    </section>
  );
}

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  background: "#f6f8f3",
  padding: "16px 14px 36px",
};

const mobilePageStyle: CSSProperties = {
  ...pageStyle,
  padding: "9px 8px 28px",
};

const shellStyle: CSSProperties = {
  width: "100%",
  maxWidth: 1240,
  margin: "0 auto",
};

const headerStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 12,
  marginBottom: 12,
  flexWrap: "wrap",
};

const mobileHeaderStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 4,
  overflowX: "auto",
  marginBottom: 8,
};

const marketIntroRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: 12,
  flexWrap: "wrap",
  minWidth: 0,
};

const marketIntroStyle: CSSProperties = {
  color: "#1f2a1f",
  fontSize: "var(--web-primary-heading-size, 18px)",
  fontWeight: 700,
};

const marketSubIntroStyle: CSSProperties = {
  marginTop: 0,
  color: "#7b8676",
  fontSize: 13,
  lineHeight: 1.45,
};

const headerActionStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  justifyContent: "flex-end",
  flexShrink: 0,
};

const mineButtonStyle: CSSProperties = {
  textDecoration: "none",
  border: "1px solid #d7e2d2",
  background: "#fff",
  color: "#40583a",
  borderRadius: 999,
  padding: "9px 15px",
  fontSize: 14,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

const mobileMineButtonStyle: CSSProperties = {
  ...mineButtonStyle,
  boxSizing: "border-box",
  minHeight: 34,
  display: "inline-flex",
  alignItems: "center",
  padding: "5px clamp(5px, 2vw, 10px)",
  fontSize: "clamp(12px, 3.45vw, 14px)",
};

const mobileFilterToggleStyle: CSSProperties = {
  minHeight: 34,
  border: "1px solid #d7e2d2",
  borderRadius: 999,
  background: "#fff",
  color: "#40583a",
  flexShrink: 0,
  padding: "5px clamp(5px, 2vw, 10px)",
  fontSize: "clamp(12px, 3.45vw, 14px)",
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

const filterPanelStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 14,
  padding: 10,
  display: "grid",
  gap: 10,
  marginBottom: 12,
};

const mobileFilterPanelStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 14,
  padding: 6,
  display: "grid",
  gap: 4,
  marginBottom: 6,
  overflowX: "visible",
};

const mobileFilterTopGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 5,
  alignItems: "end",
};

const mobileFilterFieldStyle: CSSProperties = {
  display: "block",
  minWidth: 0,
};

const mobileFilterContentFieldStyle: CSSProperties = {
  ...mobileFilterFieldStyle,
};

const mobileFilterControlStyle: CSSProperties = {
  width: "100%",
  minWidth: 0,
  height: 34,
  border: "1px solid #dfe8da",
  borderRadius: 9,
  background: "#fff",
  color: "#40583a",
  padding: "0 7px",
  fontSize: 13,
  boxSizing: "border-box",
};

const filterGroupStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
};

const filterLabelStyle: CSSProperties = {
  color: "#6f7b69",
  fontSize: 13,
  fontWeight: 700,
};

const locationInputStyle: CSSProperties = {
  minWidth: 220,
  flex: 1,
  border: "1px solid #dfe8da",
  borderRadius: 999,
  padding: "7px 12px",
  fontSize: 13,
  outline: "none",
  color: "#40583a",
  background: "#fff",
};

function filterButtonStyle(active: boolean): CSSProperties {
  return {
    border: active ? "1px solid #4f7b45" : "1px solid #dfe8da",
    background: active ? "#4f7b45" : "#fff",
    color: active ? "#fff" : "#4f5d49",
    borderRadius: 999,
    padding: "6px 10px",
    cursor: "pointer",
    fontSize: "var(--app-tertiary-font-size, 13px)",
    fontWeight: "var(--app-tertiary-font-weight, inherit)",
  };
}

const listStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 280px), 1fr))",
  gap: 7,
};

const emptyStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 28,
  color: "#6f7b69",
  textAlign: "center",
};
