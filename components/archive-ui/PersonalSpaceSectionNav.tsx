"use client";

import InternalLink from "@/components/navigation/InternalLink";
import UiIcon from "@/components/ui/UiIcon";
import type { CSSProperties, ReactNode } from "react";

type Section = "projects" | "experience" | "videos";

export const personalSpaceDesktopCreateProjectStyle: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  minHeight: 40,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "0 14px",
  border: "1px solid #c9ddc4",
  borderRadius: 10,
  background: "#e9f4e6",
  color: "#315e30",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 750,
  whiteSpace: "nowrap",
};
export default function PersonalSpaceSectionNav({ active, language, projectCount, experienceCount, videoCount, onProjects, onExperience, onVideos, onSearch, searchExpanded, createProjectSlot, disabled = false }: {
  active: Section;
  language: "zh" | "en";
  projectCount?: number;
  experienceCount?: number;
  videoCount?: number;
  onProjects?: () => void;
  onExperience?: () => void;
  onVideos?: () => void;
  onSearch?: () => void;
  searchExpanded?: boolean;
  createProjectSlot?: ReactNode;
  disabled?: boolean;
}) {
  const zh = language === "zh";
  const entries = [
    { key: "projects", href: "/archive", label: zh ? "我的项目" : "Projects", count: projectCount, action: onProjects },
    { key: "experience", href: "/experience-cards", label: zh ? "经验卡" : "Cards", count: experienceCount, action: onExperience },
    { key: "videos", href: "/video-cards", label: zh ? "媒体库" : onVideos ? "Media" : "Media library", count: videoCount, action: onVideos },
  ] as const;
  return <nav data-web-primary-rail="personal" aria-label={zh ? "我的空间" : "My space"} style={{ display: "grid", gridTemplateColumns: createProjectSlot ? "repeat(3, minmax(0, 1fr)) 120px 36px" : "repeat(3, minmax(0, 1fr)) 36px", alignItems: "center", gap: createProjectSlot ? 10 : 3, padding: "2px 0", borderBottom: "1px solid #e4e8df" }}>
    {entries.map(({ key, href, label, count, action }) => {
      const selected = active === key;
      const style = { minWidth: 0, padding: "7px 2px", textAlign: "center" as const, fontSize: action ? "var(--space-tab-size, var(--mobile-section-tab-size, 14px))" : "var(--space-tab-size, 13px)", whiteSpace: "nowrap" as const, fontWeight: action ? (selected ? "var(--mobile-section-tab-active-weight, 700)" : "var(--mobile-section-tab-weight, 600)") as CSSProperties["fontWeight"] : (selected ? 700 : 400), lineHeight: action ? 1.2 : undefined, color: selected ? "#284e36" : "#586454", background: "transparent", border: 0, borderBottom: selected ? "2px solid #4f7252" : "2px solid transparent", textDecoration: "none", cursor: "pointer" };
      const content = <>{label}{count === undefined ? "" : <span data-space-count>{" " + count}</span>}</>;
      if (disabled) return <button key={key} type="button" disabled aria-current={selected ? "page" : undefined} style={{ ...style, cursor: "default" }}>{content}</button>;
      return action ? <button key={key} type="button" aria-current={selected ? "page" : undefined} style={style} onClick={action}>{content}</button> : <InternalLink key={key} href={href} aria-current={selected ? "page" : undefined} style={style}>{content}</InternalLink>;
    })}
    {createProjectSlot ? <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 120 }}>{createProjectSlot}</span> : null}
    {disabled ? <button type="button" disabled aria-label={zh ? "搜索" : "Search"} style={{ width: 36, height: 36, display: "grid", placeItems: "center", border: 0, background: "transparent", color: "inherit" }}><UiIcon name="search" size={18} /></button> : onSearch ? <button type="button" aria-label={zh ? "搜索" : "Search"} aria-expanded={searchExpanded} onClick={onSearch} style={{ width: 36, height: 36, display: "grid", placeItems: "center", border: 0, borderRadius: 8, background: "transparent", color: "inherit", padding: 0, cursor: "pointer" }}><UiIcon name="search" size={18} /></button> : <InternalLink href="/discover/search" aria-label={zh ? "搜索" : "Search"} style={{ width: 36, height: 36, display: "grid", placeItems: "center", borderRadius: 8, color: "inherit", padding: 0, textDecoration: "none" }}><UiIcon name="search" size={18} /></InternalLink> }
  </nav>;
}
