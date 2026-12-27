"use client";

import { Capacitor } from "@capacitor/core";
import { createPortal } from "react-dom";
import filterStyles from "@/components/ui/CategoryFilterRow.module.css";
import CategoryLabel from "@/components/ui/CategoryLabel";


import {
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  archiveCategoryOptions,
  getArchiveCategoryDescription,
  getArchiveCategoryLabel,
  type ArchiveCategory,
} from "@/lib/archive-categories";
import { useLanguage } from "@/lib/i18n/useLanguage";

export type ArchiveTaxonomyChip = {
  id: string;
  label: string;
};

type TaxonomyKind = "subcategory" | "group";

type Props = {
  activeCategory: ArchiveCategory | null;
  activeSubcategoryId: string | null;
  activeGroupId: string | null;
  subcategories: ArchiveTaxonomyChip[];
  groups: ArchiveTaxonomyChip[];
  mobileMode?: boolean;
  webTypography?: boolean;
  showCategoryRow?: boolean;
  showSubcategoryRow?: boolean;
  showGroupRow?: boolean;
  sortSlot?: ReactNode;
  flatCategoryLabel?: string;
  hideFlatCategoryLabel?: boolean;
  trailingSlot?: ReactNode;
  createFlatCategoryLabel?: string;
  createFlatCategorySubmitLabel?: string;
  onCreateFlatCategory?: (name: string) => void | boolean | Promise<void | boolean>;
  onReset: () => void;
  onSelectCategory: (category: ArchiveCategory) => void;
  onResetSubcategory: () => void;
  onSelectSubcategory: (chip: ArchiveTaxonomyChip) => void;
  onRenameSubcategory?: (
    chip: ArchiveTaxonomyChip,
    nextName?: string
  ) => void | boolean | Promise<void | boolean>;
  onDeleteSubcategory?: (chip: ArchiveTaxonomyChip) => void | boolean | Promise<void | boolean>;
  onCreateSubcategory?: (
    category: ArchiveCategory,
    name: string
  ) => void | boolean | Promise<void | boolean>;
  onResetGroup: () => void;
  onSelectGroup: (chip: ArchiveTaxonomyChip) => void;
  onRenameGroup?: (
    chip: ArchiveTaxonomyChip,
    nextName?: string
  ) => void | boolean | Promise<void | boolean>;
  onDeleteGroup?: (chip: ArchiveTaxonomyChip) => void | boolean | Promise<void | boolean>;
  onCreateGroup?: (name: string) => void | boolean | Promise<void | boolean>;
}

type TaxonomyAction =
  | { mode: "edit"; kind: TaxonomyKind; chip: ArchiveTaxonomyChip }
  | { mode: "create"; kind: TaxonomyKind; category: ArchiveCategory | null };

