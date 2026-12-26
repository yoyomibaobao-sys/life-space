import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

test("followed projects use real archive columns and expose load failures", async () => {
  const [followPage, followData, profileShared, recentPage] = await Promise.all([
    source("app/follow/page.tsx"),
    source("lib/follow-data.ts"),
    source("lib/user-profile-shared.ts"),
    source("app/profile/recent/page.tsx"),
  ]);

  for (const file of [followPage, followData, profileShared, recentPage]) {
    assert.doesNotMatch(file, /cover_thumb_url/);
  }
  assert.match(followPage, /\.eq\("is_public", true\)/);
  assert.match(followPage, /setProjectLoadError\(true\)/);
  assert.match(followPage, /projectLoadError \? \(/);
  assert.match(followPage, /followT\.project_load_failed/);
});

test("mobile personal and following views stay compact", async () => {
  const [archivePage, followPage, footerStyles] = await Promise.all([
    source("app/archive/page.tsx"),
    source("app/follow/page.tsx"),
    source("components/SiteFooter.module.css"),
  ]);

  assert.match(
    archivePage,
    /localArchives\.length === 0 \? \([\s\S]*?isMobileViewport \? null : \(/
  );
  assert.match(archivePage, /width: 76,[\s\S]*?flex: "0 1 76px"/);
  assert.match(archivePage, /personalSpaceInlineEntryStyle[\s\S]*?fontSize: 13/);
  assert.match(footerStyles, /@media \(max-width: 759px\)[\s\S]*?display: none/);
  assert.match(followPage, /followedUserAllButtonStyle/);
  assert.doesNotMatch(followPage, /followedUserHintStyle/);
  assert.match(followPage, /followedUserSpaceShortcutStyle/);
  assert.match(followPage, /href=\{`\/user\/\$\{item\.id\}`\}/);
});

test("mobile Following has records, saved Experience Cards, and people in the confirmed order", async () => {
  const [followPage, zhCopy, enCopy] = await Promise.all([
    source("app/follow/page.tsx"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
  ]);

  assert.match(followPage, /type TabKey = "projects" \| "experience" \| "users"/);
  assert.match(followPage, /const recordsLabel = shellNavigate \? followT\.records : language === "zh" \? "关注的记录"/);
  assert.match(followPage, /const experienceLabel = shellNavigate \? \(language === "zh" \? "资源" : "Resources"\) : language === "zh" \? "关注的资源" : "Followed resources"/);
  assert.match(followPage, /const usersLabel = language === "zh" \? "关注的用户" : "Followed users"/);
  assert.match(followPage, /\["experience", "videos"\] as const/);
  assert.match(followPage, /key: "projects",[\s\S]*?label: recordsLabel/);
  assert.match(followPage, /key: "experience",[\s\S]*?label: experienceLabel/);
  assert.match(followPage, /key: "users",[\s\S]*?label: followT\.users_mobile/);
  assert.match(followPage, /\.from\("experience_card_bookmarks"\)/);
  assert.match(followPage, /hydrateExperienceCardListItems/);
  assert.match(zhCopy, /records: "记录"[\s\S]*?experience_cards: "经验卡"[\s\S]*?users_mobile: "用户"/);
  assert.match(enCopy, /records: "Records"[\s\S]*?experience_cards: "Experience Cards"[\s\S]*?users_mobile: "People"/);
});

test("mobile followed-user projects use one tappable project-card format", async () => {
  const [followPage, projectCard] = await Promise.all([
    source("app/follow/page.tsx"),
    source("components/project/ProjectSummaryCard.tsx"),
  ]);

  assert.match(followPage, /function MobileFollowProjectCard\(/);
  assert.match(followPage, /<ProjectSummaryCard/);
  assert.match(followPage, /href=\{`\/archive\/\$\{item\.id\}`\}/);
  assert.match(followPage, /categoryLabel=\{native \? compactCategory\(item\.categoryLabel\) : item\.categoryLabel\}/);
  assert.match(followPage, /title=\{item\.title\}[\s\S]*?systemName=\{item\.displaySystemName\}/);
  assert.match(followPage, /latestText=\{item\.latestNote\}[\s\S]*?latestTime=\{item\.latestRecordTime\}/);
  assert.match(followPage, /recordCount=\{item\.recordCount\}[\s\S]*?durationDays=\{item\.durationDays\}/);
  assert.match(followPage, /ownerLine=\{`\$\{item\.ownerName\}/);
  assert.match(projectCard, /<InlineRecordSummary/);
  assert.match(projectCard, /<ProjectMetaLine/);
  assert.doesNotMatch(followPage, /projectMenuOpenId/);
});

test("admin section links remain reachable without long reverse scrolling", async () => {
  const admin = await source("app/admin/memberships/page.tsx");

  assert.match(admin, /id="admin-section-navigation"/);
  assert.match(admin, /function adminAnchorNavStyle\(mobile: boolean\)/);
  assert.match(admin, /position: "sticky"/);
  assert.match(admin, /scrollMarginTop: adminSectionScrollMarginTop/g);
  assert.match(admin, /window\.location\.hash\.slice\(1\)/);
  assert.match(admin, /scrollIntoView\(\{ block: "start" \}\)/);
  assert.match(admin, /!isMobileViewport \? <nav[\s\S]*?id="admin-section-navigation"/);
  assert.doesNotMatch(admin, /<select aria-label=\{t\.admin_memberships\.admin_sections_aria\}/);
  assert.doesNotMatch(admin, /display: isMobileViewport && activeAdminSection !==/);
  const sections = [...admin.matchAll(/<section\s+id="(overview|traffic|payment-review|refund-review|capacity|registrations|account-closures)"/g)].map((match) => match[1]);
  assert.deepEqual(sections, ["overview", "traffic", "payment-review", "refund-review", "capacity", "registrations", "account-closures"]);
});

test("website brand marks use the quieter visual treatment", async () => {
  const [mark, homepage, navbar] = await Promise.all([
    source("components/BrandMark.tsx"),
    source("app/page.tsx"),
    source("components/navbar.tsx"),
  ]);

  assert.match(mark, /tone\?: "standard" \| "quiet"/);
  assert.match(mark, /saturate\(0\.68\) brightness\(1\.08\)/);
  assert.match(homepage, /<BrandMark size=\{40\} tone="quiet"/);
  assert.match(navbar, /<BrandMark size=\{24\} tone="quiet"/);
});
