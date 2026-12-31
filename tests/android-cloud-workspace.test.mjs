import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { buildAndroidCloudWorkspace, canOfferLocalCloudTransfer } from "../lib/android-cloud-workspace.ts";

const shell = () => fs.readFileSync("mobile-offline-src/main.tsx", "utf8");
const local = (id, extra = {}) => ({ id, title: id, category: "plant", sync: { status: "local-only" }, ...extra });
const pending = (id, cloudId, extra = {}) => ({
  local_archive_id: id, cloud_archive_id: cloudId, title: id,
  archive_create_pending: false, archive_failed: false, last_error: null,
  record_count: 0, image_count: 0, failed_record_count: 0, failed_image_count: 0,
  ...extra,
});

test("pending cloud creation belongs to cloud, never local, even offline", () => {
  const draft = local("draft", { sync: { status: "pending-cloud-sync", operation_kind: "create-archive" } });
  const view = buildAndroidCloudWorkspace({
    local: [draft, local("only-local")], caches: [], live: [],
    pending: [pending("draft", "client-operation-id", { archive_create_pending: true, record_count: 2, image_count: 3 })],
    preferLive: false,
  });
  assert.equal(view.pending.length, 1);
  assert.equal(view.pending[0].creating, true);
  assert.equal(view.pending[0].recordCount, 2);
  assert.equal(view.pending[0].imageCount, 3);
  assert.deepEqual(view.localOnly.map((row) => row.id), ["only-local"]);
  assert.deepEqual(view.counts, { cloud: 1, local: 1, all: 2 });
  assert.deepEqual(view.pendingCounts, { archive: 1, record: 2, image: 3 });
});

test("live, cache and multiple pending rows for one cloud project count once", () => {
  const view = buildAndroidCloudWorkspace({
    local: [local("offline-write", { source_cloud_archive_id: "cloud-1" }), local("local-only")],
    caches: [local("cache", { local_role: "cloud-offline-cache", source_cloud_archive_id: "cloud-1" })],
    live: [{ id: "cloud-1", category: "plant" }, { id: "cloud-2", category: "plant" }],
    pending: [pending("offline-write", "cloud-1", { record_count: 2 }), pending("cache", "cloud-1", { image_count: 4 })],
    preferLive: true,
  });
  assert.equal(view.pending.length, 1);
  assert.equal(view.pending[0].recordCount, 2);
  assert.equal(view.pending[0].imageCount, 4);
  assert.deepEqual(view.normalLive.map((row) => row.id), ["cloud-1", "cloud-2"]);
  assert.deepEqual(view.localOnly.map((row) => row.id), ["local-only"]);
  assert.deepEqual(view.counts, { cloud: 2, local: 1, all: 3 });
  const offline = buildAndroidCloudWorkspace({
    local: [], caches: [local("cache", { local_role: "cloud-offline-cache", source_cloud_archive_id: "cloud-1" })],
    live: [], pending: [pending("cache", "cloud-1", { failed_image_count: 1, last_error: "retry" })],
    preferLive: false,
  });
  assert.equal(offline.pending.length, 1);
  assert.equal(offline.pending[0].failed, true);
  assert.equal(offline.normalCache.length, 1);
  assert.equal(offline.counts.local, 0);
});

test("successful sync moves one logical project into normal cloud without duplicate", () => {
  const view = buildAndroidCloudWorkspace({
    local: [], caches: [local("cache", { local_role: "cloud-offline-cache", source_cloud_archive_id: "cloud-1" })],
    live: [{ id: "cloud-1" }], pending: [], preferLive: true,
  });
  assert.equal(view.pending.length, 0);
  assert.deepEqual(view.normalLive.map((row) => row.id), ["cloud-1"]);
  assert.deepEqual(view.counts, { cloud: 1, local: 0, all: 1 });
});

test("independent saved local copy stays local; linked pending row does not", () => {
  const view = buildAndroidCloudWorkspace({
    local: [local("saved-copy", { local_role: "saved-local-copy", source_cloud_archive_id: "cloud-1" }),
      local("pending-copy", { source_cloud_archive_id: "cloud-1" })],
    caches: [], live: [{ id: "cloud-1" }],
    pending: [pending("pending-copy", "cloud-1")], preferLive: true,
  });
  assert.deepEqual(view.localOnly.map((row) => row.id), ["saved-copy"]);
  assert.equal(view.pending.length, 1);
  assert.equal(view.normalLive.length, 1);
});

