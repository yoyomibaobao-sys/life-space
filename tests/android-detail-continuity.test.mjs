import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { withDetailDeadline } from "../lib/android-detail-load.ts";

const read = path => readFileSync(path, "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const compile = code => ts.transpileModule(code, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS
} }).outputText;

test("personal card renders before identity and membership, ignoring late access after navigation", async () => {
  const src = read("app/experience-cards/[id]/page.tsx");
  const body = src.slice(src.indexOf("  async function reload("), src.indexOf("  useEffect(() => {", src.indexOf("  async function reload(")));
  let identity, permission;
  const user = new Promise(resolve => { identity = resolve; });
  const allowed = new Promise(resolve => { permission = resolve; });
  const state = { loading: true, detail: null, manage: false };
  const ctx = {
    routerless: true, id: "card", loadEpoch: { current: 0 }, countedViewCardRef: { current: null },
    withDetailDeadline, supabase: { auth: { getUser: () => user }, rpc: () => allowed },
    loadExperienceCard: async () => ({ card: { id: "card", user_id: "owner" } }),
    setLoading: v => state.loading = v, setDetail: v => state.detail = v,
    setViewerId: v => state.viewer = v, setCanManageExistingCard: v => state.manage = v,
    setMembership() {}, setViewCount() {}, normalizeMembershipRpcResult: v => v,
  };
  const reload = new Function(...Object.keys(ctx), compile(body) + "\nreturn reload;")(...Object.values(ctx));
  const request = reload();
  await tick();
  assert.equal(state.detail.card.id, "card");
  assert.equal(state.loading, false);
  assert.equal(state.manage, false);
  identity({ data: { user: { id: "owner" } } });
  await tick();
  assert.equal(state.viewer, "owner");
  assert.equal(state.manage, false);
  ctx.loadEpoch.current++;
  permission({ data: true });
  await request;
  assert.equal(state.manage, false);
});

test("market displays the permitted row during slow authentication, without owner actions", async () => {
  const source = read("lib/market-detail-loader.ts");
  const exports = {};
  new Function("exports", "require", compile(source))(exports, () => ({ resolveMediaDisplayPairs: async () => [] }));
  let finish;
  const auth = new Promise(resolve => { finish = resolve; });
  const client = { auth: { getUser: () => auth }, from(name) {
    return { select() { return this; }, eq() { return this; }, order() { return this; },
      async maybeSingle() { return { data: name === "market_posts" ? { id: "m", user_id: "u", status: "ended", description: "body" } : null }; } };
  } };
  let early;
  const request = exports.loadMarketPostDetail(client, "m", value => early = value);
  await tick();
  assert.equal(early.item.description, "body");
  assert.equal(early.currentUserId, null);
  finish({ data: { user: { id: "u" } } });
  assert.equal((await request).currentUserId, "u");
});

test("Android offline branches keep search, user tabs and edit navigation outside unavailable content", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /<DiscoverSearchPage initialSearch=[^]*?offlineContent=/);
  assert.match(shell, /<UserSpaceContent mobileMode[^]*?offlineContent=/);
  assert.match(shell, /data-android-shell-page="market-edit">\s*<MobilePageHeaderView[^]*?online \? <EditMarketPostContent/);
  assert.match(read("components/user-space/UserSpaceContent.tsx"), /<UserSpaceHeader[^]*?<nav data-web-primary-rail="user"[^]*?offline \? offlineContent/);
  assert.match(read("app/discover/search/page.tsx"), /<DiscoverSearchHeader[^]*?offlineContent \?\? <main/);
  assert.match(read("mobile-offline-src/SimilarRecords.tsx"), /className="similar-title"[^]*?offlineContent \?\?/);
});

test("public project publishes verified text before image resolution and retains it on image error", () => {
  const src = read("components/archive-ui/ReadonlyPublicProjectDetail.tsx");
  assert.match(src, /eq\("is_public", true\)[^]*?eq\("visibility", "public"\)[^]*?setRecords\(buildRecords\(new Map\(\)\)\)[^]*?setLoading\(false\)[^]*?attachMediaDisplayUrls\(supabase/);
  assert.match(src, /if \(!cancelled && textReady\) setMediaFailed\(true\)/);
});
