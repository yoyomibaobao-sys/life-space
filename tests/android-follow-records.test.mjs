import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const root = fileURLToPath(new URL("../", import.meta.url));
const bundle = await build({ entryPoints:[root+"lib/android-follow-records.ts"], bundle:true,
  write:false, platform:"node", format:"esm", alias:{"@":root} });
const load = tag => import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")+"#"+tag);
const { projectUnread, projectReads, markProjectRead, subscribeProjectReads } = await load("session");
const start = "2026-09-30T09:09:00", last = "2026-12-07T15:50:00", now = "2026-12-27T21:00:00";


test("record reads notify a mounted feed, survive restart, never move backwards or leak across users", async () => {
  const db = new Map();
  globalThis.window = { localStorage:{ getItem:k=>db.get(k), setItem:(k,v)=>db.set(k,v) } };
  let updates=0;
  const stop = subscribeProjectReads(()=>updates++);
  try {
    assert.equal(projectUnread(projectReads("a"),"p",last,start),true);
    markProjectRead("a","p",last);
    markProjectRead("a","p",start);
    assert.equal(updates,1);
    assert.equal(projectUnread(projectReads("a"),"p",last,start),false);
    assert.equal(projectUnread(projectReads("a"),"p",now,start),true);
    assert.equal(projectUnread(projectReads("a"),"p",last,now),false);
    assert.equal(projectUnread(projectReads("a"),"q",last,start),true);
    assert.equal(projectUnread(projectReads("b"),"p",last,start),true);
    const restarted=await load("restart");
    assert.equal(projectUnread(restarted.projectReads("a"),"p",last,start),false);
    stop();
    window.localStorage.setItem=()=>{throw Error("storage full")};
    markProjectRead("a","p",now);
    assert.equal(projectUnread(projectReads("a"),"p",now,start),false);
    assert.equal(updates,1);
  } finally {stop();delete globalThis.window;}
});

test("only visible loaded public records count, not hidden preloads or navigation taps", () => {
  const read = path => readFileSync(root+path,"utf8");
  const detail = read("components/archive-ui/ReadonlyPublicProjectDetail.tsx");
  assert.ok(detail.includes('if (onReady || loading || error || tab !== "records"'));
  assert.ok(detail.includes('markProjectRead(currentUserId, item.archive_id, latestVisibleTime)'));
  const follow=read("app/follow/page.tsx");
  assert.ok(follow.includes('if (!app) markRead('));
  assert.ok(follow.includes("getDurationDays(archive.created_at, archive.ended_at, archive.status)"));
});
