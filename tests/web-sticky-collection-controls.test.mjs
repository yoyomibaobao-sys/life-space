import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("../app/desktop-collection-headers.css");
const web = read("../components/ui/WebCards.tsx");

test("web sticky controls remain native fragments and use measured navigation height", () => {
  assert.match(web, /return useWeb\(\) \? <div data-web-sticky-collection=\{name\}>\{children\}<\/div> : <>\{children\}<\/>;/);
  assert.match(web, /new ResizeObserver\(measure\)/);
  assert.match(web, /nav\?\.getBoundingClientRect\(\)\.height/);
  assert.match(css, /\[data-web-sticky-collection\] \{ display: contents; \}/);
  assert.match(css, /@media \(min-width: 760px\) \{\s*\.app-main \[data-web-sticky-collection\],\s*\.app-main \[data-ls-sticky-workspace-controls="true"\] \{[\s\S]*?position: sticky;[\s\S]*?top: var\(--web-sticky-nav-height, 40px\);/);
  assert.match(read("../components/ui/webMenuLayout.ts"), /\.ls-sticky-workspace-controls,\[data-web-sticky-collection\],header/);
});

test("each public collection groups only its title and controls above the scrolling cards", () => {
  for (const [page, name, marker, card] of [
    ["discover", "discover", "<DiscoverFilterBar", "<DiscoverProjectGrid"],
    ["experience", "experience", "data-web-taxonomy=", "<PublicExperienceGallery"],
    ["follow", "follow", "data-web-follow-users-rail", "projectTiles"],
    ["market", "market", 'className="desktop-market-filters"', "<MobileMarketFeedCard"],
  ]) {
    const text = read("../app/" + page + "/page.tsx");
    const start = text.indexOf('<WebCollectionControls name="' + name + '">');
    const end = text.indexOf("</WebCollectionControls>", start);
    assert.ok(start >= 0 && end > start, page);
    assert.ok(text.slice(start,end).includes(marker), page + " controls");
    assert.ok(text.indexOf(card, end) > end, page + " cards remain outside");
    if (page === "follow") {
      assert.ok(text.indexOf("{feedNotice}", end) > end, "follow loading and connectivity remain outside sticky controls");
      assert.ok(!text.slice(start, end).includes("projectTiles"), "follow project tiles never enter sticky controls");
    }
    const diagnostics = ts.transpileModule(text, { fileName: "page.tsx", compilerOptions: { jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true }).diagnostics;
    assert.equal(diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length, 0, page + " TSX syntax");
  }
});

test("guide categories share sticky tabs, filters and result actions, not cards", () => {
  const page = read("../app/plant/page.tsx");
  const result = read("../components/plant/GuideSearchResults.tsx");
  const plant = page.indexOf('<WebCollectionControls name="guide">');
  const plantEnd = page.indexOf("</WebCollectionControls>", plant);
  const library = page.indexOf('<WebCollectionControls name="guide">', page.indexOf("function PublicGuideLibrary("));
  const libraryEnd = page.indexOf("</WebCollectionControls>", library);
  for (const [start, end] of [[plant, plantEnd], [library, libraryEnd]]) {
    assert.ok(start >= 0 && end > start);
    assert.match(page.slice(start, end), /categoryTabs/);
    assert.match(page.slice(start, end), /globalResultsBar.*GuideResultsBar/);
  }
  assert.ok(page.indexOf("visiblePlants.map", plantEnd) > plantEnd);
  assert.ok(page.indexOf("visibleEntries.map", libraryEnd) > libraryEnd);
  assert.match(page, /const desktopWeb = useWeb\(\) && !isMobileViewport/);
  assert.match(page, /hideResultsBar=\{desktopWeb\}/);
  assert.match(result, /!hideResultsBar && <GuideResultsBar/);
  for (const source of [page, result]) {
    const diagnostics = ts.transpileModule(source, { fileName: "page.tsx", compilerOptions: { jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true }).diagnostics;
    assert.equal(diagnostics.filter(x=>x.category===ts.DiagnosticCategory.Error).length, 0);
  }
});

test("all three personal space views reuse the existing workspace heading container", () => {
  for (const file of ["../components/archive-ui/ArchiveWorkspaceTemplate.tsx", "../components/experience-card/MyExperienceCardsContent.tsx", "../components/video-card/MyVideoCardsContent.tsx"]) {
    assert.match(read(file), /data-ls-sticky-workspace-controls=/);
  }
});
