import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { IDBFactory } from "fake-indexeddb";
import { resolveAndroidArchiveScreen } from "../lib/android-shell-app-routes.ts";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

async function loadModule(entry, stubs = {}) {
  const output = path.join(
    root,
    `.android-state-test-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`,
  );
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    outfile: output,
    plugins: [{
      name: "android-state-stubs",
      setup(ctx) {
        ctx.onResolve({ filter: /^@\// }, (args) => {
          if (Object.hasOwn(stubs, args.path)) {
            return { path: args.path, namespace: "stub" };
          }
          const base = path.join(root, args.path.slice(2));
          return {
            path: [base + ".ts", base + ".tsx", base + ".js"]
              .find((candidate) => fs.existsSync(candidate)) || base,
          };
        });
        ctx.onResolve(
          { filter: /^(react|@capacitor\/app|@capacitor\/core|@capacitor\/network)$/ },
          (args) => Object.hasOwn(stubs, args.path)
            ? { path: args.path, namespace: "stub" }
            : undefined,
        );
        ctx.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({
          contents: stubs[args.path],
          loader: "js",
        }));
      },
    }],
  });
  fs.writeFileSync(output, result.outputFiles[0].contents);
  try {
    return await import(`${pathToFileURL(output).href}?v=${Date.now()}`);
  } finally {
    fs.rmSync(output, { force: true });
  }
}

async function loadAuthModule() {
  return loadModule("lib/android-auth-state.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@/lib/supabase": "export const supabase = { auth: { getSession: async () => ({ data: { session: null }, error: null }), getUser: async () => ({ data: { user: null }, error: null }), signOut: async () => {}, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }; export const commitVerifiedAndroidStartupSession = async () => true; export const clearAndroidStartupSessionOnExplicitLogout = async () => {};",
    "@/lib/local-owner-context": "export const loadRememberedLocalOwnerContext = () => null; export const wasLocalOwnerExplicitlySignedOut = () => false; export const rememberLocalOwnerContext = () => {}; export const markLocalOwnerExplicitlySignedOut = () => {}; export const clearLocalOwnerExplicitSignOut = () => {}; export const readTrustedOfflineOwner = async () => null; export const sealTrustedOfflineOwner = async () => null; export const revokeTrustedOfflineOwner = async () => {};",
    "@/lib/cloud-offline-cache-session": "export const clearCloudOfflineCacheOnExplicitLogout = async () => {};",
    "@/lib/android-connectivity": "export const getAndroidConnectivitySnapshot = () => ({ status: 'offline' }); export const subscribeAndroidConnectivity = () => () => {};",
  });
}

