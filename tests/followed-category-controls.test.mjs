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

test("public experience web search submits on Enter and only the original search toggle closes it", () => {
  const page = read("app/experience/page.tsx");
  const recordsPage = read("app/discover/page.tsx");
  const field = read("components/search/MobileSearchField.tsx");
  const styles = read("app/experience/page.module.css");
  assert.match(page, /const web = useWeb\(\)/);
  assert.match(page, /const activeQuery = web \? submittedQuery : query/);
  assert.match(page, /<form onSubmit=\{submitSearch\} style=\{searchRowStyle\}>/);
  assert.match(page, /setSubmittedQuery\(query\.trim\(\)\)/);
  assert.doesNotMatch(page, /setSearchOpen\(false\)/);
  assert.doesNotMatch(page, /searchButtonStyle|searchFormStyle|type="submit"/);
  assert.match(page, /onSearch=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(page, /aria-expanded=\{searchOpen\}/);
  assert.match(page, /onClick=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(field, /className\?: string/);
  assert.match(page, /className=\{styles\.inlineSearchField\}/);
  assert.match(styles, /\.field\.inlineSearchField/);
  assert.doesNotMatch(styles, /\.inlineSearchField\.inlineSearchField/);
  assert.match(styles, /border: 1px solid #dce5d9/);
  assert.ok(styles.includes(":focus-within {"));
  assert.ok(styles.includes("box-shadow: none;"));
  const inputFocusRule = styles.split(".field.inlineSearchField input:focus-visible {")[1]?.split("}")[0] || "";
  assert.ok(inputFocusRule.includes("outline: none !important;"));
  assert.ok(inputFocusRule.includes("outline-offset: 0;"));
  assert.match(recordsPage, /window\.location\.href = "\/discover\/search"/);
});


test("web Follow tabs use the shared lightweight search field while app input stays unchanged", () => {
  const page = read("app/follow/page.tsx");
  const styles = read("components/follow/FollowSearchField.module.css");
  const sharedField = read("components/search/MobileSearchField.tsx");
  assert.match(page, /import MobileSearchField from "@\/components\/search\/MobileSearchField"/);
  assert.match(page, /\{web \? \(/);
  assert.match(page, /<MobileSearchField/);
  assert.match(sharedField, /className \? `\$\{styles\.field\} \$\{className\}` : styles\.field/);
  assert.match(page, /onChange=\{setKeyword\}/);
  assert.ok(page.includes('onClear={() => setKeyword("")}'));
  assert.match(page, /: \(\s*<input/);
  assert.match(page, /activeTab === "projects"/);
  assert.match(page, /resourceKind === "videos"/);
  assert.match(styles, /border: 1px solid #dce5d9/);
  assert.match(styles, /border-radius: 12px/);
  assert.match(styles, /box-shadow: none/);
  assert.match(styles, /\.searchWrap \.field:focus-within/);
  assert.match(styles, /outline: none !important/);
});
