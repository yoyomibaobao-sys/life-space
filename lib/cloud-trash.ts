import { updateConfirmedCloudSourceVisibility } from "@/lib/confirmed-cloud-catalog";
import { supabase } from "@/lib/supabase";
import { Capacitor } from "@capacitor/core";
import { requestAndroidRemoteApi } from "@/lib/android-remote-api";
import { setCloudOfflineCacheTrashed, type LocalArchiveOwnerContext } from "@/lib/local-offline-db";

export type CloudTrashKind = "archives" | "records" | "media";
export type CloudTrashItemType = "archive" | "cycle" | "record" | "media";
export type CloudTrashItemStatus = "active" | "purging" | "failed";

export type CloudTrashItem = {
  trashEntryId: string;
  type: CloudTrashItemType;
  id: string;
  title: string;
  parentTitle: string | null;
  deletedAt: string;
  status: CloudTrashItemStatus;
  recordCount: number;
  mediaCount: number;
  canRetry: boolean;
  previewUrl: string | null;
};

type CloudTrashListResult = {
  ok: boolean;
  items: CloudTrashItem[];
};

export type CloudTrashMutationResult = {
  ok: boolean;
  status: number;
  error: string | null;
};

export type EmptyCloudTrashResult = CloudTrashMutationResult & {
  action: "empty" | "emptying" | null;
  accepted: number;
  alreadyProcessing: number;
  failed: number;
  morePending: boolean;
};

// R10 QA Android cannot send its isolated Supabase session to the production
// /api/trash origin. Reuse the already-installed, authenticated Owner-checking
// RPCs on QA only; production-native and web continue using the existing API.
const ISOLATED_QA_SUPABASE_HOST =
  process.env.NEXT_PUBLIC_LIFESPACE_BUILD_SCOPE === "production" ? "" : "mablwxlipcgbmbnfdbkc.supabase.co";

function usesIsolatedQaNativeTrash() {
  if (!ISOLATED_QA_SUPABASE_HOST || !Capacitor.isNativePlatform()) return false;
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").hostname ===
      ISOLATED_QA_SUPABASE_HOST;
  } catch {
    return false;
  }
}

function rpcSucceeded(data: unknown) {
  const value = Array.isArray(data) ? data[0] : data;
  return Boolean(value && typeof value === "object" &&
    (value as { ok?: unknown }).ok === true);
}

type NativeTrashRow = {
  trash_entry_id?: unknown; target_type?: unknown; target_id?: unknown;
  deleted_at?: unknown; status?: unknown; display_title?: unknown;
  parent_title?: unknown; child_record_count?: unknown;
  child_media_count?: unknown; can_retry?: unknown;
};

function mapNativeTrashRows(data: unknown): CloudTrashItem[] {
  if (!Array.isArray(data)) return [];
  return (data as NativeTrashRow[]).flatMap((row) => {
    if (!row || !["archive", "cycle", "record", "media"].includes(String(row.target_type)) ||
        typeof row.trash_entry_id !== "string" ||
        typeof row.target_id !== "string" ||
        typeof row.deleted_at !== "string" ||
        !["active", "purging", "failed"].includes(String(row.status))) return [];
    const type = row.target_type as CloudTrashItemType;
    return [{
      trashEntryId: row.trash_entry_id, type,
      id: row.target_id, deletedAt: row.deleted_at,
      status: row.status as CloudTrashItemStatus,
      title: typeof row.display_title === "string" && row.display_title.trim()
        ? row.display_title.trim() : type === "archive" ? "未命名项目" : "云端内容",
      parentTitle: typeof row.parent_title === "string" && row.parent_title.trim()
        ? row.parent_title.trim() : null,
      recordCount: Math.max(0, Number(row.child_record_count) || 0),
      mediaCount: Math.max(0, Number(row.child_media_count) || 0),
      canRetry: row.can_retry === true,
      previewUrl: null, // QA Owner RPC does not expose the server-only preview signer.
    }];
  });
}

