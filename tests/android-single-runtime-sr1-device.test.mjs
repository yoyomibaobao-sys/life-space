import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  liveCloudCardImageUrl,
  resolveAndroidArchiveScreen,
} from "../lib/android-shell-app-routes.ts";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const cacheOwned = [
  {
    id: "cache-1",
    local_role: "cloud-offline-cache",
    source_cloud_archive_id: "cloud-1",
  },
];

test("cloud archive with cache still routes to live cloud-detail while online", () => {
  assert.deepEqual(
    resolveAndroidArchiveScreen({
      online: true,
      archiveId: "cloud-1",
      cloudUserId: "owner",
      cloudArchives: [{ id: "cloud-1" }],
      activityOwnerUserId: null,
      hasPublicFeedItem: false,
      ownedLocalArchives: cacheOwned,
    }),
    { kind: "cloud-detail", archiveId: "cloud-1" },
  );
  assert.deepEqual(
    resolveAndroidArchiveScreen({
      online: true,
      archiveId: "cloud-1",
      cloudUserId: "owner",
      cloudArchives: [],
      activityOwnerUserId: null,
      hasPublicFeedItem: false,
      ownedLocalArchives: cacheOwned,
    }),
    { kind: "cloud-detail", archiveId: "cloud-1" },
  );
});

test("cloud archive with cache routes to DeviceOwned cache while offline", () => {
  assert.deepEqual(
    resolveAndroidArchiveScreen({
      online: false,
      archiveId: "cloud-1",
      cloudUserId: "owner",
      cloudArchives: [{ id: "cloud-1" }],
      activityOwnerUserId: null,
      hasPublicFeedItem: false,
      ownedLocalArchives: cacheOwned,
    }),
    { kind: "local-detail", archiveId: "cache-1" },
  );
});

test("online cloud cards use live images even when a cache thumbnail is missing", () => {
  assert.equal(
    liveCloudCardImageUrl({
      display_cover_thumb_url: "https://cdn.example/live-thumb.jpg",
      display_cover_image_url: "https://cdn.example/live.jpg",
      cover_image_url: "https://cdn.example/cover.jpg",
    }),
    "https://cdn.example/live-thumb.jpg",
  );
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /liveCloudCardImageUrl\(archive\)/);
  assert.match(shell, /data-android-live-cloud-list/);
  assert.doesNotMatch(shell, /mappedCloudIds/);
  assert.match(shell, /data-android-live-cloud-list=\{liveCloudWorkspace \? "true" : undefined\}/);
  assert.match(shell, /data-android-cloud-cache-list=\{!liveCloudWorkspace \? "true" : undefined\}/);
  assert.match(shell, /\{liveCloudWorkspace\s*\? \(sourceFilter === "all" \? activeFilteredCloudArchives\.map\(renderCloudProjectCard\) : cloudListWithDrafts\(filteredCloudArchives, renderCloudProjectCard\)\)\s*: \(sourceFilter === "all" \? activeFilteredCloudCaches\.map\(renderCloudCacheCard\) : cloudListWithDrafts\(filteredCloudCaches, renderCloudCacheCard\)\)\}/);
  assert.match(shell, /key=\{readOwnerContext\.userId\}/);
});

test("online cloud workspace never falls back to cache cards when live loading fails", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /const liveCloudWorkspace =\s*online &&\s*Boolean\(authenticatedOwnerContext\) && loadedCloudOwner === authenticatedOwnerContext\?\.userId/);
  assert.match(shell, /cloudError && cloudUserId[\s\S]*notice warning/);
  assert.match(shell, /readOwnerContext && cloudReadable && sourceFilter !== "local"/);
  assert.match(shell, /liveCloudWorkspace \? !filteredCloudArchives\.length : !filteredCloudCaches\.length/);
  assert.match(shell, /cloudLoading \? <section className="app-list-frame" aria-busy="true"/);
  assert.doesNotMatch(shell, /<section className="panel empty">\{copy\.cloudLoading\}/);
  assert.match(shell, /!cloudError \? <section className="panel empty">/);
  assert.doesNotMatch(shell, /\(!online \|\| Boolean\(cloudError\)\)[\s\S]*filteredCloudCaches\.length/);
});

