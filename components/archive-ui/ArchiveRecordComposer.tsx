"use client";

import type { CSSProperties, ReactNode } from "react";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Props = {
  title?: string;
  transferring?: boolean;
  mobileMode?: boolean;
  open?: boolean;
  onClose?: () => void;
  children: ReactNode;
};

export default function ArchiveRecordComposer({
  title,
  transferring,
  mobileMode = false,
  open = true,
  onClose,
  children,
}: Props) {
  const { t, language } = useLanguage();
  const resolvedTitle = title || t.record.add_record;

  if (mobileMode && !open) return null;

  if (mobileMode) {
    return (
      <div style={transferring ? {display:"contents"} : mobilePageStyle}>
        <header style={transferring ? {display:"none"} : mobileHeaderStyle}>
          {onClose ? (
            <button type="button" onClick={onClose} style={mobileBackButtonStyle} aria-label={t.nav.back}>
              <UiIcon name="arrow-left" size={23} />
            </button>
          ) : <span />}
          <div style={mobileTitleStyle}>{resolvedTitle}</div>
          {title ? <small style={{ textAlign: "right", color: "#657263", fontSize: 11, whiteSpace: "nowrap" }}>{language === "zh" ? "新建记录" : "New record"}</small> : <span />}
        </header>
        <section id="add-record" style={transferring ? {display:"contents"} : mobileContentStyle} aria-label={resolvedTitle}>
          {children}
        </section>
      </div>
    );
  }

  return (
    <details id="add-record" style={desktopPanelStyle}
      ref={element => { if (element && window.location.hash === "#add-record") element.open = true; }}>
      <summary style={desktopTitleStyle}>{resolvedTitle}</summary>
      <div style={{marginTop:8}}>{children}</div>
    </details>
  );
}

const desktopPanelStyle: CSSProperties = {
  border: "1px solid #e9ede5",
  borderRadius: 12,
  background: "#fff",
  padding: "9px 12px",
  marginBottom: 8,
};

const desktopTitleStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 650,
  color: "#386239",
  cursor: "pointer",
};

const mobilePageStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1220,
  background: "#f7f9f5",
  overflowY: "auto",
  paddingBottom: "calc(72px + var(--app-safe-area-bottom, env(safe-area-inset-bottom, 0px)))",
};

const mobileHeaderStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 2,
  minHeight: "calc(50px + var(--app-safe-area-top, env(safe-area-inset-top, 0px)))",
  padding: "calc(4px + var(--app-safe-area-top, env(safe-area-inset-top, 0px))) 10px 4px",
  display: "grid",
  gridTemplateColumns: "64px minmax(0, 1fr) 64px",
  alignItems: "center",
  background: "rgba(255,255,255,.98)",
  borderBottom: "1px solid #e4e9e0",
};

const mobileBackButtonStyle: CSSProperties = {
  width: 44,
  height: 42,
  border: 0,
  background: "transparent",
  color: "#52664e",
  display: "grid",
  placeItems: "center",
  cursor: "pointer",
};

const mobileTitleStyle: CSSProperties = {
  textAlign: "center",
  color: "#243523",
  fontSize: 16,
  fontWeight: 650,
  lineHeight: 1.3,
};

const mobileContentStyle: CSSProperties = {
  width: "100%",
  maxWidth: 560,
  margin: "0 auto",
  padding: "10px 12px 18px",
  boxSizing: "border-box",
  background: "#fff",
};
