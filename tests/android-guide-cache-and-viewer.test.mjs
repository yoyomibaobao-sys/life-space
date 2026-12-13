import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");

test("entering a page joins slow startup work and only consumes the completed result once", async () => {
  const bundle = await build({
    entryPoints: [path.join(root, "lib/android-first-screen.ts")], bundle: true,
    platform: "node", format: "esm", write: false,
    plugins: [{name: "session", setup(b) {
      b.onResolve({filter: /^\.\/android-auth-state$/}, () => ({path: "auth", namespace: "mock"}));
      b.onLoad({filter: /.*/, namespace: "mock"}, () => ({contents: "export const getAndroidAuthSnapshot = () => ({}); export const resolveAndroidReadOwner = () => null"}));
    }}],
  });
  const {requestList} = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
  let calls = 0;
  let finish;
  const load = () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  const now = Date.now;
  try {
    const start = now();
    const preload = requestList("slow", load, true);
    await Promise.resolve();
    Date.now = () => start + 600_000;
    const opened = requestList("slow", load);
    assert.equal(opened, preload);
    finish(7);
    assert.equal(await opened, 7);
    assert.equal(calls, 1);
    assert.equal(await requestList("slow", async () => 8), 8);
  } finally { Date.now = now; }
});

test("unchanged guide data cannot retrigger the Android directory reload loop", async () => {
  const bundle = await build({
    entryPoints: [path.join(root, "lib/offline-guide-directory.ts")],
    absWorkingDir: root,
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    alias: { "@": root },
  });
  const module = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
  const values = new Map();
  const events = [];
  const previousStorage = globalThis.localStorage;
  const previousWindow = globalThis.window;
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  globalThis.window = { dispatchEvent: (event) => events.push(event.type) };
  try {
    const guide = { id: "guide-1", category: "other", source: "public_guide", label: "果酱", overviewZh: "果实与糖的概要" };
    module.rememberGuideDirectory([guide]);
    module.rememberGuideDirectory([guide]);
    assert.deepEqual(events, ["lifespace-guide-directory-updated"]);
    module.rememberGuideDirectory([{ ...guide, overviewZh: "更新后的概要" }]);
    assert.equal(events.length, 2);
    assert.equal(module.findOfflineGuideEntry(module.loadOfflineGuideDirectory(), "guide-1")?.overviewZh, "更新后的概要");
  } finally {
    globalThis.localStorage = previousStorage;
    globalThis.window = previousWindow;
  }
});

test("standalone guide directory uses a stable fallback dependency", async () => {
  const source = await readFile(path.join(root, "app/plant/page.tsx"), "utf8");
  assert.match(source, /const EMPTY_OFFLINE_GUIDE_DIRECTORY: OfflineGuideDirectoryEntry\[\] = \[\]/);
  assert.match(source, /offlineDirectory = EMPTY_OFFLINE_GUIDE_DIRECTORY/);
  assert.doesNotMatch(source, /offlineDirectory = \[\]/);
});

test("paid tier detection and authenticated online guide rendering remain independent", async () => {
  const bundle = await build({ entryPoints: [path.join(root, "lib/membership.ts")], absWorkingDir: root,
    bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root } });
  const { hasActivePlus } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
  assert.equal(hasActivePlus(null), false);
  assert.equal(hasActivePlus({ status: "expired", can_create_content: true }), false);
  assert.equal(hasActivePlus({ plan: "trial", status: "trialing", can_create_content: false }), false);
  assert.equal(hasActivePlus({ plan: "basic", status: "active", can_create_content: false }), false);
  assert.equal(hasActivePlus({ plan: "basic", status: "active", can_create_content: true, paid_until: "2050-01-01T00:00:00Z" }), true);

  const [index, plant, guide] = await Promise.all([
    readFile(path.join(root, "app/plant/page.tsx"), "utf8"),
    readFile(path.join(root, "app/plant/[id]/page.tsx"), "utf8"),
    readFile(path.join(root, "components/plant-detail/GuideDetailView.tsx"), "utf8"),
  ]);
  assert.doesNotMatch(index, /t\.plant\.visitor_notice|t\.plant\.register_for_summary/);
  assert.doesNotMatch(index + plant, /loadPlantCoreParametersCompat\(/);
  assert.match(plant, /\{basicOverview \? \(/);
  assert.match(guide, /const canReadFull = Boolean\(entry\) && hasCloudAccess && \(!offline \|\| Boolean\(cacheOwnerId && userId === cacheOwnerId\)\)/);
  assert.match(guide, /\{canReadFull && content\.parameters\.length > 0/);
});

test("public viewer uses the shared record card lightbox without owner controls", async () => {
  const source = await readFile(path.join(root, "components/archive-ui/ReadonlyPublicProjectDetail.tsx"), "utf8");
  assert.match(source, /<ArchiveRecordCard[\s\S]*?mode="viewer"[\s\S]*?onOpenLightbox=/);
  assert.match(source, /lightbox=\{lightbox \?/);
  assert.doesNotMatch(source, /<img key=\{image\.id\}/);
});

test("offline plants retain their real public catalog categories, including legacy rows", async () => {
  const bundle = await build({
    entryPoints: [path.join(root, "lib/offline-guide-directory.ts")],
    absWorkingDir: root, bundle: true, platform: "node", format: "esm", write: false, alias: { "@": root },
  });
  const module = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
  const values = new Map();
  const previousStorage = globalThis.localStorage;
  const previousWindow = globalThis.window;
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value), removeItem: key => values.delete(key) };
  globalThis.window = { dispatchEvent: () => {} };
  try {
    values.set("lifespace:guide-directory:v3", JSON.stringify([
      {id:"old-tomato", label:"番茄", source:"plant_species", category:"plant"},
      {id:"old-blueberry", label:"蓝莓", source:"plant_species", category:"plant"},
      {id:"old-succulent", label:"生石花", source:"plant_species", category:"plant"},
    ]));
    let directory = module.loadOfflineGuideDirectory();
    const categoryOf = label => module.getOfflinePlantCategory(directory.find(row => row.label === label));
    assert.equal(categoryOf("番茄"), "vegetable");
    assert.equal(categoryOf("蓝莓"), "fruit");
    assert.equal(categoryOf("玉米"), "field_crop");
    assert.equal(categoryOf("一品红"), "houseplant");
    assert.equal(categoryOf("月季"), "flower");
    assert.equal(categoryOf("罗勒"), "herb");
    assert.equal(module.getOfflinePlantCategory({ label:"未知植物", category:"plant", source:"builtin" }), undefined);
    const newRow = {id:"new-plant", label:"新增测试植物", source:"plant_species", category:"plant", plantCategory:"succulent"};
    module.rememberGuideDirectory([newRow]);
    module.rememberGuideDirectory([{ ...newRow, plantCategory:"all" }]);
    directory = module.loadOfflineGuideDirectory();
    assert.equal(categoryOf("新增测试植物"), "succulent");
    assert.equal(module.getOfflinePlantCategory({label:"番茄", category:"plant", source:"plant_species", plantCategory:"fruit"}), "fruit", "Live catalog data takes precedence over snapshot");
  } finally { globalThis.localStorage = previousStorage; globalThis.window = previousWindow; }
});
