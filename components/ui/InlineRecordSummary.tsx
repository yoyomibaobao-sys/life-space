"use client";

import { useContext, useLayoutEffect, useEffect, useRef, useState } from "react";
import { useWeb } from "./WebCards";
import { AppCardContext, appCardDate } from "./AppCardContext";
import CompactActivityTime from "@/components/ui/CompactActivityTime";
import { formatCardDate } from "@/lib/date-time";
import { fitInlineSummary } from "@/lib/fit-inline-summary";
import { useLanguage } from "@/lib/i18n/useLanguage";
import styles from "./InlineRecordSummary.module.css";

type SummaryProps = {
  text?: string | null;
  time?: string | null;
  className?: string;
  ownerDate?: boolean;
  reserveEmptyLine?: boolean;
};

export default function InlineRecordSummary(props: SummaryProps) {
  const app = useContext(AppCardContext);
  const web = useWeb();
  if (app || web || props.ownerDate) return <MeasuredSummary {...props} />;
  return <WebSummary {...props} />;
}

function WebSummary({ text, time, className }: SummaryProps) {
  const { language } = useLanguage();
  const normalizedText = (text || "").replace(/\s+/gu, " ").trim();
  const [visibleText, setVisibleText] = useState(normalizedText);
  const containerRef = useRef<HTMLSpanElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const probeTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const probe = probeRef.current;
    const probeText = probeTextRef.current;
    if (!container || !probe || !probeText) return;
    let disposed = false;
    let frame = 0;
    const measure = () => {
      if (disposed || !container.clientWidth) return;
      const computed = window.getComputedStyle(container);
      const lineHeight = Number.parseFloat(computed.lineHeight) || Number.parseFloat(computed.fontSize) * 1.4;
      const fitted = fitInlineSummary(normalizedText, (candidate) => {
        probeText.textContent = candidate;
        return probe.getBoundingClientRect().height <= lineHeight * 2 + 1;
      });
      setVisibleText(fitted);
    };
    const schedule = () => {
      if (disposed) return;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(container);
    window.addEventListener("resize", schedule);
    void document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame);
    };
  }, [normalizedText, time, language]);

  if (!normalizedText && !time) return null;
  const timeNode = time ? <CompactActivityTime value={time} className={styles.time} /> : null;

  return (
    <span ref={containerRef} className={`${styles.summary} ${className || ""}`}>
      <span className={styles.flow}>
        <span title={normalizedText || undefined}>{visibleText}</span>
        {timeNode}
      </span>
      <span ref={probeRef} className={styles.probe} aria-hidden="true">
        <span ref={probeTextRef} />
        {timeNode}
      </span>
    </span>
  );
}

// Measure with the rendered font and date. Each visible line participates in the
// card's flex distribution so a second line receives the same gap as the other rows.
function MeasuredSummary({ text, time, className, ownerDate, reserveEmptyLine = ownerDate }: SummaryProps) {
  const { language } = useLanguage();
  const note = (text || "").replace(/\s+/gu, " ").trim();
  const probe = useRef<HTMLSpanElement>(null);
  const [lines, setLines] = useState<string[]>([note]);
  const date = ownerDate ? appCardDate(formatCardDate(time)) : "";
  const stamp = ownerDate
    ? date && <time dateTime={time || undefined} className={styles.time}>{date}</time>
    : time && <CompactActivityTime value={time} className={styles.time} />;

  useLayoutEffect(() => {
    const sample = probe.current;
    const parent = sample?.offsetParent;
    if (!sample || !parent) return;
    const prose = sample.firstElementChild as HTMLElement;
    function measure() {
      if (!sample || !sample.clientWidth) return;
      const lineHeight = parseFloat(getComputedStyle(sample).lineHeight);
      const fits = (value: string) => {
        prose.textContent = value;
        return sample!.getBoundingClientRect().height <= 2 * lineHeight + 1;
      };
      const fitted = fitInlineSummary(note, fits);
      prose.textContent = fitted;
      let next = [fitted];
      if (!note && reserveEmptyLine) next = ["", ""];
      else if (sample.getBoundingClientRect().height > lineHeight + 1 && prose.firstChild) {
        const range = document.createRange();
        range.setStart(prose.firstChild, 0);
        let low = 0, high = fitted.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          range.setEnd(prose.firstChild, mid);
          if (range.getBoundingClientRect().height > lineHeight * 1.6) high = mid - 1;
          else low = mid;
        }
        next = [fitted.slice(0, low).trimEnd(), fitted.slice(low).trimStart()];
      }
      setLines(old => old.length === next.length && old.every((line, i) => line === next[i]) ? old : next);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    document.fonts?.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", measure);
    };
  }, [note, time, language, ownerDate, reserveEmptyLine]);

  return <span className={className} data-app-summary="" title={note || undefined}>
    {lines.map((line, i) => <span key={i} data-summary-line="">
      {line}{i === lines.length - 1 && stamp ? <>{line && " "}{stamp}</> : null}
    </span>)}
    <span ref={probe} data-summary-measure="" aria-hidden="true"><span />{note && stamp ? " " : null}{stamp}</span>
  </span>;
}
