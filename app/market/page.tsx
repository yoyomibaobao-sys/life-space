"use client";
import { useShellPageOptions } from "@/components/navigation/ShellPageOptions";

import { listenForRefresh } from "@/lib/android-list-refresh";
import { marketHead } from "@/lib/android-personal-previews";
import { firstScreen } from "@/lib/android-first-screen";
import InternalLink, { useInternalNavigate } from "@/components/navigation/InternalLink";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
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
import { WebCollectionControls } from "@/components/ui/WebCards";
import { scoreMarketRegion } from "@/lib/market-region";
import { useAndroidConnectivity } from "@/lib/android-connectivity";

export default function MarketPage() {
  const { cacheOwner, onReconnect } = useShellPageOptions();
  const shellNavigate = useInternalNavigate();
  const { language, t } = useLanguage();
  const cache = firstScreen(cacheOwner, language, "market");
  const [preview] = useState(() => cache.read<{items: MarketPostDisplayRow[]; profiles: [string,ProfileBrief][]}>());
  const [items, setItems] = useState<MarketPostDisplayRow[]>(preview?.items ?? []);
  const [profiles, setProfiles] = useState<Map<string, ProfileBrief>>(new Map(preview?.profiles));
  const [loading, setLoading] = useState(!preview);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<"all" | MarketPostType>("all");
  const [categoryFilter, setCategoryFilter] =
    useState<"all" | MarketItemCategory>("all");
  const [locationFilter, setLocationFilter] = useState("");
  const [contentFilter, setContentFilter] = useState("");
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const online = useAndroidConnectivity();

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
      const headOnly = Boolean(cacheOwner && typeFilter === "all" && categoryFilter === "all");
      const fetchRows = () => fetchMarketFeed({typeFilter, categoryFilter, ...(headOnly ? {limit:8,offset:0}: {})});
      let result;
      try {
        result = headOnly && cacheOwner ? await marketHead(cacheOwner, language) : await fetchRows();
      } catch {
        if (!cancelled) { setLoadError(true); setLoading(false); }
        return;
      }
      if (!result) return;

      if (cancelled) return;

      if (result.error) {
        console.error("load market feed error:", result.error);
        if (shellNavigate) {setLoadError(true); setLoading(false); return;}
      }
      setLoadError(Boolean(result.error));

      let mergedItems = result.items;
      let mergedProfiles = new Map(result.profiles);
      if (headOnly && result.items.length === 8) {
        const tail = await fetchMarketFeed({typeFilter, categoryFilter, limit: 72, offset: 8}).catch(() => null);
        if (!cancelled && tail && !tail.error) {
          mergedProfiles = new Map([...result.profiles, ...tail.profiles]);
          mergedItems = [...result.items, ...tail.items.filter(item => !result.items.some(row => row.id === item.id))];
        }
      }
      if (cancelled) return;
      setCurrentUserId(result.currentUserId);
      setItems(mergedItems);
      setProfiles(mergedProfiles);
      setLoading(false);
      if (headOnly) {
        cache.save({
          items: mergedItems.slice(0, 24),
          profiles: [...mergedProfiles].filter(([id]) => mergedItems.some(item => item.user_id === id)),
        });
      }
    }

    const stop = shellNavigate ? listenForRefresh("market", () => loadMarketPosts(true)) : undefined;
    void loadMarketPosts();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [typeFilter, categoryFilter, online, retryKey]);

  const hasFilter =
    typeFilter !== "all" ||
    categoryFilter !== "all" ||
    locationFilter.trim() !== "" ||
    contentFilter.trim() !== "";
  const mobileFilterCount =
    Number(categoryFilter !== "all") +
    Number(locationFilter.trim() !== "") +
    Number(contentFilter.trim() !== "");

  const visibleItems = useMemo(() => {
    const contentKeyword = contentFilter.trim().toLocaleLowerCase();
    return items.map(item => ({
      item,
      score: scoreMarketRegion(item, profiles.get(item.user_id), locationFilter),
    })).filter(({ item, score }) => score > 0 && (!contentKeyword ||
      [item.title, item.description].some(value => value?.toLocaleLowerCase().includes(contentKeyword))))
      .sort((a, b) => b.score - a.score).map(({ item }) => item);
  }, [items, profiles, locationFilter, contentFilter]);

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
              label: item.label,
              active: typeFilter === item.value,
              onClick: () => setTypeFilter(item.value),
            })),
          ]}
        />
      ) : null}
      <main data-desktop-collection="" style={isMobileViewport ? mobilePageStyle : pageStyle}>
      <div className="desktop-market-shell" style={shellStyle}>
        <WebCollectionControls name="market">
        <header style={isMobileViewport ? mobileHeaderStyle : stableDesktopHeader ? { ...headerStyle, minHeight: 44 } : headerStyle}>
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
            <div style={headerActionStyle}>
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

        {loadError && online ? <section role="alert" style={emptyStyle}>
          {language === "zh" ? "集市暂时无法读取，请重试。" : "Market could not load. Please retry."}
          <button type="button" onClick={() => setRetryKey((key) => key + 1)}>
            {language === "zh" ? "重试" : "Retry"}
          </button>
        </section> : null}
        {loading ? (
          <section style={emptyStyle}>{t.market.loading}</section>
        ) : !online ? (
          <MobileNetworkUnavailableState onReconnect={onReconnect} />
        ) : loadError && visibleItems.length === 0 ? null : visibleItems.length === 0 ? (
          <section style={emptyStyle}>
            {hasFilter ? t.market.empty_filtered : t.market.empty}
          </section>
        ) : (
          <section style={listStyle}>
            {visibleItems.map(item => (
              <MobileMarketFeedCard key={item.id} item={item} profile={profiles.get(item.user_id)}
                compact={isMobileViewport} currentUserId={currentUserId} online={online}
                onChanged={() => setRetryKey(key => key + 1)} />
            ))}
          </section>
        )}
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
  gap: 8,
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
  minHeight: 34,
  display: "inline-flex",
  alignItems: "center",
  padding: "6px 11px",
  fontSize: 14,
};

const mobileFilterToggleStyle: CSSProperties = {
  minHeight: 34,
  border: "1px solid #d7e2d2",
  borderRadius: 999,
  background: "#fff",
  color: "#40583a",
  padding: "6px 11px",
  fontSize: 14,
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
    fontSize: 13,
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
