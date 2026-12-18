import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const bundle = await build({entryPoints:["lib/market-cover-selection.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {getSelectedMarketCoverId} = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));

test("no configured cover cannot mark every null-URL image selected", () => {
  const rows = [{id:"record",path:"owner/record/a.jpg",url:null},{id:"upload",path:"owner/market/b.jpg",url:null}];
  assert.equal(getSelectedMarketCoverId({cover_image_path:null,cover_image_url:null}, rows), null);
  assert.equal(getSelectedMarketCoverId({cover_image_path:rows[1].path,cover_image_url:null}, rows), "upload");
  assert.equal(getSelectedMarketCoverId({cover_image_path:rows[0].path,cover_image_url:null}, rows), "record");
  assert.equal(getSelectedMarketCoverId({cover_image_url:"https://example.invalid/storage/v1/object/public/media/owner/record/a.jpg"}, rows), "record");
  assert.equal(getSelectedMarketCoverId({cover_image_path:rows[0].path}, [...rows,{...rows[0],id:"duplicate"}]), "record");
});

test("cover selection is owner-checked and calls the existing protected cover mutation", () => {
  const source = readFileSync("app/market/[id]/edit/page.tsx","utf8");
  assert.match(source,/const isCover = currentCoverId === media.id/);
  assert.match(source,/media.market_post_id !== item.id \|\| media.user_id !== user.id/);
  assert.match(source,/thumbPath: getMediaThumbObjectPath\(media\)/);
  assert.match(source,/await reloadMarketPost\(item.id\)/);
});

test("desktop profile preview has two visible adoption columns, three recent items each, and original/full links", () => {
  const page = readFileSync("app/profile/page.tsx","utf8");
  const preview = readFileSync("components/profile/ProfileAdoptionPreview.tsx","utf8");
  const css = readFileSync("app/desktop-collection-headers.css","utf8");
  assert.match(page,/\{isMobileViewport \? <div style=\{membershipRightsStyle\}>/);
  assert.match(page,/!isMobileViewport && isNativeApp === false && user/);
  assert.match(page,/<ProfileAdoptionPreview key=\{user.id\} ownerId=\{user.id\}/);
  assert.match(preview,/const RECENT_LIMIT = 3/);
  assert.match(preview,/\.eq\(direction === "received" \? "receiver_user_id" : "sender_user_id", ownerId\)/);
  assert.match(preview,/\.is\("revoked_at", null\)[\s\S]*?\.limit\(RECENT_LIMIT\)/);
  assert.match(preview,/const DIRECTIONS: Direction\[\] = \["sent", "received"\]/);
  assert.match(preview,/data-adoption-direction=\{direction\}/);
  assert.doesNotMatch(preview,/aria-pressed|setFilter/);
  assert.match(preview,/filter\(row => row.direction === direction\)/);
  assert.match(preview,/\.slice\(0, RECENT_LIMIT\)/);
  assert.match(preview,/className=\{styles.panel\}/);
  assert.match(page,/label=\{language === "en" \? "Suggestions adopted" : "被采纳的次数"\}\s+adoptionMarker/);
  assert.match(preview,/name="helpful-filled"/);
  assert.match(readFileSync("components/profile/MobileProfilePresentation.tsx","utf8"),/adoptionMarker && <span[\s\S]*?name="helpful-filled"/);
  assert.match(preview,/\/profile\/helpful\?tab=/);
  assert.match(preview,/\?record=\$\{row.record_id\}/);
  assert.match(css,/\[data-web-profile-preferences\] \[data-profile-preference-title\]/);
});

test("web market source links directly to the project without record text or time", () => {
  const source = readFileSync("components/market/MarketDetailView.tsx","utf8");
  assert.match(source,/android && sourceRecord \? `\/archive\/\$\{sourceArchiveId\}\?record=\$\{sourceRecord.id\}` : `\/archive\/\$\{sourceArchiveId\}`/);
  assert.match(source,/android && sourceNoteText \?/);
  assert.match(source,/android && sourceTime \?/);
});
