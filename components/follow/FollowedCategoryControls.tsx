"use client";

import { useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import UiIcon from "@/components/ui/UiIcon";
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
}: {
  userId: string | null;
  scope: FollowedContentCategoryScope;
  categories: FollowedContentCategory[];
  selectedCategoryId: string;
  language: string;
  onSelectCategory: (categoryId: string) => void;
  onCategoriesChange: (categories: FollowedContentCategory[]) => void;
}) {
  const english = language === "en";
  const [managerOpen, setManagerOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<FollowedContentCategory | null>(null);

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

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || busy) return;
    const normalizedName = newName.trim();
    if (!normalizedName || normalizedName.length > 30 || normalizedName === "全部" || normalizedName.toLocaleLowerCase() === "all") {
      setError(copy.invalid);
      return;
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
      setNewName("");
    } catch {
      setError(newName.trim() ? copy.failed : copy.invalid);
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(category: FollowedContentCategory) {
    if (!userId || busy) return;
    const normalizedName = renameValue.trim();
    if (!normalizedName || normalizedName.length > 30 || normalizedName === "全部" || normalizedName.toLocaleLowerCase() === "all") {
      setError(copy.invalid);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const name = await renameFollowedContentCategory(userId, scope, category.id, renameValue);
      onCategoriesChange(categories.map((item) => item.id === category.id ? { ...item, name } : item));
      setRenamingId(null);
      setRenameValue("");
    } catch {
      setError(copy.failed);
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
      <nav style={railStyle} aria-label={english ? "Followed content categories" : "关注内容分类"}>
        <button type="button" style={selectedCategoryId === "all" ? activeChipStyle : chipStyle}
          aria-pressed={selectedCategoryId === "all"} onClick={() => onSelectCategory("all")}>{copy.all}</button>
        {categories.map((category) => (
          <button key={category.id} type="button"
            style={selectedCategoryId === category.id ? activeChipStyle : chipStyle}
            aria-pressed={selectedCategoryId === category.id}
            onClick={() => onSelectCategory(category.id)}>{category.name}</button>
        ))}
        <button type="button" style={manageButtonStyle} disabled={!userId}
          aria-expanded={managerOpen} onClick={() => setManagerOpen((open) => !open)}>
          {managerOpen ? copy.close : copy.manage}
        </button>
      </nav>

      {managerOpen ? (
        <section style={managerStyle}>
          <form onSubmit={(event) => void addCategory(event)} style={addRowStyle}>
            <input value={newName} onChange={(event) => setNewName(event.target.value)}
              maxLength={30} placeholder={copy.newCategory} aria-label={copy.newCategory} />
            <button type="submit" className="secondary-button" disabled={busy || !newName.trim()}>{copy.add}</button>
          </form>
          <p style={hintStyle}>{copy.fixedAll}</p>
          {categories.map((category) => (
            <div key={category.id} style={categoryRowStyle}>
              {renamingId === category.id ? (
                <>
                  <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)}
                    maxLength={30} aria-label={copy.rename} />
                  <button type="button" className="secondary-button" disabled={busy || !renameValue.trim()}
                    onClick={() => void saveRename(category)}>{copy.save}</button>
                  <button type="button" className="text-button"
                    onClick={() => { setRenamingId(null); setRenameValue(""); }}>{copy.cancel}</button>
                </>
              ) : (
                <>
                  <span>{category.name}</span>
                  <span style={managerActionsStyle}>
                    <button type="button" className="text-button"
                      onClick={() => { setRenamingId(category.id); setRenameValue(category.name); }}>{copy.rename}</button>
                    <button type="button" className="text-button danger-text"
                      onClick={() => setDeleteTarget(category)}>{copy.remove}</button>
                  </span>
                </>
              )}
            </div>
          ))}
          {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
        </section>
      ) : null}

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
}: {
  categories: FollowedContentCategory[];
  selectedCategoryId: string | null;
  language: string;
  onAssign: (categoryId: string | null) => Promise<void>;
}) {
  const english = language === "en";
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function choose(categoryId: string | null) {
    if (busy) return;
    setBusy(true);
    try {
      await onAssign(categoryId);
      setOpen(false);
    } catch {
      showToast(english ? "Category assignment failed." : "分类保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={menuRootStyle} data-no-card-nav="true">
      <button type="button" aria-label={english ? "Assign category" : "归入分类"}
        title={english ? "Assign category" : "归入分类"} aria-haspopup="menu" aria-expanded={open}
        disabled={busy} style={menuTriggerStyle}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen((value) => !value); }}><UiIcon name="more" size={18} /></button>
      {open ? (
        <span role="menu" style={menuStyle} onClick={(event) => event.stopPropagation()}>
          <span style={menuHeadingStyle}>{english ? "Category" : "归入分类"}</span>
          <button type="button" role="menuitemradio" aria-checked={!selectedCategoryId}
            disabled={busy} style={menuItemStyle} onClick={() => void choose(null)}>{english ? "Unclassified" : "未分类"}</button>
          {categories.map((category) => (
            <button key={category.id} type="button" role="menuitemradio"
              aria-checked={selectedCategoryId === category.id} disabled={busy} style={menuItemStyle}
              onClick={() => void choose(category.id)}>{category.name}</button>
          ))}
        </span>
      ) : null}
    </span>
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
const menuRootStyle: React.CSSProperties = { position: "relative", display: "inline-flex", alignItems: "center" };
const menuTriggerStyle: React.CSSProperties = { border: "1px solid #dfe8d8", borderRadius: 9, background: "#fff", color: "#495748", padding: "4px 9px", fontSize: 18, lineHeight: 1, cursor: "pointer" };
const menuStyle: React.CSSProperties = { position: "absolute", zIndex: 30, right: 0, bottom: "calc(100% + 6px)", width: 190, display: "grid", gap: 2, padding: 8, border: "1px solid #dfe8d8", borderRadius: 12, background: "#fff", boxShadow: "0 8px 24px rgba(0,0,0,.12)" };
const menuHeadingStyle: React.CSSProperties = { margin: "2px 8px 5px", color: "#71806e", fontSize: 11, fontWeight: 700 };
const menuItemStyle: React.CSSProperties = { padding: "8px", border: 0, borderRadius: 7, background: "transparent", color: "#2e392d", textAlign: "left", fontSize: 13, cursor: "pointer" };