async function getAuthHeaders(includeJson = false) {
  const sessionResult = await supabase.auth.getSession();
  const accessToken = sessionResult.data.session?.access_token;
  const headers = new Headers();

  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  if (includeJson) {
    headers.set("Content-Type", "application/json");
  }

  return headers;
}

async function syncCloudArchiveTrashCacheState(archiveId: string, trashed: boolean) {
  const sessionResult = await supabase.auth.getSession();
  const user = sessionResult.data.session?.user;
  if (!user?.id) return false;
  const ownerContext: LocalArchiveOwnerContext = { userId: user.id, email: user.email || null };
  const updated = await setCloudOfflineCacheTrashed(archiveId, trashed, ownerContext);
  if (updated) updateConfirmedCloudSourceVisibility(user.id, archiveId, !trashed);
  return updated;
}

async function reconcileCloudArchiveTrashCaches(items: CloudTrashItem[]) {
  const archiveItems = items.filter((item) => item.type === "archive");
  await Promise.all(archiveItems.map(async (item) => {
    try {
      await syncCloudArchiveTrashCacheState(item.id, true);
    } catch (error) {
      console.error("Cloud trash is confirmed; offline cache reconciliation will retry:", error);
    }
  }));
}

async function cloudTrashFetch(path: string, init: RequestInit) {
  if (!Capacitor.isNativePlatform()) return fetch(path, init);
  const headers = new Headers(init.headers);
  const authorization = headers.get("authorization") || "";
  const result = await requestAndroidRemoteApi<Record<string, unknown>>(path, {
    method: (init.method || "GET") as "GET" | "POST" | "DELETE",
    token: authorization.startsWith("Bearer ") ? authorization.slice(7) : null,
    json: init.body ? JSON.parse(String(init.body)) : undefined,
  });
  if (result.status < 200 || result.status > 599) throw new Error(result.error || "network_error");
  return new Response(JSON.stringify(result.data || { error: result.error }), {
    status: result.status, headers: { "Content-Type": "application/json" },
  });
}

