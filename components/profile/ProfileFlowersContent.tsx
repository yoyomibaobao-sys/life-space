"use client";

import Link from "@/components/navigation/InternalLink";
import { useEffect, useMemo, useRef, useState } from "react";

import { supabase } from "@/lib/supabase";
import { PUBLIC_PROFILE_SELECT } from "@/lib/domain-types";
import { formatProfileDate } from "@/lib/user-profile-shared";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";


type FlowerSourceItem = {
  id: string;
  record_id: string;
  comment_id: string;
  sender_user_id: string;
  receiver_user_id: string;
  created_at: string;
  revoked_at?: string | null;
  revoke_until?: string | null;
  reason?: string | null;
  sender_name: string;
  receiver_name: string;
  comment_content: string;
  project_title: string;
  archive_id: string | null;
};

type TabKey = "received" | "sent";

export default function ProfileFlowersContent({ defaultTab = "received", onSignedOut }: { defaultTab?: TabKey; onSignedOut: () => void }) {
  const { language, t } = useLanguage();
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const helpfulT = t.profile.helpful_page;
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<FlowerSourceItem[]>([]);
  const [tab, setTab] = useState<TabKey>(defaultTab);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        signedOut.current();
        return;
      }

      setCurrentUserId(user.id);

      const flowersResult = await supabase
        .from("comment_flowers")
        .select("id, record_id, comment_id, sender_user_id, receiver_user_id, created_at, revoked_at, revoke_until, reason")
        .or(`receiver_user_id.eq.${user.id},sender_user_id.eq.${user.id}`)
        .order("created_at", { ascending: false });

      const flowers = (flowersResult.data || []) as FlowerSourceItem[];
      const profileIds = Array.from(new Set(flowers.flatMap((item) => [item.sender_user_id, item.receiver_user_id]).filter(Boolean)));
      const commentIds = Array.from(new Set(flowers.map((item) => item.comment_id)));
      const recordIds = Array.from(new Set(flowers.map((item) => item.record_id)));

      const [profilesResult, commentsResult, recordsResult] = await Promise.all([
        profileIds.length
          ? supabase.from("public_profiles").select(PUBLIC_PROFILE_SELECT).in("id", profileIds)
          : Promise.resolve({ data: [] as Array<{ id: string; username?: string | null }> }),
        commentIds.length
          ? supabase.from("comments").select("id, content").in("id", commentIds)
          : Promise.resolve({ data: [] as Array<{ id: string; content?: string | null }> }),
        recordIds.length
          ? supabase.from("records").select("id, archive_id, archive:archives!records_archive_id_fkey(title)").in("id", recordIds)
          : Promise.resolve({ data: [] as Array<{ id: string; note?: string | null; archive_id?: string | null }> }),
      ]);

      const profileMap = new Map<string, string>();
      for (const item of (profilesResult.data || []) as Array<{ id: string; username?: string | null }>) {
        profileMap.set(item.id, item.username || "");
      }

      const commentMap = new Map<string, string>();
      for (const item of (commentsResult.data || []) as Array<{ id: string; content?: string | null }>) {
        commentMap.set(item.id, item.content || "");
      }

      const recordMap = new Map<string, { title: string; archive_id: string | null }>();
      for (const row of recordsResult.data || []) {
        const record = row as { id: string; archive_id?: string | null; archive?: { title?: string } | null };
        recordMap.set(record.id, { title: record.archive?.title || "", archive_id: record.archive_id || null });
      }

      setItems(
        flowers.map((item) => ({
          ...item,
          sender_name: profileMap.get(item.sender_user_id) || "",
          receiver_name: profileMap.get(item.receiver_user_id) || "",
          comment_content: commentMap.get(item.comment_id) || "",
          project_title: recordMap.get(item.record_id)?.title || "",
          archive_id: recordMap.get(item.record_id)?.archive_id || null,
        }))
      );
      setLoading(false);
    }

    void load();
  }, []);

  const receivedItems = useMemo(() => items.filter((item) => item.receiver_user_id === currentUserId), [items, currentUserId]);
  const sentItems = useMemo(() => items.filter((item) => item.sender_user_id === currentUserId), [items, currentUserId]);
  const receivedCount = receivedItems.filter(item => !item.revoked_at).length;
  const sentCount = sentItems.filter(item => !item.revoked_at).length;
  const visibleItems = tab === "received" ? receivedItems : sentItems;

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "14px 12px 48px" }}>
      <Link href="/profile" className="mobile-app-desktop-only" style={backLinkStyle}>
        <UiIcon name="arrow-left" size={15} />
        {helpfulT.back}
      </Link>
      <section>
        <h1 className="mobile-app-desktop-only" style={{ margin: 0, fontSize: 24, color: "#1f2a1f" }}>{helpfulT.title}</h1>

        <div style={{ marginTop: 4, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
          <TabButton active={tab === "received"} onClick={() => setTab("received")}>{language === "zh" ? "被采纳" : "Received"} ({loading ? "–" : receivedCount})</TabButton>
          <TabButton active={tab === "sent"} onClick={() => setTab("sent")}>{language === "zh" ? "我采纳的" : "Given"} ({loading ? "–" : sentCount})</TabButton>
        </div>

        <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
          {loading ? (
            <div style={{ color: "#6f7b69" }}>{t.archive.loading}</div>
          ) : visibleItems.length === 0 ? (
            <div style={{ color: "#6f7b69", lineHeight: 1.8 }}>
              {tab === "received"
                ? helpfulT.empty_received
                : helpfulT.empty_sent}
            </div>
          ) : (
            visibleItems.map((item) => {
              const name = (tab === "received" ? item.sender_name : item.receiver_name) || helpfulT.default_user;
              const zh = language === "zh";
              return (
                <article key={item.id} style={{ minWidth: 0, padding: "10px 12px", borderRadius: 12, background: "#fff" }}>
                  <header style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <strong style={{ ...ellipsis, color: "#29422b", fontSize: 14 }}>{name}</strong>
                    {item.revoked_at && <span style={{ fontSize: 12, color: "#747c71", flexShrink: 0 }}>{zh ? "已撤回" : "Revoked"}</span>}
                    <time dateTime={item.revoked_at || item.created_at} style={{ marginInlineStart: "auto", color: "#717b6d", fontSize: 12, whiteSpace: "nowrap" }}>
                      {formatProfileDate(item.revoked_at || item.created_at, language)}
                    </time>
                  </header>
                  <footer style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontSize: 12 }}>
                    <p style={{ ...ellipsis, flex: "1 1 0", margin: 0, fontSize: 14, lineHeight: 1.45, color: "#243123" }}>
                      {item.comment_content || helpfulT.comment_unavailable}
                    </p>
                    {item.archive_id ? <Link href={`/archive/${item.archive_id}?record=${item.record_id}`}
                      aria-label={[helpfulT.view_record, item.project_title].filter(Boolean).join(" ")}
                      style={{ display: "flex", alignItems: "center", gap: 3, maxWidth: "42%", minWidth: 0, color: "#416b42", fontWeight: 600, paddingBlock: 5, textDecoration: "none" }}>
                      <span style={ellipsis}>{item.project_title || helpfulT.view_record}</span>
                      <UiIcon name="chevron-right" size={14} />
                    </Link> : <span style={{ ...ellipsis, maxWidth: "48%" }}>{zh ? "原记录不可用" : "Record unavailable"}</span>}
                  </footer>
                </article>
              );
            })
          )}
        </div>
      </section>

    </main>
  );
}


function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      style={{
        border: active ? "1px solid #cadbbe" : "1px solid #dde7d8",
        background: active ? "#f4fbef" : "#fff",
        color: active ? "#31562d" : "#5d6e58",
        borderRadius: 999,
        padding: "8px 4px",
        whiteSpace: "nowrap",
        fontSize: 13,
        fontWeight: 700,
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

const ellipsis: React.CSSProperties = {
  minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
};

const backLinkStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  marginBottom: 10,
  color: "#557050",
  fontSize: 14,
  fontWeight: 800,
  textDecoration: "none",
};
