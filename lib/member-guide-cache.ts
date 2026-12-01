// Guide text only: never cache projects, records, photos, interests or tokens.
import { supabase } from "@/lib/supabase";
import { rememberPublicGuideCatalogRows } from "@/lib/offline-guide-directory";
import { isMissingDatabaseFunction } from "@/lib/supabase-schema-compat";

export type GuideCacheKind = "plant" | "guide";
export type GuideCacheLanguage = "zh" | "en";
export type MemberGuideCacheRow = {
  id: string;
  catalog: Record<string, unknown>;
  detail: Record<string, unknown>;
};
type Page = {revision: string; rows: MemberGuideCacheRow[]};
type Bundle = {
  ownerId: string;
  kind: GuideCacheKind;
  language: GuideCacheLanguage;
  checkedAt: number;
  pages: Page[];
};
type Entry = {ownerId: string; kind: GuideCacheKind; language: GuideCacheLanguage; checkedAt: number; row: MemberGuideCacheRow};
const DB = "lifespace-member-guide-cache-v1";
const STORE = "guide-text";
const PAGE_SIZE = 40;
const REFRESH_MS = 24 * 60 * 60 * 1000;
const memory = new Map<string, unknown>();
const inflight = new Map<string, Promise<boolean>>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const key = (ownerId: string, kind: GuideCacheKind, language: GuideCacheLanguage) => [ownerId, kind, language].join(":");
function validRow(value: unknown, kind: GuideCacheKind): value is MemberGuideCacheRow {
  if (!record(value) || typeof value.id !== "string" || !uuid.test(value.id) || !record(value.catalog) ||
      value.catalog.id !== value.id || value.catalog.is_active !== true || !record(value.detail)) return false;
  return kind === "plant"
    ? ["parameters","growth_cycle","care_guide"].every(field => Object.hasOwn(value.detail as object, field))
    : ["parameters","sections","cautions"].every(field => Array.isArray((value.detail as Record<string,unknown>)[field]));
}
function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(Error("guide storage unavailable")); return; }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error("guide storage blocked"));
  });
}
async function read(key: string) {
  if (memory.has(key)) return memory.get(key);
  try {
    const db = await openStore();
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const r = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      if (value) memory.set(key, value);
      return value;
    } finally { db.close(); }
  } catch { return undefined; }
}
async function write(key: string, value: unknown) {
  memory.set(key, value);
  try {
    const db = await openStore();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
        tx.objectStore(STORE).put(value, key);
      });
      return true;
    } finally { db.close(); }
  } catch { return false; }
}
async function bundle(ownerId: string, kind: GuideCacheKind, language: GuideCacheLanguage): Promise<Bundle | null> {
  const saved = await read("bundle:" + key(ownerId, kind, language)) as Bundle | undefined;
  if (!saved || saved.ownerId !== ownerId || saved.kind !== kind || saved.language !== language ||
      !Number.isFinite(saved.checkedAt) || !Array.isArray(saved.pages) ||
      saved.pages.some(p => typeof p.revision !== "string" || !Array.isArray(p.rows) || p.rows.some(row => !validRow(row, kind)))) return null;
  return saved;
}
export async function readMemberGuideLibrary(ownerId: string | null | undefined, kind: GuideCacheKind, language: GuideCacheLanguage) {
  if (!ownerId) return null;
  const saved = await bundle(ownerId, kind, language);
  return saved ? saved.pages.flatMap(page => page.rows) : null;
}
function canonicalLookup(row: MemberGuideCacheRow, lookup: string, kind: GuideCacheKind) {
  if (row.id === lookup) return true;
  if (kind !== "plant") return false;
  const term = lookup.normalize("NFKC").trim().toLowerCase();
  const normalize = (value: unknown) => typeof value === "string" ? value.normalize("NFKC").trim().toLowerCase() : "";
  return [row.catalog.slug, row.catalog.common_name].some(value => normalize(value) === term) ||
    (Array.isArray(row.catalog.aliases) && row.catalog.aliases.some(alias => record(alias) && alias.relation_type === "exact" && normalize(alias.alias_name) === term));
}
export async function readMemberGuideDetail(ownerId: string | null | undefined, kind: GuideCacheKind, language: GuideCacheLanguage, lookup: string) {
  if (!ownerId || !lookup) return null;
  const saved = await bundle(ownerId, kind, language);
  const rows = saved?.pages.flatMap(page => page.rows) || [];
  const direct = rows.find(row => row.id === lookup);
  const matches = direct ? [direct] : rows.filter(row => canonicalLookup(row, lookup, kind));
  const base = matches.length === 1 ? matches[0] : null;
  const id = base?.id || (uuid.test(lookup) ? lookup : null);
  const item = id ? await read("entry:" + key(ownerId, kind, language) + ":" + id) as Entry | undefined : undefined;
  if (item && item.ownerId === ownerId && item.kind === kind && item.language === language &&
      validRow(item.row, kind) && item.row.id === id && (!saved || item.checkedAt > saved.checkedAt)) {
    return {row:item.row, fresh:Date.now() - item.checkedAt < REFRESH_MS};
  }
  return base && saved ? {row:base, fresh:Date.now() - saved.checkedAt < REFRESH_MS} : null;
}
export async function rememberMemberGuideDetail(ownerId: string, kind: GuideCacheKind, language: GuideCacheLanguage, row: unknown) {
  if (!ownerId || !validRow(row, kind)) return false;
  return write("entry:" + key(ownerId, kind, language) + ":" + row.id,
    {ownerId, kind, language, row, checkedAt:Date.now()} satisfies Entry);
}