test("Android startup storage commits the exact verified Session when no staged value exists", async () => {
  const previousWindow = globalThis.window;
  const values = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  };
  try {
    const storageModule = await loadModule("lib/android-safe-startup-storage.ts", {
      "@capacitor/core": "export const Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true }; export const registerPlugin = () => ({ inspectOfflineOwnerProofReadOnly: async () => ({ status: 'valid', persistentStateUnchanged: true, ownerMatchesExpected: true, sessionMatchesExpected: true }) });",
      "@/lib/local-owner-context": "export const offlineSessionContinuity = () => null; export const wasLocalOwnerExplicitlySignedOut = () => true;",
    });
    const storage = storageModule.createAndroidSafeStartupStorage("https://project-ref.supabase.co");
    const authKey = "sb-project-ref-auth-token";
    const verifiedSession = {
      user: { id: "owner" },
      access_token: "verified-access-token",
      refresh_token: "verified-refresh-token",
    };
    assert.equal(await storage.commitVerifiedSession("owner", verifiedSession), true);
    const persisted = JSON.parse(values.get(authKey));
    assert.equal(persisted.user.id, "owner");
    assert.equal(persisted.access_token, verifiedSession.access_token);
    assert.equal(persisted.refresh_token, verifiedSession.refresh_token);
    assert.equal(await storage.getItem(authKey), values.get(authKey));

    const otherSession = {
      user: { id: "other-owner" },
      access_token: "other-access-token",
      refresh_token: "other-refresh-token",
    };
    await storage.clearOnExplicitLogout();
    await storage.setItem(authKey, JSON.stringify(otherSession));
    assert.equal(await storage.commitVerifiedSession("owner", verifiedSession), false);
    assert.equal(values.has(authKey), false);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

function createAuthHarness(authModule, {
  user = null,
  rememberedOwner = null,
  explicit = false,
  online = false,
  proof = null,
  verifiedUser,
  getUserError = null,
  deferGetUser = false,
} = {}) {
  let sessionUser = user;
  let getSessionCalls = 0;
  let lastGetUserJwt = null;
  let serviceOnline = online;
  let explicitlySignedOut = explicit;
  let remembered = rememberedOwner;
  let offlineProof = proof;
  let offlineReadError = null;
  let authListener = null;
  let getUserCalls = 0;
  let cacheClearCalls = 0;
  let resolveDeferredGetUser = null;
  const deferredGetUser = deferGetUser
    ? new Promise((resolve) => { resolveDeferredGetUser = resolve; })
    : null;
  const client = {
    auth: {
      getSession: async () => {
        getSessionCalls += 1;
        return {
          data: { session: sessionUser ? { user: sessionUser } : null },
          error: null,
        };
      },
      getUser: async (jwt) => {
        getUserCalls += 1;
        lastGetUserJwt = jwt || null;
        if (deferredGetUser) return deferredGetUser;
        return {
          data: { user: verifiedUser === undefined ? sessionUser : verifiedUser },
          error: getUserError,
        };
      },
      signOut: async () => {
        sessionUser = null;
        authListener?.("SIGNED_OUT", null);
      },
      onAuthStateChange: (listener) => {
        authListener = listener;
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  };
  const controller = authModule.createAndroidAuthController({
    client,
    isServiceOnline: () => serviceOnline,
    loadRememberedOwner: () => remembered,
    isExplicitlySignedOut: () => explicitlySignedOut,
    rememberOwner: (owner) => {
      remembered = owner;
      explicitlySignedOut = false;
    },
    markExplicitlySignedOut: () => {
      explicitlySignedOut = true;
    },
    clearExplicitSignOut: () => {
      explicitlySignedOut = false;
    },
    offlineOwner: {
      read: async () => {
        if (offlineReadError) throw offlineReadError;
        return offlineProof;
      },
      seal: async () => null,
      revoke: async () => {},
    },
    clearCloudCache: async () => {
      cacheClearCalls += 1;
    },
  });
  return {
    controller,
    emit: (event, session) => authListener?.(event, session),
    setOnline: (value) => { serviceOnline = value; },
    setSessionUser: (value) => { sessionUser = value; },
    setProof: (value) => { offlineProof = value; },
    setOfflineReadError: (value) => { offlineReadError = value; },
    getUserCalls: () => getUserCalls,
    getSessionCalls: () => getSessionCalls,
    lastGetUserJwt: () => lastGetUserJwt,
    resolveGetUser: (result) => resolveDeferredGetUser?.(result),
    cacheClearCalls: () => cacheClearCalls,
  };
}

test("offline transition preempts an in-flight cloud check and ignores late replies", async () => {
  const module = await loadAuthModule();
  const h = createAuthHarness(module, { user: { id: "a" }, proof: { userId: "a" }, deferGetUser: true });
  await h.controller.initialize();
  h.setOnline(true);
  const request = h.controller.revalidate();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(h.getUserCalls(), 1);
  h.setOnline(false);
  await h.controller.revalidate();
  assert.equal(h.controller.getSnapshot().status, "offline-owner-read");
  h.resolveGetUser({ data: { user: { id: "a" } }, error: null });
  await request;
  assert.equal(h.controller.getSnapshot().status, "offline-owner-read");
  h.setProof({ userId: "b" });
  await h.controller.revalidate();
  assert.equal(module.resolveAndroidReadOwner(h.controller.getSnapshot()), null);
});

test("remembered local owner is not an authenticated Android session", async () => {
  const authModule = await loadAuthModule();
  const rememberedOwner = { userId: "remembered", email: "old@example.test" };
  const harness = createAuthHarness(authModule, { rememberedOwner, online: true });
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  assert.equal(harness.controller.getSnapshot().sessionUserId, null);
  assert.deepEqual(harness.controller.getSnapshot().rememberedOwner, rememberedOwner);
});

test("authenticated owner requires signed-in session and exact owner match", async () => {
  const authModule = await loadAuthModule();
  const ownerA = { userId: "owner-a", email: "a@example.test" };
  const ownerB = { userId: "owner-b", email: "b@example.test" };
  assert.equal(
    authModule.resolveAuthenticatedOwnerContext(
      { status: "signed-in", sessionUserId: "owner-a" },
      ownerA,
    ),
    ownerA,
  );
  assert.equal(
    authModule.resolveAuthenticatedOwnerContext(
      { status: "signed-out", sessionUserId: null },
      ownerA,
    ),
    null,
  );
  assert.equal(
    authModule.resolveAuthenticatedOwnerContext(
      { status: "signed-in", sessionUserId: "owner-b" },
      ownerA,
    ),
    null,
  );
  assert.equal(
    authModule.resolveAuthenticatedOwnerContext(
      { status: "signed-in", sessionUserId: "owner-b" },
      ownerB,
    ),
    ownerB,
  );
});

test("outage exposes only proof-backed local Owner until online revalidation", async () => {
  const authModule = await loadAuthModule();
  const user = { id: "owner", email: "owner@example.test" };
  const proof = { userId: user.id };
  const harness = createAuthHarness(authModule, { user, online: true, proof });
  const statuses = [];
  const unsubscribe = harness.controller.subscribe(() => {
    statuses.push(harness.controller.getSnapshot().status);
  });
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "signed-in");

  harness.setOnline(false);
  harness.emit("SIGNED_OUT", null);
  await harness.controller.revalidate();
  assert.equal(harness.controller.getSnapshot().status, "offline-owner-read");
  assert.equal(harness.controller.getSnapshot().sessionUserId, null);
  assert.deepEqual(authModule.resolveAndroidReadOwner(harness.controller.getSnapshot()), proof);

  harness.setSessionUser(user);
  harness.setOnline(true);
  await harness.controller.revalidate();
  assert.equal(harness.controller.getSnapshot().status, "signed-in");
  assert.equal(harness.controller.getSnapshot().sessionUserId, "owner");
  assert.equal(statuses.includes("signed-out"), false);
  unsubscribe();
});

test("a confirmed missing Keystore proof clears the previously retained offline Owner", async () => {
  const authModule = await loadAuthModule();
  const proof = { userId: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, { user: null, online: false, proof });
  await harness.controller.initialize();
  assert.deepEqual(authModule.resolveAndroidReadOwner(harness.controller.getSnapshot()), proof);

  harness.setProof(null);
  await harness.controller.revalidate();
  const snapshot = harness.controller.getSnapshot();
  assert.equal(snapshot.status, "checking");
  assert.equal(snapshot.offlineReadOwner, null);
  assert.equal(authModule.resolveAndroidReadOwner(snapshot), null);
});

test("a transient Keystore read error preserves an already verified offline Owner", async () => {
  const authModule = await loadAuthModule();
  const proof = { userId: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, { user: null, online: false, proof });
  await harness.controller.initialize();
  harness.setOfflineReadError(new Error("temporary Keystore read failure"));
  await harness.controller.revalidate();
  const snapshot = harness.controller.getSnapshot();
  assert.equal(snapshot.status, "checking");
  assert.deepEqual(authModule.resolveAndroidReadOwner(snapshot), proof);
});


test("offline Owner remains readable while online identity revalidation is in flight", async () => {
  const authModule = await loadAuthModule();
  const owner = { id: "owner", email: "owner@example.test" };
  const proof = { userId: owner.id, email: owner.email };
  const harness = createAuthHarness(authModule, {
    user: null, online: false, proof, deferGetUser: true,
  });
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "offline-owner-read");

  harness.setSessionUser(owner);
  harness.setOnline(true);
  const request = harness.controller.revalidate();
  await new Promise((resolve) => setImmediate(resolve));

  const verifying = harness.controller.getSnapshot();
  assert.equal(verifying.status, "checking");
  assert.deepEqual(authModule.resolveAndroidReadOwner(verifying), proof);

  harness.resolveGetUser({ data: { user: owner }, error: null });
  await request;
  assert.equal(harness.controller.getSnapshot().status, "signed-in");
  assert.equal(authModule.resolveAndroidReadOwner(harness.controller.getSnapshot()).userId, owner.id);
});

test("missing stored Session during reconnect does not turn a verified offline Owner into a guest", async () => {
  const authModule = await loadAuthModule();
  const proof = { userId: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, { user: null, online: false, proof });
  await harness.controller.initialize();
  harness.setOnline(true);

  await harness.controller.revalidate();
  const snapshot = harness.controller.getSnapshot();
  assert.equal(snapshot.status, "offline-owner-read");
  assert.deepEqual(authModule.resolveAndroidReadOwner(snapshot), proof);
  assert.equal(harness.getUserCalls(), 0);
});

test("a different account being verified cannot inherit the previous offline Owner cache", async () => {
  const authModule = await loadAuthModule();
  const ownerA = { userId: "owner-a", email: "a@example.test" };
  const ownerB = { id: "owner-b", email: "b@example.test" };
  const harness = createAuthHarness(authModule, {
    user: null, online: false, proof: ownerA, deferGetUser: true,
  });
  await harness.controller.initialize();
  harness.setSessionUser(ownerB);
  harness.setOnline(true);
  const request = harness.controller.revalidate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.controller.getSnapshot().status, "checking");
  assert.equal(authModule.resolveAndroidReadOwner(harness.controller.getSnapshot()), null);
  harness.resolveGetUser({ data: { user: ownerB }, error: null });
  await request;
  assert.equal(harness.controller.getSnapshot().sessionUserId, ownerB.id);
});

test("offline explicit logout survives reconnect and clears cache without restoring auth", async () => {
  const authModule = await loadAuthModule();
  const user = { id: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, { user, online: false });
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "checking");
  assert.equal(harness.controller.getSnapshot().sessionUserId, null);
  await harness.controller.explicitLogout();
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  assert.equal(harness.controller.getSnapshot().explicitSignedOut, true);
  assert.equal(harness.cacheClearCalls(), 1);

  harness.setSessionUser(user);
  harness.setOnline(true);
  const callsBeforeReconnect = harness.getUserCalls();
  await harness.controller.revalidate();
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  assert.equal(harness.getUserCalls(), callsBeforeReconnect);
});