export default function ArchiveTaxonomyPanel({
  activeCategory,
  activeSubcategoryId,
  activeGroupId,
  subcategories,
  groups,
  mobileMode = false,
  webTypography = false,
  showCategoryRow = true,
  showSubcategoryRow = true,
  showGroupRow = true,
  sortSlot,
  flatCategoryLabel,
  hideFlatCategoryLabel = false,
  trailingSlot,
  createFlatCategoryLabel,
  createFlatCategorySubmitLabel,
  onCreateFlatCategory,
  onReset,
  onSelectCategory,
  onResetSubcategory,
  onSelectSubcategory,
  onRenameSubcategory,
  onDeleteSubcategory,
  onCreateSubcategory,
  onResetGroup,
  onSelectGroup,
  onRenameGroup,
  onDeleteGroup,
  onCreateGroup,
}: Props) {
  const { language, t } = useLanguage();
  const compact = mobileMode;
  const compactEnglish = compact && language === "en";
  const [actionTarget, setActionTarget] = useState<TaxonomyAction | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  function canManage(kind: TaxonomyKind) {
    return kind === "subcategory"
      ? Boolean(onRenameSubcategory || onDeleteSubcategory)
      : Boolean(onRenameGroup || onDeleteGroup);
  }

  function openActions(kind: TaxonomyKind, chip: ArchiveTaxonomyChip) {
    if (!canManage(kind)) return;
    setActionTarget({ mode: "edit", kind, chip });
    setRenameDraft(chip.label);
  }

  function openCreate(kind: TaxonomyKind) {
    if (kind === "subcategory") {
      if (!onCreateFlatCategory && (!activeCategory || !onCreateSubcategory)) return;
      setActionTarget({ mode: "create", kind, category: activeCategory });
    } else {
      if (!activeCategory || !onCreateGroup) return;
      setActionTarget({ mode: "create", kind, category: activeCategory });
    }
    setRenameDraft("");
  }

  async function saveAction() {
    if (!actionTarget || actionBusy) return;
    const nextName = renameDraft.trim();
    if (!nextName) return;

    if (actionTarget.mode === "edit") {
      if (nextName === actionTarget.chip.label) {
        setActionTarget(null);
        return;
      }
      const handler =
        actionTarget.kind === "subcategory" ? onRenameSubcategory : onRenameGroup;
      if (!handler) return;
      setActionBusy(true);
      try {
        if (await handler(actionTarget.chip, nextName) !== false) setActionTarget(null);
      } finally {
        setActionBusy(false);
      }
      return;
    }

    setActionBusy(true);
    try {
      if (actionTarget.kind === "subcategory") {
        if (onCreateFlatCategory) {
          if (await onCreateFlatCategory(nextName) === false) return;
        } else if (actionTarget.category) {
          if (await onCreateSubcategory?.(actionTarget.category, nextName) === false) return;
        }
      } else {
        if (await onCreateGroup?.(nextName) === false) return;
      }
      setActionTarget(null);
    } finally {
      setActionBusy(false);
    }
  }

  async function deleteTarget() {
    if (!actionTarget || actionTarget.mode !== "edit" || actionBusy) return;
    const handler =
      actionTarget.kind === "subcategory" ? onDeleteSubcategory : onDeleteGroup;
    if (!handler) return;

    setActionBusy(true);
    try {
      if (await handler(actionTarget.chip) !== false) setActionTarget(null);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <>
      <section data-app-taxonomy data-web-taxonomy={!compact || undefined} style={panelStyle(compact)}>
        {showCategoryRow ? (
          <div className={compact ? filterStyles.categoryRail : undefined} style={compact ? undefined : categoryRowStyle(compact, compactEnglish)}>
            <div className={compact ? `${filterStyles.row} ${filterStyles.standard} ${filterStyles.categoryScroll}` : undefined}
              style={compact ? undefined : { display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, flex: "1 1 0", minWidth: 0 }}>
              <button type="button" onClick={onReset} aria-pressed={!activeCategory} className={compact ? filterStyles.button : undefined} style={compact ? undefined : pillStyle(!activeCategory, compact, compactEnglish)}>
                {t.archive_workspace.all}
              </button>
              {archiveCategoryOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onSelectCategory(option.value)}
                  aria-pressed={activeCategory === option.value && !activeSubcategoryId} className={compact ? filterStyles.button : undefined} style={compact ? undefined : pillStyle(activeCategory === option.value && !activeSubcategoryId, compact, compactEnglish)}
                  title={getArchiveCategoryDescription(option.value, language)}
                >
                  <CategoryLabel label={getArchiveCategoryLabel(option.value, language)} />
                </button>
              ))}
            </div>
            {sortSlot ? <div className={compact ? filterStyles.sortSlot : undefined} style={compact ? undefined : { flex: "0 0 auto", marginLeft: "auto" }}>{sortSlot}</div> : null}
          </div>
        ) : null}

        {showCategoryRow && activeCategory && showSubcategoryRow ? (
          <div data-app-row-divider style={separatorStyle(compact)} />
        ) : null}

        {showSubcategoryRow && (activeCategory || flatCategoryLabel || hideFlatCategoryLabel || subcategories.length > 0 || onCreateFlatCategory || trailingSlot) ? (
          <div data-app-tertiary-row={activeCategory ? "true" : undefined} style={rowStyle(compact)}>
            {!hideFlatCategoryLabel ? (
              <button
                type="button"
                onClick={onResetSubcategory}
                data-web-taxonomy-reset aria-pressed={!activeSubcategoryId}
                style={rowLabelStyle(!activeSubcategoryId, compact)}
                title={t.archive_workspace.show_all_category}
              >
                {flatCategoryLabel || (compact
                  ? t.archive_workspace.subcategory
                  : t.archive_workspace.subcategory_prefix)}
              </button>
            ) : null}

            {subcategories.map((chip) => (
              <TaxonomyChipButton
                key={chip.id}
                chip={chip}
                active={activeSubcategoryId === chip.id}
                compact={compact}
                webTypography={webTypography}
                onSelect={() => onSelectSubcategory(chip)}
                onDelete={onDeleteSubcategory ? () => onDeleteSubcategory(chip) : undefined}
                onRename={
                  onRenameSubcategory || onDeleteSubcategory
                    ? () => openActions("subcategory", chip)
                    : undefined
                }
                onLongPress={() => openActions("subcategory", chip)}
              />
            ))}

            {onCreateSubcategory || onCreateFlatCategory ? (
              <button
                type="button"
                onClick={() => openCreate("subcategory")}
                data-web-taxonomy-add
                style={addButtonStyle(compact)}
                title={onCreateFlatCategory ? (createFlatCategoryLabel || t.archive_workspace.add_subcategory) : t.archive_workspace.add_subcategory}
                aria-label={onCreateFlatCategory ? (createFlatCategoryLabel || t.archive_workspace.add_subcategory) : t.archive_workspace.add_subcategory}
              >
                +
              </button>
            ) : null}
            {trailingSlot ? (
              <span style={{ marginLeft: "auto", flex: "0 0 auto" }}>{trailingSlot}</span>
            ) : null}
          </div>
        ) : null}

        {activeCategory && activeSubcategoryId && showGroupRow ? (
          <>
            <div data-app-row-divider style={separatorStyle(compact)} />
            <div data-app-tertiary-row="true" style={rowStyle(compact)}>
              <button
                type="button"
                onClick={onResetGroup}
                data-web-taxonomy-reset aria-pressed={!activeGroupId}
                style={rowLabelStyle(!activeGroupId, compact)}
                title={t.archive_workspace.show_all_groups}
              >
                {compact ? t.archive_workspace.group : t.archive_workspace.group_prefix}
              </button>

              {groups.map((chip) => (
                <TaxonomyChipButton
                  key={chip.id}
                  chip={chip}
                  active={activeGroupId === chip.id}
                  compact={compact}
                  onSelect={() => onSelectGroup(chip)}
                  onDelete={onDeleteGroup ? () => onDeleteGroup(chip) : undefined}
                  onRename={
                    onRenameGroup || onDeleteGroup
                      ? () => openActions("group", chip)
                      : undefined
                  }
                  onLongPress={() => openActions("group", chip)}
                />
              ))}

              {onCreateGroup ? (
                <button
                  type="button"
                  onClick={() => openCreate("group")}
                  data-web-taxonomy-add
                  style={addButtonStyle(compact)}
                  title={t.archive_workspace.add_group}
                  aria-label={t.archive_workspace.add_group}
                >
                  +
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </section>

      {actionTarget && typeof document !== "undefined" ? createPortal(
        <div
          role="presentation"
          style={Capacitor.isNativePlatform() ? dialogBackdropStyle : { ...dialogBackdropStyle, alignItems: "flex-end" }}
          onClick={() => {
            if (!actionBusy) setActionTarget(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={
              actionTarget.mode === "edit"
                ? actionTarget.chip.label
                : actionTarget.kind === "subcategory"
                  ? (onCreateFlatCategory ? (createFlatCategoryLabel || t.archive_workspace.add_subcategory) : t.archive_workspace.add_subcategory)
                  : t.archive_workspace.add_group
            }
            style={dialogPanelStyle}
            onClick={(event) => event.stopPropagation()}
          >
            <div data-app-dialog-title style={dialogTitleStyle}>
              {actionTarget.mode === "edit"
                ? actionTarget.chip.label
                : actionTarget.kind === "subcategory"
                  ? (onCreateFlatCategory ? (createFlatCategoryLabel || t.archive_workspace.add_subcategory) : t.archive_workspace.add_subcategory)
                  : t.archive_workspace.add_group}
            </div>
            {(actionTarget.mode === "create" ||
              (actionTarget.kind === "subcategory"
                ? onRenameSubcategory
                : onRenameGroup)) ? (
              <label style={dialogFieldStyle}>
                <span>
                  {actionTarget.mode === "create"
                    ? actionTarget.kind === "subcategory"
                      ? (onCreateFlatCategory ? (createFlatCategoryLabel || t.archive_workspace.add_subcategory) : t.archive_workspace.add_subcategory)
                      : t.archive_workspace.add_group
                    : actionTarget.kind === "subcategory"
                      ? t.archive_workspace.rename_category_prompt
                      : t.archive_workspace.rename_group_prompt}
                </span>
                <input
                  value={renameDraft}
                  onChange={(event) => setRenameDraft(event.target.value)}
                  autoFocus
                  maxLength={80}
                  style={dialogInputStyle}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void saveAction();
                    }
                  }}
                />
              </label>
            ) : null}
            <div style={dialogActionRowStyle}>
              <button
                type="button"
                onClick={() => setActionTarget(null)}
                disabled={actionBusy}
                style={dialogSecondaryButtonStyle}
              >
                {t.archive_workspace.cancel}
              </button>
              {actionTarget.mode === "edit" &&
              (actionTarget.kind === "subcategory"
                ? onDeleteSubcategory
                : onDeleteGroup) ? (
                <button
                  type="button"
                  onClick={() => void deleteTarget()}
                  disabled={actionBusy}
                  style={dialogDangerButtonStyle}
                >
                  {t.archive_workspace.delete}
                </button>
              ) : null}
              {(actionTarget.mode === "create" ||
                (actionTarget.kind === "subcategory"
                  ? onRenameSubcategory
                  : onRenameGroup)) ? (
                <button
                  type="button"
                  onClick={() => void saveAction()}
                  disabled={actionBusy || !renameDraft.trim()}
                  style={dialogPrimaryButtonStyle}
                >
                  {actionTarget.mode === "create" && actionTarget.kind === "subcategory" && onCreateFlatCategory && createFlatCategorySubmitLabel ? createFlatCategorySubmitLabel : t.archive_workspace.done}
                </button>
              ) : null}
            </div>
          </section>
        </div>, document.body
      ) : null}
    </>
  );
}

function TaxonomyChipButton({
  chip,
  active,
  compact,
  webTypography = false,
  onSelect,
  onDelete,
  onRename,
  onLongPress,
}: {
  chip: ArchiveTaxonomyChip;
  active: boolean;
  compact: boolean;
  webTypography?: boolean;
  onSelect: () => void;
  onDelete?: () => void | boolean | Promise<void | boolean>;
  onRename?: () => void;
  onLongPress?: () => void;
}) {
  const { t } = useLanguage();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);

  function clearTimer() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }

  function beginLongPress(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!compact || !onLongPress) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearTimer();
    longPressedRef.current = false;
    timerRef.current = setTimeout(() => {
      longPressedRef.current = true;
      onLongPress();
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(12);
      }
    }, 520);
  }

  return (
    <span style={chipWrapperStyle(compact)}>
      <button
        type="button"
        onPointerDown={beginLongPress}
        onPointerUp={clearTimer}
        onPointerLeave={clearTimer}
        onPointerCancel={clearTimer}
        onContextMenu={(event) => {
          if (!compact || !onLongPress) return;
          event.preventDefault();
          clearTimer();
          longPressedRef.current = true;
          onLongPress();
        }}
        onClick={(event) => {
          if (longPressedRef.current) {
            event.preventDefault();
            longPressedRef.current = false;
            return;
          }
          onSelect();
        }}
        onDoubleClick={(event) => {
          if (compact || !onRename) return;
          event.preventDefault();
          event.stopPropagation();
          clearTimer();
          onRename();
        }}
        title={!compact && onRename ? t.archive_workspace.double_click_edit : undefined}
        data-taxonomy-chip aria-pressed={active} style={chipButtonStyle(active, compact, webTypography)}
      >
        {chip.label}
      </button>

      {!compact && onDelete ? (
        <button
          type="button"
          onClick={() => void onDelete()}
          style={deleteButtonStyle}
          title={t.archive_workspace.delete}
          aria-label={`${t.archive_workspace.delete} ${chip.label}`}
        >
          x
        </button>
      ) : null}
    </span>
  );
}

