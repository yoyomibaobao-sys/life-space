"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import {
  archiveCategoryOptions,
  getArchiveCategoryLabel,
  type ArchiveCategory,
} from "@/lib/archive-categories";
import SystemNameSelector, { type SystemNameSelectorCandidate } from "@/components/archive/SystemNameSelector";
import { filterSystemNameCandidates, resolveExactSystemNameCandidate, type SystemNameSelection } from "@/lib/system-name-candidates";
import { useLanguage } from "@/lib/i18n/useLanguage";
import type { ArchiveProjectView } from "@/components/archive-ui/types";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import UiIcon from "@/components/ui/UiIcon";

export type ArchiveProfileEditableField =
  | "title"
  | "category"
  | "systemName"
  | "source"
  | "note"
  | "archiveSummary";

export type ArchiveProfileRow = {
  label: string;
  value?: ReactNode;
  field?: ArchiveProfileEditableField;
  content?: ReactNode;
  expandedContent?: boolean;
};

export type ArchiveSystemNameCandidate = SystemNameSelectorCandidate;

export type ArchiveProfileFormValues = {
  title: string;
  category: ArchiveCategory;
  systemName: string;
  source: string;
  note: string;
  archiveSummary: string;
};

export type ArchiveProfileSystemNameValue = SystemNameSelection;

export type ArchiveProfileFieldSave =
  | { field: "title"; value: string }
  | { field: "category"; value: ArchiveCategory }
  | { field: "systemName"; value: ArchiveProfileSystemNameValue }
  | { field: "source"; value: string }
  | { field: "note"; value: string }
  | { field: "archiveSummary"; value: string };

export type ArchiveProfileEditorConfig = {
  values: ArchiveProfileFormValues;
  onSaveField: (change: ArchiveProfileFieldSave) => Promise<void> | void;
  systemNameMode?: "candidate" | "text";
  systemNameCandidates?: ArchiveSystemNameCandidate[];
  systemNameCandidatesLoading?: boolean;
  systemNameHint?: ReactNode;
};

type Props = {
  project: ArchiveProjectView;
  eyebrow?: ReactNode;
  latestUpdateText?: string;
  recordCountText?: string;
  durationText?: string;
  encyclopediaHref?: string | null;
  linkSystemNameInAttributes?: boolean;
  actionSlot?: ReactNode;
  hint?: string;
  profileRows?: ArchiveProfileRow[];
  profileActions?: ReactNode;
  profileExtra?: ReactNode;
  profileEditor?: ArchiveProfileEditorConfig;
  profileAlwaysOpen?: boolean;
  showSystemNameInTitle?: boolean;
  showPageChrome?: boolean;
};

