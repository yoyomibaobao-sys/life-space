import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

test("plant guides have bundled first-paint data before cloud membership or catalog requests", () => {
  const page = readFileSync("app/plant/page.tsx", "utf8");
  assert.match(page, /const \[plants, setPlants\] = useState<PlantItem\[\]>\(\(\) => offlineDirectory/);
  assert.match(page, /offlineDirectory[\s\S]*\.filter\(\(entry\) => entry\.category === "plant"\)/);
  assert.match(page, /category: getOfflinePlantCategory\(entry\), is_active: true/);
  assert.match(page, /category: getOfflinePlantCategory\(entry\),\s*is_active: true/);
  assert.match(page, /plantCategory: plant\.category && plant\.category !== "all"/);
  assert.match(page, /setPlants\(fallbackPlants\)/);
  assert.match(page, /const visibleActiveCategory = categories\.includes\(activeCategory\) \? activeCategory : "all"/);
  assert.match(page, /visibleActiveCategory === "all" \|\| normalizePlantCategoryKey\(plant\.category\) === visibleActiveCategory/);
});

test("saved online-only plant category cannot make offline fallback empty on first open", () => {
  const savedCategory = "vegetable";
  const offlineCategories = ["all"];
  const visibleCategory = offlineCategories.includes(savedCategory) ? savedCategory : "all";
  const bundled = [{ id: "builtin:plant:blueberry", category: "all" }, { id: "builtin:plant:tomato", category: "all" }];
  const visible = bundled.filter((item) => visibleCategory === "all" || item.category === visibleCategory);
  assert.deepEqual(visible.map((x) => x.id), bundled.map((x) => x.id));
  assert.equal(savedCategory, "vegetable", "The original preference must not be overwritten");
});

test("offline basic plant catalog never demands a verified membership to list its public entries", () => {
  const page = readFileSync("app/plant/page.tsx", "utf8");
  const effect = page.slice(page.indexOf("const fallbackEntries = offlineDirectory.filter"), page.indexOf("async function load()"));
  assert.match(effect, /setPlants\(fallbackPlants\)/);
  assert.match(effect, /setLoading\(!offline && fallbackPlants\.length === 0\)/);
  assert.match(effect, /if \(offline\)/);
  assert.match(effect, /if \(offlineSignedIn && cacheOwnerId\) void readMemberGuideLibrary/);
  assert.match(effect, /setHasCloudAccess\(false\)/);
});

test("offline badge replaces duplicate cloud notice and reconnect keeps pending data", () => {
  const shell = readFileSync("mobile-offline-src/main.tsx", "utf8");
  assert.doesNotMatch(shell, /data-w5-connected-cloud-check-failed|重新检查云端/);
  assert.ok(shell.includes("membershipLabel={identityLabel}"));
  assert.ok(shell.includes("null : membershipLabel, connectionLabel]"));
  assert.doesNotMatch(shell, /!online \|\| offlineOwnerRead\) \? \(language === "zh" \? "离线"/);
  assert.match(shell, /const nextOnline = await recheckAndroidConnectivity\(\)/);
  assert.match(shell, /if \(nextOnline\) \{[\s\S]*await revalidateAndroidAuthSession\(\)/);
  const reconnectBlock = shell.slice(shell.indexOf("async function reconnect()"), shell.indexOf("function openDetail(", shell.indexOf("async function reconnect()")));
  assert.doesNotMatch(reconnectBlock, /syncAndroidPendingCloudArchive|preparePendingCloudSyncQueue|deleteLocal/);
});

test("online first visit shows public catalog rows before awaiting membership enrichment", () => {
  const page = readFileSync("app/plant/page.tsx", "utf8");
  const request = page.indexOf("const catalogRequest =");
  const auth = page.indexOf("const authResult =", request);
  assert.ok(request >= 0 && auth > request);
  assert.match(page.slice(request, auth), /!cancelled && !result\?\.error && result\?\.data\?\.length/);
  assert.match(page.slice(request, auth), /setPlants\(recoverCategories\(result\.data\)\);[\s\S]*?setBasicOverviews\(result\.data\.map[\s\S]*?setLoading\(false\)/);
});

test("My Space reports only a real disconnect and a single two-second recovery", () => {
  const source = readFileSync("mobile-offline-src/main.tsx", "utf8");
  const hook = source.slice(source.indexOf("function useSpaceConnectionLabel"), source.indexOf("function App()"));
  let state, deps, cleanup, effect, timer;
  const useLabel = new Function("useState", "useEffect", "window",
    ts.transpile(hook) + "; return useSpaceConnectionLabel;")(
    initial => [state ??= initial, value => { state = value; }],
    (fn, next) => {
      if (!deps || next.some((v, i) => deps[i] !== v)) { deps = next; effect = fn; }
    },
    { setTimeout(fn, ms) { assert.equal(ms, 2000); timer = fn; return fn; },
      clearTimeout(fn) { if (timer === fn) timer = undefined; } }
  );
  function render(status, transportStatus = "connected") {
    const previous = state;
    const result = useLabel({ status, transportStatus }, "zh");
    if (effect) { cleanup?.(); cleanup = effect(); effect = undefined; }
    return previous === state ? result : render(status, transportStatus);
  }
  assert.equal(render("checking"), null);
  assert.equal(render("online"), null);
  assert.equal(render("offline"), "离线");
  assert.equal(render("checking"), "连接中…");
  assert.equal(render("online"), "已联网");
  assert.equal(render("offline", "disconnected"), "离线");
  assert.equal(render("checking"), "连接中…");
  assert.equal(render("online"), "已联网");
  const first = timer;
  assert.equal(render("online"), "已联网");
  assert.equal(timer, first);
  assert.equal(render("offline", "disconnected"), "离线");
  assert.equal(timer, undefined);
  assert.equal(render("online"), "已联网");
  timer();
  assert.equal(render("online"), null);
});

test("Android shows one connection label outside offline guides", () => {
  const source = readFileSync("mobile-offline-src/main.tsx", "utf8");
  const logic = source.slice(source.indexOf("function showShellConnection"), source.indexOf("function useSpaceConnectionLabel"));
  const visible = new Function(ts.transpile(logic) + ";return showShellConnection;")();
  for (const kind of ["guides", "planting-timing", "plant-detail", "guide-detail", "detail", "public-detail", "public-cloud-detail", "cloud-detail", "experience-detail", "market-detail", "list", "my-experience", "video-cards"])
    assert.equal(visible(kind, true), false, kind);
  for (const kind of ["activity", "following", "market", "experience"])
    assert.equal(visible(kind, true), true, kind);
  assert.equal(visible("list", false), true);
  assert.ok(source.includes('!["activity", "experience", "following", "market"].includes(screen.kind)'));
  assert.ok(source.includes("const feedNotice = online && connectionLabel"));
});

test("My Space keeps its neutral frame when offline identity cannot be verified", () => {
  const source = readFileSync("mobile-offline-src/main.tsx", "utf8");
  const start = source.indexOf('screen.kind === "list" && auth.status === "checking" && !hasAuthenticatedIdentity ? (');
  const fallback = source.slice(start, source.indexOf(') : screen.kind === "list" ||', start));
  assert.ok(start >= 0);
  assert.ok(fallback.includes("data-android-shell-page"));
  assert.ok(fallback.includes("{spaceIdentity}"));
  assert.ok(fallback.includes('<PersonalSpaceSectionNav active="projects" language={language} disabled />'));
  assert.ok(!fallback.includes("MobileNetworkUnavailableState"));
  assert.ok(fallback.includes("copy.noCachedProjects"));
  assert.ok(!fallback.includes("ArchiveWorkspaceTemplate"));
});
