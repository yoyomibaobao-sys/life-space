"use client";

import { ResourceAccessNotice, ResourceEmptyState } from "@/components/ui/PersonalResourceState";
import { hasActivePlus, normalizeMembershipRpcResult } from "@/lib/membership";
import { personalExperienceHead, readPersonalExperience } from "@/lib/android-personal-previews";
import { firstScreen, previewExperienceCards } from "@/lib/android-first-screen";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import PersonalSpaceSectionNav from "@/components/archive-ui/PersonalSpaceSectionNav";
import { archiveCategoryOptions, getArchiveCategoryLabel, type ArchiveCategory } from "@/lib/archive-categories";
import ConfirmDialog from "@/components/ConfirmDialog";
import ExperienceCardListCard from "@/components/experience-card/ExperienceCardListCard";
import UiIcon from "@/components/ui/UiIcon";
import { showToast } from "@/components/Toast";
import {
  deleteExperienceCard,
  hydrateExperienceCardListItems,
} from "@/lib/experience-cards";
import type {
  ExperienceCardListItem,
  ExperienceCardRow,
} from "@/lib/experience-card-types";
import { supabase } from "@/lib/supabase";
import { publicExperienceCardUrl, sharePublicCard } from "@/lib/android-native-share";
import { useLanguage } from "@/lib/i18n/useLanguage";

type CardListItem = ExperienceCardListItem & {
  isPubliclyAvailable: boolean;
};