export default function ArchiveDetailHeaderView({
  project,
  eyebrow,
  latestUpdateText,
  recordCountText,
  durationText,
  encyclopediaHref,
  linkSystemNameInAttributes = true,
  actionSlot,
  hint,
  profileRows = [],
  profileActions,
  profileExtra,
  profileEditor,
  profileAlwaysOpen = false,
  showSystemNameInTitle = true,
  showPageChrome = true,
}: Props) {
  const { language, t } = useLanguage();
  const copy = t.archive;
  const [profileOpen, setProfileOpen] = useState(profileAlwaysOpen);
  const [editingField, setEditingField] = useState<ArchiveProfileEditableField | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [categoryDraft, setCategoryDraft] = useState<ArchiveCategory>(project.category);
  const [selectedSystemCandidate, setSelectedSystemCandidate] =
    useState<ArchiveSystemNameCandidate | null>(null);
  const [fieldError, setFieldError] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  const [savingField, setSavingField] = useState<ArchiveProfileEditableField | null>(null);
  const [compactProfile, setCompactProfile] = useState(false);
  const cancelEditRef = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    const sync = () => setCompactProfile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const categoryItems = [
    project.categoryLabel,
    project.subcategoryLabel,
    project.groupLabel,
  ].filter(Boolean) as string[];
  const summaryItems = [recordCountText, durationText, latestUpdateText].filter(Boolean) as string[];
  const hasStructuredSummary =
    project.recordCount !== undefined ||
    project.durationDays !== undefined ||
    Boolean(project.latestTime);

  const systemNameMode = profileEditor?.systemNameMode || "candidate";
  const systemCandidates = useMemo(() => profileEditor?.systemNameCandidates || [], [profileEditor?.systemNameCandidates]);
  const guideChanged = editingField === "systemName" &&
    textDraft.trim() !== (profileEditor?.values.systemName ?? "").trim();
  const showGuideSuggestions = guideChanged && guideOpen && systemNameMode === "candidate";
  const filteredSystemCandidates = useMemo(() =>
    showGuideSuggestions && !profileEditor?.systemNameCandidatesLoading
      ? filterSystemNameCandidates(systemCandidates, textDraft, project.category) : [],
  [showGuideSuggestions, profileEditor?.systemNameCandidatesLoading, systemCandidates, textDraft, project.category]);
  const hasExactSystemCandidate = guideChanged && systemCandidates.some(
    (candidate) => candidate.label.trim().toLowerCase() === textDraft.trim().toLowerCase()
  );

  function beginFieldEdit(field: ArchiveProfileEditableField) {
    if (!profileEditor || editingField || profileRows.some(row => row.expandedContent)) return;
    setGuideOpen(field === "systemName");

    cancelEditRef.current = false;
    setFieldError("");
    setSelectedSystemCandidate(null);
    setEditingField(field);

    if (field === "category") {
      setCategoryDraft(profileEditor.values.category);
      return;
    }

    if (field === "title") setTextDraft(profileEditor.values.title);
    if (field === "systemName") setTextDraft(profileEditor.values.systemName);
    if (field === "source") setTextDraft(profileEditor.values.source);
    if (field === "note") setTextDraft(profileEditor.values.note);
    if (field === "archiveSummary") setTextDraft(profileEditor.values.archiveSummary);
  }

  function cancelFieldEdit() {
    setEditingField(null);
    setFieldError("");
    setTextDraft("");
    setSelectedSystemCandidate(null);
  }

  function cancelFieldEditFromInput() {
    cancelEditRef.current = true;
    cancelFieldEdit();
  }

  async function saveField() {
    const activeField = editingField;
    if (activeField === "systemName" && !guideChanged && !selectedSystemCandidate && textDraft.trim()) {
      cancelFieldEdit();
      return;
    }
    if (activeField === "systemName" && profileEditor?.systemNameCandidatesLoading) return;
    if (!profileEditor || !activeField || savingField || cancelEditRef.current) return;

    setFieldError("");
    setSavingField(activeField);

    try {
      if (activeField === "title") {
        const value = textDraft.trim();
        if (!value) {
          setFieldError(copy.project_name_empty);
          return;
        }
        await profileEditor.onSaveField({ field: "title", value });
      } else if (activeField === "category") {
        const value = categoryDraft;
        await profileEditor.onSaveField({ field: "category", value });
      } else if (activeField === "systemName") {
        const nextCandidate = selectedSystemCandidate || resolveExactSystemNameCandidate(systemCandidates, textDraft);
        const value = (nextCandidate?.label || textDraft).trim();
        if (!value) {
          setFieldError(copy.system_name_empty);
          return;
        }
        await profileEditor.onSaveField({
          field: "systemName",
          value: {
            name: value,
            candidateId: nextCandidate?.id || null,
            category: nextCandidate?.category,
            isNewCandidate: systemNameMode === "candidate" && !nextCandidate,
          },
        });
      } else if (activeField === "source") {
        await profileEditor.onSaveField({ field: "source", value: textDraft.trim() });
      } else if (activeField === "note") {
        await profileEditor.onSaveField({ field: "note", value: textDraft.trim() });
      } else if (activeField === "archiveSummary") {
        await profileEditor.onSaveField({ field: "archiveSummary", value: textDraft.trim() });
      }

      cancelFieldEdit();
    } catch (err) {
      setFieldError(t.error);
    } finally {
      setSavingField(null);
    }
  }

  function handleTextKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === "Escape" && !savingField) {
      event.preventDefault();
      cancelFieldEditFromInput();
      return;
    }

    if (!event.nativeEvent.isComposing && event.key === "Enter" && event.currentTarget instanceof HTMLInputElement) {
      event.preventDefault();
      void saveField();
    }
  }

  function handleNoteKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && !savingField) {
      event.preventDefault();
      cancelFieldEditFromInput();
      return;
    }

    if (!event.nativeEvent.isComposing && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void saveField();
    }
  }

  function renderFieldEditor(field: ArchiveProfileEditableField) {
    if (field === "category") {
      return (
        <div style={cellEditorStyle}>
          <select
            value={categoryDraft}
            required
            aria-label={copy.category_required}
            onChange={(event) => {
              const nextCategory = event.target.value as ArchiveCategory;
              setCategoryDraft(nextCategory);

            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !savingField) {
                event.preventDefault();
                cancelFieldEditFromInput();
              }
            }}
            autoFocus
            style={profileInputStyle}
          >
            {archiveCategoryOptions.map((option) => (
              <option
                key={option.value}
                value={option.value}
              >
                {getArchiveCategoryLabel(option.value, language)}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (field === "systemName") {
      return (
        <div style={cellEditorStyle}>
          <SystemNameSelector
            value={textDraft}
            onChange={(event) => {
              setTextDraft(event);
              setSelectedSystemCandidate(null);
            }}
            candidates={systemNameMode === "candidate" ? filteredSystemCandidates : []}
            suggestionsOpen={showGuideSuggestions && (filteredSystemCandidates.length > 0 || !!profileEditor?.systemNameCandidatesLoading)}
            selectedValue={selectedSystemCandidate?.label || ""}
            hasExactMatch={hasExactSystemCandidate}
            onSelect={(candidate) => {
              const nextCandidate = { ...candidate };
              setSelectedSystemCandidate(nextCandidate);
              setTextDraft(candidate.label);
            }}
            onSuggestionsOpenChange={setGuideOpen}
            allowCustom={false}
            inlineSuggestions
            onKeyDown={handleTextKeyDown}
            autoFocus
            required
            showCategory
            loading={profileEditor?.systemNameCandidatesLoading}
            placeholder={copy.guide_selector_placeholder}
            inputStyle={profileInputStyle}
            panelStyle={candidatePanelStyle}
            optionStyle={(candidate, selected) => candidateButtonStyle(selected)}
            emptyStyle={candidateEmptyStyle}
            idleText={copy.candidate_idle}
            emptyText=""
          />
          {guideChanged && systemNameMode === "candidate" && !profileEditor?.systemNameCandidatesLoading &&
            textDraft.trim() && !selectedSystemCandidate && !hasExactSystemCandidate &&
            !resolveExactSystemNameCandidate(systemCandidates, textDraft) &&
            <span role="status" style={{fontSize:13,color:"#45663f",overflowWrap:"anywhere"}}>
              {language === "zh" ? "无匹配，「" + textDraft.trim() + "」加入系统候选指引名。" : "No match. “" + textDraft.trim() + "” will be added as a guide candidate."}
            </span>}
          {guideChanged && systemNameMode === "text" && profileEditor?.systemNameHint ? (
            <span style={profileFloatingHintStyle}>{profileEditor.systemNameHint}</span>
          ) : null}

        </div>
      );
    }

    if (field === "note" || field === "archiveSummary") {
      return (
        <div style={cellEditorStyle}>
          <textarea
            value={textDraft}
            onChange={(event) => setTextDraft(event.target.value)}
            onKeyDown={handleNoteKeyDown}
            autoFocus
            rows={1}
            style={profileInlineTextareaStyle}
          />
        </div>
      );
    }

    return (
      <div style={cellEditorStyle}>
        <input
          value={textDraft}
          onChange={(event) => setTextDraft(event.target.value)}
          onKeyDown={handleTextKeyDown}
          autoFocus
          style={profileInputStyle}
        />
      </div>
    );
  }

  return (
    <section style={headerStyle}>
      {showPageChrome ? (
        <>
      <div style={topRowStyle}>
        <div style={titleWrapStyle}>
          {eyebrow ? (
            profileAlwaysOpen ? (
              <span style={eyebrowStaticStyle}>{eyebrow}</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((open) => !open);
                  cancelFieldEdit();
                }}
                style={eyebrowButtonStyle}
                aria-expanded={profileOpen}
                title={copy.open_project_archive}
              >
                {eyebrow}
              </button>
            )
          ) : null}
          <span style={projectIdentityStyle}>
            <span style={titleTextDisplayStyle}>
              {project.title}
            </span>
            {showSystemNameInTitle && project.systemName ? <span style={titleDividerStyle}> · </span> : null}
            {showSystemNameInTitle && project.systemName && encyclopediaHref ? (
              <a href={encyclopediaHref} style={systemNameLinkStyle}>
                {project.systemName}
              </a>
            ) : showSystemNameInTitle && project.systemName ? (
              <span style={systemNameStyle}>{project.systemName}</span>
            ) : null}
            {project.storageLabel ? (
              <span
                role="img"
                aria-label={project.storageTone === "device" ? copy.local_project : copy.cloud_project}
                title={project.storageTone === "device" ? copy.local_project : copy.cloud_project}
                style={storageIconStyle(project.storageTone)}
              >
                <ArchiveStorageIcon tone={project.storageTone} />
              </span>
            ) : null}
          </span>
        </div>

        <div style={statusWrapStyle}>
          {project.visibilityLabel ? (
            <span style={visibilityBadgeStyle(project.visibilityTone)}>{project.visibilityLabel}</span>
          ) : null}
          {actionSlot}
        </div>
      </div>

      <div style={metaRowStyle}>
        <div style={categoryRowStyle}>
          {categoryItems.map((item) => (
            <span key={item} style={categoryChipStyle}>
              {item}
            </span>
          ))}
        </div>
        {hasStructuredSummary ? (
          <ProjectMetaLine
            recordCount={project.recordCount}
            durationDays={project.durationDays}
            ended={Boolean(project.ended)}
            updatedAt={project.latestTime}
            className={undefined}
          />
        ) : summaryItems.length ? (
          <div style={summaryStyle}>
            {summaryItems.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        ) : null}
      </div>

      {hint ? <div style={hintStyle}>{hint}</div> : null}
        </>
      ) : actionSlot ? (
        <div style={statusWrapStyle}>{actionSlot}</div>
      ) : null}

      {profileAlwaysOpen || profileOpen ? (
        <>
          <div style={{
            ...profilePanelStyle,
            ...(compactProfile ? compactProfilePanelStyle : {}),
          }}>
            {profileRows.map((row) => {
              const locked = editingField ? editingField !== row.field : !row.expandedContent && profileRows.some(item => item.expandedContent);
              const editable = Boolean(profileEditor && row.field && !locked);
              const editing = editingField === row.field;
              const meta = !row.field && !row.content;
              return (
                <div
                  key={row.label}
                  inert={locked || undefined}
                  onClickCapture={locked ? event => { event.preventDefault(); event.stopPropagation(); } : undefined}
                  data-attribute-row={row.expandedContent ? "expanded" : "normal"}
                  role={editable && !editing ? "button" : undefined}
                  tabIndex={editable && !editing ? 0 : undefined}
                  onClick={() => {
                    if (editable && row.field && !editing) beginFieldEdit(row.field);
                  }}
                  onKeyDown={(event) => {
                    if (!editable || !row.field || editing) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      beginFieldEdit(row.field);
                    }
                  }}
                  style={{
                    ...profileRowStyle,
                    ...profileRowPrimaryStyle,
                    ...(compactProfile ? compactProfileRowStyle : {}),
                    ...(editable ? profileRowEditableStyle : {}),
                    ...(editing ? profileRowEditingStyle : {}),
                    ...(row.expandedContent ? { gridColumn: "1 / -1", gridTemplateColumns: "minmax(0, 1fr)", width: "100%" } : {}),
                  }}
                >
                  <span style={profileLabelStyle}>{profileEditor ? row.label : row.label.replace(/\s*\*\s*$/, "")}</span>
                  {row.content ? (
                    row.content
                  ) : editing && row.field ? (
                    <div style={{minWidth:0}}>
                      <div inert={!!savingField || undefined}>{renderFieldEditor(row.field)}</div>
                      <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:8}}>
                        <button type="button" disabled={!!savingField} style={editButton} onClick={cancelFieldEditFromInput}>{t.cancel}</button>
                        <button type="button" disabled={!!savingField || (guideChanged && profileEditor?.systemNameCandidatesLoading)} style={{...editButton,background:"#527c46",color:"#fff"}} onClick={()=>void saveField()}>{language === "zh" ? "确认" : "Confirm"}</button>
                      </div>
                    </div>
                  ) : (
                    <span
                      style={{
                        ...profileValueStyle,
                        ...(meta ? profileMetaValueStyle : {}),
                      }}
                    >
                      {linkSystemNameInAttributes && row.field === "systemName" && encyclopediaHref && row.value ? (
                        <a href={encyclopediaHref} style={systemNameLinkStyle} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>{row.value}</a>
                      ) : row.value || copy.not_filled}
                    </span>
                  )}
                  {editing && fieldError ? <span style={profileErrorStyle}>{fieldError}</span> : null}
                  {editing && savingField === row.field ? (
                    <span style={profileSavingStyle}>{copy.saving}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
          {profileActions ? <div style={profileActionsStyle}>{profileActions}</div> : null}
          {profileExtra}
        </>
      ) : null}
    </section>
  );
}

function ArchiveStorageIcon({ tone }: { tone?: "cloud" | "device" }) {
  return (
    <UiIcon
      name={tone === "device" ? "cloud-off" : "cloud"}
      size={16}
      strokeWidth={2}
      style={{ color: tone === "device" ? "#6f7b69" : "#2f6f3a" }}
    />
  );
}

const headerStyle: CSSProperties = {
  border: "1px solid #e4e9df",
  borderRadius: 18,
  background: "#fff",
  padding: "14px 16px 13px",
  boxShadow: "0 8px 28px rgba(30, 48, 29, 0.045)",
  marginBottom: 12,
};

const topRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
};

const titleWrapStyle: CSSProperties = {
  flex: "1 1 260px",
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 0,
};

const titleTextDisplayStyle: CSSProperties = {
  minWidth: 0,
  color: "#1f2d1f",
  fontSize: 21,
  fontWeight: 650,
  lineHeight: 1.2,
  overflowWrap: "anywhere",
};

const projectIdentityStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  flexWrap: "nowrap",
  flex: "0 1 auto",
  minWidth: 0,
  maxWidth: "100%",
};

const eyebrowButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  padding: 0,
  border: 0,
  background: "transparent",
  color: "#71826d",
  fontSize: 12,
  fontWeight: 650,
  lineHeight: 1,
  marginRight: 10,
  cursor: "pointer",
};

const eyebrowStaticStyle: CSSProperties = {
  ...eyebrowButtonStyle,
  cursor: "default",
};

const titleDividerStyle: CSSProperties = {
  margin: "0 4px",
  color: "#9aa493",
  fontWeight: 600,
};

function storageIconStyle(tone?: "cloud" | "device"): CSSProperties {
  const isDevice = tone === "device";

  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "0 0 auto",
    marginLeft: 6,
    color: isDevice ? "#6f7b69" : "#2f6f3a",
    lineHeight: 1,
  };
}

const systemNameStyle: CSSProperties = {
  minWidth: 0,
  color: "#53694d",
  fontWeight: 740,
  fontSize: 21,
  lineHeight: 1.2,
  overflowWrap: "anywhere",
};

const systemNameLinkStyle: CSSProperties = {
  ...systemNameStyle,
  color: "#356f39",
  textDecoration: "underline",
  textUnderlineOffset: 3,
};

const statusWrapStyle: CSSProperties = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "flex-end",
};

