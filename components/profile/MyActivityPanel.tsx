"use client";
import { useEffect, useState } from "react";
import Link from "@/components/navigation/InternalLink";
import UiIcon from "@/components/ui/UiIcon";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { supabase } from "@/lib/supabase";
import { getFeedbackCategoryLabel, getSupportStatusLabel, normalizeSupportRows, type SupportSubmissionRow } from "@/lib/support-submissions";
import styles from "./MyActivityPanel.module.css";

type Kind = "discover" | "market" | "feedback";
type Filter = Kind | "all";
type Comment = { id: string; content: string; created_at: string; record_id?: string; card_id?: string; market_post_id?: string; record?: {archive_id: string; archive?: {title: string}}; card?: {title: string}; post?: {title: string} };
type Activity = { id: string; kind: Kind; title: string; content: string; createdAt: string; href?: string; status?: string; supplement?: string | null };
const filters: Filter[] = ["all", "discover", "market", "feedback"];
const labels: Record<Filter, [string, string]> = {
  all: ["全部", "All"], discover: ["发现评论", "Discover comments"],
  market: ["集市留言", "Market messages"], feedback: ["网页反馈", "Website feedback"],
};
const PAGE_SIZE = 25;
function dateLabel(value: string, language: "zh" | "en") {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date) : "";
}