export function MyExperienceCardsContent({ onRequireLogin, mineOnly = false, showSpaceNavigation = false, embeddedSpace = false, spaceControls, searchQuery = "", androidPortraitCards = false, cacheOwner, freeNotice = false, visible = true }: { onRequireLogin: () => void; mineOnly?: boolean; showSpaceNavigation?: boolean; embeddedSpace?: boolean; spaceControls?: ReactNode; searchQuery?: string; visible?: boolean; freeNotice?: boolean; cacheOwner?: string | null; androidPortraitCards?: boolean }) {
  const { language, t } = useLanguage();
  const cache = firstScreen(cacheOwner, language, "my-experience");
  const [preview] = useState(() => cache.read<CardListItem[]>());
  const [items, setItems] = useState<CardListItem[]>(preview ?? []);
  const [savedItems, setSavedItems] = useState<ExperienceCardListItem[]>([]);
  const [activeTab, setActiveTab] = useState<"mine" | "saved">("mine");
  const [category, setCategory] = useState<"all" | ArchiveCategory>("all");
  const [loading, setLoading] = useState(!preview);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CardListItem | null>(null);
  const [freeMember, setFreeMember] = useState<boolean | null>(null);
  const [canManageExistingCard, setCanManageExistingCard] = useState(false);

  async function load() {
    setLoading(!preview && !items.length);
    if (!cacheOwner) setFreeMember(null);
    setCanManageExistingCard(false);
    const headRequest = cacheOwner && mineOnly ? personalExperienceHead(cacheOwner,language).catch(() => undefined) : null;
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setCanManageExistingCard(false);
      onRequireLogin();
      return;
    }

    async function checkPlan(ownerId: string) {
      const result = await supabase.rpc("get_my_membership");
      const plan = result.error ? null : normalizeMembershipRpcResult(result.data);
      setFreeMember(plan?.user_id === ownerId ? !hasActivePlus(plan) : null);
    }
    if (cacheOwner && mineOnly) {
      try {
        if (user.id !== cacheOwner) return;
        const access = Promise.all([supabase.rpc("can_manage_existing_experience_card"),checkPlan(user.id)]).catch(() => null);
        const head = await headRequest;
        if (!head) return;
        setItems(head); setLoading(false);
        const permission = (await access)?.[0];
        setCanManageExistingCard(!!permission && !permission.error && (Array.isArray(permission.data) ? permission.data[0] : permission.data) === true);
        if (head.length === 8) {
          const tail = await readPersonalExperience(user.id,language,8);
          setItems([...head,...tail.filter(card => !head.some(row=>row.id===card.id))]);
        }
      } finally { setLoading(false); }
      return;
    }
    const [{ data: cards, error: cardsError }, { data: bookmarks }, lifecycleResult] = await Promise.all([
      supabase
        .from("experience_cards")
        .select("*")
        .eq("user_id", user.id)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false }),
      mineOnly ? Promise.resolve({ data: [] }) : supabase
        .from("experience_card_bookmarks")
        .select("card_id, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      supabase.rpc("can_manage_existing_experience_card"),
      checkPlan(user.id),
    ]);
    if (cacheOwner && cardsError) { setLoading(false); return; }
    const lifecycleAllowed = lifecycleResult && !lifecycleResult.error
      ? (Array.isArray(lifecycleResult.data) ? lifecycleResult.data[0] : lifecycleResult.data) === true
      : false;
    setCanManageExistingCard(lifecycleAllowed);

    const rows = (cards || []) as ExperienceCardRow[];
    const [hydratedRows, publicStates] = await Promise.all([
      hydrateExperienceCardListItems(rows, language),
      Promise.all(rows.map(async (row) => {
        const { data } = await supabase.rpc("is_experience_card_public", {
          p_card_id: row.id,
        });
        return Boolean(Array.isArray(data) ? data[0] : data);
      })),
    ]);

    const nextItems = hydratedRows.map((row, index) => ({
        ...row,
        isPubliclyAvailable: publicStates[index],
      }));
    setItems(nextItems);
    if (!cardsError && cacheOwner === user.id) cache.save(previewExperienceCards(nextItems));
    const bookmarkedIds = (bookmarks || []).map((row) => row.card_id);
    if (bookmarkedIds.length > 0) {
      const { data: savedCards } = await supabase
        .from("experience_cards")
        .select("*")
        .in("id", bookmarkedIds)
        .eq("status", "published");
      const savedById = new Map(
        (await hydrateExperienceCardListItems(
          (savedCards || []) as ExperienceCardRow[],
          language
        )).map((item) => [item.id, item])
      );
      setSavedItems(
        bookmarkedIds
          .map((cardId) => savedById.get(cardId))
          .filter((item): item is ExperienceCardListItem => Boolean(item))
      );
    } else {
      setSavedItems([]);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (visible) void load().catch(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, visible]);

  async function handleDelete() {
    if (!deleteTarget || !canManageExistingCard) return;
    setBusyId(deleteTarget.id);
    try {
      await deleteExperienceCard(deleteTarget.id);
      cache.clear();
      setItems(current => current.filter(card => card.id !== deleteTarget.id));
      showToast(t.experience.deleted_toast);
      setDeleteTarget(null);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveBookmark(item: ExperienceCardListItem) {
    setBusyId(item.id);
    const { error } = await supabase
      .from("experience_card_bookmarks")
      .delete()
      .eq("card_id", item.id);
    if (error) {
      showToast(t.experience.remove_bookmark_failed);
    } else {
      showToast(t.experience.bookmark_removed);
      setSavedItems((current) => current.filter((card) => card.id !== item.id));
    }
    setBusyId(null);
  }

  async function copyExperienceCardLink(item: CardListItem) {
    try {
      await navigator.clipboard.writeText(getExperienceCardShareUrl(item.id));
      showToast(t.experience.public_link_copied);
    } catch {
      showToast(t.experience.copy_link_failed);
    }
  }

  async function shareExperienceCard(item: CardListItem) {
    try {
      const url = getExperienceCardShareUrl(item.id);
      const outcome = await sharePublicCard(item.title, url);
      if (outcome === "shared" || outcome === "canceled") return;
      await copyExperienceCardLink(item);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (error instanceof Error && error.message === "qa_share_origin_required") {
        showToast(t.experience.share_failed_browser);
        return;
      }
      showToast(t.experience.share_failed_use_copy);
    }
  }

  const query = searchQuery.trim().toLocaleLowerCase();
  const visibleItems = (activeTab === "mine" ? items : savedItems).filter(item => (!mineOnly || category === "all" || item.archiveCategory === category) && (!query || [item.title, item.description, item.archiveTitle, item.systemName].some(value => value?.toLocaleLowerCase().includes(query))));

  const ContentRoot = embeddedSpace ? "div" : "main";
  return (
    <ContentRoot style={embeddedSpace ? {width: "100%"} : pageStyle} data-mine-only={mineOnly || undefined} data-android-portrait-cards={androidPortraitCards || undefined}>
      {!embeddedSpace && <header style={headerStyle}>
        <div>
          <InternalLink href="/archive" style={backLinkStyle}>
            <UiIcon name="arrow-left" size={15} /> {t.experience.my_projects}
          </InternalLink>
          <h1 style={titleStyle}>{t.experience.my_cards}</h1>
        </div>
      </header>}

      <div className={embeddedSpace ? "ls-sticky-workspace-controls" : undefined} data-ls-sticky-workspace-controls={embeddedSpace || undefined} data-includes-header={embeddedSpace}>
      {spaceControls}
      {showSpaceNavigation && <PersonalSpaceSectionNav active="experience" language={language} experienceCount={items.length} />}
      {mineOnly && <nav data-web-secondary-rail="personal-experience" aria-label={language === "zh" ? "经验卡分类" : "Card categories"} style={{ ...tabRowStyle, display: "grid", gridTemplateColumns: "repeat(5,minmax(0,1fr))", padding: "4px 0", marginBottom: 10 }}>
        <button type="button" aria-pressed={category === "all"} style={categoryFilterButtonStyle(category === "all")} onClick={() => setCategory("all")}>{language === "zh" ? "全部" : "All"}</button>
        {archiveCategoryOptions.map(({ value }) => <button key={value} type="button" aria-pressed={category === value} style={categoryFilterButtonStyle(category === value)} onClick={() => setCategory(value)}>{language === "zh" ? ({plant:"种植",system:"农设",insect_fish:"虫鱼",other:"其他"}[value]) : getArchiveCategoryLabel(value, language)}</button>)}
      </nav>}
      {!mineOnly && <nav style={tabRowStyle} aria-label={t.experience.directory_aria}>
        <button type="button" aria-pressed={activeTab === "mine"} style={tabButtonStyle(activeTab === "mine")} onClick={() => setActiveTab("mine")}>
          {t.experience.my_cards}（{items.length}）
        </button>
        <button type="button" aria-pressed={activeTab === "saved"} style={tabButtonStyle(activeTab === "saved")} onClick={() => setActiveTab("saved")}>
          {t.experience.saved_cards}（{savedItems.length}）
        </button>
      </nav>}

      </div>
      {(freeMember ?? freeNotice) && activeTab === "mine" && <ResourceAccessNotice />}
      {loading ? (
        androidPortraitCards ? <section aria-busy="true" className="app-list-frame" /> : <section style={emptyStyle}>{t.experience.reading}</section>
      ) : visibleItems.length === 0 ? (
        <ResourceEmptyState>
          <div>
            {query ? (language === "zh" ? "没有匹配的经验卡" : "No matching Experience Cards") : activeTab === "mine" ? t.experience.no_cards : t.experience.no_saved_cards}
          </div>
          {!query && activeTab === "saved" && <p style={mutedStyle}>{t.experience.no_saved_cards_hint}</p>}
          {!query && freeMember === false && activeTab === "mine" ? (
            <InternalLink href="/archive" style={primaryLinkStyle}>{t.experience.choose_project}</InternalLink>
          ) : null}
        </ResourceEmptyState>
      ) : (
        <section className={mineOnly ? "ls-owner-grid" : "ls-resource-grid"} style={mineOnly ? undefined : listStyle}>
          {visibleItems.map((item, index) => (
            <ExperienceCardListCard
              key={item.id}
              item={item}
              priority={!!cacheOwner && visible && index < 3}
              dateValue={activeTab === "mine" ? item.updated_at : item.published_at}
              personal={mineOnly}
              showAuthor={!mineOnly}
              status={
                activeTab === "saved" ? (
                  <span style={statusStyle(true)}>{t.experience.saved}</span>
                ) : (
                  <>
                  <span style={statusStyle((item as CardListItem).isPubliclyAvailable)}>
                    {(item as CardListItem).isPubliclyAvailable
                      ? t.experience.published
                      : item.status === "published"
                        ? t.experience.publication_paused
                        : t.experience.private}
                  </span>
                  {!mineOnly && <span>{t.experience.bookmarked_prefix}{item.bookmarkCount}</span>}
                  </>
                )
              }
              actions={
                activeTab === "saved" ? (
                  <>
                    <InternalLink href={`/experience-cards/${item.id}`} style={primaryLinkStyle}>{t.experience.open}</InternalLink>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void handleRemoveBookmark(item)}
                      style={secondaryButtonStyle}
                    >
                      {t.experience.remove_bookmark}
                    </button>
                  </>
                ) : (
                <>
                <InternalLink
                  href={`/experience-cards/${item.id}`}
                  style={primaryLinkStyle}
                >
                  {t.experience.open_manage}
                </InternalLink>
                {(item as CardListItem).isPubliclyAvailable ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void shareExperienceCard(item as CardListItem)}
                      style={secondaryButtonStyle}
                    >
                      {t.experience.share}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyExperienceCardLink(item as CardListItem)}
                      style={secondaryButtonStyle}
                    >
                      {t.experience.copy_link}
                    </button>
                  </>
                ) : null}
                {canManageExistingCard ? (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => setDeleteTarget(item as CardListItem)}
                    data-danger={androidPortraitCards || undefined} style={dangerButtonStyle}
                  >
                    {t.experience.delete}
                  </button>
                ) : null}
                </>
                )
              }
            />
          ))}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t.experience.delete_title}
        message={t.experience.delete_message}
        confirmText={busyId ? t.experience.deleting : t.experience.confirm_delete}
        cancelText={t.experience.cancel}
        danger
        confirmDisabled={Boolean(busyId)}
        cancelDisabled={Boolean(busyId)}
        onClose={() => {
          if (!busyId) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </ContentRoot>
  );
}

