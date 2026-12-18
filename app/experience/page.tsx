"use client";

import CategoryLabel from "@/components/ui/CategoryLabel";
import CategorySortControl from "@/components/ui/CategorySortControl";


import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import HomeSectionTabs from "@/components/home/HomeSectionTabs";
import PublicDiscoverTabs from "@/components/discover/PublicDiscoverTabs";
import PublicExperienceGallery from "@/components/experience-card/PublicExperienceGallery";
import MobileSearchField from "@/components/search/MobileSearchField";
import UiIcon from "@/components/ui/UiIcon";
import { fetchDiscoverExperienceCardSearchResults } from "@/lib/discover-search-data";
import { emptySearchFilters } from "@/lib/discover-search-types";
import type { ExperienceCardListItem } from "@/lib/experience-card-types";
import {
  archiveCategoryOptions,
  getArchiveCategoryLabel,
  type ArchiveCategory,
} from "@/lib/archive-categories";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { useWeb, WebCollectionControls } from "@/components/ui/WebCards";
import styles from "./page.module.css";
import filterStyles from "@/components/ui/CategoryFilterRow.module.css";

type CategoryFilter = "all" | ArchiveCategory;
type ExperienceSortMode = "time" | "heat";

export default function PublicExperiencePage() {
  const { language, t } = useLanguage();
  const web = useWeb();
  const [items, setItems] = useState<ExperienceCardListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchVersion, setSearchVersion] = useState(0);
  const activeQuery = web ? submittedQuery : query;
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [sortMode, setSortMode] = useState<ExperienceSortMode>("time");

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void fetchDiscoverExperienceCardSearchResults({
        ...emptySearchFilters,
        textQuery: activeQuery.trim(),
      }).then((rows) => {
        if (cancelled) return;
        setItems(rows);
        setLoading(false);
      });
    }, activeQuery ? 260 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeQuery, searchVersion]);


  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedQuery(query.trim());
    setSearchVersion((version) => version + 1);
  }

  const filteredItems = useMemo(() => {
    const filtered = categoryFilter === "all"
      ? items
      : items.filter((item) => item.archiveCategory === categoryFilter);
    const sorted = [...filtered];
    const heat = (item: ExperienceCardListItem) => item.helpfulCount + item.bookmarkCount + item.commentCount;
    const timestamp = (item: ExperienceCardListItem) => Date.parse(item.published_at || item.created_at) || 0;
    return sorted.sort((a, b) => (sortMode === "heat" ? heat(b) - heat(a) : 0) || timestamp(b) - timestamp(a));
  }, [categoryFilter, items, sortMode]);

  return (
    <>
      <HomeSectionTabs
        active="experience"
        searchEnabled={!web}
        onSearch={() => setSearchOpen((open) => !open)}
      />
      <main data-desktop-collection="" className={styles.page} style={pageStyle}>
        <WebCollectionControls name="experience">
        <header data-web-discover-header={web || undefined} className={`${styles.header} mobile-app-desktop-only`}>
          <PublicDiscoverTabs active="experience" />
          {web ? (
            <form onSubmit={submitSearch} style={searchFormStyle}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <MobileSearchField
                  value={query}
                  onChange={setQuery}
                  placeholder={t.experience.search_placeholder}
                  ariaLabel={t.experience.search_title}
                  clearAriaLabel={t.plant.clear_search}
                  onClear={() => {
                    setQuery("");
                    setSubmittedQuery("");
                    setSearchVersion((version) => version + 1);
                  }}
                  variant="web"
                />
              </div>
            </form>
          ) : (
            <Link href="/experience/search" className={styles.searchLink} aria-label={t.experience.search_title}>
              <UiIcon name="search" size={15} /> {t.nav.search}
            </Link>
          )}
        </header>
        <section data-web-taxonomy={web ? "public-experience" : undefined} className={`${filterStyles.categoryRail} ${filterStyles.sticky}`} style={categoryRailStyle} lang={language} aria-label={language === "en" ? "Category" : "分类"}>
          <div className={`${filterStyles.row} ${filterStyles.experience} ${filterStyles.categoryScroll}`}>
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={filterStyles.button}
            aria-pressed={categoryFilter === "all"}
          >
            {language === "en" ? "All" : "全部"}
          </button>
          {archiveCategoryOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setCategoryFilter(option.value)}
              className={filterStyles.button}
              aria-pressed={categoryFilter === option.value}
            >
              <CategoryLabel label={getArchiveCategoryLabel(option.value, language)} />
            </button>
          ))}
          </div>
          <div className={filterStyles.sortSlot}>
            <CategorySortControl value={sortMode} language={language} onChange={setSortMode}
              options={[
                { value: "time", label: language === "en" ? "Newest" : "按时间" },
                { value: "heat", label: language === "en" ? "Most popular" : "按热度" },
              ]} />
          </div>
        </section>
        </WebCollectionControls>

        {!web && searchOpen ? (
          <div style={searchRowStyle}>
            <MobileSearchField
              autoFocus
              value={query}
              onChange={setQuery}
              placeholder={t.experience.search_placeholder}
              ariaLabel={t.experience.search_title}
              clearAriaLabel={t.plant.clear_search}
              onClear={() => setQuery("")}
            />
          </div>
        ) : null}
        {loading ? (
            <section style={emptyStyle}>{t.experience.reading}</section>
          ) : filteredItems.length === 0 ? (
            <section style={emptyStyle}>{t.experience.no_public_experience}</section>
          ) : (
            <PublicExperienceGallery items={filteredItems} showCategoryBadge={categoryFilter === "all"} />
        )}
      </main>
    </>
  );
}

const pageStyle: CSSProperties = {
  maxWidth: 1080,
  margin: "0 auto",
};

const categoryRailStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  width: "100%",
  minWidth: 0,
};

const searchFormStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flex: "0 1 440px",
  minWidth: 280,
  marginLeft: "auto",
};

const searchRowStyle: CSSProperties = {
  marginBottom: 7,
};



const emptyStyle: CSSProperties = {
  padding: "36px 14px",
  border: "1px solid #e6ece3",
  borderRadius: 16,
  background: "#fff",
  color: "#7b8777",
  textAlign: "center",
};
