import {createContext, useContext} from "react";
// Only numeric counters belong here. Never use the cache to grant access.
export type Counts = { views?: number; followers?: number };
export type OwnerCounts = Map<string, Counts>;
const key = (owner:string) => "lifespace_owner_counts_v1:" + owner;
const valid = (n:unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export function readCounts(owner?:string|null): OwnerCounts {
  const result:OwnerCounts = new Map();
  if (!owner) return result;
  try {
    const rows = JSON.parse(localStorage.getItem(key(owner)) || "[]");
    if (Array.isArray(rows)) for (const row of rows) {
      if (!Array.isArray(row) || typeof row[0] !== "string") continue;
      result.set(row[0], { views:valid(row[1]) ? row[1] : undefined, followers:valid(row[2]) ? row[2] : undefined });
    }
  } catch { /* Optional storage. */ }
  return result;
}

export function mergeCounts(owner:string, rows:readonly {id:string;view_count?:number|null}[], followers?:Map<string,number>) {
  const counts = readCounts(owner);
  for (const row of rows) {
    const old = counts.get(row.id);
    const follow = followers ? followers.get(row.id) ?? 0 : undefined;
    counts.set(row.id, { views:valid(row.view_count) ? row.view_count : old?.views,
      followers:valid(follow) ? follow : old?.followers });
  }
  try {
    localStorage.setItem(key(owner), JSON.stringify(Array.from(counts, ([id,c])=>[id,c.views,c.followers])));
  } catch { /* Keep live counters available in memory. */ }
  return counts;
}

export function clearCounts(owner:string) {
  try { localStorage.removeItem(key(owner)); } catch { /* Sign-out still proceeds. */ }
}

export const ProjectCountsContext = createContext<{owner:string;counts:OwnerCounts}|null>(null);
export function useOwnerCounts(owner?:string|null, archiveId?:string|null) {
  const scope = useContext(ProjectCountsContext);
  return owner && scope?.owner === owner && archiveId ? scope.counts.get(archiveId) : undefined;
}
