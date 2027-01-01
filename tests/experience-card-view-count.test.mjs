import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync("supabase/migrations/20261219033000_experience_card_view_count.sql", "utf8");
const types = readFileSync("lib/experience-card-types.ts", "utf8");
const data = readFileSync("lib/experience-cards.ts", "utf8");
const app = readFileSync("components/experience-card/AndroidExperienceCardDetail.tsx", "utf8");
const web = readFileSync("app/experience-cards/[id]/page.tsx", "utf8");

test("experience card views count only public detail opens and exclude the owner", () => {
  assert.match(migration, /add column if not exists view_count bigint not null default 0/i);
  assert.match(migration, /c\.status = 'published'/);
  assert.match(migration, /a\.is_public = true/);
  assert.match(migration, /auth\.uid\(\) = owner_id[\s\S]*?return current_count/);
  assert.match(migration, /set view_count = view_count \+ 1/);
  assert.match(migration, /grant execute[\s\S]*?to anon, authenticated, service_role/);
  assert.match(migration, /increment_archive_view_count[\s\S]*?auth\.uid\(\) = owner_id/);
  assert.match(migration, /increment_market_post_view_count[\s\S]*?auth\.uid\(\) = owner_id/);
});

test("detail playback duration uses the player and views belong to interactions, not records", () => {
  const panel = readFileSync("components/experience-card/ExperienceCardVideoPanel.tsx", "utf8");
  const interactions = readFileSync("components/experience-card/ExperienceCardInteractions.tsx", "utf8");
  assert.match(panel, /durationSeconds: duration,/);
  assert.equal(web.match(/onStatusChange=\{setVideoStatus\}/g)?.length, 2);
  assert.doesNotMatch(web.split("const recordSummary = [")[1].split("]")[0], /viewCount|浏览/);
  assert.match(web, /formatCompactPlaybackDuration\(videoStatus.durationSeconds\)/);
  assert.match(web, /webStats=\{!routerless\}/);
  assert.match(interactions, /styles.metrics[^]*?t\.meta\.views[^]*?name=\{androidDetail \? "user" : "follow"\}[^]*?name="helpful"[^]*?styles.actionRow[^]*?name="comment"/);
  assert.doesNotMatch(interactions.split("<div className={styles.actionRow}>")[1], /summary.helpfulCount|summary.bookmarkCount|durationSeconds/);
  assert.match(app, /播放时长[^\n]*formatCompactPlaybackDuration/);
  assert.match(web, /播放时长[^]*?formatCompactPlaybackDuration\(videoStatus.durationSeconds\)[^]*?t.experience.created/);
  assert.match(web, /readerActionRowStyle[^]*?<ExperienceCardInteractions[^]*?<\/article>/);
  assert.match(app, /ref=\{setStatsTarget\}[^]*?<PublicExperiencePlayer[^]*?<OverviewItem[^]*?<ExperienceCardInteractions/);
});

test("web and Android details record the view and Android displays it first", () => {
  assert.match(types, /view_count\?: number \| string \| null/);
  assert.match(data, /increment_experience_card_view_count/);
  assert.match(web, /incrementExperienceCardViewCount\(id\)/);
  assert.match(app, /incrementExperienceCardViewCount\(cardId\)/);
  assert.match(app, /<ExperienceCardInteractions[^]*?viewCount=\{viewCount/);
  const row = readFileSync("components/experience-card/ExperienceCardInteractions.tsx", "utf8").split("className={styles.metrics}")[1];
  assert.doesNotMatch(row.split("name={androidDetail")[0], /name="(?:view|eye)"/);
  assert.match(row, /t\.meta\.views[^]*?viewCount[^]*?name=\{androidDetail \? "user" : "follow"\}[^]*?summary.bookmarkCount/);
});

test("Only other public cards expose one Helpful action in the web title or Android stats row", () => {
  const code = readFileSync("components/experience-card/ExperienceCardInteractions.tsx", "utf8");
  const [metrics, actions] = code.split("<div className={styles.actionRow}>");
  assert.match(metrics, /styles.metrics[^]*?summary.helpfulCount/);
  assert.doesNotMatch(metrics.split("className={styles.metrics}")[1].split("</div>")[0], /<button/);
  assert.match(metrics, /const helpfulButton = isPublic && !isOwner[^]*?aria-pressed=\{summary.helpfulByMe\}[^]*?toggleHelpful\(\)[^]*?"helpful-filled" : "helpful"[^]*?t.experience.helpful/);
  assert.match(metrics, /bookmarkTarget && !isOwner && isPublic && createPortal[^]*?toggleBookmark\(\)[^]*?webStats && helpfulButton[^]*?<CardMetrics[^]*?summary=[^]*?appMetrics && helpfulButton/);
  assert.doesNotMatch(actions, /summary.helpfulCount|toggleHelpful/);
  assert.match(actions, /name="comment"/);
});
