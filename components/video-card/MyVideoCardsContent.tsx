"use client";
import CardFollowerCount from "@/components/ui/CardFollowerCount";
import { useVideoFollowerCounts } from "./useVideoFollowerCounts";

import { Capacitor } from "@capacitor/core";
import Link from "@/components/navigation/InternalLink";
import FlatCategoryRail from "@/components/archive-ui/FlatCategoryRail";
import cardActions from "@/components/experience-card/CardActions.module.css";
import PersonalSpaceSectionNav from "@/components/archive-ui/PersonalSpaceSectionNav";
import { personalVideoHead } from "@/lib/android-personal-previews";
import { firstScreen } from "@/lib/android-first-screen";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import ConfirmDialog from "@/components/ConfirmDialog";
import { showToast } from "@/components/Toast";
import {
  assignVideoCardCategory,
  setVideoCardVisibility,
  getVideoCardErrorText,
  getVideoPlatformLabel,
  loadMyVideoCards,
  loadVideoCardCategories,
  type VideoCardCategory,
  type VideoCardRow,
} from "@/lib/video-cards";
import { ResourceAccessNotice, ResourceEmptyState } from "@/components/ui/PersonalResourceState";
import { hasActivePlus, normalizeMembershipRpcResult } from "@/lib/membership";
import { supabase } from "@/lib/supabase";

import { useLanguage } from "@/lib/i18n/useLanguage";
import UiIcon from "@/components/ui/UiIcon";

type ConfirmTarget =
  | { kind: "card"; id: string; label: string }
  | { kind: "category"; id: string; label: string }
  | null;

