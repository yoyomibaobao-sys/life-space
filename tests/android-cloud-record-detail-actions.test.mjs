import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(path, "utf8");
const card = read("components/archive-detail/ArchiveRecordCard.tsx");
const comments = read("components/archive-detail/ArchiveCommentsSection.tsx");
const controller = read("components/archive-ui/CloudArchiveDetailController.tsx");
const websitePage = read("app/archive/[id]/page.tsx");
const cloudMedia = read("lib/cloud-record-media.ts");
const globalCss = read("app/globals.css");

test("Android cloud record menu has the five agreed actions in order and no media pickers", () => {
  const menu = card.slice(
    card.indexOf("function MobileRecordMoreMenu({"),
    card.indexOf("function MobileRecordWebMenu({"),
  );
  const positions = [
    menu.indexOf("onClick={onEdit}"),
    menu.indexOf("onSetHelpStatus(nextHelpStatus)"),
    menu.indexOf("{cycleAdjustLabel}"),
    menu.indexOf("copy.forward_to_market"),
    menu.indexOf("<DeleteRecordButton"),
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.doesNotMatch(menu, /copy\.take_photo|copy\.add_from_album|onCamera|onAlbum/);
  assert.match(controller, /sameTagLinks=\{sameTagLinksFor\(item\)\} linkTagsOnMobile androidAppMode/);
});

test("website menus retain state actions and do not expose image or text editing", () => {
  const webMenu = card.slice(card.indexOf("function MobileRecordWebMenu({"), card.indexOf("function RecordVisibilitySwitch({"));
  const desktop = card.slice(card.indexOf("function DesktopAndMobileRecordActions({"), card.indexOf("function DesktopLocalRecordActions("));
  for (const menu of [webMenu, desktop]) {
    assert.match(menu, /RecordVisibilitySwitch/);
    assert.match(menu, /SwipeHelpOutcomeControl/);
    assert.doesNotMatch(menu, /copy\.add_photos|copy\.take_photo|qualityControl|onEdit|copy\.edit|type="file"/);
  }
  const desktopTags = card.slice(card.indexOf("function DesktopRecordTags({"), card.indexOf("function DesktopSameTagLinks({"));
  const mobileTags = card.slice(card.indexOf("function MobileRecordWebMetaRow({"), card.indexOf("function MobileSameTagLinks({"));
  assert.ok(desktopTags.indexOf("{addPhotosAction}") < desktopTags.indexOf("t.record.add_tag"));
  assert.ok(mobileTags.indexOf("{addPhotosAction}") < mobileTags.indexOf("copy.add_tag"));
  assert.match(card, /const addPhotosAction = !androidAppMode && canUploadOrHelp && onAddMedia/);
  assert.match(card, /onUpload=\{\(files, qualities\) => onAddMedia\(item.id, files, \{ qualities \}\)\}/);
  assert.match(mobileTags, /mobileRecordHelpSelectStyle/);
  assert.match(mobileTags, /copy\.private_only/);
  assert.match(card, /!androidAppMode && canEditRecord && cycleOptions\.length > 0/);
});

test("website add-photo page previews selected files and supports per-photo quality on responsive layouts", () => {
  const page = card.slice(card.indexOf("function WebRecordAddPhotosPage({"), card.indexOf("function MobileRecordLocalMenu({"));
  assert.match(page, /className="web-add-photos-dialog"/);
  assert.match(page, /el\.showModal\(\)/);
  assert.match(page, /accept="image\/\*"\s+multiple/);
  assert.match(page, /capture="environment"/);
  assert.match(page, /type="checkbox"\s+checked=\{changeQuality\}/);
  assert.doesNotMatch(page, /updateBatchQuality|web-add-photos-batch-quality|统一设置|Set all/);
  assert.match(page, /updatePhotoQuality/);
  assert.match(page, /if \(!enabled\) \{[\s\S]*?quality: defaultQuality/);
  assert.match(page, /photos\.length \? \([\s\S]*?调整照片画质/);
  assert.doesNotMatch(page, /web-add-photo-default-quality|画质：.*shortPhotoQualityLabel/);
  assert.match(page, /photo\.previewUrl/);
  assert.match(page, /photo\.quality/);
  assert.match(page, /className="web-add-photos-selected-heading"/);
  assert.match(page, /className="web-add-photos-quality-toggle"/);
  assert.match(page, /const qualities = selected\.map/);
  assert.match(page, /await onUpload\(files, qualities\)/);
  assert.match(page, /URL\.createObjectURL/);
  assert.match(page, /URL\.revokeObjectURL/);
  assert.match(page, /web-add-photos-grid/);
  assert.doesNotMatch(page, /onReplaceMedia|onDeleteMedia|saveRecordPatch|EditRecord/);
  assert.match(websitePage, /options\.qualities\?\.\[qualityIndex\]/);
  assert.match(cloudMedia, /qualities\?\.\[index\]/);
  assert.match(controller, /qualities: options\?\.qualities/);
  assert.match(globalCss, /\.web-add-photos-grid[\s\S]*?grid-template-columns: repeat\(auto-fill/);
  assert.match(globalCss, /\.web-add-photos-selected-heading \{[\s\S]*?justify-content: space-between/);
  assert.match(globalCss, /\.web-add-photos-quality-toggle \{[\s\S]*?white-space: nowrap/);
  assert.doesNotMatch(globalCss, /\.web-add-photos-quality \{/);
  assert.match(globalCss, /\.web-add-photo-quality select/);
  assert.match(globalCss, /@media \(max-width: 759px\)/);
  assert.match(globalCss, /\.web-add-photo-card \{ grid-template-columns: 88px minmax\(0, 1fr\)/);
});

test("website record visibility is a switch and help outcome thumb follows pointer and commits once", () => {
  const visibility = card.slice(card.indexOf("function RecordVisibilitySwitch({"), card.indexOf("function SwipeHelpOutcomeControl({"));
  assert.match(visibility, /role="switch"/);
  assert.match(visibility, /aria-checked=\{isPublic\}/);
  const help = card.slice(card.indexOf("function SwipeHelpOutcomeControl({"), card.indexOf("function WebRecordAddPhotosPage({"));
  assert.match(help, /onPointerDown/);
  assert.match(help, /onPointerMove/);
  assert.match(help, /onPointerUp/);
  assert.match(help, /setPointerCapture/);
  assert.match(help, /translateX\(/);
  assert.match(help, /distance < 0 \? "resolved" : null/);
  assert.match(help, /Math\.abs\(distance\) >= 24/);
  assert.match(help, /if \(choosing.current\) return/);
  assert.match(help, /onPointerCancel/);
  assert.match(help, /resolvedLabel/);
  assert.match(help, /cancelLabel/);
});

test("Android photo and album entry points remain available inside the edit panel", () => {
  const editPanel = card.slice(
    card.indexOf("function MobileRecordEditPanel({"),
    card.indexOf("function toDateTimeLocalValue("),
  );
  assert.match(editPanel, /onCamera/);
  assert.match(editPanel, /onAlbum/);
  assert.match(editPanel, /copy\.take_photo/);
  assert.match(editPanel, /copy\.add_from_album/);
  assert.match(card, /onCamera=\{androidAppMode && !isLocalMode/);
  assert.match(card, /onAlbum=\{androidAppMode && !isLocalMode/);
});

test("Android detail uses read-only visibility beside comments, tags and same-tag links below content, and help status at the end of comments", () => {
  assert.match(card, /trailingAction=\{androidAppMode[\s\S]*?mobileRecordVisibilityTextStyle/);
  assert.match(card, /tagLinks=\{linkTagsOnMobile \? sameTagLinks : undefined\}/);
  assert.match(card, /mobileRecordVisibilityTextStyle[\s\S]*?statusBadge &&/);
  assert.match(comments, /trailingAction\?: ReactNode/);
  assert.match(comments, /marginLeft: compactMobile \? "auto" : undefined/);
});

test("website desktop record cards place photos before note text, add tile last, tags and state after, comments last", () => {
  const webStart = card.indexOf(") : webRecordLayout ? (");
  const webEnd = card.indexOf(") : (\n          <>", webStart + 10);
  const webBranch = card.slice(webStart, webEnd);
  assert.match(card, /const webRecordLayout = web && !androidAppMode && !isLocalMode/);
  assert.match(card, /className="web-record-media-add-button"/);
  assert.match(card, /addPhotosAction=\{addPhotosGridAction\}/);
  assert.match(card, /objectFit: "contain"/);
  const positions = [
    webBranch.indexOf("<DesktopRecordMediaGrid"),
    webBranch.indexOf("<EditRecord"),
    webBranch.indexOf("<DesktopRecordTags"),
    webBranch.indexOf('className="web-record-tools"'),
    webBranch.indexOf("<ArchiveCommentsSection"),
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(webBranch, /hideWriteCommentAction\s+autoOpenComposerOnExpand/);
  assert.doesNotMatch(webBranch, /addPhotosAction=\{addPhotosAction\}/);
});

test("website comment dropdown replaces adjacent write-comment action without removing composer access", () => {
  assert.match(comments, /hideWriteCommentAction = false/);
  assert.match(comments, /autoOpenComposerOnExpand = false/);
  assert.match(comments, /if \(autoOpenComposerOnExpand\) setComposerOpen\(next\)/);
  assert.match(comments, /!hideWriteCommentAction && canWrite/);
  assert.match(comments, /\{composerOpen \? \(/);
  assert.match(globalCss, /\.web-record-media-grid/);
  assert.match(globalCss, /\.web-record-media-add-button[\s\S]*?aspect-ratio: 4 \/ 3/);
});

test("narrow website record cards use the photo grid and keep app layout unchanged", () => {
  const mobileBranch = card.slice(
    card.indexOf("{isMobileViewport ? ("),
    card.indexOf(") : webRecordLayout ? ("),
  );
  assert.match(mobileBranch, /webLayout=\{webRecordLayout\}/);
  assert.match(mobileBranch, /addPhotosAction=\{webRecordLayout \? addPhotosGridAction : undefined\}/);
  assert.match(mobileBranch, /addPhotosAction=\{webRecordLayout \? null : addPhotosAction\}/);
  assert.match(mobileBranch, /className="web-record-tools"/);
  assert.match(mobileBranch, /autoOpenComposerOnExpand=\{webRecordLayout\}/);
  assert.match(mobileBranch, /trailingAction=\{androidAppMode \?[\s\S]*?webRecordLayout \? null/);
  const mobileGrid = card.slice(card.indexOf("function MobileRecordMediaGrid("), card.indexOf("function DesktopRecordMediaGrid("));
  assert.match(mobileGrid, /webLayout = false/);
  assert.match(mobileGrid, /objectFit: "contain"/);
  assert.match(mobileGrid, /addPhotosAction/);
});
