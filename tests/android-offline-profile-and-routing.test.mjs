import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  parseAndroidShellPath,
  resolveOwnedShellArchiveId,
} from "../lib/android-shell-app-routes.ts";
import { buildOfflineProfileSnapshot } from "../lib/android-offline-profile.ts";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("offline profile does not use the network-only ProfilePage render path", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const profile = read("app/profile/page.tsx");
  const offlineProfile = read("components/profile/AndroidProfileController.tsx") + read("components/profile/MobileProfilePresentation.tsx");

  assert.match(profile, /await supabase\.auth\.getUser/);
  assert.match(profile, /router\.push\(buildLoginHref\("\/profile"\)\)/);
  assert.doesNotMatch(shell, /<ProfilePage/);
  assert.match(shell, /<AndroidProfileController/);
  assert.match(shell, /buildOfflineProfileSnapshot/);
  assert.match(offlineProfile, /snapshot\.membership/);
  assert.match(offlineProfile, /<MobileProfileView/);
  assert.match(read("components/profile/MobileProfileView.tsx"), /账户信息|Account information/);
  assert.match(read("components/profile/MobileProfileView.tsx"), /<MobileProfileModuleTabs/);
  assert.match(offlineProfile, /备份与导出|Backup & export/);
  assert.match(offlineProfile, /开通 Plus 会员|Open Plus membership/);
  assert.match(offlineProfile, /订单进度查询|Order progress/);
  assert.match(offlineProfile, /live\?\.isAdmin/);
  assert.match(read("components/profile/MobileProfilePresentation.tsx"), /export function MobileProfileModuleTabs/);
  assert.match(offlineProfile, /onLogout/);
  assert.match(shell, /explicitAndroidLogout/);
  assert.match(read("lib/android-auth-state.ts"), /clearCloudOfflineCacheOnExplicitLogout/);
});

test("offline /profile can render from stored owner and identity snapshot", () => {
  const snapshot = buildOfflineProfileSnapshot({
    owner: { userId: "user-1", email: "a@example.com" },
    profile: { username: "Garden", avatar_url: null, storage_used: 12, storage_limit: 30 },
    membership: null,
  });

  assert.equal(snapshot.userId, "user-1");
  assert.equal(snapshot.email, "a@example.com");
  assert.equal(snapshot.username, "Garden");
  assert.deepEqual(parseAndroidShellPath("/profile"), { kind: "profile" });
});

test("own /archive/:cloudId stays on live cloud-detail while online", () => {
  const ownedId = resolveOwnedShellArchiveId("cloud-1", [
    { id: "local-plain", source_cloud_archive_id: null },
    {
      id: "cache-1",
      local_role: "cloud-offline-cache",
      source_cloud_archive_id: "cloud-1",
    },
  ]);

  assert.equal(ownedId, "cache-1");
  assert.deepEqual(parseAndroidShellPath("/archive/cloud-1"), {
    kind: "archive",
    id: "cloud-1",
  });

  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /resolveAndroidArchiveScreen/);
  assert.match(shell, /kind: "cloud-detail"/);
  assert.match(shell, /getCloudOfflineCacheByCloudSource/);
  assert.match(shell, /<DeviceOwnedProjectDetail/);
  assert.doesNotMatch(shell, /kind === "public-archive"/);
});

test("owner cached cloud project does not enter ReadonlyPublicProjectDetail first", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const start = shell.indexOf('routed.kind === "archive"');
  const block = shell.slice(start, start + 1600);
  assert.match(block, /resolveAndroidArchiveScreen/);
  assert.match(block, /kind === "cloud-detail"/);
  const liveFirst = block.indexOf('kind === "cloud-detail"');
  const publicLater = block.indexOf("public-detail");
  assert.ok(liveFirst >= 0 && publicLater > liveFirst);
});

test("public discover archives can still use ReadonlyPublicProjectDetail", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /<ReadonlyPublicProjectDetail/);
  assert.match(shell, /row\.archive_id === routed\.id/);
  assert.match(shell, /kind: "public-detail"/);
});

test("/local/archive/:id internal links are taken over by applyShellPath", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.deepEqual(parseAndroidShellPath("/local/archive/local-9"), {
    kind: "local-archive",
    id: "local-9",
  });
  assert.match(shell, /function applyShellPath/);
  assert.match(shell, /applyShellPath\(url\.pathname, url\.search\)/);
  assert.match(shell, /routed\.kind === "local-archive"/);
  assert.match(shell, /openDetail\(routed\.id\)/);
});

test("plant and guide detail links keep their distinct shell routes", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.equal(parseAndroidShellPath("/plant/tomato")?.kind, "plant-detail");
  assert.equal(parseAndroidShellPath("/plant/guide/tomato")?.kind, "guide-detail");
  assert.match(shell, /routed\.kind === "plant-detail"/);
  assert.match(shell, /routed\.kind === "guide-detail"/);
  assert.match(shell, /kind: "plant-detail"/);
  assert.match(shell, /kind: "guide-detail"/);
  assert.match(
    read("components/archive-ui/DeviceOwnedProjectDetail.tsx"),
    /encyclopediaHref/,
  );
});

