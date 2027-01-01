import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { buildAndroidCloudWorkspace } from "../lib/android-cloud-workspace.ts";

const owner = { userId: "owner-a" };
const snapshot = { ...owner, snapshotOnly: true };
const when = "2026-12-12T01:02:03.000Z";
const project = id => ({ id, user_id: owner.userId, title: id, status: "active",
  category: "other", created_at: when, sub_tag_id: "first", group_tag_id: "second" });

// Only replace the network boundary. Run the cache writer, snapshot reader,
// workspace projection and pending record queue against the same IndexedDB.
async function openApp() {
  const result = await build({
    stdin: { contents: `
      export * from "./lib/cloud-offline-cache.ts";
      export * from "./lib/local-offline-db.ts";
      export * from "./lib/confirmed-cloud-catalog.ts";
    `, resolveDir: process.cwd() },
    write: false, bundle: true, format: "esm", platform: "node",
    plugins: [{ name: "isolated-cloud", setup(api) {
      api.onResolve({ filter: /^@\/lib\/(supabase|media-urls)$/ }, args => ({ path: args.path, namespace: "stub" }));
      api.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: `
        export const supabase = { from: table => globalThis.testCloud(table) };
        export const attachMediaDisplayUrls = async (_, rows) => rows;
      ` }));
    } }],
  });
  return import("data:text/javascript;base64," +
    Buffer.from(result.outputFiles[0].contents).toString("base64") + "#" + crypto.randomUUID());
}

function setup({ failGroups = false } = {}) {
  globalThis.indexedDB = new IDBFactory();
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
  globalThis.window = { indexedDB, localStorage, location: new URL("https://localhost/") };
  globalThis.testCloud = table => {
    let archive;
    return {
      select() { return this; }, order() { return this; }, range() { return this; }, in() { return this; },
      eq(key, value) { if (key === "archive_id") archive = value; return this; },
      then(ok, fail) {
        const data = table === "records" ? [{ id: "record-" + archive, archive_id: archive,
          note: "旧记录", record_time: when, visibility: "private" }] : [];
        return Promise.resolve({ data, error: failGroups && table === "group_tags" ? new Error("groups unavailable") : null }).then(ok, fail);
      },
    };
  };
}

async function cards(app) {
  const caches = await app.listVisibleCloudOfflineArchiveSummaries(snapshot);
  return buildAndroidCloudWorkspace({ local: [], caches, live: [], preferLive: false,
    confirmedCloudIds: app.readConfirmedCloudArchiveIds(owner.userId),
    pending: await app.listPendingCloudSyncSummaries(snapshot) });
}

test("Other projects survive a failed group lookup, cold start, offline edit and reconnect", async () => {
  setup({ failGroups: true });
  const writer = await openApp();
  const rows = [project("A")];
  assert.ok(writer.rememberConfirmedCloudCatalog(owner.userId, rows, 1));
  await writer.refreshCloudOfflineCaches(rows, owner);
  const online = globalThis.testCloud;
  globalThis.testCloud = () => { throw Error("offline"); };
  const reader = await openApp();
  const view = await cards(reader);
  assert.deepEqual(view.normalCache.map(row => row.category), ["other"]);
  const [cached] = view.normalCache;
  assert.equal(cached.source_cloud_group_tag_id, "second");
  assert.equal((await reader.getLocalArchiveDetail(cached.id, snapshot)).records[0].note, "旧记录");
  assert.equal(await reader.getLocalArchiveDetail(cached.id, { userId: "owner-b", snapshotOnly: true }), null);
  const created = await reader.createLocalRecord({ archive_id: cached.id, note: "离线记录",
    visibility: "private", record_time: when, image_files: [new File(["photo"], "a.jpg", { type: "image/jpeg" })] });
  const restarted = await openApp();
  assert.equal((await cards(restarted)).pendingCounts.record, 1);
  globalThis.testCloud = online;
  await restarted.refreshCloudOfflineCaches(rows, owner);
  const after = await cards(restarted);
  assert.equal(after.normalCache.length, 1);
  assert.equal(after.pendingCounts.record, 1);
  const saved = (await restarted.getLocalArchiveDetail(cached.id, snapshot)).records.find(r => r.id === created.id);
  assert.equal(saved.record_time, when);
  assert.equal(saved.source_cloud_visibility, "private");
  assert.deepEqual(new Uint8Array(await saved.images[0].blob.arrayBuffer()), new TextEncoder().encode("photo"));
});

