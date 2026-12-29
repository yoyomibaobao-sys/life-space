import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(path, "utf8");

test("planting region remains mandatory in creation and is visibly required in project attributes", () => {
  const form = read("mobile-offline-src/main.tsx");
  const header = read("components/archive-detail/ArchiveDetailHeader.tsx");
  const editor = read("components/archive/PlantingRegionEditor.tsx");

  assert.match(form, /category === "plant" && !normalizedRegion/);
  assert.match(form, /<PlantingRegionField[^>]*required/);
  assert.match(header, /normalizePlantingRegionForWrite\(archive\.planting_region\)/);
  assert.match(header, /种植地区为必填项，请先填写种植地区/);
  assert.match(editor, /layout === "attribute" \? \(en \? "Required · tap to fill" : "必填 · 点击填写"\)/);
  assert.match(editor, /<PlantingRegionField[^>]*required/);
});

test("editing the planting region gives the two-column form the full attribute row only while editing", () => {
  const header = read("components/archive-detail/ArchiveDetailHeader.tsx");
  const view = read("components/archive-ui/ArchiveDetailHeaderView.tsx");
  const editor = read("components/archive/PlantingRegionEditor.tsx");
  assert.match(header, /expandedContent: plantingRegionEditing/);
  assert.match(header, /onEditingChange=\{setPlantingRegionEditing\}/);
  assert.match(view, /row\.expandedContent \? \{ gridColumn: "1 \/ -1", gridTemplateColumns: "minmax\(0, 1fr\)"/);
  assert.match(editor, /onEditingChange\?\.\(editing && canEdit\)/);
});
