"use client";

import Link from "@/components/navigation/InternalLink";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";
import { formatStorage } from "@/lib/user-profile-shared";
import {
  formatMembershipDate,
  getMembershipEndDate,
  getDaysRemaining,
  hasActivePlus,
  getUserTypeLabel,
  getMembershipStatusLabel,
  getMembershipSummary,
  normalizeMembershipRpcResult,
  type MyMembership,
} from "@/lib/membership";
import DataProtectionList from "@/components/membership/DataProtectionList";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { buildLoginHref } from "@/lib/auth-return";

export default function MembershipPage() {
  const { language, t } = useLanguage();
  const [membership, setMembership] = useState<MyMembership | null>(null);
  const [usedBytes, setUsedBytes] = useState<number | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [authFailed, setAuthFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [membershipLoadFailed, setMembershipLoadFailed] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    function updateViewportMode() {
      setIsMobileViewport(window.innerWidth < 760);
    }

    updateViewportMode();
    window.addEventListener("resize", updateViewportMode);
    return () => window.removeEventListener("resize", updateViewportMode);
  }, []);

  useEffect(() => {
    let active = true;
    async function loadMembership() {
      setLoading(true);
      setUsedBytes(null);
      setAuthFailed(false);
      setMembershipLoadFailed(false);
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (!active) return;
        if (userError && userError.name !== "AuthSessionMissingError") throw userError;
        setUserId(user?.id || null);
        setUserEmail(user?.email || "");
        if (!user) {
          setMembership(null);
          return;
        }
        const [result, usage] = await Promise.all([
          supabase.rpc("get_my_membership"),
          supabase.from("profiles").select("storage_used").eq("id", user.id).maybeSingle(),
        ]);
        if (!active) return;
        const member = result.error ? null : normalizeMembershipRpcResult(result.data);
        const used = usage.error ? null : usage.data?.storage_used;
        if (used != null && Number.isFinite(Number(used)) && Number(used) >= 0) setUsedBytes(Number(used));
        setMembershipLoadFailed(!member);
        setMembership(member);
      } catch {
        if (active) setAuthFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadMembership();
    return () => { active = false; };
  }, [reloadKey]);

  const endDate = getMembershipEndDate(membership);
  const daysRemaining = getDaysRemaining(endDate);
  const shouldShowRenewalNotice = Boolean(
    membership &&
      (membership.can_create_content === false ||
        (typeof daysRemaining === "number" && daysRemaining <= 14))
  );
  const renewalNoticeText = membership?.can_create_content === false
    ? t.membership_page.expired
    : typeof daysRemaining === "number" && daysRemaining <= 14
      ? `${t.membership_page.expires_prefix}${daysRemaining}${t.membership_page.expires_suffix}`
      : "";
  const storageLimitText = useMemo(() => {
    if (!membership?.storage_limit_bytes) return t.membership_page.none;
    return formatStorage(Number(membership.storage_limit_bytes));
  }, [membership?.storage_limit_bytes, t.membership_page.none]);

  const limit = Number(membership?.storage_limit_bytes);
  const remaining = usedBytes !== null && Number.isFinite(limit) && limit > 0 ? limit - usedBytes : null;
  const storageHint = remaining !== null && remaining < 0
    ? (language === "zh" ? "超出 " : "Over limit by ") + formatStorage(-remaining)
    : (language === "zh" ? "剩余 " : "Remaining ") + (remaining === null ? "—" : formatStorage(remaining));

  const marketQuotaText = membership
    ? `${Number(membership.market_post_limit || 0)}${t.membership_page.simultaneous_posts_suffix}`
    : t.membership_page.zero_posts;
  const isLocalFreeUser = Boolean(userId && !membership && !membershipLoadFailed);
  return (
    <main style={isMobileViewport ? mobilePageStyle : pageStyle}>
      {loading ? (
        <section style={isMobileViewport ? mobileCardStyle : cardStyle}>{t.membership_page.reading_status}</section>
      ) : authFailed ? (
        <section style={cardStyle} role="alert">
          <p>{t.membership_page.load_failed}</p>
          <button type="button" style={primaryButtonStyle} onClick={() => setReloadKey((value) => value + 1)}>
            {language === "en" ? "Try again" : "重新读取"}
          </button>
        </section>
      ) : userId ? (
        <section style={isMobileViewport ? mobileStatusCardStyle : statusCardStyle}>
          <div>
            <div style={sectionLabelStyle}>{t.membership_page.current_account}</div>
            <h2 style={isMobileViewport ? mobileSectionTitleStyle : sectionTitleStyle}>
              {userEmail || (language === "en" ? "Signed-in account" : "已登录账号")}
            </h2>
            <p style={mutedTextStyle}>
              {membershipLoadFailed
                ? t.membership_page.load_failed
                : getMembershipSummary(membership, language)}
            </p>
          </div>

          <div style={isMobileViewport ? mobileStatusGridStyle : statusGridStyle}>
            <InfoItem
              label={t.membership_page.current_identity}
              value={getUserTypeLabel({ signedIn: !!userId, membership, failed: membershipLoadFailed }, language)}
              hint={membershipLoadFailed ? t.membership_page.load_failed : membership ? getMembershipStatusLabel(membership.status, language) : t.membership_page.free_local_features}
              compact={isMobileViewport}
            />
            <InfoItem
              label={t.membership_page.valid_until}
              value={
                membershipLoadFailed ? "—" : membership
                  ? formatMembershipDate(endDate, language)
                  : t.membership_page.not_applicable
              }
              hint={
                membershipLoadFailed ? t.membership_page.load_failed : membership
                  ? t.membership_page.use_until_expiry
                  : t.membership_page.local_no_expiry
              }
              compact={isMobileViewport}
            />
            <InfoItem
              label={t.membership_page.storage_capacity}
              value={membershipLoadFailed ? "—" : membership ? storageLimitText : "0 B"}
              hint={storageHint}
              compact={isMobileViewport}
            />
            <InfoItem
              label={t.membership_page.market_posting}
              value={membershipLoadFailed ? "—" : marketQuotaText}
              hint={membership ? t.membership_page.simultaneous_post_hint : t.membership_page.local_cannot_post}
              compact={isMobileViewport}
            />
          </div>

          {isLocalFreeUser && !isMobileViewport ? (
            <div style={localFreeNoticeStyle}>
              {t.membership_page.local_user_notice}
            </div>
          ) : null}

          {shouldShowRenewalNotice ? (
            <div style={renewalNoticeStyle}>
              <strong>{t.membership_page.membership_reminder}</strong>{renewalNoticeText}
            </div>
          ) : null}

          <div style={isMobileViewport ? mobileActionRowStyle : actionRowStyle}>
            <Link href="/membership/payment" style={primaryButtonStyle}>
              {hasActivePlus(membership) ? t.membership_page.renew_now : language === "zh" ? "升级为 Plus 会员" : "Upgrade to Plus"}
            </Link>
            <Link href="/profile" style={secondaryButtonStyle}>
              {t.membership_page.back_to_profile}
            </Link>
          </div>
        </section>
      ) : (
        <section style={isMobileViewport ? mobileStatusCardStyle : statusCardStyle}>
          <div>
            <div style={sectionLabelStyle}>{t.membership_page.signed_out}</div>
            <h2 style={isMobileViewport ? mobileSectionTitleStyle : sectionTitleStyle}>
              {t.membership_page.signed_out_title}
            </h2>
            <p style={mutedTextStyle}>
              {t.membership_page.signed_out_intro}
            </p>
          </div>

          <div style={isMobileViewport ? mobileActionRowStyle : actionRowStyle}>
            {isMobileViewport ? (
              <Link
                href={buildLoginHref("/membership/payment")}
                style={primaryButtonStyle}
              >
                {t.membership_page.login_and_continue_payment}
              </Link>
            ) : (
              <>
                <Link href="/register" style={primaryButtonStyle}>
                  {t.membership_page.register_account}
                </Link>
                <Link
                  href={buildLoginHref("/membership")}
                  style={secondaryButtonStyle}
                >
                  {t.membership_page.existing_account_login}
                </Link>
              </>
            )}
          </div>
        </section>
      )}

      <section style={plansGridStyle}>
        {t.membership_page.plans.map((plan, index) => (
          <PlanCard
            key={plan.title}
            {...plan}
            featured={index === 2}
            compact={isMobileViewport}
          />
        ))}
      </section>
      <section style={noteCardStyle}>
        <h2 style={noteTitleStyle}>{t.membership_page.data_protection_title}</h2>
        <DataProtectionList style={ruleListStyle} />
      </section>
    </main>
  );
}

