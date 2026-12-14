"use client";

import Image from "next/image";
import Link from "next/link";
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
import { HelpMark, useWeb } from "@/components/ui/WebCards";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import verticalCard from "@/components/ui/VerticalFeedCard.module.css";
import styles from "@/components/discover/DiscoverProjectFeed.module.css";
import { useLanguage } from "@/lib/i18n/useLanguage";

export function DiscoverProjectCard({
  item,
  review,
  resolved = false,
  eager = false,
  showCategoryBadge = true,
  onOpen,
}: {
  item: DiscoveryProjectFeedItem;
  review?: Review;
  resolved?: boolean;
  eager?: boolean;
  showCategoryBadge?: boolean;
  onOpen?: () => void;
}) {
  const { language, t } = useLanguage();
  const web = useWeb();
  const app = useContext(AppCardContext);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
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
  const showImage = Boolean(item.display_image_url) && item.display_image_url !== failedUrl;

  const menu = useRef<HTMLDialogElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef({x:0,y:0});
  const suppress = useRef(false);
  function cancel() {
    if (hold.current !== null) clearTimeout(hold.current);
    hold.current = null;
  }
  useEffect(() => {
    if (!app || !review) return;
    window.addEventListener("scroll", cancel, true);
    return () => { cancel(); window.removeEventListener("scroll", cancel, true); };
  }, [app, Boolean(review), item.latest_public_record_id]);
  const href = `/archive/${item.archive_id}`;
  const label = `${t.discover.view_project_prefix}${title}`;
  const className = `${styles.card} ${verticalCard.card}`;
  const stacked = app && review?.is_hidden && Boolean(item.archive_ended_at);
  const badge = review?.is_hidden && <span style={{display:"inline-flex",alignItems:"center",whiteSpace:"nowrap",
    color:"#973c26",fontSize:11,marginLeft:app ? "auto" : undefined}}>
    <ShieldBan/>已屏蔽</span>;
  const content = <>
      <div className={`${styles.imageRegion} ${verticalCard.media}`}>
        {showImage ? (
          <Image
            src={item.display_image_url as string}
            alt={title}
            fill
            unoptimized
            loading={eager ? "eager" : "lazy"}
            sizes="(max-width: 1023px) 50vw, 25vw"
            className={styles.image}
            onError={() => setFailedUrl(item.display_image_url ?? null)}
          />
        ) : (
          <div className={styles.imagePlaceholder} aria-hidden="true">
            <UiIcon name={categoryIcon} size={28} strokeWidth={1.6} />
          </div>
        )}

        {showCategoryBadge || item.has_public_help || item.archive_ended_at ? (
          <div className={styles.imageMeta}>
            {showCategoryBadge ? (
              <span className={styles.categoryChip}>{app || web ? compactCategory(categoryLabel) : categoryLabel}</span>
            ) : null}
            {item.has_public_help || item.archive_ended_at ? (
              <span className={styles.statusStack}>
                {!web && item.has_public_help && <span className={styles.helpChip}>{t.discover.help_badge}</span>}
                {!review && item.archive_ended_at && <span className={styles.endedChip}>{t.archive_workspace.ended}</span>}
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

        <div className="web-feed-stats" style={web ? undefined : stacked ? {display:"flex",alignItems:"center",gap:2} : {display:"contents"}}>
        <ProjectMetaLine
          recordCount={item.public_record_count}
          durationDays={durationDays}
          ended={Boolean(item.archive_ended_at)}
          followerCount={item.follower_count}
          order={["follow", "record", "duration"]}
          compactProjectStats
          style={{ flexWrap: "nowrap", gap: stacked ? 3 : 8 }}
          className={styles.projectMeta}
        />
          {stacked && badge}
          {web && <HelpMark state={item.has_public_help ? "help" : resolved ? "resolved" : null} />}
        </div>

        <div className={styles.ownerRow}>
          <span className={styles.owner}>
            {ownerName}
            {region ? ` · ${region}` : ""}
          </span>
          {review && (web || item.archive_ended_at || review.is_hidden) && <span style={{marginLeft:"auto", display:"inline-flex", alignItems:"center", gap:4,
            whiteSpace:"nowrap", fontSize:11, color:"#647263", position:"relative", zIndex:2, pointerEvents:"none"}}>
            {item.archive_ended_at && t.archive_workspace.ended}
            {!stacked && badge}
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
  return (
    <>
    <Link href={href} aria-label={label} className={className}
      data-shell-handled={onOpen ? "true" : undefined}
      data-web-feed={web || undefined} data-app-feed={app || undefined}
      {...(app && review ? {
        style: { WebkitTouchCallout:"none" as const, userSelect:"none" as const },
        onPointerDown(e: React.PointerEvent) {
          cancel();
          if (!e.isPrimary || e.button !== 0) return;
          suppress.current = false;
          origin.current = {x:e.clientX,y:e.clientY};
          hold.current = setTimeout(() => {
            suppress.current = true;
            menu.current?.showModal();
          }, 550);
        },
        onPointerMove(e: React.PointerEvent) {
          if (Math.hypot(e.clientX-origin.current.x,e.clientY-origin.current.y)>10) cancel();
        },
        onPointerUp:cancel, onPointerCancel:cancel, onPointerLeave:cancel,
        onContextMenu(e: React.MouseEvent) { e.preventDefault(); },
      } : {})}
      onClick={event => {
        if (suppress.current) { event.preventDefault(); event.stopPropagation(); suppress.current=false; return; }
        if (onOpen) { event.preventDefault(); onOpen(); }
      }}>
      {content}
    </Link>
    {app && review && <dialog ref={menu} style={{border:0,borderRadius:14,padding:16}}>
      <button type="button" style={{color:"#385738",background:"white",border:0,padding:12}}
        onClick={() => {menu.current?.close(); void review.change();}}>
        {review.is_hidden ? "恢复这条记录" : "屏蔽这条记录"}
      </button>
      <button type="button" style={{background:"white",border:0,padding:12}} onClick={() => menu.current?.close()}>取消</button>
    </dialog>}
    </>
  );
}
