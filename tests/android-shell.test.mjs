import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("Android shell keeps its identity, HTTPS host, and offline fallback explicit", () => {
  const config = read("capacitor.config.ts");
  const index = read("mobile-shell/index.html");
  const singleRuntime = index.includes('data-android-runtime="bundled"');
  const offline = singleRuntime ? index : read("mobile-shell/offline.html");
  const offlineSource = read("mobile-offline-src/main.tsx");

  assert.match(config, /appId: "com\.youshi\.cultivation"/);
  assert.match(config, /appName: "LifeSpace"/);
  assert.match(read("android/app/src/main/res/values/strings.xml"), /<string name="app_name">LifeSpace<\/string>/);
  assert.match(read("android/app/src/main/res/values/strings.xml"), /<string name="title_activity_main">LifeSpace<\/string>/);
  assert.match(config, /CAPACITOR_SERVER_URL/);
  assert.match(config, /https:\/\/life-space\.uk/);
  assert.match(config, /url\.protocol !== "https:"/);
  assert.match(config, /hostname: cloudUrl\.hostname/);
  assert.match(config, /url: cloudUrl\.origin/);
  assert.match(config, /androidScheme: "https"/);
  assert.match(config, /cleartext: false/);
  assert.match(config, /errorPath: "offline\.html"/);
  const offlineBuild = read("scripts/build-mobile-offline.mjs");
  assert.match(offlineBuild, /"index\.html"/);
  assert.match(offlineBuild, /index\.template\.html/);
  assert.match(index, /LifeSpace·自然/);
  if (singleRuntime) {
    assert.match(index, /id="root"/);
    assert.equal(fs.existsSync(path.join(root, "mobile-shell/offline.html")), false);
  } else {
    assert.doesNotMatch(index, /id="root"/);
    assert.equal(fs.existsSync(path.join(root, "mobile-shell/offline.html")), true);
  }
  assert.match(offlineBuild, /process\.env\.__NEXT_I18N_SUPPORT/);
  assert.match(offlineBuild, /process\.env\.__NEXT_LINK_NO_TOUCH_START/);
  assert.match(offlineBuild, /process\.env\.__NEXT_MANUAL_CLIENT_BASE_PATH/);
  assert.match(offlineBuild, /process\.env\.__NEXT_MANUAL_TRAILING_SLASH/);
  assert.match(offlineBuild, /process\.env\.__NEXT_ROUTER_BASEPATH/);
  assert.match(offlineBuild, /process\.env\.__NEXT_TRAILING_SLASH/);
  assert.match(offline, /本地离线模式/);
  assert.match(offlineSource, /当前离线，本地记录可用/);
});

