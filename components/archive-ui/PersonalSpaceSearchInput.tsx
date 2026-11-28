"use client";

import MobileSearchField from "@/components/search/MobileSearchField";

export default function PersonalSpaceSearchInput({language, value, onChange}: {
  language: "zh" | "en"; value: string; onChange: (value: string) => void;
}) {
  const label = language === "zh" ? "搜索我的项目" : "Search my projects";
  return <div className="workspace-tools" style={{margin:"4px 0"}}>
    <MobileSearchField autoFocus value={value} onChange={onChange} placeholder={label} ariaLabel={label} />
  </div>;
}
