"use client";

import Link from "@/components/navigation/InternalLink";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  type MarketPostRow,
  type MarketPostStatus,
} from "@/lib/market-types";
import type { SupabaseUser } from "@/lib/domain-types";
import UiIcon from "@/components/ui/UiIcon";
import MobilePageHeader from "@/components/mobile/MobilePageHeader";
import MobilePageHeaderView from "@/components/mobile/MobilePageHeaderView";
import {
  canCreateMembershipMarketPost,
  getCreateMarketPostBlockedText,
  getMarketPostQuotaLabel,
  normalizeMembershipRpcResult,
  type MyMembership,
} from "@/lib/membership";
import { resolveMediaDisplayPairs } from "@/lib/media-urls";
import MobileMarketFeedCard from "@/components/market/MobileMarketFeedCard";
import type { MarketProfileBrief } from "@/lib/market-feed";
import { useAndroidConnectivity } from "@/lib/android-connectivity";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { firstScreen } from "@/lib/android-first-screen";
import { buildLoginHref } from "@/lib/auth-return";

type StatusFilter = "all" | MarketPostStatus;

type MarketPostDisplayRow = MarketPostRow & {
  display_cover_image_url?: string | null;
  display_cover_thumb_url?: string | null;
};

async function attachMarketPostDisplayUrls<T extends MarketPostRow>(rows: T[]) {
  const pairs = await resolveMediaDisplayPairs(
    supabase,
    rows.map((row) => ({
      url: row.cover_image_url,
      path: row.cover_image_path,
      thumb_url: row.cover_thumb_url,
      thumb_path: row.cover_thumb_path,
    }))
  );

  return rows.map((row, index) => ({
    ...row,
    display_cover_image_url: pairs[index]?.display_url || null,
    display_cover_thumb_url: pairs[index]?.display_thumb_url || null,
  }));
}

export default function MyMarketPostsPage() {
  const router = useRouter();
  return <MyMarketPostsContent onRequireLogin={() => router.push(buildLoginHref("/market/mine"))} />;
}

