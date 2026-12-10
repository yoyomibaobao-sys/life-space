"use client";

import { useLanguage } from "@/lib/i18n/useLanguage";
import { useInternalNavigate } from "@/components/navigation/InternalLink";
import styles from "@/components/discover/DiscoverProjectFeed.module.css";

export default function MobileNetworkUnavailableState({
  onReconnect,
}: {
  onReconnect?: () => void;
}) {
  const { t, language } = useLanguage();
  const shell = useInternalNavigate();

  return (
    <section
      className={styles.statePanel}
      data-mobile-network-unavailable="true"
    >
      <p className={styles.stateText}>{shell ? (language === "zh" ? "未联网" : "Offline") : t.archive_workspace.offline_notice}</p>
      {onReconnect ? (
        <button
          type="button"
          className={styles.retryButton}
          onClick={onReconnect}
        >
          {t.discover.reload}
        </button>
      ) : null}
    </section>
  );
}