function getExperienceCardShareUrl(cardId: string) {
  return publicExperienceCardUrl(window.location.origin, cardId);
}

const pageStyle: CSSProperties = {
  maxWidth: 820,
  margin: "0 auto",
  padding: "24px 16px 70px",
  color: "#283428",
};

const headerStyle: CSSProperties = {
  marginBottom: 16,
};

const backLinkStyle: CSSProperties = {
  color: "#6c7869",
  textDecoration: "none",
  fontSize: 14,
};

const titleStyle: CSSProperties = {
  margin: "8px 0 5px",
  fontSize: 29,
};

const mutedStyle: CSSProperties = {
  margin: 0,
  color: "#738071",
  fontSize: 14,
  lineHeight: 1.65,
};

const listStyle: CSSProperties = {
  display: "grid",
  gap: 11,
};

const tabRowStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  marginBottom: 14,
  overflowX: "auto",
};

function tabButtonStyle(active: boolean): CSSProperties {
  return {
    minHeight: 44,
    padding: "7px 12px",
    borderRadius: 8,
    border: "1px solid transparent",
    background: active ? "#e8f3e5" : "transparent",
    color: active ? "#2f673a" : "#435341",
    fontSize: 13,
    fontWeight: 750,
    whiteSpace: "nowrap",
    cursor: "pointer",
  };
}