function panelStyle(compact: boolean): CSSProperties {
  return {
    marginBottom: compact ? 4 : 10,
    padding: compact ? "2px 0" : "4px 0",
    background: "transparent",
    minWidth: 0,
  };
}

function rowStyle(compact: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: compact ? 5 : 8,
    flexWrap: compact ? "nowrap" : "wrap",
    overflowX: compact ? "auto" : undefined,
    paddingBottom: compact ? 2 : undefined,
    WebkitOverflowScrolling: compact ? "touch" : undefined,
  };
}

function categoryRowStyle(compact: boolean, compactEnglish = false): CSSProperties {
  if (!compact) return rowStyle(false);
  return {
    display: "grid",
    gridTemplateColumns: compactEnglish ? ".6fr 1fr 1.2fr 1.1fr .9fr" : "repeat(5, minmax(0, 1fr))",
    gap: 5,
  };
}

function separatorStyle(compact: boolean): CSSProperties {
  return {
    height: 1,
    background: "#edf0e8",
    margin: compact ? "3px 0" : "10px 0",
  };
}

function pillStyle(active: boolean, compact: boolean, compactEnglish = false): CSSProperties {
  return {
    border: "1px solid transparent",
    background: active ? "#e8f3e5" : "transparent",
    color: active ? "#2f673a" : "#435341",
    borderRadius: 8,
    padding: compactEnglish ? "5px 3px" : compact ? "5px 7px" : "7px 14px",
    fontSize: compact ? 13 : 15,
    fontWeight: active ? 650 : 550,
    cursor: "pointer",
    lineHeight: compact ? 1.15 : 1.3,
    minHeight: 44,
    whiteSpace: compactEnglish ? "nowrap" : "normal",
    minWidth: 0,
    overflowWrap: "anywhere",
    textAlign: "center",
  };
}

