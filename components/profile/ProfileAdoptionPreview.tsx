"use client";

import Link from "@/components/navigation/InternalLink";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { formatProfileDate } from "@/lib/user-profile-shared";
import styles from "./MyActivityPanel.module.css";
import UiIcon from "@/components/ui/UiIcon";

type Direction = "received" | "sent";
const DIRECTIONS: Direction[] = ["sent", "received"];
type Flower = {
  id: string;
  record_id: string;
  comment_id: string;
  sender_user_id: string;
  receiver_user_id: string;
  created_at: string;
};
type PreviewItem = Flower & { direction: Direction; name: string; suggestion: string; archiveId: string | null };

const RECENT_LIMIT = 3;

export default function ProfileAdoptionPreview({ ownerId, receivedCount, sentCount }: {
  ownerId: string; receivedCount?: number; sentCount?: number;
}) {
  const { language, t } = useLanguage();
  const [result, setResult] = useState<{ items: PreviewItem[]; failed: Direction[] } | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(ownerId);
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setViewerId(session?.user.id ?? null);
      if (session?.user.id !== ownerId) setResult(null);
    });
    return () => subscription.unsubscribe();
  }, [ownerId]);
  const helpful = t.profile.helpful_page;
  const en = language === "en";

  useEffect(() => {
    if (viewerId !== ownerId) return;
    let cancelled = false;
    setResult(null);
    async function load() {
      try {
        const auth = await supabase.auth.getUser();
        if (auth.error || auth.data.user?.id !== ownerId) throw new Error("owner_unavailable");
        const read = (direction: Direction) => supabase.from("comment_flowers")
          .select("id, record_id, comment_id, sender_user_id, receiver_user_id, created_at")
          .eq(direction === "received" ? "receiver_user_id" : "sender_user_id", ownerId)
          .is("revoked_at", null)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(RECENT_LIMIT);
        const responses = await Promise.all(DIRECTIONS.map(read));
        const failed = DIRECTIONS.filter((_, i) => Boolean(responses[i].error));
        const flowers = responses.flatMap((response, i) => response.error ? [] : ((response.data || []) as Flower[]).map(row => ({...row, direction: DIRECTIONS[i]})));
        const ids = (values: string[]) => Array.from(new Set(values.filter(Boolean)));
        const participants = ids(flowers.map(row => row.direction === "received" ? row.sender_user_id : row.receiver_user_id));
        const comments = ids(flowers.map(row => row.comment_id));
        const records = ids(flowers.map(row => row.record_id));
        const [p, c, r] = await Promise.all([
          participants.length ? supabase.from("public_profiles").select("id, username").in("id", participants) : Promise.resolve({data: []}),
          comments.length ? supabase.from("comments").select("id, content").in("id", comments) : Promise.resolve({data: []}),
          records.length ? supabase.from("records").select("id, archive_id").in("id", records) : Promise.resolve({data: []}),
        ]);
        const profiles = new Map((p.data || []).map(row => [row.id, row.username as string | null]));
        const suggestions = new Map((c.data || []).map(row => [row.id, row.content as string | null]));
        const archives = new Map((r.data || []).map(row => [row.id, row.archive_id as string | null]));
        const current = await supabase.auth.getUser();
        if (!cancelled && !current.error && current.data.user?.id === ownerId) setResult({ failed, items: flowers.map(row => ({
          ...row,
          name: profiles.get(row.direction === "received" ? row.sender_user_id : row.receiver_user_id) || "",
          suggestion: suggestions.get(row.comment_id) || "",
          archiveId: archives.get(row.record_id) || null,
        })) });
      } catch {
        if (!cancelled) setResult({ items: [], failed: DIRECTIONS });
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [ownerId, viewerId]);

  const title = en ? "Adopted suggestions" : "采纳记录";
  const labels = { received: en ? "Received adoptions" : "被采纳", sent: en ? "Adopted suggestions" : "采纳" };
  if (viewerId !== ownerId) return null;
  return <section data-web-profile-adoption aria-label={title} className={styles.panel}>
    <div className={styles.heading}>
      <h2 style={{ display: "flex", alignItems: "center", gap: 6 }}><span data-profile-adoption-marker style={{ color: "#39753a", display: "inline-flex" }}><UiIcon name="helpful-filled" size={16} /></span>{title}</h2>
    </div>
    <div className={styles.adoptionColumns}>
      {DIRECTIONS.map(direction => {
        const count = direction === "sent" ? sentCount : receivedCount;
        const rows = (result?.items || []).filter(row => row.direction === direction).slice(0, RECENT_LIMIT);
        return <section key={direction} data-adoption-direction={direction} className={styles.adoptionColumn} aria-label={labels[direction]}>
          <div className={styles.adoptionHeading}>
            <h3>{labels[direction]}{count !== undefined ? <span className={styles.adoptionCount}> {count}</span> : null}</h3>
            <Link className={styles.viewAll} href={`/profile/helpful?tab=${direction}`}>{en ? "View all" : "查看全部"} <UiIcon name="arrow-right" size={13} /></Link>
          </div>
          {!result ? <p role="status" className={styles.message}>{t.archive.loading}</p>
            : result.failed.includes(direction) ? <p role="alert" className={styles.message}>{en ? "Could not load recent adoptions." : "暂时无法读取采纳记录。"}</p>
            : !rows.length ? <p className={styles.message}>{direction === "received" ? helpful.empty_received : helpful.empty_sent}</p>
            : <ul className={styles.list}>{rows.map(row => <li key={row.id} className={styles.item}>
              <div className={styles.meta}>
                <span className={styles.source}>{row.name || helpful.default_user}</span>
                {row.archiveId ? <Link href={`/archive/${row.archiveId}?record=${row.record_id}`} className={styles.source}>{helpful.view_record}</Link> : null}
                <time dateTime={row.created_at}>{formatProfileDate(row.created_at, language)}</time>
              </div>
              <p className={styles.excerpt}>{row.suggestion || helpful.comment_unavailable}</p>
            </li>)}</ul>}
        </section>;
      })}
    </div>
  </section>;
}
