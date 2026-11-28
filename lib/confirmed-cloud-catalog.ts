// Last complete, authenticated Owner catalog. Visibility metadata only;
// never delete a cache, record, photo, or pending operation on absence.
type CatalogRow = { id: string; user_id?: string | null; trashed_at?: string | null };
type Page<T> = { data: T[] | null; count: number | null; error: { message: string } | null };
const memory = new Map<string, ReadonlySet<string>>();
const key = (ownerId: string) => "lifespace:confirmed-cloud-catalog:v1:" + ownerId;

export async function readCompleteOwnerCloudCatalog<T extends CatalogRow>(
  ownerId: string,
  readPage: (from: number, to: number) => PromiseLike<Page<T>>,
): Promise<Page<T>> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | null = null;
  const size = 500;
  const invalid = (): Page<T> => ({ data: null, count: null, error: {message:"Incomplete or changed cloud project catalog"} });
  for (let from = 0; ; from += size) {
    const result = await readPage(from, from + size - 1);
    if (result.error) return {data:null, count:null, error:result.error};
    if (!result.data || !Number.isSafeInteger(result.count) || Number(result.count) < 0) return invalid();
    if (total === null) total = result.count;
    if (result.count !== total || total === null || result.data.length !== Math.min(size, Math.max(0, total - from))) return invalid();
    for (const row of result.data) {
      if (!row.id || row.user_id !== ownerId || row.trashed_at != null || seen.has(row.id)) return invalid();
      seen.add(row.id); rows.push(row);
    }
    if (rows.length === total) return {data:rows, count:total, error:null};
  }
}

export function readConfirmedCloudArchiveIds(ownerId?: string | null): ReadonlySet<string> | null {
  if (!ownerId) return null;
  if (memory.has(ownerId)) return memory.get(ownerId)!;
  try {
    const raw = localStorage.getItem(key(ownerId));
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value.ownerId !== ownerId || !Array.isArray(value.ids) ||
        value.ids.some((id: unknown) => typeof id !== "string" || !id)) return null;
    const ids = new Set<string>(value.ids);
    if (ids.size !== value.ids.length) return null;
    memory.set(ownerId, ids);
    return ids;
  } catch { return null; }
}

function store(ownerId: string, ids: ReadonlySet<string>) {
  memory.set(ownerId, ids);
  try { localStorage.setItem(key(ownerId), JSON.stringify({ ownerId, ids: [...ids] })); } catch { /* in-memory filtering still applies */ }
}

export function rememberConfirmedCloudCatalog(ownerId: string, rows: readonly CatalogRow[], count: number | null) {
  if (!ownerId || !Number.isSafeInteger(count) || count !== rows.length ||
      rows.some(row => !row.id || row.user_id !== ownerId || row.trashed_at != null)) return false;
  const ids = new Set(rows.map(row => row.id));
  if (ids.size !== rows.length) return false;
  store(ownerId, ids);
  return true;
}

// Server-confirmed trash or restore may happen before the next full list read.
export function updateConfirmedCloudSourceVisibility(ownerId: string, sourceId: string, visible: boolean) {
  const current = readConfirmedCloudArchiveIds(ownerId);
  if (!current || !sourceId) return;
  const next = new Set(current);
  if (visible) next.add(sourceId); else next.delete(sourceId);
  store(ownerId, next);
}

export function isConfirmedCloudSourceMissing(ownerId?: string | null, sourceId?: string | null) {
  const ids = readConfirmedCloudArchiveIds(ownerId);
  return Boolean(sourceId && ids && !ids.has(sourceId));
}
