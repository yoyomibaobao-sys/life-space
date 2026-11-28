"use client";

import Link from "@/components/navigation/InternalLink";
import PersonalSpaceSectionNav from "@/components/archive-ui/PersonalSpaceSectionNav";
import { useEffect, useMemo, useState } from "react";

import ConfirmDialog from "@/components/ConfirmDialog";
import { showToast } from "@/components/Toast";
import {
  assignVideoCardCategory,
  getVideoCardErrorText,
  getVideoPlatformLabel,
  loadMyVideoCards,
  loadVideoCardCategories,
  type VideoCardCategory,
  type VideoCardRow,
} from "@/lib/video-cards";
import { hasActivePlus, normalizeMembershipRpcResult } from "@/lib/membership";
import { supabase } from "@/lib/supabase";

import { useLanguage } from "@/lib/i18n/useLanguage";
import UiIcon from "@/components/ui/UiIcon";

type ConfirmTarget =
  | { kind: "card"; id: string; label: string }
  | { kind: "category"; id: string; label: string }
  | null;

export default function MyVideoCardsContent({ onRequireLogin, showSpaceNavigation = false }: { onRequireLogin: () => void; showSpaceNavigation?: boolean }) {
  const { language } = useLanguage();
  const english = language === "en";
  const [userId, setUserId] = useState<string | null>(null);
  const [cards, setCards] = useState<VideoCardRow[]>([]);
  const [categories, setCategories] = useState<VideoCardCategory[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<"all" | string>("all");
  const [isPlus, setIsPlus] = useState(false);
  const [membershipReady, setMembershipReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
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
    setCards(nextCards);
    setCategories(nextCategories);
    if (categoryFilter !== "all" && !nextCategories.some((category) => category.id === categoryFilter)) {
      setCategoryFilter("all");
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorText("");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        if (active) onRequireLogin();
        return;
      }
      const ownerId = authData.user.id;
      if (!active) return;
      setUserId(ownerId);

      const [nextCardsResult, nextCategoriesResult, membershipResult] = await Promise.all([
        loadMyVideoCards(ownerId).then((data) => ({ data, error: null })).catch((error) => ({ data: [], error })),
        loadVideoCardCategories(ownerId).then((data) => ({ data, error: null })).catch((error) => ({ data: [], error })),
        supabase.rpc("get_my_membership"),
      ]);
      if (!active) return;
      if (nextCardsResult.error || nextCategoriesResult.error) {
        setErrorText(getVideoCardErrorText(nextCardsResult.error || nextCategoriesResult.error, english ? "en" : "zh"));
      }
      setCards(nextCardsResult.data);
      setCategories(nextCategoriesResult.data);
      const membership = normalizeMembershipRpcResult(membershipResult.data);
      setIsPlus(!membershipResult.error && hasActivePlus(membership));
      setMembershipReady(!membershipResult.error && Boolean(membership));
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [english, onRequireLogin]);

  const filteredCards = useMemo(
    () => categoryFilter === "all" ? cards : cards.filter((card) => card.category_id === categoryFilter),
    [cards, categoryFilter],
  );

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || !newCategoryName.trim()) return;
    const name = newCategoryName.trim();
    if (name.length > 30 || name === "全部" || name.toLowerCase() === "all") {
      setErrorText(english ? "Use a custom category name (1–30 characters); All is reserved." : "分类名称为 1–30 个字，且“全部”为固定分类。");
      return;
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
      setNewCategoryName("");
      await refresh(userId);
      showToast(english ? "Category added." : "分类已添加。");
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setBusyAction(false);
    }
  }

  async function saveCategoryName(categoryId: string) {
    if (!userId || !renameValue.trim()) return;
    const name = renameValue.trim();
    if (name.length > 30 || name === "全部" || name.toLowerCase() === "all") {
      setErrorText(english ? "Use a custom category name (1–30 characters); All is reserved." : "分类名称为 1–30 个字，且“全部”为固定分类。");
      return;
    }
    setBusyAction(true);
    setErrorText("");
    try {
      const { error } = await supabase.from("video_card_categories")
        .update({ name })
        .eq("id", categoryId)
        .eq("user_id", userId);
      if (error) throw error;
      setRenamingCategoryId(null);
      setRenameValue("");
      await refresh(userId);
      showToast(english ? "Category renamed." : "分类名称已更新。");
    } catch (error) {
      setErrorText(getVideoCardErrorText(error, english ? "en" : "zh"));
    } finally {
      setBusyAction(false);
    }
  }

  async function assignCategory(cardId: string, categoryId: string | null) {
    if (!userId) return;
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

  async function confirmDelete() {
    if (!userId || !confirmTarget) return;
    setBusyAction(true);
    setErrorText("");
    try {
      if (confirmTarget.kind === "card") {
        const { error } = await supabase.from("video_cards").delete()
          .eq("id", confirmTarget.id).eq("user_id", userId);
        if (error) throw error;
        showToast(english ? "Video card deleted." : "视频卡已删除。");
      } else {
        const { error } = await supabase.from("video_card_categories").delete()
          .eq("id", confirmTarget.id).eq("user_id", userId);
        if (error) throw error;
        showToast(english ? "Category deleted; its cards remain in All." : "分类已删除，视频卡保留在“全部”中。");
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
    title: english ? "My video cards" : "我的视频卡",
    back: english ? "My projects" : "我的项目",
    create: english ? "New video card" : "新建视频卡",
    plusOnly: english ? "Only Plus members can create video cards." : "视频卡仅限 Plus 会员创建。",
    upgrade: english ? "View Plus" : "查看 Plus 会员",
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
    open: english ? "Open video" : "打开视频",
    private: english ? "Private" : "私密",
    public: english ? "Public" : "公开",
    original: english ? "Original" : "原创",
    quoted: english ? "Quoted" : "引用",
    empty: english ? "No video cards yet." : "还没有视频卡。",
    emptyFilter: english ? "No cards in this category." : "这个分类下还没有视频卡。",
    externalOnly: english
      ? "External links only. LifeSpace does not upload, host, download, or play videos inside the app."
      : "仅保存 YouTube／哔哩哔哩外链，不上传、不托管、不下载，也不在站内播放。",
    deleteCardTitle: english ? "Delete this video card?" : "删除这张视频卡？",
    deleteCategoryTitle: english ? "Delete this category?" : "删除这个分类？",
    deleteCardMessage: english ? "This cannot be undone." : "删除后无法恢复。",
    deleteCategoryMessage: english ? "The cards will remain and become unclassified." : "分类会被删除，视频卡不会删除，将保留在“全部”中。",
  };

  if (loading) return <main style={pageStyle}><p>{english ? "Loading…" : "加载中…"}</p></main>;

  return (
    <main style={pageStyle}>
      <header style={headerStyle}>
        <div>
          <p style={{ margin: "0 0 6px" }}><Link href="/archive">{copy.back}</Link></p>
          <h1 style={titleStyle}>{copy.title}</h1>
        </div>
        {isPlus ? (
          <Link href="/video-cards/new" className="primary-button">{copy.create}</Link>
        ) : (
          <Link href="/membership" className="secondary-button">{copy.upgrade}</Link>
        )}
      </header>
      {showSpaceNavigation && <PersonalSpaceSectionNav active="videos" language={language} videoCount={cards.length} />}

      <p style={noticeStyle}>{copy.externalOnly}</p>
      {!isPlus && membershipReady ? <p style={mutedStyle}>{copy.plusOnly}</p> : null}

      <nav style={categoryRowStyle} aria-label={english ? "Video card categories" : "视频卡分类"}>
        <button type="button" style={categoryFilter === "all" ? activeChipStyle : chipStyle}
          aria-pressed={categoryFilter === "all"} onClick={() => setCategoryFilter("all")}>{copy.all}</button>
        {categories.map((category) => (
          <button key={category.id} type="button"
            style={categoryFilter === category.id ? activeChipStyle : chipStyle}
            aria-pressed={categoryFilter === category.id}
            onClick={() => setCategoryFilter(category.id)}>{category.name}</button>
        ))}
        <button type="button" style={manageButtonStyle}
          aria-expanded={categoryManagerOpen}
          onClick={() => setCategoryManagerOpen((open) => !open)}>
          {categoryManagerOpen ? copy.hideManage : copy.manage}
        </button>
      </nav>

      {categoryManagerOpen ? (
        <section style={managerStyle}>
          <form onSubmit={addCategory} style={addCategoryStyle}>
            <input value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)}
              maxLength={30} placeholder={copy.newCategory} aria-label={copy.newCategory} />
            <button className="secondary-button" type="submit" disabled={busyAction || !newCategoryName.trim()}>{copy.add}</button>
          </form>
          <p style={managerHintStyle}>{english
            ? "All is fixed. Custom categories are flat; deleting one never deletes its video cards."
            : "“全部”为固定分类。自定义分类为平级；删除分类不会删除视频卡。"}
          </p>
          {categories.map((category) => (
            <div key={category.id} style={categoryManagerRowStyle}>
              {renamingCategoryId === category.id ? (
                <>
                  <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)}
                    maxLength={30} aria-label={copy.rename} />
                  <button type="button" className="secondary-button" disabled={busyAction || !renameValue.trim()}
                    onClick={() => void saveCategoryName(category.id)}>{copy.save}</button>
                  <button type="button" className="text-button"
                    onClick={() => { setRenamingCategoryId(null); setRenameValue(""); }}>{copy.cancel}</button>
                </>
              ) : (
                <>
                  <span>{category.name}</span>
                  <span style={managerActionsStyle}>
                    <button type="button" className="text-button"
                      onClick={() => { setRenamingCategoryId(category.id); setRenameValue(category.name); }}>{copy.rename}</button>
                    <button type="button" className="text-button danger-text"
                      onClick={() => setConfirmTarget({ kind: "category", id: category.id, label: category.name })}>{copy.remove}</button>
                  </span>
                </>
              )}
            </div>
          ))}
        </section>
      ) : null}

      {errorText ? <p role="alert" style={errorStyle}>{errorText}</p> : null}

      {filteredCards.length === 0 ? (
        <section style={emptyStyle}>{cards.length === 0 ? copy.empty : copy.emptyFilter}</section>
      ) : (
        <section style={cardsStyle}>
          {filteredCards.map((card) => (
            <article key={card.id} style={cardStyle}>
              <div style={cardMetaStyle}>
                <span style={platformStyle}>{getVideoPlatformLabel(card.video_url, english ? "en" : "zh")}</span>
                <span style={mutedStyle}>{card.visibility === "private" ? copy.private : copy.public}</span>
                <span style={mutedStyle}>{card.source_type === "quoted" ? copy.quoted : copy.original}</span>
                {card.category?.name ? <span style={categoryBadgeStyle}>{card.category.name}</span> : null}
              </div>
              <h2 style={cardTitleStyle}>{card.title}</h2>
              {card.description ? <p style={cardDescriptionStyle}>{card.description}</p> : null}
              {card.source_type === "quoted" && card.source_credit ? (
                <p style={creditStyle}>{english ? "Source: " : "引用来源："}{card.source_credit}</p>
              ) : null}
              <div style={cardFooterStyle}>
                <a href={card.video_url} target="_blank" rel="noopener noreferrer" style={openLinkStyle}>
                  {copy.open} <UiIcon name="arrow-right" size={14} />
                </a>
                <div style={{ position: "relative" }}>
                  <button type="button" className="secondary-button" aria-label={english ? "More actions" : "更多操作"}
                    aria-haspopup="menu" aria-expanded={openMenuId === card.id}
                    disabled={busyCardId === card.id}
                    onClick={() => setOpenMenuId((current) => current === card.id ? null : card.id)}><UiIcon name="more" size={18} /></button>
                  {openMenuId === card.id ? (
                    <div role="menu" style={menuStyle}>
                      <p style={menuHeadingStyle}>{copy.assign}</p>
                      <button type="button" role="menuitemradio" aria-checked={!card.category_id}
                        style={menuItemStyle} onClick={() => void assignCategory(card.id, null)}>{copy.unclassified}</button>
                      {categories.map((category) => (
                        <button key={category.id} type="button" role="menuitemradio"
                          aria-checked={card.category_id === category.id} style={menuItemStyle}
                          onClick={() => void assignCategory(card.id, category.id)}>{category.name}</button>
                      ))}
                      <div style={menuDividerStyle} />
                      <Link role="menuitem" href={`/video-cards/${card.id}/edit`} style={menuLinkStyle}>{copy.edit}</Link>
                      <button type="button" role="menuitem" style={menuDeleteStyle}
                        onClick={() => { setOpenMenuId(null); setConfirmTarget({ kind: "card", id: card.id, label: card.title }); }}>{copy.remove}</button>
                    </div>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </section>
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
    </main>
  );
}

const pageStyle = { width: "min(100% - 28px, 900px)", margin: "0 auto", padding: "18px 0 80px" } as const;
const headerStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 } as const;
const titleStyle = { margin: 0, fontSize: 24, color: "var(--foreground)" } as const;
const noticeStyle = { margin: "0 0 14px", padding: "10px 12px", borderRadius: 12, background: "var(--surface-muted)", color: "var(--muted)", fontSize: 12, lineHeight: 1.6 } as const;
const mutedStyle = { color: "var(--muted)", fontSize: 12 } as const;
const categoryRowStyle = { display: "flex", alignItems: "center", flexWrap: "nowrap", whiteSpace: "nowrap", overflowX: "auto", gap: 8, paddingBottom: 5, marginBottom: 14, scrollbarWidth: "none", WebkitOverflowScrolling: "touch" } as const;
const chipStyle = { flex: "0 0 auto", border: "1px solid var(--border)", borderRadius: 999, background: "var(--surface)", color: "var(--muted)", padding: "7px 12px", fontSize: 13 } as const;
const activeChipStyle = { ...chipStyle, borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-strong)", fontWeight: 700 } as const;
const manageButtonStyle = { ...chipStyle, marginLeft: "auto" } as const;
const managerStyle = { display: "grid", gap: 10, padding: 14, marginBottom: 16, border: "1px solid var(--border)", borderRadius: 14, background: "var(--surface)" } as const;
const addCategoryStyle = { display: "flex", gap: 8, flexWrap: "wrap" } as const;
const managerHintStyle = { margin: 0, color: "var(--muted)", fontSize: 12 } as const;
const categoryManagerRowStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 8, borderTop: "1px solid var(--border)", fontSize: 13 } as const;
const managerActionsStyle = { display: "inline-flex", alignItems: "center", gap: 10 } as const;
const cardsStyle = { display: "grid", gap: 12 } as const;
const cardStyle = { display: "grid", gap: 10, padding: 16, border: "1px solid var(--border)", borderRadius: 16, background: "var(--surface)" } as const;
const cardMetaStyle = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } as const;
const platformStyle = { padding: "4px 8px", borderRadius: 999, background: "var(--surface-muted)", color: "var(--accent-strong)", fontSize: 11, fontWeight: 750 } as const;
const categoryBadgeStyle = { padding: "4px 8px", borderRadius: 999, background: "var(--surface-muted)", color: "var(--muted)", fontSize: 11 } as const;
const cardTitleStyle = { margin: 0, fontSize: 17, lineHeight: 1.45, color: "var(--foreground)" } as const;
const cardDescriptionStyle = { margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.65, whiteSpace: "pre-wrap" as const } as const;
const creditStyle = { margin: 0, color: "var(--muted)", fontSize: 12 } as const;
const cardFooterStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } as const;
const openLinkStyle = { color: "var(--accent-strong)", fontSize: 13, fontWeight: 700, textDecoration: "none" } as const;
const menuStyle = { position: "absolute" as const, zIndex: 20, right: 0, bottom: "calc(100% + 6px)", width: 190, display: "grid", gap: 2, padding: 8, border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)", boxShadow: "0 8px 24px rgba(0,0,0,.12)" } as const;
const menuHeadingStyle = { margin: "2px 8px 5px", color: "var(--muted)", fontSize: 11, fontWeight: 700 } as const;
const menuItemStyle = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "var(--foreground)", textAlign: "left" as const, fontSize: 13 } as const;
const menuDividerStyle = { height: 1, margin: "4px 0", background: "var(--border)" } as const;
const menuLinkStyle = { padding: "8px", color: "var(--foreground)", fontSize: 13, textDecoration: "none" } as const;
const menuDeleteStyle = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "var(--danger)", textAlign: "left" as const, fontSize: 13 } as const;
const emptyStyle = { padding: "38px 16px", border: "1px solid var(--border)", borderRadius: 16, background: "var(--surface)", color: "var(--muted)", textAlign: "center" as const } as const;
const errorStyle = { color: "var(--danger)", fontSize: 13 } as const;
