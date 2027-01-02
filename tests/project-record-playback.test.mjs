import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";

const output = await build({ entryPoints: ["lib/project-record-playback.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const p = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].contents).toString("base64")}`);
const image = id => ({ id, type: "image", display_thumb_url: `thumb-${id}`, display_url: `full-${id}` });
const record = (id, day, params = {}) => ({ id, record_time: `2026-12-${String(day).padStart(2, "0")}T12:00:00Z`, visibility: "public", note: "", media: [], ...params });
const archive = { created_at: "2026-12-01T12:00:00Z" };
const cycles = [
  { id: "first", cycle_no: 1, started_at: "2026-12-01T12:00:00Z", status: "ended" },
  { id: "second", cycle_no: 2, started_at: "2026-12-08T12:00:00Z", status: "active", display_name: "第二期" },
];

test("viewer reads only public material in ascending chronological order; owner can read their private record", () => {
  const rows = [record("b", 3), record("private", 2, { visibility: "private" }), record("a", 1), record("missing", 2, { visibility: null })];
  assert.deepEqual(p.projectPlaybackRecords(rows, false).map(r => r.id), ["a", "b"]);
  assert.equal(p.projectPlaybackRecords(rows, true).length, 4);
  assert.equal(rows[0].id, "b");
});
test("current period is default, old and unassigned periods are separate and unsplit projects play all", () => {
  const rows = [record("a", 1, { cycle_id: "first" }), record("b", 8, { cycle_id: "second" }), record("c", 9)];
  assert.deepEqual(p.projectPlaybackPeriods(cycles, rows, true, "zh").map(c => c.id), ["second", "first", p.UNGROUPED_PLAYBACK]);
  assert.deepEqual(p.selectProjectPlaybackRecords(rows, cycles, "second").map(r => r.id), ["b"]);
  assert.deepEqual(p.selectProjectPlaybackRecords(rows, cycles, p.UNGROUPED_PLAYBACK).map(r => r.id), ["c"]);
  assert.equal(p.selectProjectPlaybackRecords(rows, cycles, p.ALL_PLAYBACK).length, 3);
  assert.equal(p.projectPlaybackPeriods(cycles, rows, false, "zh").length, 1);
});
test("text-only pages occupy duration, long text and repeated images do not inflate image progress", () => {
  const rows = [record("intro-text", 1, { note: "只记录文字" }),
    record("photo", 2, { note: "今天记录。".repeat(50), media: [image("a"), image("a"), { ...image("video"), type: "video" }] }),
    record("text", 3, { note: "没有图片的长文字。".repeat(22) }),
    record("last", 4, { media: [image("b"), image("c")] })];
  const scenes = p.buildProjectPlaybackScenes(archive, rows, null, "zh");
  assert.equal(scenes[0].image, null);
  assert.equal(scenes[0].imageIndex, 0);
  assert.ok(scenes[0].duration >= 4.8);
  const photo = scenes.filter(s => s.id.startsWith("photo:"));
  assert.ok(photo.length > 1);
  assert.ok(photo.every(s => s.duration === 3));
  assert.ok(photo.every(s => s.imageIndex === 1 && s.imageCount === 3));
  const text = scenes.filter(s => s.id.startsWith("text:"));
  assert.ok(text.length > 1 && text.every(s => s.image === null && s.imageIndex === 1 && s.duration > 0));
  assert.equal(scenes.at(-1).imageIndex, 3);
  assert.equal(scenes.at(-1).imageCount, 3);
  assert.ok(scenes[0].date.includes("第1天"));
  assert.ok(!scenes.some(s => s.id === "intro" || s.id === "outro"));
});
test("one thousand photos keep only the current image and four upcoming images, and seek is indexed", () => {
  const scenes = p.buildProjectPlaybackScenes(archive, [record("many", 1, { media: Array.from({ length: 1000 }, (_, i) => image(String(i))) })], null, "zh");
  const { duration, ends } = p.projectPlaybackTimeline(scenes);
  assert.equal(scenes.length, 1000);
  assert.equal(duration, 3000);
  assert.equal(p.projectPlaybackIndex(ends, 0), 0);
  assert.equal(p.projectPlaybackIndex(ends, ends[499]), 500);
  assert.equal(p.projectPlaybackIndex(ends, 3), 1);
  assert.equal(p.projectPlaybackIndex(ends, duration), 999);
  assert.equal(p.projectPlaybackImageWindow(scenes, 500).length, 5);
  assert.equal(p.projectPlaybackImageWindow(scenes, 998).length, 2);
  assert.equal(p.projectPlaybackImageWindow(scenes, 500)[0].thumb, "thumb-500");
});
test("record dates match detail day numbers for backdated records and selected periods", () => {
  const rows = [record("old", 1), record("new", 3)];
  const lateArchive = { created_at: "2026-12-09T12:00:00Z" };
  assert.deepEqual(p.buildProjectPlaybackScenes(lateArchive, rows, null, "zh").map(s => s.date.split(" · ")[0]), ["第1天", "第3天"]);
  assert.match(p.buildProjectPlaybackScenes(lateArchive, [rows[1]], rows[0].record_time, "zh")[0].date, /第3天/);
});
test("project details share playback entry, keep admin moderation, and move the existing report picker to footer", () => {
  const read = file => readFileSync(file, "utf8");
  const view = read("components/archive-ui/ArchiveProjectDetailView.tsx");
  const publicDetail = read("components/archive-ui/ReadonlyPublicProjectDetail.tsx");
  const player = read("components/experience-card/PublicExperiencePlayer.tsx");
  const loader = read("lib/cloud-archive-detail.ts");
  assert.match(view, /data-project-play-records="true"/);
  const row = view.slice(view.indexOf("<div data-project-playback-row"), view.indexOf("{statusNotice}", view.indexOf("<div data-project-playback-row")));
  assert.match(row, /flexWrap: "nowrap"[^]*?<ProjectMetaLine[^]*?whiteSpace: "nowrap"[^]*?overflowX: "auto"[^]*?data-project-play-records="true"/);
  assert.match(row, /data-project-play-records="true"[^]*?whiteSpace: "nowrap", flexShrink: 0[^]*?<UiIcon name="play-circle"[^]*?播放记录/);
  assert.doesNotMatch(row, /▷/);
  assert.match(view, /projectReview && <div[\s\S]*?<ReviewButton/);
  assert.match(view, /activeTab === "records" && reportSlot && !projectReview[\s\S]*?data-project-report-footer/);
  assert.match(view, /playingRecords === playbackScope && hasPlaybackRecords/);
  assert.match(publicDetail, /playbackCycles=\{playbackCycles\} cloudPlayback/);
  assert.match(player, /imageWindow\.map\(image/);
  const records = player.slice(player.indexOf("export function ProjectRecordPlayback"), player.indexOf("const playerShellStyle"));
  assert.match(records, /\[fullscreen, setFullscreen\] = useState\(false\)/);
  assert.match(records, /aspectRatio: "4 \/ 3", maxHeight: "54dvh"/);
  assert.match(records, /!fullscreen && scene\?\.image && \(\s*<GuardedRecordImage[^]*?src=\{scene\.image\.thumb\}[^]*?filter: "blur\(/);
  assert.match(records, /imageWindow\.map[^]*?fullscreen \? image\.full : image\.thumb/);
  assert.match(records, /sceneImageStyle, \.\.\.\(fullscreen \? \{\} : \{ objectFit: "contain" \}\)/);
  assert.match(player, /const sceneImageStyle:[^}]+objectFit: "cover"/);
  assert.match(player, /!fullscreen && currentScene\.kind !== "outro" && <span[^]*?detail\.author/);
  assert.match(player, /data-experience-image-count/);
  assert.match(player, /scene\.imageIndex\}\/\{scene\.imageCount/);
  assert.match(player, /index \+ 1\}\/\{scenes\.length/);
  assert.match(player, /usePlaybackTimer\(!waiting && !finished/);
  assert.match(loader, /range\(from, from \+ pageSize - 1\)/);
  assert.match(loader, /if \(!isOwner\) query = query\.eq\("visibility", "public"\)/);
  assert.match(loader, /controller|AbortSignal/);
  assert.doesNotMatch(player.slice(player.indexOf("export function ProjectRecordPlayback"), player.indexOf("const playerShellStyle")), /detail\.author|detail\.card|\.mp4/);
});

test("images and short captions each use three seconds while text-only pages retain reading time", () => {
  const scenes = p.buildProjectPlaybackScenes(archive, [
    record("plain", 1, { media: [image("a")] }),
    record("caption", 2, { note: "开花了", media: [image("b")] }),
    record("text", 3, { note: "新芽" }),
    record("longer", 4, { note: "今天开了三朵花，新枝上还能看到好几个小花苞。" }),
  ], null, "zh");
  assert.deepEqual(scenes.slice(0, 3).map(s => s.duration), [3, 3, 4.8]);
  assert.ok(scenes[3].duration > scenes[2].duration);
  assert.equal(scenes[3].imageIndex, 2);
});

test("project fullscreen reuses edge-to-edge experience-card styles and hides project title", () => {
  const src = readFileSync("components/experience-card/PublicExperiencePlayer.tsx", "utf8");
  const p = src.slice(src.indexOf("export function useExperienceFullscreen"),src.indexOf("const playerShellStyle"));
  assert.equal((p.match(/<ExperienceProgress /g) || []).length, 2);
  assert.equal((p.match(/<ExperienceStage /g) || []).length, 2);
  assert.match(p, /useExperienceFullscreen\(fullscreen\)/);
  assert.match(p, /fullscreen \? fullscreenPlayerShellStyle/);
  assert.match(p, /fullscreen \? fullscreenStageButtonStyle/);
  assert.match(p, /fullscreen \? styles.fullscreenPhoto/);
  assert.match(p, /!fullscreen && <strong[^>]*>\{archive.title\}/);
  assert.match(p, /padding: fullscreen \? 0 : 12/);
  assert.match(p, /if \(!fullscreen \|\| !Capacitor\.isNativePlatform\(\) \|\| Capacitor\.getPlatform\(\) !== "android"\) return;/);
  assert.match(p, /setOverlaysWebView\(\{ overlay: true \}\)[^]*?SystemBars\.hide\(\)[^]*?return \(\) => \{\s*void SystemBars\.show\(\)[^]*?setOverlaysWebView\(\{ overlay: false \}\)/);
});

test("owner mobile header keeps playback beside the guide and gives counters the full next row", async () => {
  const source = await import("node:fs").then(fs=>fs.readFileSync("components/archive-ui/ArchiveProjectDetailView.tsx","utf8"));
  assert.match(source, /ownerHeader = mode === "owner" && isMobileViewport/);
  assert.match(source, /gridColumn: "1 \/ -1", gridRow: 2, flexWrap: "wrap", whiteSpace: "nowrap"/);
  assert.match(source, /gridColumn: "2",gridRow: 1/);
  assert.doesNotMatch(source, /播放<br/);
});