export async function requestCloudTrash(kind: CloudTrashKind, id: string) {
  try {
    let trashed = false;
    if (kind === "archives" && usesIsolatedQaNativeTrash()) {
      const { data, error } = await supabase.rpc("move_archive_to_trash", { p_archive_id: id });
      trashed = !error && rpcSucceeded(data);
    } else {
      const response = await cloudTrashFetch(`/api/${kind}/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: await getAuthHeaders(),
        credentials: "same-origin",
      });
      if (!response.ok) return false;
      const result = (await response.json()) as { ok?: unknown; action?: unknown } | null;
      trashed = result?.ok === true && result.action === "trashed";
    }
    if (trashed && kind === "archives") {
      try { await syncCloudArchiveTrashCacheState(id, true); }
      catch (error) { console.error("Cloud archive trashed; offline cache reconciliation will retry:", error); }
    }
    return trashed;
  } catch {
    return false;
  }
}

export async function fetchCloudTrash(signal?: AbortSignal) {
  try {
    if (usesIsolatedQaNativeTrash()) {
      if (signal?.aborted) return { ok: false, items: [] } as CloudTrashListResult;
      const { data, error } = await supabase.rpc("list_my_trash_entries");
      if (error || !Array.isArray(data) || signal?.aborted) {
        return { ok: false, items: [] } as CloudTrashListResult;
      }
      const items = mapNativeTrashRows(data);
      await reconcileCloudArchiveTrashCaches(items);
      return { ok: true, items };
    }
    const response = await cloudTrashFetch("/api/trash", {
      method: "GET",
      headers: await getAuthHeaders(),
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });

    if (!response.ok) return { ok: false, items: [] } as CloudTrashListResult;

    const result = (await response.json()) as CloudTrashListResult | null;
    if (!result?.ok || !Array.isArray(result.items)) {
      return { ok: false, items: [] } as CloudTrashListResult;
    }

    await reconcileCloudArchiveTrashCaches(result.items);
    return result;
  } catch {
    return { ok: false, items: [] } as CloudTrashListResult;
  }
}

export async function restoreCloudTrashItem(
  type: CloudTrashItemType,
  id: string,
) {
  try {
    let restored = false;
    if (usesIsolatedQaNativeTrash()) {
      const names: Record<CloudTrashItemType, [string, string]> = {
        archive: ["restore_archive_from_trash", "p_archive_id"],
        cycle: ["restore_archive_cycle_from_trash", "p_cycle_id"],
        record: ["restore_record_from_trash", "p_record_id"],
        media: ["restore_media_from_trash", "p_media_id"],
      };
      const [rpcName, key] = names[type];
      const { data, error } = await supabase.rpc(rpcName, { [key]: id });
      restored = !error && rpcSucceeded(data);
    } else {
      const response = await cloudTrashFetch("/api/trash/restore", {
        method: "POST",
        headers: await getAuthHeaders(true),
        credentials: "same-origin",
        body: JSON.stringify({ type, id }),
      });
      if (!response.ok) return false;
      const result = (await response.json()) as { ok?: unknown; action?: unknown } | null;
      restored = result?.ok === true && result.action === "restored";
    }
    if (restored && type === "archive") {
      try { await syncCloudArchiveTrashCacheState(id, false); }
      catch (error) { console.error("Cloud archive restored; offline cache reconciliation will retry:", error); }
    }
    return restored;
  } catch {
    return false;
  }
}

async function requestTrashEntryMutation(
  path: "/api/trash/purge" | "/api/trash/retry",
  trashEntryId: string,
): Promise<CloudTrashMutationResult> {
  try {
    const response = await cloudTrashFetch(path, {
      method: "POST",
      headers: await getAuthHeaders(true),
      credentials: "same-origin",
      body: JSON.stringify({ trashEntryId }),
    });
    const result = (await response.json().catch(() => null)) as {
      ok?: unknown;
      error?: unknown;
    } | null;

    return {
      ok: response.ok && result?.ok === true,
      status: response.status,
      error: typeof result?.error === "string" ? result.error : null,
    };
  } catch {
    return { ok: false, status: 0, error: "network_error" };
  }
}

export function purgeCloudTrashItem(trashEntryId: string) {
  return requestTrashEntryMutation("/api/trash/purge", trashEntryId);
}

export function retryCloudTrashItem(trashEntryId: string) {
  return requestTrashEntryMutation("/api/trash/retry", trashEntryId);
}

export async function emptyCloudTrash(): Promise<EmptyCloudTrashResult> {
  try {
    const response = await cloudTrashFetch("/api/trash/empty", {
      method: "POST",
      headers: await getAuthHeaders(true),
      credentials: "same-origin",
      body: JSON.stringify({}),
    });
    const result = (await response.json().catch(() => null)) as {
      ok?: unknown;
      action?: unknown;
      accepted?: unknown;
      alreadyProcessing?: unknown;
      failed?: unknown;
      morePending?: unknown;
      error?: unknown;
    } | null;

    return {
      ok: response.ok && result?.ok === true,
      status: response.status,
      action:
        result?.action === "empty" || result?.action === "emptying"
          ? result.action
          : null,
      accepted: Math.max(0, Number(result?.accepted) || 0),
      alreadyProcessing: Math.max(0, Number(result?.alreadyProcessing) || 0),
      failed: Math.max(0, Number(result?.failed) || 0),
      morePending: result?.morePending === true,
      error: typeof result?.error === "string" ? result.error : null,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      action: null,
      accepted: 0,
      alreadyProcessing: 0,
      failed: 0,
      morePending: false,
      error: "network_error",
    };
  }
}