test("Android system bars use modern edge-to-edge insets and page-aware contrast", () => {
  const config = read("capacitor.config.ts");
  const statusBar = read("components/StatusBarTheme.tsx");
  const globals = read("app/globals.css");
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  const baseStyles = read("android/app/src/main/res/values/styles.xml");
  const api27Styles = read("android/app/src/main/res/values-v27/styles.xml");
  const activity = read(
    "android/app/src/main/java/com/youshi/cultivation/MainActivity.java",
  );
  const nativeSystemUi = read(
    "android/app/src/main/java/com/youshi/cultivation/NativeSystemUiPlugin.java",
  );

  assert.match(config, /SystemBars:[\s\S]*insetsHandling: "disable"/);
  assert.match(config, /SystemBars:[\s\S]*style: "LIGHT"/);
  assert.match(statusBar, /SystemBars\.setStyle/);
  assert.match(statusBar, /SystemBarType\.StatusBar/);
  assert.match(statusBar, /NativeSystemUi\.setStatusBarAppearance/);
  assert.match(statusBar, /--app-status-bar-background/);
  assert.match(statusBar, /nativeWindowAlreadyInsetsWebView/);
  assert.match(statusBar, /nativeWindowInsets = "true"/);
  assert.match(statusBar, /APP_STATUS_BAR_DARK[\s\S]*SystemBarsStyle\.Dark/);
  assert.match(statusBar, /SystemBarsStyle\.Light/);
  assert.match(globals, /\.app-status-bar-surface/);
  assert.match(globals, /--app-safe-area-top/);
  assert.match(globals, /--safe-area-inset-top/);
  assert.match(globals, /data-native-window-insets="true"/);
  assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
  assert.match(baseStyles, /android:statusBarColor">@color\/app_background/);
  assert.doesNotMatch(baseStyles, /windowLightNavigationBar/);
  assert.match(api27Styles, /windowLightNavigationBar/);
  assert.match(activity, /registerPlugin\(NativeSystemUiPlugin\.class\)/);
  assert.match(nativeSystemUi, /@CapacitorPlugin\(name = "NativeSystemUi"\)/);
  assert.match(nativeSystemUi, /decorView\.setBackgroundColor\(color\)/);
  assert.match(nativeSystemUi, /webViewParent\.setBackgroundColor\(color\)/);
  assert.match(nativeSystemUi, /setAppearanceLightStatusBars\(darkIcons\)/);
});

test("Android app increases text by ten percent while preserving the system preference and page scale", () => {
  const activity = read("android/app/src/main/java/com/youshi/cultivation/MainActivity.java");
  assert.match(activity, /systemScale = getResources\(\).getConfiguration\(\).fontScale/);
  assert.match(activity, /setTextZoom\(Math.round\(systemScale \* 110\)\)/);
  assert.doesNotMatch(activity, /setInitialScale|Settings\.System\.put/);
});

test("Android login uses one resize path and blocks IME extracted-text overlays", () => {
  const config = read("capacitor.config.ts");
  const login = read("app/login/page.tsx");
  const navbar = read("components/navbar.tsx");
  const mobileNavigation = read("components/mobile/MobileBottomNavigationView.tsx");
  const globals = read("app/globals.css");
  const nativePlatformHook = read("lib/capacitor/useIsNativeApp.ts");
  const keyboardGuard = read("components/KeyboardLayoutGuard.tsx");
  const rootLayout = read("app/layout.tsx");
  const webView = read(
    "android/app/src/main/java/com/youshi/cultivation/NoExtractUiCapacitorWebView.java",
  );
  const bridgeLayout = read(
    "android/app/src/main/res/layout/capacitor_bridge_layout_main.xml",
  );

  assert.match(config, /Keyboard:[\s\S]*resizeOnFullScreen: false/);
  assert.match(config, /SystemBars:[\s\S]*insetsHandling: "disable"/);
  assert.match(config, /Let adjustResize handle the IME by itself/);
  assert.match(webView, /extends CapacitorWebView/);
  assert.match(webView, /IME_FLAG_NO_FULLSCREEN/);
  assert.match(webView, /IME_FLAG_NO_EXTRACT_UI/);
  assert.match(
    bridgeLayout,
    /com\.youshi\.cultivation\.NoExtractUiCapacitorWebView/,
  );
  assert.doesNotMatch(login, /@capacitor\/keyboard/);
  assert.doesNotMatch(login, /Keyboard\.addListener/);
  assert.doesNotMatch(login, /visualViewport/);
  assert.doesNotMatch(login, /--auth-visible-viewport-height/);
  assert.doesNotMatch(login, /scrollFieldIntoVisibleArea|scrollIntoView\(/);
  assert.match(rootLayout, /<KeyboardLayoutGuard \/>/);
  assert.match(keyboardGuard, /Keyboard\.addListener\("keyboardDidShow"/);
  assert.match(keyboardGuard, /Keyboard\.addListener\("keyboardDidHide"/);
  assert.match(keyboardGuard, /appKeyboardOpen/);
  assert.match(keyboardGuard, /HTMLInputElement/);
  assert.match(keyboardGuard, /HTMLTextAreaElement/);
  assert.match(navbar, /<MobileBottomNavigationView/);
  assert.match(mobileNavigation, /data-mobile-bottom-nav="true"/);
  assert.match(
    globals,
    /data-app-keyboard-open="true"[\s\S]*data-mobile-bottom-nav="true"[\s\S]*display: none !important/,
  );
  assert.match(globals, /data-app-keyboard-open="true"[\s\S]*\.auth-login-page/);
  assert.match(globals, /\.auth-login-page \{[\s\S]*?min-height: 0 !important;[\s\S]*?overflow: visible !important/);
  assert.doesNotMatch(globals, /\.auth-login-page \{[\s\S]*?height: calc\(100dvh/);
  assert.doesNotMatch(login, /minHeight: "calc\(100dvh|overflowY: "auto"/);
  assert.doesNotMatch(globals, /--auth-visible-viewport-height|max\(\s*260px/);
  assert.doesNotMatch(
    globals,
    /data-app-keyboard-open="true"[^}]*body[^}]*overflow: hidden/,
  );
  assert.match(login, /useIsNativeApp\(\)/);
  assert.match(nativePlatformHook, /Capacitor\.isNativePlatform\(\)/);
  assert.match(nativePlatformHook, /useSyncExternalStore/);
  assert.match(login, /isNativeApp === false[\s\S]*?href="\/download\/android"/);
});

test("mobile Market lightbox requests the dark native status bar", () => {
  const marketDetail = read("components/market/MarketDetailView.tsx");

  assert.match(marketDetail, /setIsMobileViewport\(window\.innerWidth < 760\)/);
  assert.match(marketDetail, /isMobileViewport=\{isMobileViewport\}/);
});

test("native Android back closes overlays before route navigation and exits only at home", () => {
  const navigation = read("components/MobileBackNavigation.tsx");

  assert.match(navigation, /hasActiveMobileOverlay\(\)[\s\S]*?window\.history\.back\(\)/);
  assert.match(navigation, /isAppExitRoot\(pathname\)[\s\S]*?App\.exitApp\(\)/);
  assert.match(navigation, /App\.addListener\("backButton"/);
  assert.match(navigation, /window\.history\.back\(\)/);
  assert.doesNotMatch(navigation, /touchstart|touchmove|touchend/);
});

test("release signing is environment-only and local records are excluded from Android backup", () => {
  const gradle = read("android/app/build.gradle");
  const workflow = read(".github/workflows/android-apk.yml");
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  const ignore = read("android/.gitignore");

  assert.match(gradle, /System\.getenv\('ANDROID_KEYSTORE_PATH'\)/);
  assert.match(gradle, /System\.getenv\('ANDROID_KEYSTORE_PASSWORD'\)/);
  assert.doesNotMatch(gradle, /storePassword\s+["'][^"']+["']/);
  assert.match(ignore, /\*\.jks/);
  assert.match(ignore, /\*\.keystore/);
  assert.match(gradle, /ANDROID_VERSION_CODE'\) \?: '33'/);
  assert.match(gradle, /ANDROID_VERSION_NAME'\) \?: '1\.0\.6'/);
  assert.match(workflow, /version_code:\s+description: Monotonically increasing Android version code\s+required: true/);
  assert.match(workflow, /ANDROID_VERSION_CODE: \$\{\{ inputs\.version_code \|\| '' \}\}/);
  assert.match(workflow, /version_name:\s+description: User-facing Android version\s+required: true/);
  assert.match(workflow, /ANDROID_VERSION_NAME: \$\{\{ inputs\.version_name \|\| '' \}\}/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:enableOnBackInvokedCallback="true"/);
});

test("Android updates notify automatically, stay official-only, and require the system installer", () => {
  const activity = read(
    "android/app/src/main/java/com/youshi/cultivation/MainActivity.java",
  );
  const plugin = read(
    "android/app/src/main/java/com/youshi/cultivation/NativeAppUpdatePlugin.java",
  );
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  const filePaths = read("android/app/src/main/res/xml/file_paths.xml");
  const updatePage = read("app/app-update/page.tsx");
  const updateClient = read("lib/android-app-update.ts");
  const updateNotice = read("components/AppUpdateNotifier.tsx");
  const versionEntry = read("components/AndroidAppVersionEntry.tsx");
  const profile = read("app/profile/page.tsx") + read("components/profile/MobileProfilePresentation.tsx");
  const home = read("app/page.tsx");
  const layout = read("app/layout.tsx");

  assert.match(activity, /registerPlugin\(NativeAppUpdatePlugin\.class\)/);
  assert.match(plugin, /@CapacitorPlugin\(name = "NativeAppUpdate"\)/);
  assert.match(plugin, /https:\/\/life-space\.uk\/downloads\/android\/latest\.apk/);
  assert.match(plugin, /getContext\(\)\.getPackageName\(\)\.equals\(archive\.packageName\)/);
  assert.doesNotMatch(plugin, /BuildConfig\./);
  assert.match(plugin, /archiveVersionCode <= currentVersionCode\(\)/);
  assert.match(plugin, /OFFICIAL_SIGNER_SHA256\.equals\(signerSha256\)/);
  assert.match(plugin, /ccc03e33fed7ce95dd4d203aa3451a08cdc175874e4a6ae159b81c367164635d/);
  assert.match(plugin, /expectedSha256\.equals\(toHex\(digest\.digest\(\)\)\)/);
  assert.match(plugin, /DOWNLOAD_ATTEMPTS = 2/);
  assert.match(plugin, /DownloadManager/);
  assert.match(plugin, /setDestinationInExternalFilesDir/);
  assert.match(plugin, /verifyDownloadedFile/);
  assert.match(plugin, /GET_SIGNING_CERTIFICATES \| PackageManager\.GET_SIGNATURES/);
  assert.match(plugin, /Accept-Encoding", "identity"/);
  assert.match(plugin, /while \(bytesWritten < expectedSize\)/);
  assert.match(plugin, /DownloadManager/);
  assert.match(plugin, /downloadVerifiedApkWithDownloadManager/);
  assert.match(plugin, /verifyDownloadedFile/);
  assert.match(plugin, /GET_SIGNING_CERTIFICATES \| PackageManager\.GET_SIGNATURES/);
  assert.match(plugin, /signatures = archive\.signatures/);
  assert.match(plugin, /Intent\.ACTION_VIEW/);
  assert.match(plugin, /application\/vnd\.android\.package-archive/);
  assert.match(plugin, /Settings\.ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(plugin, /openOfficialDownload/);
  assert.match(plugin, /Intent\.CATEGORY_BROWSABLE/);
  assert.match(plugin, /https:\/\/life-space\.uk\/download\/android/);
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(filePaths, /cache-path name="app_updates" path="updates\/"/);

  assert.match(updatePage, /installAndroidUpdate\(checked\.release\)/);
  assert.match(updatePage, /failure === "download" \|\| failure === "installer"/);
  assert.match(updatePage, /await openOfficialDownload\(\)/);
  assert.match(updateClient, /NativeAppUpdate\.installUpdate/);
  assert.match(updateClient, /NativeAppUpdate\.openOfficialDownload/);
  assert.match(updateClient, /release\.version_code > currentVersion\.versionCode/);
  assert.match(versionEntry, /subscribeAndroidUpdates/);
  assert.match(updateClient, /App\.getInfo\(\)/);
  assert.match(updateNotice, /checkAndroidUpdate/);
  assert.match(layout, /<AppUpdateNotifier \/>/);
  assert.doesNotMatch(updateNotice, /installAndroidUpdate|installUpdate\(/);
  assert.match(profile, /<AndroidAppVersionEntry \/>/);
  assert.match(profile, /native: isNativeApp === true/);
  assert.match(profile, /href: "\/download\/android"/);
  assert.doesNotMatch(home, /explicitlyViewingIntroduction/);
  assert.doesNotMatch(layout, /manifest: "\/manifest\.webmanifest"/);
  assert.match(layout, /title: "有时·耕作网页版"/);
});