test("SAF saved cloud copies remain independent local cards beside their original", () => {
  const copied = local("saf-local-copy", {
    local_role: "local-project",
    source_cloud_archive_id: "cloud-1",
    source_cloud_saved_at: "2026-10-10T08:00:00Z",
  });
  const view = buildAndroidCloudWorkspace({
    local: [copied],
    caches: [local("cache", { local_role: "cloud-offline-cache", source_cloud_archive_id: "cloud-1" })],
    live: [{ id: "cloud-1" }],
    pending: [],
    preferLive: true,
  });
  assert.deepEqual(view.localOnly.map((entry) => entry.id), ["saf-local-copy"]);
  assert.deepEqual(view.normalLive.map((entry) => entry.id), ["cloud-1"]);
  assert.deepEqual(view.counts, { cloud: 1, local: 1, all: 2 });
});

test("local transfer is offered only for local intent, never cloud cache or pending create", () => {
  assert.equal(canOfferLocalCloudTransfer(local("pure-local")), true);
  assert.equal(canOfferLocalCloudTransfer(local("saved-copy", { local_role: "saved-local-copy", source_cloud_archive_id: "cloud" })), true);
  assert.equal(canOfferLocalCloudTransfer(local("saf-copy", { local_role: "local-project", source_cloud_archive_id: "cloud", source_cloud_saved_at: "2026-10-10T08:00:00Z" })), true);
  assert.equal(canOfferLocalCloudTransfer(local("uncommitted-link", { local_role: "local-project", source_cloud_archive_id: "cloud" })), false);
  assert.equal(canOfferLocalCloudTransfer(local("cache", { local_role: "cloud-offline-cache", source_cloud_archive_id: "cloud" })), false);
  assert.equal(canOfferLocalCloudTransfer(local("pending", { sync: { status: "pending-cloud-sync", operation_kind: "create-archive" } })), false);
  assert.equal(canOfferLocalCloudTransfer(local("linked", { source_cloud_archive_id: "cloud" })), false);
});

