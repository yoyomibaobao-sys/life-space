import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(path, "utf8");

test("Android owner cards separate visibility, ended and record help from the web layout", () => {
  const card = read("components/project/ProjectSummaryCard.tsx");
  const shell = read("mobile-offline-src/main.tsx");
  const css = read("components/project/ProjectSummaryCard.module.css");
  assert.match(shell, /androidOwner=\{\{ privateLabel: archive.is_public \? null : copy.private, help: archive.help_status/);
  assert.match(card, /owner && props.ended && props.endedLabel[\s\S]*?styles.ownerEnded/);
  const header = card.slice(card.indexOf("styles.ownerActions"), card.indexOf("web && Boolean(props.compactOwnerHeader)"));
  const footer = card.slice(card.indexOf("styles.footer"), card.indexOf("props.bottomActionSlot"));
  assert.match(header, /visibilityNode[\s\S]*help === "open"[\s\S]*name="help-circle"[\s\S]*props.ended && props.endedLabel \? <EndedMark/);
  assert.doesNotMatch(header, /actionNode/);
  assert.match(footer, /stats[\s\S]*owner && actionNode/);
  assert.match(footer, /!owner && !web && props.ended/);
  assert.doesNotMatch(footer, /help-circle/);
  assert.match(css, /\.footer \.actionSlot button\[aria-haspopup="menu"\] \{[^}]*width: 26px[^}]*height: 26px/);
  assert.doesNotMatch(card, /help === "resolved"|name="check-circle"/);
  assert.match(css, /\.ownerEnded \{[^}]*top: 4px;[^}]*right: 4px;[^}]*font-size: 12px;/);
  assert.match(css, /data-app-owner[^}]*block-size: 2.5em;/);
});

test("Compact owner cards keep a single-line ellipsis title and use a help icon in the stats row", () => {
  const component = read("components/project/ProjectSummaryCard.tsx");
  const css = read("components/project/ProjectSummaryCard.module.css");
  const wrapper = read("components/archive-ui/ArchiveProjectCard.tsx");

  assert.match(wrapper, /<ProjectSummaryCard[\s\S]*compactOwnerHeader=\{compactOwnerHeader\}/);
  assert.match(wrapper, /compactOwnerHeader = false/);
  assert.match(read("components/archive/ArchiveCard.tsx"), /<ArchiveProjectCard[\s\S]*compactOwnerHeader/);
  const standalone = read("mobile-offline-src/main.tsx");
  assert.match(standalone, /function renderCloudProjectCard[\s\S]*?compactOwnerHeader/);
  const pendingCard = standalone.slice(standalone.indexOf("function renderPendingProjectCard"), standalone.indexOf("function renderPendingProjectCard") + 6500);
  assert.match(pendingCard, /mobileMode compactOwnerHeader mobileShowCategoryBadge=\{false\}/);
  assert.doesNotMatch(read("components/user-space/UserSpaceArchiveList.tsx"), /compactOwnerHeader/);
  assert.match(component, /data-compact-owner-header=\{props\.compactOwnerHeader \? "true" : undefined\}/);
  const start = component.indexOf("props.compactOwnerHeader ? (");
  const end = component.indexOf(") : (", start);
  assert.ok(start > 0 && end > start);
  const header = component.slice(start, end);
  assert.match(header, /data-project-owner-compact-header="true"/);
  const firstRowTitle = header.indexOf("<strong className={styles.title}");
  const firstRowAction = header.indexOf("{actionNode}");
  const secondRowVisibility = header.indexOf("styles.compactVisibilityRow");
  const secondRowHelp = header.indexOf("styles.compactHelpRow");
  assert.ok(firstRowTitle < firstRowAction && firstRowAction < secondRowVisibility && secondRowVisibility < secondRowHelp);
  assert.match(header, /{visibilityNode}/);
  assert.doesNotMatch(header, /\{props\.helpLabel \? <span className=\{styles\.help\}>/);
  assert.match(component, /\(web \|\| !owner\) && <HelpMark state=\{webHelp\}/);
  assert.match(css, /\.compactTitleGrid\s*\{[\s\S]*display:\s*grid;[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\) max-content/);
  assert.match(css, /\.compactTitleGrid \.title\s*\{[\s\S]*overflow:\s*hidden;[\s\S]*text-overflow:\s*ellipsis;[\s\S]*white-space:\s*nowrap;/);
  assert.match(css, /\.compactVisibilityRow\s*\{[\s\S]*grid-column:\s*1;[\s\S]*grid-row:\s*2;/);
  assert.match(css, /\.compactHelpRow\s*\{[\s\S]*grid-column:\s*2;[\s\S]*grid-row:\s*2;/);
  assert.match(component, /<strong className=\{styles\.title\} title=\{props\.title\}>/);
  assert.match(component, /ariaLabel: string/);
});

test("Only My Space mobile header spacing shrinks, without shrinking controls or changing sticky top offsets", () => {
  const userHeader = read("components/archive-ui/PersonalSpaceMobileIdentity.tsx");
  const sources = read("components/archive-ui/ArchiveSourceSwitcher.tsx");
  const taxonomy = read("components/archive-ui/ArchiveTaxonomyPanel.tsx");
  const web = read("app/globals.css");
  const bundled = read("mobile-offline-src/offline.css");
  assert.match(userHeader, /marginBottom:\s*2/);
  assert.match(sources, /sourceSwitchStyle\(Boolean\(trailingSlot\) \|\| packVisibleSources, packVisibleSources\)/);
  assert.match(sources, /margin:\s*packedMobile \? "0 0 4px" : "0 0 12px"/);
  assert.match(taxonomy, /marginBottom:\s*compact \? 4 : 10/);
  for (const css of [web,bundled]) {
    assert.match(css, /\.ls-sticky-workspace-controls[\s\S]*top:\s*calc\(50px \+ var\(--app-safe-area-top, 0px\)\);/);
    assert.match(css, /\.ls-sticky-workspace-controls[\s\S]*padding:\s*1px 0 2px;/);
  }
  const filter = read("components/ui/CategoryFilterRow.module.css");
  const guides = read("components/plant/GuideCategoryTabs.module.css");
  assert.match(filter, /\.sticky\s*\{[\s\S]*padding:\s*2px 0;/);
  assert.match(filter, /min-height:\s*44px/);
  assert.match(guides, /\.tabs \{ padding:\s*2px 0; margin-bottom:\s*2px; \}/);
});