test("experience list and administrator tools stay inside the Android shell", () => {
  assert.deepEqual(parseAndroidShellPath("/experience"), { kind: "experience" });
  assert.deepEqual(parseAndroidShellPath("/experience-cards"), { kind: "my-experience" });
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /screen\.kind === "my-experience"[\s\S]*?<MyExperienceCardsContent/);
  assert.match(shell, /screen\.returnTo === "my-experience"[\s\S]*?<ExperienceCardContent/);
  assert.deepEqual(parseAndroidShellPath("/admin/memberships"), { kind: "admin-memberships" });
  assert.deepEqual(parseAndroidShellPath("/admin/guides"), { kind: "admin-guides" });
  assert.deepEqual(parseAndroidShellPath("/admin/support"), { kind: "admin-support" });
});

test("profile links stay inside the shell and offline-readable information remains available", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.equal(parseAndroidShellPath("/membership")?.kind, "membership-overview");
  assert.equal(parseAndroidShellPath("/membership/payment")?.kind, "membership-payment");
  assert.equal(parseAndroidShellPath("/membership/refund")?.kind, "profile");
  assert.equal(parseAndroidShellPath("/profile/project-categories")?.kind, "project-categories");
  assert.equal(parseAndroidShellPath("/profile/recent")?.kind, "recent");
  assert.equal(parseAndroidShellPath("/profile/activity")?.kind, "profile-activity");
  assert.match(shell, /screen\.kind === "profile-activity"[\s\S]*?<MyActivityPanel/);
  assert.equal(parseAndroidShellPath("/profile/trash")?.kind, "trash");
  assert.equal(parseAndroidShellPath("/membership/benefits")?.kind, "membership-benefits");
  assert.equal(parseAndroidShellPath("/profile/data-security")?.kind, "data-security");
  assert.equal(parseAndroidShellPath("/legal")?.kind, "legal");
  assert.deepEqual(parseAndroidShellPath("/legal/privacy"), { kind: "legal-page", id: "privacy" });
  assert.equal(parseAndroidShellPath("/feedback")?.kind, "feedback");
  assert.equal(parseAndroidShellPath("/app-update")?.kind, "app-update");
  assert.equal(parseAndroidShellPath("/admin/memberships")?.kind, "admin-memberships");
  assert.equal(parseAndroidShellPath("/admin/guides")?.kind, "admin-guides");
  assert.equal(parseAndroidShellPath("/admin/support")?.kind, "admin-support");
  assert.match(shell, /<AndroidProfileInfoPage/);
  assert.match(shell, /showToast\(copy\.needNetwork\)/);
  assert.match(shell, /event\.preventDefault\(\)/);
});

test("signed-out Follow stays in the Android shell instead of forcing login", () => {
  const follow = read("app/follow/page.tsx");
  assert.match(follow, /if \(!shellNavigate\) navigate\(buildLoginHref\(getCurrentInternalPath\(\)\)\)/);
});

test("Android packs visible source tabs from the left and web keeps fixed slots", () => {
  const switcher = read("components/archive-ui/ArchiveSourceSwitcher.tsx");
  const shell = read("mobile-offline-src/main.tsx");
  const web = read("app/archive/page.tsx");
  assert.match(switcher, /repeat\(3, minmax\(0, 1fr\)\) auto/);
  assert.match(switcher, /gridColumn: 4/);
  assert.match(switcher, /value === "cloud"\) return 2/);
  assert.match(switcher, /value === "local"\) return 3/);
  assert.match(switcher, /packVisibleSources \? index \+ 1 : sourceSlotColumn\(item\.value\)/);
  assert.match(shell, /packVisibleSources/);
  assert.match(web, /packVisibleSources=\{isCapacitorAndroid\(\)\}/);
});

test("trash cards retain local and cloud preview images", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /previewImage: project\.cover_image/);
  assert.match(shell, /previewUrl: item\.previewUrl/);
  assert.match(shell, /trash-item-image/);
});

test("profile child-page back restores the prior shell scroll position", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /scrollY: window\.scrollY/);
  assert.match(shell, /restoreShellScroll\(event\.state\?\.scrollY\)/);
  assert.match(shell, /function goBackInShell/);
  assert.match(shell, /window\.history\.back\(\)/);
  assert.match(shell, /onBack=\{\(\) => goBackInShell\(\{ kind: "list" \}\)\}/);
});

test("guest Android profile route uses the welcome page until a verified identity exists", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.match(shell, /const showGuestProfileWelcome = screen\.kind === "profile" && !hasAuthenticatedIdentity;/);
  const start = shell.indexOf('{screen.kind === "profile" && !hasAuthenticatedIdentity ? (');
  const end = shell.indexOf('{screen.kind === "adoption-sources"', start);
  assert.ok(start >= 0 && end > start);
  const profileRoute = shell.slice(start, end);
  assert.ok(profileRoute.includes("<AndroidBrandIntroduction"));
  assert.ok(profileRoute.indexOf("<AndroidProfileController") > profileRoute.indexOf("<AndroidBrandIntroduction"));
  assert.match(profileRoute, /onRegister=\{auth\.status === "signed-out" && online \?/);
  assert.match(profileRoute, /onLogin=\{auth\.status === "signed-out" && online \?/);
  assert.match(shell, /\{!\["welcome", "register", "check-email"\]\.includes\(screen\.kind\) && !showGuestProfileWelcome \?/);
});
