import { getTimeValue } from "./follow-utils";

// Keep one record-time watermark per followed project, scoped to this account.
type Reads = Readonly<Record<string, number>>;
const empty: Reads = {};
const snapshots = new Map<string, Reads>();
const listeners = new Set<() => void>();
const storageKey = (viewer: string) => "ls:follow-project-reads:v1:" + viewer;

export function projectReads(viewer?: string | null): Reads {
  if (!viewer || typeof window === "undefined") return empty;
  const cached = snapshots.get(viewer);
  if (cached) return cached;
  let reads = empty;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(viewer)) || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) reads = parsed;
  } catch { /* Keep reads in memory if storage is unavailable. */ }
  snapshots.set(viewer, reads);
  return reads;
}

export function subscribeProjectReads(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function projectUnread(reads: Reads, id: string, latest: string | null, followedAt: string | null) {
  const baseline = Math.max(getTimeValue(followedAt), Number(reads[id]) || 0);
  return baseline > 0 && getTimeValue(latest) > baseline;
}

export function markProjectRead(viewer: string, id: string, latest: string) {
  const time = getTimeValue(latest);
  if (!viewer || !id || !time) return;
  const reads = projectReads(viewer);
  if (time <= (Number(reads[id]) || 0)) return;
  const next = { ...reads, [id]: time };
  snapshots.set(viewer, next);
  try { window.localStorage.setItem(storageKey(viewer), JSON.stringify(next)); } catch { /* Session still works. */ }
  listeners.forEach(notify => notify());
}
