import { supabase } from "@/lib/supabase";
import { Capacitor } from "@capacitor/core";
import { requestAndroidRemoteApi } from "@/lib/android-remote-api";

type MediaStorageUploadOptions = {
  onBytes?: (fraction: number) => void;
  cacheControl?: string;
  contentType?: string;
  upsert?: boolean;
};

type MediaStorageUploadResult = {
  error: Error | null;
  failure_kind?: "definite-rejection" | "unknown";
  status_code?: number;
};

export function isDefiniteStorageUploadRejection(statusCode: number) {
  return Number.isInteger(statusCode) &&
    statusCode >= 400 && statusCode < 500 &&
    ![408, 409, 425, 429, 499].includes(statusCode);
}

function encodeStoragePath(path: string) {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

async function readStorageError(response: Response) {
  const body = (await response.json().catch(() => null)) as {
    error?: string;
    message?: string;
  } | null;

  return new Error(
    body?.message || body?.error || `Storage upload failed (${response.status})`
  );
}

/**
 * Uploads a media object as a raw binary body.
 *
 * Supabase's SDK uses multipart/form-data for File uploads. Its request
 * Content-Length includes multipart framing, so it cannot be compared with a
 * reservation created from File.size. A binary body lets Storage expose the
 * exact file length to the storage.objects INSERT policy as
 * metadata.contentLength.
 */
function sendWithProgress(url: string, init: RequestInit, onBytes: (fraction: number) => void) {
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    new Headers(init.headers).forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total) onBytes(Math.min(1, event.loaded / event.total));
    };
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => reject(new Error("Upload interrupted"));
    xhr.onload = () => {
      if (!xhr.status) { reject(new Error("Upload not acknowledged")); return; }
      resolve(new Response(xhr.status === 204 || xhr.status === 205 ? null : xhr.responseText, {status:xhr.status}));
    };
    xhr.send(init.body as Blob);
  });
}

export function photoByteProgress(image:Blob, thumb:Blob | null | undefined, callback?: (fraction:number)=>void) {
  const total = image.size + (thumb?.size || 0);
  if (!callback || !total) return {};
  return {
    primary: (fraction:number) => callback(image.size * fraction / total),
    thumbnail: (fraction:number) => callback((image.size + (thumb?.size || 0) * fraction) / total),
  };
}

export async function uploadMediaStorageObject(
  path: string,
  file: Blob,
  options: MediaStorageUploadOptions = {}
): Promise<MediaStorageUploadResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError) return { error: sessionError, failure_kind: "definite-rejection" };
  if (!session?.access_token) {
    return { error: new Error("Not authenticated"), failure_kind: "definite-rejection" };
  }
  if (!supabaseUrl || !publishableKey) {
    return {
      error: new Error("Supabase configuration is missing"),
      failure_kind: "definite-rejection",
    };
  }

  try {
    const send = options.onBytes && typeof XMLHttpRequest !== "undefined"
      ? (url: string, init: RequestInit) => sendWithProgress(url, init, options.onBytes!) : fetch;
    const response = await send(
      `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/media/${encodeStoragePath(path)}`,
      {
        method: "POST",
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${session.access_token}`,
          "Cache-Control": `max-age=${options.cacheControl || "3600"}`,
          "Content-Type": options.contentType || file.type || "application/octet-stream",
          "x-upsert": String(Boolean(options.upsert)),
        },
        body: file,
      }
    );

    if (!response.ok) {
      return {
        error: await readStorageError(response),
        failure_kind: isDefiniteStorageUploadRejection(response.status)
          ? "definite-rejection"
          : "unknown",
        status_code: response.status,
      };
    }
    return { error: null };
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error("Storage upload failed"),
      failure_kind: "unknown",
    };
  }
}

// The object is already staged under its reservation. Ask the authenticated
// server to inspect its actual bytes before the media row is attached. A
// failed/unknown verification is not an instruction to delete the object.
export async function assertRecordPhotoAttachmentsVerified(
  paths: Array<string | null | undefined>
): Promise<void> {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session?.access_token) throw new Error("record_photo_verification_auth_required");
  for (const path of paths) {
    if (!path) continue;
    if (!path.startsWith(session.user.id + "/")) throw new Error("record_photo_not_owned");
    const route = "/api/media/verify-record-photo";
    if (Capacitor.isNativePlatform()) {
      const result = await requestAndroidRemoteApi<{ status?: string; error?: string }>(route, {
        method: "POST", token: session.access_token, json: { path },
      });
      if (!result.ok || !["verified", "plus"].includes(result.data?.status || "")) {
        throw new Error(result.data?.error || "record_photo_verification_pending");
      }
    } else {
      const response = await fetch(route, {
        method: "POST", credentials: "same-origin", redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ path }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !["verified", "plus"].includes(result?.status)) {
        throw new Error(result?.error || "record_photo_verification_pending");
      }
    }
  }
}
