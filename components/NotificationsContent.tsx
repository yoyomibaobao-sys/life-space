"use client";
import SiteNotices from "@/components/SiteNotices";

import Link, { useInternalNavigate } from "@/components/navigation/InternalLink";
import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";
import type { SupabaseUser } from "@/lib/domain-types";
import UiIcon from "@/components/ui/UiIcon";
import { formatPreciseDateTime } from "@/lib/date-time";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { buildLoginHref } from "@/lib/auth-return";
import { MARKET_NOTIFICATION_FILTER } from "@/lib/notification-types";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  related_url: string | null;
  is_read: boolean;
  created_at: string;
};

export default function NotificationsContent({ router, onBack }: { onBack?: () => void; router?: { push: (href: string) => void } }) {
  const navigate = useInternalNavigate();
  const { t } = useLanguage();

  const [user, setUser] = useState<SupabaseUser | null>(null);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);

  useEffect(() => {
    async function init() {
      setLoading(true);

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        if (router) router.push(buildLoginHref("/notifications"));
        else navigate?.("/profile");
        return;
      }

      setUser(user);

      const { data, error } = await supabase
        .from("notifications")
        .select("id, type, title, body, related_url, is_read, created_at")
        .eq("user_id", user.id)
        .not("type", "in", MARKET_NOTIFICATION_FILTER)
        .order("created_at", { ascending: false })
        .limit(80);

      if (error) {
        console.error("load notifications error:", error);
        setItems([]);
      } else {
        setItems((data || []) as NotificationItem[]);
      }

      setLoading(false);
    }

    void init();
  }, [router, navigate]);

  const unreadCount = items.filter((item) => !item.is_read).length;

  async function markOneAsRead(item: NotificationItem) {
    if (!user) return;

    if (!item.is_read) {
      await supabase
        .from("notifications")
        .update({
          is_read: true,
          read_at: new Date().toISOString(),
        })
        .eq("id", item.id)
        .eq("user_id", user.id);

      setItems((current) =>
        current.map((oldItem) =>
          oldItem.id === item.id ? { ...oldItem, is_read: true } : oldItem
        )
      );
      window.dispatchEvent(new Event("notifications-changed"));
    }

    if (item.related_url) {
      if (router) router.push(item.related_url);
      else navigate?.(item.related_url);
    }
  }

  async function markAllAsRead() {
    if (!user || unreadCount === 0) return;

    setMarkingAll(true);

    const { error } = await supabase
      .from("notifications")
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq("user_id", user.id)
      .eq("is_read", false)
      .not("type", "in", MARKET_NOTIFICATION_FILTER);

    setMarkingAll(false);

    if (error) {
      console.error("mark notifications read error:", error);
      return;
    }

    setItems((current) =>
      current.map((item) => ({
        ...item,
        is_read: true,
      }))
    );
    window.dispatchEvent(new Event("notifications-changed"));
  }

  return (
    <main style={pageStyle}>
      <div style={shellStyle}>
        <div style={topBarStyle}>
          <div>
            {onBack ? (
              <button type="button" onClick={onBack}
                style={{ ...backLinkStyle, background:"transparent", border:0, padding:0 }}>
                <UiIcon name="arrow-left" size={15} /> {t.nav.back}
              </button>
            ) : <Link href="/profile" style={backLinkStyle}>
              <UiIcon name="arrow-left" size={15} /> {t.notifications.back_to_profile}
            </Link>}
            <h1 style={titleStyle}>{t.notifications.title}</h1>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              disabled={markingAll}
              style={markAllButtonStyle}
            >
              {markingAll
                ? t.notifications.processing
                : `${t.notifications.mark_all_read_prefix}${unreadCount}${t.notifications.mark_all_read_suffix}`}
            </button>
          )}
        </div>

        <SiteNotices />
        {loading ? (
          <section style={emptyStyle}>{t.notifications.loading}</section>
        ) : items.length === 0 ? (
          <section style={emptyStyle}>{t.notifications.empty}</section>
        ) : (
          <section style={listStyle}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => markOneAsRead(item)}
                style={{
                  ...cardStyle,
                  background: item.is_read ? "#fff" : "#f7fbf2",
                  borderColor: item.is_read ? "#e4ece0" : "#cfe4c4",
                }}
              >
                <div style={cardHeaderStyle}>
                  <span style={typeBadgeStyle}>{getNotificationTypeLabel(item.type, t.notifications.types)}</span>
                  {!item.is_read && <span style={unreadBadgeStyle}>{t.notifications.unread}</span>}
                </div>

                <div style={itemTitleStyle}>{item.title}</div>

                {item.body ? <div style={bodyStyle}>{item.body}</div> : null}

                <div style={timeStyle}>{formatNotificationTime(item.created_at)}</div>
              </button>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}

function getNotificationTypeLabel(
  type: string,
  labels: Record<string, string>
) {
  return labels[type] || labels.fallback;
}

function formatNotificationTime(value: string) {
  return formatPreciseDateTime(value);
}

const pageStyle: CSSProperties = {
  minHeight: "100vh",
  background: "#f6f8f3",
  padding: "18px 12px 36px",
};

const shellStyle: CSSProperties = {
  width: "100%",
  maxWidth: 880,
  margin: "0 auto",
};

const topBarStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 12,
  alignItems: "flex-start",
  marginBottom: 14,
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
  fontSize: 26,
  color: "#1f2a1f",
};

const markAllButtonStyle: CSSProperties = {
  border: "1px solid #cfe4c4",
  background: "#fff",
  color: "#4f7d45",
  borderRadius: 999,
  padding: "8px 12px",
  cursor: "pointer",
  fontSize: 13,
  whiteSpace: "nowrap",
};

const listStyle: CSSProperties = {
  display: "grid",
  gap: 10,
};

const cardStyle: CSSProperties = {
  width: "100%",
  textAlign: "left",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 14,
  cursor: "pointer",
  color: "inherit",
};

const cardHeaderStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 8,
  alignItems: "center",
  marginBottom: 8,
};

const typeBadgeStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  borderRadius: 999,
  background: "#edf4e8",
  color: "#55704d",
  padding: "3px 8px",
  fontSize: 12,
  fontWeight: 700,
};

const unreadBadgeStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  borderRadius: 999,
  background: "#e85d3f",
  color: "#fff",
  padding: "3px 8px",
  fontSize: 12,
  fontWeight: 700,
};

const itemTitleStyle: CSSProperties = {
  color: "#1f2a1f",
  fontSize: 15,
  fontWeight: 700,
  lineHeight: 1.5,
};

const bodyStyle: CSSProperties = {
  marginTop: 6,
  color: "#5f6a5b",
  fontSize: 14,
  lineHeight: 1.6,
};

const timeStyle: CSSProperties = {
  marginTop: 8,
  color: "#8a9585",
  fontSize: 12,
};

const emptyStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e4ece0",
  borderRadius: 16,
  padding: 28,
  color: "#6f7b69",
  textAlign: "center",
};
