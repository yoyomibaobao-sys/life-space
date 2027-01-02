"use client";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";

type Notice = { title: string; body: string };
type HistoryItem = Notice & { id: string; archived_at: string };
const field = {width:"100%",boxSizing:"border-box" as const,border:"1px solid #d5dfd1",borderRadius:12,padding:"10px 12px",font:"inherit",color:"#263326",background:"#fff"};
const action = {borderRadius:20,padding:"8px 16px",fontSize:14,border:"1px solid #d5dfd1",color:"#42663b",background:"#fff",minHeight:38};
const empty = { title: "", body: "" };

export default function SiteNotices({ manage = false, welcome = false }: { manage?: boolean; welcome?: boolean }) {
  const zh = useLanguage().language === "zh";
  const label = zh ? "网站通知" : "Site notice";
  const [notice, setNotice] = useState<Notice | null>(null);
  const [draft, setDraft] = useState(empty);
  const [expanded, setExpanded] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [historyRevision, refreshHistory] = useState(0);
  useEffect(() => {
    if (!manage) return;
    let active = true;
    async function loadHistory() {
      try {
        const { data,error } = await supabase.from("site_notice_history").select("id,title,body,archived_at").order("archived_at",{ascending:false});
        if (error) throw error;
        if (active) { setHistory(data || []); setHistoryError(false); }
      } catch { if (active) setHistoryError(true); }
    }
    void loadHistory();
    return () => { active = false; };
  }, [manage,historyRevision]);

  async function deleteHistory(id: string) {
    if (!manage || busy || deleting !== id) return;
    setBusy(true);
    try {
      const {error} = await supabase.from("site_notice_history").delete().eq("id",id).select("id").single();
      if (error) throw error;
      setHistory(items => items.filter(item => item.id !== id));
      setDeleting(null);
      refreshHistory(n => n + 1);
    } catch { setHistoryError(true); }
    finally { setBusy(false); }
  }
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await supabase.from("site_notices")
          .select("title,body").eq("id", 1).maybeSingle();
        if (error) throw error;
        if (active) {
          setNotice(data);
          setDraft(manage && data ? data : empty);
          setLoaded(true);
          setFailed(false);
        }
      } catch { if (active) { setNotice(null); setFailed(true); } }
    }
    void load();
    return () => { active = false; };
  }, [revision, manage]);

  async function save(remove = false) {
    if (!manage || !loaded || busy) return;
    const values = { title: draft.title.trim(), body: draft.body.trim() };
    if (!remove && (!values.title || !values.body)) return;
    setBusy(true);
    setFailed(false);
    try {
      const table = supabase.from("site_notices");
      const write = remove ? table.delete().eq("id", 1)
        : table.upsert({ id: 1, ...values }, { onConflict: "id" });
      const { error } = await write.select("id").single();
      if (error) throw error;
      setNotice(remove ? null : values);
      setDraft(remove ? empty : values);
      setWithdraw(false);
      refreshHistory(n => n + 1);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  const banner = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = banner.current;
    if (!el || !welcome || manage || !notice) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let resumeAt = performance.now() + 1600;
    let last = performance.now();
    let position = 0;
    let frame = 0;
    el.scrollLeft = 0;
    const pause = () => { resumeAt = performance.now() + 3500; };
    const tick = (now:number) => {
      const limit = el.scrollWidth - el.clientWidth;
      if (reduced.matches || limit <= 0) return;
      if (now < resumeAt || el.matches(":active") || document.activeElement === el && el.matches(":focus-visible")) {
        position = el.scrollLeft;
      } else if (position >= limit) {
        el.scrollLeft = position = 0;
        resumeAt = now + 1600;
      } else {
        position = Math.min(limit,position + Math.min(now-last,80)*0.03);
        el.scrollLeft = position;
        if (position >= limit) resumeAt = now + 1800;
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    el.addEventListener("pointerdown",pause);
    el.addEventListener("touchmove",pause);
    const restart = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(restart) : null;
    observer?.observe(el);
    reduced.addEventListener?.("change", restart);
    restart();
    return () => {
      observer?.disconnect();
      reduced.removeEventListener?.("change", restart);
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown",pause);
      el.removeEventListener("touchmove",pause);
    };
  },[notice,welcome,manage]);

  if (!manage && !notice) return null;
  if (welcome && !manage && notice) return (
    <section ref={banner} aria-label={label} tabIndex={0} style={{
      width:"100%", maxWidth:860, minWidth:0, margin:"0 auto", textAlign:"left",
      fontSize:13, lineHeight:1.55, whiteSpace:"nowrap", overflowX:"auto", overflowY:"hidden", scrollbarWidth:"none",
    }}>
      <strong>{notice.title}</strong>　{notice.body}
    </section>
  );
  if (!manage && notice) return (
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}
      style={{display:"flex", alignItems:"flex-start", gap:8, width:"100%", minWidth:0,
        textAlign:"left", background:"transparent", border:0, padding:"10px 0", color:"inherit",
        font:"inherit", fontSize:14, lineHeight:1.6, cursor:"pointer"}}>
      <span style={{minWidth:0, flex:1, overflowWrap:"anywhere", whiteSpace:expanded?"pre-wrap":"normal",
        display:expanded?"block":"-webkit-box", WebkitBoxOrient:"vertical", WebkitLineClamp:expanded?undefined:2,
        overflow:"hidden", maxHeight:expanded?undefined:"3.2em"}}>
        <strong>{notice.title}</strong>{expanded ? "\n" : "　"}{notice.body}
      </span>
      <span aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
    </button>
  );
  return <section aria-label={label} style={{ marginBlock:10, textAlign:"left", overflowWrap:"anywhere", fontSize:14, lineHeight:1.6 }}>
    <strong>{notice ? (zh?"当前公告":"Current announcement") : (zh?"发布公告":"New announcement")}</strong>
    {notice && <div style={{ marginTop:6 }}>
      <div style={{fontWeight:600}}>{notice.title}</div>
      <div style={{whiteSpace:"pre-wrap"}}>{notice.body}</div>
    </div>}
    {manage && loaded && <form style={{display:"grid", gap:8, marginTop:8}}
      onSubmit={event => {event.preventDefault(); if (!withdraw) void save();}}>
      <input style={field} required disabled={busy || withdraw} aria-label={zh?"通知标题":"Title"} placeholder={zh?"通知标题":"Title"}
        value={draft.title} onChange={event => setDraft({...draft,title:event.target.value})}/>
      <textarea style={field} rows={4} required disabled={busy || withdraw} aria-label={zh?"通知内容":"Message"} placeholder={zh?"通知内容":"Message"}
        value={draft.body} onChange={event => setDraft({...draft,body:event.target.value})}/>
      {!withdraw && <button type="submit" style={{...action,background:"#527c46",color:"#fff",opacity:busy || !draft.title.trim() || !draft.body.trim()?0.55:1}} disabled={busy || !draft.title.trim() || !draft.body.trim()}>
        {notice ? (zh?"替换当前通知":"Replace current notice") : (zh?"发布网站通知":"Publish notice")}
      </button>}
      {notice && (withdraw ? <>
        <button type="button" style={action} disabled={busy} onClick={()=>void save(true)}>{zh?"确认撤下":"Confirm withdrawal"}</button>
        <button type="button" style={action} disabled={busy} onClick={()=>setWithdraw(false)}>{zh?"取消":"Cancel"}</button>
      </> : <button type="button" style={action} disabled={busy} onClick={()=>setWithdraw(true)}>{zh?"撤下":"Withdraw"}</button>)}
    </form>}
    {manage && failed && (loaded ? <span role="alert">{zh?"操作未完成，请重试":"Could not save. Please retry."}</span>
      : <button type="button" onClick={()=>setRevision(r=>r+1)}>{zh?"重新加载通知":"Reload notice"}</button>)}
    {manage && <div style={{marginTop:16,borderTop:"1px solid #e4ece0",paddingTop:12}}>
      <strong>{zh?"历史公告":"Past announcements"}</strong>
      {historyError && <button type="button" style={action} onClick={()=>refreshHistory(n=>n+1)}>{zh?"操作未完成，重新加载":"Reload history"}</button>}
      {!historyError && !history.length && <div style={{color:"#73816e"}}>{zh?"暂无历史公告":"No past announcements"}</div>}
      {history.map(item => <article key={item.id} style={{borderTop:"1px solid #e4ece0",marginTop:10,paddingTop:10}}>
        <details><summary style={{cursor:"pointer"}}>{item.title}</summary>
          <div style={{whiteSpace:"pre-wrap"}}>{item.body}</div>
        </details>
        <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:6,marginTop:6}}>
          <time style={{color:"#73816e",marginRight:"auto",fontSize:12}}>{new Date(item.archived_at).toLocaleString(zh?"zh-CN":"en")}</time>
          {deleting === item.id && <button type="button" style={action} disabled={busy} onClick={()=>setDeleting(null)}>{zh?"取消":"Cancel"}</button>}
          <button type="button" style={{...action,color:"#ac4537"}} disabled={busy} onClick={()=>deleting === item.id ? void deleteHistory(item.id) : setDeleting(item.id)}>
            {deleting === item.id ? (zh?"确认删除":"Confirm deletion") : (zh?"删除":"Delete")}
          </button>
        </div>
      </article>)}
    </div>}
  </section>;
}
