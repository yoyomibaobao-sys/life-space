import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const page = fs.readFileSync(new URL("../app/archive/page.tsx", import.meta.url), "utf8");
const taxonomy = fs.readFileSync(new URL("../components/archive-ui/ArchiveTaxonomyPanel.tsx", import.meta.url), "utf8");
const androidShell = fs.readFileSync(new URL("../mobile-offline-src/main.tsx", import.meta.url), "utf8");
const cloudCreatePage = fs.readFileSync(new URL("../app/archive/new/page.tsx", import.meta.url), "utf8");
const legacyLocalCreatePage = fs.readFileSync(new URL("../app/local/archive/new/page.tsx", import.meta.url), "utf8");

test("installed Android uses a unified project list while preserving the pending queue", () => {
  assert.match(androidShell, /function w5WorkspaceSources\(/);
  assert.match(androidShell, /return auth === "checking" \? \[\] : \["cloud"\]/);
  assert.match(androidShell, /function cloudListWithDrafts[\s\S]*?pending\.creating && project[\s\S]*?renderPendingProjectCard\(pending\)/);
  assert.ok(androidShell.includes('sourceOptions={w5WorkspaceSources(offlineOwnerRead ? "offline-owner-read" : auth.status).map'));
  assert.match(androidShell, /const localSpaceEnabled = false;/);
  assert.doesNotMatch(androidShell, /onLocalSpaceVisibilityChange=\{updateLocalSpaceVisibility\}/);
});

test("all clients keep pending projects in the project list", () => {
  const sourceOptions = page.match(/sourceOptions=\{\[([\s\S]*?)\]\}/)?.[1] || "";
  assert.match(sourceOptions, /value: "cloud"/);
  assert.doesNotMatch(sourceOptions, /pending/);
  assert.doesNotMatch(sourceOptions, /value:\s*"(?:all|local)"/);
});

test("online website defaults to cloud and ignores legacy all/local source URL parameters", () => {
  assert.match(page, /const \[activeSource, setActiveSource\] = useState<ArchiveSourceFilter>\("cloud"\)/);
  assert.ok(page.includes('setActiveSource("cloud")'));
  assert.match(page, /const showLocalArchives = false;/);
  assert.doesNotMatch(page, /sourceParam === "pending"|nextSource === "pending"/);
});

test("online website project creation is cloud-only and legacy local-create URLs redirect safely", () => {
  assert.equal(page.includes("/local/archive/new"), false);
  assert.doesNotMatch(page, /const mobileCreateHref[\s\S]*?\/local\/archive\/new/);
  assert.doesNotMatch(cloudCreatePage, /localCreateHref|localHref=|\/local\/archive\/new/);
  assert.match(legacyLocalCreatePage, /router\.replace\("\/archive\/new" \+ window\.location\.search\)/);
});

test("website source tabs hide all/local while the independent category all-filter remains", () => {
  const sourceOptions = page.match(/sourceOptions=\{\[([\s\S]*?)\]\}/)?.[1] || "";
  assert.doesNotMatch(sourceOptions, /value:\s*"(?:all|local)"/);
  assert.match(taxonomy, /\{t\.archive_workspace\.all\}/);
});

test("hiding online local entries does not remove local storage readers or original data modules", () => {
  assert.match(page, /listVisibleLocalArchiveSummaries/);
  assert.match(page, /listVisibleLocalTaxonomyItems/);
  assert.match(page, /showLocalArchives = false/);
});

test("cloud offline cache and temporary pending queue remain wired", () => {
  assert.match(page, /listVisibleCloudOfflineArchiveSummaries/);
  assert.doesNotMatch(page, /data-w5-temporary-space|w5CancelPending/);
  assert.match(page, /data-w5-cloud-pending="true"/);
  assert.match(page, /syncPendingCloudArchive\(/);
  assert.doesNotMatch(page, /cancelNeverUploadedCloudArchive/);
});

test("pending project copy, status, and actions use bilingual translations", () => {
  const en = fs.readFileSync(new URL("../lib/i18n/en.ts", import.meta.url), "utf8");
  const zh = fs.readFileSync(new URL("../lib/i18n/zh.ts", import.meta.url), "utf8");
  const keys = [
    "pending_retry", "pending_create_cloud_project", "pending_upload",
    "pending_upload_action", "pending_retry_action", "pending_view", "pending_back",
    "pending_account_changed",
  ];
  for (const key of keys) {
    assert.ok(page.includes("t.archive_workspace." + key), key + " is used by the remote Android page");
    assert.ok(en.includes(key + ": \""), key + " has an English translation");
    assert.ok(zh.includes(key + ": \""), key + " has a Chinese translation");
  }
  assert.doesNotMatch(page, /待重试|待创建云项目|取消待上传|临时空间|查看／编辑|请登录后查看待上传内容|正在读取待上传内容/);
  assert.doesNotMatch(page, /t\.archive_workspace\.pending_view_edit/);
  assert.match(page, /data-w5-pending-only-detail="true"/);
});
