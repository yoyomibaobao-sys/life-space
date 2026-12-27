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

test("website desktop record cards keep the action menu beside note text and visibility/help beside comments", () => {
  const webStart = card.indexOf(") : webRecordLayout ? (");
  const webEndMatch = /\) : \(\r?\n          <>/.exec(card.slice(webStart + 10));
  const webEnd = webEndMatch ? webStart + 10 + webEndMatch.index : card.length;
  const webBranch = card.slice(webStart, webEnd);
  assert.match(card, /const webRecordLayout = web && !androidAppMode && !isLocalMode/);
  assert.match(card, /className="web-record-media-add-button"/);
  assert.match(card, /addPhotosAction=\{addPhotosGridAction\}/);
  assert.match(card.slice(card.indexOf("function DesktopRecordMediaGrid(")), /objectFit: "cover"/);
  const positions = [
    webBranch.indexOf("<DesktopRecordMediaGrid"),
    webBranch.indexOf('className="web-record-note-row"'),
    webBranch.indexOf("<DesktopAndMobileRecordActions"),
    webBranch.indexOf("<DesktopRecordTags"),
    webBranch.indexOf("<DesktopSameTagLinks"),
    webBranch.indexOf("<ArchiveCommentsSection"),
  ];
  assert.ok(positions.every((position) => position >= 0));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(webBranch, /hideWriteCommentAction\s+showCommentInputTrigger\s+autoOpenComposerOnExpand=\{false\}\s+trailingAction=\{webStatus\}/);
  const contentBeforeComments = webBranch.slice(0, webBranch.indexOf("<ArchiveCommentsSection"));
  assert.doesNotMatch(contentBeforeComments, /className="web-record-tools"/);
  assert.doesNotMatch(contentBeforeComments, /addPhotosAction=\{addPhotosAction\}/);
});

test("website record action menu uses consistent rows for visibility, help, market and trash", () => {
  const desktop = card.slice(card.indexOf("function DesktopAndMobileRecordActions({"), card.indexOf("function DesktopLocalRecordActions("));
  assert.match(desktop, /style=\{webRecordMenuActionRowStyle\}/);
  assert.match(desktop, /style=\{\{ \.\.\.webRecordMenuActionRowStyle, color: "#858b83" \}\}/);
  assert.match(card, /const webRecordMenuActionRowStyle = \{[\s\S]*?minHeight: 38,[\s\S]*?fontSize: 13/);
  assert.match(card, /const helpSwipeOptionStyle = \{[\s\S]*?fontSize: 13/);
  assert.match(globalCss, /\.record-actions\[open\][\s\S]*?min-height:38px !important/);
  assert.match(globalCss, /\[role="group"\] > button \{[\s\S]*?min-height:30px !important/);
});

test("website comments expand without opening the composer; clicking the input opens it", () => {
  assert.match(comments, /hideWriteCommentAction = false/);
  assert.match(comments, /showCommentInputTrigger = false/);
  assert.match(comments, /autoOpenComposerOnExpand,/);
  assert.match(comments, /if \(autoOpenComposerOnExpand !== undefined\) \{\s*setComposerOpen\(autoOpenComposerOnExpand && next\)/);
  assert.match(comments, /else if \(compactMobile && next && canWrite\)/);
  assert.match(comments, /showCommentInputTrigger && canWrite && !composerOpen/);
  assert.match(comments, /onClick=\{\(\) => setComposerOpen\(true\)\}/);
  assert.match(comments, /ref=\{composerInputRef\}/);
  assert.match(comments, /if \(showCommentInputTrigger && composerOpen\) composerInputRef\.current\?\.focus\(\)/);
  assert.match(comments, /!hideWriteCommentAction && canWrite/);
  assert.match(comments, /\{composerOpen \? \(/);
  assert.match(globalCss, /\.web-record-media-grid/);
  assert.match(globalCss, /\.web-record-note-row/);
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
  assert.match(mobileBranch, /style=\{isLocalMode \|\| webRecordLayout \? mobileRecordTextMenuRowStyle : \{ marginTop: 2 \}\}/);
  assert.match(mobileBranch, /isLocalMode \|\| webRecordLayout \? recordMoreMenu : null/);
  assert.doesNotMatch(mobileBranch, /className="web-record-tools"/);
  assert.match(mobileBranch, /showCommentInputTrigger=\{webRecordLayout\}/);
  assert.match(mobileBranch, /autoOpenComposerOnExpand=\{webRecordLayout \? false : undefined\}/);
  assert.match(mobileBranch, /trailingAction=\{androidAppMode \?[\s\S]*?webRecordLayout \? webStatus/);
  const mobileGrid = card.slice(card.indexOf("function MobileRecordMediaGrid("), card.indexOf("function DesktopRecordMediaGrid("));
  assert.match(mobileGrid, /webLayout = false/);
  assert.match(mobileGrid, /style=\{webLayout \? \{[\s\S]*?objectFit: "cover"[\s\S]*?: mobileRecordMediaImageStyle/);
  assert.match(mobileGrid, /addPhotosAction/);
});

test("comment adoption is restricted to the help-record publisher and other users' comments", () => {
  const gate = comments.slice(
    comments.indexOf("const canAdoptSuggestions"),
    comments.indexOf("const [loadedScope"),
  );
  assert.match(gate, /currentUserId && currentUserId === recordOwnerId/);
  assert.ok(gate.includes('recordStatusTag === "help" || recordStatusTag === "resolved"'));
  const actionStart = comments.indexOf("comments.map((comment) =>");
  const actionEnd = comments.indexOf("{showCommentInputTrigger && canWrite", actionStart);
  const commentActions = comments.slice(actionStart, actionEnd);
  assert.match(commentActions, /comment.user_id !== currentUserId && canAdoptSuggestions/);
  assert.ok(commentActions.includes("handleSendFlower(comment)"));
  assert.ok(commentActions.includes("handleRevokeFlower(comment)"));
  const migration = read("supabase/migrations/20261204024449_limit_suggestion_adoption_to_publisher.sql");
  assert.match(migration, /v_record.user_id is distinct from v_user_id/);
  assert.ok(migration.includes("coalesce(v_record.status_tag, '') not in ('help', 'resolved')"));
});

test("comment composer omits the adoption-history guidance sentence", () => {
  const composer = comments.slice(
    comments.indexOf("{composerOpen ?"),
    comments.indexOf("<AppConfirmDialog"),
  );
  assert.doesNotMatch(composer, /trace_prefix|trace_link|trace_suffix|href="\/profile\/helpful"/);
  const helpfulRoute = read("app/profile/helpful/page.tsx");
  assert.ok(helpfulRoute.includes('export { default } from "@/app/profile/flowers/page"'));
  const flowersRoute = read("app/profile/flowers/page.tsx");
  assert.ok(flowersRoute.includes("ProfileFlowersContent"));
});

test("reopening loaded comments keeps the existing list visible during refresh", () => {
  const loadData = comments.slice(
    comments.indexOf("async function loadData()"),
    comments.indexOf("async function handleSubmitComment()"),
  );
  assert.match(loadData, /if \(loadedScope !== scope\) setLoading\(true\)/);

  assert.ok(loadData.includes("setLoadedScope(scope)"));
});
