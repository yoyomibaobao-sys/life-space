"use client";

import ConfirmDialog from "@/components/ConfirmDialog";
import SystemNameSelector from "@/components/archive/SystemNameSelector";
import { useLanguage } from "@/lib/i18n/useLanguage";

type Props = {
  value: string;
  selectedValue: string;
  options: string[];
  suggestionsOpen: boolean;
  hasExactMatch: boolean;
  onChange: (value: string) => void;
  onSelect: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

export default function ArchiveSystemNameEditor({
  value,
  selectedValue,
  options,
  suggestionsOpen,
  hasExactMatch,
  onChange,
  onSelect,
  onSave,
  onCancel,
}: Props) {
  const { language, t } = useLanguage();

  return (
    <ConfirmDialog open title={language === "zh" ? "修改关联指引" : "Change linked guide"}
      message="" onClose={onCancel} onConfirm={onSave}>
      <div className="guide-name-editor">
      <SystemNameSelector autoFocus
        value={value}
        selectedValue={selectedValue}
        candidates={options.map((label) => ({ label }))}
        suggestionsOpen={suggestionsOpen}
        hasExactMatch={hasExactMatch}
        onChange={onChange}
        onSelect={(candidate) => onSelect(candidate.label)}
        placeholder={t.archive_workspace.input_then_select}
        emptyText={t.archive_workspace.no_matching_specific_name}
        customActionLabel={(inputValue) =>
          `+ ${t.archive_workspace.add_as_specific_name}${inputValue}`
        }
      />

      </div>
    </ConfirmDialog>
  );
}
