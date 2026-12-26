import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

test("private visibility is presented consistently as 私密 / Private without changing stored values", () => {
  const zh = read("lib/i18n/zh.ts");
  const en = read("lib/i18n/en.ts");
  const addRecord = read("app/archive/[id]/AddRecord.tsx");
  const shell = read("mobile-offline-src/main.tsx");
  const location = read("components/record/RecordLocationField.tsx");
  const videoEditor = read("components/video-card/VideoCardEditor.tsx");
  assert.match(zh, /private_only: "私密"/);
  assert.match(en, /private_only: "Private"/);
  assert.ok(addRecord.includes('value: "private", label: language === "zh" ? "私密" : "Private"'));
  assert.match(shell, /private: "私密"/);
  assert.match(shell, /private: "Private"/);
  assert.match(location, /选填，私密/);
  assert.match(location, /Optional · private/);
  assert.match(videoEditor, /私密/);
  assert.match(videoEditor, /Private/);
  for (const [name, text] of Object.entries({zh,en,addRecord,shell,location,videoEditor})) {
    assert.doesNotMatch(text, /仅自己可见|仅自已可见|仅本人可见|\\bOnly me\\b|\\bOnly you\\b|visible only to you|visible only to its owner/i, name);
  }
  assert.match(addRecord, /value: "private"/);
  assert.ok(addRecord.includes('type RecordVisibility = "public" | "private"'));
});

test("Android account page places logout beside the account title and removes it from the identity card", () => {
  const view = read("components/profile/MobileProfileView.tsx");
  assert.match(view, /账户信息/);
  assert.match(view, /profileHeaderLogoutButtonStyle/);
  assert.match(view, /color: "#785b3c"/);
  assert.doesNotMatch(view, /profileIdentityLogoutButtonStyle/);
  const androidIdentity = view.slice(view.indexOf("{androidIdentityLayout ? ("), view.indexOf(") : onBack ? ("));
  assert.doesNotMatch(androidIdentity, /profileIdentityEmailStyle|email\}/);
});

test("public user market cards load in both web and app user spaces", () => {
  const page = read("components/user-space/UserSpaceContent.tsx");
  const feed = read("lib/market-feed.ts");
  const shell = read("mobile-offline-src/main.tsx");
  const webPage = read("app/user/[id]/page.tsx");
  assert.ok(feed.includes("userId?: string"));
  assert.ok(feed.includes('if (userId) query = query.eq("user_id", userId)'));
  assert.ok(page.includes("mobileMode = false"));
  assert.ok(!page.includes("if (!mobileMode) return;"));
  assert.ok(page.includes("void fetchMarketFeed({ userId, limit: 40, sessionManagedByPage: true })"));
  assert.ok(page.includes("publicMarket?.owner === userId && publicMarket.items.length > 0"));
  assert.match(page, /MobileMarketFeedCard/);
  assert.match(page, /mobileMarketListStyle/);
  assert.ok(page.indexOf("<details>") < page.indexOf("集市发布"));
  assert.ok(shell.includes("<UserSpaceContent mobileMode"));
  assert.ok(webPage.includes("<UserSpaceContent key={id} userId={id}"));
});

test("mobile public user info keeps an empty region visible and prioritizes the full username", () => {
  const page = read("components/user-space/UserSpaceContent.tsx");
  const header = read("components/user-space/UserSpaceHeader.tsx");
  assert.ok(page.includes('{region || (language === "zh" ? "地区未填写" : "Location not provided")}'));
  assert.ok(page.includes('{username || "—"}'));
  assert.ok(page.includes('visibleCards ? adoptedCards.length'));
  assert.ok(page.includes('<details className={info.group}>'));
  assert.ok(page.includes('href={`/experience-cards/${card.id}`}'));
  assert.ok(header.includes('if (!avatarUrl) return null;'));
  assert.ok(header.includes('images={[{ url: avatarUrl, alt: username }]}'));
  assert.ok(header.includes('size={24} iconSize={13}'));
  assert.ok(header.includes('fontSize: 13'));
});


