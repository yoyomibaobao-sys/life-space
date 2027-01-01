"use client";

import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import type { Language } from "@/lib/i18n";
import { formatPlantingRegion, normalizePlantingRegionForWrite, type PlantingRegion } from "@/lib/planting-region";
import InlineAttributeEditor from "./InlineAttributeEditor";
import PlantingRegionField from "./PlantingRegionField";

export default function PlantingRegionEditor({
  value,
  onSave,
  canEdit,
  language,
  required = true,
  layout = "card",
  onEditingChange,
}: {
  value?: PlantingRegion | null;
  onSave?: (region: PlantingRegion | null) => Promise<void>;
  canEdit: boolean;
  language: Language;
  required?: boolean;
  layout?: "card" | "attribute";
  onEditingChange?: (editing: boolean) => void;
}) {
  const en = language === "en";
  const [draft, setDraft] = useState<PlantingRegion | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    onEditingChange?.(editing && canEdit);
    return () => onEditingChange?.(false);
  }, [editing, canEdit, onEditingChange]);
  const unset = en ? "Not filled in" : "未填写";
  const editablePlaceholder = !required ? (en ? "Optional" : "选填") : layout === "attribute" ? (en ? "Required · tap to fill" : "必填 · 点击填写") : unset;
  const display = formatPlantingRegion(value, language) || (canEdit && onSave ? editablePlaceholder : unset);

  async function save() {
    const normalized = normalizePlantingRegionForWrite(draft);
    if (!normalized && (required || draft?.country_code)) { setError(en ? "Choose a country, state/province and city." : "请选择国家／地区、省／州和城市。"); return; }
    if (!onSave || busy) return;
    setBusy(true);
    setError("");
    try { await onSave(normalized); setEditing(false); }
    catch { setError(en ? "Could not save. Your changes are still here." : "保存失败，填写内容已保留，请重试。"); }
    finally { setBusy(false); }
  }

  function beginEdit() {
    if (!canEdit || !onSave) return;
    setDraft(value || null);
    setError("");
    setEditing(true);
  }

  if (layout === "attribute" && editing && canEdit) {
    return (
      <InlineAttributeEditor
        original={<span style={attributeValueStyle}>{display}</span>}
        busy={busy} saving={en ? "Saving…" : "保存中…"} error={error}
        confirm={en ? "Confirm" : "确认"} cancel={en ? "Cancel" : "取消"}
        onConfirm={() => void save()} onCancel={() => { setEditing(false); setError(""); }}
      >
        <PlantingRegionField value={draft} onChange={next => { setDraft(next); setError(""); }}
          language={language} disabled={busy} required={required} hideLegend inline />
      </InlineAttributeEditor>
    );
  }

  const editor = editing && canEdit ? (
    <>
      <PlantingRegionField value={draft} onChange={setDraft} language={language} disabled={busy} required={required} />
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
        <button type="button" disabled={busy} onClick={() => { setEditing(false); setError(""); }} style={buttonStyle}>{en ? "Cancel" : "取消"}</button>
        <button type="button" disabled={busy} onClick={() => void save()} style={{ ...buttonStyle, background: "#527c46", color: "#fff" }}>{busy ? (en ? "Saving…" : "保存中…") : (en ? "Save" : "保存")}</button>
      </div>
      {error ? <p role="alert" style={{ color: "#9a492f", fontSize: 13 }}>{error}</p> : null}
    </>
  ) : layout === "attribute" ? (
    <span
      role={canEdit && onSave ? "button" : undefined}
      tabIndex={canEdit && onSave ? 0 : undefined}
      onClick={beginEdit}
      onKeyDown={(event) => {
        if (!canEdit || !onSave) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          beginEdit();
        }
      }}
      style={{
        ...attributeValueStyle,
        cursor: canEdit && onSave ? "pointer" : "default",
      }}
    >
      {display}
    </span>
  ) : (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, fontSize: 14, lineHeight: 1.6 }}>
      <span style={{ color: "#73816d" }}>{en ? "Planting region" : "种植地区"}</span>
      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{display}</span>
      {canEdit && onSave ? <button type="button" style={buttonStyle} onClick={beginEdit}>{en ? "Edit" : "修改"}</button> : null}
    </div>
  );

  if (layout === "attribute") {
    return <div style={{ minWidth: 0 }}>{editor}</div>;
  }

  return (
    <section style={{ background: "#fff", border: "1px solid #dfe6d9", borderRadius: 18, padding: "16px", margin: "12px 0", minWidth: 0 }}>
      {editor}
    </section>
  );
}

const buttonStyle = { padding: "8px 14px", border: "1px solid #dce4d6", borderRadius: 20, background: "#f8faf5", color: "#42663b", fontSize: 14, cursor: "pointer" };

const attributeValueStyle: CSSProperties = {
  minWidth: 0,
  display: "block",
  color: "#273327",
  fontSize: 14,
  lineHeight: 1.45,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