test("cloud cache cards and live owner detail have no independent cloud project copy action", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const card = shell.slice(
    shell.indexOf("function renderCloudProjectCard"),
    shell.indexOf("const baseNavigationItems"),
  );
  assert.doesNotMatch(card, /saveLocalCopy|refreshLocalCopy|openLocalCopy/);
  const cloud = read("components/archive-ui/CloudArchiveDetailController.tsx");
  assert.doesNotMatch(cloud, /canSaveToLocal|onSaveToLocal|saveCloudArchiveToLocal|saveToDevice/);
  assert.match(cloud, /<ArchiveProjectDetailView/);
  assert.match(cloud, /<ArchiveExperienceCards/);
});

test("cloud cache media cannot open lightbox; local and live cloud still can", () => {
  const device = read("components/archive-ui/DeviceOwnedProjectDetail.tsx");
  assert.match(device, /canOpenMediaLightbox=\{!isCloudCache\}/);
  assert.match(device, /if \(isCloudCache\) return/);
  const records = read("components/archive-detail/ArchiveRecordCard.tsx");
  assert.match(records, /canOpenMediaLightbox = true/);
  assert.match(records, /data-media-lightbox="disabled"/);
  const cloud = read("components/archive-ui/CloudArchiveDetailController.tsx");
  assert.match(cloud, /canOpenMediaLightbox/);
  assert.doesNotMatch(cloud, /canOpenMediaLightbox=\{false\}/);
});

test("Android keeps feed controls mounted but replaces cards when offline", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const follow = read("app/follow/page.tsx");
  const market = read("app/market/page.tsx");
  assert.match(shell, /screen\.kind === "public-detail"/);
  assert.match(shell, /screen\.kind === "discover-search"/);
  assert.match(shell, /screen\.kind === "following"/);
  assert.match(shell, /screen\.kind === "market"/);
  assert.match(shell, /screen\.kind === "public-cloud-detail"/);
  for (const kind of [
    "public-detail",
    "discover-search",
    "public-cloud-detail",
  ]) {
    const start = shell.indexOf(`{screen.kind === "${kind}"`);
    assert.ok(start >= 0, kind);
    const block = shell.slice(start, start + 700);
    assert.match(block, kind === "discover-search" ? /offlineContent=\{online \? undefined/ : /!online/);
    if (kind === "discover-search") assert.match(block, /<MobileNetworkUnavailableState/);
    else assert.doesNotMatch(block, /<MobileNetworkUnavailableState/);
  }
  const followingStart = shell.indexOf(`{screen.kind === "following"`);
  assert.ok(followingStart >= 0);
  const followingBlock = shell.slice(followingStart, followingStart + 700);
  assert.match(followingBlock, /<FollowPage/);
  assert.doesNotMatch(followingBlock, /!online.*MobileNetworkUnavailableState/);
  const marketStart = shell.indexOf(`{screen.kind === "market"`);
  assert.ok(marketStart >= 0);
  const marketBlock = shell.slice(marketStart, marketStart + 700);
  assert.match(marketBlock, /<MarketPage/);
  assert.doesNotMatch(marketBlock, /online \? <MarketPage/);
  for (const route of [follow, market]) {
    assert.match(route, /<MobileContentTopBar[\s\S]*shellNavigate && !online \? <MobileNetworkUnavailableState/);
    assert.doesNotMatch(route, /hasFeedCards/);
  }
  assert.match(follow, /useAndroidConnectivity/);
  assert.match(follow, /<MobileNetworkUnavailableState/);
  assert.match(market, /useAndroidConnectivity/);
  assert.match(market, /<MobileNetworkUnavailableState/);
  assert.match(shell, /!online \?[\s\S]*DiscoverProjectGrid/);
});

test("cloud cache badge stays on the cache path, not successful live cloud detail", () => {
  assert.match(
    read("components/archive-ui/DeviceOwnedProjectDetail.tsx"),
    /isCloudCache \? workspaceCopy\.cloud_cache_copy/,
  );
  assert.doesNotMatch(
    read("components/archive-ui/CloudArchiveDetailController.tsx"),
    /cloud_cache_copy/,
  );
});

test("public cloud route reads an actual cover image instead of forcing null", () => {
  const source = read("lib/cloud-archive-detail.ts");
  assert.match(source, /resolveMediaDisplayPairs/);
  assert.doesNotMatch(
    source.slice(source.indexOf("export async function resolveCloudArchiveRoute")),
    /display_image_url: null/,
  );
});
