"use client";

import { useState, useRef, useEffect } from "react";
import UiIcon from "@/components/ui/UiIcon";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";

export default function EditRecord({
  id,
  initialText,
  readOnly = false,
  placeholder,
  compact = false,
  confirmEdit = false,
  onSaved,
  onSaveOverride,
}: {
  id: string;
  initialText: string;
  readOnly?: boolean;
  placeholder?: string;
  compact?: boolean;
  confirmEdit?: boolean;
  onSaved?: (nextText: string) => void;
  onSaveOverride?: (nextText: string) => Promise<void> | void;
}) {
  const { t, language } = useLanguage();
  const resolvedPlaceholder = placeholder || t.record.click_add_content;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(initialText);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function autoResize() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = el.scrollHeight + "px";
  }

  // 自动聚焦 + 自动高度
  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
      autoResize();
    }
  }, [editing]);

  async function save() {
    if (loading) return;

    // 没变化不提交
    if (text === initialText) {
      setError("");
      setEditing(false);
      return;
    }

    setLoading(true);
    setError("");
    const nextText = text.trim();

    let saveError: unknown = null;

    if (onSaveOverride) {
      try {
        await onSaveOverride(nextText);
      } catch (err) {
        saveError = err;
      }
    } else {
      const result = await supabase
        .from("records")
        .update({
          note: nextText,
        })
        .eq("id", id);
      saveError = result.error;
    }

    setLoading(false);

    if (saveError) {
      setError(t.record.save_failed);
      return;
    }

    setText(nextText);
    onSaved?.(nextText);
    setEditing(false);

  }

  function cancel() {
    setText(initialText);
    setError("");
    setEditing(false);
  }

  // 只读模式
  if (readOnly) {
    if (!initialText.trim()) return null;
    return <div style={compact ? mobileReadTextStyle : undefined}>{initialText}</div>;
  }

  // 阅读态
  if (!editing) {
    return (
      <div
        onClick={() => {
          setError("");
          setText(initialText);
          setEditing(true);
        }}
        style={compact ? mobileReadTextStyle : desktopReadTextStyle}
      >
        {initialText || (
          <span style={compact ? mobilePlaceholderStyle : desktopPlaceholderStyle}>
            {resolvedPlaceholder}
          </span>
        )}
      </div>
    );
  }

  // 编辑态（Notion 风格）
  return (
    <div style={{ position: "relative" }}>
      <textarea
        ref={textareaRef} rows={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          autoResize();
        }}
        onBlur={confirmEdit ? undefined : save}
        disabled={loading}
        autoFocus
        placeholder={t.record.input_content}
        style={{
          width: "100%",
          border: "none",
          outline: "none",
          resize: "none",
          fontSize: "14px",
          lineHeight: "1.6",
          background: "transparent",
          minHeight: "1.6em", padding: 0, display: "block", boxSizing: "border-box",
        }}
        onKeyDown={(e) => {
          // Enter 保存
          if (!confirmEdit && !e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }

          // ESC 取消
          if (!loading && e.key === "Escape") {
            e.preventDefault();
            cancel();
          }
        }}
      />

      {confirmEdit && <div style={{display:"flex",justifyContent:"flex-end",gap:4}}>
        {(["check","close"] as const).map(icon => <button type="button" key={icon}
          disabled={loading} aria-label={icon === "check" ? language === "zh" ? "确认" : "Save" : language === "zh" ? "取消" : "Cancel"}
          onClick={icon === "check" ? save : cancel}
          style={{width:34,height:34,display:"grid",placeItems:"center",padding:0,background:"#fff",border:"1px solid #dce4d6",borderRadius:6,color:icon === "check" ? "#42663b" : "#757d74"}}>
          {loading && icon === "check" ? "…" : <UiIcon name={icon} size={17} strokeWidth={1.8} />}
        </button>)}
      </div>}
      {loading && !confirmEdit && (
        <div
          style={{
            position: "absolute",
            right: 0,
            bottom: "-18px",
            fontSize: "12px",
            color: "#999",
          }}
        >
          {t.saving}
        </div>
      )}

      {error ? (
        <div
          style={{
            marginTop: 4,
            fontSize: "12px",
            color: "#b64737",
          }}
        >
          {error}
        </div>
      ) : null}
    </div>
  );
}

const desktopReadTextStyle = {
  cursor: "text",
  whiteSpace: "pre-wrap",
  fontSize: 16,
  lineHeight: 1.6,
  fontWeight: 500,
  marginBottom: 6,
} as const;

const mobileReadTextStyle = {
  cursor: "text",
  whiteSpace: "pre-wrap",
  color: "#2e382c",
  fontSize: 14,
  lineHeight: 1.55,
  fontWeight: 500,
  wordBreak: "break-word",
  margin: "2px 0 8px",
} as const;

const desktopPlaceholderStyle = {
  color: "#999",
} as const;

const mobilePlaceholderStyle = {
  color: "#a1ab9d",
  fontWeight: 500,
} as const;
