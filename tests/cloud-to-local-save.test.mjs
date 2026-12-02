import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("R03 retired independent cloud project copy has no UI or execution path", () => {
  assert.equal(existsSync(new URL("../lib/cloud-to-local-save.ts", import.meta.url)), false);
  for (const path of ["app/archive/[id]/page.tsx", "components/archive-ui/CloudArchiveDetailController.tsx",
    "components/archive-detail/ArchiveDetailHeader.tsx", "components/archive-ui/ArchiveProjectDetailView.tsx",
    "mobile-offline-src/main.tsx", "lib/membership.ts", "lib/local-offline-db.ts"]) {
    assert.doesNotMatch(read(path), /saveCloudArchiveToLocal|findSavedLocalCopy|canSaveToLocal|onSaveToLocal|saveLocalCopy|getCloudToLocalMode|commitCloudArchiveSafCopy|beginCloudArchiveLocalImport|completeCloudArchiveLocalImport|stageCloudArchiveLocalRecord|stageCloudArchiveLocalImage/, path);
  }
});
test("historical provenance still prevents duplicate sync and normal cache is retained", () => {
  const db = read("lib/local-offline-db.ts");
  const start = db.indexOf("function archiveParticipatesInPendingCloudSync(");
  const end = db.indexOf("\nfunction queueCloudSyncOperation(", start);
  assert.ok(start >= 0 && end > start);
  assert.match(db.slice(start,end), /source_cloud_saved_at/);
  assert.match(db.slice(start,end), /return false/);
  assert.match(db, /export async function getCloudOfflineCacheByCloudSource/);
  assert.match(db, /export async function clearCloudOfflineCachesForOwner/);
  assert.match(db, /async function replaceCloudOfflineCacheUnlocked/);
  assert.match(db, /async function stripSyncedCloudOfflineCacheRows/);
});
