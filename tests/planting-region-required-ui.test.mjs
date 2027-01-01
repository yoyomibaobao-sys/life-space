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

test("editing the planting region keeps the attribute row in place while editing", () => {
  const header = read("components/archive-detail/ArchiveDetailHeader.tsx");
  const view = read("components/archive-ui/ArchiveDetailHeaderView.tsx");
  const editor = read("components/archive/PlantingRegionEditor.tsx");
  assert.match(header, /expandedContent: plantingRegionEditing/);
  assert.match(header, /onEditingChange=\{setPlantingRegionEditing\}/);
  assert.match(editor, /hideLegend inline/);
  assert.doesNotMatch(view, /row\.expandedContent \? \{ gridColumn: "1 \/ -1", gridTemplateColumns: "minmax\(0, 1fr\)"/);
  assert.match(editor, /onEditingChange\?\.\(editing && canEdit\)/);
});

test("planting region catalog supports China municipalities and worldwide choices", () => {
  const cn = JSON.parse(read("public/planting-regions/china.json"));
  const world = JSON.parse(read("public/planting-regions/world.json"));
  const field = read("components/archive/PlantingRegionField.tsx");
  assert.equal(Object.keys(cn).length, 34);
  assert.ok(cn["上海市"]["上海市"].includes("浦东新区"));
  assert.ok(cn["浙江省"]["宁波市"].includes("鄞州区"));
  assert.ok(Object.keys(world).length >= 240);
  assert.ok(Object.keys(world.JP).length >= 40);
  assert.ok(Object.values(world.SG).flat().includes("Singapore"));
  assert.match(field, /<select required=\{required\} aria-label=\{en\?"City \/ municipality":"城市"\}/);
  assert.match(field, /<select required=\{required\} aria-label=\{en\?"State \/ province":"省／州"\}/);
});