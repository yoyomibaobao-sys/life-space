"use client";

import Link from "@/components/navigation/InternalLink";
import { useRef, useState, type FormEvent } from "react";
import { buildLoginHref } from "@/lib/auth-return";
import { useLanguage } from "@/lib/i18n/useLanguage";
import { getSupportCopy } from "@/lib/i18n/support-workflow";
import { getReportTarget, safeSupportUrl } from "@/lib/support-links";
import { FEEDBACK_CATEGORIES, REPORT_CATEGORIES, getFeedbackCategoryLabel, getReportCategoryLabel, type SupportRpcResult, type SupportSubmissionKind } from "@/lib/support-submissions";
import { supabase } from "@/lib/supabase";
import { useSupportIdentity } from "./useSupportIdentity";
import SupportHistory from "./SupportHistory";
import styles from "./support.module.css";

const FEEDBACK_EMAIL = "yoyomibaobao@gmail.com";

export default function SupportCenter({ kind, initialTarget = "", initialSubmission = "" }: { kind: SupportSubmissionKind; initialTarget?: string; initialSubmission?: string }) {
  const { language, t } = useLanguage();
  const copy = getSupportCopy(language);
  const { userId, error, retry } = useSupportIdentity();
  const [emailStatus, setEmailStatus] = useState("");
  const path = kind === "report" ? "/report" : "/feedback";
  const query = new URLSearchParams();
  if (kind === "report" && getReportTarget(initialTarget)) query.set("target", initialTarget);
  if (initialSubmission) query.set("submission", initialSubmission);
  const returnTo = `${path}${query.size ? `?${query.toString()}` : ""}`;
  return <main className={styles.page}>
    <Link href="/profile" className="mobile-app-desktop-only">{copy.back}</Link>
    <h1 className="mobile-app-desktop-only">{kind === "report" ? copy.report : copy.feedback}</h1>
    <div className={styles.row}>
      <p className={styles.note}>{copy.intro}</p>
      {kind === "report" && <Link href="/feedback">{copy.feedback}</Link>}
    </div>
    {error ? <p role="alert" className={styles.error}>{copy.loadError} <button className={styles.secondary} onClick={retry}>{copy.retry}</button></p>
      : userId === undefined ? <p role="status">{copy.loading}</p>
      : !userId ? <section className={styles.card}><p>{copy.signInHint}</p><Link href={buildLoginHref(returnTo)}>{copy.signIn}</Link></section>
      : <SignedInSupport key={`${userId}-${kind}-${initialTarget}`} kind={kind} initialTarget={initialTarget} initialSubmission={initialSubmission} userId={userId} />}
    <aside className={styles.card}>
      <h2>{copy.emailTitle}</h2><p className={styles.note}>{copy.emailHint}</p>
      <div className={styles.actions}>
        <a href={`mailto:${FEEDBACK_EMAIL}`}>{FEEDBACK_EMAIL}</a>
        <button className={styles.secondary} onClick={async () => {
          try { await navigator.clipboard.writeText(FEEDBACK_EMAIL); setEmailStatus(copy.copied); }
          catch { setEmailStatus(FEEDBACK_EMAIL); }
        }}>{copy.copyEmail}</button>
      </div><p role="status" className={styles.note}>{emailStatus}</p>
    </aside>
    {kind === "feedback" && <section className={styles.intent}>
      <h2>{t.feedback_intent_title}</h2><p>{t.feedback_intent_p1}</p><p>{t.feedback_intent_p2}</p>
    </section>}
  </main>;
}

