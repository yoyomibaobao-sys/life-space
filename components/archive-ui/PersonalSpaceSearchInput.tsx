"use client";

import MobileSearchField from "@/components/search/MobileSearchField";

export default function PersonalSpaceSearchInput({language, value, onChange, section = "projects", isWeb = false}: {
  language: "zh" | "en"; value: string; onChange: (value: string) => void; section?: "projects" | "experience" | "videos"; isWeb?: boolean;
}) {
  const label = language === "zh" ? { projects: "搜索我的项目", experience: "搜索我的经验卡", videos: "搜索我的媒体库" }[section] : { projects: "Search my projects", experience: "Search my Experience Cards", videos: "Search my media items" }[section];
  return <div className="workspace-tools" style={{margin:"4px 0"}}>
    <MobileSearchField autoFocus value={value} onChange={onChange} placeholder={label} ariaLabel={label} variant={isWeb ? "personal-space-web" : "default"} />
  </div>;
}
