"use client";
import UiIcon from "@/components/ui/UiIcon";
import CardFollowerCount from "@/components/ui/CardFollowerCount";
import { useVideoFollowerCounts } from "./useVideoFollowerCounts";

import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/components/Toast";
import InternalLink from "@/components/navigation/InternalLink";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useIsNativeApp } from "@/lib/capacitor/useIsNativeApp";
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
  const native = useIsNativeApp();
  const {counts,reloadCounts} = useVideoFollowerCounts(items,viewerId);
  const [unfollowTarget, setUnfollowTarget] = useState<{ id: string; owner: string } | null>(null);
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
      reloadCounts();
      if (followed) onRemoved?.(id);
    } catch { showToast(english ? "Could not update follow status." : "关注状态更新失败，请重试。"); }
    finally { setBusy(false); }
  }
  function requestFollow(id: string, followed: boolean) {
    if (!viewerId || busy) return;
    if (followed) {
      setUnfollowTarget({ id, owner: viewerId });
      return;
    }
    void toggle(id, followed);
  }
  if (items.length === 0) {
    return (
      <section style={emptyStyle}>
        {english ? "No public media items yet." : "暂时还没有公开媒体条目。"}
      </section>
    );
  }

  return (
    <>
    <section className="ls-resource-grid" style={listStyle} aria-label={english ? "Public media items" : "公开媒体条目"}>
      {items.map((item) => (
        <article key={item.id} data-web-media-card="public" style={native ? mobileCardStyle : cardStyle}>
          <div data-web-media-meta style={metaStyle}>
            <span data-web-media-platform style={platformStyle}>{getVideoPlatformLabel(item.video_url, language)}</span>
            <span data-web-media-source style={sourceStyle}>
              {item.source_type === "quoted"
                ? (english ? "Quoted" : "引用")
                : (english ? "Original" : "原创")}
            </span>
          </div>
          <h2 title={item.title} style={native ? {...titleStyle,gridColumn:"1 / -1",fontSize:15,lineHeight:"20px"} : titleStyle}>{item.title}</h2>
          {item.description ? <p data-web-media-description title={item.description} style={native ? {...descriptionStyle,gridColumn:"1 / -1"} : descriptionStyle}>{item.description}</p> : null}
          {item.source_type === "quoted" && item.source_credit ? (
            <p data-web-media-credit title={item.source_credit} style={native ? {...creditStyle,gridColumn:"1 / -1"} : creditStyle}>{english ? "Source: " : "引用来源："}{item.source_credit}</p>
          ) : null}
          <div data-web-media-footer style={native ? {display:"contents"} : footerStyle}>
            <span data-web-media-author style={native ? {...authorStyle,gridArea:"1 / 2",overflow:"hidden"} : authorStyle}>
              {native ? null : item.authorAvatarUrl ? (
                <img src={item.authorAvatarUrl} alt="" width={24} height={24} style={avatarStyle} />
              ) : (
                <span aria-hidden="true" style={avatarFallbackStyle}>{item.authorName.slice(0, 1)}</span>
              )}
              <span data-web-media-mobile-author style={lineStyle}>{native ? <InternalLink href={`/user/${encodeURIComponent(item.user_id)}`} style={{color:"#52794c",textDecoration:"none"}}>{item.authorName}</InternalLink> : item.authorName}</span>
              {!native && <InternalLink className="web-media-author-link" href={`/user/${encodeURIComponent(item.user_id)}`} title={item.authorName}>{item.authorName}</InternalLink>}
            </span>
            {viewerId && viewerId !== item.user_id && (followedList || marks?.user === viewerId) && (() => {
              const followed = followedList || Boolean(marks?.ids.has(item.id));
              return <button data-web-media-follow data-web-follow-switch="true"
                type="button" style={native ? {...followButtonStyle,gridArea:"1 / 3",justifySelf:"end",gap:4,minHeight:26,padding:"2px 5px",fontSize:11} : followButtonStyle}
                role="switch"
                aria-checked={followed}
                aria-label={english ? "Follow video" : "关注视频"}
                disabled={busy} title={followed ? (english ? "Switch off to unfollow" : "关闭开关可取消关注") : undefined}
                onClick={() => requestFollow(item.id, followed)}>
                <span data-web-follow-track aria-hidden="true" style={native ? {display:"inline-flex",alignItems:"center",justifyContent:followed?"flex-end":"flex-start",width:23,height:13,padding:2,borderRadius:10,background:followed?"#52794c":"#d8e0d6"} : undefined}><span style={native ? {width:9,height:9,background:"#fff",borderRadius:"50%"} : undefined} /></span>
                {followed ? (english ? "Following" : "已关注") : (english ? "Follow" : "关注")}
              </button>;
            })()}
            {categoryAction ? <div data-web-media-menu style={native ? {display:"block",gridColumn:3,justifySelf:"end",order:2} : undefined}>{categoryAction(item)}</div> : null}
            <span style={native ? {gridColumn:2,order:1,justifySelf:"end",fontSize:13,color:"#71806e"} : undefined}>
              <CardFollowerCount value={counts?.get(item.id) ?? "—"} label={english ? "Followers" : "关注数"} />
            </span>
            <a data-web-media-open href={item.video_url} target="_blank" rel="noopener noreferrer" style={native ? {...openLinkStyle,gridColumn:1,justifySelf:"start",fontSize:12,order:1} : openLinkStyle}>
              {english ? "Open video" : "打开视频"}
              <span aria-hidden="true"><UiIcon name="arrow-right" size={14} style={native ? undefined : {transform:"rotate(-45deg)"}} /></span>
            </a>
          </div>
        </article>
      ))}
    </section>
    <ConfirmDialog
      open={Boolean(unfollowTarget && unfollowTarget.owner === viewerId && items.some(item => item.id === unfollowTarget.id))}
      title={english ? "Unfollow this video?" : "取消关注此视频？"}
      message={english ? "It will be removed from your followed media library. You can follow it again later." : "取消后将从关注的媒体库中移除，之后可以重新关注。"}
      confirmText={english ? "Unfollow" : "取消关注"}
      cancelText={english ? "Keep following" : "保留关注"}
      onClose={() => setUnfollowTarget(null)}
      onConfirm={() => {
        const target = unfollowTarget;
        setUnfollowTarget(null);
        if (target && target.owner === viewerId && items.some(item => item.id === target.id)) return toggle(target.id, true);
      }}
    />
    </>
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
const mobileCardStyle = {
  ...cardStyle, gridTemplateColumns: "auto minmax(0, 1fr) auto",
  alignItems: "center", minHeight: 0, gap: "4px 7px", padding: "8px 10px",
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
