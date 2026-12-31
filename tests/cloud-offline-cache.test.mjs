import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { localImageBlobForIndexedDb, normalizeLocalImageBlob } from "../lib/local-image-blob.ts";
import ts from "typescript";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("active and ended cloud archives both retain lightweight caches", () => {
  const cache = read("lib/cloud-offline-cache.ts");
  const db = read("lib/local-offline-db.ts");

  assert.match(cache, /archive\.status === "ended"/);
  assert.doesNotMatch(cache, /pruneCloudOfflineCacheForEndedSource/);
  assert.match(cache, /replaceCloudOfflineCache/);
  assert.match(cache, /MAX_CLOUD_CACHE_THUMB_BYTES/);
  assert.doesNotMatch(cache, /downloadMediaStorageObject/);
  assert.doesNotMatch(cache, /cloud_media_url: media\.url/);
  assert.doesNotMatch(cache, /display_url \|\|/);
  assert.match(db, /local_role: "cloud-offline-cache"/);
  assert.match(db, /export function replaceCloudOfflineCache/);
  assert.match(db, /export async function pruneCloudOfflineCacheForEndedSource/);
  assert.match(db, /`cloud_cache_archive_\$\{ownerUserId\}_\$\{cloudArchiveId\}`/);
});

test("cloud cache refresh does not delete local-project or saved-local-copy", () => {
  const db = read("lib/local-offline-db.ts");
  const replace = db.slice(
    db.indexOf("async function replaceCloudOfflineCacheUnlocked"),
    db.indexOf("export async function pruneCloudOfflineCacheForEndedSource")
  );
  const prune = db.slice(
    db.indexOf("export async function pruneCloudOfflineCacheForEndedSource"),
    db.indexOf("export async function createLocalArchiveCycle")
  );

  assert.match(replace, /resolveLocalArchiveRole\(archive\) === "cloud-offline-cache"/);
  assert.match(replace, /archiveStore\.put\(mergedCacheArchive\)/);
  assert.doesNotMatch(replace, /local_role === "local-project"/);
  assert.doesNotMatch(replace, /local_role === "saved-local-copy"/);
  assert.doesNotMatch(replace, /archiveStore\.clear\(/);
  assert.match(prune, /getCloudOfflineCacheByCloudSource/);
  assert.match(db, /resolveLocalArchiveRole\(archive\) !== "cloud-offline-cache"/);
});

test("cloud cache protects project fields and deletion; mapped Owner records use guarded pending edits", () => {
  const db = read("lib/local-offline-db.ts");
  const sliceExport = (name, nextName) => {
    const start = db.indexOf(`export async function ${name}`);
    assert.notEqual(start, -1, `missing ${name}`);
    const end = db.indexOf(`export async function ${nextName}`, start + 1);
    assert.notEqual(end, -1, `missing next ${nextName}`);
    return db.slice(start, end);
  };

  assert.match(db, /云项目离线缓存只读，不能修改。/);
  assert.match(db, /云项目离线缓存只读，不能删除。/);
  assert.match(db, /云端期次离线时只读/);
  assert.match(db, /function isUserLocalArchive/);
  assert.match(db, /function abortIfCloudOfflineCacheWrite/);
  assert.match(db, /filter\(isUserLocalArchive\)/);

  const archiveEdit = sliceExport("updateLocalArchiveFields", "updateLocalArchiveMigrationState");
  assert.match(archiveEdit, /assertWritableCachedCloudArchive\(normalizedArchive, ownerContext, updates\)/);
  const archiveAck = sliceExport("updateLocalArchiveCloudSyncOperation", "persistLocalCloudArchiveMapping");
  assert.match(archiveAck, /assertWritableCachedCloudArchive\(normalizedArchive, ownerContext, undefined, true\)/);
  const rejectWrite = [
    ["updateLocalArchiveMigrationState", "updateLocalArchiveCloudSyncOperation"],
    ["markLocalArchiveForOwner", "createLocalArchive"],
    ["deleteLocalArchive", "mergeLocalOriginBaseSnapshot"],
  ];
  for (const [name, nextName] of rejectWrite) {
    assert.match(
      sliceExport(name, nextName),
      /assertWritableUserArchive|abortIfCloudOfflineCacheWrite/,
      `${name} must reject cloud-offline-cache writes`
    );
  }

  const createRecord = sliceExport("createLocalRecord", "deleteLocalRecord");
  assert.match(createRecord, /queueCloudSyncOperation/);
  assert.match(createRecord, /这个云项目已经结束，不能继续新增离线记录。/);
  assert.match(createRecord, /云端期次离线时只读/);
  assert.doesNotMatch(
    createRecord,
    /assertWritableUserArchive\(normalizedArchive, "云项目离线缓存只读，不能新增记录。"\)/
  );

  const updateRecord = sliceExport("updateLocalRecordFields", "updateLocalRecordSyncMeta");
  assert.match(updateRecord, /assertWritableCachedCloudRecord\(archive, record, ownerContext\)/);
  assert.match(updateRecord, /assertWritableCachedCloudRecord\(normalizedArchive, record, ownerContext\)/);
  assert.match(updateRecord, /operationKind: "update-record"/);

  const deleteRecord = sliceExport("deleteLocalRecord", "deleteLocalArchive");
  assert.match(deleteRecord, /云端已有记录离线时只读，不能删除。/);
  assert.match(deleteRecord, /record\.sync\?\.status !== "pending-cloud-sync"/);

  const skipCache = [
    ["deleteLocalTaxonomyItem", "renameLocalTaxonomyItem"],
    ["renameLocalTaxonomyItem", "updateLocalArchiveFields"],
    ["markUnownedLocalArchivesForOwner", "markLocalArchiveForOwner"],
    ["mergeLocalOriginBaseSnapshot", "mergeLocalOriginImage"],
    ["mergeLocalOriginImage", "finalizeLocalOriginMigration"],
  ];
  for (const [name, nextName] of skipCache) {
    assert.match(
      sliceExport(name, nextName),
      /!isUserLocalArchive|isUserLocalArchive\(|cloud-offline-cache/,
      `${name} must skip cloud-offline-cache rows`
    );
  }

  const replace = db.slice(db.indexOf("async function replaceCloudOfflineCacheUnlocked"), db.indexOf("export async function pruneCloudOfflineCacheForEndedSource"));
  const prune = sliceExport("pruneCloudOfflineCacheForEndedSource", "createLocalArchiveCycle");
  const clear = db.slice(db.indexOf("export async function clearCloudOfflineCachesForOwner"), db.indexOf("async function replaceCloudOfflineCacheUnlocked"));
  assert.doesNotMatch(replace, /abortIfCloudOfflineCacheWrite/);
  assert.doesNotMatch(prune, /abortIfCloudOfflineCacheWrite/);
  assert.doesNotMatch(clear, /abortIfCloudOfflineCacheWrite/);
  assert.match(replace, /archiveStore\.put\(mergedCacheArchive\)/);
});

test("explicit logout clears owner cloud cache and ambient sign-out does not", () => {
  const session = read("lib/cloud-offline-cache-session.ts");
  const owner = read("lib/local-owner-context.ts");
  const sync = read("components/LocalOwnerContextSync.tsx");
  const navbar = read("components/navbar.tsx");
  const profile = read("app/profile/page.tsx");

  assert.match(session, /clearCloudOfflineCachesForOwner/);
  assert.match(session, /clearRememberedLocalOwnerContext\(\)/);
  assert.match(owner, /wasLocalOwnerExplicitlySignedOut/);
  assert.match(owner, /EXPLICIT_LOCAL_SIGN_OUT_KEY/);
  assert.match(navbar, /clearCloudOfflineCacheOnExplicitLogout\(user\)/);
  assert.match(profile, /clearCloudOfflineCacheOnExplicitLogout\(user\)/);
  assert.doesNotMatch(sync, /clearCloudOfflineCachesForOwner/);
  assert.doesNotMatch(sync, /clearCloudOfflineCacheOnExplicitLogout/);
  assert.match(sync, /onAuthStateChange\(\(_event, session\)/);
  assert.match(sync, /remember\(session\?\.user\)/);
  assert.match(sync, /if \(!user\?\.id\) \{ rememberedUserId = ""; return; \}/);
});

test("android webview archive page refreshes caches after cloud list loads", () => {
  const page = read("app/archive/page.tsx");
  const cache = read("lib/cloud-offline-cache.ts");
  const diagnostic = read("lib/local-storage-diagnostic.ts");

  assert.match(page, /isCapacitorAndroid\(\)/);
  assert.match(page, /Capacitor\.getPlatform\(\) === "android"/);
  assert.match(page, /archivesResult\.error/);
  assert.match(page, /void refreshCloudOfflineCaches\(/);
  assert.match(
    page,
    /void refreshCloudOfflineCaches\([\s\S]*?\)\.catch\(\(error\) => \{[\s\S]*?console\.warn\("\[lifespace-cloud-cache\]", error\);/
  );
  assert.match(page, /archivesData \|\| \[\]\) as CloudOfflineCacheArchiveSource\[\]/);
  assert.match(page, /logLifespaceStorageDiagnostic/);
  assert.match(page, /PersonalSpaceMobileIdentity/);
  assert.match(cache, /\[lifespace-cloud-cache\]", "refresh start"/);
  assert.match(cache, /\[lifespace-cloud-cache\]", "refresh done"/);
  assert.match(cache, /if \(!ownerContext\?\.userId\) return;/);
  assert.match(diagnostic, /\[lifespace-storage-diagnostic\]/);
  assert.match(diagnostic, /indexedDB\.databases/);
  assert.match(diagnostic, /transaction\(storeName, "readonly"\)/);
  assert.doesNotMatch(diagnostic, /readwrite/);
  assert.doesNotMatch(cache, /Capacitor\.isNativePlatform\(\)/);
});

test("cloud offline copies stay lightweight and thumbnail-only", () => {
  const cache = read("lib/cloud-offline-cache.ts");

  assert.match(cache, /media\.display_thumb_url \|\| media\.thumb_url/);
  assert.doesNotMatch(cache, /display_url \|\|/);
  assert.doesNotMatch(cache, /downloadMediaStorageObject/);
  assert.match(cache, /archive\.status === "ended"/);
  assert.doesNotMatch(cache, /pruneCloudOfflineCacheForEndedSource/);
  assert.match(cache, /archive\.last_record_time \|\| archive\.created_at/);
  assert.match(cache, /JSON\.stringify\(archive\.planting_region \|\| null\)/);
  assert.doesNotMatch(cache, /archive\.updated_at \|\| ""/);
});

test("cloud offline copies are distinct from local projects and preserve pending work", () => {
  const db = read("lib/local-offline-db.ts");

  assert.match(db, /"cloud-offline-cache"/);
  assert.match(db, /function isUserLocalArchive/);
  assert.match(db, /resolveLocalArchiveRole\(archive\) !== "cloud-offline-cache"/);
  assert.match(db, /status: "pending-cloud-sync"/);
  assert.match(db, /record\.sync\?\.status !== "pending-cloud-sync"/);
  assert.match(db, /const hasPending = pendingRecords\.length > 0 \|\| pendingImages\.length > 0/);
  assert.match(db, /云端已有记录离线时只读/);
  assert.match(db, /云端期次离线时只读/);
});

test("pending cloud records upload by explicit action and retain originals until cache replacement", () => {
  const sync = read("lib/local-to-cloud-sync.ts");
  const page = read("app/archive/page.tsx");
  const offline = read("mobile-offline-src/main.tsx");
  const db = read("lib/local-offline-db.ts");
  const pendingRail = read("components/mobile/PendingUploadRail.tsx");

  assert.match(sync, /export async function uploadPendingCloudOfflineRecords/);
  assert.match(sync, /record\.sync\?\.status === "pending-cloud-sync"/);
  assert.match(sync, /原云端项目已不存在/);
  assert.match(sync, /原云端项目已结束/);
  assert.match(offline, /syncAndroidAllPendingCloudArchives\(\{\s*ownerContext: authenticatedOwnerContext,\s*onProgress:/);
  assert.match(offline, /if \(!authenticatedOwnerContext \|\| !cloudUserId\) \{ openCloudLogin\("list-cloud"\); return; \}/);
  assert.match(offline, /onUpload=\{online && authenticatedOwnerContext \? \(\) => void uploadPendingProject\(item\) : undefined\}/);
  assert.match(pendingRail, /onClick=\{event=>\{event\.stopPropagation\(\);onUpload\(\);\}\}/);
  assert.match(offline, /onUpload=\{\(\) => void uploadAllPending\(\)\}/);
  assert.match(db, /stripSyncedCloudOfflineCacheRows/);
  assert.match(db, /keepUserCreated/);
  assert.match(page, /const update = \(\) => setW5Online\(navigator\.onLine\)/);
  assert.doesNotMatch(page, /addEventListener\(["\x27]online["\x27],\s*\(\) =>\s*(?:sync|upload)/);
  assert.doesNotMatch(sync, /addEventListener\(["']online["']/);
  assert.match(offline, /pendingUpload/);
});

test("successful cloud upload replaces synced originals with offline cache rows and retains failures", async () => {
  const db = read("lib/local-offline-db.ts");
  const cache = read("lib/cloud-offline-cache.ts");
  const pending = read("lib/pending-cloud-sync.ts");
  const syncStart = pending.indexOf("async function syncPendingCloudArchiveUnlocked");
  const syncEnd = pending.indexOf("export async function syncAllPendingCloudArchives", syncStart);
  const syncBlock = pending.slice(syncStart, syncEnd);
  const refreshAt = syncBlock.indexOf("await refreshCloudOfflineCacheForArchive");
  const promptAt = syncBlock.lastIndexOf("await clearPendingCloudSyncPromptIfComplete");
  assert.ok(refreshAt > syncBlock.indexOf("for (const record of (refreshed?.records || [])"));
  assert.ok(refreshAt > 0 && refreshAt < promptAt);
  assert.match(syncBlock, /recordCount > 0 \|\| imageCount > 0 \|\| hasSyncedLocalOriginals/);
  assert.match(syncBlock, /原始记录和照片已保留/);
  assert.match(pending, /import \{ refreshCloudOfflineCacheForArchive \} from "@\/lib\/cloud-offline-cache"/);
  assert.match(cache, /options\.requireCompleteMedia && images\.length < media\.length/);

  const ast = ts.createSourceFile(
    "local-offline-db.ts", db, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS
  );
  let replaceFunction = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) &&
        node.name?.text === "replaceCloudOfflineCacheUnlocked") {
      replaceFunction = node.getText(ast);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(replaceFunction, "atomic cloud-cache replacement function exists");
  const compiled = ts.transpileModule(
    replaceFunction + "\nglobalThis.__replaceCloudOfflineCacheUnlocked = replaceCloudOfflineCacheUnlocked;",
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
  ).outputText;

  const state = {
    archives: [{
      id: "cache-1",
      local_role: "cloud-offline-cache",
      local_owner_user_id: "owner-1",
      source_cloud_archive_id: "cloud-archive-1",
      source_cloud_cache_revision: "old-revision",
      status: "active",
      updated_at: "2026-11-30T08:00:00.000Z",
      cycles: [],
      sync: { status: "synced", pending_fields: [] },
    }],
    records: [
      {
        id: "local-uploaded-record",
        archive_id: "cache-1",
        note: "local original note",
        record_time: "2026-11-30T07:00:00.000Z",
        created_at: "2026-11-30T07:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
        sync: { status: "synced", cloud_archive_id: "cloud-archive-1", cloud_record_id: "cloud-record-1", pending_fields: [] },
      },
      {
        id: "local-failed-record",
        archive_id: "cache-1",
        note: "failed original note",
        record_time: "2026-11-30T07:30:00.000Z",
        created_at: "2026-11-30T07:30:00.000Z",
        updated_at: "2026-12-01T00:01:00.000Z",
        sync: { status: "failed", cloud_record_id: "cloud-record-2", pending_fields: [] },
      },
    ],
    images: [
      {
        id: "local-uploaded-image",
        archive_id: "cache-1",
        record_id: "local-uploaded-record",
        blob: new Blob([new Uint8Array(100)], { type: "image/jpeg" }),
        mime_type: "image/jpeg",
        name: "original-uploaded.jpg",
        sort_order: 0,
        sync: { status: "synced", cloud_archive_id: "cloud-archive-1", cloud_record_id: "cloud-record-1", cloud_media_id: "cloud-media-1", pending_fields: [] },
      },
      {
        id: "local-failed-image",
        archive_id: "cache-1",
        record_id: "local-failed-record",
        blob: new Blob([new Uint8Array(120)], { type: "image/jpeg" }),
        mime_type: "image/jpeg",
        name: "original-failed.jpg",
        sort_order: 0,
        sync: { status: "failed", cloud_record_id: "cloud-record-2", pending_fields: [] },
      },
    ],
  };
  const storeFor = (name) => ({
    delete: (id) => {
      state[name] = state[name].filter((row) => row.id !== id);
      return Promise.resolve();
    },
    put: (row) => {
      const index = state[name].findIndex((item) => item.id === row.id);
      if (index >= 0) state[name][index] = row;
      else state[name].push(row);
      return Promise.resolve(row);
    },
  });
  const fakeDb = {
    transaction: () => ({
      objectStore: (name) => storeFor(name),
    }),
    close: () => {},
  };
  const realm = {
    getOwnerUserId: (context) => context?.userId || null,
    ensureCloudSafReadable: async () => false,
    localImageBlobForIndexedDb,
    getAllRows: async (name) => state[name].map((row) => name === "images"
      ? { ...row, blob: normalizeLocalImageBlob(row.blob, "image/jpeg") } : { ...row }),
    normalizeLocalArchive: (archive) => archive,
    resolveLocalArchiveRole: (archive) => archive.local_role,
    isLocalArchiveVisibleToOwner: (archive, context) => archive.local_owner_user_id === context.userId,
    normalizeOptionalText: (value) => typeof value === "string" && value.trim() ? value.trim() : null,
    normalizeLocalArchiveCategory: (value) => value,
    normalizePlantingRegion: (value) => value,
    normalizePlantingRegionForWrite: (value) => value,
    normalizeLocalSyncMeta: (value) => value || { status: "local-only", pending_fields: [] },
    localSyncMeta: (value) => ({ pending_fields: [], ...value }),
    isPendingCloudSyncStatus: (status) => ["pending-cloud-sync", "uploading", "failed"].includes(status),
    nowIso: () => "2026-12-01T00:02:00.000Z",
    openLocalDb: async () => fakeDb,
    transactionDone: () => Promise.resolve(),
    requestToPromise: (request) => Promise.resolve(request),
    ARCHIVE_STORE: "archives",
    RECORD_STORE: "records",
    IMAGE_STORE: "images",
    commitCloudSaf: async () => null,
    createCloudSafMaterialization: async () => false,
    Error,
    Set,
    Map,
    Promise,
    Object,
    Array,
  };
  vm.runInNewContext(compiled, realm);
  const input = {
    cloud_archive_id: "cloud-archive-1",
    owner_context: { userId: "owner-1", email: null },
    title: "Garden",
    category: "plant",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:01:00.000Z",
    is_public: false,
    status: "active",
    cache_revision: "new-revision",
    cycles: [],
    records: [{
      id: "cloud-record-1",
      cycle_id: null,
      note: "cloud confirmed note",
      record_time: "2026-11-30T07:00:00.000Z",
      created_at: "2026-11-30T07:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
      visibility: "private",
      status_tag: null,
      behavior_tags: [],
    }],
    images: [{
      id: "cloud-media-1",
      record_id: "cloud-record-1",
      blob: new Blob([new Uint8Array(12)], { type: "image/jpeg" }),
      mime_type: "image/jpeg",
      name: "cloud-thumb.jpg",
      sort_order: 0,
      created_at: "2026-12-01T00:01:00.000Z",
    }],
  };

  // A complete-looking response is still insufficient unless all uploaded
  // original records and photos have a matching cloud identity.
  const before = JSON.stringify(state);
  for (const invalid of [
    { ...input, records: [], images: [] },
    { ...input, images: [] },
    { ...input, images: [{ ...input.images[0], id: "other-media" }] },
    { ...input, images: [{ ...input.images[0], record_id: "other-record" }] },
    { ...input, images: [{ ...input.images[0], blob: { size: 0 } }] },
    { ...input, records: [...input.records, ...input.records] },
    { ...input, images: [...input.images, ...input.images] },
  ]) {
    await assert.rejects(realm.__replaceCloudOfflineCacheUnlocked(invalid), /未逐一核对/);
    assert.equal(JSON.stringify(state), before, "all originals must survive failed verification");
  }
  const uploadedImage = state.images[0];
  const ownerMapping = uploadedImage.sync.cloud_archive_id;
  uploadedImage.sync.cloud_archive_id = "other-archive";
  await assert.rejects(realm.__replaceCloudOfflineCacheUnlocked(input), /未逐一核对/);
  assert.equal(state.images[0].id, "local-uploaded-image");
  uploadedImage.sync.cloud_archive_id = ownerMapping;

  // A cloud row cannot acknowledge two different original local rows.
  state.records.push({ ...state.records[0], id: "duplicate-local-record" });
  await assert.rejects(realm.__replaceCloudOfflineCacheUnlocked(input), /未逐一核对/);
  assert.ok(state.records.some((row) => row.id === "duplicate-local-record"));
  state.records.pop();
  state.images.push({ ...state.images[0], id: "duplicate-local-image" });
  await assert.rejects(realm.__replaceCloudOfflineCacheUnlocked(input), /未逐一核对/);
  assert.ok(state.images.some((row) => row.id === "duplicate-local-image"));
  state.images.pop();

  // A record with an unresolved photo must keep the record and all its
  // original images, even when the server snapshot lacks the record.
  state.images.push({
    ...state.images[0], id: "still-pending-image",
    sync: { status: "pending-cloud-sync", pending_fields: [] },
  });
  await realm.__replaceCloudOfflineCacheUnlocked({ ...input, records: [], images: [] });
  assert.ok(state.records.some((row) => row.id === "local-uploaded-record"));
  assert.ok(state.images.some((row) => row.id === "local-uploaded-image"));
  assert.ok(state.images.some((row) => row.id === "still-pending-image"));
  state.images = state.images.filter((row) => row.id !== "still-pending-image");

  const result = await realm.__replaceCloudOfflineCacheUnlocked(input);

  assert.equal(result.id, "cache-1");
  assert.equal(state.records.some((row) => row.id === "local-uploaded-record"), false);
  assert.equal(state.images.some((row) => row.id === "local-uploaded-image"), false);
  assert.equal(state.records.find((row) => row.id === "cloud_cache_record_cloud-record-1").note, "cloud confirmed note");
  assert.equal(state.images.some((row) => row.id === "cloud_cache_media_cloud-media-1"), true);
  assert.equal(state.records.find((row) => row.id === "local-failed-record").note, "failed original note");
  assert.equal(state.images.some((row) => row.id === "local-failed-image"), true);
});

test("cache refresh retries newer synced local copies and refuses incomplete thumbnails before replacement", async () => {
  const cache = read("lib/cloud-offline-cache.ts");
  const pending = read("lib/pending-cloud-sync.ts");
  const ast = ts.createSourceFile(
    "cloud-offline-cache.ts", cache, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS
  );
  let refreshFunction = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) &&
        node.name?.text === "refreshOneCloudOfflineCache") {
      refreshFunction = node.getText(ast);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(refreshFunction, "single-project cache refresh exists");
  const compiled = ts.transpileModule(
    refreshFunction + "\nglobalThis.__refreshOneCloudOfflineCache = refreshOneCloudOfflineCache;",
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
  ).outputText;

  let thumbnail = null;
  const replacements = [];
  const realm = {
    cacheRevision: () => "same-revision",
    getCloudOfflineCacheByCloudSource: async () => ({
      id: "cache-1",
      status: "active",
      source_cloud_cache_revision: "same-revision",
      updated_at: "2026-12-01T00:00:00.000Z",
    }),
    getLocalArchiveDetail: async () => ({
      records: [{
        id: "cloud_cache_record_cloud-record-1",
        updated_at: "2026-12-01T00:01:00.000Z",
        sync: { status: "synced", cloud_record_id: "cloud-record-1" },
        images: [],
      }],
    }),
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    },
    readCloudRecords: async () => [{
      id: "cloud-record-1",
      cycle_id: null,
      note: "cloud note",
      record_time: "2026-11-30T07:00:00.000Z",
      created_at: "2026-11-30T07:00:00.000Z",
      visibility: "private",
      status_tag: null,
      record_tags: [],
    }],
    readCloudMedia: async () => [{
      id: "cloud-media-1",
      record_id: "cloud-record-1",
      type: "image",
      sort_order: 0,
    }],
    downloadThumbnail: async () => thumbnail,
    replaceCloudOfflineCache: async (input) => {
      replacements.push(input);
      return { id: "cache-1" };
    },
    Promise,
    Set,
    Map,
    Date,
    Error,
    Boolean,
    Number,
    String,
    Array,
    Object,
  };
  vm.runInNewContext(compiled, realm);
  const archive = {
    id: "cloud-archive-1",
    title: "Garden",
    category: "plant",
    status: "active",
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:01:00.000Z",
    is_public: false,
  };
  await assert.rejects(
    realm.__refreshOneCloudOfflineCache(archive, { userId: "owner-1" }, [], {
      requireCompleteMedia: true,
    }),
    /原始本地照片保持保留/
  );
  assert.equal(replacements.length, 0);

  thumbnail = {
    id: "cloud-media-1",
    record_id: "cloud-record-1",
    blob: { size: 12, type: "image/jpeg" },
    mime_type: "image/jpeg",
    name: "cloud-thumb.jpg",
    sort_order: 0,
  };
  await realm.__refreshOneCloudOfflineCache(archive, { userId: "owner-1" }, [], {
    requireCompleteMedia: true,
  });
  assert.equal(replacements.length, 1);
  assert.equal(replacements[0].records[0].id, "cloud-record-1");
  assert.equal(replacements[0].images[0].id, "cloud-media-1");
  assert.match(pending, /await refreshCloudOfflineCacheForArchive/);
});

test("offline shell separates true local projects from cloud offline copies", () => {
  const offline = read("mobile-offline-src/main.tsx");
  const adapters = read("lib/local-archive-detail-adapters.ts");
  const deviceDetail = read("components/archive-ui/DeviceOwnedProjectDetail.tsx");

  const view = read("components/archive-ui/localArchiveProjectView.ts");

  assert.match(offline, /listVisibleCloudOfflineArchiveSummaries/);
  assert.match(offline, /type ShellSourceFilter = "all" \| "cloud" \| "local"/);
  assert.match(offline, /activeFilteredCloudCaches[\s\S]*endedFilteredCloudCaches/);
  assert.match(offline, /cloudListWithDrafts\(filteredCloudCaches, renderCloudCacheCard\)/);
  assert.match(offline, /activeFilteredCloudArchives[\s\S]*endedFilteredCloudArchives/);
  assert.match(offline, /cloudListWithDrafts\(filteredCloudArchives, renderCloudProjectCard\)/);
  assert.match(offline, /liveCloudWorkspace \? \(/);
  assert.match(offline, /const cloudSourceCount = workspace\.counts\.cloud/);
  assert.match(offline, /count: workspace\.counts\.all/);
  assert.match(view, /cloud_cache_copy/);
  assert.match(offline, /cloudCacheReadOnly/);
  assert.match(adapters, /isPendingCloudSyncStatus\(record\.sync\?\.status\)/);
  assert.match(deviceDetail, /canEditLocalArchiveRecord\(archive, source, ownerContext\)/);
  assert.match(deviceDetail, /mode=\{editable && !pending \? "owner" : "viewer"\}/);
});