test("explicit logout then unified login clears signed-out and restores authenticated owner", async () => {
  const auth = await loadAuthModule();
  const owner = { id: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(auth, { user: owner, online: true });
  await harness.controller.initialize();
  await harness.controller.explicitLogout();
  assert.equal(harness.controller.getSnapshot().explicitSignedOut, true);
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  harness.setSessionUser(owner);
  const session = {
    user: owner,
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
  };
  const getSessionCallsBeforeLogin = harness.getSessionCalls();
  harness.controller.beginLogin();
  await harness.controller.completeLogin(owner, session);
  assert.equal(harness.lastGetUserJwt(), session.access_token);
  assert.equal(harness.getSessionCalls(), getSessionCallsBeforeLogin);
  assert.equal(harness.controller.getSnapshot().explicitSignedOut, false);
  assert.equal(harness.controller.getSnapshot().status, "signed-in");
  assert.equal(auth.resolveAuthenticatedOwnerContext(harness.controller.getSnapshot(), { userId: owner.id })?.userId, owner.id);
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /screen\.kind === "cloud-login" \? <CloudLogin/);
  assert.match(shell, /online && auth\.status === "signed-in" && auth\.sessionUserId && !auth\.explicitSignedOut\) \{\s*void loadShellIdentity\(auth\.sessionUserId\)/);
  assert.doesNotMatch(shell.slice(shell.indexOf("onSuccess={(userId)"), shell.indexOf('screen.kind === "check-email" ?', shell.indexOf("onSuccess={(userId)"))), /loadShellIdentity\(userId\)/);
  assert.match(shell, /openCloudLogin\("list-cloud"\)/);
  assert.match(shell, /openCloudLogin\("profile"\)/);
  assert.match(shell, /openCloudLogin\("project-destination"\)/);
  assert.doesNotMatch(shell, /kind: "creation-login"|<CloudLogin copy=\{copy\} onSuccess=\{\(\) => undefined\}/);
});