function SignedInSupport({ kind, initialTarget, initialSubmission, userId }: { kind: SupportSubmissionKind; initialTarget: string; initialSubmission: string; userId: string }) {
  const { language } = useLanguage();
  const copy = getSupportCopy(language);
  const [targetInput, setTargetInput] = useState(initialTarget);
  const [category, setCategory] = useState("");
  const [content, setContent] = useState("");
  const [source, setSource] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [revision, setRevision] = useState(0);
  const [submittedId, setSubmittedId] = useState("");
  const categories = kind === "report" ? REPORT_CATEGORIES : FEEDBACK_CATEGORIES;
  const categoryLabel = kind === "report" ? getReportCategoryLabel : getFeedbackCategoryLabel;
  const requiredContent = kind === "feedback";
  const target = getReportTarget(targetInput);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    setFailed(true); setMessage("");
    if (!category || (requiredContent && !content.trim())) { setMessage(copy.required); return; }
    if ((kind === "report" && !target) || (source.trim() && !safeSupportUrl(source))) { setMessage(copy.targetError); return; }
    inFlight.current = true; setSaving(true);
    try {
      const identity = await supabase.auth.getUser();
      if (identity.error || identity.data.user?.id !== userId) { setMessage(copy.signInHint); return; }
      const { data, error } = await supabase.rpc("submit_support_submission", {
        p_kind: kind, p_category: category, p_content: content.trim(),
        p_source_url: kind === "report" ? target?.url : safeSupportUrl(source),
        p_target_type: kind === "report" ? target?.type : null,
        p_target_id: kind === "report" ? target?.id : null,
        p_target_url: kind === "report" ? target?.url : null,
      });
      const result = data as SupportRpcResult | null;
      if (error || !result?.ok) {
        const reason = result?.error;
        const messages: Record<string, string> = {
          rate_limited: copy.rateLimited,
          authentication_required: copy.signInHint,
          profile_required: language === "zh" ? "请先完善账号资料，再提交。" : "Complete your account profile before submitting.",
          invalid_target: copy.targetError,
          target_unavailable: language === "zh" ? "该记录已不可公开访问，请重新选择公开记录。" : "This record is no longer publicly accessible. Select another public record.",
          invalid_category: copy.required,
          invalid_content: copy.required,
        };
        console.warn("Support submission rejected", error?.code || reason || "unknown");
        setMessage(reason && messages[reason] || copy.submitError);
        return;
      }
      setFailed(false); setMessage(result.duplicate ? copy.duplicate : kind === "report" ? copy.reportSubmitted : copy.submitted);
      if (!result.duplicate) setContent("");
      setSubmittedId(result.id || ""); setRevision(value => value + 1);
    } catch { setMessage(copy.submitError); }
    finally { inFlight.current = false; setSaving(false); }
  }
  return <>
    <section className={styles.card}>
      <form className={styles.form} onSubmit={submit}>
        {kind === "report" && <label className={styles.field}>{copy.target}
          <input value={targetInput} onChange={e => setTargetInput(e.target.value)} maxLength={2000} required disabled={saving} />
          <span className={styles.note}>{copy.targetHint}</span>
        </label>}
        <label className={styles.field}>{copy.category}
          <select value={category} onChange={e => setCategory(e.target.value)} required disabled={saving}>
            <option value="">{copy.choose}</option>{categories.map(value => <option key={value} value={value}>{categoryLabel(value, language)}</option>)}
          </select>
        </label>
        <label className={styles.field}>{copy.content}{requiredContent ? "" : copy.optional}
          <textarea value={content} onChange={e => setContent(e.target.value)} maxLength={4000} required={requiredContent} disabled={saving} />
        </label>
        {kind === "feedback" && <label className={styles.field}>{copy.source}
          <input value={source} onChange={e => setSource(e.target.value)} maxLength={2000} disabled={saving} />
        </label>}
        <p className={styles.note}>{copy.privacy}</p>
        <button type="submit" className={styles.button} disabled={saving}>{saving ? copy.submitting : copy.submit}</button>
        {message && <p role={failed ? "alert" : "status"} className={failed ? styles.error : styles.message}>{message}</p>}
      </form>
    </section>
    <SupportHistory kind={kind} revision={revision} highlightedId={submittedId || initialSubmission} />
  </>;
}
