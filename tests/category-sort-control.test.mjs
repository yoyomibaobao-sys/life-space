import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const control = readFileSync(new URL("../components/ui/CategorySortControl.tsx", import.meta.url), "utf8");
const archivePage = readFileSync(new URL("../app/archive/page.tsx", import.meta.url), "utf8");
const experiencePage = readFileSync(new URL("../app/experience/page.tsx", import.meta.url), "utf8");
const taxonomyPanel = readFileSync(new URL("../components/archive-ui/ArchiveTaxonomyPanel.tsx", import.meta.url), "utf8");
const filterCss = readFileSync(new URL("../components/ui/CategoryFilterRow.module.css", import.meta.url), "utf8");

test("project categories retain the fixed order and expose sorting at the end of the row", () => {
  assert.match(archivePage, /archiveCategoryOptions/);
  assert.match(archivePage, /value: "updated"/);
  assert.match(archivePage, /value: "created"/);
  assert.match(archivePage, /value: "name"/);
  assert.match(archivePage, /sortSlot=\{archiveSortSlot\}/);
  assert.match(taxonomyPanel, /sortSlot\?: ReactNode/);
});

test("public experience retains time and heat sorting in the category-row icon", () => {
  assert.match(experiencePage, /type ExperienceSortMode = "time" \| "heat"/);
  assert.match(experiencePage, /sortMode === "heat" \? heat\(b\) - heat\(a\) : 0/);
  assert.match(experiencePage, /timestamp\(b\) - timestamp\(a\)/);
  assert.match(experiencePage, /CategorySortControl/);
  assert.match(control, /name="chevron-up"/);
  assert.match(control, /name="chevron-down"/);
});

test("sort control is keyboard-accessible and stays at the end of the compact category row", () => {
  assert.match(control, /aria-haspopup="menu"/);
  assert.match(control, /aria-expanded=\{open\}/);
  assert.match(control, /role="menuitemradio"/);
  assert.match(control, /event\.key === "Escape"/);
  assert.doesNotMatch(filterCss, /overflow-x:\s*(auto|scroll)/);
  assert.match(experiencePage, /className=\{filterStyles\.sortSlot\}/);
  assert.match(filterCss, /\.sortSlot[\s\S]*?right: 0/);
});