test("interactive Android login rejects a server-verified identity mismatch", async () => {
  const authModule = await loadAuthModule();
  const owner = { id: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, {
    user: null,
    online: true,
    verifiedUser: { id: "different-owner", email: "other@example.test" },
  });
  await harness.controller.initialize();
  harness.setSessionUser(owner);
  harness.controller.beginLogin();
  await assert.rejects(
    harness.controller.completeLogin(owner, {
      user: owner,
      access_token: "test-access-token",
      refresh_token: "test-refresh-token",
    }),
    /online_identity_not_verified/,
  );
  assert.equal(harness.lastGetUserJwt(), "test-access-token");
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
});

test("explicit signed-out startup ignores a persisted session and token refresh", async () => {
  const authModule = await loadAuthModule();
  const user = { id: "owner", email: "owner@example.test" };
  const harness = createAuthHarness(authModule, {
    user,
    explicit: true,
    online: false,
  });
  harness.controller.subscribe(() => undefined);
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  harness.emit("TOKEN_REFRESHED", { user });
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  assert.equal(harness.controller.getSnapshot().sessionUserId, null);
});

test("pending queues stay owner scoped and local-only archives survive cache clearing", async () => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.window = { indexedDB };
  const db = await loadModule("lib/local-offline-db.ts");
  const ownerA = { userId: "owner-a", email: "a@example.test" };
  const ownerB = { userId: "owner-b", email: "b@example.test" };
  const local = await db.createLocalArchive({
    title: "Local",
    category: "other",
    local_owner_user_id: ownerA.userId,
    sync_destination: "local-only",
  });
  const pending = await db.createLocalArchive({
    title: "Pending",
    category: "other",
    local_owner_user_id: ownerA.userId,
    sync_destination: "pending-cloud",
  });
  await db.createLocalRecord({ archive_id: pending.id, note: "pending record" });

  assert.equal((await db.listPendingCloudSyncSummaries(ownerA)).length, 1);
  assert.equal((await db.listPendingCloudSyncSummaries(ownerB)).length, 0);
  assert.deepEqual(
    (await db.listVisibleLocalArchiveSummaries(ownerA, {
      includePendingCloud: false,
    })).archives.map((archive) => archive.id),
    [local.id],
  );
  assert.deepEqual(
    new Set((await db.listVisibleLocalArchiveSummaries(ownerA, {
      includePendingCloud: true,
    })).archives.map((archive) => archive.id)),
    new Set([local.id, pending.id]),
  );
  await db.clearCloudOfflineCachesForOwner(ownerA);
  assert.ok((await db.getLocalArchiveDetail(local.id, ownerA)).archive);
  assert.ok((await db.getLocalArchiveDetail(pending.id, ownerA)).archive);
  assert.equal((await db.listPendingCloudSyncSummaries(ownerA)).length, 1);
  assert.equal((await db.listPendingCloudSyncSummaries(ownerB)).length, 0);
  delete globalThis.indexedDB;
  delete globalThis.window;
});