function InfoItem({
  label,
  value,
  hint,
  compact = false,
}: {
  label: string;
  value: string;
  hint: string;
  compact?: boolean;
}) {
  return (
    <div style={compact ? mobileInfoItemStyle : infoItemStyle}>
      <div style={infoLabelStyle}>{label}</div>
      <div style={compact ? mobileInfoValueStyle : infoValueStyle}>{value}</div>
      <div style={compact ? mobileInfoHintStyle : infoHintStyle}>{hint}</div>
    </div>
  );
}

function PlanCard({
  title,
  price,
  description,
  items,
  featured = false,
  compact = false,
}: {
  title: string;
  price: string;
  description: string;
  items: string[];
  mobile_items?: string[];
  featured?: boolean;
  compact?: boolean;
}) {

  return (
    <article style={compact ? mobilePlanCardStyle(featured) : planCardStyle(featured)}>
      <div style={planTopStyle}>
        <h2 style={compact ? mobilePlanTitleStyle : planTitleStyle}>{title}</h2>
        <div style={compact ? mobilePlanPriceStyle : planPriceStyle}>{price}</div>
      </div>
      {description && <p style={compact ? mobilePlanDescStyle : planDescStyle}>{description}</p>}
      <ul style={compact ? mobilePlanListStyle : planListStyle}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </article>
  );
}

