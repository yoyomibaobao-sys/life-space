"use client";

import { useLanguage } from "@/lib/i18n/useLanguage";

export default function RecoveryPage({ missing = false, reset }: { missing?: boolean; reset?: () => void }) {
  const zh = useLanguage().language === "zh";
  const title = missing
    ? (zh ? "找不到这个页面" : "Page not found")
    : (zh ? "页面暂时无法打开" : "This page could not load");
  const hint = missing
    ? (zh ? "链接可能已失效，请返回首页查找。" : "This link may have expired. Try starting from home.")
    : (zh ? "请重新加载。如刚刚提交过内容，请先查看结果，避免重复提交。" : "Reload the page. Check any recent submissions before trying again.");
  return <main style={{ maxWidth: 440, margin: "12vh auto", padding: 24, color: "#254b39", background: "#fafbf7", fontFamily: "system-ui" }}>
    <strong>有时·耕作 LifeSpace</strong>
    <h1 style={{ fontSize: 22 }}>{title}</h1>
    <p role="alert" style={{ lineHeight: 1.7 }}>{hint}</p>
    <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
      {!missing && <button type="button" style={{ padding: "10px 16px", border: 0, borderRadius: 8, color: "white", background: "#295942" }}
        onClick={() => reset ? reset() : window.location.reload()}>{zh ? "重新加载" : "Reload"}</button>}
      <a style={{color: "inherit"}} href="/">{zh ? "返回首页" : "Home"}</a>
      <a style={{color: "inherit"}} href="/feedback">{zh ? "反馈问题" : "Feedback"}</a>
    </div>
  </main>;
}
