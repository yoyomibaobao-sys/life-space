import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

async function bytes(path) {
  return readFile(new URL(`../${path}`, import.meta.url));
}

test("crop cycles stay opt-in and support concurrent rename, trash, and restore", async () => {
  const [
    migration,
    trashMigration,
    settings,
    cloudDetail,
    localDetail,
    localOwned,
    timeline,
    localDb,
    localSync,
  ] = await Promise.all([
    source("supabase/migrations/20260824120000_add_archive_cycle_preferences.sql"),
    source("supabase/migrations/20260827000119_add_archive_cycle_trash.sql"),
    source("components/archive-detail/ArchiveCycleSettings.tsx"),
    source("app/archive/[id]/page.tsx"),
    source("app/local/archive/[id]/page.tsx"),
    source("components/archive-ui/DeviceOwnedProjectDetail.tsx"),
    source("components/archive-detail/ArchiveCycleTimeline.tsx"),
    source("lib/local-offline-db.ts"),
    source("lib/local-to-cloud-sync.ts"),
  ]);

  assert.match(migration, /cycle_enabled boolean not null default false/i);
  assert.match(migration, /next_cycle_name text/i);
  assert.match(migration, /display_name text/i);
  assert.match(migration, /char_length\(btrim\(next_cycle_name\)\) between 1 and 80/i);
  assert.match(settings, /role="switch"/);
  assert.match(settings, /enabled \? copy\.cycle_enabled : copy\.cycle_disabled/);
  assert.doesNotMatch(settings, /nextCycleName/);
  assert.match(cloudDetail, /cycleEnabled \? cycles : \[\]/);
  assert.match(cloudDetail, /rpc\("create_archive_cycle"/);
  assert.match(cloudDetail, /rpc\("move_archive_cycle_to_trash"/);
  assert.match(cloudDetail, /update\(\{ display_name: displayName\.trim\(\)\.slice\(0, 80\) \|\| null \}\)/);
  assert.match(localOwned, /onRenameCycle=\{canEditArchive && cycleEnabled/);
  assert.match(localDetail, /restoreLocalArchiveCycle/);
  assert.match(timeline, /copy\.rename_cycle/);
  assert.match(timeline, /cycleDateStyle[^]*?<CardActions label=\{t.nav.more_actions\}/);
  assert.match(timeline, /ungrouped: true/);
  assert.match(timeline, /recordCountText\(ungroupedRecords.length\)/);
  assert.match(timeline, /recordCountText\(cycleRecords.length\)/);
  assert.equal(timeline.match(/style=\{cycleChevronStyle\}/g)?.length, 2);
  assert.match(timeline, /cycle\.display_name \|\| terminology\.cycleLabel/);
  assert.match(localDb, /display_name: normalizeOptionalText\(displayName\)\?\.slice\(0, 80\) \|\| null/);
  assert.match(localDb, /trashed_cycles\?: LocalArchiveCycleTrash\[\]/);
  assert.match(localDb, /export async function deleteLocalArchiveCycle/);
  assert.match(localDb, /export async function restoreLocalArchiveCycle/);
  assert.match(localSync, /display_name: cycle\.display_name \|\| null/);
  assert.match(trashMigration, /create or replace function public\.create_archive_cycle/);
  assert.match(trashMigration, /max\(ac\.cycle_no\)/);
  assert.match(trashMigration, /create or replace function public\.restore_archive_cycle_from_trash/);
  assert.match(trashMigration, /Duplicate display names are allowed/i);
});

test("mobile My Space is single-line and taxonomy actions move to long press", async () => {
  const [archivePage, identity, workspace, sourceSwitcher, taxonomy] = await Promise.all([
    source("app/archive/page.tsx"),
    source("components/archive-ui/PersonalSpaceMobileIdentity.tsx"),
    source("components/archive-ui/ArchiveWorkspaceTemplate.tsx"),
    source("components/archive-ui/ArchiveSourceSwitcher.tsx"),
    source("components/archive-ui/ArchiveTaxonomyPanel.tsx"),
  ]);

  assert.match(archivePage, /personalSpaceMobileNameRowStyle/);
  assert.match(identity, /membershipLabel/);
  assert.match(archivePage, /personalSpaceStorageTrackStyle/);
  assert.match(archivePage, /personalSpaceStorageTotalStyle/);
  assert.doesNotMatch(archivePage, /storageUsageLabel/);
  assert.match(archivePage, /notificationSlot=\{[\s\S]*?<MobileNotificationLink \/>[\s\S]*?<Link href=\{mobileCreateHref\}[\s\S]*?\+\{t\.nav\.project\}/);
  assert.match(archivePage, /showCreateToolbar=\{Capacitor\.isNativePlatform\(\) && !isMobileViewport\}/);
  assert.match(archivePage, /createProjectSlot=\{!Capacitor\.isNativePlatform\(\) && !isMobileViewport \? <Link href=\{mobileCreateHref\}/);
  assert.match(sourceSwitcher, /flexWrap: singleLine \? "nowrap" : "wrap"/);
  assert.match(sourceSwitcher, /"repeat\(3, minmax\(0, 1fr\)\) auto"/);
  assert.match(sourceSwitcher, /if \(value === "cloud"\) return 2/);
  assert.match(sourceSwitcher, /if \(value === "local"\) return 3/);
  assert.doesNotMatch(workspace, /overflowX:/);

  assert.match(taxonomy, /setTimeout\(\(\) => \{[\s\S]*?onLongPress\(\)[\s\S]*?\}, 520\)/);
  assert.match(taxonomy, /onContextMenu=/);
  assert.match(taxonomy, /role="dialog"/);
  assert.match(taxonomy, /fontSize: "var\(--app-dialog-input-size, 16px\)"/);
  assert.match(taxonomy, /overflowX: compact \? "auto"/);
  assert.match(taxonomy, /compact[\s\S]*?t\.archive_workspace\.subcategory[\s\S]*?t\.archive_workspace\.subcategory_prefix/);
  assert.match(taxonomy, /onDoubleClick=/);
  assert.match(taxonomy, /if \(compact \|\| !onRename\) return/);
  assert.match(taxonomy, /!compact && onDelete/);
});

test("followed users use stable follow order with optional pinning and a long-press menu", async () => {
  const [followPage, zhCopy] = await Promise.all([
    source("app/follow/page.tsx"),
    source("lib/i18n/zh.ts"),
  ]);

  assert.match(followPage, /fetchFollowedPublicProjects/);
  assert.match(followPage, /getTimeValue\(b\.followedAt\) - getTimeValue\(a\.followedAt\)/);
  assert.match(followPage, /lifespace-follow-pinned/);
  assert.match(followPage, /beginUserLongPress/);
  assert.match(followPage, /followT\.pin_user/);
  assert.match(followPage, /followT\.enter_space/);
  assert.match(followPage, /setUserConfirmId\(userMenuTargetId\)/);
  assert.equal(followPage.split("{selectedUserActions}").length - 1, 2);
  assert.ok(followPage.includes('href={`/user/${selectedUser.id}`}'));
  assert.ok(followPage.includes("setUserConfirmId(selectedUser.id)"));
  assert.ok(followPage.includes('overflowX: "auto"'));
  assert.match(followPage, /selectedUserProjects[\s\S]*?\.sort\(byRecentProject\)/);
  assert.doesNotMatch(zhCopy, /去别人的空间页点/);
  assert.match(zhCopy, /empty_users_intro: ""/);
});

test("User Information edits in place and dedicated pages return consistently", async () => {
  const [
    profile,
    presentation,
    payment,
    benefits,
    feedback,
    recent,
    followers,
    trash,
    backNavigation,
    supportCenter,
    zhCopy,
  ] = await Promise.all([
    source("app/profile/page.tsx"),
    source("components/profile/MobileProfilePresentation.tsx"),
    source("app/membership/payment/page.tsx"),
    source("app/membership/benefits/page.tsx"),
    source("app/feedback/page.tsx"),
    source("app/profile/recent/page.tsx"),
    source("app/profile/followers/page.tsx"),
    source("app/profile/trash/page.tsx"),
    source("components/MobileBackNavigation.tsx"),
    source("components/support/SupportCenter.tsx"),
    source("lib/i18n/zh.ts"),
  ]);

  assert.match(profile, /value=\{username\}[\s\S]*?setUsername/);
  assert.match(profile, /type="file"[\s\S]*?handleUpload/);
  assert.doesNotMatch(profile, /identityEditButtonStyle|mobileProfileModule === "settings"/);
  assert.match(profile, /role="switch"|<ProfileLanguageSwitch/);
  assert.match(presentation, /languageSwitchThumbStyle/);
  assert.match(profile, /scrollIntoView\(\{ behavior: "smooth", block: "start" \}\)/);
  assert.ok(followers.includes('redirect("/profile")'));
  for (const page of [payment, benefits, recent, trash]) {
    assert.match(page, /href="\/profile"/);
  }
  assert.match(supportCenter, /href="\/profile"/);
  assert.ok(
    backNavigation.includes(
      'if (/^\\/membership\\/(payment|benefits)/.test(pathname)) return "/profile";'
    )
  );
  assert.match(backNavigation, /pathname\.startsWith\("\/feedback"\)\) return "\/profile"/);
  assert.match(zhCopy, /back_profile: "返回用户信息"/);
});

test("mobile Guide exposes four guide sections and Experience uses the shared summary", async () => {
  const [plantPage, gallery, summary, galleryStyles] = await Promise.all([
    source("app/plant/page.tsx"),
    source("components/experience-card/PublicExperienceGallery.tsx"),
    source("components/experience-card/ExperienceCardSummary.tsx"),
    source("components/experience-card/PublicExperienceFeed.module.css"),
  ]);

  assert.match(plantPage, /<GuideCategoryTabs/);
  assert.match(await source("components/plant/GuideCategoryTabs.tsx"), /archiveCategoryOptions\.map/);
  assert.match(plantPage, /guideSection === "plant"/);
  assert.match(plantPage, /\.from\("guide_entries"\)/);
  assert.match(plantPage, /<PublicGuideLibrary/);
  assert.doesNotMatch(plantPage, /\{copy\.preset\}|\{copy\.notice\}/);
  assert.match(plantPage, /getPublicGuideName\(entry, language\)/);
  assert.match(gallery, /role="button"/);
  assert.equal(gallery.split('closest("a, button, [data-no-card-nav]")').length - 1, 2);
  assert.match(gallery, /<ExperienceCardSummary item=\{item\}/);
  assert.match(summary, /item\.authorName/);
  assert.match(summary, /item\.systemName/);
  assert.match(summary, /formatCompactPlaybackDuration/);
  assert.match(summary, /item\.published_at/);
  assert.match(summary, /item\.bookmarkCount/);
  assert.match(summary, /item\.helpfulCount/);
  assert.match(summary, /t\.experience\.open_details/);
  assert.doesNotMatch(summary, /published_on|发布于/);
  assert.match(galleryStyles, /\.previewMediaButton \{[^}]*position: relative/);
  assert.match(galleryStyles, /\.previewMedia \{[^}]*position: absolute;[^}]*inset: 0/);
  assert.match(galleryStyles, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(galleryStyles, /@media \(max-width: 759px\)[\s\S]*?repeat\(2, minmax\(0, 1fr\)\)/);
});

test("mobile secondary and deeper pages share a source-aware left back arrow", async () => {
  const [
    sharedHeader,
    headerView,
    navbar,
    mySpace,
    userSpace,
    projectDetail,
    plantDetail,
    experienceDetail,
    projectDetailView,
  ] = await Promise.all([
    source("components/mobile/MobilePageHeader.tsx"),
    source("components/mobile/MobilePageHeaderView.tsx"),
    source("components/navbar.tsx"),
    source("app/archive/page.tsx"),
    source("components/user-space/UserSpaceHeader.tsx"),
    source("app/archive/[id]/page.tsx"),
    source("app/plant/[id]/page.tsx"),
    source("app/experience-cards/[id]/page.tsx"),
    source("components/archive-ui/ArchiveProjectDetailView.tsx"),
  ]);

  assert.match(headerView, /const rightWidth = right \? "max-content" : "44px"/);
  assert.match(headerView, /gridTemplateColumns: `44px minmax\(0, 1fr\) \$\{rightWidth\}`/);
  assert.match(userSpace, /right=\{onBack \? renderFollowButton\(\) : null\}/);
  assert.match(await source("components/user-space/UserSpaceContent.tsx"), /!onBack && viewerId !== userId[\s\S]*?onClick=\{\(\) => void toggleUserFollow\(\)\}/);
  // The desktop identity belongs in the visited space, not in the global navbar.
  assert.match(userSpace, /data-web-visited-space-title/);
  assert.match(userSpace, /!onBack && desktopIdentity/);
  assert.doesNotMatch(userSpace, /createPortal\(desktopIdentity, navSlot\)/);
  assert.ok(navbar.includes('id="visited-space-nav"'));
  assert.match(headerView, /name="arrow-left"/);
  assert.match(sharedHeader, /getMobileSourceRoute/);
  assert.match(sharedHeader, /prepareMobileSourceReturn/);
  assert.match(sharedHeader, /router\.push\(destination/);
  for (const page of [userSpace, projectDetailView, plantDetail, experienceDetail]) {
    assert.match(page, /<MobilePageHeader/);
  }
  assert.doesNotMatch(mySpace, /<MobilePageHeader/);
  assert.match(mySpace, /personalSpaceMobileNameRowStyle/);
  assert.match(navbar, /function shouldShowMobileBackButton[\s\S]*?return !\[/);
  assert.doesNotMatch(navbar, /pathname\.startsWith\("\/market\/"\) \|\|/);
  assert.match(navbar, /"\/profile\/project-categories"/);
  assert.match(navbar, /"\/admin\/guides"/);
  assert.match(projectDetailView, /titleText=\{archive\.title\}/);
  assert.doesNotMatch(projectDetailView, /mobileProjectHeaderSystem/);
  assert.match(projectDetailView, /archiveProjectDetailStatsStyle[\s\S]*?archiveProjectDetailGuideLinkStyle/);
  assert.match(projectDetailView, /order=\{\["view", "follow", "record", "duration"\]\}/);
  assert.match(projectDetail, /onToggleFollow=\{\(\) => void toggleProjectFollow\(\)\}/);
  assert.doesNotMatch(projectDetail, /desktopFollow=\{!isMobileViewport && isOwner && canWriteCloud/);
  assert.match(projectDetailView, /const desktopProjectFollow = desktopFollow \?\? \(capabilities\.canFollow && onToggleFollow/);
  assert.match(projectDetailView, /!isMobileViewport \? <header[\s\S]*?\{desktopProjectFollow\}[\s\S]*?<\/header> : null/);
  assert.match(projectDetail, /desktopOwnerSettings=\{!isMobileViewport && isOwner && canWriteCloud/);
  assert.match(projectDetailView, /desktopOwnerSettings\?: ReactNode/);
  const detailLayout = await source("components/archive-ui/archiveProjectDetailLayout.ts");
  assert.match(detailLayout, /maxWidth: isMobileViewport \? 760 : 1120/);
});

test("mobile discovery filters, search fields, cards, and project menus follow the compact layout", async () => {
  const [
    discoverPage,
    filters,
    experiencePage,
    searchField,
    galleryStyles,
    projectStyles,
    projectActions,
    taxonomyInline,
  ] = await Promise.all([
    source("app/discover/page.tsx"),
    source("components/discover/DiscoverFilterBar.tsx"),
    source("app/experience/page.tsx"),
    source("components/search/MobileSearchField.tsx"),
    source("components/experience-card/PublicExperienceFeed.module.css"),
    source("components/project/ProjectSummaryCard.module.css"),
    source("components/archive/MobileArchiveActions.tsx"),
    source("components/archive/MobileArchiveTaxonomyInline.tsx"),
  ]);

  assert.match(filters, /filterStyles\.withHelp/);
  assert.match(await source("components/ui/CategoryFilterRow.module.css"), /repeat\(5, minmax\(0, 1fr\)\) max-content/);
  assert.match(filters, /aria-pressed=\{helpOnly\}/);
  assert.doesNotMatch(filters, /fixedAll|position: fixedAll/);
  assert.match(discoverPage, /const \[helpOnly, setHelpOnly\] = useState\(false\)/);
  assert.match(discoverPage, /mode === "help" \? !helpOnly : helpOnly/);
  assert.match(experiencePage, /maxWidth: 1080/);
  assert.match(experiencePage, /<main data-desktop-collection/);
  assert.match(await source("app/globals.css"), /--collection-width:1320px/);
  assert.match(experiencePage, /<MobileSearchField/);
  assert.match(searchField, /clearAriaLabel/);
  assert.doesNotMatch(galleryStyles, /\.previewCard \{[^}]*height: 100%/);
  const verticalStyles = await source("components/ui/VerticalFeedCard.module.css");
  assert.match(verticalStyles, /--feed-copy-height: 74px/);
  assert.match(verticalStyles, /@media \(min-width: 760px\)[\s\S]*?--feed-copy-height: 82px/);
  assert.match(verticalStyles, /flex: 1 0 var\(--feed-copy-height\)/);
  assert.doesNotMatch(galleryStyles, /\.previewBody \{[^}]*(height|flex-basis): \d+px/);
  const experiencePageStyles = await source("app/experience/page.module.css");
  assert.match(experiencePage, /className=\{styles\.page\}/);
  assert.match(experiencePageStyles, /@media \(max-width: 759px\)[\s\S]*padding: 8px 8px 90px/);
  assert.match(projectStyles, /\.media \{[^}]*height: 112px/);
  assert.match(projectStyles, /\.media \{[^}]*align-self: start/);
  assert.doesNotMatch(projectStyles, /align-self: stretch/);
  assert.match(projectActions, /createPortal/);
  assert.match(projectActions, /background: "transparent"/);
  assert.match(projectActions, /onClose\(\)/);
  assert.doesNotMatch(projectActions, />\{moreLabel\}<\/strong>/);
  assert.match(taxonomyInline, /aria-haspopup="dialog"/);
  assert.match(taxonomyInline, /role="listbox"/);
  assert.match(taxonomyInline, /const openBelow = below >= 132 \|\| below >= above/);
});

test("mobile owner attributes expose direct project actions without a management menu", async () => {
  const projectDetail = await source("app/archive/[id]/page.tsx");
  const projectDetailView = await source("components/archive-ui/ArchiveProjectDetailView.tsx");

  assert.match(projectDetailView, /<ArchiveDetailHeader/);
  assert.match(projectDetailView, /showPageChrome=\{false\}/);
  assert.match(projectDetail, /mobileOwnerSettings=\{isOwner/);
  assert.match(projectDetail, /<ArchiveOwnerSettingsFields/);
  assert.match(projectDetail, /onChangeSubcategory=/);
  assert.match(projectDetail, /onChangeGroup=/);
  assert.match(projectDetail, /onToggleEnded=/);
  assert.match(projectDetail, /onTogglePublic=/);
  assert.match(projectDetail, /<ArchiveCycleSettings[\s\S]*?mobileArchiveTrashButtonStyle/);
  const mobileOwnerBlock = projectDetail.match(/mobileOwnerSettings=\{isOwner \? \([\s\S]*?\n      \)\}/)?.[0] || "";
  assert.doesNotMatch(mobileOwnerBlock, /MobileArchiveActions|project_management/);
});

test("public views and payment policies have a reproducible hardening migration", async () => {
  const migration = await source(
    "supabase/migrations/20260824121000_harden_public_views_and_payment_policies.sql"
  );

  assert.match(migration, /function public\.get_public_profiles_safe\(\)/i);
  assert.match(migration, /security definer[\s\S]*?set search_path = ''/i);
  assert.match(migration, /view public\.public_profiles[\s\S]*?security_invoker = true/i);
  assert.match(migration, /view public\.discovery_feed_view[\s\S]*?security_invoker = true/i);
  assert.match(migration, /left join public\.public_profiles as p/i);
  assert.match(migration, /view public\.discovery_view[\s\S]*?security_invoker = true/i);
  assert.match(migration, /view public\.user_flower_stats[\s\S]*?security_invoker = true/i);
  assert.match(migration, /revoke all on table public\.user_flower_stats/i);
  assert.match(migration, /grant select on table public\.user_flower_stats/i);
  assert.match(migration, /membership_payments_select_own_or_admin/i);
  assert.match(migration, /user_id = \(select auth\.uid\(\)\)/i);
  assert.match(migration, /membership_payments_reviewed_by_idx/i);
});

test("Alipay is direct on-page payment and never falls back to email", async () => {
  const [payment, membership, zhCopy, enCopy, envExample, accessDocs, qrPoster] = await Promise.all([
    source("app/membership/payment/page.tsx"),
    source("app/membership/page.tsx"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
    source(".env.example"),
    source("docs/membership-access.md"),
    bytes("public/payments/alipay-cloud-membership-64.jpg"),
  ]);

  assert.match(payment, /DEFAULT_ALIPAY_PAYMENT_QR_URL =\s*"\/payments\/alipay-cloud-membership-64\.jpg"/);
  assert.match(payment, /DEFAULT_ALIPAY_PAYEE_NAME = "有时空间"/);
  assert.match(payment, /NEXT_PUBLIC_ALIPAY_PAYMENT_QR_URL/);
  assert.match(payment, /NEXT_PUBLIC_ALIPAY_PAYEE_NAME/);
  assert.match(payment, /ALIPAY_PAYMENT_READY/);
  assert.match(payment, /<AlipayPaymentQrImage src=\{orderDestinationUrl\}/);
  assert.match(await source("components/membership/AlipayPaymentQrImage.tsx"), /src:url,[\s\S]*<img src=\{url\}/);
  assert.match(payment, /\{orderDestinationLabel\}/);
  assert.match(payment, /order\?\.payment_destination_label/);
  assert.match(payment, /option === "alipay" && !ALIPAY_PAYMENT_READY/);
  assert.doesNotMatch(payment, /alipayMailHref|mailto:[^\n]*alipay/i);
  assert.doesNotMatch(membership, /domestic_payment_summary/);
  assert.doesNotMatch(membership, /overseas_payment_summary/);
  assert.doesNotMatch(membership, /domestic_before_email|overseas_after_email/);
  assert.doesNotMatch(zhCopy, /邮件获取支付宝|通过邮件获取支付宝收款方式/);
  assert.match(zhCopy, /不能只看用户上传的截图/);
  assert.doesNotMatch(enCopy, /email for (?:the )?Alipay/i);
  assert.match(envExample, /NEXT_PUBLIC_ALIPAY_PAYMENT_QR_URL=/);
  assert.match(envExample, /NEXT_PUBLIC_ALIPAY_PAYEE_NAME=/);
  assert.match(accessDocs, /订单页直接显示已配置的支付宝经营／商家收款码/);
  assert.match(accessDocs, /PayPal 必须使用获准收款的商家账户和 REST App/);
  assert.match(accessDocs, /PayPal Sandbox/);
  assert.doesNotMatch(accessDocs, /按订单邮件获取收款方式/);
  assert.ok(qrPoster.length > 100_000);
  assert.equal(qrPoster.subarray(0, 2).toString("hex"), "ffd8");
});
