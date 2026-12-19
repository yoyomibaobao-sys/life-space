"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { installWebMenus } from "./webMenuLayout";
import UiIcon from "./UiIcon";


const Web = createContext(false);
export function WebLayout({children}: {children:ReactNode}) {
  useEffect(installWebMenus,[]);
  useEffect(() => {
    const root = document.documentElement;
    let nav: HTMLElement | null = null;
    const measure = () => {
      root.style.setProperty("--web-sticky-nav-height", Math.ceil(nav?.getBoundingClientRect().height ?? 0) + "px");
    };
    const resize = new ResizeObserver(measure);
    const sync = () => {
      const next = document.querySelector<HTMLElement>(".desktop-navigation");
      if (next !== nav) {
        resize.disconnect();
        nav = next;
        if (nav) resize.observe(nav);
      }
      measure();
    };
    const changes = new MutationObserver(sync);
    changes.observe(document.body, { childList: true });
    window.addEventListener("resize", sync);
    sync();
    return () => {
      resize.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", sync);
      root.style.removeProperty("--web-sticky-nav-height");
    };
  }, []);

  return <Web.Provider value={true}>{children}</Web.Provider>;
}
export function useWeb() { return useContext(Web); }

// In the native/offline shell keep the original DOM and mobile sticky behavior.
export function WebCollectionControls({name, children}: {name: string; children: ReactNode}) {
  return useWeb() ? <div data-web-sticky-collection={name}>{children}</div> : <>{children}</>;
}


export function HelpButton({active, toggle}: {active:boolean; toggle:()=>void}) {
  const {language} = useLanguage();
  return <button className="web-help-filter" type="button" aria-pressed={active} onClick={toggle}>
    <UiIcon name="help-circle" size={16}/>{language === "zh" ? "求助" : "Help"}
  </button>;
}
export function EndedMark() {
  const label = useLanguage().t.archive_workspace.ended;
  return (
    <svg role="img" aria-label={label} width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="#808080" style={{ flexShrink: 0, verticalAlign: "middle" }}>
      <title>{label}</title>
      <circle cx="12" cy="12" r="10" strokeWidth="1.6" />
      <path d="M6 12h12" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

export function HelpMark({state}: {state?:string|null}) {
  const {language} = useLanguage();
  const open = state === "open" || state === "help";
  if (!open && state !== "resolved") return null;
  const label = language === "zh" ? (open ? "求助中" : "已解决") : (open ? "Help requested" : "Resolved");
  return <span className="web-help-mark" role="img" aria-label={label} title={label}
    style={{color:open ? "#A56A37" : "#52794C"}}><UiIcon name={open ? "help-circle" : "check-circle"} size={16}/></span>;
}

// The public project feed only includes an open flag. Look up resolved records
// in the same visitor-visible feed, never from another owner's private history.
export function useResolvedProjects(items: {archive_id:string; has_public_help:boolean}[]) {
  const web = useWeb();
  const scope = web ? items.filter(x=>!x.has_public_help).map(x=>x.archive_id).join(",") : "";
  const [result,set] = useState<{scope:string;ids:Set<string>}>();
  useEffect(()=>{
    if (!scope) return;
    let active = true;
    async function read() {
      const {supabase} = await import("@/lib/supabase");
      const ids = new Set<string>();
      const all = scope.split(",");
      for (let i=0;active && i<all.length;i+=60) {
        const batch = all.slice(i,i+60);
        for (let start=0;active;start+=300) {
          const {data,error} = await supabase.from("discovery_feed_view").select("archive_id")
            .in("archive_id",batch).eq("status_tag","resolved").order("record_id").range(start,start+299);
          if (error || !active) return;
          for (const row of data || []) ids.add(row.archive_id);
          if (!data || data.length<300 || batch.every(id=>ids.has(id))) break;
        }
      }
      if (active) set({scope,ids});
    }
    void read().catch(()=>undefined);
    return ()=>{active=false};
  },[scope]);
  return result?.scope===scope ? result.ids : undefined;
}