function categoryFilterButtonStyle(active: boolean): CSSProperties {
  return {
    minWidth: 0,
    minHeight: 44,
    padding: "7px 14px",
    borderRadius: 8,
    border: "1px solid transparent",
    background: active ? "#e8f3e5" : "transparent",
    color: active ? "#2f673a" : "#435341",
    fontSize: 15,
    fontWeight: active ? 650 : 550,
    lineHeight: 1.3,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
    textAlign: "center",
    cursor: "pointer",
  };
}

function statusStyle(isPublic: boolean): CSSProperties {
  return {
    padding: "4px 9px",
    borderRadius: 999,
    background: isPublic ? "#edf6e9" : "#f3f3ef",
    color: isPublic ? "#4d7348" : "#72766e",
    fontSize: 11,
    fontWeight: 800,
  };
}

const baseActionStyle: CSSProperties = {
  minHeight: 38,
  padding: "7px 12px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 800,
};

const primaryLinkStyle: CSSProperties = {
  ...baseActionStyle,
  display: "inline-flex",
  alignItems: "center",
  border: "1px solid #64885e",
  background: "#64885e",
  color: "#fff",
  textDecoration: "none",
};

const secondaryButtonStyle: CSSProperties = {
  ...baseActionStyle,
  border: "1px solid #d4dfd0",
  background: "#fff",
  color: "#50604d",
  cursor: "pointer",
};

const dangerButtonStyle: CSSProperties = {
  ...secondaryButtonStyle,
  borderColor: "#ecd1ce",
  color: "#b1534f",
};

const emptyStyle: CSSProperties = {
  padding: 24,
  border: "1px solid #e0e8dd",
  borderRadius: 18,
  background: "#fff",
};