const metaRowStyle: CSSProperties = {
  marginTop: 10,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  flexWrap: "wrap",
};

const categoryRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  flexWrap: "wrap",
};

const categoryChipStyle: CSSProperties = {
  padding: "3px 9px",
  borderRadius: 999,
  border: "1px solid #dde8d7",
  background: "#f7fbf4",
  color: "#5e7258",
  fontSize: 12,
  fontWeight: 700,
  lineHeight: 1.35,
};

function visibilityBadgeStyle(tone?: "public" | "private" | "neutral"): CSSProperties {
  if (tone === "neutral") {
    return {
      borderRadius: 999,
      border: "1px solid #d8ddd4",
      background: "#f4f5f2",
      color: "#6d7569",
      fontSize: 12,
      fontWeight: 650,
      lineHeight: 1,
      padding: "5px 8px",
      whiteSpace: "nowrap",
    };
  }

  return {
    borderRadius: 999,
    border: tone === "public" ? "1px solid #b7dfbb" : "1px solid #ddd",
    background: tone === "public" ? "#f1fff1" : "#fff",
    color: tone === "public" ? "#2f8f2f" : "#777",
    fontSize: 12,
    fontWeight: 650,
    lineHeight: 1,
    padding: "5px 8px",
    whiteSpace: "nowrap",
  };
}