export function MyMarketPostsContent({ onRequireLogin, onBack, ownerId }: { ownerId?: string | null; onRequireLogin?: () => void; onBack?: () => void }) {
  const { language, t } = useLanguage();
  const onRequireLoginRef = useRef(onRequireLogin);
  useEffect(() => { onRequireLoginRef.current = onRequireLogin; }, [onRequireLogin]);

  const [preview] = useState(() => firstScreen(ownerId, language, "market-mine").read<{
    items: MarketPostDisplayRow[]; profile: MarketProfileBrief | null;
  }>());
  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<MarketProfileBrief | null>(preview?.profile ?? null);
  const [compact, setCompact] = useState(() => Boolean(onBack && typeof window !== "undefined" && window.innerWidth < 760));
  const [revision, setRevision] = useState(0);
  const online = useAndroidConnectivity();
  useEffect(() => {
    const resize = () => setCompact(window.innerWidth < 760);
    resize(); window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const [items, setItems] = useState<MarketPostDisplayRow[]>(preview?.items ?? []);
  const [loading, setLoading] = useState(true);
  const [membership, setMembership] = useState<MyMembership | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const account = useRef<{ profile: MarketProfileBrief | null; user: SupabaseUser; revision: number; ownerId?: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadedFilter, setLoadedFilter] = useState<StatusFilter | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    async function init() {
      const previous = account.current;
      const reuse = !!ownerId && previous?.ownerId === ownerId && previous.revision === revision;
      const { data: { user }, error } = reuse
        ? { data: { user: previous.user }, error: null }
        : await supabase.auth.getUser();
      if (!active) return;
      if (error || !user || (ownerId && ownerId !== user.id)) {
        setUser(null);
        setMembership(null);
        setItems([]);
        setFailed(true);
        if (!user) onRequireLoginRef.current?.();
        return;
      }
      setUser(user);
      let query = supabase.from("market_posts").select("*").eq("user_id", user.id)
        .order("created_at", { ascending: false });
      if (statusFilter !== "all") query = query.eq("status", statusFilter);
      const [profileResult, quota, posts] = await Promise.all([
        reuse ? null : supabase.from("public_profiles").select("id,username,avatar_url,country_name,region_name,city_name").eq("id", user.id).maybeSingle(),
        reuse ? null : supabase.rpc("get_my_membership"),
        query,
      ]);
      if (!active) return;
      if (profileResult && quota) {
        setProfile(profileResult.data as MarketProfileBrief | null);
        setMembership(quota.error ? null : normalizeMembershipRpcResult(quota.data));
        if (!quota.error && !profileResult.error) account.current = { ownerId, user, revision, profile: profileResult.data as MarketProfileBrief | null };
      }
      if (posts.error) throw posts.error;
      const rows = await attachMarketPostDisplayUrls((posts.data || []) as MarketPostRow[]);
      if (!active) return;
      if (ownerId === user.id && statusFilter === "all") {
        firstScreen(ownerId, language, "market-mine").save({
          profile: profileResult?.data ?? account.current?.profile ?? null,
          items: rows.slice(0, 8).map(row => ({ ...row, cover_image_url: null, display_cover_image_url: null,
            display_cover_thumb_url: row.display_cover_thumb_url === row.display_cover_image_url ? null : row.display_cover_thumb_url })),
        });
      }
      setItems(rows);
      setLoadedFilter(statusFilter);
    }
    void init().catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [statusFilter, revision, ownerId, language]);

  const marketBlocked = Boolean(user && membership && !canCreateMembershipMarketPost(membership));
  const displayedItems = loadedFilter === statusFilter ? items :
    items.filter(item => statusFilter === "all" || item.status === statusFilter);

  return (
    <>
    {onBack ? (
      <MobilePageHeaderView
        title={t.market.mine_title}
        titleText={t.market.mine_title}
        showBack
        onBack={onBack}
        ariaLabel={t.nav.back}
        right={!membership ? <button disabled style={{ ...publishButtonStyle, padding: "8px", fontSize: 13 }}>{t.market.post_information}</button> :
          <Link
            href={marketBlocked ? "/membership" : "/market/new"}
            style={{ ...(marketBlocked ? disabledPublishButtonStyle : publishButtonStyle), padding: "8px", fontSize: 13 }}
            title={marketBlocked ? getCreateMarketPostBlockedText(membership, language) : undefined}
          >
            {marketBlocked ? t.market.post_restricted : t.market.post_information}
          </Link>
        }
      />
    ) : (
      <MobilePageHeader
        title={t.market.mine_title}
        fallbackHref="/market"
        ariaLabel={t.nav.back}
        right={
          <Link
            href={marketBlocked ? "/membership" : "/market/new"}
            style={{ ...(marketBlocked ? disabledPublishButtonStyle : publishButtonStyle), padding: "8px", fontSize: 13 }}
            title={marketBlocked ? getCreateMarketPostBlockedText(membership, language) : undefined}
          >
            {marketBlocked ? t.market.post_restricted : t.market.post_information}
          </Link>
        }
      />
    )}
    <main style={pageStyle}>
      <div style={shellStyle}>
        <header className="mobile-app-desktop-only" style={headerStyle}>
          <div>
            <Link href="/market" className="mobile-app-desktop-only" style={backLinkStyle}>
              <UiIcon name="arrow-left" size={15} /> {t.market.back_to_market}
            </Link>
            <h1 style={titleStyle}>{t.market.mine_title}</h1>
          </div>

          {marketBlocked ? (
            <Link
              href="/membership"
              style={disabledPublishButtonStyle}
              title={getCreateMarketPostBlockedText(membership, language)}
            >
              {t.market.post_restricted}
            </Link>
          ) : (
            <Link href="/market/new" style={publishButtonStyle}>
              {t.market.post_information}
            </Link>
          )}
        </header>

        <section style={quotaPanelStyle(marketBlocked)}>
          <div>
            <div style={quotaTitleStyle}>{t.market.quota_title}</div>
            <div style={quotaTextStyle}>{!membership && loading ? "—" : getMarketPostQuotaLabel(membership, language)}</div>
          </div>

          {!membership && !loading ? (
            <button type="button" style={quotaLinkStyle} onClick={() => setRevision(value => value + 1)}>
              {language === "zh" ? "重试" : "Retry"}
            </button>
          ) : marketBlocked ? (
            <Link href="/membership" style={quotaLinkStyle}>
              {t.market.learn_membership}
            </Link>
          ) : null}
        </section>

        <section style={filterPanelStyle}>
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            style={filterButtonStyle(statusFilter === "all")}
          >
            {t.market.all}
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("active")}
            style={filterButtonStyle(statusFilter === "active")}
          >
            {t.market.active}
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("ended")}
            style={filterButtonStyle(statusFilter === "ended")}
          >
            {t.market.ended}
          </button>
        </section>

        {failed && !displayedItems.length ? (
          <button type="button" onClick={() => setRevision(value => value + 1)}>{language === "zh" ? "读取失败，点此重试" : "Could not load. Retry"}</button>
        ) : loading && !displayedItems.length ? (
          <section aria-busy="true" />
        ) : displayedItems.length === 0 ? (
          <section style={emptyStyle}>
            {statusFilter === "all" ? t.market.empty_mine : t.market.empty_mine_filtered}
          </section>
        ) : (
          <section data-market-posts style={listStyle}>
            {displayedItems.map(item => (
              <MobileMarketFeedCard key={item.id} item={item} profile={profile} compact={compact}
                currentUserId={user?.id} online={online} showStatus
                onChanged={() => setRevision(value => value + 1)} />
            ))}
          </section>
        )}
      </div>
    </main>
    </>
  );
}

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  background: "#f6f8f3",
  padding: "18px 12px 36px",
};

