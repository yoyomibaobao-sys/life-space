"use client";
import { createContext, useContext, useEffect, type ReactNode } from "react";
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
    <UiIcon name="ended" size={16} label={label} stroke="#808080" style={{verticalAlign:"middle"}} />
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
