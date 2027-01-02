import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n","\n");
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
    useEffect(fn) { cleanup = fn(); },
    peekCloudPickerResume: () => ({requestId:"one", phase:"reconcile-only"}),
    readRecovery: async () => recovery, completeRecovery: async () => {
      events.push("verify");
      return {phase:"media-confirmed"};
    },
    clearCloudPickerResume: (...args) => events.push(args.join("/")),
    eraseRecovery: async () => events.push("erase"),
    reload: async () => events.push("reload"), notifyCache: {current: async () => events.push("refresh")},
  };
  const run = () => vm.runInNewContext(compile(body), context);
  run();
  return { events, run, context, cancel: () => cleanup() };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test("missing receipt never clears the upload guard or retries publication", async () => {
  assert.doesNotMatch(controller, /缺少回执|No upload receipt/);
  assert.doesNotMatch(controller, /核对并补图|statusNotice=|collapseReview/);
  const result = review({recordId:"uncertain"});
  await flush();
  assert.deepEqual(result.events, []);
});
test("restarted review verifies once, clears the matching marker before erasing proof and refreshes", async () => {
  const result = review({recordId:"original", recordProof:"create-receipt"});
  result.cancel();
  result.run();
  await flush();
  assert.deepEqual(result.events, ["verify","owner/archive/one","erase","reload","refresh"]);
});
test("superseded uploads and session changes retain the original receipt", async () => {
  for (const key of ["peekCloudPickerResume","getAndroidAuthSnapshot"]) {
    const result = review({recordId:"original", recordProof:"create-receipt"});
    result.context[key] = () => ({requestId:"replacement", phase:"reconcile-only"});
    await flush();
    assert.deepEqual(result.events, []);
  }
});

test("fallback covers are scoped to one session and never written to disk", () => {
  const store = new Map();
  const auth = {status:"signed-in", verification:"verified", sessionUserId:"one"};
  const api = {};
  vm.runInNewContext(compile(read("lib/android-first-screen.ts")), {
    exports: api,
    require: () => ({ getAndroidAuthSnapshot: () => auth, resolveAndroidReadOwner: () => ({userId:auth.sessionUserId}) }),
    window: {navigator: {onLine:true}},
    localStorage: {getItem:key=>store.get(key),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
  });
  const cache = api.firstScreen("one","zh","my-experience");
  const cards = [{id:"id",coverUrl:"private-cover",thumbnailUrl:null}];
  cache.save(api.previewExperienceCards(cards), cards);
  const market = api.firstScreen("one","zh","market");
  market.save({items:[]}, {items:["private-cover"]});
  assert.equal(market.read().items[0], "private-cover");
  assert.equal(cache.read()[0].coverUrl,"private-cover");
  assert.doesNotMatch([...store.values()].join(""),/private-cover/);
  auth.sessionUserId="two";
  assert.equal(market.read(),undefined);
  assert.equal(cache.read(),undefined);
  auth.sessionUserId="one";
  cache.clear();
  assert.equal(cache.read(),undefined);
  assert.equal(market.read().items[0], "private-cover");
  api.clearFirstScreens();
  assert.notEqual(market.read()?.items[0], "private-cover");
});

test("Android opens details immediately with a back action and no horizontal cover", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.doesNotMatch(shell, /setStaged|pendingPublicSource|onReady=\{reveal\}/);
  assert.match(shell, /setScreen\(\{ kind: "public-detail" \}\)/);
  assert.match(read("components/archive-ui/ReadonlyPublicProjectDetail.tsx"), /<DetailFrame title=\{item.archive_title\} onBack=\{onBack\}/);
  assert.doesNotMatch(shell, /cover: liveCloudCardImageUrl\(openingProject\)|重新核验|正在核验云空间|云端连接已恢复/);
  assert.doesNotMatch(read("components/archive-ui/ReadonlyPublicProjectDetail.tsx"), /<img src=\{item.display_image_url\}/);
  assert.match(shell, /useLayoutEffect\(\(\) => \{\s*const top = pendingScroll.current/);
});

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

test("space covers render a known URL immediately and reserve empty slots only while pending", () => {
  const text = read("components/project/ProjectSummaryCard.tsx");
  const source = text.slice(text.indexOf("function StableProjectCover"), text.indexOf("function getInlineTaxonomyAction"));
  const context = { React, useState: React.useState, useRef: React.useRef, useEffect: React.useEffect,
    styles: { image: "image" }, UiIcon: () => React.createElement("i") };
  const component = vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
  }).outputText + "\nStableProjectCover", context);
  const render = (cover, pending = false) => renderToStaticMarkup(React.createElement(component, { cover, pending }));
  assert.match(render({ kind: "url", url: "/cover.jpg" }), /<img[^>]*src="\/cover.jpg"/);
  assert.doesNotMatch(render(null, true), /<i[ >]/);
  assert.doesNotMatch(render({ kind: "blob", blob: new Blob() }), /<i[ >]/);
  assert.match(render(null), /<i>/);
});

test("short project returns retain the list only inside the verified owner scope", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /const projectScope = online && cloudUserId && auth.verification === "verified" && !auth.explicitSignedOut/);
  assert.match(shell, /keepProjects && readOwnerContext\?\.userId === cloudUserId && cloudReadable/);
  assert.match(shell, /hidden=\{screen.kind !== "list"\} data-android-shell-page="personal-space"/);
});

