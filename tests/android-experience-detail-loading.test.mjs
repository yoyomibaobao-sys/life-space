import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withDetailDeadline } from "../lib/android-detail-load.ts";

const source = readFileSync("components/experience-card/AndroidExperienceCardDetail.tsx", "utf8");
const header = readFileSync("components/mobile/MobilePageHeaderView.tsx", "utf8");
const effects = source.slice(source.indexOf("  useEffect(() => {"), source.indexOf("  const preview ="));

function mount(load) {
  const callbacks = [];
  const state = { detail: null, loading: true, failed: false };
  const useEffect = fn => callbacks.push(fn());
  const supabase = { auth: { getSession: () => new Promise(() => {}) } };
  const execute = new Function("useEffect", "supabase", "loadExperienceCard", "cardId", "loadAttempt", "withDetailDeadline", "setViewerId", "setLoading", "setFailed", "setDetail", "setViewCount", "countedViewCardRef", "incrementExperienceCardViewCount", effects);
  execute(useEffect, supabase, load, "card", 0, request => withDetailDeadline(request, 5), () => {}, value => state.loading = value, value => state.failed = value, value => state.detail = value, () => {}, { current: null }, async () => null);
  return { state, unmount: () => callbacks.forEach(fn => fn()) };
}

test("experience detail renders complete data without waiting for user metadata", async () => {
  const card = { card: { view_count: 2 }, records: [], isPubliclyAvailable: true };
  const mounted = mount(async () => card);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(mounted.state.detail, card);
  assert.equal(mounted.state.loading, false);
  assert.equal(mounted.state.failed, false);
  mounted.unmount();
});

test("stalled detail leaves the image-only loading state, ignores stale responses, and can retry", async () => {
  let resolve;
  const old = mount(() => new Promise(r => { resolve = r; }));
  await new Promise(resolve => setTimeout(resolve, 12));
  assert.equal(old.state.loading, false);
  assert.equal(old.state.failed, true);
  resolve({ card: { view_count: 0 } });
  await Promise.resolve();
  assert.equal(old.state.detail, null);
  assert.match(source, /setLoadAttempt\(attempt => attempt \+ 1\)/);
  assert.match(source, /\[cardId, loadAttempt\]/);
  old.unmount();
});

test("owner and public experience loading frames have no visible progress bar", () => {
  const owner = readFileSync("app/experience-cards/[id]/page.tsx", "utf8");
  const overview = readFileSync("components/experience-card/ExperienceOverview.tsx", "utf8");
  for (const field of ["user", "project", "system_name", "records", "created"]) assert.ok(overview.includes("label={labels." + field + "}"));
  assert.match(overview, /播放时长/);
  for (const frame of [owner, source]) {
    assert.match(frame, /aria-busy="true"/);
    assert.match(frame, /initialCard\?\.id === (cardId|id)/);
    assert.match(frame, /<ExperiencePreviewFields item=\{item\}/);
    assert.doesNotMatch(frame, /<progress\b|role="progressbar"|正在加载经验卡详情/);
  }
});

test("only experience detail opts into wrapping the complete title", () => {
  assert.match(source, /titleText=\{title\}\s+wrapTitle/);
  assert.match(header, /wrapTitle = false/);
  assert.match(header, /wrapTitle \? \{ \.\.\.titleStyle,[^\n]*whiteSpace: "normal", overflowWrap: "anywhere"/);
  assert.match(source, /role="status"/);
  assert.match(source, /<OverviewItem[^]*?<ExperienceCardTimeline/);
});
