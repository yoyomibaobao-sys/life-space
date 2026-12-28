import { getAndroidAuthSnapshot, resolveAndroidReadOwner } from "./android-auth-state";

export function previewExperienceCards<T extends {coverUrl: string | null; thumbnailUrl?: string | null}>(cards: T[]) {
  return cards.slice(0, 24).map(card => ({...card, coverUrl: card.thumbnailUrl ?? null, playback_media_ids: undefined}));
}

const prefix = "ls:first-screen:v1:";
const lifetime = 5 * 60_000;

// Keep fallback cover URLs in memory only, scoped to the verified account.
const sessionHeads = new Map<string, {key: string; time: number; data: unknown}>();
const prepared = new Map<string, {request: Promise<unknown>; completedAt: number | null}>();
const entered = new Set<string>();

// A startup read and a foreground read share the same work. Only an unvisited
// startup result can be consumed once after that work has finished.
export function requestList<T>(scope: string, load: () => Promise<T>, background = false): Promise<T | undefined> {
  const existing = prepared.get(scope);
  if (background && entered.has(scope)) return Promise.resolve(undefined);
  if (!background) entered.add(scope);
  if (existing && (existing.completedAt === null || Date.now() - existing.completedAt < lifetime)) {
    if (!background) void existing.request.finally(() => { if (prepared.get(scope) === existing) prepared.delete(scope); }).catch(() => {});
    return existing.request as Promise<T>;
  }
  const entry: {request: Promise<T>; completedAt: number | null} = {
    request: Promise.resolve().then(load), completedAt: null,
  };
  prepared.set(scope, entry);
  entry.request.then(() => {
    entry.completedAt = Date.now();
    if (!background && prepared.get(scope) === entry) prepared.delete(scope);
  }, () => { if (prepared.get(scope) === entry) prepared.delete(scope); });
  return entry.request;
}

const warming = new Set<string>();
export function warmThumbnails(urls: (string | null | undefined)[]) {
  if (typeof Image === "undefined") return;
  for (const url of new Set(urls)) {
    if (warming.size >= 8) break;
    if (!url || !/^https:\/\//i.test(url) || warming.has(url)) continue;
    const image = new Image();
    warming.add(url);
    image.onload = image.onerror = () => { warming.delete(url); };
    image.fetchPriority = "low";
    image.src = url;
  }
}

export function firstScreen(owner: string | null | undefined, language: string, page: string) {
  // Only public and followed feed previews can bridge launches. Never extend
  // the lifetime of in-memory cover URLs, shared requests or personal data.
  const feed = ["market", "following", "following-experience", "following-videos", "discover-experience"].includes(page)
    || page.startsWith('["signed-in","verified",');
  const diskLifetime = feed ? 24 * 60 * 60_000 : lifetime;
  const key = prefix + JSON.stringify([owner, language, page]);
  function canRead() {
    if (!owner || typeof window === "undefined") return false;
    const auth = getAndroidAuthSnapshot();
    return !auth.explicitSignedOut && resolveAndroidReadOwner(auth)?.userId === owner;
  }
  function canWrite() {
    if (!canRead() || window.navigator?.onLine === false) return false;
    const auth = getAndroidAuthSnapshot();
    return auth.status === "signed-in" && auth.verification === "verified" && auth.sessionUserId === owner;
  }
  return {
    read<T>(): T | undefined {
      if (!canRead() || (feed && !canWrite())) return;
      const head = sessionHeads.get(page);
      if (head?.key === key && Date.now() - head.time < lifetime) return head.data as T;
      try {
        const value = JSON.parse(localStorage.getItem(key) || "null");
        if (value && Date.now() - value.time < diskLifetime) return value.data as T;
        if (value) localStorage.removeItem(key);
      } catch { /* Cache is optional. */ }
    },
    save<T>(data: T, sessionPreview?: T) {
      if (!canWrite()) return;
      if (page === "my-experience" || page === "market") {
        if (sessionPreview) sessionHeads.set(page, {key, time: Date.now(), data: sessionPreview});
        else sessionHeads.delete(page);
      }
      try {
        const value = JSON.stringify({ time: Date.now(), data });
        if (value.length <= 140_000) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
      } catch { /* Storage pressure must not interrupt a list or a draft. */ }
    },
    clear() {
      if (!owner) return;
      if (sessionHeads.get(page)?.key === key) sessionHeads.delete(page);
      try { localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
    },
  };
}

export function removeRedundantPreviews() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const page = JSON.parse(key.slice(prefix.length))[2];
      if (page === "projects" || page === "plant-list") localStorage.removeItem(key);
    }
  } catch { /* Offline catalogs and pending records use separate storage. */ }
}
export function clearFirstScreens() {
  sessionHeads.clear();
  prepared.clear(); entered.clear();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {}
}

export function observeFeedEnd(node: Element | null, load: () => void) {
  if (!node) return;
  if (typeof IntersectionObserver === "undefined") { load(); return; }
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    load();
  }, { rootMargin: "0px 0px 480px 0px" });
  observer.observe(node);
  return () => observer.disconnect();
}
