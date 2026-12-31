"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";

type Notice = { title: string; body: string };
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
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  if (!manage && !notice) return null;
  if (welcome && !manage && notice) return (
    <section aria-label={label} tabIndex={0} style={{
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
    <strong>{label}</strong>
    {notice && <div style={{ marginTop:6 }}>
      <div style={{fontWeight:600}}>{notice.title}</div>
      <div style={{whiteSpace:"pre-wrap"}}>{notice.body}</div>
    </div>}
    {manage && loaded && <form style={{display:"grid", gap:8, marginTop:8}}
      onSubmit={event => {event.preventDefault(); if (!withdraw) void save();}}>
      <input required disabled={busy || withdraw} aria-label={zh?"通知标题":"Title"} placeholder={zh?"通知标题":"Title"}
        value={draft.title} onChange={event => setDraft({...draft,title:event.target.value})}/>
      <textarea required disabled={busy || withdraw} aria-label={zh?"通知内容":"Message"} placeholder={zh?"通知内容":"Message"}
        value={draft.body} onChange={event => setDraft({...draft,body:event.target.value})}/>
      {!withdraw && <button type="submit" disabled={busy || !draft.title.trim() || !draft.body.trim()}>
        {notice ? (zh?"替换当前通知":"Replace current notice") : (zh?"发布网站通知":"Publish notice")}
      </button>}
      {notice && (withdraw ? <>
        <button type="button" disabled={busy} onClick={()=>void save(true)}>{zh?"确认撤下":"Confirm withdrawal"}</button>
        <button type="button" disabled={busy} onClick={()=>setWithdraw(false)}>{zh?"取消":"Cancel"}</button>
      </> : <button type="button" disabled={busy} onClick={()=>setWithdraw(true)}>{zh?"撤下":"Withdraw"}</button>)}
    </form>}
    {manage && failed && (loaded ? <span role="alert">{zh?"操作未完成，请重试":"Could not save. Please retry."}</span>
      : <button type="button" onClick={()=>setRevision(r=>r+1)}>{zh?"重新加载通知":"Reload notice"}</button>)}
  </section>;
}
