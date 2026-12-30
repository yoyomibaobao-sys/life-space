import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("Android project details share one presentation across cloud, local, and offline adapters", () => {
  const tabs = read("components/archive-ui/ArchiveProjectDetailTabs.tsx");
  const layout = read("components/archive-ui/archiveProjectDetailLayout.ts");
  const adapters = read("lib/local-archive-detail-adapters.ts");
  const deviceDetail = read("components/archive-ui/DeviceOwnedProjectDetail.tsx");
  const cloudDetail = read("app/archive/[id]/page.tsx");
  const localDetail = read("app/local/archive/[id]/page.tsx");
  const offline = read("mobile-offline-src/main.tsx");

  assert.match(tabs, /archiveProjectDetailTabWrapStyle/);
  assert.match(layout, /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(layout, /archiveProjectDetailHeaderProjectStyle/);
  assert.match(layout, /archiveProjectDetailStatsStyle/);
  assert.match(layout, /archiveProjectDetailEmptyStateStyle/);

  assert.match(cloudDetail, /<ArchiveProjectDetailView/);
  assert.match(cloudDetail, /archiveProjectDetailNoticeLinkStyle|ArchiveProjectDetailView/);
  assert.doesNotMatch(cloudDetail, /archiveDetailTabWrapStyle/);

  assert.match(localDetail, /view=\{ArchiveProjectDetailView\}/);

  assert.match(offline, /<DeviceOwnedProjectDetail/);
  assert.match(deviceDetail, /ArchiveProjectDetailView/);
  assert.match(deviceDetail, /<ArchiveRecordCard/);
  assert.match(deviceDetail, /variant="local"/);
  assert.doesNotMatch(offline, /className="top-tabs"/);
  assert.doesNotMatch(offline, /className="property-list"/);
  assert.doesNotMatch(offline, /<ArchiveRecordCardShell/);

  assert.match(adapters, /isCloudOfflineCacheArchive/);
  assert.match(adapters, /canEditLocalArchiveFields/);
  assert.match(adapters, /canEditLocalArchiveRecord/);
  assert.match(deviceDetail, /canEditLocalArchiveRecord\(archive, source, ownerContext\)/);
  assert.match(deviceDetail, /const editable = source \? canEditLocalArchiveRecord/);
  assert.match(deviceDetail, /mode=\{editable && !pending \? "owner" : "viewer"\}/);
  assert.doesNotMatch(deviceDetail, /archiveCopy\.cloud_read_only_notice/);
  assert.doesNotMatch(read("components/archive-ui/CloudArchiveDetailController.tsx"), /copy\.cloud_read_only_notice/);
  const controller = read("components/archive-ui/CloudArchiveDetailController.tsx");
  assert.match(controller, /publication = peekCloudPickerResume\(userId, archiveId\)/);
  assert.match(controller, /reviewId = publication\?\.phase === "reconcile-only" \? publication\.requestId : null/);
  assert.doesNotMatch(controller, /statusNotice=|核对并补图|缺少回执|close-editor/);
  assert.doesNotMatch(controller, /上传结果待确认|待联网核对上传结果/);
  assert.doesNotMatch(cloudDetail, /archiveCopy\.cloud_(?:trial_|paid_)?read_only_notice|statusNotice=\{/);
  assert.doesNotMatch(read("app/archive/page.tsx"), /t\.archive\.cloud_(?:trial_|paid_)?read_only_notice|pending_sync_workspace_notice/);
  assert.doesNotMatch(offline, /此项目有内容等待上传/);
  assert.doesNotMatch(offline, /onClick=\{\(\) => void uploadPending\(detail\.archive\.id\)\}/);
  assert.doesNotMatch(deviceDetail, /archiveCopy\.saved_on_this_device/);
  assert.match(deviceDetail, /isCloudCache \? workspaceCopy\.cloud_cache_copy/);
  assert.match(deviceDetail, /encyclopediaHref/);
  assert.match(read("components/archive-ui/ArchiveProjectDetailView.tsx"), /archiveProjectDetailGuideLinkStyle/);
  assert.match(layout, /archiveProjectDetailGuideLinkStyle/);
  assert.doesNotMatch(deviceDetail, /archiveCopy\.pending_sync_workspace_notice/);
  assert.match(deviceDetail, /statusDetail=\{pendingRecordCount > 0[\s\S]*?条记录待上传/);
  assert.match(deviceDetail, /isPendingCloudSyncStatus\(record\.sync\.status\) \|\|\s*record\.images\.some/);
  assert.match(offline, /<DeviceOwnedProjectDetail\s+view=\{ArchiveProjectDetailView\}\s+showFloatingAdd=\{false\}/);
  assert.match(offline, /<DeviceOwnedProjectDetail\s+detail=\{cached\}[^\n]*showFloatingAdd=\{false\}/);
});

test("Android project detail pins its title, stats and tabs and shortens latest progress only in the app", () => {
  const view = read("components/archive-ui/ArchiveProjectDetailView.tsx");
  const device = read("components/archive-ui/DeviceOwnedProjectDetail.tsx");
  const cloud = read("components/archive-ui/CloudArchiveDetailController.tsx");
  const publicDetail = read("components/archive-ui/ReadonlyPublicProjectDetail.tsx");
  const publicRoute = read("components/archive-ui/PublicCloudArchiveRouteController.tsx");
  const card = read("components/archive-detail/ArchiveRecordCard.tsx");
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(view, /stickyMobileChrome = false/);
  assert.match(view, /data-android-sticky-project-chrome/);
  assert.match(view, /position: "sticky"/);
  assert.match(device, /stickyMobileChrome=\{androidCompactChrome\}/);
  assert.match(cloud, /stickyMobileChrome=\{androidCompactChrome\}/);
  assert.match(publicDetail, /stickyMobileChrome=\{androidCompactChrome\}/);
  assert.match(publicRoute, /androidCompactChrome=\{androidCompactChrome\}/);
  assert.match(shell, /<DeviceOwnedProjectDetail[\s\S]*?androidCompactChrome/);
  assert.match(shell, /<CloudArchiveDetailController[\s\S]*?androidCompactChrome/);
  assert.match(shell, /<PublicCloudArchiveRouteController[\s\S]*?androidCompactChrome/);
  assert.match(card, /latestProgressLabel \?\? copy\.latest_progress/);
  assert.match(device, /latestProgressLabel=\{androidCompactChrome \? \(language === "zh" \? "最新" : "Latest"\)/);
  assert.match(cloud, /latestProgressLabel=\{androidCompactChrome \? \(language === "zh" \? "最新" : "Latest"\)/);
  assert.doesNotMatch(read("app/local/archive/[id]/page.tsx"), /androidCompactChrome|stickyMobileChrome/);
  assert.doesNotMatch(read("app/archive/[id]/page.tsx"), /androidCompactChrome|stickyMobileChrome/);
  assert.doesNotMatch(shell, /onClick=\{\(\) => void uploadPending\(detail\.archive\.id\)\}/);
});

test("offline language toggle notifies the shared i18n hook", () => {
  const offline = read("mobile-offline-src/main.tsx");
  const shared = read("lib/i18n/useLanguage.ts");
  assert.match(offline, /const \{ language, setLanguage \} = useLanguage\(\)/);
  assert.match(offline, /setLanguage\(resolved\)/);
  assert.match(shared, /setStoredLanguage\(next\)/);
  assert.match(shared, /LANGUAGE_EVENT = "lifespace-language-change"/);
  assert.match(shared, /dispatchEvent\(new CustomEvent<Language>\(LANGUAGE_EVENT/);
  assert.match(shared, /addEventListener\(LANGUAGE_EVENT, handleLanguageChange\)/);
});

test("mobile detail renders one header even without the website stylesheet", async () => {
  const filename = `.archive-detail-render-${process.pid}.cjs`;
  const output = path.join(root, filename);
  try {
    const result = await build({
      entryPoints: ["components/archive-ui/ArchiveProjectDetailView.tsx"],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
      packages: "external",
      outfile: output,
      plugins: [{
        name: "css-module-stub",
        setup(pluginBuild) {
          pluginBuild.onLoad({ filter: /\.module\.css$/ }, () => ({
            contents: "export default {}", loader: "js",
          }));
          pluginBuild.onResolve({ filter: /^@\/lib\/use-guarded-record-image$/ }, () => ({
            path: "guarded-record-image-hook", namespace: "test-stub",
          }));
          pluginBuild.onLoad({ filter: /.*/, namespace: "test-stub" }, () => ({
            contents: "export function useGuardedRecordImage(source) { return source; }", loader: "js",
          }));
        },
      }],
    });
    fs.writeFileSync(output, result.outputFiles[0].contents);
    const View = createRequire(import.meta.url)(output).default;
    const props = {
      archive: { id: "sample", title: "离线", category: "plant", status: "active" },
      records: [], cycles: [], cycleEnabled: false, mode: "owner",
      capabilities: { canWriteArchive: false, canManageCycle: false },
      language: "zh", copy: { detail_navigation: "详情", details: "记录", dossier: "档案" },
      username: "", archiveDisplayName: "", archiveCategoryLabel: "",
      recordCount: 0, durationDays: null, activeTab: "experience",
      onTabChange: () => {}, experienceTabLabel: "经验", experienceContent: null,
      onToggleArchiveVisibility: () => {}, headerFallbackHref: "/archive",
      headerBackLabel: "返回", onHeaderBack: () => {},
      emptyRecordsText: "无", renderRecord: () => null,
    };
    const mobile = renderToStaticMarkup(React.createElement(View, {
      ...props, isMobileViewport: true,
    }));
    const desktop = renderToStaticMarkup(React.createElement(View, {
      ...props, isMobileViewport: false,
    }));
    const withPending = renderToStaticMarkup(React.createElement(View, {...props, isMobileViewport:true, statusBadge:"云端缓存", statusDetail:"1条记录待上传"}));
    assert.match(withPending, /云端缓存<\/span><span data-pending-record-count="true"[^>]*>1条记录待上传/);
    assert.doesNotMatch(mobile, /data-pending-record-count/);
    assert.equal((mobile.match(/<header\b/g) || []).length, 1);
    assert.equal((mobile.match(/<h1\b/g) || []).length, 0);
    assert.equal((desktop.match(/<header\b/g) || []).length, 2);
    assert.equal((desktop.match(/<h1\b/g) || []).length, 1);
  } finally {
    fs.rmSync(output, { force: true });
  }
});

test("cloud project detail removes the top-right three-dot owner menu without deleting the shared menu component", () => {
  const cloudDetail = read("app/archive/[id]/page.tsx");
  const sharedMenu = read("components/archive/MobileArchiveActions.tsx");
  const detailView = read("components/archive-ui/ArchiveProjectDetailView.tsx");
  assert.doesNotMatch(cloudDetail, /MobileArchiveActions/);
  assert.doesNotMatch(cloudDetail, /desktopFollow=\{!isMobileViewport && isOwner && canWriteCloud/);
  assert.match(sharedMenu, /function MobileArchiveActions/);
  assert.match(detailView, /showProfileActions=\{!isMobileViewport && !desktopFollow && !mobileOwnerSettings\}/);
});