const summaryStyle: CSSProperties = {
  display: "flex",
  gap: 10,
  flexWrap: "wrap",
  color: "#6f7b69",
  fontSize: 13,
  lineHeight: 1.5,
};

const hintStyle: CSSProperties = {
  marginTop: 8,
  color: "#8a9584",
  fontSize: 12,
  lineHeight: 1.6,
};

const profilePanelStyle: CSSProperties = {
  marginTop: 12,
  borderTop: "1px solid #e8eee3",
  paddingTop: 11,
  display: "grid",
  gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
  columnGap: 22,
  rowGap: 7,
  alignItems: "flex-start",
};

const compactProfilePanelStyle: CSSProperties = {
  gridTemplateColumns: "minmax(0, 1fr)",
  marginTop: 0,
  paddingTop: 0,
  borderTop: 0,
  columnGap: 0,
  rowGap: 0,
};

const compactProfileRowStyle: CSSProperties = {
  gridColumn: "1 / -1",
  gridTemplateColumns: "76px minmax(0, 1fr)",
  width: "100%",
  padding: "7px 0",
  borderBottom: "1px solid #f1f3ef",
};

const profileRowStyle: CSSProperties = {
  minWidth: 0,
  maxWidth: "100%",
  border: "none",
  borderRadius: 0,
  background: "transparent",
  padding: "3px 0",
  display: "inline-grid",
  gridTemplateColumns: "76px minmax(0, auto)",
  columnGap: 12,
  rowGap: 3,
  alignItems: "center",
  alignContent: "start",
  outline: "none",
};

