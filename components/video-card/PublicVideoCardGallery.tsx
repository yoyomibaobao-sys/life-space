"use client";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/components/Toast";
import {
  getVideoPlatformLabel,
  type VideoCardListItem,
} from "@/lib/video-cards";

export default function PublicVideoCardGallery({
  items,
  language = "zh", viewerId, followedList = false, onRemoved, categoryAction,
}: {
  items: VideoCardListItem[];
  language?: "zh" | "en";
  viewerId?: string | null;
  followedList?: boolean;
  onRemoved?: (id: string) => void;
  categoryAction?: (item: VideoCardListItem) => ReactNode;
}) {
  const english = language === "en";
  const [marks, setMarks] = useState<{ user: string; ids: Set<string> } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!viewerId || !items.length || followedList) return;
    let live = true;
    void supabase.from("video_card_follows").select("card_id").eq("user_id", viewerId).in("card_id", items.map(card => card.id)).then(({data, error}) => {
      if (live && !error) setMarks({ user: viewerId, ids: new Set((data || []).map(row => row.card_id)) });
    });
    return () => { live = false; };
  }, [viewerId, items, followedList]);
  async function toggle(id: string, followed: boolean) {
    if (!viewerId || busy) return;
    setBusy(true);
    try {
      const table = supabase.from("video_card_follows");
      const result = followed ? await table.delete().eq("user_id", viewerId).eq("card_id", id) : await table.insert({user_id: viewerId, card_id: id});
      if (result.error) throw result.error;
      setMarks(previous => { const ids = new Set(previous?.user === viewerId ? previous.ids : []); if (followed) ids.delete(id); else ids.add(id); return { user: viewerId, ids }; });
      if (followed) onRemoved?.(id);
    } catch { showToast(english ? "Could not update follow status." : "关注状态更新失败，请重试。"); }
    finally { setBusy(false); }
  }
  if (items.length === 0) {
    return (
      <section style={emptyStyle}>
        {english ? "No public media items yet." : "暂时还没有公开媒体条目。"}
      </section>
    );
  }

  return (
    <section className="ls-resource-grid" style={listStyle} aria-label={english ? "Public media items" : "公开媒体条目"}>
      {items.map((item) => (
        <article key={item.id} style={cardStyle}>
          <div style={metaStyle}>
            <span style={platformStyle}>{getVideoPlatformLabel(item.video_url, language)}</span>
            <span style={sourceStyle}>
              {item.source_type === "quoted"
                ? (english ? "Quoted" : "引用")
                : (english ? "Original" : "原创")}
            </span>
          </div>
          <h2 title={item.title} style={titleStyle}>{item.title}</h2>
          {item.description ? <p title={item.description} style={descriptionStyle}>{item.description}</p> : null}
          {item.source_type === "quoted" && item.source_credit ? (
            <p title={item.source_credit} style={creditStyle}>{english ? "Source: " : "引用来源："}{item.source_credit}</p>
          ) : null}
          <div style={footerStyle}>
            <span style={authorStyle}>
              {item.authorAvatarUrl ? (
                <img src={item.authorAvatarUrl} alt="" width={24} height={24} style={avatarStyle} />
              ) : (
                <span aria-hidden="true" style={avatarFallbackStyle}>{item.authorName.slice(0, 1)}</span>
              )}
              <span style={lineStyle}>{item.authorName}</span>
            </span>
            {viewerId && viewerId !== item.user_id && (followedList || marks?.user === viewerId) && <button type="button" style={followButtonStyle} aria-pressed={followedList || marks?.ids.has(item.id)} disabled={busy} onClick={() => void toggle(item.id, followedList || Boolean(marks?.ids.has(item.id)))}>{followedList || marks?.ids.has(item.id) ? (english ? "Following" : "已关注") : (english ? "Follow" : "关注")}</button>}
            {categoryAction?.(item)}
            <a href={item.video_url} target="_blank" rel="noopener noreferrer" style={openLinkStyle}>
              {english ? "Open video" : "打开视频"}
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </article>
      ))}
    </section>
  );
}

const listStyle = { display: "grid", gap: 12 } as const;
const cardStyle = {
  display: "grid",
  boxSizing: "border-box",
  gridTemplateColumns: "minmax(0, 1fr)",
  minHeight: 130,
  minWidth: 0,
  alignContent: "space-between",
  gap: 2,
  padding: "6px 10px",
  border: "1px solid #e4eae1",
  borderRadius: 16,
  background: "#fff",
  color: "#273527",
} as const;
const metaStyle = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 7 } as const;
const platformStyle = {
  padding: "4px 8px",
  borderRadius: 999,
  background: "#edf3ea",
  color: "#476346",
  fontSize: 11,
  fontWeight: 750,
} as const;
const sourceStyle = { color: "#485546", fontSize: 11 } as const;
const lineStyle = { overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" } as const;
const titleStyle = { ...lineStyle, margin: 0, fontSize: 16, lineHeight: 1.25, fontWeight: 750 } as const;
const descriptionStyle = { margin: 0, color: "#5e6a5c", fontSize: 13, lineHeight: 1.25, ...lineStyle } as const;
const creditStyle = { ...lineStyle, margin: 0, color: "#485546", fontSize: 12, lineHeight: 1.5 } as const;
const footerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
  marginTop: 2,
} as const;
const authorStyle = { display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0, color: "#697568", fontSize: 12 } as const;
const avatarStyle = { width: 24, height: 24, borderRadius: 999, objectFit: "cover" as const } as const;
const avatarFallbackStyle = {
  width: 24,
  height: 24,
  display: "inline-grid",
  placeItems: "center",
  borderRadius: 999,
  background: "#edf3ea",
  color: "#476346",
  fontSize: 11,
  fontWeight: 700,
} as const;
const followButtonStyle = { minHeight: 34, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "1px solid #d6e4d2", borderRadius: 999, background: "#f2f8ef", color: "#3f703e", padding: "0 9px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", cursor: "pointer" } as const;
const openLinkStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  color: "#426b43",
  fontSize: 13,
  fontWeight: 750,
  textDecoration: "none",
  whiteSpace: "nowrap",
} as const;
const emptyStyle = {
  padding: "36px 14px",
  border: "1px solid #e6ece3",
  borderRadius: 16,
  background: "#fff",
  color: "#485546",
  textAlign: "center" as const,
} as const;
