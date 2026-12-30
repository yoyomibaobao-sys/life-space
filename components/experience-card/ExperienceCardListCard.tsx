"use client";
import { useContext } from "react";
import { AppCardContext } from "@/components/ui/AppCardContext";

import InternalLink from "@/components/navigation/InternalLink";
import type { ReactNode } from "react";
import styles from "@/components/experience-card/ExperienceCardListCard.module.css";
import CompactActivityTime from "@/components/ui/CompactActivityTime";
import ProjectMetaLine from "@/components/ui/ProjectMetaLine";
import CardActions from "./CardActions";
import ResponsiveActionMenu from "@/components/ui/ResponsiveActionMenu";
import type { ExperienceCardListItem } from "@/lib/experience-card-types";
import { useLanguage } from "@/lib/i18n/useLanguage";
import ExperienceCardSummary from "@/components/experience-card/ExperienceCardSummary";

export default function ExperienceCardListCard({
  item,
  dateText,
  dateValue,
  status,
  actions,
  categoryAction,
  priority = false,
  personal = false,
  showAuthor = false,
  summaryLayout = false,
}: {
  item: ExperienceCardListItem;
  dateText?: string | null;
  dateValue?: string | null;
  status?: ReactNode;
  actions?: ReactNode;
  categoryAction?: ReactNode;
  priority?: boolean;
  personal?: boolean;
  showAuthor?: boolean;
  summaryLayout?: boolean;
}) {
  const { t } = useLanguage();
  const app = useContext(AppCardContext);

  return (
    <div className={styles.card}>
      <InternalLink href={`/experience-cards/${item.id}`} aria-label={item.title}>
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt={`${item.title}${t.experience.card_cover_suffix}`}
            className={styles.cover}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
          />
        ) : (
          <div data-owner-placeholder className={styles.placeholder}>{t.experience.no_image}</div>
        )}
      </InternalLink>

      {summaryLayout ? (
        <div className={styles.content}>
          <ExperienceCardSummary item={item} />
          {categoryAction || actions ? (
            <div className={styles.footer}>
              {categoryAction}
              {actions ? (personal ? <CardActions label={t.experience.actions}>{actions}</CardActions> : <ResponsiveActionMenu label={t.experience.actions}>{actions}</ResponsiveActionMenu>) : null}
            </div>
          ) : null}
        </div>
      ) : <div className={styles.content}>
        <div className={styles.headerRow}>
          <InternalLink href={`/experience-cards/${item.id}`} data-experience-title="true" className={styles.title}>
            {item.title}
          </InternalLink>
          {status || dateValue || dateText ? (
            <div className={styles.statusRow}>
              {status}
              {dateValue ? (
                <CompactActivityTime value={dateValue} fallback={dateText} />
              ) : dateText ? (
                <span>{dateText}</span>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className={styles.sourceRow}>
          <p className={styles.source}>
            {item.archiveTitle}
            {showAuthor ? <> · <InternalLink href={`/user/${item.user_id}`} style={{ color: "#41673e", textDecoration: "none" }}>{item.authorName}</InternalLink></> : null}
          </p>
          <ProjectMetaLine
            recordCount={item.source_record_count}
            durationDays={item.durationDays}
            compactProjectStats
            className={styles.sourceMeta}
          />
        </div>
        <div className={styles.actionsRow}>
          <ProjectMetaLine
            commentCount={item.commentCount}
            cardFollowerCount
            followerCount={app || personal ? item.bookmarkCount : undefined}
            bookmarkCount={app || personal ? undefined : item.bookmarkCount}
            order={app ? ["follow", "comment", "helpful"] : personal ? ["comment", "follow", "helpful"] : undefined}
            helpfulCount={item.helpfulCount}
            className={styles.interactionMeta}
          />
          <div className={styles.actionTools}>
            {categoryAction}
            {actions ? (personal ? <CardActions label={t.experience.actions}>{actions}</CardActions> : <ResponsiveActionMenu label={t.experience.actions}>{actions}</ResponsiveActionMenu>) : null}
          </div>
        </div>
      </div>}
    </div>
  );
}