const pageStyle: CSSProperties = {
  maxWidth: 1040,
  margin: "0 auto",
  padding: "24px 18px 48px",
};

const mobilePageStyle: CSSProperties = {
  maxWidth: 760,
  margin: "0 auto",
  padding: "14px 12px 28px",
};

const cardStyle: CSSProperties = {
  border: "1px solid #dfe8d8",
  borderRadius: 16,
  background: "#fff",
  padding: 16,
  color: "#5d6b57",
};

const mobileCardStyle: CSSProperties = {
  ...cardStyle,
  borderRadius: 15,
  padding: 13,
};

const statusCardStyle: CSSProperties = {
  ...cardStyle,
  display: "grid",
  gap: 14,
  marginBottom: 14,
};

const mobileStatusCardStyle: CSSProperties = {
  ...mobileCardStyle,
  display: "grid",
  gap: 12,
  marginBottom: 12,
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 13,
  color: "#6b7b66",
  marginBottom: 4,
};

const sectionTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 18,
  color: "#1f2a1f",
};

const mobileSectionTitleStyle: CSSProperties = {
  ...sectionTitleStyle,
  fontSize: 18,
  lineHeight: 1.35,
  overflowWrap: "anywhere",
};

const mutedTextStyle: CSSProperties = {
  margin: "6px 0 0",
  color: "#6f7b69",
  fontSize: 13,
  lineHeight: 1.55,
};

const statusGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
  gap: 12,
};

const mobileStatusGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 7,
};

const infoItemStyle: CSSProperties = {
  border: "1px solid #edf2e9",
  borderRadius: 16,
  background: "#fbfdf9",
  padding: 14,
};

const mobileInfoItemStyle: CSSProperties = {
  ...infoItemStyle,
  minWidth: 0,
  borderRadius: 12,
  padding: 9,
};

const infoLabelStyle: CSSProperties = {
  fontSize: 12,
  color: "#7d8b76",
  marginBottom: 6,
};

const infoValueStyle: CSSProperties = {
  fontSize: 19,
  fontWeight: 800,
  color: "#243123",
};

const mobileInfoValueStyle: CSSProperties = {
  ...infoValueStyle,
  fontSize: 15,
  lineHeight: 1.3,
};