const shellStyle: CSSProperties = {
  width: "100%",
  maxWidth: 960,
  margin: "0 auto",
};

const headerStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-end",
  gap: 12,
  marginBottom: 14,
  flexWrap: "wrap",
};

const backLinkStyle: CSSProperties = {
  display: "inline-block",
  color: "#587050",
  textDecoration: "none",
  fontSize: 14,
  marginBottom: 8,
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: "clamp(23px, 6vw, 28px)",
  lineHeight: 1.15,
  color: "#1f2a1f",
  whiteSpace: "nowrap",
};

const publishButtonStyle: CSSProperties = {
  textDecoration: "none",
  background: "#4f7b45",
  color: "#fff",
  borderRadius: 999,
  padding: "9px 15px",
  fontSize: 14,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

function quotaPanelStyle(blocked: boolean): CSSProperties {
  return {
    background: blocked ? "#fff8ea" : "#fff",
    border: blocked ? "1px solid #ead9b8" : "1px solid #e4ece0",
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  };
}

const quotaTitleStyle: CSSProperties = {
  color: "#1f2a1f",
  fontWeight: 800,
  fontSize: 14,
  marginBottom: 4,
};

const quotaTextStyle: CSSProperties = {
  color: "#40583a",
  fontSize: 13,
  fontWeight: 700,
};

const quotaLinkStyle: CSSProperties = {
  textDecoration: "none",
  border: "1px solid #d7e2d2",
  background: "#fff",
  color: "#40583a",
  borderRadius: 999,
  padding: "7px 12px",
  fontSize: 13,
  fontWeight: 700,
  whiteSpace: "nowrap",
};

const filterPanelStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 12,
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  marginBottom: 12,
};

function filterButtonStyle(active: boolean): CSSProperties {
  return {
    border: active ? "1px solid #4f7b45" : "1px solid #dfe8da",
    background: active ? "#4f7b45" : "#fff",
    color: active ? "#fff" : "#4f5d49",
    borderRadius: 999,
    padding: "6px 10px",
    cursor: "pointer",
    fontSize: 13,
  };
}

const listStyle: CSSProperties = {
  display: "grid",
  gap: 10,
};

const emptyStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 28,
  color: "#6f7b69",
  textAlign: "center",
};

const disabledPublishButtonStyle: CSSProperties = {
  ...publishButtonStyle,
  background: "#9aa398",
  cursor: "not-allowed",
};
