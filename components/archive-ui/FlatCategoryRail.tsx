"use client";

import { useEffect, useState, type ReactNode } from "react";
import ArchiveTaxonomyPanel from "@/components/archive-ui/ArchiveTaxonomyPanel";

type Category = { id: string; name: string };
export default function FlatCategoryRail({
  categories,
  selected,
  language,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  createLabel,
  createSubmitLabel,
  hideAllLabel = false,
  trailingSlot,
  webTypography = false,
}: {
  categories: Category[];
  selected: string;
  language: string;
  onSelect: (id: string) => void;
  onCreate?: (name: string) => Promise<boolean>;
  onRename?: (id: string, name: string) => Promise<boolean>;
  onDelete?: (id: string) => void;
  createLabel?: string;
  createSubmitLabel?: string;
  hideAllLabel?: boolean;
  trailingSlot?: ReactNode;
  webTypography?: boolean;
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
    mobileMode={mobile} webTypography={webTypography} showCategoryRow={false} showGroupRow={false}
    flatCategoryLabel={language === "zh" ? "全部" : "All"} hideFlatCategoryLabel={hideAllLabel}
    trailingSlot={trailingSlot} createFlatCategoryLabel={createLabel}
    createFlatCategorySubmitLabel={createSubmitLabel}
    onReset={() => onSelect("all")} onSelectCategory={() => {}}
    onResetSubcategory={() => onSelect("all")} onSelectSubcategory={c => onSelect(hideAllLabel && selected === c.id ? "all" : c.id)}
    onCreateFlatCategory={onCreate}
    onRenameSubcategory={onRename ? (c, name) => onRename(c.id, name || "") : undefined}
    onDeleteSubcategory={onDelete ? c => { onDelete(c.id); } : undefined}
    onResetGroup={() => {}} onSelectGroup={() => {}} />;
}
