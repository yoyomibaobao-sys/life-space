import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const localDb = readFileSync(new URL("../lib/local-offline-db.ts", import.meta.url), "utf8");
const cloudTrash = readFileSync(new URL("../lib/cloud-trash.ts", import.meta.url), "utf8");

test("cloud archive cache is hidden once server trash state is reconciled", () => {
  assert.match(localDb, /archive\.trashed_at == null/);
  assert.match(localDb, /export async function setCloudOfflineCacheTrashed/);
  assert.match(localDb, /resolveLocalArchiveRole\(currentArchive\) !== "cloud-offline-cache"/);
  assert.match(localDb, /currentArchive\.source_cloud_archive_id !== sourceId/);
  assert.match(localDb, /currentArchive\.local_owner_user_id !== ownerUserId/);
});

test("trash and restore operations persist their server-confirmed state into the owner cache", () => {
  assert.match(cloudTrash, /if \(trashed && kind === "archives"\)/);
  assert.match(cloudTrash, /syncCloudArchiveTrashCacheState\(id, true\)/);
  assert.match(cloudTrash, /reconcileCloudArchiveTrashCaches\(items\)/);
  assert.match(cloudTrash, /if \(restored && type === "archive"\)/);
  assert.match(cloudTrash, /syncCloudArchiveTrashCacheState\(id, false\)/);
});

test("cache reconciliation touches only cloud-offline-cache rows, not pending local projects", () => {
  const helper = localDb.slice(localDb.indexOf("export async function setCloudOfflineCacheTrashed"), localDb.indexOf("async function deleteCloudOfflineCacheRows"));
  assert.match(helper, /resolveLocalArchiveRole\(archive\) === "cloud-offline-cache"/);
  assert.match(helper, /archive\.local_owner_user_id === ownerUserId/);
  assert.match(helper, /resolveLocalArchiveRole\(normalized\) !== "cloud-offline-cache"/);
  assert.doesNotMatch(helper, /deleteCloudOfflineCacheRows|deleteLocalArchive|clearPending/);
});
