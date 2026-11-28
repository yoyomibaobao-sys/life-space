"use client";

import { useState } from "react";
import UiIcon from "@/components/ui/UiIcon";

export type CategorySortOption<T extends string> = {
  value: T;
  label: string;
};

export default function CategorySortControl<T extends string>({
  value,
  options,
  onChange,
  language,
}: {
  value: T;
  options: readonly CategorySortOption<T>[];
  onChange: (value: T) => void;
  language: string;
}) {
  const [open, setOpen] = useState(false);
  const label = language === "en" ? "Sort" : "排序";
  const selected = options.find((option) => option.value === value);

  return (
    <div
      style={rootStyle}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget as Node | null;
        if (!nextTarget || !event.currentTarget.contains(nextTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={label}
        title={selected?.label || label}
        aria-haspopup="menu"
        aria-expanded={open}
        style={triggerStyle}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        <span aria-hidden="true" style={sortIconStyle}>
          <UiIcon name="chevron-up" size={10} style={sortChevronStyle} />
          <UiIcon name="chevron-down" size={10} style={sortChevronStyle} />
        </span>
      </button>
      {open ? (
        <div role="menu" aria-label={label} style={menuStyle}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="menuitemradio"
              aria-checked={value === option.value}
              style={menuItemStyle}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              <span aria-hidden="true" style={checkStyle}>{value === option.value ? <UiIcon name="check" size={14} /> : null}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  position: "relative",
  flex: "0 0 auto",
  display: "inline-flex",
  alignItems: "center",
};

const triggerStyle: React.CSSProperties = {
  width: 34,
  minHeight: 34,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  border: "1px solid var(--border, #dfe8d8)",
  borderRadius: 999,
  background: "var(--surface, #fff)",
  color: "var(--muted, #657264)",
  whiteSpace: "nowrap",
  cursor: "pointer",
};

const sortIconStyle: React.CSSProperties = {
  display: "inline-flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 0,
  height: 20,
  lineHeight: 0,
};

const sortChevronStyle: React.CSSProperties = {
  display: "block",
  verticalAlign: "initial",
};

const menuStyle: React.CSSProperties = {
  position: "absolute",
  top: "calc(100% + 6px)",
  right: 0,
  zIndex: 120,
  width: "max-content",
  minWidth: 150,
  display: "grid",
  gap: 2,
  padding: 6,
  border: "1px solid var(--border, #dfe8d8)",
  borderRadius: 12,
  background: "var(--surface, #fff)",
  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
};

const menuItemStyle: React.CSSProperties = {
  minHeight: 36,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 14,
  padding: "6px 9px",
  border: 0,
  borderRadius: 8,
  background: "transparent",
  color: "var(--foreground, #263326)",
  fontSize: 13,
  textAlign: "left",
  whiteSpace: "nowrap",
  cursor: "pointer",
};

const checkStyle: React.CSSProperties = {
  minWidth: 14,
  color: "var(--accent-strong, #39783b)",
  fontWeight: 800,
};