import { useContext } from "react";
import { AppCardContext, compactCategory } from "@/components/ui/AppCardContext";
import UiIcon from "@/components/ui/UiIcon";
import { HelpButton, useWeb } from "@/components/ui/WebCards";
import CategoryLabel from "@/components/ui/CategoryLabel";
import type { FilterMode, FilterOption } from "@/lib/discover-types";
import filterStyles from "@/components/ui/CategoryFilterRow.module.css";

export function DiscoverFilterBar({
  options,
  activeMode,
  helpOnly = false,
  onChange,
  compactMobile = false,
}: {
  options: FilterOption[];
  activeMode: FilterMode;
  helpOnly?: boolean;
  onChange: (mode: FilterMode) => void;
  compactMobile?: boolean;
}) {
  const web = useWeb();
  const app = useContext(AppCardContext);
  const categoryOptions = options.filter((option) => option.value !== "help");
  const helpOption = options.find((option) => option.value === "help");

  if (compactMobile) {
    return (
      <div className={`${filterStyles.row} ${filterStyles.withHelp} ${filterStyles.sticky}`}>
          {categoryOptions.map((option) => {
            const active = activeMode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onChange(option.value)}
                aria-pressed={active}
                className={filterStyles.button}
              >
                <CategoryLabel label={app || web ? compactCategory(option.label) : option.label} discovery />
              </button>
            );
          })}
        {web && helpOption ? <HelpButton active={helpOnly} toggle={() => onChange("help")} /> : helpOption ? (
            <button
              type="button"
              aria-pressed={helpOnly}
              onClick={() => onChange("help")}
              className={`${filterStyles.button} ${filterStyles.help}`}
            >
              {app ? <><UiIcon name="help-circle" size={15} />{helpOption.label === "仅求助" ? "求助" : helpOption.label}</> : helpOption.label}
            </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        marginBottom: 14,
        overflowX: "auto",
        paddingBottom: 2,
        scrollbarWidth: "none",
        WebkitOverflowScrolling: "touch",
      }}
    >
      {options.map((option) => {
        const isHelpFilter = option.value === "help";
        if (web && isHelpFilter) return <HelpButton key="help" active={helpOnly} toggle={() => onChange("help")} />;
        const active = isHelpFilter ? helpOnly : activeMode === option.value;

        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            style={{
              flex: isHelpFilter ? "0 0 auto" : "1 1 0",
              minWidth: 0,
              padding: isHelpFilter
                ? "8px 14px"
                : "8px 13px",
              borderRadius: 8, minHeight: 44,
              border: isHelpFilter
                ? active
                  ? "1px solid #d59a7f"
                  : "1px solid #efd8cc"
                : active
                ? "1px solid transparent"
                : "1px solid transparent",
              background: isHelpFilter
                ? active
                  ? "#fff0e8"
                  : "#fffaf6"
                : active
                ? "#e8f3e5"
                : "transparent",
              color: isHelpFilter ? "#a65f45" : active ? "#2e7d32" : "#314131",
              cursor: "pointer",
              whiteSpace: "nowrap",
              wordBreak: "keep-all",
              fontSize: 13,
              fontWeight: isHelpFilter || active ? 600 : 400,
            }}
          >
            {web ? compactCategory(option.label) : option.label}
          </button>
        );
      })}
    </div>
  );
}
