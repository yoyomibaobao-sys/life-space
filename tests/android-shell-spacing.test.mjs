import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Android shell owns the single horizontal page gutter on narrow and wide screens", () => {
  const css = readFileSync(new URL("../mobile-offline-src/offline.css", import.meta.url), "utf8");
  assert.deepEqual(css.match(/--shell-pad-x:[^;]+/g), ["--shell-pad-x: 10px"]);
  assert.match(css, /\.offline-shell \{[^}]*padding: 0 var\(--shell-pad-x\)/);
  assert.match(css, /\.offline-shell main:not\([^{}]*dialog[^{}]*\) \{\s*padding-inline: 0 !important;/);
});
