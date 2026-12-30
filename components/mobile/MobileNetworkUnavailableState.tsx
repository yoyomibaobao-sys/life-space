"use client";

import { useAndroidConnectivityStatus, recheckAndroidConnectivity } from "@/lib/android-connectivity";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { useInternalNavigate } from "@/components/navigation/InternalLink";
import styles from "@/components/discover/DiscoverProjectFeed.module.css";

export default function MobileNetworkUnavailableState({
  onReconnect,
  showConnecting = false,
}: {
  onReconnect?: () => void;
  showConnecting?: boolean;
}) {
  const { t, language } = useLanguage();
  const shell = useInternalNavigate();
  const { status, transportStatus } = useAndroidConnectivityStatus();
  if (status === "checking" && shell && !showConnecting) return <section className="app-list-frame" aria-busy="true" />;
  if (status === "checking") return <p role="status" className={styles.stateText}>{t.market.loading}</p>;
  if (shell && status === "offline") return <p role="status" className={styles.stateText} data-mobile-network-unavailable="true">{language === "zh" ? "当前离线，联网后自动加载" : "Offline. Content will load when connected."}</p>;
  const serviceUnavailable = transportStatus === "connected" && status === "offline";

  return (
    <section
      className={styles.statePanel}
      data-mobile-network-unavailable="true"
    >
      <p className={styles.stateText}>{serviceUnavailable ? (language === "zh" ? "暂时无法连接服务，请稍后重试。" : "Service unavailable. Try again later.") : shell ? (language === "zh" ? "未联网" : "Offline") : t.archive_workspace.offline_notice}</p>
      <button
          type="button"
          className={styles.retryButton}
          onClick={onReconnect ?? (() => void recheckAndroidConnectivity())}
        >
          {t.discover.reload}
      </button>
    </section>
  );
}
