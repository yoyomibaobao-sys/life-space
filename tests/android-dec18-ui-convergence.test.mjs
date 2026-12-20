import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const read = path => readFileSync(path, "utf8");

test("Android discovery uses an ended icon and preserves web text and administrator long press", () => {
  const card = read("components/discover/DiscoverProjectCard.tsx");
  assert.match(card, /\(web \|\| app\) && <HelpMark/);
  assert.match(card, /ownerRow[\s\S]*?archive_ended_at && \(web \? <span className=\{styles.endedLabel\}>\{t.archive_workspace.ended\}<\/span> : <EndedMark \/>/);
  assert.match(card, /onPointerDown/);
  assert.match(card, /review\.change/);
});

test("Android followed project puts category control on the footer and hides follow count", () => {
  const card = read("components/follow/FollowProjectTile.tsx");
  assert.match(card, /followerCount=\{app \? undefined : item\.followerCount\}/);
  assert.match(card, /ownerRow[\s\S]*?app && actions && <span className=\{tile.inlineActions\}/);
  assert.match(card, /feed.imageMeta[\s\S]*?app &&[\s\S]*?tile.imageHelp.*HelpMark[\s\S]*?feed.imageTitleArea/);
  assert.match(card, /web-feed-stats[\s\S]*?web && <HelpMark[\s\S]*?app && .*<EndedMark [^]*?feed.ownerRow/);
  assert.doesNotMatch(card.slice(card.indexOf("feed.ownerRow")), /<EndedMark/);
});
test("Android experience details use compact comment interaction, playback metadata and real view count", () => {
  const detail = read("components/experience-card/AndroidExperienceCardDetail.tsx");
  const interactions = read("components/experience-card/ExperienceCardInteractions.tsx");
  const player = read("components/experience-card/PublicExperiencePlayer.tsx");
  assert.match(detail, /bookmarkTarget=\{bookmarkTarget\}/);
  assert.match(detail, /androidDetail\s+bookmarkTarget=[^\n]+\s+viewCount=\{viewCount/);
  assert.match(interactions, /data-app-metrics=[^]*?t\.meta\.views[^]*?name="follow"[^]*?name="helpful"[^]*?name="comment"/);
  assert.match(detail, /getExperienceCardVideoDuration\(scenes\)/);
  assert.match(detail, /incrementExperienceCardViewCount/);
  assert.match(detail, /viewCount/);
  assert.match(interactions, /compactDetail = webDetail \|\| androidDetail/);
  assert.match(interactions, /isPublic && !compactDetail/);
  assert.match(player, /appFullscreen && currentScene.kind === "record" && currentScene.imageIndex !== null/);
});
