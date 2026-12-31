import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { IDBFactory } from "fake-indexeddb";

async function moduleFrom(entry, fragment = "") {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}${fragment}`
  );
}

const dbModule = await moduleFrom("lib/local-offline-db.ts");
const request = (value) =>
  new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
const finished = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });

const owner = { userId: "cloud-owner", email: "cloud@example.test" };
const timestamp = "2026-09-20T08:00:00.000Z";
const cloudArchiveId = "11111111-1111-4111-8111-111111111111";
const cloudRecordId = "22222222-2222-4222-8222-222222222222";
const cloudMediaId = "33333333-3333-4333-8333-333333333333";
const photoBytes = Uint8Array.from([71, 73, 70, 56, 57, 97, 0, 11, 45, 255]);

async function fixture() {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.indexedDB = new IDBFactory();
  globalThis.window = { indexedDB, localStorage };

  const open = indexedDB.open("life-space-local-offline", 6);
  open.onupgradeneeded = () => {
    for (const name of ["archives", "records", "images", "taxonomy"]) {
      open.result.createObjectStore(name, { keyPath: "id" });
    }
  };
  const database = await request(open);
  const transaction = database.transaction(
    ["archives", "records", "images"],
    "readwrite",
  );
  const done = finished(transaction);
  transaction.objectStore("archives").add({
    id: "cloud-local-copy",
    title: "云端项目的本地副本",
    category: "system",
    main_category: "system",
    system_name: "堆肥",
    source_cloud_archive_id: cloudArchiveId,
    source_cloud_saved_at: timestamp,
    local_owner_user_id: owner.userId,
    local_owner_email: owner.email,
    status: "active",
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: {
      status: "local-only",
      cloud_archive_id: cloudArchiveId,
      last_sync_at: timestamp,
    },
  });
  transaction.objectStore("records").add({
    id: "imported-record",
    archive_id: "cloud-local-copy",
    note: "云端已有记录",
    record_time: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: {
      status: "local-only",
      cloud_archive_id: cloudArchiveId,
      cloud_record_id: cloudRecordId,
      last_sync_at: timestamp,
    },
  });
  transaction.objectStore("images").add({
    id: "imported-image",
    archive_id: "cloud-local-copy",
    record_id: "imported-record",
    blob: new Blob([photoBytes], { type: "image/gif" }),
    mime_type: "image/gif",
    name: "cloud.gif",
    original_size: photoBytes.length,
    cached_size: photoBytes.length,
    sort_order: 0,
    created_at: timestamp,
    local_only: true,
    sync: {
      status: "local-only",
      cloud_archive_id: cloudArchiveId,
      cloud_record_id: cloudRecordId,
      cloud_media_id: cloudMediaId,
      last_sync_at: timestamp,
    },
  });
  await done;
  database.close();
}

function photo(name = "offline.gif") {
  return new File([photoBytes], name, { type: "image/gif" });
}

test("cloud snapshots are not pending and pure local work never enters the queue", async () => {
  await fixture();
  assert.deepEqual(await dbModule.listPendingCloudSyncSummaries(owner), []);

  const localArchive = await dbModule.createLocalArchive({
    title: "真正的纯本地项目",
    category: "system",
    system_name: "本地方法",
    local_owner_user_id: owner.userId,
    local_owner_email: owner.email,
  });
  const localRecord = await dbModule.createLocalRecord({
    archive_id: localArchive.id,
    note: "只留在本机",
    image_files: [photo("local.gif")],
  });
  const detail = await dbModule.getLocalArchiveDetail(localArchive.id, owner);

  assert.equal(localRecord.sync.status, "local-only");
  assert.equal(detail.records[0].images[0].sync.status, "local-only");
  assert.deepEqual(await dbModule.listPendingCloudSyncSummaries(owner), []);
  assert.equal((await indexedDB.databases())[0].version, 6);
});

test("an explicitly independent saved local copy never queues new records to its source cloud", async () => {
  await fixture();
  const database = await request(indexedDB.open("life-space-local-offline", 6));
  const transaction = database.transaction("archives", "readwrite");
  const done = finished(transaction);
  const archiveStore = transaction.objectStore("archives");
  const archive = await request(archiveStore.get("cloud-local-copy"));
  archive.local_role = "local-project";
  archive.saf_local_space_id = "6003441b-dc56-4e8d-aad5-ab995b806d76";
  archiveStore.put(archive);
  await done;
  database.close();

  const record = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "独立本地副本的新记录",
  });
  assert.equal(record.sync.status, "local-only");
  assert.equal(record.sync.operation_kind, null);
  const queue = await dbModule.preparePendingCloudSyncQueue(owner);
  assert.equal(queue.queuedRecordCount, 0);
  assert.deepEqual(await dbModule.listPendingCloudSyncSummaries(owner), []);
});

test("new cloud-origin records and photos receive stable pending operation identities", async () => {
  await fixture();
  const record = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "断网新增记录",
    image_files: [photo()],
  });
  const detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const storedRecord = detail.records.find((item) => item.id === record.id);
  const storedImage = storedRecord.images[0];
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(storedRecord.sync.status, "pending-cloud-sync");
  assert.equal(storedRecord.sync.operation_kind, "create-record");
  assert.match(storedRecord.sync.client_operation_id, /^[0-9a-f-]{36}$/i);
  assert.equal(storedImage.sync.status, "pending-cloud-sync");
  assert.equal(storedImage.sync.operation_kind, "upload-image");
  assert.match(storedImage.sync.client_operation_id, /^[0-9a-f-]{36}$/i);
  assert.equal(
    storedImage.sync.depends_on_operation_id,
    storedRecord.sync.client_operation_id,
  );
  assert.deepEqual(
    {
      records: summaries[0].record_count,
      images: summaries[0].image_count,
      bytes: summaries[0].estimated_media_bytes,
      prompt: summaries[0].should_prompt,
    },
    {
      records: 1,
      images: 1,
      bytes: storedImage.cached_size,
      prompt: true,
    },
  );
});

test("deferring is persistent and later pending work stays in manual mode", async () => {
  await fixture();
  await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "第一条离线记录",
  });
  await dbModule.deferPendingCloudSyncPrompt("cloud-local-copy", owner);
  const firstRead = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(firstRead[0].prompt_mode, "manual");
  assert.equal(firstRead[0].should_prompt, false);
  assert.ok(firstRead[0].deferred_at);

  await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "稍后新增的第二条记录",
  });
  const reopened = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(reopened[0].record_count, 2);
  assert.equal(reopened[0].prompt_mode, "manual");
  assert.equal(reopened[0].should_prompt, false);
  assert.equal(reopened[0].deferred_at, firstRead[0].deferred_at);
});

test("cloud record first edit queues fields and photo, then permits owner edits before upload", async () => {
  await fixture();
  const changed = await dbModule.updateLocalRecordFields("imported-record", {
    note: "离线修改后的文字", image_files: [photo("added.gif")],
  });
  const id = changed.sync.client_operation_id;
  const detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const row = detail.records.find((r) => r.id === "imported-record");
  const added = row.images.find((x) => x.id !== "imported-image");
  assert.equal(row.sync.operation_kind, "update-record");
  assert.equal(row.sync.cloud_record_id, cloudRecordId);
  assert.deepEqual(row.sync.pending_fields, ["note"]);
  assert.equal(added.sync.operation_kind, "upload-image");
  assert.equal(added.sync.cloud_record_id, cloudRecordId);
  assert.equal(added.sync.depends_on_operation_id, null);
  let pending = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(pending[0].record_count, 1); assert.equal(pending[0].image_count, 1);
  await assert.rejects(() => dbModule.updateLocalRecordFields("imported-record", {
    location: { label: "后院", source: "manual" },
  }), /待上传记录只读/);
  await dbModule.updateLocalRecordFields("imported-record", {
    note: "补记", remove_image_ids: [added.id], image_files: [photo("replacement.gif")],
  }, owner);
  const kept = (await dbModule.getLocalArchiveDetail("cloud-local-copy", owner))
    .records.find((r) => r.id === "imported-record");
  assert.equal(kept.note, "补记");
  assert.equal(kept.images.some(image => image.id === added.id), false);
  assert.equal(kept.sync.client_operation_id, id);
  assert.deepEqual(kept.sync.pending_fields, ["note"]);
  assert.equal(kept.images.length, 2);
  pending = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(pending[0].record_count, 1); assert.equal(pending[0].image_count, 1);
});
test("cloud project edits track only cloud-backed fields while local grouping stays local", async () => {
  await fixture();
  await dbModule.updateLocalArchiveFields(
    "cloud-local-copy",
    { subcategory: "只在本机的分组" },
    owner,
  );
  assert.deepEqual(await dbModule.listPendingCloudSyncSummaries(owner), []);

  const updated = await dbModule.updateLocalArchiveFields(
    "cloud-local-copy",
    { title: "离线修改后的项目名" },
    owner,
  );
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(updated.sync.status, "pending-cloud-sync");
  assert.equal(updated.sync.operation_kind, "update-archive");
  assert.deepEqual(updated.sync.pending_fields, ["title"]);
  assert.equal(summaries[0].archive_update_pending, true);
  assert.equal(summaries[0].record_count, 0);
  assert.equal(summaries[0].image_count, 0);
});

test("retired cloud copy creation is unavailable and historical pending work survives", async () => {
  await fixture();
  await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "必须保留的离线记录",
  });

  assert.equal(dbModule.beginCloudArchiveLocalImport, undefined);
  const detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.ok(detail.records.some((record) => record.note === "必须保留的离线记录"));
});

test("legacy unmarked cloud-origin work is safely adopted into the pending queue", async () => {
  await fixture();
  const database = await request(indexedDB.open("life-space-local-offline"));
  const transaction = database.transaction(["records", "images"], "readwrite");
  const done = finished(transaction);
  transaction.objectStore("records").add({
    id: "legacy-offline-record",
    archive_id: "cloud-local-copy",
    note: "旧版本离线新增",
    record_time: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: { status: "local-only" },
  });
  transaction.objectStore("images").add({
    id: "legacy-offline-image",
    archive_id: "cloud-local-copy",
    record_id: "legacy-offline-record",
    blob: new Blob([photoBytes], { type: "image/gif" }),
    mime_type: "image/gif",
    name: "legacy.gif",
    original_size: photoBytes.length,
    cached_size: photoBytes.length,
    sort_order: 0,
    created_at: timestamp,
    local_only: true,
    sync: { status: "local-only" },
  });
  await done;
  database.close();

  const prepared = await dbModule.preparePendingCloudSyncQueue(owner);
  const detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const record = detail.records.find((item) => item.id === "legacy-offline-record");
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.deepEqual(prepared, { queuedRecordCount: 1, queuedImageCount: 1 });
  assert.equal(record.sync.operation_kind, "create-record");
  assert.equal(
    record.images[0].sync.depends_on_operation_id,
    record.sync.client_operation_id,
  );
  assert.equal(summaries[0].record_count, 1);
  assert.equal(summaries[0].image_count, 1);
  assert.deepEqual(await dbModule.preparePendingCloudSyncQueue(owner), {
    queuedRecordCount: 0,
    queuedImageCount: 0,
  });
});

test("failed media keeps its operation identity and remains resumable", async () => {
  await fixture();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "带照片的离线记录",
    image_files: [photo("retry.gif")],
  });
  const detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const image = detail.records.find((record) => record.id === created.id).images[0];
  const operationId = image.sync.client_operation_id;

  const failed = await dbModule.updateLocalImageSyncMeta(image.id, {
    status: "failed",
    attempt_count: 1,
    last_error: "network interrupted",
  });
  const failedSummary = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(failed.sync.client_operation_id, operationId);
  assert.equal(failedSummary[0].failed_image_count, 1);

  const retrying = await dbModule.updateLocalImageSyncMeta(image.id, {
    status: "pending-cloud-sync",
    last_error: null,
  });
  assert.equal(retrying.sync.client_operation_id, operationId);
  assert.equal(retrying.sync.attempt_count, 1);
  assert.equal(retrying.sync.last_error, null);
});

test("088-SR01 persists definite rejection and preserves operation after queue preparation", async () => {
  await fixture();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "安全重试本机记录",
    image_files: [photo("sr01-retry.gif")],
  });
  const before = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const image = before.records.find((record) => record.id === created.id).images[0];
  const operationId = image.sync.client_operation_id;
  await dbModule.updateLocalImageCloudSyncOperation(image.id, operationId, {
    status: "uploading",
    cloud_archive_id: cloudArchiveId,
    cloud_record_id: cloudRecordId,
  });
  await dbModule.updateLocalImageCloudSyncOperation(image.id, operationId, {
    status: "failed",
    cloud_archive_id: cloudArchiveId,
    cloud_record_id: cloudRecordId,
    cloud_media_id: operationId,
    last_attempt_outcome: "definite-rejection",
    last_error: "HTTP 403 confirmed rejection",
  });
  const saved = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const failedImage = saved.records.find((record) => record.id === created.id).images[0];
  assert.equal(failedImage.sync.status, "failed");
  assert.equal(failedImage.sync.last_attempt_outcome, "definite-rejection");
  assert.equal(failedImage.sync.attempt_count, 1);
  assert.equal(failedImage.sync.client_operation_id, operationId);
  assert.equal(failedImage.sync.cloud_media_id, operationId);

  await dbModule.preparePendingCloudSyncQueue(owner, {
    targetArchiveId: "cloud-local-copy",
    targetRecordId: created.id,
  });
  const prepared = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const preserved = prepared.records.find((record) => record.id === created.id).images[0];
  assert.equal(preserved.sync.status, "failed");
  assert.equal(preserved.sync.last_attempt_outcome, "definite-rejection");
  assert.equal(preserved.sync.attempt_count, 1);
  assert.equal(preserved.sync.client_operation_id, operationId);
});

test("in-flight record create is immutable and late receipt keeps original data", async () => {
  await fixture();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy", note: "第一次离线保存",
  });
  const id = created.sync.client_operation_id;
  const uploading = await dbModule.updateLocalRecordCloudSyncOperation(
    created.id, id, { status: "uploading", cloud_archive_id: cloudArchiveId, cloud_record_id: id },
  );
  assert.equal(uploading.sync.status, "uploading");
  await assert.rejects(() => dbModule.updateLocalRecordFields(
    created.id, { note: "上传中改动" }), /待上传记录只读/);
  const pending = (await dbModule.getLocalArchiveDetail("cloud-local-copy", owner))
    .records.find((r) => r.id === created.id);
  assert.equal(pending.note, "第一次离线保存");
  assert.equal(pending.sync.client_operation_id, id);
  assert.equal(pending.sync.attempt_count, 1);
  await dbModule.updateLocalRecordCloudSyncOperation(created.id, id, {
    status: "synced", cloud_archive_id: cloudArchiveId, cloud_record_id: id,
  });
  const after = (await dbModule.getLocalArchiveDetail("cloud-local-copy", owner))
    .records.find((r) => r.id === created.id);
  assert.equal(after.note, "第一次离线保存");
  assert.equal(after.sync.status, "synced");
  assert.equal(after.sync.cloud_record_id, id);
  assert.equal(after.sync.client_operation_id, null);
});
test("a completed queue clears its one-time prompt and starts fresh next time", async () => {
  await fixture();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy",
    note: "待上传",
  });
  const operationId = created.sync.client_operation_id;
  await dbModule.deferPendingCloudSyncPrompt("cloud-local-copy", owner);

  await dbModule.updateLocalRecordCloudSyncOperation(created.id, operationId, {
    status: "synced",
    cloud_archive_id: cloudArchiveId,
    cloud_record_id: operationId,
  });
  assert.equal(
    await dbModule.clearPendingCloudSyncPromptIfComplete(
      "cloud-local-copy",
      owner,
    ),
    true,
  );
  assert.deepEqual(await dbModule.listPendingCloudSyncSummaries(owner), []);

  const edited = await dbModule.updateLocalRecordFields(created.id, {
    note: "下一次改动",
  });
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(edited.sync.operation_kind, "update-record");
  assert.notEqual(edited.sync.client_operation_id, operationId);
  assert.equal(summaries[0].prompt_mode, "ask");
  assert.equal(summaries[0].should_prompt, true);
});

const cacheCloudId = "44444444-4444-4444-8444-444444444444";

async function addCacheProject() {
  const open = indexedDB.open("life-space-local-offline", 6);
  const database = await request(open);
  const transaction = database.transaction(["archives", "records"], "readwrite");
  const done = finished(transaction);
  transaction.objectStore("archives").add({
    id: "cloud-cache-project",
    local_role: "cloud-offline-cache",
    title: "云端缓存项目",
    category: "system",
    main_category: "system",
    system_name: "堆肥",
    source_cloud_archive_id: cacheCloudId,
    local_owner_user_id: owner.userId,
    local_owner_email: owner.email,
    status: "active",
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: {
      status: "synced",
      cloud_archive_id: cacheCloudId,
      last_sync_at: timestamp,
    },
  });
  transaction.objectStore("records").add({
    id: "cached-history-record",
    archive_id: "cloud-cache-project",
    note: "云端历史记录",
    record_time: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
    local_only: true,
    sync: {
      status: "synced",
      cloud_archive_id: cacheCloudId,
      cloud_record_id: cloudRecordId,
      last_sync_at: timestamp,
    },
  });
  await done;
  database.close();
}

test("cloud cache projects queue pending records without making history editable", async () => {
  await fixture();
  await addCacheProject();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-cache-project",
    note: "缓存项目离线新增",
    image_files: [photo("cache.gif")],
  });
  const detail = await dbModule.getLocalArchiveDetail("cloud-cache-project", owner);
  const pending = detail.records.find((record) => record.id === created.id);
  const history = detail.records.find((record) => record.id === "cached-history-record");
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(pending.sync.status, "pending-cloud-sync");
  assert.equal(pending.sync.cloud_archive_id, cacheCloudId);
  assert.equal(pending.images[0].sync.status, "pending-cloud-sync");
  assert.equal(history.sync.status, "synced");
  assert.equal(summaries[0].local_archive_id, "cloud-cache-project");
  assert.equal(summaries[0].cloud_archive_id, cacheCloudId);
  assert.equal(summaries[0].record_count, 1);
  assert.equal(summaries[0].image_count, 1);
});

test("offline pending cloud projects keep one local identity and persist mapping", async () => {
  await fixture();
  const created = await dbModule.createLocalArchive({
    title: "待同步云项目",
    category: "system",
    system_name: "堆肥",
    local_owner_user_id: owner.userId,
    local_owner_email: owner.email,
    sync_destination: "pending-cloud",
  });
  const firstSummaries = await dbModule.listPendingCloudSyncSummaries(owner);
  assert.equal(created.sync.operation_kind, "create-archive");
  assert.equal(created.sync.status, "pending-cloud-sync");
  assert.match(created.sync.client_operation_id, /^[0-9a-f-]{36}$/i);
  assert.equal(created.source_cloud_archive_id || null, null);
  assert.equal(firstSummaries[0].local_archive_id, created.id);
  assert.equal(firstSummaries[0].cloud_archive_id, created.sync.client_operation_id);

  const record = await dbModule.createLocalRecord({
    archive_id: created.id,
    note: "先写在待同步项目里",
    image_files: [photo("pending-cloud.gif")],
  });
  assert.equal(record.sync.status, "pending-cloud-sync");
  assert.equal(record.sync.cloud_archive_id, created.sync.client_operation_id);

  const mapped = await dbModule.persistLocalCloudArchiveMapping(
    created.id,
    created.sync.client_operation_id,
    created.sync.client_operation_id,
    owner,
    created,
  );
  const remapped = await dbModule.persistLocalCloudArchiveMapping(
    created.id,
    created.sync.client_operation_id,
    created.sync.client_operation_id,
    owner,
    created,
  );
  const after = await dbModule.getLocalArchiveDetail(created.id, owner);
  assert.equal(mapped.source_cloud_archive_id, created.sync.client_operation_id);
  assert.equal(remapped.source_cloud_archive_id, mapped.source_cloud_archive_id);
  assert.equal(after.archive.id, created.id);
  assert.equal(after.records[0].sync.cloud_archive_id, mapped.source_cloud_archive_id);
  assert.equal(after.records[0].images[0].sync.cloud_archive_id, mapped.source_cloud_archive_id);

  const converted = await dbModule.convertPendingCloudProjectToOfflineCache(
    created.id,
    mapped.source_cloud_archive_id,
    owner,
  );
  assert.equal(converted.id, created.id);
  assert.equal(converted.local_role, "cloud-offline-cache");
  assert.equal(converted.source_cloud_archive_id, mapped.source_cloud_archive_id);
});

test("pending cloud taxonomy IDs persist in IndexedDB without writing local-only cloud identity", async () => {
  await fixture();
  const cloud = await dbModule.createLocalArchive({ title: "离线云", category: "system", system_name: "堆肥",
    subcategory: "云一级", group_name: "云二级", intended_cloud_sub_tag_id: "sub-id", intended_cloud_group_tag_id: "group-id",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud" });
  const local = await dbModule.createLocalArchive({ title: "纯本地", category: "system", system_name: "堆肥",
    intended_cloud_sub_tag_id: "sub-id", intended_cloud_group_tag_id: "group-id", sync_destination: "local-only" });
  const restored = await dbModule.getLocalArchiveDetail(cloud.id, owner);
  assert.equal(restored.archive.intended_cloud_sub_tag_id, "sub-id");
  assert.equal(restored.archive.intended_cloud_group_tag_id, "group-id");
  assert.equal(restored.archive.subcategory, "云一级");
  assert.equal(local.intended_cloud_sub_tag_id, null);
  assert.equal(local.intended_cloud_group_tag_id, null);
  assert.equal(restored.archive.sync.client_operation_id, cloud.sync.client_operation_id);
});

test("cloud cache retains source taxonomy IDs after IndexedDB reload", async () => {
  await fixture();
  const sourceId = "fedcba98-7654-4321-8765-123456789abc";
  await dbModule.replaceCloudOfflineCache({ cloud_archive_id: sourceId, owner_context: owner,
    title: "云缓存", category: "system", subcategory: "一级", group_name: "二级",
    source_cloud_sub_tag_id: "cloud-sub-id", source_cloud_group_tag_id: "cloud-group-id",
    cycles: [], records: [], images: [] });
  const restored = await dbModule.getCloudOfflineCacheByCloudSource(sourceId, owner);
  assert.equal(restored.source_cloud_sub_tag_id, "cloud-sub-id");
  assert.equal(restored.source_cloud_group_tag_id, "cloud-group-id");
  assert.equal(restored.subcategory, "一级");
});

test("failed private record survives logout and reload with its time, photo bytes and retry identity", async () => {
  await fixture();
  await addCacheProject();
  const archiveId = "cloud-cache-project";
  const created = await dbModule.createLocalRecord({
    archive_id: archiveId,
    note: "离线观察",
    record_time: timestamp,
    visibility: "private",
    image_files: [photo()],
  });
  const before = await dbModule.getLocalArchiveDetail(archiveId, owner);
  const original = before.records.find(r => r.id === created.id);
  const image = original.images[0];
  assert.ok(image.sync.client_operation_id);
  assert.ok(original.sync.client_operation_id);
  await dbModule.updateLocalImageSyncMeta(image.id, {
    status: "failed", attempt_count: 1, last_error: "offline",
  });
  await dbModule.clearCloudOfflineCachesForOwner(owner);

  // Re-open the same IndexedDB with fresh module state.
  const reopened = await moduleFrom("lib/local-offline-db.ts", "#reopen");
  const other = { userId: "other", email: "other@example.test" };
  for (const viewer of [null, other]) {
    assert.equal(await reopened.getLocalArchiveDetail(archiveId, viewer), null);
  }
  assert.deepEqual(await reopened.listPendingCloudSyncSummaries(other), []);
  const after = await reopened.getLocalArchiveDetail(archiveId, owner);
  assert.deepEqual(after.records.map(r => r.id), [created.id]);
  const [restored] = after.records;
  assert.equal(restored.note, "离线观察");
  assert.equal(restored.record_time, timestamp);
  assert.equal(restored.source_cloud_visibility, "private");
  assert.equal(restored.sync.client_operation_id, original.sync.client_operation_id);
  assert.equal(restored.images.length, 1);
  const [saved] = restored.images;
  assert.equal(saved.id, image.id);
  assert.equal(saved.sync.status, "failed");
  assert.equal(saved.sync.client_operation_id, image.sync.client_operation_id);
  assert.deepEqual(new Uint8Array(await saved.blob.arrayBuffer()), photoBytes);
  const retry = await reopened.updateLocalImageSyncMeta(saved.id, {
    status: "pending-cloud-sync", last_error: null,
  });
  assert.equal(retry.sync.client_operation_id, image.sync.client_operation_id);
  assert.equal(retry.sync.attempt_count, 1);
});

test("My Space can reopen owner-only cloud snapshots without a network session", async () => {
  await fixture();
  await addCacheProject();
  const offline = { ...owner, snapshotOnly: true };
  const rows = await dbModule.listVisibleCloudOfflineArchiveSummaries(offline);
  assert.deepEqual(rows.map(row => row.id), ["cloud-cache-project"]);
  const detail = await dbModule.getLocalArchiveDetail(rows[0].id, offline);
  assert.ok(detail.records.some(row => row.id === "cached-history-record"));
  assert.deepEqual(await dbModule.listVisibleCloudOfflineArchiveSummaries({
    userId: "different-account", snapshotOnly: true,
  }), []);
});

test("logout keeps pending user-created work and hides it from another owner", async () => {
  await fixture();
  await addCacheProject();
  const pendingCloud = await dbModule.createLocalArchive({
    title: "A 的待同步项目",
    category: "system",
    system_name: "堆肥",
    local_owner_user_id: owner.userId,
    local_owner_email: owner.email,
    sync_destination: "pending-cloud",
  });
  await dbModule.createLocalRecord({
    archive_id: "cloud-cache-project",
    note: "A 的缓存待同步记录",
  });
  await dbModule.createLocalRecord({
    archive_id: pendingCloud.id,
    note: "A 的新项目记录",
  });

  await dbModule.clearCloudOfflineCachesForOwner(owner);
  const other = { userId: "other-owner", email: "other@example.test" };
  const afterLogout = await dbModule.getLocalArchiveDetail(
    "cloud-cache-project",
    owner,
  );
  const hiddenFromGuest = await dbModule.getLocalArchiveDetail(
    "cloud-cache-project",
    null,
  );
  const hiddenFromOther = await dbModule.listPendingCloudSyncSummaries(other);
  const restored = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(afterLogout.archive.id, "cloud-cache-project");
  assert.equal(
    afterLogout.records.some((record) => record.id === "cached-history-record"),
    false,
  );
  assert.equal(
    afterLogout.records.some((record) => record.note === "A 的缓存待同步记录"),
    true,
  );
  assert.equal(hiddenFromGuest, null);
  assert.deepEqual(hiddenFromOther, []);
  assert.equal(restored.length >= 2, true);
  assert.equal(
    restored.some((item) => item.local_archive_id === pendingCloud.id),
    true,
  );
  assert.equal(
    restored.some((item) => item.local_archive_id === "cloud-cache-project"),
    true,
  );
});

test("pre-upload pending cloud project edits preserve the queue identity, records and photos", async () => {
  await fixture();
  const initial = await dbModule.createLocalArchive({
    title: "原项目名称", category: "system", system_name: "原关联指引",
    local_owner_user_id: owner.userId, local_owner_email: owner.email,
    sync_destination: "pending-cloud", migration_visibility: "private",
  });
  const operationId = initial.sync.client_operation_id;
  await dbModule.createLocalRecord({
    archive_id: initial.id, note: "需要保留的历史记录", image_files: [photo("保留原图.gif")],
  });
  const before = await dbModule.getLocalArchiveDetail(initial.id, owner);
  const recordId = before.records[0].id;
  const recordOperationId = before.records[0].sync.client_operation_id;
  const imageId = before.records[0].images[0].id;
  const imageOperationId = before.records[0].images[0].sync.client_operation_id;

  const updated = await dbModule.updateLocalArchiveFields(initial.id, {
    title: "修改后的项目名称",
    category: "plant",
    system_name: "番茄",
    species_name: "番茄",
    plant_id: "11111111-1111-4111-8111-111111111111",
    plant_slug: "tomato",
    planting_region: { country_code: "CN", country_name: "中国", region_name: "浙江省", city_name: "宁波市" },
    migration_visibility: "public",
    status: "ended",
    ended_at: "2026-11-28T04:00:00.000Z",
  }, owner);
  const after = await dbModule.getLocalArchiveDetail(initial.id, owner);
  const summaries = await dbModule.listPendingCloudSyncSummaries(owner);

  assert.equal(updated.id, initial.id);
  assert.equal(updated.sync.client_operation_id, operationId);
  assert.equal(updated.sync.operation_kind, "create-archive");
  assert.equal(updated.sync.status, "pending-cloud-sync");
  assert.equal(updated.sync.attempt_count, 0);
  assert.equal(updated.migration_visibility, "public");
  assert.equal(updated.title, "修改后的项目名称");
  assert.equal(updated.category, "plant");
  assert.equal(updated.plant_id, "11111111-1111-4111-8111-111111111111");
  assert.equal(updated.planting_region.city_name, "宁波市");
  assert.equal(updated.status, "ended");
  assert.equal(updated.ended_at, "2026-11-28T04:00:00.000Z");
  assert.equal(after.archive.id, initial.id);
  assert.equal(after.records.length, 1);
  assert.equal(after.records[0].id, recordId);
  assert.equal(after.records[0].sync.client_operation_id, recordOperationId);
  assert.equal(after.records[0].images.length, 1);
  assert.equal(after.records[0].images[0].id, imageId);
  assert.equal(after.records[0].images[0].sync.client_operation_id, imageOperationId);
  assert.deepEqual(new Uint8Array(await after.records[0].images[0].blob.arrayBuffer()), photoBytes);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].local_archive_id, initial.id);
  assert.equal(summaries[0].cloud_archive_id, operationId);
  assert.equal(summaries[0].archive_create_pending, true);
  await assert.rejects(() => dbModule.updateLocalArchiveFields(initial.id, { group_name: "不可改" }, owner), /分组和分期只读/);
  await assert.rejects(() => dbModule.updateLocalArchiveFields(initial.id, { cycle_enabled: true }, owner), /分组和分期只读/);
});

test("F01: in-flight project create freezes title, Owner and privacy until receipt", async () => {
  await fixture();
  const initial = await dbModule.createLocalArchive({
    title: "before-upload", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, local_owner_email: owner.email,
    sync_destination: "pending-cloud", migration_visibility: "private",
  });
  const id = initial.sync.client_operation_id;
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, id, { status: "uploading", cloud_archive_id: id }, owner);
  await assert.rejects(() => dbModule.updateLocalArchiveFields(
    initial.id, { title: "上传中改名", migration_visibility: "public", status: "ended",
      ended_at: "2026-11-28T04:00:00.000Z" }, owner), /待上传项目只读/);
  const before = await dbModule.getLocalArchiveDetail(initial.id, owner);
  assert.equal(before.archive.title, "before-upload");
  assert.equal(before.archive.migration_visibility, "private");
  assert.equal(before.archive.status, "active");
  assert.equal(before.archive.ended_at || null, null);
  assert.equal(before.archive.sync.client_operation_id, id);
  assert.equal(before.archive.sync.attempt_count, 1);
  const mapped = await dbModule.persistLocalCloudArchiveMapping(initial.id, id, id, owner, initial);
  assert.equal(mapped.title, "before-upload");
  assert.equal(mapped.source_cloud_archive_id, id);
  assert.equal(mapped.local_owner_user_id, owner.userId);
  assert.equal(mapped.migration_visibility, "private");
  const replay = await dbModule.persistLocalCloudArchiveMapping(initial.id, id, id, owner, initial);
  assert.equal(replay.title, "before-upload");
  assert.equal(replay.source_cloud_archive_id, id);
  assert.equal(replay.migration_visibility, "private");
});
test("F01: a failed or late create receipt retains the same target ID and never changes chosen privacy", async () => {
  await fixture();
  const initial = await dbModule.createLocalArchive({
    title: "private-first", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, local_owner_email: owner.email,
    sync_destination: "pending-cloud", migration_visibility: "private",
  });
  const id = initial.sync.client_operation_id;
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, id, { status: "uploading", cloud_archive_id: id }, owner);
  await assert.rejects(() => dbModule.updateLocalArchiveMigrationState(
    initial.id, { migration_visibility: "public" }, owner));
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, id, { status: "failed", last_error: "no response" }, owner);
  const retry = await dbModule.getLocalArchiveDetail(initial.id, owner);
  assert.equal(retry.archive.sync.client_operation_id, id);
  assert.equal(retry.archive.migration_visibility, "private");
  const result = await dbModule.persistLocalCloudArchiveMapping(
    initial.id, id, id, owner, initial);
  assert.equal(result.source_cloud_archive_id, id);
  assert.equal(result.migration_visibility, "private");
});

test("P0: never-attempted pending cloud project cancel cascades only its own records and image blobs", async () => {
  await fixture();
  const pending = await dbModule.createLocalArchive({
    title: "cancel-me", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, local_owner_email: owner.email,
    sync_destination: "pending-cloud",
  });
  const record = await dbModule.createLocalRecord({
    archive_id: pending.id, note: "new record", image_files: [photo("only-this.gif")],
  });
  await assert.rejects(() => dbModule.deleteLocalArchive(pending.id),
    /安全取消/);
  await dbModule.cancelNeverUploadedCloudArchive(pending.id, owner);
  assert.equal(await dbModule.getLocalArchiveDetail(pending.id, owner), null);
  assert.equal((await dbModule.listPendingCloudSyncSummaries(owner)).some(
    (row) => row.local_archive_id === pending.id), false);
  assert.equal((await dbModule.getLocalArchiveDetail("cloud-local-copy", owner)).records.length, 1);
  assert.equal(record.sync.status, "pending-cloud-sync");
});

test("P0: record and one-image cancellation preserves parent, other image and existing cloud history", async () => {
  await fixture();
  const created = await dbModule.createLocalRecord({
    archive_id: "cloud-local-copy", note: "new", image_files: [photo("one.gif"), photo("two.gif")],
  });
  let detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  const newRecord = detail.records.find((r) => r.id === created.id);
  assert.equal(newRecord.images.length, 2);
  await assert.rejects(() => dbModule.deleteLocalRecord(created.id),
    /安全取消/);
  await dbModule.cancelNeverUploadedCloudImage(newRecord.images[0].id, owner);
  detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.equal(detail.records.find((r) => r.id === created.id).images.length, 1);
  await dbModule.cancelNeverUploadedCloudRecord(created.id, owner);
  detail = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.equal(detail.records.find((r) => r.id === created.id), undefined);
  assert.equal(detail.records.some((r) => r.id === "imported-record"), true);
});

test("P0: wrong owner, unknown receipt and SAF originals are never canceled", async () => {
  await fixture();
  const pending = await dbModule.createLocalArchive({
    title: "protected", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud",
  });
  const wrong = { userId: "different-account" };
  await assert.rejects(() => dbModule.cancelNeverUploadedCloudArchive(pending.id, wrong));
  await dbModule.updateLocalArchiveCloudSyncOperation(
    pending.id, pending.sync.client_operation_id,
    { status: "uploading", cloud_archive_id: pending.sync.client_operation_id }, owner);
  await dbModule.updateLocalArchiveCloudSyncOperation(
    pending.id, pending.sync.client_operation_id,
    { status: "failed", last_error: "receipt unknown" }, owner);
  await assert.rejects(() => dbModule.cancelNeverUploadedCloudArchive(pending.id, owner));
  assert.ok(await dbModule.getLocalArchiveDetail(pending.id, owner));
  const other = await dbModule.createLocalArchive({
    title: "SAF protected", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud",
  });
  const db = await request(indexedDB.open("life-space-local-offline", 6));
  const tx = db.transaction("archives", "readwrite");
  const done = finished(tx);
  const store = tx.objectStore("archives");
  const stored = await request(store.get(other.id));
  stored.saf_local_space_id = "existing-saf-space";
  store.put(stored);
  await done; db.close();
  await assert.rejects(() => dbModule.cancelNeverUploadedCloudArchive(other.id, owner));
  assert.ok(await dbModule.getLocalArchiveDetail(other.id, owner));
});

test("P0: confirmed cloud project discards only unattempted local title edit", async () => {
  await fixture();
  const initial = await dbModule.createLocalArchive({
    title: "original-cloud-title", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud",
  });
  const id = initial.sync.client_operation_id;
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, id, { status: "uploading", cloud_archive_id: id }, owner);
  const mapped = await dbModule.persistLocalCloudArchiveMapping(initial.id, id, id, owner, initial);
  assert.equal(mapped.title, "original-cloud-title");
  const updated = await dbModule.updateLocalArchiveFields(
    initial.id, { title: "new-local-title" }, owner);
  assert.equal(updated.sync.status, "pending-cloud-sync");
  assert.equal(updated.sync.operation_kind, "update-archive");
  assert.deepEqual(updated.sync.pending_fields, ["title"]);
  assert.equal(updated.sync.attempt_count, 0);
  const verified = { id, user_id: owner.userId, title: "original-cloud-title",
    category: "system", system_name: "堆肥", status: "active" };
  await assert.rejects(() => dbModule.discardVerifiedPendingArchiveEdit(
    initial.id, { userId: "another-owner" }, verified));
  const discarded = await dbModule.discardVerifiedPendingArchiveEdit(initial.id, owner, verified);
  assert.equal(discarded.title, "original-cloud-title");
  assert.equal(discarded.source_cloud_archive_id, id);
  assert.equal(discarded.sync.status, "synced");
  assert.deepEqual(discarded.sync.pending_fields, []);
  assert.equal((await dbModule.listPendingCloudSyncSummaries(owner)).length, 0);
});
test("P0: attempted cloud title edit with UNKNOWN response remains protected", async () => {
  await fixture();
  const initial = await dbModule.createLocalArchive({
    title: "original", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud",
  });
  const id = initial.sync.client_operation_id;
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, id, { status: "uploading", cloud_archive_id: id }, owner);
  const mapped = await dbModule.persistLocalCloudArchiveMapping(initial.id, id, id, owner, initial);
  assert.equal(mapped.title, "original");
  const edited = await dbModule.updateLocalArchiveFields(
    initial.id, { title: "important-local-edit" }, owner);
  const editId = edited.sync.client_operation_id;
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, editId, { status: "uploading", cloud_archive_id: id }, owner);
  await dbModule.updateLocalArchiveCloudSyncOperation(
    initial.id, editId, { status: "failed", last_error: "unknown receipt" }, owner);
  await assert.rejects(() => dbModule.updateLocalArchiveFields(
    initial.id, { title: "unsafe-later-edit" }, owner), /待上传项目只读/);
  const verified = { id, user_id: owner.userId, title: "original",
    category: "system", system_name: "堆肥", status: "active" };
  await assert.rejects(() => dbModule.discardVerifiedPendingArchiveEdit(
    initial.id, owner, verified));
  const kept = await dbModule.getLocalArchiveDetail(initial.id, owner);
  assert.equal(kept.archive.title, "important-local-edit");
  assert.equal(kept.archive.sync.status, "failed");
  assert.equal(kept.archive.sync.client_operation_id, editId);
  assert.equal(kept.archive.sync.attempt_count, 1);
});
test("W5 P0: authenticated cloud-record baseline only discards never-attempted note edits", async () => {
  await fixture();
  const before = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.equal(before.records[0].images.length, 1);
  const pending = await dbModule.updateLocalRecordFields("imported-record", { note: "未上传的本机修改" });
  assert.equal(pending.sync.operation_kind, "update-record");
  const remote = {
    id: cloudRecordId, archive_id: cloudArchiveId, user_id: owner.userId,
    note: "云端已有记录", record_time: timestamp, visibility: "private"
  };
  await assert.rejects(() => dbModule.discardVerifiedPendingRecordEdit(
    "imported-record", { userId: "another-owner" }, remote
  ));
  const result = await dbModule.discardVerifiedPendingRecordEdit("imported-record", owner, remote);
  assert.equal(result.note, "云端已有记录");
  assert.equal(result.sync.status, "synced");
  assert.deepEqual(result.sync.pending_fields, []);
  const after = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.equal(after.records[0].images.length, 1);
  assert.equal(after.records[0].images[0].sync.cloud_media_id, cloudMediaId);
});

test("W5 P0: attempted/unknown record receipts and location-specific RPC edits cannot be discarded", async () => {
  await fixture();
  const cloud = {
    id: cloudRecordId, archive_id: cloudArchiveId, user_id: owner.userId,
    note: "云端已有记录", record_time: timestamp, visibility: "private"
  };
  const pending = await dbModule.updateLocalRecordFields("imported-record", {
    note: "不得丢失", location: { label: "需要独立核对的位置", source: "manual" }
  });
  await assert.rejects(() => dbModule.discardVerifiedPendingRecordEdit(
    "imported-record", owner, cloud
  ), /未经核验字段/);
  await dbModule.updateLocalRecordCloudSyncOperation(
    "imported-record", pending.sync.client_operation_id, {
      status: "uploading", cloud_record_id: cloudRecordId
    }
  );
  await dbModule.updateLocalRecordCloudSyncOperation(
    "imported-record", pending.sync.client_operation_id, {
      status: "failed", last_error: "unknown response"
    }
  );
  await assert.rejects(() => dbModule.discardVerifiedPendingRecordEdit(
    "imported-record", owner, cloud
  ));
  const kept = await dbModule.getLocalArchiveDetail("cloud-local-copy", owner);
  assert.equal(kept.records[0].note, "不得丢失");
});

test("W5 P0: SAF-marked mirrors cannot be canceled via IDB path", async () => {
  await fixture();
  const newArchive = await dbModule.createLocalArchive({
    title: "original-saf", category: "system", system_name: "堆肥",
    local_owner_user_id: owner.userId, sync_destination: "pending-cloud",
  });
  const db = await request(indexedDB.open("life-space-local-offline", 6));
  const tx = db.transaction("archives", "readwrite");
  const done = finished(tx);
  const row = await request(tx.objectStore("archives").get(newArchive.id));
  row.saf_local_space_id = "saf-persisted";
  tx.objectStore("archives").put(row);
  await done; db.close();
  await assert.rejects(() => dbModule.cancelNeverUploadedCloudArchive(newArchive.id, owner));
  const saved = await dbModule.getLocalArchiveDetail(newArchive.id, owner);
  assert.equal(saved.archive.saf_local_space_id, "saf-persisted");
});

test("owner edits an unsent project without changing its operation or losing queued records", async () => {
  await fixture();
  const draft = await dbModule.createLocalArchive({ title: "原名", category: "system",
    system_name: "堆肥", local_owner_user_id: owner.userId, sync_destination: "pending-cloud" });
  const record = await dbModule.createLocalRecord({ archive_id: draft.id, note: "观察", image_files: [photo()] });
  await assert.rejects(() => dbModule.updateLocalArchiveFields(draft.id, { title: "其他账号" }, { userId: "other" }));
  await dbModule.updateLocalArchiveFields(draft.id, { title: "新名", migration_visibility: "private", status: "ended" }, owner);
  const detail = await dbModule.getLocalArchiveDetail(draft.id, owner);
  assert.equal(detail.archive.title, "新名");
  assert.equal(detail.archive.status, "ended");
  assert.equal(detail.archive.migration_visibility, "private");
  assert.deepEqual(detail.archive.sync, draft.sync);
  assert.equal(detail.records[0].id, record.id);
  assert.equal(detail.records[0].images.length, 1);
});