async function fetchMyActivity(ownerId: string, count: number, signal: AbortSignal, language: "zh" | "en") {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== ownerId || signal.aborted) throw new Error("auth changed");
  const read = (table: string, select: string) => supabase.from(table)
    .select(select).eq("user_id", ownerId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(count).abortSignal(signal);
  const [r, c, m, f] = await Promise.all([
    read("comments", "id,content,created_at,record_id,record:records(archive_id,archive:archives(title))"),
    read("experience_card_comments", "id,content,created_at,card_id,card:experience_cards(title)"),
    read("market_comments", "id,content,created_at,market_post_id,post:market_posts(title)"),
    supabase.rpc("get_my_support_submissions", { p_kind: "feedback", p_limit: Math.min(count, 100) }).abortSignal(signal),
  ]);
  const failed: Kind[] = [];
  if (r.error || c.error) failed.push("discover");
  if (m.error) failed.push("market");
  if (f.error) failed.push("feedback");
  const records = (r.data ?? []) as unknown as Comment[];
  const cards = (c.data ?? []) as unknown as Comment[];
  const market = (m.data ?? []) as unknown as Comment[];
  const feedback = normalizeSupportRows<SupportSubmissionRow>(f.data);
  const en = language === "en";
  const items: Activity[] = [
    ...records.map((row): Activity => ({ id: "record:" + row.id, kind: "discover", title: row.record?.archive?.title || (en ? "Project record" : "项目记录"), content: row.content, createdAt: row.created_at,
      href: row.record?.archive && row.record.archive_id ? `/archive/${encodeURIComponent(row.record.archive_id)}?record=${encodeURIComponent(row.record_id || "")}` : undefined })),
    ...cards.map((row): Activity => ({ id: "card:" + row.id, kind: "discover", title: row.card?.title || (en ? "Experience card" : "经验卡"),
      content: row.content, createdAt: row.created_at, href: row.card && row.card_id ? `/experience-cards/${encodeURIComponent(row.card_id)}` : undefined })),
    ...market.map((row): Activity => ({ id: "market:" + row.id, kind: "market", title: row.post?.title || (en ? "Market listing" : "集市商品"),
      content: row.content, createdAt: row.created_at, href: row.post && row.market_post_id ? `/market/${encodeURIComponent(row.market_post_id)}` : undefined })),
    ...feedback.map((row): Activity => ({ id: "feedback:" + row.id, kind: "feedback", title: getFeedbackCategoryLabel(row.category, language), content: row.content || "", supplement: row.supplement,
      createdAt: row.created_at, href: `/feedback?submission=${encodeURIComponent(row.id)}`, status: getSupportStatusLabel(row.status, language) })),
  ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
  const current = await supabase.auth.getUser();
  if (signal.aborted || current.error || current.data.user?.id !== ownerId) throw new Error("auth changed");
  return { items, failed, more: { discover: records.length >= count || cards.length >= count, market: market.length >= count, feedback: count < 100 && feedback.length >= count }, feedbackCapped: feedback.length >= 100 };
}

export default function MyActivityPanel({ ownerId, preview = false, embedded = false }: { ownerId: string; embedded?: boolean; preview?: boolean }) {
  const { language } = useLanguage();
  const en = language === "en";
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchMyActivity>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(ownerId);
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setViewerId(session?.user.id ?? null);
      if (session?.user.id !== ownerId) setData(null);
    });
    return () => subscription.unsubscribe();
  }, [ownerId]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(false);
    if (viewerId !== ownerId) { setData(null); return () => controller.abort(); }
    void fetchMyActivity(ownerId, preview ? 5 : limit, controller.signal, language)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ownerId, viewerId, preview, limit, retry, language]);
  const title = en ? "Comments & messages" : "评论和留言";
  if (viewerId !== ownerId) return null;
  const filtered = (data?.items || []).filter(row => filter === "all" || row.kind === filter);
  const visible = filtered.slice(0, preview ? 3 : limit);
  const failed = error || Boolean(data?.failed.some(kind => filter === "all" || kind === filter));
  const hasMore = !preview && (filtered.length > limit || (data && (filter === "all" ? Object.values(data.more).some(Boolean) : data.more[filter])));
  return (
    <section className={embedded ? styles.embedded : styles.panel} aria-label={title}>
      {!embedded && <div className={styles.heading}>
        <h2>{title}</h2>
        {preview && <Link href="/profile/activity" className={styles.viewAll}>{en ? "View all" : "查看全部"} <UiIcon name="arrow-right" size={13} /></Link>}
      </div>}
      <div className={styles.filters} aria-label={en ? "Filter activity" : "筛选评论和留言"}>
        {filters.map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{labels[key][en ? 1 : 0]}</button>)}
      </div>
      {loading && !data && <p className={styles.message} role="status">{en ? "Loading…" : "正在加载…"}</p>}
      {failed && <p className={styles.message} role="alert">{en ? "Some activity could not be loaded." : "部分评论或留言加载失败。"} <button type="button" className={styles.textButton} onClick={() => setRetry(value => value + 1)}>{en ? "Retry" : "重试"}</button></p>}
      {!loading && !failed && !visible.length && <p className={styles.message}>{en ? "No activity in this category yet." : "暂无此类评论或留言"}</p>}
      {visible.length > 0 && <ul className={styles.list}>
        {visible.map(row => <li key={row.id} className={styles.item}>
          <div className={styles.meta}><span className={styles.kind}>{labels[row.kind][en ? 1 : 0]}</span>
            {row.href ? <Link className={styles.source} href={row.href}>{row.title}</Link> : <span className={styles.source}>{row.title}</span>}
            {row.status && <span className={styles.status}>{row.status}</span>}
            <time dateTime={row.createdAt}>{dateLabel(row.createdAt, language)}</time></div>
          <p className={preview ? styles.excerpt : styles.content}>{row.content}</p>
          {!preview && row.supplement && <p className={styles.content}>{en ? "Supplement: " : "补充："}{row.supplement}</p>}
        </li>)}
      </ul>}
      {hasMore && <button type="button" className={styles.loadMore} disabled={loading} onClick={() => setLimit(value => value + PAGE_SIZE)}>{loading ? (en ? "Loading…" : "正在加载…") : (en ? "Load more" : "加载更多")}</button>}
      {!preview && data?.feedbackCapped && (filter === "all" || filter === "feedback") && <p className={styles.message}>{en ? "Feedback shows the latest 100 submissions." : "反馈留言显示最近 100 条。"}</p>}
    </section>
  );
}
