import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { transformSync } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

test("experience fullscreen keeps the count on text pages and shares the larger date with project fullscreen", () => {
  const src = readFileSync("components/experience-card/PublicExperiencePlayer.tsx", "utf8");
  const helper = src.slice(src.indexOf("function experienceImageLabel("), src.indexOf("export default function PublicExperiencePlayer"));
  const label = new Function(transformSync(helper, { loader: "ts" }).code + "\nreturn experienceImageLabel;")();
  const scenes = [null, null, 0, null, 1, 1, 2, null].map(imageIndex => ({ imageIndex, imageCount: 3 }));
  assert.deepEqual(scenes.map((_, i) => label(scenes, i)), [null, null, "1/3", "1/3", "2/3", "2/3", "3/3", "3/3"]);
  assert.equal(label(scenes, 3), "1/3");
  assert.equal(label([{imageIndex: null, imageCount: 0}], 0), null);
  assert.equal(src.match(/\? fullscreenDateStyle : recordDateStyle/g)?.length, 3);
  assert.match(src, /const fullscreenDateStyle: CSSProperties = \{ fontSize: 14/);
});

test("fullscreen shows playback time beside the slider and leaves image count in compact mode", () => {
  const src = readFileSync("components/experience-card/PublicExperiencePlayer.tsx", "utf8");
  const components = src.slice(src.indexOf("function ExperienceStage("), src.indexOf("export default function PublicExperiencePlayer"));
  const dialog = src.slice(src.indexOf("return <dialog ref={dialog}"), src.indexOf("</dialog>;") + "</dialog>;".length);
  const scene = { date: "第4天 · 2026/11/13", text: "记录文字", image: { id: "i", thumb: "/thumb.jpg", full: "/full.jpg" }, imageIndex: 3, imageCount: 3 };
  const bindings = { React, dialog: null, zh: true, styles: {}, onClose() {}, UiIcon: () => null,
    GuardedRecordImage: ({ src, style, alt }) => React.createElement("img", { src, style, alt }),
    archive: { title: "项目标题" }, cycleEnabled: false, imageWindow: [scene.image], index: 4, scenes: Array(5), scene,
    togglePlay() {}, setPlayhead() {}, setSeeking() {}, subtitleShadow: "none", playhead: 39, duration: 40, finished: false, formatCompactPlaybackDuration: value => "0:" + value };
  for (const name of (components + dialog).match(/\b\w+Style\b/g) || []) bindings[name] = {};
  const js = transformSync(components + "function view(fullscreen, paused) {" + dialog + "}", { loader: "tsx", jsx: "transform" }).code;
  const view = new Function(...Object.keys(bindings), js + "\nreturn view;")(...Object.values(bindings));
  const full = renderToStaticMarkup(view(true, false));
  assert.match(full, /<img[^>]*src="\/full\.jpg"/);
  assert.doesNotMatch(full, /blur\(|\/thumb\.jpg/);
  assert.match(full, /5\/5/);
  assert.match(full, /第4天 · 2026\/11\/13/);
  assert.match(full, /记录文字/);
  assert.match(full, /关闭播放器/);
  assert.match(full, /aria-label="退出全屏"/);
  assert.match(renderToStaticMarkup(view(true, true)), /退出全屏/);
  assert.match(src, /\[fullscreen, paused, finished, seeking\]/);
  assert.match(full, /播放进度/);
  assert.equal(full.match(/0:39 \/ 0:40/g)?.length, 1);
  assert.match(full, /display:flex[^>]*><input[^>]*播放进度[^>]*\/?><span[^>]*>0:39 \/ 0:40/);
  assert.doesNotMatch(full, /图片进度|3\/3|项目标题|▶|Ⅱ|已暂停/);
  assert.match(renderToStaticMarkup(view(true, true)), /已暂停/);
  const compact = renderToStaticMarkup(view(false, false));
  assert.equal(compact.match(/<img[^>]*src="\/thumb\.jpg"/g)?.length, 2);
  assert.equal(compact.match(/filter:blur\(/g)?.length, 1);
  assert.match(compact, /object-fit:contain/);
  assert.match(compact, /0:39 \/ 0:40/);
  assert.match(compact, /图片 3\/3/);
  assert.match(compact, /全屏/);
});
