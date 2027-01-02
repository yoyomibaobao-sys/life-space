import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { retireBundledLegacyServiceWorkers } from "../lib/android-service-worker.ts";
import { androidNextApiInventory } from "../lib/android-api-inventory.ts";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const productionSupabase = "https://eidltoikfpnrzxruvawf.supabase.co";
const qaSupabase = "https://mablwxlipcgbmbnfdbkc.supabase.co";
const sessionToken = (url) =>
  `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ iss: `${url}/auth/v1` })).toString("base64url")}.test-signature`;

async function loadModule(entry, stubs = {}, define = {}) {
  const output = path.join(root, `.android-contract-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, platform: "node", format: "esm", outfile: output, define,
    plugins: [{ name: "contract-stubs", setup(ctx) {
      ctx.onResolve({ filter: /^@\// }, (args) => Object.hasOwn(stubs, args.path)
        ? { path: args.path, namespace: "contract" }
        : { path: path.join(root, args.path.slice(2)) });
      ctx.onResolve({ filter: /^(server-only|@supabase\/supabase-js)$/ }, (args) =>
        Object.hasOwn(stubs, args.path) ? { path: args.path, namespace: "contract" } : undefined);
      ctx.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: "@capacitor/core", namespace: "contract" }));
      ctx.onLoad({ filter: /.*/, namespace: "contract" }, (args) => ({
        contents: stubs[args.path] ?? "export const Capacitor = { isNativePlatform: () => true }; export const CapacitorHttp = { request: () => { throw Error('native request not injected') } };",
        loader: "js",
      }));
    } }],
  });
  fs.writeFileSync(output, result.outputFiles[0].contents);
  try { return await import(pathToFileURL(output).href); }
  finally { fs.rmSync(output, { force: true }); }
}

test("website and Android controllers share a live timeline loader with media and owner records", async () => {
  const source = read("app/archive/[id]/page.tsx");
  assert.match(source, /loadCloudArchiveTimeline\(archiveData\.id, isOwnerView\)/);
  const calls = [];
  const rows = {
    archives: [{ id: "cloud-1", user_id: "owner-1", title: "Cloud", category: "plant", is_public: false }],
    archive_cycles: [{ id: "cycle-1", archive_id: "cloud-1", cycle_no: 1, status: "active" }],
    records: [{ id: "record-1", archive_id: "cloud-1", record_time: "2026-01-01", note: "hello", record_tags: [
      { tag: "water", tag_type: "behavior", source: "user", is_active: true },
      { tag: "old", tag_type: "behavior", source: "user", is_active: false },
    ] }],
    media: [{ id: "photo-1", record_id: "record-1", storage_path: "owner-1/photo-1" }],
    public_profiles: [{ username: "Garden" }],
    sub_tags: [{ id: "sub-1", category: "plant", name: "Herbs" }],
    group_tags: [{ id: "group-1", sub_tag_id: "sub-1", name: "Bed" }],
  };
  const db = { from(table) {
    const query = {
      select() { calls.push(table); return this; }, eq() { return this; }, is() { return this; }, in() { return this; },
      order() { return this; }, maybeSingle() { return Promise.resolve({ data: rows[table]?.[0] || null, error: null }); },
      then(resolve, reject) { return Promise.resolve({ data: rows[table] || [], error: null }).then(resolve, reject); },
    };
    return query;
  } };
  const module = await loadModule("lib/cloud-archive-detail.ts", {
    "@/lib/supabase": "export const supabase = {};",
    "@/lib/media-urls": "export const attachMediaDisplayUrls = async (_, rows) => rows; export const resolveMediaDisplayPairs = async (_, sources) => sources.map((source) => ({ display_url: source.url || null, display_thumb_url: source.thumb_path || null }));",
    "@/lib/archive-category-settings": "export const getCloudArchiveCategoryDepths = async () => ({ plant:3, system:3, insect_fish:3, other:3 });",
  });
  const live = await module.loadCloudArchiveDetail("cloud-1", "owner-1", db);
  assert.equal(live.archive.title, "Cloud");
  assert.equal(live.cycles[0].id, "cycle-1");
  assert.equal(live.records[0].media[0].id, "photo-1");
  assert.deepEqual(live.records[0].display_tags, ["water"]);
  assert.equal(live.subTags[0].name, "Herbs");
  assert.equal(live.groupTags[0].name, "Bed");
  assert.equal(live.username, "Garden");
  assert.equal(await module.loadCloudArchiveDetail("cloud-1", "other", db), null);
  assert.ok(calls.includes("records") && calls.includes("media"));
  calls.length = 0;
  rows.records[0].media = rows.media;
  const joined = await module.loadCloudArchiveDetail("cloud-1", "owner-1", db);
  assert.equal(joined.records[0].media[0].id, "photo-1");
  assert.ok(!calls.includes("media"), "embedded photos need no second request");
});

test("followed public project resolves by archive ID without treating another owner's project as mine", async () => {
  const module = await loadModule("lib/cloud-archive-detail.ts", {
    "@/lib/supabase": "export const supabase = {};",
    "@/lib/media-urls": "export const attachMediaDisplayUrls = async (_, rows) => rows; export const resolveMediaDisplayPairs = async (_, sources) => sources.map((source) => ({ display_url: source.url || null, display_thumb_url: source.thumb_path || null }));",
    "@/lib/archive-category-settings": "export const getCloudArchiveCategoryDepths = async () => ({});",
  });
  let archive = {
    id: "followed-1", user_id: "other-owner", title: "Followed project",
    is_public: true, trashed_at: null, system_name: "Basil", archive_summary: "Growing",
    cover_image_url: "https://cdn.example/cover.jpg",
  };
  const client = { from(table) {
    return { select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: table === "archives" ? archive : { username: "Grower" }, error: null }) };
  } };
  const route = await module.resolveCloudArchiveRoute("followed-1", client);
  assert.equal(route.ownerId, "other-owner");
  assert.equal(route.publicSummary.archive_title, "Followed project");
  assert.equal(route.publicSummary.profile_display_name, "Grower");
  assert.equal(route.publicSummary.display_image_url, "https://cdn.example/cover.jpg");
  archive = { ...archive, is_public: false };
  assert.equal((await module.resolveCloudArchiveRoute("followed-1", client)).publicSummary, null);
  archive = { ...archive, trashed_at: "2026-09-01" };
  assert.equal(await module.resolveCloudArchiveRoute("followed-1", client), null);
});

test("QA session is not sent to the production API", async () => {
  const module = await loadModule("lib/android-remote-api.ts", { "@/lib/supabase": "export const supabase = {};" }, {
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify("https://mablwxlipcgbmbnfdbkc.supabase.co"),
  });
  assert.throws(() => module.remoteApiUrl("/api/health"), /qa_export_to_production_rejected/);
  await assert.rejects(module.requestAndroidRemoteApi("/api/trash", {
    token: "qa-token", isNative: true,
    nativeRequest: async () => { throw new Error("production request must not start"); },
  }), /qa_export_to_production_rejected/);
});

test("native API transport carries Bearer auth for all JSON methods and rejects redirects, HTML and network failure", async () => {
  const module = await loadModule("lib/android-remote-api.ts", { "@/lib/supabase": "export const supabase = {};" }, {
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(productionSupabase),
  });
  const token = sessionToken(productionSupabase);
  const calls = [];
  for (const method of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
    const result = await module.requestAndroidRemoteApi("/api/trash?batch=1", {
      method, token, isNative: true,
      ...(method === "POST" || method === "PATCH" || method === "PUT" ? { json: { value: 3 } } : {}),
      nativeRequest: async (request) => { calls.push(request); return { status: 200, url: request.url, data: { ok: true }, headers: {} }; },
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.data, { ok: true });
  }
  assert.equal(calls.length, 5);
  assert.ok(calls.every((request) => request.url.startsWith("https://life-space.uk/api/") &&
    request.disableRedirects && request.headers.Authorization === `Bearer ${token}` && !request.headers.Cookie));
  assert.equal(calls[1].data, '{"value":3}');
  const redirect = await module.requestAndroidRemoteApi("/api/trash", { token, isNative: true,
    nativeRequest: async () => ({ status: 302, data: null, headers: {}, url: "https://evil.example/" }) });
  assert.equal(redirect.error, "remote_redirect_rejected");
  const html = await module.requestAndroidRemoteApi("/api/trash", { token, isNative: true,
    nativeRequest: async () => ({ status: 200, data: "<html>local asset</html>", headers: {} }) });
  assert.equal(html.error, "network_or_response_error");
  const offline = await module.requestAndroidRemoteApi("/api/trash", { token, isNative: true,
    nativeRequest: async () => { throw new Error("offline"); } });
  assert.equal(offline.status, 0);
  assert.equal((await module.requestAndroidRemoteApi("/api/trash", { token: null, isNative: true })).status, 401);
  assert.equal((await module.requestAndroidRemoteApi("/api/trash", { token, isNative: false })).error, "native_transport_required");
  assert.throws(() => module.remoteApiUrl("https://life-space.uk/api/trash"));
});

test("097 Android delete routing blocks wrong Supabase, origin and session combinations before any native request", async () => {
  const stub = { "@/lib/supabase": "export const supabase = {};" };
  const qaOrigin = "https://life-space-w4-r25-qa-20261109.yoyomibaobao.workers.dev";
  const loadRemote = (supabaseUrl, origin) => loadModule("lib/android-remote-api.ts", stub, {
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(supabaseUrl),
    "process.env.NEXT_PUBLIC_CLOUD_EXPORT_ORIGIN": JSON.stringify(origin),
  });
  const qa = await loadRemote(qaSupabase, qaOrigin);
  const requests = [];
  for (const kind of ["archives", "records", "media"]) {
    const result = await qa.requestAndroidRemoteApi(`/api/${kind}/test-id`, {
      method: "DELETE", token: sessionToken(qaSupabase), isNative: true,
      nativeRequest: async (request) => {
        requests.push(request);
        return { status: 200, url: request.url, data: { ok: true }, headers: {} };
      },
    });
    assert.equal(result.ok, true);
  }
  assert.deepEqual(requests.map(({ url }) => url), ["archives", "records", "media"]
    .map((kind) => `${qaOrigin}/api/${kind}/test-id`));
  assert.ok(requests.every((request) => request.disableRedirects && !request.headers.Cookie));

  const noNetwork = async () => { throw Error("native transport must not be reached"); };
  const wrongSession = await qa.requestAndroidRemoteApi("/api/media/test-id", {
    method: "DELETE", token: sessionToken(productionSupabase), isNative: true, nativeRequest: noNetwork,
  });
  assert.equal(wrongSession.error, "api_session_environment_mismatch");
  const prod = await loadRemote(productionSupabase, "https://life-space.uk");
  assert.equal((await prod.requestAndroidRemoteApi("/api/records/test-id", {
    method: "DELETE", token: sessionToken(qaSupabase), isNative: true, nativeRequest: noNetwork,
  })).error, "api_session_environment_mismatch");
  assert.throws(() => qa.remoteApiUrl("https://life-space.uk/api/trash"), /invalid_remote_api_path/);
  assert.throws(() => prod.remoteApiUrl("//wrong.example/api/trash"), /invalid_remote_api_path/);
  assert.equal(prod.remoteApiUrl("/api/trash"), "https://life-space.uk/api/trash");
});

test("097 Android API environment is fail-closed when QA/prod origins are missing, swapped or malformed", async () => {
  const stub = { "@/lib/supabase": "export const supabase = {};" };
  const loadRemote = (supabaseUrl, origin) => loadModule("lib/android-remote-api.ts", stub, {
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify(supabaseUrl),
    "process.env.NEXT_PUBLIC_CLOUD_EXPORT_ORIGIN": JSON.stringify(origin),
  });
  for (const origin of ["", "https://life-space.uk"]) {
    const qa = await loadRemote(qaSupabase, origin);
    assert.throws(() => qa.remoteApiUrl("/api/records/test-id"), /qa_export_to_production_rejected/);
  }
  for (const origin of ["https://qa.example", "http://life-space.uk"]) {
    const prod = await loadRemote(productionSupabase, origin);
    assert.throws(() => prod.remoteApiUrl("/api/media/test-id"), /production_api_origin_mismatch/);
  }
  for (const origin of ["http://qa.example", "https://qa.example/a", "https://user@qa.example"]) {
    const qa = await loadRemote(qaSupabase, origin);
    assert.throws(() => qa.remoteApiUrl("/api/archives/test-id"), /invalid_remote_api_origin/);
  }
  const unknown = await loadRemote("https://other.supabase.co", "https://qa.example");
  assert.throws(() => unknown.remoteApiUrl("/api/records/test-id"), /unsupported_android_api_environment/);
});

test("server chooses explicit Bearer owner over a conflicting WebView cookie", async () => {
  const module = await loadModule("lib/server/authenticated-request.ts", {
    "server-only": "",
    "@supabase/supabase-js": `export const createClient = (_url, _key, options) => ({ auth: {
      getUser: async () => ({ data: { user: options.global.headers.Authorization === 'Bearer valid' ? { id: 'bearer-owner' } : null }, error: null })
    } });`,
    "@/lib/supabaseServer": "export const getSupabaseServer = async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'cookie-owner' } }, error: null }) } });",
  });
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-test";
  try {
    const request = (token) => new Request("https://life-space.uk/api/trash", {
      headers: token ? { Authorization: `Bearer ${token}`, Cookie: "session=stale" } : { Cookie: "session=stale" },
    });
    assert.equal((await module.getAuthenticatedRequestClient(request("valid"))).userId, "bearer-owner");
    assert.equal(await module.getAuthenticatedRequestClient(request("invalid")), null);
    assert.equal((await module.getAuthenticatedRequestClient(request(null))).userId, "cookie-owner");
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
  }
});

test("live Profile reads membership, storage, orders and admin from authenticated user", async () => {
  const module = await loadModule("lib/android-profile-controller.ts", {
    "@/lib/supabase": "export const supabase = {};",
    "@/lib/user-profile-shared": "export const loadUserProfileData = async () => ({ profile: { username:'Garden', storage_used:42 }, stats: { receivedFlowerCount:2 } });",
    "@/lib/membership": "export const normalizeMembershipRpcResult = data => data;",
  });
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "owner" } }, error: null }) },
    rpc: async (name) => ({ data: name === "is_app_admin" ? true : { plan: "plus" }, error: null }),
    from: () => ({ select() { return this; }, eq() { return this; }, order() { return this; },
      limit: async () => ({ data: [{ id: "order-1", status: "confirmed" }], error: null }) }),
  };
  const live = await module.loadAndroidProfileLive("owner", client);
  assert.equal(live.profile.storage_used, 42);
  assert.equal(live.membership.plan, "plus");
  assert.equal(live.payments[0].status, "confirmed");
  assert.equal(live.isAdmin, true);
  await assert.rejects(module.loadAndroidProfileLive("other", client), /not_authenticated/);
});

test("bundled SW retirement affects only registrations on the same origin and leaves data stores untouched", async () => {
  let removed = 0;
  const serviceWorker = { getRegistrations: async () => [
    { scope: "https://life-space.uk/", unregister: async () => { removed++; return true; } },
    { scope: "https://other.example/", unregister: async () => { removed++; return true; } },
  ] };
  assert.deepEqual(await retireBundledLegacyServiceWorkers(serviceWorker, "https://life-space.uk"), { matched: 1, removed: 1 });
  assert.equal(removed, 1);
  assert.deepEqual(await retireBundledLegacyServiceWorkers(serviceWorker, "https://localhost"), { matched: 0, removed: 0 });
  assert.doesNotMatch(read("lib/android-service-worker.ts"), /caches\.delete|indexedDB\.deleteDatabase|localStorage\.clear/);
});

test("cloud and local group settings persist separately, including offline local writes", async () => {
  const saved = new Map();
  globalThis.window = { localStorage: {
    getItem: (key) => saved.get(key) || null,
    setItem: (key, value) => saved.set(key, value),
  } };
  const rows = [];
  const db = { from(name) {
    assert.equal(name, "archive_category_settings");
    return {
      select() { return this; }, eq() { return Promise.resolve({ data: [{ category: "plant", max_depth: 2 }], error: null }); },
      upsert(value) { rows.push(...value); return Promise.resolve({ error: null }); },
    };
  } };
  globalThis.__categoryClient = db;
  const live = await loadModule("lib/archive-category-settings.ts", {
    "@/lib/supabase": "export const supabase = globalThis.__categoryClient;",
    "@/lib/local-saf-native": "export const isAndroidSafAvailable = () => false;",
    "@/lib/local-offline-db": "export const saveSafLocalCategoryDepths = async () => { throw Error('not Android'); };",
  });
  assert.equal((await live.getCloudArchiveCategoryDepths("owner")).plant, 2);
  await live.saveCloudArchiveCategoryDepths("owner", { plant: 1, system: 2, insect_fish: 3, other: 3 });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].user_id, "owner");
  await live.saveLocalArchiveCategoryDepths({ plant: 3, system: 1, insect_fish: 2, other: 3 }, "owner");
  assert.equal(live.getLocalArchiveCategoryDepths("owner").system, 1);
  assert.equal(live.DEFAULT_ARCHIVE_CATEGORY_DEPTHS.plant, 3);
  delete globalThis.__categoryClient;
  delete globalThis.window;
});

test("bundled Auth restores a session and requires Turnstile for login", async () => {
  const module = await loadModule("lib/android-auth-session.ts", { "@/lib/supabase": "export const supabase = {};", "@/lib/android-connectivity": "export const isAndroidOnline = () => true;" });
  let loginInput = null;
  const client = { auth: {
    getSession: async () => ({ data: { session: { user: { id: "owner" } } }, error: null }),
    getUser: async () => ({ data: { user: { id: "owner" } }, error: null }),
    signInWithPassword: async (input) => { loginInput = input; return { data: { user: { id: "owner" }, session: { user: { id: "owner" }, access_token: "test-access-token", refresh_token: "test-refresh-token" } }, error: null }; },
  } };
  assert.equal((await module.restoreBundledSession(client, false)).id, "owner");
  assert.equal((await module.restoreBundledSession(client, true)).id, "owner");
  await assert.rejects(module.loginBundledWithTurnstile({ email: "A@EXAMPLE.COM", password: "secret", captchaToken: null, siteKeyConfigured: true }, client), /turnstile_token_required/);
  await assert.rejects(module.loginBundledWithTurnstile({ email: "a@example.com", password: "secret", captchaToken: "x", siteKeyConfigured: false }, client), /turnstile_site_key_missing/);
  const login = await module.loginBundledWithTurnstile({ email: "A@EXAMPLE.COM", password: "secret", captchaToken: "token", siteKeyConfigured: true }, client);
  assert.equal(login.user.id, "owner");
  assert.equal(login.session.access_token, "test-access-token");
  assert.equal(loginInput.email, "a@example.com");
  assert.equal(loginInput.options.captchaToken, "token");
});

test("every Next route handler is classified and Android-native paths use the transport", () => {
  const handlers = fs.readdirSync(path.join(root, "app/api"), { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => name.endsWith("/route.ts") || name === "route.ts")
    .map((name) => `/api/${name.replace(/\/route\.ts$/, "")}`)
    .sort();
  assert.deepEqual(handlers, Object.keys(androidNextApiInventory).sort());
  assert.match(read("lib/cloud-trash.ts"), /requestAndroidRemoteApi/);
  assert.match(read("lib/server/authenticated-request.ts"), /getBearerToken\(request\)/);
  assert.ok(Object.entries(androidNextApiInventory).filter(([, kind]) => kind === "android-native")
    .every(([route]) => route === "/api/planting-timing" || route === "/api/media/verify-record-photo" || route.startsWith("/api/trash") || /^\/api\/(archives|records|media)\/\[id\]$/.test(route) || /^\/api\/paypal\/(status|checkout)$/.test(route)));
  assert.equal(androidNextApiInventory["/api/planting-timing"], "android-native");
  const timing = read("components/plant/PlantingTiming.tsx");
  assert.ok(timing.includes('const path = "/api/planting-timing"'));
  assert.match(timing, /requestAndroidRemoteApi<[^>]+>\(path,\s*\{\s*method: "POST"/);
  assert.ok(read("app/api/planting-timing/route.ts").includes("getAuthenticatedRequestClient(request)"));
  const paymentPage = read("app/membership/payment/page.tsx");
  for (const route of ["/api/paypal/status", "/api/paypal/checkout"]) {
    assert.equal(androidNextApiInventory[route], "android-native");
    assert.ok(paymentPage.includes(`>("${route}"`));
  }
  assert.match(paymentPage, /requestAndroidRemoteApi<PayPalCheckoutResult>\("\/api\/paypal\/checkout", \{ method: "POST", json: \{ paymentId: order.id \}, token: session\?\.access_token \|\| null \}\)/);
});

test("Android route and shared presentation contract avoids Next navigation and duplicate local controller", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const cloud = read("components/archive-ui/CloudArchiveDetailController.tsx");
  const profile = read("components/profile/AndroidProfileController.tsx");
  const follow = read("app/follow/page.tsx");
  const market = read("app/market/page.tsx");
  assert.match(shell, /kind: "cloud-detail"/);
  assert.match(shell, /kind: "public-cloud-detail"/);
  assert.match(shell, /<PublicCloudArchiveRouteController/);
  assert.doesNotMatch(shell, /publicItem\?\.owner_user_id === cloudUserId \|\| !publicItem/);
  const handledLink = shell.match(/if \(applyShellPath\(url\.pathname, url\.search\)\) \{([\s\S]*?)\n      \}/)?.[1];
  assert.match(handledLink || "", /event\.preventDefault\(\)/);
  assert.doesNotMatch(handledLink || "", /event\.stopPropagation\(\)/);
  assert.match(shell, /anchor\.dataset\.shellHandled === "true"/);
  assert.match(read("components/discover/DiscoverProjectCard.tsx"), /data-shell-handled=\{onOpen/);
  assert.match(shell, /detailOwnsTopNav = \[[^\]]*"cloud-detail"/);
  assert.match(shell, /<CloudProjectRuntime/);
  assert.match(shell, /getCloudOfflineCacheByCloudSource/);
  assert.match(shell, /<DeviceOwnedProjectDetail/);
  assert.match(cloud, /<ArchiveProjectDetailView/);
  assert.match(profile, /<MobileProfileView/);
  assert.match(shell, /<AndroidProfileController/);
  assert.match(shell, /saveCloudArchiveCategoryDepths/);
  assert.match(shell, /saveLocalArchiveCategoryDepths/);
  assert.doesNotMatch(follow, /next\/navigation|router\.push/);
  assert.doesNotMatch(market, /next\/navigation|router\.push/);
  assert.match(follow, /useInternalNavigate/);
  assert.match(market, /InternalLink/);
  assert.doesNotMatch(read("app/archive/[id]/AddRecord.tsx"), /next\/navigation/);
  assert.doesNotMatch(read("components/EditRecord.tsx"), /next\/navigation/);
  assert.doesNotMatch(read("app/archive/[id]/DeleteRecordButton.tsx"), /next\/navigation/);
});

test("owner detail starts fresh reads together and never resolves media for an unavailable project", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const module = await loadModule("lib/cloud-archive-detail.ts", {
    "@/lib/supabase": "export const supabase = {};",
    "@/lib/media-urls": "export const attachMediaDisplayUrls = async (_, items) => items.map(item => { if (item.blocked) throw Error('unexpected media'); return item; }); export const resolveMediaDisplayPairs = async () => [];",
    "@/lib/archive-category-settings": "export const getCloudArchiveCategoryDepths = async () => ({ plant:3 });",
  });
  const calls = [];
  const gate = Promise.withResolvers();
  const archive = {
    id: "abc", user_id: "owner", trashed_at: null,
    records: [{ id: "one", archive_id: "abc", note: "fresh", media: [{ record_id: "one", id: "photo" }] }],
    archive_cycles: [{ id: "cycle", archive_id: "abc" }],
  };
  let current = archive;
  const client = createClient("https://test.invalid", "test-only", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async input => {
      const url = new URL(input);
      const table = url.pathname.split("/").at(-1);
      calls.push({ table, params: url.searchParams });
      await gate.promise;
      if (table === "owner_record_delta") return Response.json({code:"PGRST202"}, {status:404});
      const rows = table === "archives" ? (current ? [current] : []) :
        table === "public_profiles" ? [{ username: "Test" }] : [];
      return Response.json(rows);
    } },
  });
  const opening = module.loadCloudArchiveDetail("abc", "owner", client);
  await new Promise(resolve => setImmediate(resolve));
  const initial = calls.map(call => call.table).sort();
  gate.resolve();
  const detail = await opening;
  assert.deepEqual(initial, ["group_tags", "owner_record_delta", "public_profiles", "sub_tags"]);
  assert.equal(calls.length, 5);
  const params = calls.find(call => call.table === "archives").params;
  assert.equal(params.get("user_id"), "eq.owner");
  assert.equal(params.get("id"), "eq.abc");
  assert.equal(params.get("trashed_at"), "is.null");
  assert.equal(params.get("records.order"), "record_time.desc");
  assert.equal(params.get("archive_cycles.order"), "cycle_no.desc");
  assert.match(params.get("select"), /records!records_archive_id_fkey.*media!media_record_id_fkey/);
  assert.equal(detail.records[0].note, "fresh");
  assert.equal(detail.records[0].media[0].id, "photo");
  assert.equal(detail.cycles[0].id, "cycle");
  archive.records[0].media[0].blocked = true;
  for (const override of [{ id: "other" }, { user_id: "other" }, { trashed_at: "deleted" }, null]) {
    current = override && { ...archive, ...override };
    assert.equal(await module.loadCloudArchiveDetail("abc", "owner", client), null);
  }
});

test("owner delta reconciles edits, missing IDs and media under the current owner", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  try {
    const id = "10000000-0000-4000-8000-000000000001";
    const owner = "20000000-0000-4000-8000-000000000002";
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
      create table archives(id uuid primary key,user_id uuid,trashed_at timestamp);
      create table archive_cycles(archive_id uuid,cycle_no int);
      create table records(id int primary key,archive_id uuid,record_time timestamp,note text);
      create table record_tags(record_id int,tag text,tag_type text,source text,is_active boolean);
      create table media(record_id int,id int,path text,sort_order int,created_at timestamp);
      insert into archives values ('${id}','${owner}',null);
      insert into records values (1,'${id}',now(),'old'), (2,'${id}',now(),'old');
      insert into media(record_id,id,path) values(1,1,'first');
      grant usage on schema auth to authenticated;
      grant select on all tables in schema public to authenticated;
      ${read("supabase/migrations/20270101093000_owner_record_delta.sql")}
    `);
    const module = await loadModule("lib/cloud-archive-detail.ts", {
      "@/lib/supabase": "export const supabase = {};",
      "@/lib/media-urls": "export const attachMediaDisplayUrls = async (_, items) => items.map(item => ({...item, display_url:item.path + ++calls})); let calls=0; export const resolveMediaDisplayPairs = async () => [];",
      "@/lib/archive-category-settings": "export const getCloudArchiveCategoryDepths = async () => ({});",
    });
    let sent;
    const client = {
      from: () => ({select(){return this},eq(){return this},order(){return {data:[]}},maybeSingle(){return {data:null}}}),
      rpc(name, args) {
        const response = this.query(args);
        return Object.assign(response, { abortSignal() { return response; } });
      },
      async query(args) {
        await db.exec("set role authenticated");
        const {rows} = await db.query("select public.owner_record_delta($1,$2) as data", [args.p_archive, JSON.stringify(args.p_known)]);
        await db.exec("reset role");
        sent = rows[0].data?.entries.filter(entry=>entry[2]).map(entry=>entry[0]);
        return rows[0];
      },
    };
    const open = () => module.loadCloudArchiveDetail(id,owner,client);
    const warm = () => module.prepareOwnerTimeline(id,owner,new AbortController().signal,client);
    await warm();
    assert.equal(module.readOwnerPreview(id,owner,client).records.length,2);
    assert.equal(module.readOwnerPreview(id,'someone-else',client),undefined);
    assert.equal(sent.length,2);
    const first = await open();
    assert.equal(first.records.length,2);
    assert.deepEqual(sent,[]);
    assert.equal(first.records.find(row=>row.id===1).media[0].display_url,"first1");
    await open();
    assert.deepEqual(sent,[]);
    await db.exec("update records set note='edited' where id=1");
    assert.equal((await open()).records.find(row=>row.id===1).note,"edited");
    assert.deepEqual(sent,[1]);
    await warm();
    await db.exec("update media set path='replacement'");
    const replaced = (await open()).records.find(row=>row.id===1).media[0];
    assert.equal(replaced.path,"replacement");
    assert.match(replaced.display_url,/^replacement/);
    await warm();
    await db.exec(`delete from records where id=2; insert into records values (3,'${id}',now(),'new'); insert into record_tags values(1,'tag','behavior','user',true)`);
    const next = await open();
    assert.deepEqual(next.records.map(row=>row.id).sort(),[1,3]);
    assert.equal(module.readOwnerPreview(id,owner,client),undefined);
    assert.deepEqual(next.records.find(row=>row.id===1).display_tags,["tag"]);
    module.clearOwnerTimelineCache();
    await open();
    assert.equal(sent.length,2);
    await db.exec("update archives set user_id=gen_random_uuid()");
    assert.equal(await open(),null);
    await db.exec(`update archives set user_id='${owner}',trashed_at=now()`);
    assert.equal(await open(),null);
  } finally { await db.close(); }
});