test("pending work remains owner-scoped offline and uploads require a user action", () => {
  const source = shell();
  const reconnectStart = source.indexOf("const recoveryKey =");
  const reconnectEnd = source.search(/useEffect\(\(\) => \{\r?\n\s+if \(screen\.kind !== "activity"/);
  assert.ok(reconnectStart >= 0 && reconnectEnd > reconnectStart);
  const reconnect = source.slice(reconnectStart, reconnectEnd);
  assert.doesNotMatch(reconnect, /preparePendingCloudSyncQueue|sync(?:Android)?(?:All)?PendingCloudArchive/);
  assert.match(source, /readOwnerContext && workspace\.pending\.length > 0/);
  assert.match(source, /function cloudListWithDrafts[\s\S]*?pending\.creating && project[\s\S]*?renderPendingProjectCard\(pending\)/);
  assert.match(source, /cloudListWithDrafts\(filteredCloudArchives, renderCloudProjectCard\)/);
  assert.match(source, /cloudListWithDrafts\(filteredCloudCaches, renderCloudCacheCard\)/);
  assert.match(source, /联网后可上传/);
  assert.match(source, /项目待上传/);
  assert.match(source, /"（待上传）"/);
  assert.doesNotMatch(source, /"（待上传项目）"/);
  assert.match(source, /onUpload=\{\(\) => void uploadAllPending\(\)\}/);
  assert.match(source, /onUpload=\{online && authenticatedOwnerContext \? \(\) => void uploadPendingProject\(item\) : undefined\}/);
  assert.match(source, /"上传项目及记录"/);
  assert.match(source, /"上传项目"/);
  assert.match(source, /actionRailSlot=\{<PendingUploadRail[\s\S]*?uploadPendingProject\(item\)/);
  assert.match(source, /danger: true, disabled: !canDiscardProject\(item\)/);
  assert.match(source, /async function uploadPendingProject[\s\S]*syncAndroidPendingCloudArchive/);
  assert.match(source, /async function uploadAllPending[\s\S]*syncAndroidAllPendingCloudArchives\(\{\s*ownerContext: authenticatedOwnerContext,\s*onProgress:/);
});
test("pending project menu uploads project metadata separately from its records", () => {
  const source = shell();
  const wrapper = fs.readFileSync("lib/android-verified-pending-sync.ts", "utf8");
  const sync = fs.readFileSync("lib/pending-cloud-sync.ts", "utf8");
  assert.match(source, /syncAndroidPendingCloudProject/);
  assert.match(source, /async function uploadPendingProjectOnly[\s\S]*syncAndroidPendingCloudProject/);
  assert.match(source, /const projectPending = item\.creating \|\| item\.summaries\.some\(summary => summary\.archive_update_pending\)/);
  assert.match(source, /\.\.\.\(projectPending \?/);
  assert.match(source, /projectPending \? "项目待上传" : ""/);
  assert.match(source, /pendingLabel=\{pendingLabel\}/);
  assert.match(source, /label: language === "zh" \? "上传项目" : "Upload project"/);
  assert.match(wrapper, /export function syncAndroidPendingCloudProject[\s\S]*projectOnly: true/);
  assert.match(sync, /projectOnly\?: boolean/);
  assert.match(sync, /if \(!params\.projectOnly\) \{[\s\S]*preparePendingCloudSyncQueue/);
  assert.match(sync, /if \(!params\.projectOnly\) \{\s*await preparePendingCloudSyncQueue/);
  assert.match(source, /pendingCounts.record > 0 && .*待上传记录 [\s\S]*pendingCounts.archive > 0 && .*待上传项目 [\s\S]*filter\(Boolean\).join/);
  assert.ok(source.includes('value: "pending", label: language === "zh" ? "待上传" : "Pending uploads"'));
  assert.ok(source.includes('placeholder={copy.title}'));
  assert.ok(source.includes('title: "项目名称"'));
  assert.ok(source.includes('choose-project-confirm'));
  assert.ok(source.includes('selectedChooseProject.open()'));
  assert.ok(source.includes('choose-project-cancel'));
  assert.ok(source.includes('goList()'));
  assert.ok(source.includes('autoSubmit={Boolean(quickAddDraft)}'));
  assert.ok(source.includes('returnFromRecordEditor(detail.archive.id)'));
  const cloudArchiveGuard = sync.indexOf("error: \"找不到可上传到的原云端项目。\"");
  const projectOnlyStart = sync.indexOf("if (params.projectOnly) {", cloudArchiveGuard);
  const recordsStart = sync.indexOf("const pendingRecords = detail.records", projectOnlyStart);
  assert.ok(projectOnlyStart > 0 && recordsStart > projectOnlyStart);
  const projectOnly = sync.slice(projectOnlyStart, recordsStart);
  assert.match(projectOnly, /syncArchiveUpdate/);
  assert.match(projectOnly, /recordCount: 0/);
  assert.match(projectOnly, /待上传记录仍保留在本机/);
});

test("offline pending project menu keeps ownership and upload state checks", async () => {
  const source = shell();
  const body = source.slice(source.indexOf("  function canDiscardProject("), source.indexOf("  const confirmedPendingProject"));
  const { stripTypeScriptTypes } = await import("node:module");
  const canDelete = new Function("readOwnerContext", "authenticatedOwnerContext", "item",
    stripTypeScriptTypes(body) + "\nreturn canDiscardProject(item);");
  const owner = { userId: "alice" };
  const draft = {
    creating: true, recordCount: 1, imageCount: 1, summaries: [{ local_archive_id: "draft" }],
    local: { id: "draft", local_owner_user_id: "alice",
      sync: { operation_kind: "create-archive", attempt_count: 0, status: "pending-cloud-sync" } },
  };
  assert.equal(canDelete(owner, null, draft), true);
  assert.equal(canDelete(owner, owner, draft), true);
  assert.equal(canDelete({ userId: "bob" }, null, draft), false);
  assert.equal(canDelete(null, null, draft), false);
  assert.equal(canDelete(owner, null, { ...draft, creating: false }), false);
  draft.local.sync.attempt_count = 1;
  assert.equal(canDelete(owner, owner, draft), false);
});

test("Android pending upload controls follow the note and project status stays scoped", () => {
  const card = fs.readFileSync("components/archive-detail/ArchiveRecordCard.tsx", "utf8");
  const detail = fs.readFileSync("components/archive-ui/DeviceOwnedProjectDetail.tsx", "utf8");
  assert.match(card, /mobileRecordTextMenuRowStyle : [\s\S]*?initialText=\{item.note[\s\S]*?\{pendingUploadSlot\}/);
  assert.match(detail, /pendingTitleLabel=\{androidCompactChrome && pendingCreate && isPendingCloudSyncStatus/);
  assert.match(shell(), /修改离线记录.*新建离线记录/);
  assert.match(shell(), /离线，暂存本机，联网后请手动上传/);
});
