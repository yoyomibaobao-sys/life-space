import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("followed records three-dot menu only assigns categories on web", () => {
  const page = read("app/follow/page.tsx");
  const start = page.indexOf("const projectTiles =");
  const end = page.indexOf("const experienceTiles =", start);
  assert.ok(start >= 0 && end > start);
  const menu = page.slice(start, end);
  assert.match(menu, /<FollowedCategoryAssignmentMenu web=\{web\}/);
  assert.match(menu, /extra=\{!web \?/);
  assert.match(menu, /followT\.view_records/);
  assert.match(menu, /followT\.enter_space/);
  assert.match(menu, /followT\.unfollow/);
});

test("all three followed-content lists use New category label on web only", () => {
  const controls = read("components/follow/FollowedCategoryControls.tsx");
  const rail = read("components/archive-ui/FlatCategoryRail.tsx");
  const taxonomy = read("components/archive-ui/ArchiveTaxonomyPanel.tsx");
  assert.match(controls, /newCategory: english \? "New category" : "新建分类"/);
  assert.match(controls, /createLabel=\{web \? copy\.newCategory : undefined\}/);
  assert.match(rail, /createFlatCategoryLabel=\{createLabel\}/);
  assert.match(taxonomy, /createFlatCategoryLabel \|\| t\.archive_workspace\.add_subcategory/);
});

test("category assignment menu uses compact spacing on web and preserves app spacing", () => {
  const controls = read("components/follow/FollowedCategoryControls.tsx");
  const actions = read("components/experience-card/CardActions.tsx");
  const css = read("components/experience-card/CardActions.module.css");
  assert.match(controls, /panelClassName=\{web \? "categoryAssignment" : undefined\}/);
  assert.match(controls, /web \? compactMenuItemStyle : menuItemStyle/);
  assert.match(controls, /minHeight: 38/);
  assert.match(actions, /panelClassName\?: "categoryAssignment"/);
  assert.match(css, /\.panel\.categoryAssignment \[role="radio"\]/);
  assert.match(css, /min-height: 38px/);
});
