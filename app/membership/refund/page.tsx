"use client";

import Link from "@/components/navigation/InternalLink";
import { useLanguage } from "@/lib/i18n/useLanguage";
import styles from "./refund.module.css";

export default function MembershipRefundPage() {
  const { t } = useLanguage();
  const copy = t.refund_request_page;

  return (
    <main className={styles.page}>
      <div className={styles.backRow}>
        <Link href="/profile" className={styles.backLink}>
          {copy.back_to_profile}
        </Link>
      </div>

      <header className={styles.hero}>
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </header>

      <section className={styles.policyCard}>
        <h2>{copy.policy_title}</h2>
        <ol>
          <li>{copy.policy_full}</li>
          <li>{copy.policy_half}</li>
          <li>{copy.policy_closed}</li>
          <li>{copy.policy_exception}</li>
        </ol>
        <p>{copy.policy_original_route}</p>
        <p className={styles.notice}>{copy.self_service_disabled}</p>
        <div>
          <Link href="/legal/refunds" className={styles.textLink}>
            {copy.read_full_policy}
          </Link>
          <Link href="/feedback" className={styles.primaryLink}>
            {copy.contact_action}
          </Link>
        </div>
      </section>
    </main>
  );
}
