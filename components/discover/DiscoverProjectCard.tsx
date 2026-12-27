"use client";

import Image from "next/image";
import Link from "next/link";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ReviewButton, ShieldBan, type Review } from "@/components/ui/Moderation";
import { useContext, useState, useRef, useEffect } from "react";
import {
  getArchiveCategoryIcon,
  getArchiveCategoryLabel,
} from "@/lib/archive-categories";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";
import { getDurationDays } from "@/lib/follow-utils";
import { getCompactCardLocation } from "@/lib/card-location";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import UiIcon from "@/components/ui/UiIcon";
import { AppCardContext, compactCategory } from "@/components/ui/AppCardContext";
import { EndedMark, HelpMark, useWeb } from "@/components/ui/WebCards";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import verticalCard from "@/components/ui/VerticalFeedCard.module.css";
import styles from "@/components/discover/DiscoverProjectFeed.module.css";
import { useLanguage } from "@/lib/i18n/useLanguage";

export function DiscoverProjectCard({
  item,
  review,
  eager = false,
  showCategoryBadge = true,
  onOpen,
}: {
  item: DiscoveryProjectFeedItem;
  review?: Review;

  eager?: boolean;
  showCategoryBadge?: boolean;
  onOpen?: () => void;
}) {
  const { language, t } = useLanguage();
  const web = useWeb();
  const app = useContext(AppCardContext);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const title = item.archive_title?.trim() || t.discover.unnamed_project;
  const categoryLabel = getArchiveCategoryLabel(item.category, language);
  const categoryIcon = getArchiveCategoryIcon(item.category);
  const durationDays = getDurationDays(
    item.archive_created_at,
    item.archive_ended_at
  );
  const ownerName = item.profile_display_name?.trim() || t.discover.default_grower;
  const projectRegion = item.project_region
    ? getCompactCardLocation({
        city: item.project_region.city_name,
        region: item.project_region.region_name,
        country: item.project_region.country_name,
      })
    : "";
  const profileRegion = getCompactCardLocation({
    city: item.profile_city,
    region: item.profile_region_name,
    country: item.profile_country,
    fallback: item.profile_region,
  });
  const region = projectRegion || profileRegion;
  const cover = item.thumbnail_url && !failedUrls.includes(item.thumbnail_url) ? item.thumbnail_url : item.display_image_url;
  const showImage = cover && !failedUrls.includes(cover);

  const [pending, setPending] = useState<Review | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef({x:0,y:0});
  const suppress = useRef(false);
  function cancel() {
    if (hold.current !== null) clearTimeout(hold.current);
    hold.current = null;
  }
  useEffect(() => {
    setPending(null);
    if (!app || !review) return;
    window.addEventListener("scroll", cancel, true);
    return () => { cancel(); window.removeEventListener("scroll", cancel, true); };
  }, [app, Boolean(review), review?.is_hidden, item.latest_public_record_id]);
  const href = `/archive/${item.archive_id}`;
  const label = `${t.discover.view_project_prefix}${title}`;
  const className = `${styles.card} ${verticalCard.card}`;
  const badge = review?.is_hidden && <span style={{display:"inline-flex",alignItems:"center",whiteSpace:"nowrap",
    color:"#973c26",fontSize:11,marginLeft:app ? "auto" : undefined}}>
    <ShieldBan/>已屏蔽</span>;
  const content = <>
      <div className={`${styles.imageRegion} ${verticalCard.media}`}>
        {showImage ? (
          <Image
            src={cover as string}
            alt={title}
            fill
            unoptimized
            loading={eager ? "eager" : "lazy"}
            sizes="(max-width: 1023px) 50vw, 25vw"
            className={styles.image}
            onError={() => cover && setFailedUrls(previous => [...previous.slice(-1), cover])}
          />
        ) : (
          <div className={styles.imagePlaceholder} aria-hidden="true">
            <UiIcon name={categoryIcon} size={28} strokeWidth={1.6} />
          </div>
        )}

        {showCategoryBadge || (!web && !app && item.has_public_help) ? (
          <div className={styles.imageMeta}>
            {showCategoryBadge ? (
              <span className={styles.categoryChip}>{app || web ? compactCategory(categoryLabel) : categoryLabel}</span>
            ) : null}
            {!web && !app && item.has_public_help ? (
              <span className={styles.statusStack}>
                <span className={styles.helpChip}>{t.discover.help_badge}</span>
              </span>
            ) : null}
          </div>
        ) : null}

        <div className={styles.imageTitleArea}>
          <h2 className={styles.title}>{title}</h2>
        </div>
      </div>

      <div className={`${styles.textRegion} ${verticalCard.copy}`}>
        <div className={styles.body}>
          {app ? (
            <InlineRecordSummary text={item.latest_public_record_note} time={item.public_activity_at} className={styles.summary} />
          ) : (
            <InlineRecordSummary text={item.card_summary} time={item.public_activity_at} className={styles.summary} />
          )}
        </div>

        <div className="web-feed-stats" style={web ? undefined : app ? {display:"flex",alignItems:"center",gap:4,minWidth:0} : {display:"contents"}}>
        <ProjectMetaLine
          recordCount={item.public_record_count}
          durationDays={durationDays}
          ended={Boolean(item.archive_ended_at)}
          cardFollowerCount
          followerCount={item.follower_count}
          order={["follow", "record", "duration"]}
          compactProjectStats
          style={{ flexWrap: "nowrap", gap: app ? 4 : 8 }}
          className={styles.projectMeta}
        />
          {(web || app) && <HelpMark state={item.has_public_help ? "help" : null} />}
        </div>

        <div className={styles.ownerRow}>
          <span className={styles.owner}>
            {ownerName}
            {region ? ` · ${region}` : ""}
          </span>
          {item.archive_ended_at && (web ? <span className={styles.endedLabel}>{t.archive_workspace.ended}</span> : <EndedMark />)}
          {review && (web || review.is_hidden) && <span style={{marginLeft:item.archive_ended_at ? 0 : "auto", display:"inline-flex", alignItems:"center", gap:4,
            whiteSpace:"nowrap", fontSize:11, color:"#647263", position:"relative", zIndex:2, pointerEvents:"none"}}>
            {badge}
            {web && <ReviewButton control={review} target=""/>}
          </span>}
        </div>
      </div>
    </>;
  if (web && review) return (
    <div data-web-feed="true" className={className} style={{position:"relative"}}>
      {content}
      <Link href={href} aria-label={label} style={{position:"absolute",inset:0,zIndex:1}}/>
    </div>
  );
  if (app && review && onOpen) {
    // A native link/image long press can be consumed by Android before click.
    function requestReview() {
      cancel();
      suppress.current = true;
      setPending(review ?? null);
    }
    return <>
      <div role="link" tabIndex={0} aria-label={label} className={className}
        data-app-feed="true" data-app-review="true"
        onPointerDown={event => {
          cancel();
          if (!event.isPrimary || event.button !== 0) return;
          suppress.current = false;
          origin.current = { x: event.clientX, y: event.clientY };
          hold.current = setTimeout(requestReview, 450);
        }}
        onPointerMove={event => {
          if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 10) cancel();
        }}
        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onContextMenu={event => {
          event.preventDefault();
          if (hold.current !== null && !suppress.current) requestReview();
        }}
        onClick={event => {
          event.preventDefault();
          event.stopPropagation();
          if (!suppress.current && !pending) onOpen();
        }}
        onKeyDown={event => {
          if (event.key === "Enter") onOpen();
          if (event.key === "ContextMenu") requestReview();
        }}>
        {content}
      </div>
      {pending && <ConfirmDialog open title={title}
        message={pending.is_hidden ? "确认恢复这条记录？" : "确认屏蔽这条记录？"}
        confirmText={pending.is_hidden ? "恢复" : "屏蔽"} danger={!pending.is_hidden}
        onClose={() => setPending(null)}
        onConfirm={() => {
          setPending(null);
          if (review.version === pending.version && review.is_hidden === pending.is_hidden)
            return review.change("app-dialog");
        }} />}
    </>;
  }
  return (
    <Link href={href} aria-label={label} className={className}
      data-shell-handled={onOpen ? "true" : undefined}
      data-web-feed={web || undefined} data-app-feed={app || undefined}
      onClick={event => {
        if (onOpen) { event.preventDefault(); onOpen(); }
      }}>
      {content}
    </Link>
  );
}
