import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("Android packages a same-origin standalone local project surface", () => {
  const config = read("capacitor.config.ts");
  const packageJson = read("package.json");
  const buildScript = read("scripts/build-mobile-offline.mjs");
  const source = read("mobile-offline-src/main.tsx");
  const parityStyles = read("mobile-offline-src/local-parity.css");
  const shellStyles = read("mobile-offline-src/offline.css");
  const index = read("mobile-shell/index.html");
  const singleRuntime = index.includes('data-android-runtime="bundled"');
  const generated = singleRuntime ? index : read("mobile-shell/offline.html");
  const sharedSourceSwitcher = read("components/archive-ui/ArchiveSourceSwitcher.tsx");
  const sharedPageHeader = read("components/mobile/MobilePageHeaderView.tsx");
  const sharedWorkspace = read("components/archive-ui/ArchiveWorkspaceTemplate.tsx");
  const sharedTaxonomy = read("components/archive-ui/ArchiveTaxonomyPanel.tsx");

  assert.match(config, /hostname: cloudUrl\.hostname/);
  assert.match(config, /url: cloudUrl\.origin/);
  assert.match(config, /errorPath: "offline\.html"/);
  assert.match(read("scripts/build-mobile-offline.mjs"), /"index\.html"/);
  assert.match(read("scripts/build-mobile-offline.mjs"), /index\.template\.html/);
  if (singleRuntime) {
    assert.match(index, /id="root"/);
    assert.equal(fs.existsSync(path.join(root, "mobile-shell/offline.html")), false);
  } else {
    assert.doesNotMatch(index, /id="root"/);
    assert.equal(fs.existsSync(path.join(root, "mobile-shell/offline.html")), true);
  }
  assert.match(packageJson, /"android:sync": "npm run android:offline && cap sync android"/);
  assert.match(buildScript, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(buildScript, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(source, /listVisibleLocalArchiveSummaries/);
  assert.match(source, /resolveAndroidReadOwner\(auth\)/);
  assert.doesNotMatch(source, /inferSingleLocalArchiveOwnerContext/);
  assert.match(source, /createLocalArchive/);
  assert.match(source, /createLocalRecord/);
  assert.match(source, /updateLocalArchiveFields/);
  assert.match(source, /updateLocalRecordFields/);
  assert.match(source, /deleteLocalArchive/);
  assert.match(source, /deleteLocalRecord/);
  assert.match(source, /accept="image\/\*"/);
  assert.match(source, /capture="environment"/);
  assert.match(source, /copy.camera/);
  assert.match(source, /copy.album/);
  assert.match(source, /<MobileBottomNavigationView/);
  assert.match(source, /<KeyboardLayoutGuard \/>/);
  assert.match(shellStyles, /data-app-keyboard-open="true"[\s\S]*data-mobile-bottom-nav="true"[\s\S]*display: none !important/);
  assert.match(source, /<MobilePageHeaderView/);
  assert.match(sharedPageHeader, /data-mobile-page-header="true"/);
  assert.match(source, /<ArchiveProjectCard/);
  assert.match(source, /<DeviceOwnedProjectDetail/);
  assert.match(sharedWorkspace, /<ConnectivityNotice/);
  assert.match(source, /useAndroidConnectivity/);
  assert.match(source, /refreshCloudOfflineCaches/);
  assert.match(source, /syncAndroidAllPendingCloudArchives/);
  assert.match(source, /syncAndroidPendingCloudArchive/);
  assert.match(source, /listPendingCloudSyncSummaries/);
  assert.match(source, /useAndroidAuthState/);
  assert.match(read("lib/android-auth-state.ts"), /auth\.getSession/);
  assert.match(source, /supabase[\s\S]*?\.from\("archives"\)/);
  assert.match(source, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.doesNotMatch(source, /\.order\("updated_at", \{ ascending: false \}\)/);
  assert.doesNotMatch(source, /className="offline-header"|className="brand-mode"/);
  assert.doesNotMatch(parityStyles, /\.offline-status/);
  assert.doesNotMatch(parityStyles, /\.source-row > button:nth-child\(1\)/);
  assert.doesNotMatch(parityStyles, /\.source-row > button:nth-child\(2\)/);
  assert.match(source, /label: copy\.all/);
  assert.match(source, /label: language === "zh" \? "我的项目" : "My projects"/);
  assert.match(source, /<ArchiveWorkspaceTemplate/);
  assert.ok(source.includes('w5WorkspaceSources(offlineOwnerRead ? "offline-owner-read" : auth.status)'));
  assert.match(source, /return auth === "checking" \? \[\] : \["cloud"\]/);
  assert.match(source, /activeSource=\{sourceFilter\}/);
  assert.match(source, /<ArchiveTaxonomyPanel/);
  assert.match(sharedTaxonomy, /archiveCategoryOptions\.map/);
  assert.match(sharedSourceSwitcher, /aria-pressed=\{activeValue === item\.value\}/);
  assert.match(generated, /life-space-local-offline/);
  assert.doesNotMatch(generated, /<script[^>]+src=/i);
  assert.doesNotMatch(generated, /<link[^>]+stylesheet/i);
});

test("online Android hides standalone local controls but preserves existing local data", () => {
  const source = read("mobile-offline-src/main.tsx");
  const profile = read("components/profile/AndroidProfileController.tsx");
  assert.match(source, /LOCAL_SPACE_VISIBILITY_KEY = "lifespace_android_show_local_space_v1"/);
  assert.match(source, /const localSpaceEnabled = false;/);
  assert.match(source, /listVisibleLocalArchiveSummaries/);
  assert.match(source, /createNativeSafStorage|connectLocalSafDirectory/);
  assert.doesNotMatch(source, /onLocalSpaceVisibilityChange=\{updateLocalSpaceVisibility\}/);
  assert.match(source, /data-android-shell-page="s6-local-create-deferred"/);
  assert.ok(source.includes('w5WorkspaceSources(offlineOwnerRead ? "offline-owner-read" : auth.status)'));
  assert.match(profile, /onLocalSpaceVisibilityChange \?/);
});

test("offline shell requires a verified device Owner before reading private local rows", () => {
  const db = read("lib/local-offline-db.ts");
  const source = read("mobile-offline-src/main.tsx");

  assert.match(db, /export async function inferSingleLocalArchiveOwnerContext/);
  assert.match(db, /if \(owners\.size > 1\) return null/);
  assert.match(source, /resolveAndroidReadOwner\(auth\)/);
  assert.match(source, /readOwnerRef\.current[\s\S]*?if \(!privateContext\) \{/);
  assert.doesNotMatch(source, /inferSingleLocalArchiveOwnerContext|rememberLocalOwnerContext/);
});

test("explicit sign-out cannot restore another account from local projects", () => {
  const owner = read("lib/local-owner-context.ts");
  const source = read("mobile-offline-src/main.tsx");
  assert.match(owner, /EXPLICIT_LOCAL_SIGN_OUT_KEY/);
  assert.match(owner, /window\.localStorage\.setItem\(EXPLICIT_LOCAL_SIGN_OUT_KEY, "1"\)/);
  assert.match(owner, /window\.localStorage\.removeItem\(EXPLICIT_LOCAL_SIGN_OUT_KEY\)/);
  assert.match(source, /wasLocalOwnerExplicitlySignedOut\(\)/);
});

test("offline guests retain the simplified tier; verified Owners may restore protected guide text", () => {
  const source = read("mobile-offline-src/main.tsx");
  const guideCache = read("lib/offline-guide-directory.ts");
  const plantIndex = read("app/plant/page.tsx");

  assert.match(source, /<PlantPage/);
  assert.match(source, /kind: "guide-detail"/);
  const detail = read("components/plant-detail/GuideDetailView.tsx");
  assert.match(source, /<GuideDetailView/);
  assert.match(detail, /setIsSignedIn\(offlineSignedIn\)/);
  assert.match(detail, /getOfflineGuideOverview\(offlineGuide/);
  assert.match(detail, /getOfflineGuideParameters\(offlineGuide/);
  assert.match(source, /full practice guidance, experience cards, and related projects/);
  assert.match(guideCache, /PUBLIC_SOURCES/);
  assert.match(guideCache, /LEGACY_KEY/);
  assert.doesNotMatch(guideCache, /cleanParameters\(row\.parametersZh\)/);
  assert.doesNotMatch(guideCache, /getEnvironmentDetailItems\(/);
  assert.match(plantIndex, /if \(offline \|\| loading \|\| !plants\.length\) return/);
  assert.match(plantIndex, /rememberPublicGuideCatalogRows\("guide", entryData, true\)/);
  assert.match(guideCache, /overviewZh: text\(kind === "plant" \? catalog.summary_zh : catalog.summary\)/);
  assert.doesNotMatch(plantIndex, /parametersZh: hasCloudAccess \? zh\.parameters/);
  assert.match(detail, /canReadFull && content\.parameters\.length > 0/);
  assert.match(guideCache, /overviewEn: text\(catalog.summary_en\)/);
  assert.doesNotMatch(guideCache, /content: catalog.content/);
  assert.doesNotMatch(plantIndex, /\.select\("[^"]*content, content_en/);
});

test("signed RC local data migrates on-device before the old origin is retired", () => {
  const migration = read("lib/local-origin-migration.ts");
  const nextConfig = read("next.config.ts");
  const db = read("lib/local-offline-db.ts");
  const nativeClient = read(
    "android/app/src/main/java/com/youshi/cultivation/LifeSpaceWebViewClient.java",
  );
  const activity = read(
    "android/app/src/main/java/com/youshi/cultivation/MainActivity.java",
  );
  const bridge = read("mobile-shell/legacy-local-bridge.html");

  assert.match(migration, /life-space-canary\.yoyomibaobao\.workers\.dev/);
  assert.match(nextConfig, /frame-src 'self'/);
  assert.match(nextConfig, /life-space-canary\.yoyomibaobao\.workers\.dev/);
  assert.match(migration, /mergeLocalOriginBaseSnapshot/);
  assert.match(migration, /mergeLocalOriginImage/);
  assert.match(db, /export async function mergeLocalOriginBaseSnapshot/);
  assert.match(db, /export async function mergeLocalOriginImage/);
  assert.match(nativeClient, /assets\.open\("public\/legacy-local-bridge\.html"\)/);
  assert.match(nativeClient, /request is sent to workers\.dev/);
  assert.match(activity, /new LifeSpaceWebViewClient\(bridge, getAssets\(\)\)/);
  assert.match(bridge, /lifespace-local-origin-migration-v1/);
  assert.match(bridge, /getAllKeys\(db, IMAGE_STORE\)/);
  assert.match(bridge, /waitForAck\(nonce, "image-ack", seq\)/);
});

test("online legacy local-create URL redirects to cloud creation without deleting protected local-owner data", () => {
  const legacyUrl = read("app/local/archive/new/page.tsx");
  const ownerSync = read("components/LocalOwnerContextSync.tsx");
  const localDb = read("lib/local-offline-db.ts");

  assert.match(legacyUrl, /router\.replace\("\/archive\/new" \+ window\.location\.search\)/);
  assert.doesNotMatch(legacyUrl, /createLocalArchive\(/);
  assert.match(ownerSync, /rememberLocalOwnerContext/);
  assert.match(ownerSync, /preparePendingCloudSyncQueue/);
  assert.match(localDb, /export async function createLocalArchive/);
});

test("explicit Android sign-out hides account-bound offline cache state", () => {
  const source = read("mobile-offline-src/main.tsx");
  const auth = read("lib/android-auth-state.ts");

  assert.match(source, /explicitAndroidLogout/);
  assert.match(auth, /event !== "SIGNED_OUT"/);
  assert.match(auth, /preserveLocalOwner: true/);
  assert.match(auth, /markExplicitlySignedOut/);
  assert.match(source, /setCloudArchives\(\[\]\)/);
  assert.match(source, /privateContext[\s\S]*listVisibleCloudOfflineArchiveSummaries\(privateContext\)/);
  assert.match(source, /setCloudCaches\(cachedCloud\)/);
});

test("Android cloud project covers resolve through the shared signed media layer", () => {
  const source = read("mobile-offline-src/main.tsx");
  const web = read("app/archive/page.tsx");
  assert.match(source, /resolveMediaDisplayPairs\(supabase/);
  assert.match(source, /thumb_path: archive\.cover_thumb_path/);
  assert.match(source, /liveCloudCardImageUrl\(archive\)/);
  assert.match(web, /resolveMediaDisplayPairs\(supabase/);
});

test("Android cloud login uses the shared Turnstile challenge", () => {
  const source = read("mobile-offline-src/main.tsx");
  const buildScript = read("scripts/build-mobile-offline.mjs");
  const workflow = read(".github/workflows/android-apk.yml");
  const authCaptcha = read("components/AuthCaptcha.tsx");
  const turnstileView = read("components/auth/TurnstileChallengeView.tsx");

  assert.match(source, /<AuthCaptcha/);
  assert.match(source, /AUTH_CAPTCHA_ENABLED/);
  assert.match(source, /loginBundledWithTurnstile/);
  assert.match(read("lib/android-auth-session.ts"), /options: \{ captchaToken: input\.captchaToken \}/);
  assert.match(buildScript, /NEXT_PUBLIC_TURNSTILE_SITE_KEY/);
  assert.match(workflow, /vars\.NEXT_PUBLIC_TURNSTILE_SITE_KEY/);
  assert.match(buildScript, /resolveAndroidR2MediaMirrorBuildConfig/);
  assert.ok(workflow.includes("NEXT_PUBLIC_R2_MEDIA_MIRROR_ENABLED: ${{ github.event_name == 'workflow_dispatch' && inputs.version_code != '' && inputs.version_name != '' && secrets.ANDROID_KEYSTORE_BASE64 != '' && 'true' || 'false' }}"));
  assert.ok(workflow.includes("Verify R2 mirror stays disabled for automatic and PR builds"));
  assert.ok(workflow.includes('test "${NEXT_PUBLIC_R2_MEDIA_MIRROR_ENABLED}" = "false"'));
  assert.match(workflow, /NEXT_PUBLIC_R2_MEDIA_MIRROR_SCOPE: production/);
  assert.match(workflow, /NEXT_PUBLIC_R2_MEDIA_MIRROR_ORIGIN: https:\/\/life-space\.uk/);
  assert.match(workflow, /grep -q '\/__internal\/r2\/business-media\/mirror' mobile-shell\/offline\.html/);
  assert.match(workflow, /QA media origin leaked into the formal Android offline shell/);
  assert.match(workflow, /QA media origin leaked into the formal Android single-runtime shell/);
  assert.match(authCaptcha, /TurnstileChallengeView/);
  assert.match(turnstileView, /challenges\.cloudflare\.com\/turnstile/);
});