test("Android record form places the clarity circle after photos and labels the time row", () => {
  const page = read("mobile-offline-src/main.tsx");
  const photoHeading = page.indexOf("照片（选填）");
  const clarity = page.indexOf("修改清晰度");
  const cameraAction = page.indexOf("{copy.camera}");
  const recordTimeLabel = page.indexOf("{copy.recordTime}");
  const recordTimeSelect = page.indexOf("aria-label={copy.recordTime}");
  assert.ok(photoHeading >= 0 && clarity > photoHeading && clarity < cameraAction);
  assert.ok(cameraAction > clarity && recordTimeLabel > cameraAction && recordTimeSelect > recordTimeLabel);
  assert.ok(page.includes('justifyContent: "space-between", gap: 6, minWidth: 0'));
  assert.ok(page.includes('border: `2px solid ${editQuality ? "#008577" : "#808080"}`'));
  assert.ok(page.includes('background: "#008577"'));
  assert.ok(page.includes('value: "private", label: language === "zh" ? "私密" : "Private"'));
  assert.doesNotMatch(page, /修改画质/);
  assert.ok(page.includes('draftOnly ? (language === "zh" ? "下一步" : "Next")'));
});

test("My Space and project picker use the same sort choices, with creation time first by default", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.ok(shell.includes('const [projectSort, setProjectSort] = useState("created")'));
  assert.ok(shell.includes('const [chooseProjectSort, setChooseProjectSort] = useState("created")'));
  assert.ok(shell.includes('if (sortKey === "created") return Date.parse(row.created_at'));
  assert.ok(shell.includes('.sort((a, b) => compareProjects(a, b, chooseProjectSort))'));
  for (const value of [
    '{ value: "created", label: language === "zh" ? "最新建立"',
    '{ value: "updated", label: language === "zh" ? "最新更新"',
    '{ value: "name", label: language === "zh" ? "名称"',
  ]) assert.ok(shell.includes(value), value);
  assert.ok(shell.indexOf('{ value: "created", label: language === "zh" ? "最新建立"') < shell.indexOf('{ value: "updated", label: language === "zh" ? "最新更新"'));
  assert.ok(shell.includes('<CategorySortControl portalMenu value={chooseProjectSort}'));
  assert.doesNotMatch(shell, /项目编号排序/);
});