export default function MyVideoCardsContent({ onRequireLogin, showSpaceNavigation = false, embeddedSpace = false, mobileMode = false, spaceControls, searchQuery = "", cacheOwner, freeNotice = false, plusPreview = false, mediaSlots = null, visible = true }: { onRequireLogin: () => void; showSpaceNavigation?: boolean; embeddedSpace?: boolean; mobileMode?: boolean; spaceControls?: ReactNode; visible?: boolean; freeNotice?: boolean; plusPreview?: boolean; mediaSlots?: number | null; cacheOwner?: string | null; searchQuery?: string }) {
  const [nativeApp, setNativeApp] = useState(false);
  useEffect(() => { setNativeApp(Capacitor.isNativePlatform()); }, []);
  const { language } = useLanguage();
  const english = language === "en";
  const cache = firstScreen(cacheOwner, language, "my-videos");
  const [preview] = useState(() => cache.read<{cards: VideoCardRow[]; categories: VideoCardCategory[]}>());
  const [userId, setUserId] = useState<string | null>(null);
  const [cards, setCards] = useState<VideoCardRow[]>(preview?.cards ?? []);
  const {counts} = useVideoFollowerCounts(cards,userId);
  const [categories, setCategories] = useState<VideoCardCategory[]>(preview?.categories ?? []);
  const [categoryFilter, setCategoryFilter] = useState<"all" | string>("all");
  const [isPlus, setIsPlus] = useState(false);
  const [membershipReady, setMembershipReady] = useState(false);
  const [loading, setLoading] = useState(!preview);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  useEffect(() => {
    if (!mobileMode || !openMenuId) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest("[data-active-media-menu]") === null) setOpenMenuId(null);
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [mobileMode, openMenuId]);
  const [busyAction, setBusyAction] = useState(false);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget>(null);

  async function refresh(ownerId = userId) {
    if (!ownerId) return;
    const [nextCards, nextCategories] = await Promise.all([
      loadMyVideoCards(ownerId),
      loadVideoCardCategories(ownerId),
    ]);
    if (cacheOwner === ownerId) cache.save({cards: nextCards.slice(0,24), categories: nextCategories});
    setCards(nextCards);
    setCategories(nextCategories);
    if (categoryFilter !== "all" && !nextCategories.some((category) => category.id === categoryFilter)) {
      setCategoryFilter("all");
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      if (!visible) return;
      setMembershipReady(false);
      setLoading(!preview && !cache.read());
      setErrorText("");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        if (active) onRequireLogin();
        return;
      }
      const ownerId = authData.user.id;
      if (!active) return;
      setUserId(ownerId);

      if (cacheOwner === ownerId) {
        try {
          const [head, membership] = await Promise.all([personalVideoHead(ownerId,language),supabase.rpc("get_my_membership")]);
          if (!active || !head) return;
          const value = normalizeMembershipRpcResult(membership.data);
          setIsPlus(!membership.error && value?.user_id === ownerId && hasActivePlus(value));
          setMembershipReady(!membership.error && value?.user_id === ownerId);
          setCards(head.cards); setCategories(head.categories); setLoading(false);
          if (head.cards.length === 8) {
            const tail = await loadMyVideoCards(ownerId,8);
            if (active) setCards([...head.cards,...tail.filter(card=>!head.cards.some(row=>row.id===card.id))]);
          }
        } catch (error) { if (active) setErrorText(getVideoCardErrorText(error,english ? "en" : "zh")); }
        finally { if (active) setLoading(false); }
        return;
      }
      const [nextCardsResult, nextCategoriesResult, membershipResult] = await Promise.all([
        loadMyVideoCards(ownerId).then((data) => ({ data, error: null })).catch((error) => ({ data: [], error })),
        loadVideoCardCategories(ownerId).then((data) => ({ data, error: null })).catch((error) => ({ data: [], error })),
        supabase.rpc("get_my_membership"),
      ]);
      if (!active) return;
      if (nextCardsResult.error || nextCategoriesResult.error) {
        setErrorText(getVideoCardErrorText(nextCardsResult.error || nextCategoriesResult.error, english ? "en" : "zh"));
      }
      if (cacheOwner === ownerId && !nextCardsResult.error && !nextCategoriesResult.error) cache.save({cards: nextCardsResult.data.slice(0,24), categories: nextCategoriesResult.data});
      if (!cacheOwner || !nextCardsResult.error) setCards(nextCardsResult.data);
      if (!cacheOwner || !nextCategoriesResult.error) setCategories(nextCategoriesResult.data);
      const membership = normalizeMembershipRpcResult(membershipResult.data);
      setIsPlus(!membershipResult.error && membership?.user_id === ownerId && hasActivePlus(membership));
      setMembershipReady(!membershipResult.error && membership?.user_id === ownerId);
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [english, onRequireLogin, visible]);

  const query = searchQuery.trim().toLocaleLowerCase();
  const filteredCards = useMemo(
    () => cards.filter(card => (categoryFilter === "all" || card.category_id === categoryFilter) && (!query || [card.title, card.description, card.source_credit, card.category?.name].some(value => value?.toLocaleLowerCase().includes(query)))),
    [cards, categoryFilter, query],
  );

  async function addCategory(newCategoryName: string) {
    if (!userId || !newCategoryName.trim() || busyAction) return false;
    const name = newCategoryName.trim();
    if (name.length > 30 || name === "全部" || name.toLowerCase() === "all") {
      setErrorText(english ? "Use a custom category name (1–30 characters); All is reserved." : "分类名称为 1–30 个字，且“全部”为固定分类。");
      return false;
    }
    setBusyAction(true);
    setErrorText("");
    try {
      const { error } = await supabase.from("video_card_categories").insert({
        user_id: userId,
        name,
        sort_order: categories.length,
      });
      if (error) throw error;
      await refresh(userId);
      showToast(english ? "Category added." : "分类已添加。");
      return true;
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function saveCategoryName(categoryId: string, renameValue: string) {
    if (!userId || !renameValue.trim() || busyAction) return false;
    const name = renameValue.trim();
    if (name.length > 30 || name === "全部" || name.toLowerCase() === "all") {
      setErrorText(english ? "Use a custom category name (1–30 characters); All is reserved." : "分类名称为 1–30 个字，且“全部”为固定分类。");
      return false;
    }
    setBusyAction(true);
    setErrorText("");
    try {
      const { error } = await supabase.from("video_card_categories")
        .update({ name })
        .eq("id", categoryId)
        .eq("user_id", userId);
      if (error) throw error;
      await refresh(userId);
      showToast(english ? "Category renamed." : "分类名称已更新。");
      return true;
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
      return false;
    } finally {
      setBusyAction(false);
    }
  }

  async function assignCategory(cardId: string, categoryId: string | null) {
    if (!userId || !isPlus || !membershipReady) return;
    setBusyCardId(cardId);
    setErrorText("");
    try {
      await assignVideoCardCategory(cardId, userId, categoryId);
      await refresh(userId);
      showToast(english ? "Category saved." : "分类已保存。");
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setBusyCardId(null);
      setOpenMenuId(null);
    }
  }

  async function toggleVisibility(card: VideoCardRow) {
    if (!userId || card.user_id !== userId || busyCardId) return;
    setBusyCardId(card.id);
    setErrorText("");
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || data.user?.id !== userId) throw new Error("video_card_not_found_or_forbidden");
      await setVideoCardVisibility(card.id, userId, card.visibility === "public" ? "private" : "public");
      await refresh(userId);
      showToast(english ? "Visibility updated." : "可见范围已更新。");
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setBusyCardId(null);
      setOpenMenuId(null);
    }
  }

  async function confirmDelete() {
    if (!userId || !confirmTarget) return;
    setBusyAction(true);
    setErrorText("");
    try {
      if (confirmTarget.kind === "card") {
        const { error } = await supabase.from("video_cards").delete()
          .eq("id", confirmTarget.id).eq("user_id", userId);
        if (error) throw error;
        showToast(english ? "Media item deleted." : "媒体条目已删除。");
      } else {
        const { error } = await supabase.from("video_card_categories").delete()
          .eq("id", confirmTarget.id).eq("user_id", userId);
        if (error) throw error;
        showToast(english ? "Category deleted; its cards remain in All." : "分类已删除，媒体条目保留在“全部”中。");
        if (categoryFilter === confirmTarget.id) setCategoryFilter("all");
      }
      setConfirmTarget(null);
      await refresh(userId);
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setBusyAction(false);
    }
  }

  const copy = {
    title: english ? "My media library" : "我的媒体库",
    back: english ? "My projects" : "我的项目",
    create: english ? "Add media" : "添加媒体",
    createMediaCard: english ? "Add media card" : "新建媒体卡",
    all: english ? "All" : "全部",
    manage: english ? "Manage categories" : "管理分类",
    hideManage: english ? "Close category management" : "收起分类管理",
    newCategory: english ? "New category" : "新建分类",
    add: english ? "Add" : "添加",
    rename: english ? "Rename" : "改名",
    save: english ? "Save" : "保存",
    cancel: english ? "Cancel" : "取消",
    remove: english ? "Delete" : "删除",
    unclassified: english ? "Unclassified" : "未分类",
    assign: english ? "Category" : "分类",
    edit: english ? "Edit" : "编辑",
    makePublic: english ? "Make public" : "设为公开",
    makePrivate: english ? "Make private" : "设为私密",
    open: english ? "Open video" : "打开视频",
    private: english ? "Private" : "私密",
    public: english ? "Public" : "公开",
    original: english ? "Original" : "原创",
    quoted: english ? "Quoted" : "引用",
    empty: english ? "No media items yet." : "还没有媒体条目",
    emptyFilter: english ? "No cards in this category." : "这个分类下还没有媒体条目。",
    externalOnly: english
      ? "External links only. LifeSpace does not upload, host, download, or play videos inside the app."
      : "仅保存 YouTube／哔哩哔哩外链，不上传、不托管、不下载，也不在站内播放。",
    deleteCardTitle: english ? "Delete this media item?" : "删除这条媒体？",
    deleteCategoryTitle: english ? "Delete this category?" : "删除这个分类？",
    deleteCardMessage: english ? "This cannot be undone." : "删除后无法恢复。",
    deleteCategoryMessage: english ? "The cards will remain and become unclassified." : "删除分类不会删除媒体条目；媒体条目将保留在“全部”中。",
  };

  // A hint can reserve the button but never grants navigation or editing.
  const previewCreate = mobileMode && !membershipReady && plusPreview && !!cacheOwner && (!userId || userId === cacheOwner);
  const createCardContent = <>
              <UiIcon name="plus" size={30} strokeWidth={1.6} />
              <span style={{ fontSize: 15, lineHeight: 1.3, fontWeight: 650 }}>{copy.createMediaCard}</span>
  </>;
  const ContentRoot = embeddedSpace ? "div" : "main";
  return (
    <ContentRoot style={embeddedSpace ? {width: "100%"} : pageStyle}>
      <div className={embeddedSpace ? "ls-sticky-workspace-controls" : undefined} data-ls-sticky-workspace-controls={embeddedSpace || undefined} data-includes-header={embeddedSpace}>
        {spaceControls}
        {showSpaceNavigation && <PersonalSpaceSectionNav active="videos" language={language} videoCount={cards.length} />}
      <FlatCategoryRail createSubmitLabel={nativeApp && !english ? "新增分类" : undefined} createLabel={nativeApp && !english ? "新增分类" : undefined} categories={categories} selected={categoryFilter} language={language}
        onSelect={setCategoryFilter} onCreate={userId ? addCategory : undefined}
        onRename={userId ? saveCategoryName : undefined}
        onDelete={userId ? id => {
          const category = categories.find(c => c.id === id);
          if (category) setConfirmTarget({ kind: "category", id, label: category.name });
        } : undefined} />

      </div>
      <header style={embeddedSpace && (!mobileMode || (!previewCreate && !(membershipReady && isPlus))) ? {display:"none"} : headerStyle}>
        {!embeddedSpace && <div>
          <p style={{ margin: "0 0 6px" }}><Link href="/archive">{copy.back}</Link></p>
          <h1 style={titleStyle}>{copy.title}</h1>
        </div>}
        {previewCreate ? <span aria-disabled="true" role="link" style={createLinkStyle}>{copy.create}</span> : membershipReady && isPlus && (
          mobileMode ? <Link href="/video-cards/new" style={createLinkStyle}>{copy.create}</Link> : null
        )}
      </header>
      {(membershipReady ? !isPlus : freeNotice) && <ResourceAccessNotice media />}


      {errorText ? <p role="alert" style={errorStyle}>{errorText}</p> : null}

      {loading && !mobileMode && mediaSlots !== null && !query && categoryFilter === "all" ? (
        <section aria-busy="true" className="ls-owner-grid">
          {Array.from({ length: mediaSlots }, (_, index) => <div aria-hidden="true" key={index} style={{ minHeight: 130 }} />)}
          <div aria-disabled="true" role="link" style={newCardStyle}>{createCardContent}</div>
        </section>
      ) : loading ? (mobileMode ? <section aria-busy="true" className="app-list-frame" /> : <p role="status">{english ? "Loading…" : "加载中…"}</p>) : (
        <>
        {filteredCards.length === 0 ? <ResourceEmptyState>{query ? (english ? "No matching media items." : "没有匹配的媒体条目。") : cards.length === 0 ? copy.empty : copy.emptyFilter}</ResourceEmptyState> : null}
        {(filteredCards.length > 0 || (!mobileMode && membershipReady && isPlus)) ? (
        <section className="ls-owner-grid">
          {filteredCards.map((card) => {
            const menuItems = openMenuId === card.id ? <>
                      {membershipReady && isPlus ? <>
                      <details><summary style={menuItemStyle}>{copy.assign}</summary>
                      <button type="button" role="menuitemradio" aria-checked={!card.category_id}
                        style={menuItemStyle} onClick={() => void assignCategory(card.id, null)}>{copy.unclassified}</button>
                      {categories.map((category) => (
                        <button key={category.id} type="button" role="menuitemradio"
                          aria-checked={card.category_id === category.id} style={menuItemStyle}
                          onClick={() => void assignCategory(card.id, category.id)}>{category.name}</button>
                      ))}
                      </details><div style={menuDividerStyle} />
                      <Link role="menuitem" href={`/video-cards/${card.id}/edit`} style={menuLinkStyle}>{copy.edit}</Link>
                      </> : null}
                      <button type="button" role="menuitem" style={menuItemStyle} onClick={() => void toggleVisibility(card)}>{card.visibility === "public" ? copy.makePrivate : copy.makePublic}</button>
                      <button type="button" role="menuitem" style={menuDeleteStyle}
                        onClick={() => { setOpenMenuId(null); setConfirmTarget({ kind: "card", id: card.id, label: card.title }); }}>{copy.remove}</button>
            </> : null;
            return (
            <article key={card.id} data-web-media-card="owner" style={{...cardStyle, boxSizing:"border-box", minWidth:0, minHeight:mobileMode && !card.description && !(card.source_type === "quoted" && card.source_credit) ? 0 : 130,
              gridTemplateColumns:"minmax(0,1fr)", gap:mobileMode ? 4 : 2, padding:"6px 10px", alignContent:"space-between"}}>
              <div style={cardMetaStyle}>
                <span style={platformStyle}>{getVideoPlatformLabel(card.video_url, english ? "en" : "zh")}</span>
                <span style={mutedStyle}>{card.visibility === "private" ? copy.private : copy.public}</span>
                <span style={mutedStyle}>{card.source_type === "quoted" ? copy.quoted : copy.original}</span>
                {card.category?.name ? <span style={categoryBadgeStyle}>{card.category.name}</span> : null}
              </div>
              <h2 title={card.title} style={{...cardTitleStyle,
                WebkitLineClamp:card.description || card.source_credit ? 1 : 2}}>{card.title}</h2>
              {card.description ? <p title={card.description} style={{...cardDescriptionStyle,WebkitLineClamp:1,lineHeight:1.25}}>{card.description}</p> : null}
              {card.source_type === "quoted" && card.source_credit ? (
                <p title={card.source_credit} style={{...creditStyle, ...clamp,WebkitLineClamp:1}}>{english ? "Source: " : "引用来源："}{card.source_credit}</p>
              ) : null}
              <div style={cardFooterStyle}>
                <a href={card.video_url} target="_blank" rel="noopener noreferrer" style={openLinkStyle}>
                  {copy.open} <UiIcon name="arrow-right" size={14} />
                </a>
                <span style={mobileMode ? {marginInlineStart:"auto",color:"#71806e",fontSize:13} : undefined}>
                  <CardFollowerCount value={counts?.get(card.id) ?? "—"} label={english ? "Followers" : "关注数"} />
                </span>
                <div data-active-media-menu={openMenuId === card.id || undefined} style={{ position: "relative", zIndex: openMenuId === card.id ? 20 : 1 }}>
                  <button type="button" className={cardActions.trigger} data-app-more={mobileMode || undefined}
                    aria-label={english ? "More actions" : "更多操作"}
                    aria-haspopup="menu" aria-expanded={openMenuId === card.id}
                    disabled={busyCardId === card.id}
                    onClick={() => setOpenMenuId((current) => current === card.id ? null : card.id)}>
                    <UiIcon name="more" size={16} />
                  </button>
                  {mobileMode && openMenuId === card.id ? (
                    <div data-ls-dropdown="media" role="menu" style={mobileMenuStyle}>{menuItems}</div>
                  ) : null}
                  </div>
              </div>
              {!mobileMode && openMenuId === card.id ? (
                <div role="menu" style={desktopMenuStyle}>{menuItems}</div>
              ) : null}
            </article>
            );
          })}
          {!mobileMode && membershipReady && isPlus ? (
            <Link href="/video-cards/new" data-create-media-card="true" aria-label={copy.createMediaCard}
              style={newCardStyle}>
              {createCardContent}
            </Link>
          ) : null}
        </section>
        ) : null}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={confirmTarget?.kind === "card" ? copy.deleteCardTitle : copy.deleteCategoryTitle}
        message={confirmTarget?.kind === "card" ? copy.deleteCardMessage : copy.deleteCategoryMessage}
        confirmText={copy.remove}
        cancelText={copy.cancel}
        danger
        confirmDisabled={busyAction}
        cancelDisabled={busyAction}
        onClose={() => setConfirmTarget(null)}
        onConfirm={confirmDelete}
      />
    </ContentRoot>
  );
}

const pageStyle = { width: "min(100% - 28px, 900px)", margin: "0 auto", padding: "18px 0 80px" } as const;
const headerStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 } as const;
const titleStyle = { margin: 0, fontSize: 24, color: "var(--foreground)" } as const;
const noticeStyle = { margin: "0 0 14px", padding: "10px 12px", borderRadius: 12, background: "var(--surface-muted)", color: "var(--muted)", fontSize: 12, lineHeight: 1.6 } as const;
const mutedStyle = { color: "#52644f", fontSize: 12 } as const;
const categoryRowStyle = { display: "flex", alignItems: "center", flexWrap: "nowrap", whiteSpace: "nowrap", overflowX: "auto", gap: 8, paddingBottom: 5, marginBottom: 14, scrollbarWidth: "none", WebkitOverflowScrolling: "touch" } as const;
const chipStyle = { flex: "0 0 auto", border: "1px solid var(--border)", borderRadius: 999, background: "var(--surface)", color: "var(--muted)", padding: "7px 12px", fontSize: 13 } as const;
const activeChipStyle = { ...chipStyle, borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-strong)", fontWeight: 700 } as const;
const manageButtonStyle = { ...chipStyle, marginLeft: "auto" } as const;
const managerStyle = { display: "grid", gap: 10, padding: 14, marginBottom: 16, border: "1px solid var(--border)", borderRadius: 14, background: "var(--surface)" } as const;
const addCategoryStyle = { display: "flex", gap: 8, flexWrap: "wrap" } as const;
const managerHintStyle = { margin: 0, color: "var(--muted)", fontSize: 12 } as const;
const categoryManagerRowStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 8, borderTop: "1px solid var(--border)", fontSize: 13 } as const;
const managerActionsStyle = { display: "inline-flex", alignItems: "center", gap: 10 } as const;
const cardStyle = { display: "grid", gap: 8, padding: 14, border: "1px solid #d8e1d6", borderRadius: 16, background: "#fff", color: "#253725" } as const;
const cardMetaStyle = { display: "flex", alignItems: "center", whiteSpace:"nowrap", overflow:"hidden", gap: 6 } as const;
const platformStyle = { padding: "4px 8px", borderRadius: 999, background: "var(--surface-muted)", color: "var(--accent-strong)", fontSize: 11, fontWeight: 750 } as const;
const categoryBadgeStyle = { overflow:"hidden", textOverflow:"ellipsis", padding: "4px 8px", borderRadius: 999, background: "var(--surface-muted)", color: "#485546", fontSize: 11 } as const;
const clamp = { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden", overflowWrap: "anywhere" } as const;
const cardTitleStyle = { ...clamp, margin: 0, fontSize: 14, fontWeight: 600, lineHeight: "19px", color: "var(--foreground)" } as const;
const cardDescriptionStyle = { ...clamp, margin: 0, color: "#485546", fontSize: 13, lineHeight: 1.65, whiteSpace: "pre-wrap" as const } as const;
const creditStyle = { margin: 0, color: "#485546", fontSize: 12 } as const;
const cardFooterStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } as const;
const newCardStyle = { ...cardStyle, boxSizing: "border-box", minWidth: 0, minHeight: 130, alignContent: "center", justifyItems: "center", gap: 6, borderStyle: "dashed", borderColor: "#c8d9c3", background: "#fbfdf8", color: "#557451", textDecoration: "none" } as const;
const openLinkStyle = { color: "var(--accent-strong)", fontSize: 13, fontWeight: 700, textDecoration: "none" } as const;
const createLinkStyle = { ...openLinkStyle, padding: "8px 12px", border: "1px solid #b8cbb7", borderRadius: 18, background: "#f4f8f1", marginRight: "auto" } as const;
const mobileMenuStyle = { position: "absolute" as const, top: "calc(100% + 4px)", right: 0, zIndex: 30, width: "min(190px, calc(100vw - 48px))", display: "grid", gap: 2, padding: 8, border: "1px solid var(--border)", borderRadius: 12, background: "#fff", color:"#253725", boxSizing:"border-box", boxShadow: "0 8px 22px #0002" } as const;

const menuItemStyle = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "var(--foreground)", textAlign: "left" as const, fontSize: 13 } as const;
const desktopMenuStyle = { position: "relative" as const, justifySelf: "end", width:"min(100%,190px)",display:"grid",gap:2,padding:8,border:"1px solid var(--border)",borderRadius:12,background:"#fff",boxSizing:"border-box" } as const;
const menuDividerStyle = { height: 1, margin: "4px 0", background: "var(--border)" } as const;
const menuLinkStyle = { padding: "8px", color: "var(--foreground)", fontSize: 13, textDecoration: "none" } as const;
const menuDeleteStyle = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "var(--danger)", textAlign: "left" as const, fontSize: 13 } as const;
const errorStyle = { color: "var(--danger)", fontSize: 13 } as const;
