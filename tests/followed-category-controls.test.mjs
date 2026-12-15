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
  const styles = read("components/search/MobileSearchField.module.css");
  const globalStyles = read("app/globals.css");
  assert.match(page, /const web = useWeb\(\)/);
  assert.match(page, /const activeQuery = web \? submittedQuery : query/);
  assert.match(page, /<form onSubmit=\{submitSearch\} style=\{searchRowStyle\}>/);
  assert.match(page, /setSubmittedQuery\(query\.trim\(\)\)/);
  assert.doesNotMatch(page, /setSearchOpen\(false\)/);
  assert.doesNotMatch(page, /searchButtonStyle|searchFormStyle|type="submit"/);
  assert.match(page, /onSearch=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(page, /aria-expanded=\{searchOpen\}/);
  assert.match(page, /onClick=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(field, /variant\?: "default" \| "web"/);
  assert.match(page, /variant="web"/);
  assert.match(styles, /\.webField\.webField:focus-within/);
  assert.match(styles, /\.webField\.webField input:focus-visible/);
  assert.match(styles, /outline: none !important/);
  assert.match(styles, /outline-offset: 0 !important/);
  assert.match(globalStyles, /:is\(main,\.desktop-navigation,\[role=dialog\]\).*:focus-visible/);
  assert.match(recordsPage, /window\.location\.href = "\/discover\/search"/);
});


test("web Follow search matches public experience toggle and submits filtering on Enter", () => {
  const page = read("app/follow/page.tsx");
  const styles = read("components/follow/FollowSearchField.module.css");
  const sharedField = read("components/search/MobileSearchField.tsx");
  const sharedStyles = read("components/search/MobileSearchField.module.css");
  assert.match(page, /const \[searchOpen, setSearchOpen\] = useState\(false\)/);
  assert.match(page, /aria-expanded=\{searchOpen\}/);
  assert.match(page, /onClick=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(page, /web && !isMobileViewport && searchOpen/);
  assert.match(page, /<form[\s\S]*?onSubmit=\{\(event: FormEvent<HTMLFormElement>\) =>/);
  assert.match(page, /setSubmittedKeyword\(keyword\.trim\(\)\)/);
  assert.match(page, /const activeSearchKeyword = web \? submittedKeyword : keyword/);
  assert.match(page, /variant="web"/);
  assert.match(page, /onChange=\{setKeyword\}/);
  assert.match(page, /activeSearchKeyword\.trim\(\)\.toLowerCase\(\)/);
  assert.doesNotMatch(page, /keyword\.trim\(\)\.toLowerCase\(\)/);
  assert.match(page, /items=\{videos\.items\.filter[\s\S]*?activeSearchKeyword\.trim\(\)/);
  assert.match(page, /activeTab === "projects"/);
  assert.match(page, /resourceKind === "videos"/);
  assert.match(sharedField, /variant === "web" \? styles\.webField/);
  assert.match(styles, /\.searchWrap/);
  assert.doesNotMatch(styles, /\.field/);
  assert.match(sharedStyles, /\.webField\.webField:focus-within/);
  assert.match(sharedStyles, /\.webField\.webField input:focus-visible/);
  assert.match(sharedStyles, /outline: none !important/);
});