const profileRowPrimaryStyle: CSSProperties = {
  gridColumn: "span 6",
  gridTemplateColumns: "88px minmax(0, 1fr)",
  padding: "7px 0",
  borderBottom: "1px solid #f0f3ee",
};


const profileRowEditableStyle: CSSProperties = {
  cursor: "pointer",
};

const profileRowEditingStyle: CSSProperties = {
  cursor: "text",
};

const profileLabelStyle: CSSProperties = {
  color: "#7b8975",
  fontSize: 13,
  fontWeight: 500,
  lineHeight: "23px",
  whiteSpace: "nowrap",
};

const profileValueStyle: CSSProperties = {
  color: "#223020",
  fontSize: 13,
  lineHeight: "23px",
  minHeight: 23,
  minWidth: 0,
  display: "block",
  overflowWrap: "anywhere",
};

const profileMetaValueStyle: CSSProperties = {
  whiteSpace: "nowrap",
  wordBreak: "normal",
};

const profileActionsStyle: CSSProperties = {
  marginTop: 10,
  paddingTop: 10,
  borderTop: "1px solid #eef2ea",
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  justifyContent: "flex-end",
};

const editButton: CSSProperties = { minHeight:36, padding:"6px 14px", borderRadius:20, border:"1px solid #dce4d6", background:"#f8faf5", color:"#42663b", fontSize:14 };

