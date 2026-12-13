"use client";

import InternalLink from "@/components/navigation/InternalLink";
import UiIcon from "@/components/ui/UiIcon";

type Section = "projects" | "experience" | "videos";
export default function PersonalSpaceSectionNav({ active, language, projectCount, experienceCount, videoCount, onProjects, onExperience, onVideos, onSearch, searchExpanded }: {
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
}) {
  const zh = language === "zh";
  const entries = [
    { key: "projects", href: "/archive", label: zh ? "我的项目" : "Projects", count: projectCount, action: onProjects },
    { key: "experience", href: "/experience-cards", label: zh ? "经验卡" : "Cards", count: experienceCount, action: onExperience },
    { key: "videos", href: "/video-cards", label: zh ? "媒体库" : "Media library", count: videoCount, action: onVideos },
  ] as const;
  return <nav aria-label={zh ? "我的空间" : "My space"} style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr)) 36px", alignItems: "center", gap: 3, padding: "2px 0", borderBottom: "1px solid #e4e8df" }}>
    {entries.map(({ key, href, label, count, action }) => {
      const selected = active === key;
      const style = { minWidth: 0, padding: "7px 2px", textAlign: "center" as const, fontSize: "var(--space-tab-size, 13px)", whiteSpace: "nowrap" as const, fontWeight: selected ? 700 : 400, color: selected ? "#284e36" : "#586454", background: "transparent", border: 0, borderBottom: selected ? "2px solid #4f7252" : "2px solid transparent", textDecoration: "none", cursor: "pointer" };
      const content = <>{label}{count === undefined ? "" : " " + count}</>;
      return action ? <button key={key} type="button" aria-current={selected ? "page" : undefined} style={style} onClick={action}>{content}</button> : <InternalLink key={key} href={href} aria-current={selected ? "page" : undefined} style={style}>{content}</InternalLink>;
    })}
    {onSearch ? <button type="button" aria-label={zh ? "搜索" : "Search"} aria-expanded={searchExpanded} onClick={onSearch} style={{ border: 0, background: "transparent", color: "inherit", padding: 8 }}><UiIcon name="search" size={18} /></button> : <InternalLink href="/discover/search" aria-label={zh ? "搜索" : "Search"} style={{ color: "inherit", padding: 8 }}><UiIcon name="search" size={18} /></InternalLink>}
  </nav>;
}
