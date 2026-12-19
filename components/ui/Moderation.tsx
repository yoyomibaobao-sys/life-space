"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AppCardContext } from "./AppCardContext";
import UiIcon from "./UiIcon";
import type { DiscoveryProjectFeedItem } from "@/lib/discover-project-types";


type State = { is_hidden: boolean; version: number };
type Snapshot = { scope: string | null; actor: string; project?: State; records: Record<string, State> };
export type Review = State & { change: (confirmation?: "app-dialog") => Promise<void> };
export const RecordReviews = createContext<(id: string) => Review | undefined>(() => undefined);

export function useReview(ids: string[], archive: string | null = null, enabled = true) {
  const appFeed = useContext(AppCardContext) && !archive;
  const key = JSON.stringify(ids);
  const [actor, setActor] = useState("");
  const [loaded, setLoaded] = useState<{ actor: string; rows: DiscoveryProjectFeedItem[] }>();
  const [status, setStatus] = useState<Snapshot>();
  const [revision, refresh] = useState(0);
  const busy = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import("@/lib/supabase").then(({ supabase }) => {
      if (!active) return;
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (active) setActor(session?.user.id || "");
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => { active = false; unsubscribe?.(); };
  }, [enabled]);

  useEffect(() => {
    setLoaded(undefined);
    setStatus(undefined);
    if (!enabled || !actor) return;
    let active = true;
    async function load() {
      const { supabase } = await import("@/lib/supabase");
      const admin = await supabase.rpc("is_app_admin", { p_user_id: actor });
      if (!active || admin.error || admin.data !== true) return;
      const { enrichDiscoveryProjectMedia, enrichDiscoveryProjectViewCounts, normalizeDiscoveryProjectFeedRow } = await import("@/lib/discover-project-feed");
      const rows: DiscoveryProjectFeedItem[] = [];
      // Android can moderate visible records before hidden-card media resolves.
      if (appFeed) setLoaded({ actor, rows: [] });
      if (!archive) {
        // Only in component memory. Never persist privileged results in the feed cache.
        for (let start = 0; active; start += 100) {
          const { data, error } = await supabase.from("admin_review_feed").select("*")
            .order("latest_public_record_id").range(start, start + 99);
          if (error || !data) return;
          rows.push(...data.map(normalizeDiscoveryProjectFeedRow));
          if (data.length < 100) break;
        }
      }
      if (!active) return;
      const cards = rows.length ? await enrichDiscoveryProjectMedia(await enrichDiscoveryProjectViewCounts(rows)) : rows;
      if (active && (!appFeed || cards.length)) setLoaded({ actor, rows: cards });
    }
    void load().catch(() => { if (active && !appFeed) setStatus(undefined); });
    return () => { active = false; };
  }, [actor, enabled, archive, revision, appFeed]);

  useEffect(() => {
    if (!enabled || !loaded || loaded.actor !== actor) return;
    let active = true;
    async function update(rows: DiscoveryProjectFeedItem[]) {
      const { supabase } = await import("@/lib/supabase");
      const result = await supabase.rpc("admin_review_status", {
        p_archive: archive, p_records: [...JSON.parse(key), ...rows.map(x => x.latest_public_record_id)],
      });
      if (!active) return;
      setStatus(result.error || result.data?.actor !== actor ? undefined : { ...result.data, scope: archive });
    }
    void update(loaded.rows).catch(() => { if (active) setStatus(undefined); });
    return () => { active = false; };
  }, [actor, enabled, archive, loaded, key]);

  const valid = enabled && status?.actor === actor && status.scope === archive;
  function review(id: string, project = false): Review | undefined {
    const state = valid && (project ? status?.project : status?.records?.[id]);
    if (!state) return;
    return { ...state, async change(confirmation) {
      const hide = !state.is_hidden;
      if (busy.current) return;
      if (!(appFeed && confirmation === "app-dialog") && !window.confirm("确认" + (hide ? "屏蔽" : "恢复") + (project ? "该项目" : "这条记录") + "？")) return;
      busy.current = true;
      try {
        const { supabase } = await import("@/lib/supabase");
        const identity = await supabase.auth.getUser();
        if (identity.error || identity.data.user?.id !== actor) throw Error();
        const result = project
          ? await supabase.rpc("admin_moderate_archive", { p_id: id, p_hide: hide, p_expected_version: state.version })
          : await supabase.rpc("admin_moderate_record", {
              p_record_id: id, p_action: hide ? "hide" : "restore",
              p_reason_code: hide ? "other_severe" : null, p_admin_note: null,
              p_request_id: crypto.randomUUID(), p_expected_version: state.version, p_submission_id: null,
            });
        if (result.error || !result.data?.ok) throw Error();
        const next = { version: result.data.version, is_hidden: result.data.is_hidden };
        setStatus(old => !old || old.actor !== actor ? old : project
          ? { ...old, project: next } : { ...old, records: { ...old.records, [id]: next } });
      } catch {
        refresh(x => x + 1);
        window.alert("未能确认操作结果，请核对当前状态后重试。");
      } finally { busy.current = false; }
    }};
  }
  return { review, extra: valid && loaded?.actor === actor ? loaded.rows : [] };
}

export function ShieldBan() {
  return <UiIcon name="shield-ban" size={14}/>;
}

export function ReviewButton({ control, target }: { control: Review; target: string }) {
  return <button type="button" style={{ display:"inline-flex", alignItems:"center", gap:2, background:"none", border:0,
    pointerEvents:"auto", color:"#486348", fontSize:12, padding:0, whiteSpace:"nowrap", cursor:"pointer" }}
    onClick={e => { e.stopPropagation(); void control.change(); }}>
    {!control.is_hidden && <ShieldBan/>}{control.is_hidden ? "恢复" : "屏蔽"}{target}
  </button>;
}

export function RecordReview({ id }: { id: string }) {
  const control = useContext(RecordReviews)(id);
  return control ? <ReviewButton control={control} target="记录"/> : null;
}
