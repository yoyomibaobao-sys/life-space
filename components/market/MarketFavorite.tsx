"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";
import UiIcon from "@/components/ui/UiIcon";
import ConfirmDialog from "@/components/ConfirmDialog";
import { showToast } from "@/components/Toast";

export type Favorite = { id: string; post_id: string | null };
const changed = "market-favorites-changed";

// One batched lookup per page. Never persist private IDs in the public feed cache.
export function useMarketFavorites(userId: string | null, online: boolean, postId?: string) {
  const [state, setState] = useState<{owner: string; postId?: string; rows: Favorite[] | null}>();
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    if (!userId || !online) { setState(undefined); return; }
    let cancelled = false;
    const refresh = () => { if (!document.hidden) reload(); };
    window.addEventListener(changed, reload);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    async function read(owner: string) {
      const rows: Favorite[] = [];
      for (;;) {
        let query = supabase.from("market_favorites").select("id,post_id")
          .eq("user_id", owner).order("created_at", {ascending:false}).order("id", {ascending:false});
        if (postId) query = query.eq("post_id", postId);
        const {data, error} = await query.range(rows.length, rows.length + 199);
        if (cancelled) return;
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 200) break;
      }
      if (!cancelled) setState({owner, postId, rows});
    }
    void read(userId).catch(() => { if (!cancelled) setState({owner:userId, postId, rows:null}); });
    return () => {
      cancelled = true;
      window.removeEventListener(changed, reload);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [userId, online, postId, revision]);
  return { rows: online && userId && state?.owner === userId && state.postId === postId ? state.rows : undefined, reload };
}

export function MarketFavoriteButton({userId, postId, saved, confirmRemove, label}: {
  userId: string; postId: string | null; saved?: Favorite; confirmRemove?: boolean; label?: boolean;
}) {
  const {language} = useLanguage();
  const zh = language === "zh";
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const title = saved ? (zh ? "取消收藏" : "Remove favorite") : (zh ? "收藏" : "Save");
  async function toggle() {
    if (busy) return;
    setConfirming(false);
    setBusy(true);
    try {
      const {error} = saved
        ? await supabase.from("market_favorites").delete().eq("user_id", userId).eq("id", saved.id)
        : await supabase.from("market_favorites").insert({user_id:userId, post_id:postId});
      if (error && (saved || error.code !== "23505")) throw error;
      showToast(saved ? (zh ? "已取消收藏" : "Removed") : (zh ? "已收藏" : "Saved"));
    } catch {
      showToast(zh ? "收藏操作失败，请重试" : "Could not update favorites. Retry.");
    } finally {
      window.dispatchEvent(new Event(changed));
      setBusy(false);
    }
  }
  return <>
    <button type="button" aria-label={title} title={title} aria-pressed={!!saved} disabled={busy}
      onClick={() => saved && confirmRemove ? setConfirming(true) : void toggle()}
      style={{position:"relative",zIndex:2,display:"inline-flex",alignItems:"center",justifyContent:"center",
        flexShrink:0,gap:4,minHeight:28,minWidth:28,padding:"0 4px",whiteSpace:"nowrap",fontSize:12,
        background:"transparent",border:0,cursor:"pointer",color:saved ? "#39753a" : "#667662"}}>
      <UiIcon name={saved ? "bookmark-filled" : "bookmark"} size={16} />
      {label && (saved ? (zh ? "已收藏" : "Saved") : title)}
    </button>
    {confirming && <ConfirmDialog open title={title}
      message={zh ? "确定从我的收藏中移除这条集市信息？" : "Remove this listing from favorites?"}
      confirmText={title} cancelText={zh ? "保留" : "Keep"} onConfirm={toggle} onClose={() => setConfirming(false)} />}
  </>;
}