test("Android storage rejecting native Blobs retains both cached and pending photos after restart", async t => {
  setup();
  const app = await openApp();
  const original = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, "put", function (value, ...args) {
    if (value?.blob instanceof Blob) throw new Error("Failed to write blobs (IOError)");
    return original.call(this, value, ...args);
  });
  const row = project("photos");
  const input = {
    owner_context: owner, cloud_archive_id: row.id, title: row.title, category: row.category, cycles: [],
    records: [{ id: "photo-record", note: "原记录", record_time: when, visibility: "private" }],
    images: [{ id: "thumb", record_id: "photo-record", name: "thumb.gif", mime_type: "image/gif",
      sort_order: 0, blob: new Blob(["cached"], { type: "image/gif" }) }],
  };
  const first = await app.replaceCloudOfflineCache(input);
  const next = await app.createLocalRecord({ archive_id: first.id, note: "新记录",
    record_time: "2026-12-13T01:02:03.000Z", visibility: "private",
    image_files: [new File(["pending"], "new.gif", { type: "image/gif" })] });
  await app.replaceCloudOfflineCache(input);
  const read = await openApp();
  const view = await cards(read);
  assert.equal(view.normalCache.length, 1);
  assert.equal(view.pendingCounts.record, 1);
  assert.equal(await view.normalCache[0].cover_image.blob.text(), "pending");
  const detail = await read.getLocalArchiveDetail(first.id, snapshot);
  assert.equal(detail.records[0].id, next.id);
  assert.deepEqual(await Promise.all(detail.records.map(record => record.images[0].blob.text())), ["pending", "cached"]);
});

test("a queued refresh stops after the owner signs out", async () => {
  setup();
  const app = await openApp();
  let signedIn = true;
  const refresh = app.refreshCloudOfflineCaches([project("A")], owner, () => signedIn);
  signedIn = false;
  await refresh;
  assert.deepEqual((await cards(app)).normalCache, []);
});

test("an overlapping refresh cannot silently drop newly listed projects", async () => {
  setup();
  const app = await openApp();
  const a = project("A"), b = project("B");
  await Promise.all([app.refreshCloudOfflineCaches([a], owner), app.refreshCloudOfflineCaches([b], owner)]);
  assert.deepEqual((await cards(app)).normalCache.map(row => row.title).sort(), ["A", "B"]);
});

test("confirmed text edits survive restart, reuse only matching thumbnails and drop removed images", async t => {
  setup();
  const app = await openApp();
  const row = project("edits");
  const original = globalThis.testCloud;
  let note = "原正文", path = "one", downloads = 0;
  t.mock.method(globalThis, "fetch", async () => {
    downloads++;
    return new Response(new Blob([path], { type: "image/jpeg" }));
  });
  globalThis.testCloud = table => {
    if (table === "archives") return {
      select(){return this}, eq(){return this}, is(){return this},
      maybeSingle:async()=>({data:row,error:null}),
    };
    if (table !== "media" && table !== "records") return original(table);
    const query = original(table);
    query.then = (ok, fail) => Promise.resolve({
      data:table==="records" ? [{id:"entry", archive_id:row.id, record_time:when, note}]
        : path ? [{id:"photo", record_id:"entry", storage_path:path, thumb_path:"thumb-"+path,
                    display_thumb_url:"https://test.invalid/"+path}] : [],
      error:null,
    }).then(ok,fail);
    return query;
  };
  const sync = () => app.refreshCloudOfflineCacheForArchive(row.id,owner);
  await sync();
  note = "新正文";
  await sync();
  const reader = await openApp();
  const copy = await reader.getCloudOfflineCacheByCloudSource(row.id,snapshot);
  const read = async () => (await reader.getLocalArchiveDetail(copy.id,snapshot)).records[0];
  assert.equal((await read()).note,note);
  assert.equal(downloads,1);
  path = "two";
  await sync();
  assert.equal(downloads,2);
  assert.equal(await (await read()).images[0].blob.text(),"two");
  path = "";
  await sync();
  assert.equal((await read()).images.length,0);
  assert.equal(downloads,2);
});