test("snapshot-only empty local list is valid without a SAF connection", async () => {
  const previousIndexedDB = globalThis.indexedDB;
  const previousWindow = globalThis.window;
  globalThis.indexedDB = new IDBFactory();
  globalThis.window = { indexedDB: globalThis.indexedDB };
  try {
    const db = await loadModule("lib/local-offline-db.ts");
    const result = await db.listVisibleLocalArchiveSummaries(
      { userId: "owner-a", snapshotOnly: true },
      { includePendingCloud: true },
    );
    assert.deepEqual(result.archives, []);
    assert.equal(result.safFolderDisconnected, true);
  } finally {
    if (previousIndexedDB === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = previousIndexedDB;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("snapshot-only non-empty local cache stays owner scoped across A and B", async () => {
  const previousIndexedDB = globalThis.indexedDB;
  const previousWindow = globalThis.window;
  globalThis.indexedDB = new IDBFactory();
  globalThis.window = { indexedDB: globalThis.indexedDB };
  try {
    const db = await loadModule("lib/local-offline-db.ts");
    const archive = await db.createLocalArchive({
      title: "R26 owner A sample",
      category: "other",
      local_owner_user_id: "owner-a",
      sync_destination: "pending-cloud",
    });
    await db.createLocalRecord({
      archive_id: archive.id,
      note: "R26 private pending sample",
    });
    const a = await db.listVisibleLocalArchiveSummaries(
      { userId: "owner-a", snapshotOnly: true },
      { includePendingCloud: true },
    );
    const b = await db.listVisibleLocalArchiveSummaries(
      { userId: "owner-b", snapshotOnly: true },
      { includePendingCloud: true },
    );
    assert.deepEqual(a.archives.map((row) => row.id), [archive.id]);
    assert.deepEqual(b.archives, []);
    const aPending = await db.listPendingCloudSyncSummaries({
      userId: "owner-a",
      snapshotOnly: true,
    });
    const bPending = await db.listPendingCloudSyncSummaries({
      userId: "owner-b",
      snapshotOnly: true,
    });
    assert.equal(aPending.length, 1);
    assert.equal(bPending.length, 0);
  } finally {
    if (previousIndexedDB === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = previousIndexedDB;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("transport and LifeSpace service reachability jointly determine online", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => false }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  let reachable = false;
  const controller = connectivity.createAndroidConnectivityController({
    initialTransport: "disconnected",
    debounceMs: 5,
    probe: async () => reachable,
  });
  assert.equal(controller.getSnapshot().status, "offline");

  controller.setTransport("connected");
  assert.equal(controller.getSnapshot().status, "checking");
  assert.equal(await controller.probeNow(), false);
  assert.equal(controller.getSnapshot().status, "offline");

  reachable = true;
  assert.equal(await controller.probeNow(), true);
  assert.equal(controller.getSnapshot().status, "online");
  controller.setTransport("disconnected");
  assert.equal(controller.getSnapshot().status, "offline");
});

test("connected mobile transport recovers after a transient health timeout without granting access early", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => false }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  let calls = 0;
  const controller = connectivity.createAndroidConnectivityController({
    initialTransport: "connected",
    retryUnreachableMs: 12,
    probe: async () => ++calls >= 2,
  });
  assert.equal(await controller.probeNow(), false);
  assert.equal(controller.getSnapshot().transportStatus, "connected");
  assert.equal(controller.getSnapshot().serviceStatus, "unreachable");
  assert.equal(controller.getSnapshot().status, "offline");
  await new Promise((resolve) => setTimeout(resolve, 85));
  assert.equal(calls, 2);
  assert.equal(controller.getSnapshot().status, "online");
  controller.dispose();
});

test("stale health result cannot overwrite a newer connectivity generation", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => false }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  const resolvers = [];
  const controller = connectivity.createAndroidConnectivityController({
    initialTransport: "connected",
    debounceMs: 0,
    probe: () => new Promise((resolve) => resolvers.push(resolve)),
  });
  const first = controller.probeNow();
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.setTransport("disconnected");
  controller.setTransport("connected");
  resolvers.shift()(true);
  await first;
  assert.notEqual(controller.getSnapshot().status, "online");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(resolvers.length, 1);
  resolvers.shift()(false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(controller.getSnapshot().status, "offline");
});

test("health triggers are debounced and probes remain single flight", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => false }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  let calls = 0;
  let resolveProbe;
  const controller = connectivity.createAndroidConnectivityController({
    initialTransport: "connected",
    debounceMs: 10,
    probe: () => {
      calls += 1;
      return new Promise((resolve) => { resolveProbe = resolve; });
    },
  });
  controller.scheduleProbe();
  controller.scheduleProbe();
  controller.scheduleProbe();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1);
  void controller.probeNow();
  void controller.probeNow();
  assert.equal(calls, 1);
  resolveProbe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(controller.getSnapshot().status, "online");
});