test("visible owner preloads defer during scroll, cap work and cancel on exit", async t => {
  const { watchOwnerTimelines } = await import("../lib/android-owner-preload.ts");
  t.mock.timers.enable({apis:["setTimeout"]});
  const cards = ["a","b","c","d","e"].map(id=>({isConnected:true,getAttribute:()=>id}));
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {hidden:false,querySelectorAll:()=>cards});
  let notify;
  const globals = {
    window:win,document:doc,
    IntersectionObserver:class {
      constructor(fn){notify=fn;}
      observe(){}
      disconnect(){}
    },
  };
  for (const [key,value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{ if (old) Object.defineProperty(globalThis,key,old); else delete globalThis[key]; });
  }
  const seen = [];
  let current;
  const stop = watchOwnerTimelines("owner", async (id,owner,signal) => {
    seen.push([id,owner]);
    current=signal;
    if(id==="d") await new Promise(resolve=>signal.addEventListener("abort",resolve));
  });
  notify(cards.map((target,i)=>({target,isIntersecting:i>0,intersectionRatio:i?1:0})));
  t.mock.timers.tick(350);
  win.dispatchEvent(new Event("scroll"));
  t.mock.timers.tick(350);
  assert.equal(seen.length,0);
  for(let i=0;i<5;i++){ t.mock.timers.tick(400); await Promise.resolve(); }
  assert.deepEqual(seen,[["b","owner"],["c","owner"],["d","owner"]]);
  stop();
  assert.ok(current.aborted);
  await Promise.resolve();
  t.mock.timers.tick(1000);
  assert.equal(seen.length,3);
});
