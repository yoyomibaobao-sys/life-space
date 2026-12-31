"use client";
import { useEffect, useState } from "react";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { MARKET_NOTIFICATION_FILTER } from "@/lib/notification-types";
import { supabase } from "@/lib/supabase";

export default function SpaceNotificationBell({ownerId, onOpen}: {
  ownerId?: string | null;
  onOpen: () => void;
}) {
  const { t } = useLanguage();
  const [unreadOwner, setUnreadOwner] = useState<string | null>(null);
  useEffect(() => {
    setUnreadOwner(null);
    if (!ownerId) return;
    const owner = ownerId;
    let revision = 0;
    async function refresh() {
      const request = ++revision;
      try {
        const {count, error} = await supabase.from("notifications")
          .select("id", {head:true, count:"exact"})
          .eq("user_id", owner).eq("is_read", false)
          .not("type", "in", MARKET_NOTIFICATION_FILTER);
        if (revision === request && !error) setUnreadOwner(count ? owner : null);
      } catch { /* Keep the entry available during network changes. */ }
    }
    void refresh();
    window.addEventListener("notifications-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      ++revision;
      window.removeEventListener("notifications-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [ownerId]);
  return <button type="button" aria-label={t.nav.notification} onClick={onOpen}
    style={{position:"relative", display:"inline-grid", placeItems:"center", width:34, height:34,
      flexShrink:0, padding:0, border:0, background:"transparent", color:"#52634e"}}>
    <UiIcon name="bell" size={19} />
    {ownerId && unreadOwner === ownerId && <span aria-hidden="true"
      style={{position:"absolute", right:5, top:5, width:7, height:7, borderRadius:"50%", background:"#c94b3d"}} />}
  </button>;
}
