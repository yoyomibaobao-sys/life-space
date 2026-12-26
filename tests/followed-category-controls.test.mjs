import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

test("followed records three-dot menu only assigns categories on web and app", () => {
  const page = read("app/follow/page.tsx");
  const start = page.indexOf("const projectTiles =");
  const end = page.indexOf("const experienceTiles =", start);
  assert.ok(start >= 0 && end > start);
  const menu = page.slice(start, end);
  assert.match(menu, /<FollowedCategoryAssignmentMenu web=\{web\}/);
  assert.doesNotMatch(menu, /extra=|followT\.view_records|followT\.enter_space|followT\.unfollow/);
  assert.match(menu, /categories=\{followedCategories\.filter/);
});

test("followed categories and media use native add labels while web keeps its own copy", () => {
  const controls = read("components/follow/FollowedCategoryControls.tsx");
  const rail = read("components/archive-ui/FlatCategoryRail.tsx");
  const taxonomy = read("components/archive-ui/ArchiveTaxonomyPanel.tsx");
  assert.match(controls, /newCategory: english \? "New category" : "新建分类"/);
  assert.match(controls, /createLabel=\{nativeApp \? \(english \? copy\.newCategory : "新增分类"\) : web \? copy\.newCategory : undefined\}/);
  const media = read("components/video-card/MyVideoCardsContent.tsx");
  for (const source of [controls, media]) {
    assert.match(source, /createSubmitLabel=\{nativeApp && !english \? "新增分类" : undefined\}/);
  }
  assert.match(media, /createLabel=\{nativeApp && !english \? "新增分类" : undefined\}/);
  assert.match(rail, /createFlatCategoryLabel=\{createLabel\}/);
  assert.match(taxonomy, /createFlatCategoryLabel \|\| t\.archive_workspace\.add_subcategory/);
});

test("category assignment menu uses compact spacing on web and app", () => {
  const controls = read("components/follow/FollowedCategoryControls.tsx");
  const actions = read("components/experience-card/CardActions.tsx");
  const css = read("components/experience-card/CardActions.module.css");
  assert.match(controls, /panelClassName="categoryAssignment"/);
  assert.match(controls, /style=\{compactMenuItemStyle\}/);
  assert.match(controls, /minHeight: 38/);
  assert.match(actions, /panelClassName\?: "categoryAssignment"/);
  assert.match(css, /\.panel\.categoryAssignment \[role="radio"\]/);
  assert.match(css, /min-height: 38px/);
});

test("public experience web search stays visible and submits with Enter only", () => {
  const page = read("app/experience/page.tsx");
  const recordsPage = read("app/discover/page.tsx");
  const field = read("components/search/MobileSearchField.tsx");
  const styles = read("components/search/MobileSearchField.module.css");
  const globalStyles = read("app/globals.css");
  assert.match(page, /const web = useWeb\(\)/);
  assert.match(page, /const activeQuery = web \? submittedQuery : query/);
  assert.match(page, /<form onSubmit=\{submitSearch\} style=\{searchFormStyle\}>/);
  assert.doesNotMatch(page, /button type="submit"/);
  assert.match(page, /setSubmittedQuery\(query\.trim\(\)\)/);
  assert.match(page, /!web && searchOpen/);
  assert.match(page, /searchEnabled=\{!web\}/);
  assert.match(page, /onSearch=\{\(\) => setSearchOpen\(\(open\) => !open\)\}/);
  assert.match(field, /variant\?: "default" \| "web"/);
  assert.match(page, /variant="web"/);
  assert.match(styles, /\.webField\.webField:focus-within/);
  assert.match(styles, /\.webField\.webField input:focus-visible/);
  assert.match(styles, /outline: none !important/);
  assert.match(styles, /outline-offset: 0 !important/);
  assert.match(globalStyles, /:is\(main,\.desktop-navigation,\[role=dialog\]\).*:focus-visible/);
  assert.match(recordsPage, /window\.location\.href = "\/discover\/search"/);
});


test("web Follow search is always visible, independently submits with Enter, and has no search button", () => {
  const page = read("app/follow/page.tsx");
  const sharedField = read("components/search/MobileSearchField.tsx");
  const sharedStyles = read("components/search/MobileSearchField.module.css");
  assert.match(page, /type FollowSearchScope = "projects" \| "experience" \| "videos" \| "users"/);
  assert.ok(page.includes("const [webSearchDrafts, setWebSearchDrafts]"));
  assert.ok(page.includes("const [webSubmittedSearches, setWebSubmittedSearches]"));
  assert.match(page, /const searchScope: FollowSearchScope/);
  assert.match(page, /const activeSearchKeyword = web \? webSubmittedSearches\[searchScope\] : keyword/);
  assert.match(page, /const activeSearchDraft = web \? webSearchDrafts\[searchScope\] : keyword/);
  assert.match(page, /style=\{searchFormStyle\}/);
  assert.match(page, /setWebSubmittedSearches\(\(current\) => \(/);
  assert.doesNotMatch(page, /button type="submit"|searchSubmitButtonStyle/);
  assert.match(page, /variant="web"/);
  assert.doesNotMatch(page, /searchOpen|searchToggleStyle|followSearchRowStyle/);
  const searchFormStart = page.indexOf("style={searchFormStyle}");
  const searchFormEnd = page.indexOf("</form>", searchFormStart);
  assert.ok(searchFormStart >= 0 && searchFormEnd > searchFormStart);
  const searchForm = page.slice(page.lastIndexOf("<form", searchFormStart), searchFormEnd);
  assert.ok(searchForm.indexOf("<MobileSearchField") >= 0);
  assert.ok(searchForm.indexOf("<HelpButton") > searchForm.indexOf("<MobileSearchField"));
  assert.ok(page.includes("!isMobileViewport && !web ? <div style={toolbarStyle}>"));
  assert.ok(!page.includes('web && projectStatus === "open" ? "all" : projectStatus'));
  assert.match(sharedField, /variant === "web" \? styles\.webField/);
  assert.match(sharedStyles, /\.webField\.webField:focus-within/);
  assert.match(sharedStyles, /\.webField\.webField input:focus-visible/);
  assert.match(sharedStyles, /outline: none !important/);
});

test("web Follow category rail restores All before categories and keeps Help beside search", () => {
  const controls = read("components/follow/FollowedCategoryControls.tsx");
  const rail = read("components/archive-ui/FlatCategoryRail.tsx");
  const taxonomy = read("components/archive-ui/ArchiveTaxonomyPanel.tsx");
  const page = read("app/follow/page.tsx");
  assert.match(controls, /hideAllLabel=\{false\} trailingSlot=\{trailingSlot\}/);
  assert.match(rail, /hideFlatCategoryLabel=\{hideAllLabel\}/);
  assert.match(rail, /flatCategoryLabel=\{language === "zh" \? "全部" : "All"\}/);
  assert.match(rail, /onResetSubcategory=\{\(\) => onSelect\("all"\)\}/);
  assert.match(taxonomy, /!hideFlatCategoryLabel \?/);
  assert.match(taxonomy, /marginLeft: "auto", flex: "0 0 auto"/);
  assert.ok(!page.includes("trailingSlot={web ? <HelpButton"));
  assert.doesNotMatch(page, /web && <HelpButton active=\{projectStatus/);
});
