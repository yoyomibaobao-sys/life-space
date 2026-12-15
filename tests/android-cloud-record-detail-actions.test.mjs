import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(path, "utf8");
const card = read("components/archive-detail/ArchiveRecordCard.tsx");
const comments = read("components/archive-detail/ArchiveCommentsSection.tsx");
const controller = read("components/archive-ui/CloudArchiveDetailController.tsx");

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

test("website record menu adds images only, keeps quality and camera/file choices together, and removes text edit", () => {
  const webMenu = card.slice(
    card.indexOf("function MobileRecordWebMenu({"),
    card.indexOf("function MobileRecordLocalMenu({"),
  );
  assert.match(webMenu, /copy\.add_photos/);
  assert.match(webMenu, /addMediaPanelOpen/);
  assert.match(webMenu, /qualityControl/);
  assert.match(webMenu, /copy\.take_photo/);
  assert.match(webMenu, /选择文件/);
  assert.match(webMenu, /SwipeHelpOutcomeControl/);
  assert.match(webMenu, /RecordVisibilitySwitch/);
  assert.match(webMenu, /onSetVisibility/);
  assert.match(webMenu, /copy\.forward_to_market/);
  assert.doesNotMatch(webMenu, /onEdit|copy\.edit|MobileRecordEditPanel/);

  const webMeta = card.slice(
    card.indexOf("function MobileRecordWebMetaRow({"),
    card.indexOf("function MobileSameTagLinks({"),
  );
  assert.match(webMeta, /mobileRecordHelpSelectStyle/);
  assert.match(webMeta, /copy\.private_only/);
  assert.match(card, /!androidAppMode && canEditRecord && cycleOptions\.length > 0/);
});

test("desktop website record actions use the same add-only image and state controls as the web menu", () => {
  const desktopActions = card.slice(
    card.indexOf("function DesktopAndMobileRecordActions({"),
    card.indexOf("function DesktopLocalRecordActions("),
  );
  assert.match(desktopActions, /RecordVisibilitySwitch/);
  assert.match(desktopActions, /SwipeHelpOutcomeControl/);
  assert.match(desktopActions, /addMediaPanelOpen/);
  assert.match(desktopActions, /copy\.add_photos/);
  assert.match(desktopActions, /qualityControl/);
  assert.match(desktopActions, /选择文件/);
  assert.match(desktopActions, /copy\.take_photo/);
  assert.match(desktopActions, /aria-expanded=\{addMediaPanelOpen\}/);
  assert.doesNotMatch(desktopActions, /<select|onEdit|copy\.edit/);
});

test("website record visibility is a switch and active help outcomes support left/right swipe", () => {
  const visibility = card.slice(
    card.indexOf("function RecordVisibilitySwitch({"),
    card.indexOf("function SwipeHelpOutcomeControl({"),
  );
  assert.match(visibility, /role="switch"/);
  assert.match(visibility, /aria-checked=\{isPublic\}/);
  const help = card.slice(
    card.indexOf("function SwipeHelpOutcomeControl({"),
    card.indexOf("function MobileRecordLocalMenu({"),
  );
  assert.match(help, /onPointerDown/);
  assert.match(help, /onPointerUp/);
  assert.match(help, /distance < 0 \? "resolved" : null/);
  assert.match(help, /Math\.abs\(distance\) < 24/);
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
