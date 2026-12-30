import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const component = compile("../mobile-offline-src/PullRefresh.tsx");
const refreshSource = compile("../lib/android-list-refresh.ts");

function setup(page, online = true) {
  const document = new EventTarget();
  const window = Object.assign(new EventTarget(), { scrollY: 0 });
  const messages = [];
  let busy = false, cleanup, mounted = false;
  const react = {
    useState: () => [busy, value => { busy = value; }],
    useEffect: effect => { if (!mounted) { mounted = true; cleanup = effect(); } },
  };
  const refresh = {};
  class CustomEvent extends Event {
    constructor(type, options) { super(type); this.detail = options.detail; }
  }
  new Function("exports", "require", "window", "CustomEvent", refreshSource)(refresh, () => react, window, CustomEvent);
  const exports = {};
  new Function("exports", "require", "window", "document", component)(exports, name => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return { jsx: (type, props) => ({ type, props }) };
    if (name === "../lib/android-list-refresh") return refresh;
    if (name === "@/components/Toast") return { showToast: message => messages.push(message) };
    throw Error(name);
  }, window, document);
  const render = () => exports.default({ page, online, english: false });
  render();
  const target = { scrollTop: 0, matches: () => false, parentElement: null };
  function touch(type, x, y) {
    const point = { clientX: x, clientY: y };
    // The component walks the touched element's ancestor chain.
    const event = Object.assign(new Event(type), { touches: type === "touchend" ? [] : [point], changedTouches: [point] });
    Object.defineProperty(event, "target", { value: target });
    document.dispatchEvent(event);
  }
  function pull(x = 0, y = 90) { touch("touchstart", 0, 0); touch("touchmove", x, y); touch("touchend", x, y); }
  return { render, pull, window, messages, listen: refresh.listenForRefresh, unmount: () => cleanup?.() };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

for (const page of ["activity", "experience", "following", "market"]) {
  test(`${page}: original progress appears only for manual refresh and clears on completion`, async () => {
    const h = setup(page);
    let finish, calls = 0;
    h.listen(page, () => { calls++; return new Promise(resolve => { finish = resolve; }); });
    assert.equal(h.render(), null);
    h.pull(0, 50);
    h.pull(40, 90);
    assert.equal(h.render(), null);
    h.pull();
    assert.equal(h.render().type, "progress");
    assert.equal(h.render().props["aria-label"], "正在刷新");
    h.pull();
    await flush();
    assert.equal(calls, 1);
    finish();
    await flush();
    assert.equal(h.render(), null);
    h.unmount();
  });
}

test("offline, personal space, non-top scroll and failure retain existing behavior", async () => {
  for (const [page, online, scrollY, expected] of [["activity", false, 0, ["未联网"]], ["profile", true, 0, []], ["activity", true, 100, []]]) {
    const h = setup(page, online);
    h.window.scrollY = scrollY;
    let calls = 0;
    h.listen(page, async () => { calls++; });
    h.pull();
    await flush();
    assert.equal(calls, 0);
    assert.equal(h.render(), null);
    assert.deepEqual(h.messages, expected);
    h.unmount();
  }
  const h = setup("market");
  h.listen("market", async () => { throw Error("failed"); });
  h.pull();
  assert.equal(h.render().type, "progress");
  await flush();
  assert.equal(h.render(), null);
  assert.deepEqual(h.messages, ["刷新失败"]);
  h.unmount();
});