function rowLabelStyle(active: boolean, compact: boolean): CSSProperties {
  if (!compact) return pillStyle(active, false);
  return {
    ...pillStyle(active, true),
    minHeight: 44,
    padding: "4px 9px",
    whiteSpace: "nowrap",
    flex: "0 0 auto",
  };
}

function chipWrapperStyle(compact: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: compact ? 0 : 4,
    marginRight: compact ? 0 : 3,
    marginBottom: compact ? 0 : 4,
    flex: "0 0 auto",
  };
}

function chipButtonStyle(active: boolean, compact: boolean, webTypography = false): CSSProperties {
  return {
    border: "1px solid transparent",
    background: active ? "#e8f3e5" : "transparent",
    color: active ? "#2f673a" : "#435341",
    borderRadius: 8, minHeight: 44,
    padding: compact ? "5px 10px" : "7px 13px",
    fontSize: `var(--app-category-font-size, ${compact ? 13 : 15}px)`,
    fontWeight: `var(--app-category-font-weight, ${active ? 650 : webTypography && !compact ? 550 : 500})`,
    cursor: "pointer",
    lineHeight: compact ? 1.15 : 1.3,
    whiteSpace: "nowrap",
    boxShadow: "none",
    touchAction: compact ? "pan-x" : undefined,
    userSelect: compact ? "none" : undefined,
    WebkitUserSelect: compact ? "none" : undefined,
    WebkitTouchCallout: compact ? "none" : undefined,
  };
}

