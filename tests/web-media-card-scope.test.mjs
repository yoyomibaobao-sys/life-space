import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../app/globals.css");

test("personal and public media cards share typography but not grid placement", () => {
  const owner = read("../components/video-card/MyVideoCardsContent.tsx");
  const gallery = read("../components/video-card/PublicVideoCardGallery.tsx");
  assert.ok(owner.includes('data-web-media-card="owner"'));
  assert.ok(gallery.includes('data-web-media-card="public"'));
  assert.match(css, /\[data-web-media-card="public"\]\s*\{[^}]*grid-template-columns:/);
  assert.match(css, /\[data-web-media-card="public"\] > h2\s*\{[^}]*grid-row: 2/);
  assert.doesNotMatch(css, /\[data-web-media-card(?:="owner")?\][^{]*\{[^}]*grid-(?:template|row|column)/);
});

test("user-space market articles do not inherit resource card heights", () => {
  assert.doesNotMatch(css, /\.ls-resource-grid\s*>\s*article\s*\{[^}]*min-height/);
});
