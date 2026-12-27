import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const css = source("app/globals.css");

test("desktop project covers stay square and editable names remain inline", () => {
  const cover = css.split(".ls-owner-grid > [data-owner-project] > div:first-child {")[1].split("}")[0];
  assert.match(cover, /aspect-ratio: 1 \/ 1/);
  assert.match(cover, /align-self: center/);
  assert.doesNotMatch(cover, /stretch|28cqi/);
  assert.match(css, /\.ls-owner-grid \.owner-project-names \{[^}]*display: flex/);
  assert.match(css, /\.ls-owner-grid \.owner-project-names > button \+ button \{[^}]*background: transparent/);
  const card = source("components/archive/ArchiveCard.tsx");
  assert.match(card, /onRenameTitle\(item\)[\s\S]*onBeginEditPlant\(item\) : onBeginEditSystem\(item\)/);
});

test("desktop project records and add-photo tiles match", () => {
  const card = source("components/archive-detail/ArchiveRecordCard.tsx");
  const desktop = card.split("function DesktopRecordMediaGrid(")[1].split("function ")[0];
  assert.match(desktop, /web-record-media-image[\s\S]*?aspectRatio: "1 \/ 1",\s*objectFit: "cover"/);
  assert.doesNotMatch(desktop, /objectFit: "contain"/);
  assert.doesNotMatch(css, /\.web-record-media-image\s*\{[^}]*max-height/);
  assert.match(css, /@media \(min-width: 760px\) \{\s*\.web-record-media-grid \.web-record-media-add-button \{ aspect-ratio: 1 \/ 1;/);
});

test("mobile browser record thumbnails stay square and two fit even below 330px", () => {
  const card = source("components/archive-detail/ArchiveRecordCard.tsx");
  const mobile = card.split("function MobileRecordMediaGrid(")[1].split("function DesktopRecordMediaGrid(")[0];
  assert.match(mobile, /Math\.min\(2, itemCount\).*minmax\(0, 1fr\)/);
  assert.doesNotMatch(css, /\.web-record-media-grid\s*\{[^}]*grid-template-columns/);
  assert.match(mobile, /aspectRatio: "1 \/ 1",\s*objectFit: "cover"/);
  assert.match(mobile, /onClick=\{\(\) => onOpen\(mediaIndex\)\}/);
});

test("web section links and taxonomy dialogs retain their pre-mobile styles", () => {
  const nav = source("components/archive-ui/PersonalSpaceSectionNav.tsx");
  assert.ok(nav.includes(': (selected ? 700 : 400), lineHeight: action ? 1.2 : undefined'));
  const panel = source("components/archive-ui/ArchiveTaxonomyPanel.tsx");
  assert.ok(panel.includes('Capacitor.isNativePlatform() ? dialogBackdropStyle : { ...dialogBackdropStyle, alignItems: "flex-end" }'));
});

test("desktop project attributes keep one set of owner actions and the mobile settings remain available", () => {
  const view = source("components/archive-ui/ArchiveProjectDetailView.tsx");
  assert.ok(view.includes("showProfileActions={!isMobileViewport && !desktopFollow && !mobileOwnerSettings}"));
  assert.ok(view.includes('!isMobileViewport && mode === "owner" ? (mobileOwnerSettings ?? desktopOwnerSettings)'));
  assert.ok(view.includes('isMobileViewport && mode === "owner" ? mobileOwnerSettings : null'));
  const page = source("app/archive/[id]/page.tsx");
  const settings = page.split("mobileOwnerSettings={isOwner ? (")[1].split("recordComposer=")[0];
  assert.match(settings, /onToggleEnded=[\s\S]*?updateArchiveStatus\(activeArchive.status === "ended" \? "active" : "ended"\)/);
  assert.ok(settings.includes("onTogglePublic={() => void toggleArchiveVisibility()}"));
  assert.ok(settings.includes("onClick={() => setDeleteArchiveDialogOpen(true)}"));
  assert.ok(settings.includes("archiveCopy.move_to_trash"));
});

test("only desktop web project experience covers adopt the My Experience dimensions", () => {
  const styles = source("components/experience-card/ExperienceCardListCard.module.css");
  const [base, desktop] = styles.split("@media (min-width: 760px) {");
  const scope = ':global(.app-main [data-archive-project-detail-view="true"]) .card';
  assert.ok(!base.includes(scope));
  assert.match(base, /aspect-ratio: 720 \/ 1280/);
  assert.match(desktop.split(scope + " {")[1].split("}")[0], /grid-template-columns: 84px minmax\(0, 1fr\)/);
  assert.match(desktop.split(scope + " > a:first-child {")[1].split("}")[0], /aspect-ratio: 3 \/ 4/);
});