const deleteButtonStyle: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#b7b7b7",
  cursor: "pointer",
  fontSize: 13,
  padding: 0,
  lineHeight: 1,
};

function addButtonStyle(compact: boolean): CSSProperties {
  return {
    flex: "0 0 auto",
    minWidth: 44,
    minHeight: 44,
    border: "1px dashed #cbdcc2",
    background: "#fbfdf9",
    color: "#428344",
    borderRadius: 8,
    padding: compact ? "4px 9px" : "5px 10px",
    cursor: "pointer",
    fontSize: compact ? 16 : 14,
    lineHeight: 1.15,
  };
}

const dialogBackdropStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 10000,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  boxSizing: "border-box",
  padding: "16px 12px calc(16px + var(--app-safe-area-bottom, 0px))",
  background: "rgba(28, 38, 27, 0.32)",
};

const dialogPanelStyle: CSSProperties = {
  maxHeight: "100%",
  boxSizing: "border-box",
  overflowY: "auto",
  width: "min(100%, 420px)",
  borderRadius: 20,
  border: "1px solid #dfe8da",
  background: "#fff",
  padding: 16,
  boxShadow: "0 18px 46px rgba(25, 39, 24, 0.24)",
};

const dialogTitleStyle: CSSProperties = {
  color: "#243524",
  fontSize: "var(--app-dialog-title-size, 17px)",
  fontWeight: "var(--app-dialog-title-weight, 650)",
  lineHeight: 1.35,
  overflowWrap: "anywhere",
};

