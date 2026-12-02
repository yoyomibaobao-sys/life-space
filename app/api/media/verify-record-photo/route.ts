import { getAuthenticatedRequestClient, hasValidMutationOrigin } from "@/lib/server/authenticated-request";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { checkRecordPhotoJpeg } from "@/lib/record-photo-jpeg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

type VerificationTarget = {
  reservation_id: string;
  object_id: string;
  object_version: string;
  path_kind: "main" | "thumb";
  reserved_bytes: number;
  standard_required: boolean;
  already_verified: boolean;
};

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: NO_STORE });
}
function denied(status: number, error: string) { return reply(status, { error }); }

export async function POST(request: Request) {
  if (!hasValidMutationOrigin(request)) return denied(403, "invalid_origin");
  try {
    const requester = await getAuthenticatedRequestClient(request);
    if (!requester) return denied(401, "not_authenticated");
    const body = await request.json().catch(() => null);
    const path: unknown = body?.path;
    if (typeof path !== "string" || path.length > 1024 || path.includes("\\") ||
        path.split("/").some(part => !part || part === "." || part === "..")) {
      return denied(400, "invalid_record_photo_path");
    }
    const [owner, record, ...parts] = path.split("/");
    if (owner !== requester.userId || !UUID.test(record) || parts.length === 0) {
      return denied(403, "record_photo_not_owned");
    }

    const admin = getSupabaseAdmin();
    const target = await admin.rpc("get_r03_record_photo_verification_target", {
      p_owner_user_id: requester.userId, p_object_path: path,
    });
    if (target.error) return denied(503, "record_photo_verification_unavailable");
    const rows = target.data as VerificationTarget[] | null;
    if (!Array.isArray(rows) || rows.length !== 1) return denied(403, "record_photo_target_forbidden");
    const row = rows[0];
    if (row.standard_required === false) return reply(200, { status: "plus" });
    if (row.standard_required !== true || !UUID.test(row.object_id) ||
        !UUID.test(row.reservation_id) || !row.object_version ||
        !["main", "thumb"].includes(row.path_kind)) return denied(503, "record_photo_verification_unavailable");
    if (row.already_verified) return reply(200, { status: "verified" });

    // Object ownership, path, reservation and record were checked by the
    // service-only RPC before privileged Storage read. Never trust a client
    // supplied width, quality label, MIME type or external URL.
    const object = await admin.storage.from("media").download(path);
    const reservedBytes = Number(row.reserved_bytes);
    if (object.error || !object.data) return denied(503, "record_photo_read_unconfirmed");
    if (!Number.isSafeInteger(reservedBytes) || object.data.size <= 0 ||
        object.data.size > reservedBytes || object.data.size > 20 * 1024 * 1024) {
      return denied(422, "record_photo_invalid_size");
    }
    let dimensions;
    try {
      dimensions = checkRecordPhotoJpeg(
        new Uint8Array(await object.data.arrayBuffer()),
        row.path_kind === "thumb" ? 600 : 1800,
      );
    } catch (error) {
      return denied(422, error instanceof Error && error.message === "record_photo_quality_exceeds_entitlement"
        ? error.message : "record_photo_invalid_jpeg");
    }
    const verified = await admin.rpc("record_r03_record_photo_verification", {
      p_owner_user_id: requester.userId, p_object_path: path,
      p_reservation_id: row.reservation_id, p_object_id: row.object_id,
      p_object_version: row.object_version, p_actual_bytes: object.data.size,
      p_width: dimensions.width, p_height: dimensions.height,
    });
    if (verified.error || verified.data !== true) {
      return denied(409, "record_photo_verification_unconfirmed");
    }
    return reply(200, { status: "verified" });
  } catch {
    return denied(503, "record_photo_verification_unavailable");
  }
}
