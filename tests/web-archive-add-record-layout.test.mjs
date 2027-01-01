import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("website record composer keeps its collapsible dropdown and compacts record options", async () => {
  const [composer, addRecord, webPage, androidController] = await Promise.all([
    read("components/archive-ui/ArchiveRecordComposer.tsx"),
    read("app/archive/[id]/AddRecord.tsx"),
    read("app/archive/[id]/page.tsx"),
    read("components/archive-ui/CloudArchiveDetailController.tsx"),
  ]);

  assert.ok(composer.includes("<details id=\"add-record\""));
  assert.ok(composer.includes("<summary style={desktopTitleStyle}>"));
  assert.ok(addRecord.includes("const isWebComposer = publicationAccess === undefined;"));
  assert.ok(addRecord.includes("webRecordOptionsRowStyle"));
  assert.ok(addRecord.includes("webRecordTimeLabelStyle"));
  assert.ok(addRecord.includes("webHelpOptionStyle"));
  assert.ok(addRecord.includes('justifyContent: "flex-start"'));
  assert.ok(addRecord.includes('width: "fit-content"'));
  assert.ok(!addRecord.includes('<option value="now">'));
  assert.ok(webPage.includes("<ArchiveAddRecordSection"));
  assert.ok(!webPage.slice(webPage.indexOf("<ArchiveAddRecordSection"), webPage.indexOf("/>", webPage.indexOf("<ArchiveAddRecordSection"))).includes("publicationAccess="));
  assert.ok(androidController.includes("publicationAccess={{ ownerId: userId"));
});

test("Free has no quality controls; Plus quality is an opt-in toggle with per-photo and batch choices", async () => {
  const addRecord = await read("app/archive/[id]/AddRecord.tsx");

  assert.ok(addRecord.includes("hasActivePlus(membership) || (membershipLoading && publicationAccess?.plusPreview === true)"));
  assert.ok(addRecord.includes('{showQualityToggle ? <button type="button" aria-pressed={editQuality} disabled={loading || membershipLoading || !hasActivePlus(membership) || contentBlocked}'));
  assert.ok(addRecord.includes('isWebComposer ? (language === "zh" ? "调整照片画质" : "Adjust photo quality")'));
  assert.ok(addRecord.includes("isWebComposer && hasActivePlus(membership) && editQuality && files.length > 1"));
  assert.ok(addRecord.includes("hasActivePlus(membership) && editQuality && ("));
  assert.ok(addRecord.includes("webPhotoPreviewStyle"));
  assert.ok(addRecord.includes("webPhotoQualitySelectStyle"));
  assert.ok(addRecord.includes("(isWebComposer || publicationAccess ? shortPhotoQualityLabel : photoQualityLabel)"));
  assert.ok(!addRecord.includes("!publicationAccess && hasActivePlus(membership) && files.length > 1"));
});

test("website photo and publish controls use compact styles while Android branches keep existing styles", async () => {
  const addRecord = await read("app/archive/[id]/AddRecord.tsx");
  assert.ok(addRecord.includes("isWebComposer ? webPhotoHeadingStyle : mobilePhotoHeadingStyle"));
  assert.ok(addRecord.includes('isWebComposer ? webPhotoActionsStyle : { display: "flex", flexWrap: "wrap", gap: 8 }'));
  assert.ok(addRecord.includes("minHeight: isWebComposer ? 40 : 44"));
  assert.ok(addRecord.includes("isWebComposer ? webMobilePhotoSectionStyle : mobilePhotoSectionStyle"));
  assert.ok(addRecord.includes("isWebComposer ? webMobilePhotoButtonStyle : mobilePhotoButtonStyle"));
});

test("the separate Add photos dialog remains independent and unchanged", async () => {
  const card = await read("components/archive-detail/ArchiveRecordCard.tsx");
  assert.ok(card.includes('className="web-add-photos-dialog"'));
  assert.ok(card.includes('className="web-add-photos-actions"'));
  assert.ok(card.includes('className="web-add-photos-footer"'));
});

test("custom record time defaults to the current local time", async () => {
  const addRecord = await read("app/archive/[id]/AddRecord.tsx");
  assert.ok(addRecord.includes("function getCurrentLocalDateTimeInputValue()"));
  assert.ok(addRecord.includes('initialCustomTime || (initialTimeMode === "custom" ? getCurrentLocalDateTimeInputValue() : "")'));
  assert.ok(addRecord.includes('if (e.target.value === "custom" && !customTime)'));
  assert.ok(addRecord.includes("setCustomTime(getCurrentLocalDateTimeInputValue())"));
  assert.ok(!addRecord.includes('publicationAccess && e.target.value === "custom"'));
});

test("web Add Record fields suppress only the global thick focus frame", async () => {
  const [addRecord, globalStyles] = await Promise.all([
    read("app/archive/[id]/AddRecord.tsx"),
    read("app/globals.css"),
  ]);
  assert.ok(addRecord.includes('data-web-record-composer={isWebComposer ? "true" : undefined}'));
  assert.ok(globalStyles.includes('[data-web-record-composer="true"] :is(input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,select):focus-visible'));
  assert.ok(globalStyles.includes("outline:none !important;"));
  assert.ok(globalStyles.includes("outline-offset:0 !important;"));
});

test("My Space web search removes the thick focus frame without changing app search", async () => {
  const [field, styles, searchInput, webWorkspace, archivePage, mobileSource] = await Promise.all([
    read("components/search/MobileSearchField.tsx"),
    read("components/search/MobileSearchField.module.css"),
    read("components/archive-ui/PersonalSpaceSearchInput.tsx"),
    read("components/archive-ui/PersonalSpaceWebWorkspace.tsx"),
    read("app/archive/page.tsx"),
    read("mobile-offline-src/main.tsx"),
  ]);
  assert.ok(field.includes('"personal-space-web"'));
  assert.ok(styles.includes("@media (min-width: 760px)"));
  assert.ok(styles.includes(".personalSpaceWebField.personalSpaceWebField input:focus-visible"));
  assert.ok(searchInput.includes('variant={isWeb ? "personal-space-web" : "default"}'));
  assert.ok(webWorkspace.includes("<PersonalSpaceSearchInput isWeb section={active}"));
  assert.ok(archivePage.includes("isWeb={!Capacitor.isNativePlatform()}"));
  assert.ok(mobileSource.includes("PersonalSpaceSearchInput section={screen.kind"));
});
