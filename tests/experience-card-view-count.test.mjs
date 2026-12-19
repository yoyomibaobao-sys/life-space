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
  assert.match(web, /durationSeconds=\{videoStatus.durationSeconds\}/);
  assert.match(web, /webStats=\{!routerless\}/);
  assert.match(interactions, /styles.actionRow[\s\S]*?name="clock"[\s\S]*?时长[\s\S]*?formatCompactPlaybackDuration[\s\S]*?name="view"[\s\S]*?viewCount/);
  assert.match(interactions, /webStats \|\| appMetrics \? "follow"[\s\S]*?name="helpful"[\s\S]*?name="comment"/);
  assert.match(app, /播放时长：[^\n]*formatCompactPlaybackDuration/);
  assert.match(web, /routerless && <OverviewItem[^]*?播放时长：[^]*?formatCompactPlaybackDuration\(videoStatus.durationSeconds\)/);
});

test("web and Android details record the view and Android displays it first", () => {
  assert.match(types, /view_count\?: number \| string \| null/);
  assert.match(data, /increment_experience_card_view_count/);
  assert.match(web, /incrementExperienceCardViewCount\(id\)/);
  assert.match(app, /incrementExperienceCardViewCount\(cardId\)/);
  assert.match(app, /<ExperienceCardInteractions[^]*?viewCount=\{viewCount/);
  const row = readFileSync("components/experience-card/ExperienceCardInteractions.tsx", "utf8").split(") : appMetrics && (")[1];
  assert.match(row, /name="view"[^]*?viewCount[^]*?name="follow"[^]*?summary.bookmarkCount/);
});
