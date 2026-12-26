"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import InlineRecordSummary from "@/components/ui/InlineRecordSummary";
import CompactActivityTime from "@/components/ui/CompactActivityTime";
import UiIcon, { type UiIconName } from "@/components/ui/UiIcon";
import styles from "@/components/discover-search/DiscoverSearchResultCard.module.css";

type DiscoverSearchResultCardProps = {
  recordResult?: boolean;
  androidRecord?: "search" | "similar";
  href: string;
  onOpen?: () => void;
  ariaLabel: string;
  title: string;
  secondaryTitle?: string | null;
  imageUrl?: string | null;
  imageAlt: string;
  fallbackIcon: UiIconName;
  category: ReactNode;
  status?: ReactNode;
  dateValue?: string | null;
  detail?: ReactNode;
  summary?: ReactNode;
  author?: ReactNode;
  meta?: ReactNode;
};

export default function DiscoverSearchResultCard({
  recordResult,
  androidRecord,
  href,
  onOpen,
  ariaLabel,
  title,
  secondaryTitle,
  imageUrl,
  imageAlt,
  fallbackIcon,
  category,
  status,
  dateValue,
  detail,
  summary,
  author,
  meta,
}: DiscoverSearchResultCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(imageUrl) && !imageFailed;

  return (
    <Link onClick={onOpen} data-app-result={androidRecord} href={href} aria-label={ariaLabel} className={styles.card}>
      <div className={styles.media}>
        {showImage ? (
          <Image
            src={imageUrl as string}
            alt={imageAlt}
            fill
            unoptimized
            loading="lazy"
            sizes="(max-width: 759px) 112px, 108px"
            className={styles.image}
            onError={() => setImageFailed(true)}
          />
        ) : (
          <div className={styles.placeholder} aria-hidden="true">
            <UiIcon name={fallbackIcon} size={27} strokeWidth={1.6} />
          </div>
        )}
        <div className={styles.mediaCategory}>{category}</div>
      </div>

      {androidRecord ? (
        <div className="app-result-body">
          <h2 className={styles.title}>
            <span>{title}</span>
            {androidRecord === "search" && secondaryTitle && <span className={styles.secondaryTitle}> · {secondaryTitle}</span>}
          </h2>
          <InlineRecordSummary text={typeof summary === "string" ? summary : ""} time={dateValue}
            ownerDate className="app-result-note" />
          <div className="app-result-footer">{meta}<div className={styles.author}>{author}</div></div>
        </div>
      ) : (
      <div data-web-record={recordResult || undefined} className={styles.content}>
        <div className={styles.topRow}>
          <div className={styles.badges}>
            {status}
          </div>
          {!recordResult && dateValue ? (
            <CompactActivityTime value={dateValue} className={styles.date} />
          ) : null}
        </div>

        <h2 className={styles.title}>
          <span>{title}</span>
          {secondaryTitle ? (
            <span className={styles.secondaryTitle}> · {secondaryTitle}</span>
          ) : null}
        </h2>
        {detail ? <div className={styles.detail}>{detail}</div> : null}
        {recordResult ? <InlineRecordSummary text={typeof summary === "string" ? summary : ""} time={dateValue} className={styles.summary} /> : summary ? (
          <div className={`${styles.summary} ${styles.desktopSummary}`}>{summary}</div>
        ) : null}

        {!recordResult && (summary || dateValue) ? (
          <div className={styles.mobileUpdateRow}>
            {summary ? <span className={styles.mobileSummary}>{summary}</span> : null}
            {summary && dateValue ? <span aria-hidden="true">·</span> : null}
            {dateValue ? <CompactActivityTime value={dateValue} /> : null}
          </div>
        ) : null}

        {author || meta ? (
          <div className={styles.footer}>
            {author ? <div className={styles.author}>{author}</div> : <span />}
            {meta ? <div className={styles.meta}>{meta}</div> : null}
          </div>
        ) : null}
      </div>
      )}
    </Link>
  );
}
