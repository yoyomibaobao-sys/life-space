"use client";

import { useEffect, useState } from "react";
import ArchiveTaxonomyPanel from "@/components/archive-ui/ArchiveTaxonomyPanel";

type Category = { id: string; name: string };
export default function FlatCategoryRail({ categories, selected, language, onSelect, onCreate, onRename, onDelete, createLabel }: {
  categories: Category[];
  selected: string;
  language: string;
  onSelect: (id: string) => void;
  onCreate?: (name: string) => Promise<boolean>;
  onRename?: (id: string, name: string) => Promise<boolean>;
  onDelete?: (id: string) => void;
  createLabel?: string;
}) {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return <ArchiveTaxonomyPanel activeCategory={null} activeSubcategoryId={selected === "all" ? null : selected}
    activeGroupId={null} subcategories={categories.map(c => ({id: c.id, label: c.name}))} groups={[]}
    mobileMode={mobile} showCategoryRow={false} showGroupRow={false}
    flatCategoryLabel={language === "zh" ? "全部" : "All"} createFlatCategoryLabel={createLabel}
    onReset={() => onSelect("all")} onSelectCategory={() => {}}
    onResetSubcategory={() => onSelect("all")} onSelectSubcategory={c => onSelect(c.id)}
    onCreateFlatCategory={onCreate}
    onRenameSubcategory={onRename ? (c, name) => onRename(c.id, name || "") : undefined}
    onDeleteSubcategory={onDelete ? c => { onDelete(c.id); } : undefined}
    onResetGroup={() => {}} onSelectGroup={() => {}} />;
}