test("only a real gallery interruption can reopen a project editor on load", async () => {
  const from = controller.indexOf("const picker = isAndroidRecordGallery()");
  const until = controller.indexOf("if (!accept()) return;",controller.indexOf("setAddOpen(true);",from));
  assert.ok(from > 0 && until > from);
  const run = compile("(async () => {" + controller.slice(from, until) + "})()");
  for (const phase of ["submitting-unknown", "reconcile-only", "selected"]) {
    let opens = 0;
    await vm.runInNewContext(run, {
      userId:"u", archiveId:"a", isAndroidRecordGallery:()=>true,
      peekCloudPickerResume:()=>({phase}), accept:()=>true,
      supabase:{auth:{getUser:async()=>({data:{user:{id:"u"}}})}},
      setTab(){},setAddOpen(){opens++},
    });
    assert.equal(opens, phase === "selected" ? 1 : 0);
  }
});

test("restoring an unsent single photo requires the exact pre-create failure, owner and request", async () => {
  const form = read("app/archive/[id]/AddRecord.tsx");
  const start = form.indexOf('if (interrupted.phase === "submitting-unknown" && publicationAccess');
  const end = form.indexOf('if (interrupted.phase === "submitting-unknown" ||', start);
  assert.ok(start > 0 && end > start);
  const run = compile("(async () => {" + form.slice(start,end) + "})()");
  for (const scenario of ["preflight", "receipt", "other", "auto", "stale", "network"]) {
    const files = [];
    await vm.runInNewContext(run,{
      File, interrupted:{phase:"submitting-unknown",requestId:"r"}, archiveId:"a",
      restored:{text:"test",previousPhotoCount:1},autoSubmit:scenario === "auto",
      publicationAccess:{},user:{id:"u"},disposed:false, membershipScope:{current:{live:true}},
      publicationAccessRef:{current:{ownerId:scenario==="other"?"v":"u",isCurrent:()=>true}},
      readRecovery:async()=>({phase:"media-unknown",lastError:scenario==="network"?"network":"publication_authority_changed",
        recordId:scenario==="receipt"?"id":null,note:"test",photos:[{image:new Blob(["abc"]),originalName:"test.jpg"}]}),
      peekCloudPickerResume:()=>({requestId:scenario==="stale"?"s":"r"}),
      restoredUnsent:{current:null},appendFiles:next=>files.push(...next),setSubmissionNeedsReview(){},
    });
    assert.equal(files.length, scenario === "preflight" ? 1 : 0);
  }
});

test("Android feed previews accelerate online opens only for the same verified owner and filters", () => {
  const store = new Map();
  const auth = { status: "signed-in", verification: "verified", sessionUserId: "one" };
  const api = {}, navigator = { onLine: true };
  let now = 1000;
  vm.runInNewContext(compile(read("lib/android-first-screen.ts")), {
    exports: api, Date: { now: () => now }, window: { navigator },
    require: () => ({ getAndroidAuthSnapshot: () => auth, resolveAndroidReadOwner: () => ({ userId: auth.sessionUserId ?? auth.offlineReadOwner?.userId }) }),
    localStorage: {getItem:key=>store.get(key),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}
  });
  const source = read("mobile-offline-src/main.tsx");
  const key = new Function("auth","cloudUserId","language","activityFilterMode","activityHelpOnly",
    source.slice(source.indexOf("const activityScope ="),source.indexOf("const activityPreview =")) + "return activityScope;");
  const scope = () => key(auth, "one", "zh", "all", false);
  const pages = [scope(), "discover-experience", "following", "following-experience", "following-videos", "market"];
  const cache = page => api.firstScreen("one","zh",page);
  for (const page of pages) cache(page).save(["card"]);
  navigator.onLine = false;
  Object.assign(auth, { status:"offline-owner-read", verification:"offline-owner-read", sessionUserId:null, offlineReadOwner:{userId:"one"} });
  assert.notEqual(scope(), pages[0]);
  for (const page of pages) assert.equal(cache(page).read(), undefined);
  navigator.onLine = true;
  for (const page of pages) assert.equal(cache(page).read(), undefined);
  Object.assign(auth, {status:"signed-in", verification:"verified", sessionUserId:"one"});
  now += 301000;
  assert.equal(cache(key(auth,"one","zh","all",true)).read(), undefined);
  for (const page of pages) {
    navigator.onLine = false;
    cache(page).save([]);
    assert.equal(cache(page).read(), undefined);
    navigator.onLine = true;
    assert.equal(cache(page).read()[0], "card");
    assert.equal(api.firstScreen("one","en",page).read(), undefined);
    auth.sessionUserId = "two";
    assert.equal(cache(page).read(), undefined);
    auth.sessionUserId = "one";
    auth.explicitSignedOut = true;
    assert.equal(cache(page).read(), undefined);
    auth.explicitSignedOut = false;
  }
  now += 86400000;
  for (const page of pages) assert.equal(cache(page).read(), undefined);
});

test("near-end observer waits for scrolling and stops before requesting the next batch", () => {
  let callback, stops = 0, loads = 0;
  const api = {};
  vm.runInNewContext(compile(read("lib/android-first-screen.ts")), {
    exports: api, require: () => ({}),
    IntersectionObserver: class {
      constructor(fn, options) { callback = fn; assert.match(options.rootMargin, /480px/); }
      observe() {}
      disconnect() { stops++; }
    }
  });
  const stop = api.observeFeedEnd({}, () => { assert.equal(stops, 1); loads++; });
  callback([{isIntersecting:false}]);
  assert.equal(loads, 0);
  callback([{isIntersecting:true}]);
  assert.equal(loads, 1);
  stop();
  assert.equal(stops, 2);
});