test("rechecking an already reachable service does not transiently go offline", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => false }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  let resolveProbe;
  const controller = connectivity.createAndroidConnectivityController({
    initialTransport: "connected",
    probe: () => new Promise(resolve => { resolveProbe = resolve; }),
  });
  const initial = controller.probeNow();
  await Promise.resolve();
  resolveProbe(true);
  await initial;
  assert.equal(controller.getSnapshot().status, "online");
  const observed = [];
  const unsubscribe = controller.subscribe(() => observed.push(controller.getSnapshot().status));
  const resumed = controller.probeNow();
  await Promise.resolve();
  assert.equal(controller.getSnapshot().status, "online");
  resolveProbe(true);
  await resumed;
  assert.deepEqual(observed, []);
  controller.setTransport("disconnected");
  assert.equal(controller.getSnapshot().status, "offline");
  unsubscribe();
  controller.dispose();
});

test("backgrounding the Android app does not turn a reachable connection offline", async () => {
  const previous = {
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  };
  const documentEvents = new Map();
  let retryDisconnected;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://eidltoikfpnrzxruvawf.supabase.co";
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    setInterval: handler => { retryDisconnected = handler; return 1; },
    clearInterval: () => { retryDisconnected = undefined; },
    addEventListener: () => {},
    removeEventListener: () => {},
  } });
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    visibilityState: "visible",
    addEventListener: (name, handler) => documentEvents.set(name, handler),
    removeEventListener: (name) => documentEvents.delete(name),
  } });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
  globalThis.__testNetworkStatus = { connected: true };
  globalThis.__testNetworkStatusListener = null;
  try {
    const connectivity = await loadModule("lib/android-connectivity.ts", {
      react: "export const useSyncExternalStore = () => {};",
      "@capacitor/core": "export const Capacitor = { isNativePlatform: () => true }; export const CapacitorHttp = { request: async options => ({ status: 200, data: { ok: true }, headers: {}, url: options.url }) };",
      "@capacitor/network": "export const Network = { getStatus: async () => globalThis.__testNetworkStatus, addListener: async (_name, handler) => { globalThis.__testNetworkStatusListener = handler; return { remove: async () => {} }; } };",
      "@capacitor/app": "export const App = { addListener: async () => ({ remove: async () => {} }) };",
    });
    const unsubscribe = connectivity.subscribeAndroidConnectivity(() => {});
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "online");

    document.visibilityState = "hidden";
    globalThis.__testNetworkStatusListener({ connected: false });
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "online");
    globalThis.__testNetworkStatus = { connected: false };
    await connectivity.recheckAndroidConnectivity();
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "online");

    document.visibilityState = "visible";
    documentEvents.get("visibilitychange")?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "offline");
    globalThis.__testNetworkStatus = { connected: true };
    retryDisconnected(); // Android never delivered the reconnect notification.
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "online");
    globalThis.__testNetworkStatus = { connected: false };
    retryDisconnected();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(connectivity.getAndroidConnectivitySnapshot().status, "offline");
    unsubscribe();
    assert.equal(retryDisconnected, undefined);
  } finally {
    delete globalThis.__testNetworkStatus;
    delete globalThis.__testNetworkStatusListener;
    if (previous.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previous.url;
    for (const [key, descriptor] of Object.entries({ window: previous.window, document: previous.document, navigator: previous.navigator })) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("native health probe uses the production endpoint and validates its contract", async () => {
  const connectivity = await loadModule("lib/android-connectivity.ts", {
    react: "export const useSyncExternalStore = () => {};",
    "@capacitor/core": "export const Capacitor = { isNativePlatform: () => true }; export const CapacitorHttp = { request: async () => ({}) };",
    "@capacitor/network": "export const Network = {};",
    "@capacitor/app": "export const App = {};",
  });
  let requestOptions = null;
  const reachable = await connectivity.probeLifeSpaceService({
    isNative: true,
    healthUrl: connectivity.resolveAndroidHealthUrl("https://eidltoikfpnrzxruvawf.supabase.co"),
    nativeRequest: async (options) => {
      requestOptions = options;
      return {
        status: 200,
        data: { ok: true },
        headers: {},
        url: connectivity.PRODUCTION_HEALTH_URL,
      };
    },
  });
  assert.equal(reachable, true);
  assert.equal(requestOptions.url, "https://life-space.uk/api/health");
  assert.equal(requestOptions.connectTimeout, 7500);
  assert.equal(requestOptions.readTimeout, 7500);
});

test("health endpoint is public, side-effect free and non-cacheable", async () => {
  const route = await loadModule("app/api/health/route.ts");
  const response = route.GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.match(response.headers.get("cache-control"), /no-store/);
  const source = read("app/api/health/route.ts");
  assert.doesNotMatch(source, /supabase|cookies|session|insert|update|delete/i);
});

test("CloudLogin eligibility and screen stability follow auth and connectivity states", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /screen\.kind === "list" && auth\.status === "signed-out" && !hasAuthenticatedIdentity \? \(\s*<AndroidBrandIntroduction/);
  assert.match(shell, /sourceFilter === "cloud" && auth\.status === "signed-in" && online && !cloudReadable/);
  assert.match(shell, /Free 云空间（30 MB）/);
  assert.match(shell, /routed\.kind === "membership-payment"[\s\S]{0,250}openCloudLogin\(routed\.kind\)/);
  assert.match(shell, /setScreen\(\{ kind: "membership-benefits" \}\)\}>\{language === "zh" \? "会员类别说明"/);
  assert.match(shell, /routed\.kind === "my-experience"[\s\S]{0,360}if \(auth\.status !== "signed-in"\) return true;/);
  assert.doesNotMatch(shell, /showToast\(copy\.cloudLoading\)|正在核验云空间访问权限|云端连接已恢复/);
  assert.doesNotMatch(shell, /online && !cloudUserId[\s\S]{0,120}<CloudLogin/);
  assert.match(shell, /const online = serviceConnectivity\.status === "online"/);
  const networkEffect = shell.match(
    /useEffect\(\(\) => \{\s*if \(online\) return;([\s\S]*?)\n  \}, \[online\]\);/,
  )?.[1] || "";
  assert.doesNotMatch(
    networkEffect,
    /setScreen|goList|window\.location|location\.replace|signOut/,
  );
  assert.doesNotMatch(read("lib/android-connectivity.ts"), /signOut|VPN|vpn/);
});

test("hosted login page connects native Android login to verified session persistence without changing web login", () => {
  const login = read("app/login/page.tsx");
  assert.match(login, /import \{ beginAndroidAuthLogin, completeAndroidAuthLogin, failAndroidAuthLogin \} from "@\/lib\/android-auth-state"/);
  assert.match(login, /if \(isNativeApp\) \{\s*beginAndroidAuthLogin\(\)/);
  assert.match(login, /const \{ data, error \} = await supabase\.auth\.signInWithPassword/);
  assert.match(login, /serverLoginSucceeded = true;\s*if \(!isNativeApp && data\.session\) \{[\s\S]*?await syncSupabaseSessionCookie\(data\.session\);\s*\}\s*if \(isNativeApp\) \{\s*await completeAndroidAuthLogin\(data\.user, data\.session\)/);
  assert.match(login, /import \{ syncSupabaseSessionCookie \} from "@\/lib\/supabase-session-cookie"/);
  assert.match(login, /if \(androidLoginStarted\) \{\s*failAndroidAuthLogin\(\)/);
  assert.match(login, /if \(androidLoginStarted && !serverLoginSucceeded\) \{\s*failAndroidAuthLogin\(\)/);
  assert.match(login, /const returnTo = getSafeReturnTo\([\s\S]*?router\.replace\(returnTo\)/);
  assert.match(login, /const isNativeApp = useIsNativeApp\(\)/);
  assert.match(login, /if \(isNativeApp\)[\s\S]*?completeAndroidAuthLogin/);
  assert.match(login, /else \{\s*setMessage\(t\.auth\.network_local_fallback\);\s*setShowLocalFallback\(true\);/);
});

test("Android login keeps its form mounted during a pending request and reports invalid credentials", async () => {
  const shell = read("mobile-offline-src/main.tsx");
  const login = shell.slice(shell.indexOf("function CloudLogin("), shell.indexOf("function ProjectForm("));
  assert.match(login, /beginAndroidAuthLogin\(\)[\s\S]*if \(!serverLoginSucceeded\) failAndroidAuthLogin\(\)/);
  assert.match(login, /setSubmitting\(true\)[\s\S]*await loginBundledWithTurnstile/);
  assert.match(login, /completeAndroidAuthLogin\(user, session\)/);
  assert.match(login, /role="alert"/);
  assert.match(login, /setCaptchaToken\(null\)[\s\S]*setCaptchaResetKey/);
  assert.equal((shell.match(/<CloudLogin\b/g) || []).length, 1); // One bundled login screen.

  const auth = await loadAuthModule();
  const harness = createAuthHarness(auth, { online: true });
  await harness.controller.initialize();
  assert.equal(harness.controller.getSnapshot().status, "signed-out");
  const newUser = { id: "new-user", email: "new@example.test" };
  harness.controller.beginLogin();
  assert.equal(harness.controller.getSnapshot().status, "checking");
  harness.setSessionUser(newUser);
  await harness.controller.completeLogin(newUser, {
    user: newUser,
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
  });
  assert.equal(harness.controller.getSnapshot().status, "signed-in");

  const session = await loadModule("lib/android-auth-session.ts", {
    "@/lib/supabase": "export const supabase = {};",
    "@/lib/android-connectivity": "export const isAndroidOnline = () => true;",
  });
  assert.equal(session.formatBundledLoginError({ code: "invalid_credentials", message: "Invalid login credentials" }, "zh"), "邮箱或密码不正确");
  assert.equal(session.formatBundledLoginError({ code: "invalid_credentials" }, "en"), "Incorrect email or password");
});

test("remembered owner cannot identify a signed-out Android user in My Space", async () => {
  const auth = await loadAuthModule();
  const owner = { userId: "old-user", email: "old@example.test" };
  const harness = createAuthHarness(auth, { rememberedOwner: owner, online: true });
  await harness.controller.initialize();
  assert.equal(auth.resolveAuthenticatedOwnerContext(harness.controller.getSnapshot(), owner), null);
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /const hasAuthenticatedIdentity = Boolean\(readOwnerContext\?\.userId\)/);
  assert.match(shell, /const offlineOwnerRead = !auth\.explicitSignedOut/);
  assert.match(shell, /signedIn: hasAuthenticatedIdentity, membership: hasAuthenticatedIdentity \? membership : null/);
  // W5 online My Space no longer advertises an independent device space.
  assert.match(shell, /hasAuthenticatedIdentity[\s\S]*spaceProfile\?\.username \|\| auth\.email[\s\S]*"我的空间"/);
  assert.doesNotMatch(shell, /"本机空间"/);
  assert.doesNotMatch(shell, /username=\{[\s\S]{0,90}owner\?\.email/);
  const membership = await loadModule("lib/membership.ts");
  assert.equal(membership.getUserTypeLabel({ signedIn: false, membership: { plan: "admin" } }, "zh"), "游客");
});

test("My Space taxonomy editing follows local, authenticated cloud, and All capabilities", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /canEditLocalTaxonomy = sourceFilter === "local"/);
  assert.match(shell, /canEditCloudTaxonomy = sourceFilter === "cloud" && online && Boolean\(authenticatedOwnerContext\)/);
  for (const prop of ["onCreateSubcategory", "onRenameSubcategory", "onDeleteSubcategory", "onCreateGroup", "onRenameGroup", "onDeleteGroup"]) {
    assert.match(shell, new RegExp(`${prop}=\\{canEditLocalTaxonomy \\|\\| canEditCloudTaxonomy`));
  }
  assert.match(shell, /sourceFilter === "local"[\s\S]*createLocalTaxonomyItem[\s\S]*renameLocalTaxonomyItem[\s\S]*deleteLocalTaxonomyItem/);
  assert.match(shell, /screen\.kind === "list" && auth\.status === "signed-out" && !hasAuthenticatedIdentity \? \(\s*<AndroidBrandIntroduction/);
  assert.match(shell, /sourceFilter === "cloud" && online && authenticatedOwnerContext\?\.userId[\s\S]*createCloudProjectTaxonomy[\s\S]*renameCloudProjectTaxonomy[\s\S]*deleteCloudProjectTaxonomy/);
  assert.match(shell, /const updated = await loadCloudProjectTaxonomy\(userId\);\s*if \(getAndroidAuthSnapshot\(\)\.sessionUserId !== userId\) return false;\s*setCloudTaxonomy\(updated\);\s*void loadCloudList\(userId\);/);
  assert.match(shell, /await loadList\(ownerContext\)/);
  assert.match(shell, /showConnectivityNotice=\{false\}/);
  assert.match(shell, /showSubcategoryRow=\{sourceFilter !== "all" && categoryFilter !== "all"/);
  assert.doesNotMatch(shell, /联网后可编辑云端分组/);
  assert.doesNotMatch(shell.slice(shell.indexOf("async function mutateWorkspaceTaxonomy("), shell.indexOf("const cloudSourceCount")), /\bprompt\(/);
});

test("authenticated owner hard-gates sync, pending creation and private cache routes", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(
    shell,
    /authenticatedOwnerContext\.userId !== cloudUserId[\s\S]*?return;/,
  );
  assert.doesNotMatch(shell, /preparePendingCloudSyncQueue/);
  assert.match(shell, /syncAndroidPendingCloudArchive\(\{\s*localArchiveId, targetRecordId: recordId/);
  assert.match(shell, /syncAndroidAllPendingCloudArchives\(\{ ownerContext: authenticatedOwnerContext/);
  assert.match(shell, /projectCreationDestinations\(online, auth\.status === "signed-in", localSpaceEnabled, offlineOwnerRead\)/);
  assert.match(shell, /getCloudOfflineCacheByCloudSource\(archiveId, readOwnerContext\)/);
  assert.match(shell, /if \(confirmedRejection \|\| !readOwnerContext\?\.userId\) return <ArchiveProjectDetailStatus/);
  assert.match(shell, /cached\.archive\.local_owner_user_id === readOwnerContext\.userId/);
  assert.match(shell, /resolveAuthenticatedOwnerContext\(auth, ownerContext\)/);
});

test("signed-out archive routing keeps local-only detail but excludes private cache", () => {
  const local = {
    id: "local-a",
    local_role: "local-project",
    source_cloud_archive_id: null,
  };
  assert.deepEqual(
    resolveAndroidArchiveScreen({
      online: false,
      archiveId: local.id,
      cloudUserId: null,
      cloudArchives: [],
      activityOwnerUserId: null,
      hasPublicFeedItem: false,
      ownedLocalArchives: [local],
    }),
    { kind: "local-detail", archiveId: local.id },
  );
  assert.deepEqual(
    resolveAndroidArchiveScreen({
      online: false,
      archiveId: "cloud-a",
      cloudUserId: null,
      cloudArchives: [],
      activityOwnerUserId: null,
      hasPublicFeedItem: false,
      ownedLocalArchives: [local],
    }),
    { kind: "need-network" },
  );
});
