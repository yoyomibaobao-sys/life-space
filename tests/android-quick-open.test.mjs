import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = path => readFileSync(path, "utf8");
const compile = source => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;

test("verification script shares a single download and a failed script can be replaced", () => {
  const text = read("components/auth/TurnstileChallengeView.tsx");
  const source = text.slice(text.indexOf("const SCRIPT_ID"), text.indexOf("export default function"));
  let script, downloads = 0;
  const document = {
    getElementById: () => script,
    createElement: () => Object.assign(new EventTarget(), { remove() { script = null; } }),
    head: { appendChild(node) { script = node; downloads++; } },
  };
  const context = { exports: {}, document, window: {} };
  vm.runInNewContext(compile(source), context);
  const prepare = context.exports.prepareVerificationScript;
  assert.equal(prepare(), prepare());
  assert.equal(downloads, 1);
  script.dispatchEvent(new Event("error"));
  prepare();
  assert.equal(downloads, 2);
  context.window.turnstile = {};
  prepare();
  assert.equal(downloads, 2);
});

const controller = read("components/archive-ui/CloudArchiveDetailController.tsx");
const body = controller.slice(controller.indexOf("  useEffect(() => {\n    if (!reviewId"), controller.indexOf("  useEffect(() => {\n    if (!hasLiveAccess() || !addRecordRequest"));
function review(recovery) {
  const events = [], auth = {};
  let cleanup;
  const context = {
    reviewId: "one", userId: "owner", archiveId: "archive", suspended: false, addOpen: false,
    status: "ready", hasLiveAccess: () => true, auth, getAndroidAuthSnapshot: () => auth,
    reviewAttempt: 0, useEffect(fn) { cleanup = fn(); },
    peekCloudPickerResume: () => ({requestId:"one", phase:"reconcile-only"}),
    readRecovery: async () => recovery, completeRecovery: async () => {
      events.push("verify");
      return {phase:"media-confirmed"};
    },
    clearCloudPickerResume: (...args) => events.push(args.join("/")),
    eraseRecovery: async () => events.push("erase"),
    setPublicationReconciliationState: next => events.push(next),
    reload: async () => events.push("reload"), notifyCache: {current: async () => events.push("refresh")},
  };
  const run = () => vm.runInNewContext(compile(body), context);
  run();
  return { events, run, context, cancel: () => cleanup() };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test("missing receipt never clears the upload guard or retries publication", async () => {
  const result = review({recordId:"uncertain"});
  await flush();
  assert.deepEqual(result.events, ["checking","no-receipt"]);
});
test("restarted review verifies once, clears the matching marker before erasing proof and refreshes", async () => {
  const result = review({recordId:"original", recordProof:"create-receipt"});
  result.cancel();
  result.run();
  await flush();
  assert.deepEqual(result.events, ["checking","checking","verify","owner/archive/one","idle","erase","reload","refresh"]);
});
test("superseded uploads and session changes retain the original receipt", async () => {
  for (const key of ["peekCloudPickerResume","getAndroidAuthSnapshot"]) {
    const result = review({recordId:"original", recordProof:"create-receipt"});
    result.context[key] = () => ({requestId:"replacement", phase:"reconcile-only"});
    await flush();
    assert.deepEqual(result.events, ["checking"]);
  }
});