const infoHintStyle: CSSProperties = {
  marginTop: 5,
  fontSize: 12,
  color: "#7d8b76",
  lineHeight: 1.5,
};

const mobileInfoHintStyle: CSSProperties = {
  ...infoHintStyle,
  marginTop: 3,
  fontSize: 12,
  lineHeight: 1.4,
};


const renewalNoticeStyle: CSSProperties = {
  border: "1px solid #ead9b8",
  borderRadius: 16,
  background: "#fff8ea",
  color: "#72541f",
  padding: "12px 14px",
  fontSize: 13,
  lineHeight: 1.7,
};

const actionRowStyle: CSSProperties = {
  display: "flex",
  gap: 10,
  flexWrap: "wrap",
};

const mobileActionRowStyle: CSSProperties = {
  ...actionRowStyle,
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
};

const primaryButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "10px 16px",
  borderRadius: 999,
  background: "#3f7d3d",
  color: "#fff",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 700,
};

const secondaryButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "10px 16px",
  borderRadius: 999,
  border: "1px solid #d7e5d0",
  background: "#fff",
  color: "#355235",
  textDecoration: "none",
  fontSize: 14,
  fontWeight: 700,
};

const plansGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
  gap: 14,
  marginBottom: 20,
};

const planCardStyle = (featured: boolean): CSSProperties => ({
  border: featured ? "1px solid #aacb9b" : "1px solid #e1eadb",
  borderRadius: 20,
  background: featured ? "#f6fbf3" : "#fff",
  padding: 18,
  boxShadow: featured ? "0 10px 24px rgba(63,125,61,0.10)" : "none",
});

const mobilePlanCardStyle = (featured: boolean): CSSProperties => ({
  ...planCardStyle(featured),
  borderRadius: 15,
  padding: 12,
  boxShadow: featured ? "0 5px 14px rgba(63,125,61,0.08)" : "none",
});

const planTopStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 12,
  alignItems: "baseline",
  marginBottom: 10,
};

const planTitleStyle: CSSProperties = {
  margin: 0,
  fontSize: 20,
  color: "#1f2a1f",
};

const mobilePlanTitleStyle: CSSProperties = {
  ...planTitleStyle,
  fontSize: 16,
};

const planPriceStyle: CSSProperties = {
  color: "#3f7d3d",
  fontSize: 14,
  fontWeight: 800,
  whiteSpace: "nowrap",
};

const mobilePlanPriceStyle: CSSProperties = {
  ...planPriceStyle,
  fontSize: 12,
};

const planDescStyle: CSSProperties = {
  margin: "0 0 12px",
  color: "#667260",
  fontSize: 14,
  lineHeight: 1.7,
};

const mobilePlanDescStyle: CSSProperties = {
  ...planDescStyle,
  marginBottom: 6,
  fontSize: 12,
  lineHeight: 1.45,
};

const planListStyle: CSSProperties = {
  margin: 0,
  paddingLeft: 18,
  color: "#3c4638",
  fontSize: 14,
  lineHeight: 1.8,
};

const mobilePlanListStyle: CSSProperties = {
  ...planListStyle,
  paddingLeft: 16,
  fontSize: 12,
  lineHeight: 1.6,
};

const inlineLinkStyle: CSSProperties = {
  color: "#356b34",
  fontWeight: 800,
  textDecoration: "none",
};

const noteCardStyle: CSSProperties = {
  ...cardStyle,
  background: "#fbfbf7",
};

const noteTitleStyle: CSSProperties = {
  margin: "0 0 10px",
  fontSize: 18,
  color: "#1f2a1f",
};

const ruleListStyle: CSSProperties = {
  margin: 0,
  paddingLeft: 20,
  color: "#4c5948",
  fontSize: 14,
  lineHeight: 1.8,
};

const localFreeNoticeStyle: CSSProperties = {
  marginTop: 14,
  padding: "12px 14px",
  borderRadius: 14,
  border: "1px solid #dce9d5",
  background: "#f7fbf4",
  color: "#4f6849",
  fontSize: 14,
  lineHeight: 1.7,
};
