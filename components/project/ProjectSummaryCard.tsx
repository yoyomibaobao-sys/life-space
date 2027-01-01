"use client";

import Link from "next/link";
import {
  cloneElement,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import LocalBlobImage from "@/components/local/LocalBlobImage";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import { EndedMark, HelpMark, useWeb } from "@/components/ui/WebCards";
import { compactCategory } from "@/components/ui/AppCardContext";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import UiIcon, { type UiIconName } from "@/components/ui/UiIcon";
import MobileArchiveTaxonomyInline from "@/components/archive/MobileArchiveTaxonomyInline";
import type { ArchiveCategory } from "@/lib/archive-categories";
import type { GroupTagItem, SubTagItem } from "@/lib/archive-page-types";
import type { ArchiveCategoryDepths } from "@/lib/archive-category-settings";
import { useLanguage } from "@/lib/i18n/useLanguage";
import styles from "@/components/project/ProjectSummaryCard.module.css";

type ProjectCover =
  | { kind: "url"; mediaId?: string | null; url: string }
  | { kind: "blob"; mediaId?: string | null; blob: Blob }
  | null;

type InlineTaxonomyActionProps = {
  category: ArchiveCategory;
  subTagId?: string | null;
  groupTagId?: string | null;
  subTags: SubTagItem[];
  groupTags: GroupTagItem[];
  categoryDepths?: ArchiveCategoryDepths;
  allowTaxonomyEdit?: boolean;
  isPublic?: boolean;
  onTogglePublic?: () => void;
  onChangeCategory: (value: string) => void;
  onChangeGroup: (value: string) => void;
};

export type AndroidOwnerPresentation = {
  warmArchiveId?: string;
  privateLabel: string | null;
  help?: string | null;
};

type Props = {
  androidOwner?: AndroidOwnerPresentation;
  href?: string;
  onOpen?: () => void;
  ariaLabel: string;
  cover: ProjectCover;
  imageAlt: string;
  fallbackIcon: UiIconName;
  categoryLabel: string;
  showCategoryBadge?: boolean;
  title: string;
  systemName?: string | null;
  locationText?: string | null;
  webHelp?: string | null;
  helpLabel?: string | null;
  endedLabel?: string | null;
  ended?: boolean;
  unread?: boolean;
  reserveEmptyLine?: boolean;
  latestText?: string | null;
  latestTime?: string | null;
  visibilityLabel?: string | null;
  storageLabel?: string | null;
  classificationText?: string | null;
  classificationSlot?: ReactNode;
  showClassification?: boolean;
  followerCount?: number | null;
  recordCount?: number | null;
  durationDays?: number | null;
  ownerLine?: ReactNode;
  actionSlot?: ReactNode;
  bottomActionSlot?: ReactNode;
  /** My Space owner cards use a compact one-line title and status beneath the menu. */
  compactOwnerHeader?: boolean;
  stableCover?: boolean | "pending";
};

export default function ProjectSummaryCard(props: Props) {
  const { t, language } = useLanguage();
  const web = useWeb();
  const helpLabel = props.helpLabel === t.archive_workspace.help_resolved ? null : props.helpLabel;
  const webHelp = props.webHelp === "resolved" ? null : props.webHelp ?? (helpLabel ? "open" : null);
  const owner = props.androidOwner;
  const help = owner?.help;
  const visibility = owner ? owner.privateLabel : props.visibilityLabel;
  const taxonomyAction = getInlineTaxonomyAction(props.actionSlot);
  const displayActionSlot = taxonomyAction && isValidElement(props.actionSlot)
    ? cloneElement(
        props.actionSlot as ReactElement<InlineTaxonomyActionProps>,
        { allowTaxonomyEdit: false },
      )
    : props.actionSlot;
  const inlineTaxonomy = taxonomyAction ? (
    <>
      <MobileArchiveTaxonomyInline
        androidOwner={Boolean(owner)}
        category={taxonomyAction.category}
        subTagId={taxonomyAction.subTagId}
        groupTagId={taxonomyAction.groupTagId}
        subTags={taxonomyAction.subTags}
        groupTags={taxonomyAction.groupTags}
        maxDepth={taxonomyAction.categoryDepths?.[taxonomyAction.category] || 3}
        onChangeCategory={taxonomyAction.onChangeCategory}
        onChangeGroup={taxonomyAction.onChangeGroup}
      />
    </>
  ) : null;
  const effectiveClassificationSlot = props.classificationSlot || inlineTaxonomy;
  const hasClassification = Boolean(
    props.showClassification ||
    props.classificationText || effectiveClassificationSlot,
  );
  const stats = (
    <span className={styles.stats} data-web-stats={web || undefined}
      style={!web && !owner ? {display:"flex", alignItems:"center", justifyContent:"space-between", width:"100%", gap:4} : undefined}>
      <ProjectMetaLine
        cardFollowerCount
        followerCount={props.followerCount}
        recordCount={props.recordCount}
        durationDays={props.durationDays}
        ended={Boolean(props.ended)}
        order={["follow", "record", "duration"]}
        style={{ flexWrap: "nowrap", gap: "3px 8px", fontSize: 11.5 }}
      />
      {(web || !owner) && <HelpMark state={webHelp} />}
    </span>
  );

  const visibilityNode = visibility ? (
    taxonomyAction?.onTogglePublic ? (
      <button type="button" className={styles.visibility} data-no-card-nav="true"
        aria-label={taxonomyAction.isPublic ? t.archive_workspace.set_private : t.archive_workspace.set_public}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); taxonomyAction.onTogglePublic?.(); }}>
        {visibility}
      </button>
    ) : <span className={styles.visibility}>{visibility}</span>
  ) : null;
  const storageNode = props.storageLabel ? <span className={styles.storage}>{props.storageLabel}</span> : null;
  const actionNode = displayActionSlot ? (
    <span className={styles.actionSlot} data-no-card-nav="true"
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}>
      {displayActionSlot}
    </span>
  ) : null;

  const content = (
    <>
      <span className={styles.media}>
        {props.stableCover ? <StableProjectCover pending={props.stableCover === "pending"} cover={props.cover} alt={props.imageAlt} fallbackIcon={props.fallbackIcon} /> : props.cover?.kind === "url" ? (
          <img
            src={props.cover.url}
            alt={props.imageAlt}
            loading="lazy"
            className={styles.image}
          />
        ) : props.cover?.kind === "blob" ? (
          <LocalBlobImage
            blob={props.cover.blob}
            alt={props.imageAlt}
            style={{ width: "100%", height: "100%", display: "block", objectFit: "cover" }}
          />
        ) : (
          <UiIcon name={props.fallbackIcon} size={29} strokeWidth={1.6} />
        )}
        {web && owner && props.ended && props.endedLabel ? (
          <span className={styles.ownerEnded}>{props.endedLabel}</span>
        ) : null}
        {web && !owner && props.ended && props.endedLabel && <span className="web-ended">{props.endedLabel}</span>}
        {props.showCategoryBadge !== false ? (
          <span data-summary-category className={styles.category}>{web ? compactCategory(props.categoryLabel) : props.categoryLabel}</span>
        ) : null}
      </span>

      <span className={styles.body} data-app-owner={owner ? "true" : undefined}>
        {owner ? (
          <span className={styles.compactTitleGrid} data-project-owner-compact-header="true">
            <strong className={styles.title} title={props.title}>{props.title}</strong>
            <span className={styles.ownerActions}>
              {props.unread && <span className={styles.unread} aria-hidden="true" />}
              {visibilityNode}
              {help === "open" ? (
                <span role="img" className={styles.ownerHelp}
                  aria-label={language === "zh" ? "求助中" : "Help requested"}
                  style={{color: "#A56A37"}}>
                  <UiIcon name="help-circle" size={16} />
                </span>
              ) : null}
              {!web && props.ended && props.endedLabel ? <EndedMark /> : null}
            </span>
          </span>
        ) : web && Boolean(props.compactOwnerHeader) ? (
          <span className="web-compact-title">
            <strong className={styles.title} title={props.title}>{props.title}</strong>
            {visibilityNode}{storageNode}{actionNode}
          </span>
        ) : props.compactOwnerHeader ? (
          <span className={styles.compactTitleGrid} data-project-owner-compact-header="true">
            <strong className={styles.title} title={props.title}>{props.title}</strong>
            {actionNode}
            <span className={styles.compactVisibilityRow}>
              {visibilityNode}
              {storageNode}
            </span>
            <span className={styles.compactHelpRow}>
              {web && helpLabel ? <span className={styles.help}>{helpLabel}</span> : null}
              {props.unread ? <span className={styles.unread} aria-hidden="true" /> : null}
            </span>
          </span>
        ) : (
          <span className={styles.titleRow}>
            <span className={styles.identity}>
              <strong data-summary-title className={styles.title} title={props.title}>{props.title}</strong>
              {visibilityNode}
              {storageNode}
            </span>
            <span className={styles.titleActions}>
              {props.unread ? <span className={styles.unread} aria-hidden="true" /> : null}
              {actionNode}
            </span>
          </span>
        )}

        {props.locationText?.trim() ? <span className={styles.location}>{props.locationText.trim()}</span> : null}
        <InlineRecordSummary text={props.androidOwner && props.storageLabel ? props.storageLabel : props.latestText} time={props.latestTime}
          ownerDate={Boolean(owner)} reserveEmptyLine={Boolean(owner || props.reserveEmptyLine)} className={styles.update} />

        {owner || hasClassification ? (
          <span className={styles.classification}>
            {effectiveClassificationSlot ? (
              <span
                className={styles.classificationSlot}
                data-no-card-nav="true"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
              >
                {effectiveClassificationSlot}
              </span>
            ) : (
              <>
                {props.classificationText ? (
                  <span className={styles.classificationText}>{props.classificationText}</span>
                ) : null}
              </>
            )}
          </span>
        ) : (
          stats
        )}

        <span className={styles.footer}>
          {owner || hasClassification ? stats : <span className={styles.owner}>{props.ownerLine}</span>}
          {owner && actionNode}
          {!owner && !web && props.ended && props.endedLabel ? (
            <span style={{display: "inline-flex", flexShrink: 0, marginInlineStart: "auto"}}>
              <EndedMark />
            </span>
          ) : null}
        </span>
      </span>
      {props.bottomActionSlot ? <span className={styles.bottomAction} data-no-card-nav="true" onClick={event => { event.preventDefault(); event.stopPropagation(); }}>{props.bottomActionSlot}</span> : null}
    </>
  );

  if (props.href) {
    return (
      <Link
        href={props.href}
        aria-label={props.ariaLabel}
        className={styles.card}
        data-compact-owner-header={props.compactOwnerHeader ? "true" : undefined}
        data-ended={props.ended ? "true" : "false"}
        onClick={props.onOpen}
      >
        {content}
      </Link>
    );
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return;
    if (!props.onOpen || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    props.onOpen();
  }

  return (
    <article
      data-owner-timeline={props.androidOwner?.warmArchiveId}
      role={props.onOpen ? "link" : undefined}
      tabIndex={props.onOpen ? 0 : undefined}
      aria-label={props.ariaLabel}
      className={styles.card}
      data-compact-owner-header={props.compactOwnerHeader ? "true" : undefined}
      data-ended={props.ended ? "true" : "false"}
      onClick={props.onOpen}
      onKeyDown={handleKeyDown}
    >
      {content}
    </article>
  );
}

