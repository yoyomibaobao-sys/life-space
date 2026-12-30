"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import InternalLink from "@/components/navigation/InternalLink";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import UiIcon from "@/components/ui/UiIcon";
import { MarketShareDialog } from "@/components/market/MarketShareControl";
import { showToast } from "@/components/Toast";
import { useLanguage } from "@/lib/i18n/useLanguage";
import type { MarketPostRow } from "@/lib/market-types";
import { requestMarketPostDeletion } from "@/lib/market-media-storage";
import { supabase } from "@/lib/supabase";

export default function MarketOwnerActions({ item, currentUserId, online = true, onChanged, app }: {
  app?: boolean;
  item: MarketPostRow;
  currentUserId?: string | null;
  online?: boolean;
  onChanged?: () => void | Promise<void>;
}) {
  const { language, t } = useLanguage();
  const menu = useRef<HTMLDetailsElement>(null);
  const [working, setWorking] = useState(false);
  const [share, setShare] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; ownerId: string } | null>(null);
  const owner = Boolean(currentUserId && currentUserId === item.user_id);
  useEffect(() => {
    setDeleteTarget(null);
    setShare(false);
    if (menu.current) menu.current.open = false;
  }, [item.id, currentUserId, online]);

  useEffect(() => {
    if (!app || !owner) return;
    const dismiss = (e: PointerEvent) => {
      if (menu.current?.open && e.target instanceof Node && !menu.current.contains(e.target)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [app, owner]);
  function closeMenu() { if (menu.current) menu.current.open = false; }
  async function stillOwner() {
    if (!owner || !online) return false;
    const { data, error } = await supabase.auth.getUser();
    return !error && data.user?.id === item.user_id;
  }
  async function changeStatus() {
    closeMenu();
    if (working || !owner || !online) return;
    setWorking(true);
    try {
      if (!await stillOwner()) return;
      const nextStatus = item.status === "ended" ? "active" : "ended";
      const result = nextStatus === "ended"
        ? await supabase.rpc("end_my_market_post", { p_market_post_id: item.id })
        : await supabase.from("market_posts").update({ status: "active" })
          .eq("id", item.id).eq("user_id", item.user_id).select("id").single();
      if (result.error || (nextStatus === "ended" && result.data !== true)) {
        const message = String(result.error?.message || "");
        showToast(message.includes("market_post_limit_reached") ? t.market.post_limit_alert :
          message.includes("membership_inactive") ? t.market.membership_required_alert : t.market.status_update_failed);
        return;
      }
      await onChanged?.();
    } catch { showToast(t.market.status_update_failed); }
    finally { setWorking(false); }
  }
  const canDelete = Boolean(owner && online && !working && deleteTarget?.id === item.id && deleteTarget.ownerId === item.user_id);
  async function deletePost() {
    if (!canDelete) return;
    setDeleteTarget(null);
    setWorking(true);
    try {
      if (!await stillOwner()) return;
      const result = await requestMarketPostDeletion(item.id);
      if (result.ok) await onChanged?.();
      else showToast(t.market.save_failed);
    } catch { showToast(t.market.save_failed); }
    finally { setWorking(false); }
  }
  if (!owner) return null;
  return <div style={{ position: "relative", zIndex: 3, flexShrink: 0 }}>
    <details ref={menu} style={{ position: "relative" }}>
      <summary aria-label={language === "zh" ? "集市管理" : "Manage listing"}
        data-market-more={app || undefined}
        style={{ listStyle: "none", display: "flex", cursor: "pointer", alignItems: "center", color: "#4f5d49" }}>
        <UiIcon name="more" size={app ? 19 : 20} strokeWidth={app ? undefined : 2.1} />
      </summary>
      <div data-ls-dropdown="market" style={menuStyle}>
        <InternalLink href={"/market/" + item.id + "/edit"} onClick={event => { closeMenu(); if (!online || working) event.preventDefault(); }} style={menuItemStyle}>
          <UiIcon name="edit" size={14} />{t.market.edit}
        </InternalLink>
        <button type="button" disabled={!online || working} style={menuItemStyle} onClick={() => { closeMenu(); setShare(true); }}>
          <UiIcon name="share" size={14} />{t.market.share}
        </button>
        <button type="button" disabled={!online || working} style={menuItemStyle} onClick={() => void changeStatus()}>
          <UiIcon name={item.status === "ended" ? "restore" : "check"} size={14} />{item.status === "ended" ? t.market.resume : t.market.mark_ended_short}
        </button>
        <button type="button" disabled={!online || working} style={{ ...menuItemStyle, color: "#a34f48" }}
          onClick={() => { closeMenu(); setDeleteTarget({ id: item.id, ownerId: item.user_id }); }}>
          <UiIcon name="trash" size={14} />{t.market.delete}
        </button>
      </div>
    </details>
    <MarketShareDialog key={item.id} item={item} open={share && online && owner} onClose={() => setShare(false)} />
    <AppConfirmDialog open={canDelete} title={t.market.delete} message={t.market.delete_confirm}
      cancelLabel={t.cancel} confirmLabel={t.market.delete} destructive
      onCancel={() => setDeleteTarget(null)} onConfirm={deletePost} />
  </div>;
}

const menuStyle: CSSProperties = {
  position: "absolute", top: "100%", right: 0, zIndex: 20,
  background: "#fff", border: "1px solid #dfe8da", borderRadius: 10,
  boxShadow: "0 6px 18px #0002", padding: 4, minWidth: 124, display: "grid", gap: 2,
};
const menuItemStyle: CSSProperties = {
  border: 0, background: "transparent", color: "#40583a", textDecoration: "none",
  display: "flex", gap: 6, alignItems: "center", padding: "7px 9px", whiteSpace: "nowrap",
  cursor: "pointer", fontSize: 13, textAlign: "left",
};
