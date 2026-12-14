"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GroupTagItem } from "@/lib/archive-page-types";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Props = {
  value: string;
  groupTags: GroupTagItem[];
  onChange: (value: string) => void;
  compact?: boolean;
};

export default function ArchiveGroupDropdown({ value, groupTags, onChange, compact = false }: Props) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (!wrapRef.current) return;
      if (wrapRef.current.contains(event.target as Node)) return;
      setOpen(false);
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const currentLabel = useMemo(() => {
    const current = groupTags.find((tag) => tag.id === value);
    return current?.name || t.archive_workspace.ungrouped;
  }, [groupTags, t, value]);

  return (
    <div ref={wrapRef} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        style={{
          border: "1px solid #edf0e8",
          borderRadius: 999,
          background: "#fbfcfa",
          color: "#667066",
          fontSize: compact ? 13 : 12,
          padding: compact ? "5px 22px 5px 10px" : "4px 24px 4px 10px",
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          maxWidth: compact ? 118 : undefined,
          minHeight: compact ? 32 : 28,
          lineHeight: compact ? 1.2 : 1.15,
          whiteSpace: "nowrap",
          position: "relative",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {currentLabel}
        </span>
        <span
          style={{
            position: "absolute",
            right: compact ? 6 : 9,
            top: "50%",
            transform: "translateY(-50%)",
            color: "#999",
            pointerEvents: "none",
            fontSize: 10,
          }}
        >
          ▾
        </span>
      </button>

      {open ? (
        <div data-ls-dropdown="classification"
          onClick={(event) => event.stopPropagation()}
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            zIndex: 80,
            minWidth: compact ? 156 : 180,
            maxWidth: compact ? 220 : 240,
            maxHeight: 280,
            overflowY: "auto",
            border: "1px solid #e6ebdf",
            borderRadius: 14,
            background: "#fff",
            boxShadow: "0 16px 36px rgba(44, 74, 38, 0.12)",
            padding: 6,
          }}
        >
          <button
            type="button"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            style={{
              width: "100%",
              textAlign: "left",
              border: "none",
              background: value ? "transparent" : "#f6faef",
              color: value ? "#667066" : "#3b6f3e",
              borderRadius: 10,
              padding: "7px 10px",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: value ? 500 : 600,
              lineHeight: 1.15,
            }}
          >
            {t.archive_workspace.ungrouped}
          </button>

          <div style={{ marginTop: 2 }}>
            {groupTags.map((tag) => {
              const selected = value === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    onChange(tag.id);
                    setOpen(false);
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    border: "none",
                    background: selected ? "#f6faef" : "transparent",
                    color: selected ? "#3b6f3e" : "#667066",
                    borderRadius: 10,
                    padding: "6px 10px 6px 18px",
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 500,
                    lineHeight: 1.15,
                  }}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