function StableProjectCover({ cover, alt, fallbackIcon, pending }: { pending: boolean; cover: ProjectCover; alt: string; fallbackIcon: UiIconName }) {
  const slot = useRef<HTMLSpanElement>(null);
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    if (nearby || !slot.current) return;
    if (typeof IntersectionObserver === "undefined") { setNearby(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNearby(true);
        observer.disconnect();
      }
    }, {rootMargin:"300px 0px"});
    observer.observe(slot.current);
    return () => observer.disconnect();
  }, [nearby]);
  const remote = cover?.kind === "url" ? cover.url : null;
  // Let the browser use an already cached URL on first paint. Keep the
  // current image mounted while a replacement is being decoded.
  const [display, setDisplay] = useState<string | null>(remote);
  const [failed, setFailed] = useState(false);
  const mediaId = cover?.mediaId;
  const current = useRef<{ url: string; owned: boolean; mediaId?: string | null } | null>(
    remote ? { url: remote, owned: false, mediaId } : null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const blob = cover?.kind === "blob" ? cover.blob : null;
  useEffect(() => {
    if (!nearby) return;
    // One media row may arrive first as a cached blob, then as a new signed URL.
    if (mediaId && current.current?.mediaId === mediaId && current.current.url !== brokenUrl) return;
    if (blob && current.current?.owned && current.current.url === brokenUrl && current.current.mediaId === mediaId) return;
    if (remote && (current.current?.url === remote || remote === brokenUrl)) return;
    setFailed(false);
    let cancelled = false;
    let owned = false;
    let next: string | null = remote;
    if (blob) {
      try { next = URL.createObjectURL(blob); owned = true; } catch { setFailed(true); return; }
    }
    if (!next) {
      if (current.current?.owned) URL.revokeObjectURL(current.current.url);
      current.current = null;
      setDisplay(null);
      return;
    }
    const image = new Image();
    const candidate = next;
    image.onload = () => {
      if (cancelled) return;
      const old = current.current;
      current.current = { url: candidate, owned, mediaId };
      setDisplay(candidate);
      if (old?.owned) URL.revokeObjectURL(old.url);
    };
    image.onerror = () => { if (!cancelled) setFailed(true); };
    image.src = candidate;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
      if (owned && current.current?.url !== candidate) URL.revokeObjectURL(candidate);
    };
  }, [remote, blob, nearby, mediaId, brokenUrl]);
  useEffect(() => () => {
    if (current.current?.owned) URL.revokeObjectURL(current.current.url);
    current.current = null;
  }, []);
  return <span ref={slot} style={{display:"grid",gridTemplate:"100% / 100%",placeItems:"center",width:"100%",height:"100%"}}>
    {display ? <img src={display} loading="lazy" decoding="async" alt={alt} className={styles.image}
      onError={() => { setBrokenUrl(display); setDisplay(null); setFailed(true); }} />
      : !pending && (failed || (!remote && !blob)) ? <UiIcon name={fallbackIcon} size={29} strokeWidth={1.6} /> : null}
  </span>;
}

function getInlineTaxonomyAction(actionSlot: ReactNode) {
  if (!isValidElement(actionSlot)) return null;
  const element = actionSlot as ReactElement<Partial<InlineTaxonomyActionProps>>;
  const action = element.props;
  if (
    !action.category ||
    !Array.isArray(action.subTags) ||
    !Array.isArray(action.groupTags) ||
    typeof action.onChangeCategory !== "function" ||
    typeof action.onChangeGroup !== "function"
  ) {
    return null;
  }

  return action as InlineTaxonomyActionProps;
}
