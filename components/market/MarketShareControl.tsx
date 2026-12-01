"use client";

import { useState, useRef, type CSSProperties } from "react";
import AppConfirmDialog from "@/components/mobile/AppConfirmDialog";
import UiIcon from "@/components/ui/UiIcon";
import { showToast } from "@/components/Toast";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { isAndroidNativeShare, qaShareOrigin, sharePublicCard } from "@/lib/android-native-share";

export function marketShareUrl(id: string) {
  return new URL("/market/" + encodeURIComponent(id), qaShareOrigin() || "https://life-space.uk").toString();
}

export function MarketShareDialog({ item, open, onClose }: {
  item: { id: string; title: string };
  open: boolean;
  onClose: () => void;
}) {
  const { language, t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  let url = "";
  if (open) {
    try { url = marketShareUrl(item.id); } catch { /* Never fall back from isolated QA to production. */ }
  }
  const systemShare = typeof navigator !== "undefined" && (isAndroidNativeShare() || typeof navigator.share === "function");

  async function copyLink() {
    if (!url) { showToast(t.market.copy_failed); return; }
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(url);
    } catch {
      input.current?.focus();
      input.current?.select();
      try {
        if (!document.execCommand("copy")) throw new Error("copy unavailable");
      } catch {
        showToast(t.market.copy_failed);
        return;
      }
    }
    showToast(t.market.copy_success);
    onClose();
  }
  async function shareLink() {
    if (!url || working) return;
    setWorking(true);
    try {
      const result = await sharePublicCard(item.title, url);
      if (result === "shared" || result === "canceled") onClose();
      else showToast(t.market.share_failed);
    } catch { showToast(t.market.share_failed); }
    finally { setWorking(false); }
  }
  return <AppConfirmDialog open={open} title={t.market.share} cancelLabel={t.cancel}
    confirmLabel={t.market.copy_link} confirmDisabled={!url || working} onCancel={onClose} onConfirm={copyLink}>
    {url ? <input ref={input} aria-label={t.market.copy_link} readOnly value={url}
      onFocus={event => event.currentTarget.select()}
      style={{ width: "100%", boxSizing: "border-box", padding: 8, border: "1px solid #d8e3d3", borderRadius: 8, fontSize: 13 }} /> :
      <span>{t.market.share_failed}</span>}
    {systemShare && url ? <button type="button" disabled={working} onClick={() => void shareLink()} style={{ ...shareStyle, marginTop: 10 }}>
      <UiIcon name="share" size={16} />{language === "zh" ? "系统分享" : "System share"}
    </button> : null}
  </AppConfirmDialog>;
}

export default function MarketShareButton({ item, disabled = false, style }: {
  item: { id: string; title: string };
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" disabled={disabled} onClick={() => setOpen(true)} style={{ ...shareStyle, ...style }}>
      <UiIcon name="share" size={15} />{t.market.share}
    </button>
    <MarketShareDialog key={item.id} item={item} open={open && !disabled} onClose={() => setOpen(false)} />
  </>;
}

const shareStyle: CSSProperties = {
  border: 0, background: "transparent", color: "#506b49", display: "inline-flex",
  alignItems: "center", gap: 4, padding: "4px 6px", cursor: "pointer", fontSize: 13, whiteSpace: "nowrap",
};
