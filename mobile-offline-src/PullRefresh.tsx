import { useEffect, useState } from "react";
import { refreshAndroidPage } from "../lib/android-list-refresh";
import { showToast } from "@/components/Toast";

const pages = new Set(["activity","experience","following","market"]);
export default function PullRefresh({page, online, english}: {page:string; online:boolean; english:boolean}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(false);
    if (!pages.has(page)) return;
    let start: Touch | undefined;
    let active = true, running = false;
    function begin(e: TouchEvent) {
      start = undefined;
      if (e.touches.length !== 1 || running || window.scrollY > 0) return;
      for (let node = e.target as HTMLElement | null; node; node = node.parentElement) {
        if (node.scrollTop > 0 || node.matches("input,textarea,select,video,[role=dialog]")) return;
      }
      start = e.touches[0];
    }
    function cancel() { start = undefined; }
    function move(e: TouchEvent) {
      if (!start) return;
      if (e.touches.length !== 1 || e.touches[0].clientY < start.clientY || Math.abs(e.touches[0].clientX-start.clientX)>36) cancel();
    }
    async function finish(e: TouchEvent) {
      if (!start) return;
      const distance = e.changedTouches[0].clientY - start.clientY;
      cancel();
      if (distance < 68 || running) return;
      if (!online) { showToast(english ? "Offline" : "未联网"); return; }
      running = true; setBusy(true);
      try { await refreshAndroidPage(page); }
      catch { if (active) showToast(english ? "Could not refresh" : "刷新失败"); }
      finally { running = false; if (active) setBusy(false); }
    }
    document.addEventListener("touchstart", begin, {passive:true});
    document.addEventListener("touchmove", move, {passive:true});
    document.addEventListener("touchend", finish, {passive:true});
    document.addEventListener("touchcancel", cancel);
    return () => {
      active = false;
      document.removeEventListener("touchstart", begin);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", finish);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [page, online, english]);
  return busy ? <progress aria-label={english ? "Refreshing" : "正在刷新"} style={{position:"fixed",top:"calc(50px + var(--app-safe-area-top, 0px))",left:"35%",width:"30%",height:3,margin:0,zIndex:1000,accentColor:"#52764a",pointerEvents:"none"}}/> : null;
}
