"use client";

import { Capacitor } from "@capacitor/core";
import { useEffect, useState, type ReactNode } from "react";
import FlatCategoryRail from "@/components/archive-ui/FlatCategoryRail";
import ConfirmDialog from "@/components/ConfirmDialog";
import CardActions from "@/components/experience-card/CardActions";
import { showToast } from "@/components/Toast";
import {
  createFollowedContentCategory,
  deleteFollowedContentCategory,
  renameFollowedContentCategory,
  type FollowedContentCategory,
  type FollowedContentCategoryScope,
} from "@/lib/followed-content-categories";

export function FollowedCategoryControls({
  userId,
  scope,
  categories,
  selectedCategoryId,
  language,
  onSelectCategory,
  onCategoriesChange,
  web = false,
  trailingSlot,
}: {
  userId: string | null;
  scope: FollowedContentCategoryScope;
  categories: FollowedContentCategory[];
  selectedCategoryId: string;
  language: string;
  onSelectCategory: (categoryId: string) => void;
  onCategoriesChange: (categories: FollowedContentCategory[]) => void;
  web?: boolean;
  trailingSlot?: ReactNode;
}) {
  const english = language === "en";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<FollowedContentCategory | null>(null);
  const [nativeApp, setNativeApp] = useState(false);
  useEffect(() => { setNativeApp(Capacitor.isNativePlatform()); }, []);

  const copy = {
    all: english ? "All" : "全部",
    manage: english ? "Manage categories" : "管理分类",
    close: english ? "Close category management" : "收起分类管理",
    newCategory: english ? "New category" : "新建分类",
    add: english ? "Add" : "添加",
    rename: english ? "Rename" : "改名",
    save: english ? "Save" : "保存",
    cancel: english ? "Cancel" : "取消",
    remove: english ? "Delete" : "删除",
    deleteTitle: english ? "Delete this category?" : "删除这个分类？",
    deleteMessage: english
      ? "The followed items and their follow status will remain. Items in this category return to All."
      : "只删除分类，不删除内容，也不取消关注；原内容会保留在“全部”中。",
    fixedAll: english
      ? "All is fixed. Categories are independent for this list and this account."
      : "“全部”为固定分类。此列表的分类独立保存，不影响其他列表或账号。",
    invalid: english ? "Use 1–30 characters; All is reserved." : "分类名称为 1–30 个字符，“全部”为保留分类。",
    failed: english ? "Category change failed. Please retry." : "分类修改失败，请重试。",
  };

  async function addCategory(newName: string) {
    if (!userId || busy) return false;
    const normalizedName = newName.trim();
    if (!normalizedName || normalizedName.length > 30 || normalizedName === "全部" || normalizedName.toLocaleLowerCase() === "all") {
      setError(copy.invalid);
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const created = await createFollowedContentCategory(
        userId,
        scope,
        newName,
        categories.length ? Math.max(...categories.map((item) => item.sort_order)) + 1 : 0,
      );
      onCategoriesChange([...categories, created].sort((a, b) => a.sort_order - b.sort_order));
      return true;
    } catch {
      setError(newName.trim() ? copy.failed : copy.invalid);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(category: FollowedContentCategory, renameValue: string) {
    if (!userId || busy) return false;
    const normalizedName = renameValue.trim();
    if (!normalizedName || normalizedName.length > 30 || normalizedName === "全部" || normalizedName.toLocaleLowerCase() === "all") {
      setError(copy.invalid);
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const name = await renameFollowedContentCategory(userId, scope, category.id, renameValue);
      onCategoriesChange(categories.map((item) => item.id === category.id ? { ...item, name } : item));
      return true;
    } catch {
      setError(copy.failed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!userId || !deleteTarget || busy) return;
    const target = deleteTarget;
    setBusy(true);
    setError("");
    try {
      await deleteFollowedContentCategory(userId, scope, target.id);
      onCategoriesChange(categories.filter((item) => item.id !== target.id));
      if (selectedCategoryId === target.id) onSelectCategory("all");
      setDeleteTarget(null);
    } catch {
      setError(copy.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div data-no-card-nav="true" data-web-follow-category-controls={web ? "true" : undefined} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
        <FlatCategoryRail categories={categories} selected={selectedCategoryId} language={language} webTypography={web} createLabel={nativeApp ? (english ? copy.newCategory : "新增分类") : web ? copy.newCategory : undefined} createSubmitLabel={nativeApp && !english ? "新增分类" : undefined}
          hideAllLabel={false} trailingSlot={trailingSlot}
          onSelect={onSelectCategory} onCreate={userId ? addCategory : undefined}
          onRename={userId ? async (id, name) => {
            const category = categories.find(c => c.id === id);
            return category ? saveRename(category, name) : false;
          } : undefined}
          onDelete={userId ? id => setDeleteTarget(categories.find(c => c.id === id) || null) : undefined} />
      </div>
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      <ConfirmDialog open={Boolean(deleteTarget)} title={copy.deleteTitle} message={copy.deleteMessage}
        confirmText={copy.remove} cancelText={copy.cancel} danger confirmDisabled={busy} cancelDisabled={busy}
        onClose={() => setDeleteTarget(null)} onConfirm={confirmDelete} />
    </>
  );
}

export function FollowedCategoryAssignmentMenu({
  categories,
  selectedCategoryId,
  language,
  onAssign,
  extra,
  web = false,
}: {
  categories: FollowedContentCategory[];
  selectedCategoryId: string | null;
  language: string;
  onAssign: (categoryId: string | null) => Promise<void>;
  extra?: React.ReactNode;
  web?: boolean;
}) {
  const english = language === "en";
  const [busy, setBusy] = useState(false);

  async function choose(categoryId: string | null) {
    if (busy) return;
    setBusy(true);
    try {
      await onAssign(categoryId);
    } catch {
      showToast(english ? "Category assignment failed." : "分类保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CardActions label={english ? "Assign category" : "归入分类"} panelClassName="categoryAssignment">
      {extra}
      <span data-web-category-menu-heading style={menuHeadingStyle}>{english ? "Category" : "归入分类"}</span>
      <div role="radiogroup" aria-label={english ? "Category" : "归入分类"} style={{display:"grid",gap:web ? 2 : 3}}>
        <button type="button" role="radio" aria-checked={!selectedCategoryId} disabled={busy}
          style={compactMenuItemStyle} onClick={() => void choose(null)}>{english ? "Unclassified" : "未分类"}</button>
        {categories.map(category => (
          <button key={category.id} type="button" role="radio" aria-checked={category.id === selectedCategoryId}
            disabled={busy} style={compactMenuItemStyle} onClick={() => void choose(category.id)}>{category.name}</button>
        ))}
      </div>
    </CardActions>
  );
}

const railStyle: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, overflowX: "auto", flexWrap: "nowrap", whiteSpace: "nowrap", paddingBottom: 5, margin: "12px 0 14px", WebkitOverflowScrolling: "touch" };
const chipStyle: React.CSSProperties = { flex: "0 0 auto", border: "1px solid #dfe8d8", borderRadius: 999, background: "#f7faf5", color: "#495748", padding: "7px 12px", fontSize: 13, cursor: "pointer" };
const activeChipStyle: React.CSSProperties = { ...chipStyle, borderColor: "#4f8f46", background: "#4f8f46", color: "#fff", fontWeight: 700 };
const manageButtonStyle: React.CSSProperties = { ...chipStyle, marginLeft: "auto" };
const managerStyle: React.CSSProperties = { display: "grid", gap: 10, padding: 14, marginBottom: 14, border: "1px solid #e3eadf", borderRadius: 14, background: "#fff" };
const addRowStyle: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };
const hintStyle: React.CSSProperties = { margin: 0, color: "#71806e", fontSize: 12, lineHeight: 1.5 };
const categoryRowStyle: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 8, borderTop: "1px solid #edf1ea", fontSize: 13 };
const managerActionsStyle: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 10 };
const errorStyle: React.CSSProperties = { margin: 0, color: "#a63d32", fontSize: 12 };
const menuHeadingStyle: React.CSSProperties = { margin: "2px 8px 5px", color: "#71806e", fontSize: 11, fontWeight: 700 };
const menuItemStyle: React.CSSProperties = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "#2e392d", textAlign: "left", fontSize: 13, cursor: "pointer" };
const compactMenuItemStyle: React.CSSProperties = { ...menuItemStyle, minHeight: 38, padding: "6px 8px", lineHeight: 1.3 };
