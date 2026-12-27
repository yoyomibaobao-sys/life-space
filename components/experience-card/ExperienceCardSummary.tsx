"use client";

import type { ReactNode } from "react";
import Link from "@/components/navigation/InternalLink";
import CardFollowerCount from "@/components/ui/CardFollowerCount";
import CompactActivityTime from "@/components/ui/CompactActivityTime";
import type { ExperienceCardListItem } from "@/lib/experience-card-types";
import { formatCompactPlaybackDuration } from "@/lib/experience-card-playback";
import { useWeb } from "@/components/ui/WebCards";
import { useLanguage } from "@/lib/i18n/useLanguage";
import styles from "@/components/experience-card/ExperienceCardSummary.module.css";

export default function ExperienceCardSummary({
  item,
  gallery = false,
  titleAction,
}: {
  item: ExperienceCardListItem;
  gallery?: boolean;
  titleAction?: ReactNode;
}) {
  const { t, language } = useLanguage();
  const web = useWeb();
  const guideCategory = item.archiveCategory === "plant" ||
    item.archiveCategory === "system" ||
    item.archiveCategory === "insect_fish" ||
    item.archiveCategory === "other"
    ? item.archiveCategory
    : "other";
  const guideHref = item.systemName
    ? `/plant?section=${encodeURIComponent(guideCategory)}&q=${encodeURIComponent(item.systemName)}`
    : null;
  return (
    <span data-experience-summary className={gallery ? `${styles.summary} ${styles.gallerySummary}` : styles.summary}>
      {titleAction ? (
        <span className={styles.galleryTitleRow}>
          <Link href={`/experience-cards/${item.id}`} className={[styles.title, styles.galleryTitle].join(" ")}>
            {item.title}
          </Link>
          <span className={styles.galleryTitleAction} data-no-card-nav="true">
            {titleAction}
          </span>
        </span>
      ) : (
        <Link href={`/experience-cards/${item.id}`} className={gallery ? `${styles.title} ${styles.galleryTitle}` : styles.title}>
          {item.title}
        </Link>
      )}
      <span className={styles.line}>
        <Link href={`/user/${item.user_id}`} className={`${styles.ellipsis} ${styles.inlineLink}`}>
          {item.authorName}
        </Link>
        <span aria-hidden="true">·</span>
        {guideHref ? (
          <Link href={guideHref} className={`${styles.ellipsis} ${styles.inlineLink}`}>
            {item.systemName}
          </Link>
        ) : (
          <span className={styles.ellipsis}>{t.experience.not_filled}</span>
        )}
      </span>
      <span className={styles.line}>
        <span>{language === "en" ? "Duration " : "时长 "}{formatCompactPlaybackDuration(item.playbackDurationSeconds)}</span>
        {item.published_at ? <span aria-hidden="true">·</span> : null}
        {item.published_at ? <CompactActivityTime value={item.published_at} /> : null}
      </span>
      <span className={gallery ? `${styles.footer} ${styles.galleryFooter}` : styles.footer}>
        <span className={gallery ? `${styles.metrics} ${styles.galleryMetrics}` : styles.metrics}>
          <CardFollowerCount value={item.bookmarkCount} label={`${t.experience.follow_count} ${item.bookmarkCount}`} />
          {(!gallery || web) && <><span aria-hidden="true"> · </span>{t.experience.adoption_count} {item.helpfulCount}</>}
        </span>
        <Link href={`/experience-cards/${item.id}`} className={gallery ? `${styles.details} ${styles.galleryDetails}` : styles.details}>
          {t.experience.open_details}<span aria-hidden="true"> &gt;</span>
        </Link>
      </span>
    </span>
  );
}