const dialogDangerButtonStyle: CSSProperties = {
  minHeight: 46,
  border: "1px solid #efd5d2",
  borderRadius: 13,
  background: "#fff8f7",
  color: "#ad5049",
  fontSize: "var(--app-dialog-button-size, 14px)",
  fontWeight: "var(--app-dialog-button-weight, 600)",
  padding: "0 13px",
};

const dialogSecondaryButtonStyle: CSSProperties = {
  minHeight: 46,
  border: "1px solid #dbe6d7",
  borderRadius: 13,
  background: "#fff",
  color: "#657264",
  fontSize: "var(--app-dialog-button-size, 14px)",
  fontWeight: "var(--app-dialog-button-weight, 600)",
  padding: "0 13px",
};

const dialogPrimaryButtonStyle: CSSProperties = {
  minHeight: 46,
  border: "1px solid #3f7d3d",
  borderRadius: 13,
  background: "#3f7d3d",
  color: "#fff",
  fontSize: "var(--app-dialog-button-size, 14px)",
  fontWeight: "var(--app-dialog-button-weight, 600)",
  padding: "0 13px",
};

const dialogFieldStyle: CSSProperties = {
  display: "grid",
  gap: 8,
  marginTop: 14,
  color: "#657264",
  fontSize: "var(--app-dialog-body-size, 14px)",
};

const dialogInputStyle: CSSProperties = {
  width: "100%",
  minHeight: 48,
  boxSizing: "border-box",
  border: "1px solid #bdcfb8",
  borderRadius: 13,
  padding: "0 13px",
  color: "#263526",
  background: "#fff",
  fontSize: "var(--app-dialog-input-size, 16px)",
  outline: "none",
};

const dialogActionRowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  marginTop: 14,
  flexWrap: "wrap",
};