export async function refreshMemberGuideLibrary(ownerId: string, kind: GuideCacheKind, language: GuideCacheLanguage, stillCurrent: () => boolean, forceVersionCheck = false) {
  if (!ownerId || !stillCurrent()) return false;
  const cacheKey = key(ownerId, kind, language);
  const previous = await bundle(ownerId, kind, language);
  if (!stillCurrent()) return false;
  if (!forceVersionCheck && previous && Date.now() - previous.checkedAt < REFRESH_MS) return true;
  const active = inflight.get(cacheKey);
  if (active) {
    const success = await active;
    if (success || !stillCurrent()) return success;
    if (inflight.get(cacheKey) === active) inflight.delete(cacheKey);
    return refreshMemberGuideLibrary(ownerId, kind, language, stillCurrent, forceVersionCheck);
  }
  const work = (async () => {
    const verified = await supabase.auth.getUser();
    if (verified.error || verified.data.user?.id !== ownerId || !stillCurrent()) return false;
    const pages: Page[] = [];
    const seen = new Set<string>();
    for (let offset = 0; offset <= 100000; offset += PAGE_SIZE) {
      if (!stillCurrent()) return false;
      const prior = previous?.pages[offset / PAGE_SIZE];
      const result = await supabase.rpc("get_member_guide_cache_page", {
        p_kind:kind, p_language:language, p_offset:offset, p_revision:prior?.revision || null,
      });
      // During staged deployment, retain per-item caches and existing detail RPC.
      if (isMissingDatabaseFunction(result.error, "get_member_guide_cache_page")) return false;
      if (result.error || !stillCurrent() || !record(result.data)) return false;
      const data = result.data;
      if (data.owner_id !== ownerId || data.kind !== kind || data.language !== language || data.offset !== offset ||
          typeof data.revision !== "string" || !/^[a-f0-9]{32}$/.test(data.revision) ||
          typeof data.count !== "number" || !Number.isInteger(data.count) || data.count < 0 || data.count > PAGE_SIZE) return false;
      const rows = data.unchanged === true && prior?.revision === data.revision ? prior.rows : data.rows;
      if (!Array.isArray(rows) || rows.length !== data.count || rows.some(row => !validRow(row,kind) || seen.has(row.id))) return false;
      for (const row of rows as MemberGuideCacheRow[]) {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
      }
      pages.push({revision:data.revision, rows:rows as MemberGuideCacheRow[]});
      if (rows.length < PAGE_SIZE) {
        const session = await supabase.auth.getSession();
        if (session.error || session.data.session?.user.id !== ownerId || !stillCurrent()) return false;
        // All pages are accepted together. Interrupted updates never replace the old library.
        const saved = await write("bundle:" + cacheKey, {ownerId,kind,language,pages,checkedAt:Date.now()} satisfies Bundle);
        if (stillCurrent()) rememberPublicGuideCatalogRows(kind, pages.flatMap(page => page.rows.map(row => row.catalog)), true, true);
        return saved;
      }
    }
    return false;
  })().catch(() => false);
  inflight.set(cacheKey, work);
  try { return await work; } finally { if (inflight.get(cacheKey) === work) inflight.delete(cacheKey); }
}