test("project selection tabs connect to the panel and the redundant cloud heading is absent", () => {
  const css = read("mobile-offline-src/offline.css");
  const shell = read("mobile-offline-src/main.tsx");
  assert.ok(css.includes('.capture-tabs button[aria-current="page"]::after'));
  assert.match(css, /margin-bottom: -1px/);
  assert.match(css, /border-bottom: 1px solid #dce5d8/);
  assert.ok(!shell.includes('<h2>{copy.cloud}</h2>'));
});

test("media-card menu overlays only in the Android app and preserves desktop flow", () => {
  const page = read("components/video-card/MyVideoCardsContent.tsx");
  const shell = read("mobile-offline-src/main.tsx");
  assert.ok(page.includes("mobileMode = false"));
  assert.ok(page.includes("{mobileMode && openMenuId === card.id ? ("));
  assert.ok(page.includes("{!mobileMode && openMenuId === card.id ? ("));
  assert.ok(page.includes('position: "absolute" as const, top: "calc(100% + 4px)", right: 0'));
  assert.ok(page.includes('position: "relative" as const, justifySelf: "end"'));
  assert.ok(shell.includes("<MyVideoCardsContent mobileMode"));
});

test("membership payment shows the correct one-year dates for Free and Plus accounts", () => {
  const payment = read("app/membership/payment/page.tsx");
  assert.ok(payment.includes("if (membershipResult.error)"));
  assert.ok(payment.includes("const renewal = Boolean(membership && hasActivePlus(membership));"));
  assert.ok(payment.includes("const start = renewal ? new Date(membership!.paid_until!) : new Date();"));
  assert.ok(payment.includes("end.setFullYear(end.getFullYear() + 1);"));
  assert.ok(payment.includes('"续费起始时间" : "Renewal start date"'));
  assert.ok(payment.includes('"预计开通时间" : "Estimated activation date"'));
  assert.ok(payment.includes('"续费到期时间" : "Renewal expiry date"'));
  assert.ok(payment.includes('"预计到期时间" : "Estimated expiry date"'));
});

test("guest Follow page shows the approved welcome prompt before register and login", () => {
  const shell = read("mobile-offline-src/main.tsx");
  const intro = read("components/brand/AndroidBrandIntroduction.tsx");
  const start = shell.indexOf('guestActions={auth.status === "signed-out"');
  const end = shell.indexOf("prepare={Boolean(previewOwner", start);
  assert.ok(start >= 0 && end > start);
  const guestActions = shell.slice(start, end);
  assert.ok(guestActions.includes("欢迎加入 LifeSpace"));
  assert.ok(guestActions.indexOf("欢迎加入 LifeSpace") < guestActions.indexOf('className="submit-row"'));
  assert.doesNotMatch(intro, /欢迎加入 LifeSpace/);
});

test("desktop Follow removes the duplicate title and oversized summary cards", () => {
  const page = read("app/follow/page.tsx");
  assert.doesNotMatch(page, /<h1 style=\{titleStyle\}>\{followT\.title\}/);
  assert.doesNotMatch(page, /\bSummaryCard\b|summaryWrapStyle|summaryCardStyle/);
  assert.ok(page.includes('padding: "6px 16px 32px"'));
});

test("desktop My Space and Guide use compact headers, category cards, and filters", () => {
  const archive = read("app/archive/page.tsx");
  const identity = read("components/archive-ui/PersonalSpaceMobileIdentity.tsx");
  const toolbar = read("components/archive/ArchiveToolbar.tsx");
  const nav = read("components/archive-ui/PersonalSpaceSectionNav.tsx");
  const plant = read("app/plant/page.tsx");
  const guideTabs = read("components/plant/GuideCategoryTabs.module.css");
  assert.ok(archive.includes('"10px 16px 32px"'));
  assert.ok(identity.includes('<h1 style={personalSpaceUsernameStyle}>{username}</h1>'));
  assert.doesNotMatch(identity, /personalSpaceTitleStyle/);
  assert.ok(toolbar.includes("const [expanded, setExpanded] = useState(false)"));
  assert.ok(toolbar.includes("aria-expanded={expanded}"));
  assert.ok(toolbar.includes("{expanded && <div"));
  assert.ok(!archive.includes("<PersonalSpaceDesktopIdentity"));
  assert.ok(nav.includes('padding: "7px 2px"'));
  assert.ok(!plant.includes("{t.plant.title}"));
  assert.ok(plant.includes("repeat(6, minmax(0, 1fr))"));
  assert.ok(plant.includes("publicGuideGridStyle(isMobileViewport)"));
  assert.ok(guideTabs.includes("min-height: 34px"));
});

test("Plus membership labels and brief rights summary match the current access model", () => {
  const zh = read("lib/i18n/zh.ts");
  const en = read("lib/i18n/en.ts");
  const profile = read("app/profile/page.tsx");
  const mobileProfile = read("components/profile/MobileProfileView.tsx");
  assert.ok(zh.includes('registered_user_rights: "可浏览公开内容"'));
  assert.ok(zh.includes('open_renew_info: "开通 Plus 会员"'));
  assert.ok(zh.includes('payment_page_title: "开通 Plus 会员"'));
  assert.ok(en.includes('registered_user_rights: "Can browse public content"'));
  assert.ok(profile.includes('href="/membership"'));
  assert.ok(mobileProfile.includes('"开通 Plus 会员" : "Open Plus membership"'));
});