const cellEditorStyle: CSSProperties = {
  display: "grid",
  gap: 4,
  alignContent: "start",
  minWidth: 0,
  minHeight: 23,
  position: "relative",
};

const profileInputStyle: CSSProperties = {
  width: "100%",
  height: 23,
  border: "1px solid #cfdcc8",
  borderRadius: 8,
  padding: "0 7px",
  background: "#fbfdf9",
  color: "#263326",
  outline: "none",
  boxSizing: "border-box",
  fontSize: 13,
};

const profileInlineTextareaStyle: CSSProperties = {
  ...profileInputStyle,
  height: 23,
  padding: "2px 7px",
  resize: "none",
  overflow: "hidden",
  lineHeight: 1.4,
};

const profileFloatingHintStyle: CSSProperties = {
  position: "absolute",
  top: 29,
  left: 0,
  zIndex: 25,
  padding: "5px 8px",
  borderRadius: 8,
  background: "#f7faf2",
  border: "1px solid #e2eadc",
  color: "#6c7b66",
  fontSize: 12,
  lineHeight: 1.4,
  boxShadow: "0 8px 18px rgba(25, 43, 24, 0.08)",
  pointerEvents: "none",
};

const candidatePanelStyle: CSSProperties = {
  position: "static",
  marginTop: 4,
  left: 0,
  right: 0,
  zIndex: 30,
  border: "1px solid #e5eadf",
  borderRadius: 10,
  background: "#fff",
  maxHeight: 160,
  overflow: "auto",
  padding: 6,
  display: "grid",
  gap: 6,
  boxShadow: "0 12px 24px rgba(25, 43, 24, 0.14)",
};

function candidateButtonStyle(active: boolean): CSSProperties {
  return {
    textAlign: "left",
    padding: "7px 9px",
    borderRadius: 8,
    border: active ? "1px solid #4CAF50" : "1px solid transparent",
    background: active ? "#f0fff4" : "#fafafa",
    color: "#263326",
    cursor: "pointer",
    fontSize: 12,
    display: "grid",
    gap: 2,
  };
}

const candidateDescriptionStyle: CSSProperties = {
  color: "#7d8a76",
  fontSize: 11,
  lineHeight: 1.35,
};

const candidateEmptyStyle: CSSProperties = {
  color: "#8a9584",
  fontSize: 12,
  padding: "4px 2px",
};

const profileErrorStyle: CSSProperties = {
  gridColumn: "2 / -1",
  color: "#b4544d",
  fontSize: 12,
};

const profileSavingStyle: CSSProperties = {
  gridColumn: "2 / -1",
  color: "#7d8a76",
  fontSize: 12,
};
