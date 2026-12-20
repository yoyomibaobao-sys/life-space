import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

const migrationPath =
  "supabase/migrations/20260726140000_align_membership_access_and_market_limits.sql";
const signupRolloutMigrationPath =
  "supabase/migrations/20260730063743_add_signup_account_rollout.sql";
const claimableTrialMigrationPath =
  "supabase/migrations/20260902033206_claimable_cloud_trial.sql";
const unifiedVisibilityMigrationPath =
  "supabase/migrations/20260905232113_unify_archive_visibility.sql";
const paymentOrderMigrationPath =
  "supabase/migrations/20260814022739_add_membership_payment_orders.sql";

test("historical signup migrations remain inspectable while registration describes current long-term Free", async () => {
  const [migration, signupRolloutMigration, claimableTrialMigration, registration, zhCopy, enCopy] = await Promise.all([
    source(migrationPath),
    source(signupRolloutMigrationPath),
    source(claimableTrialMigrationPath),
    source("app/register/page.tsx"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
  ]);

  assert.match(
    migration,
    /drop trigger if exists trg_ensure_user_membership on public\.users;/i
  );
  assert.match(
    migration,
    /drop function if exists public\.ensure_user_membership\(\);/i
  );
  assert.match(
    migration,
    /alter table public\.profiles\s+alter column storage_limit set default 0;/i
  );
  assert.match(
    claimableTrialMigration,
    /create or replace function public\.claim_my_cloud_trial\(\)/i
  );
  assert.match(
    claimableTrialMigration,
    /storage_limit_bytes bigint not null default 30000000/i
  );
  assert.match(signupRolloutMigration, /from private\.initialize_new_account/i);
  assert.match(registration, /t\.auth\.registration_intro/);
  const zhIntro = zhCopy.match(/registration_intro: "([^"]+)"/)?.[1];
  const enIntro = enCopy.match(/registration_intro: "([^"]+)"/)?.[1];
  assert.match(zhIntro, /Free 用户享有30MB长期免费云空间额度/);
  assert.doesNotMatch(zhIntro, /领取|体验|90天|处理期|清除/);
  assert.match(enIntro, /30 MB of long-term free cloud storage/);
  assert.doesNotMatch(enIntro, /claim|trial|90 days|handling period|removed/i);
});

test("the public membership page treats a missing auth session as signed out", async () => {
  const membershipPage = await source("app/membership/page.tsx");

  assert.match(
    membershipPage,
    /userError && userError\.name !== "AuthSessionMissingError"/
  );
  assert.match(membershipPage, /if \(!user\)[\s\S]*?setMembership\(null\)/);
});

test("expired cloud access is database-enforced read-only with narrow downgrade actions", async () => {
  const [migration, visibilityMigration, archiveListPage, detailPage, recordCard, marketPage, databaseTest] = await Promise.all([
    source(claimableTrialMigrationPath),
    source(unifiedVisibilityMigrationPath),
    source("app/archive/page.tsx"),
    source("app/archive/[id]/page.tsx"),
    source("components/archive-detail/ArchiveRecordCard.tsx"),
    source("components/market/MarketDetailController.tsx"),
    source("supabase/tests/membership_access_dynamic.sql"),
  ]);

  for (const policy of [
    "archives_update_own",
    "records_update_own_archive",
    "media_update_own",
    "market_posts_update_own",
  ]) {
    assert.match(
      migration,
      new RegExp(`create policy ${policy}[\\s\\S]*?public\\.is_user_membership_active\\(\\(select auth\\.uid\\(\\)\\)\\)`, "i")
    );
  }

  for (const rpc of [
    "make_my_archive_private",
    "make_my_record_private",
    "end_my_market_post",
  ]) {
    assert.match(migration, new RegExp(`create or replace function public\\.${rpc}\\(`, "i"));
    assert.match(
      migration,
      new RegExp(`revoke all on function public\\.${rpc}\\(uuid\\)[\\s\\S]*?grant execute on function public\\.${rpc}\\(uuid\\)[\\s\\S]*?to authenticated, service_role`, "i")
    );
  }

  assert.match(detailPage, /canWriteCloud/);
  assert.match(detailPage, /"make_my_archive_private"/);
  assert.match(detailPage, /"make_my_archive_public"/);
  assert.match(detailPage, /rpc\("make_my_record_private"/);
  assert.match(visibilityMigration, /if not public\.is_user_membership_active\(v_user_id\)/i);
  assert.match(visibilityMigration, /set visibility = 'public'/i);
  assert.match(visibilityMigration, /set visibility = 'private'/i);
  assert.match(databaseTest, /downgraded owner could not republish a private project/);
  assert.match(recordCard, /readOnly=\{!canEditRecord\}/);
  assert.match(marketPage, /rpc\("end_my_market_post"/);
  assert.match(archiveListPage, /const mobileCreateHref =/);
  const mobileCreation = archiveListPage.slice(archiveListPage.indexOf("const mobileCreateHref ="));
  assert.match(mobileCreation, /contentBlocked\s*\? "\/membership"\s*: "\/archive\/new"/);
  assert.doesNotMatch(mobileCreation.slice(0, 220), /"\/local\/archive\/new"/);
  assert.match(archiveListPage, /<Link href=\{mobileCreateHref\}/);
  assert.match(databaseTest, /expired account edited retained cloud content/);
  assert.match(databaseTest, /expired account restored cloud content without renewing/);
});

test("the launch cloud plan is fixed at 1 GB and 30 active market posts", async () => {
  const [migration, admin, membershipPage, zhCopy] = await Promise.all([
    source(migrationPath),
    source("app/admin/memberships/page.tsx"),
    source("app/membership/page.tsx"),
    source("lib/i18n/zh.ts"),
  ]);

  assert.match(
    migration,
    /if new\.plan = 'basic' then\s+new\.storage_limit_bytes := 1000000000;\s+new\.base_market_post_limit := 30;/i
  );
  assert.match(
    migration,
    /create trigger trg_enforce_basic_cloud_plan[\s\S]*?before insert or update of plan, storage_limit_bytes, base_market_post_limit/i
  );
  assert.match(
    migration,
    /create or replace function public\.get_user_market_post_limit[\s\S]*?select m\.base_market_post_limit[\s\S]*?end;/i
  );
  assert.doesNotMatch(
    migration.match(
      /create or replace function public\.get_user_market_post_limit[\s\S]*?\$\$;/
    )?.[0] ?? "",
    /market_post_quota_addons/i
  );
  assert.match(admin, /if \(plan === "basic"\) return currency === "CNY" \? 64 : 8;/);
  assert.match(admin, /baseMarketPostLimit:\s*30/);
  assert.match(admin, /preset\.key !== "trial" \|\| selected\?\.plan === "trial"/);
  assert.match(membershipPage, /t\.membership_page/);
  assert.match(zhCopy, /¥64 \/ 年 \| US\$8 \/ 年/);
  assert.match(zhCopy, /集市最多 30 条信息同时在线/);
});

test("membership orders keep fixed prices, private Alipay proof, and transactional confirmation", async () => {
  const [migration, paypalMigration, paymentPage, profile, admin, accountDelete, docs] = await Promise.all([
    source(paymentOrderMigrationPath),
    source("supabase/migrations/20260911173500_add_paypal_auto_membership.sql"),
    source("app/membership/payment/page.tsx"),
    source("app/profile/page.tsx"),
    source("app/admin/memberships/page.tsx"),
    source("app/api/account/delete/route.ts"),
    source("docs/membership-access.md"),
  ]);

  assert.match(migration, /v_amount := case when v_currency = 'CNY' then 64\.00 else 8\.00 end/);
  assert.match(migration, /v_currency = 'CNY' and v_payment_method = 'alipay'/);
  assert.match(migration, /v_currency = 'USD' and v_payment_method = 'paypal'/);
  assert.doesNotMatch(paymentPage, /createOrder\("wechat"\)/);
  assert.match(migration, /'payment-proofs',[\s\S]*?false,[\s\S]*?5242880/);
  assert.match(migration, /name = auth\.uid\(\)::text \|\| '\/' \|\| \(storage\.foldername\(name\)\)\[2\] \|\| '\/proof'/);
  assert.match(paymentPage, /const proofPath = `\$\{userId\}\/\$\{order\.id\}\/proof`/);
  assert.match(paymentPage, /upsert: true/);
  assert.match(
    migration,
    /revoke all on table public\.membership_payments from public, anon, authenticated/
  );
  assert.match(
    migration,
    /grant select on table public\.membership_payments to authenticated/
  );
  assert.match(
    migration,
    /create unique index if not exists membership_payments_one_open_order_per_user_uidx[\s\S]*?status in \('pending_payment', 'submitted', 'needs_update'\)/
  );
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /v_service_ends_at := v_service_started_at \+ interval '12 months'/);
  assert.match(migration, /if v_payment\.status = 'confirmed' then[\s\S]*?'already_confirmed', true/);
  assert.match(profile, /admin_get_membership_payment_queue_count/);
  assert.match(profile, /admin_get_membership_refund_queue_count/);
  assert.match(profile, /"\/admin\/memberships#refund-review"/);
  assert.match(profile, /"\/admin\/memberships#payment-review"/);
  assert.match(admin, /admin_confirm_submitted_membership_payment_json/);
  assert.match(paypalMigration, /confirm_paypal_membership_payment_json/);
  assert.match(paypalMigration, /provider_capture_id = v_capture_id/);
  assert.match(paypalMigration, /v_service_ends_at := v_service_started_at \+ interval '12 months'/);
  assert.match(admin, /createSignedUrl\(row\.proof_path, 300\)/);
  assert.match(accountDelete, /listStoragePrefix\(supabase, "payment-proofs", userId\)/);
  assert.match(accountDelete, /removeStoragePaths\(supabase, "payment-proofs", storagePaths\.paymentProofs\)/);
  assert.match(accountDelete, /proof_path: null/);
  assert.match(
    accountDelete,
    /\.in\("status", \["pending_payment", "submitted", "needs_update"\]\)/
  );
  const paymentHistory = admin.slice(admin.indexOf("async function loadPaymentRows("));
  assert.match(paymentHistory, /\.from\("membership_payments"\)[\s\S]*?\.eq\("user_id", userId\)[\s\S]*?\.order\("created_at"/);
  assert.doesNotMatch(paymentHistory.slice(0, 550), /\.in\("status"/, "payment history must include all statuses");
  assert.match(docs, /PayPal 自动开通与支付宝人工确认/);
  assert.match(docs, /同一订单或捕获重复送达时只返回既有结果，不重复延长/);
});

test("plant guidance is split into visitor, registered, and cloud-member tiers", async () => {
  const migration = await source(migrationPath);

  const speciesGrant =
    migration.match(
      /grant select \([\s\S]*?\) on public\.plant_species to anon, authenticated;/
    )?.[0] ?? "";
  const i18nGrant =
    migration.match(
      /grant select \([\s\S]*?\) on public\.plant_species_i18n to anon, authenticated;/
    )?.[0] ?? "";

  assert.match(speciesGrant, /\bcommon_name\b/);
  assert.match(speciesGrant, /\bcategory\b/);
  assert.doesNotMatch(speciesGrant, /\bdescription\b/);
  assert.match(i18nGrant, /\bcommon_name\b/);
  assert.doesNotMatch(i18nGrant, /\bdescription\b/);

  assert.match(
    migration,
    /grant execute on function public\.get_plant_basic_overviews\(uuid, text\)\s+to authenticated;/i
  );
  assert.match(
    migration,
    /revoke all on function public\.get_plant_basic_overviews\(uuid, text\)\s+from public, anon, authenticated, service_role;/i
  );
  assert.match(
    migration,
    /grant execute on function public\.get_plant_core_parameters\(uuid\)\s+to authenticated;/i
  );
  assert.match(
    migration,
    /revoke all on function public\.get_plant_core_parameters\(uuid\)\s+from public, anon, authenticated, service_role;/i
  );

  const coreParameterRpc =
    migration.match(
      /create or replace function public\.get_plant_core_parameters[\s\S]*?comment on function public\.get_plant_core_parameters\(uuid\)[\s\S]*?;/
    )?.[0] ?? "";
  for (const column of [
    "sun_score",
    "need_trellis",
    "container_friendly_score",
    "indoor_friendly_score",
    "balcony_friendly_score",
  ]) {
    assert.match(coreParameterRpc, new RegExp(`\\b${column}\\b`));
  }
  for (const paidColumn of [
    "soil_moisture_score",
    "optimal_growth_temp_min",
    "care_note",
  ]) {
    assert.doesNotMatch(coreParameterRpc, new RegExp(`\\b${paidColumn}\\b`));
  }

  for (const table of [
    "plant_care_guides",
    "plant_parameters",
    "plant_growth_cycle",
    "plant_light_cycle",
    "plant_temperature_ranges",
    "plant_parameter_score_guides",
  ]) {
    assert.match(
      migration,
      new RegExp(
        `create policy ${table}_select_cloud_member[\\s\\S]*?using \\([\\s\\S]*?public\\.has_active_cloud_access\\(\\)`,
        "i"
      )
    );
  }

  assert.match(
    migration,
    /revoke select on table public\.plant_related_archives_view\s+from anon, authenticated;/i
  );
});

test("the plant pages request only data allowed for the current tier", async () => {
  const [indexPage, detailPage, guideCompat, zhCopy] = await Promise.all([
    source("app/plant/page.tsx"),
    source("app/plant/[id]/page.tsx"),
    source("lib/plant-guide-compat.ts"),
    source("lib/i18n/zh.ts"),
  ]);

  assert.match(indexPage, /loadPlantBasicOverviewsCompat\(null\)/);
  assert.match(
    indexPage,
    /canReadFullGuide\s+\?[\s\S]{0,160}withGuideRemoteTimeout\([\s\S]{0,160}supabase\.from\("plant_parameters"\)/,
  );
  assert.doesNotMatch(indexPage, /loadPlantCoreParametersCompat\(null\)/);
  assert.doesNotMatch(
    indexPage,
    /\.from\("plant_species"\)[\s\S]{0,180}\.select\([^)]*description/i
  );
  assert.doesNotMatch(indexPage, /t\.plant\.visitor_notice|t\.plant\.register_for_summary/);

  assert.match(detailPage, /loadPlantBasicOverviewsCompat\(resolvedPlantId, language\)/);
  assert.doesNotMatch(detailPage, /loadPlantCoreParametersCompat\(resolvedPlantId\)/);
  assert.match(detailPage, /\.eq\("slug", id\)/);
  assert.match(detailPage, /\.eq\("common_name", id\)/);
  assert.match(detailPage, /const plusResult = user && !authResult\.error[\s\S]*?supabase\.rpc\("get_plus_plant_guide"/);
  assert.match(detailPage, /const canReadFullGuide = Boolean\(usableDetail\)/);
  assert.doesNotMatch(detailPage, /\.from\("plant_parameters"\)|\.from\("plant_growth_cycle"\)|\.from\("plant_care_guides"\)/,
    "full plant-detail tables must be returned only by the protected server RPC");
  assert.doesNotMatch(detailPage, /from\("plant_related_archives_view"\)/);
  assert.match(detailPage, /copy\.plus_visible/);
  assert.match(zhCopy, /visitor_notice: "游客可以查看植物目录和简化版指引。"/);
  assert.match(zhCopy, /visitor_detail_notice: "游客可以阅读简化版指引/);
  assert.match(zhCopy, /plus_visible: "登录后在线查看"/);

  assert.match(guideCompat, /rpc\("get_plant_basic_overviews"/);
  assert.match(guideCompat, /rpc\("get_plant_core_parameters"/);
  assert.match(
    guideCompat,
    /isMissingDatabaseFunction\(rpcResult\.error, "get_plant_basic_overviews"\)/
  );
  assert.match(
    guideCompat,
    /isMissingDatabaseFunction\(rpcResult\.error, "get_plant_core_parameters"\)/
  );
  const coreFallbackSelect =
    guideCompat.match(
      /\.from\("plant_parameters"\)[\s\S]*?\.select\(\s*"([^"]+)"\s*\)/
    )?.[1] ?? "";
  for (const column of [
    "species_id",
    "sun_score",
    "need_trellis",
    "container_friendly_score",
    "indoor_friendly_score",
    "balcony_friendly_score",
  ]) {
    assert.match(coreFallbackSelect, new RegExp(`\\b${column}\\b`));
  }
  assert.doesNotMatch(coreFallbackSelect, /\bsoil_moisture_score\b/);
});

test("all community interactions require active cloud access for new writes", async () => {
  const migration = await source(migrationPath);

  for (const policy of [
    '"allow insert own follow"',
    '"archive follows allow insert own"',
    "record_likes_insert_own",
    "comment_likes_insert_own",
    "comment_flowers_insert_help_owner",
    "comments_insert_own_active_visible_record",
    "user_plant_interests_insert_own",
    "user_plant_plans_insert_own",
  ]) {
    const escaped = policy.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(
      migration,
      new RegExp(
        `create policy ${escaped}[\\s\\S]*?with check \\([\\s\\S]*?public\\.has_active_cloud_access\\(\\)`,
        "i"
      )
    );
  }
});

test("registered local-free users can consult on active marketplace posts", async () => {
  const [migration, marketComments, zhCopy, enCopy] = await Promise.all([
    source(migrationPath),
    source("components/market/MarketCommentsSection.tsx"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
  ]);
  const consultationPolicy =
    migration.match(
      /create policy market_comments_insert_own_active_post[\s\S]*?\);/
    )?.[0] ?? "";

  assert.match(consultationPolicy, /\(select auth\.uid\(\)\) = user_id/i);
  assert.match(
    consultationPolicy,
    /public\.can_comment_market_post\(market_post_id\)/i
  );
  assert.doesNotMatch(consultationPolicy, /has_active_cloud_access/i);
  assert.doesNotMatch(marketComments, /canCreateMembershipContent/);
  assert.doesNotMatch(marketComments, /get_my_membership/);
  assert.match(marketComments, /t\.market\.comments_title/);
  assert.doesNotMatch(marketComments, /t\.market\.comment_permission_hint/);
  assert.match(zhCopy, /comments_title: "咨询留言"/);
  assert.doesNotMatch(zhCopy, /社区评论、采纳建议和关注仍属于云会员互动/);
  assert.match(enCopy, /comments_title: "Questions and messages"/);
});

test("record photos are unlimited cumulatively but capped at ten per add operation", async () => {
  const [batchRules, cloudAddRecord, cloudArchive, localArchive, zhCopy, migration] =
    await Promise.all([
      source("lib/record-photo-batches.ts"),
      source("app/archive/[id]/AddRecord.tsx"),
      source("app/archive/[id]/page.tsx"),
      source("app/local/archive/[id]/page.tsx"),
      source("lib/i18n/zh.ts"),
      source(migrationPath),
    ]);

  assert.match(batchRules, /MAX_RECORD_PHOTOS_PER_ADD = 10/);
  assert.match(batchRules, /items\.slice\(0, safeLimit\)/);
  assert.match(batchRules, /if \(mergeIntoOneRecord\)/);
  assert.match(batchRules, /const byDate = new Map/);
  assert.match(batchRules, /recordTimeISO: photos\[0\]\?\.recordTimeISO \|\| new Date\(\)\.toISOString\(\)/);
  assert.match(batchRules, /recordTimeISO: latestRecordTime\(groupPhotos\)/);
  assert.match(
    cloudAddRecord,
    /照片（选填，最多 \$\{MAX_RECORD_PHOTOS_PER_ADD\} 张）/
  );
  assert.match(zhCopy, /单条记录累计照片不设上限/);
  assert.match(cloudArchive, /limitRecordPhotoBatch/);
  assert.match(localArchive, /image_captured_at/);
  assert.match(
    migration,
    /alter table public\.media\s+add column if not exists captured_at timestamptz;/i
  );
});

test("the application remains usable while production is between code and migration", async () => {
  const [
    schemaCompat,
    guideCompat,
    cloudAddRecord,
    cloudArchive,
    localToCloudSync,
    exportRoute,
  ] = await Promise.all([
    source("lib/supabase-schema-compat.ts"),
    source("lib/plant-guide-compat.ts"),
    source("app/archive/[id]/AddRecord.tsx"),
    source("app/archive/[id]/page.tsx"),
    source("lib/local-to-cloud-sync.ts"),
    source("app/api/export/my-records/route.ts"),
  ]);

  assert.match(schemaCompat, /code === "PGRST204" \|\| code === "42703"/);
  assert.match(schemaCompat, /code === "PGRST202" \|\| code === "42883"/);
  assert.match(guideCompat, /isMissingDatabaseFunction/);

  for (const sourceText of [
    cloudAddRecord,
    cloudArchive,
    localToCloudSync,
  ]) {
    assert.match(
      sourceText,
      /isMissingDatabaseColumn\([\s\S]*?mediaInsertResult\.error,[\s\S]*?"media",[\s\S]*?"captured_at"/
    );
    assert.match(
      sourceText,
      /\.insert\(\[withoutCapturedAt\(mediaPayload\)\]\)/
    );
  }

  assert.match(
    exportRoute,
    /isMissingDatabaseColumn\([\s\S]*?mediaWithCaptureResult\.error,[\s\S]*?"media",[\s\S]*?"captured_at"/
  );
  assert.match(
    exportRoute,
    /\.select\("id,record_id,type,url,storage_path,thumb_url,thumb_path,size_mb,size_bytes,duration_sec,storage_class,created_at,sort_order"\)/
  );
});

test("client-side entitlement checks fail closed when membership is absent", async () => {
  const membership = await source("lib/membership.ts");

  assert.match(
    membership,
    /canCreateMembershipContent[\s\S]*?can_create_content === true/
  );
  assert.match(
    membership,
    /canCreateMembershipMarketPost[\s\S]*?can_create_market_post === true/
  );
  assert.match(membership, /hasActivePlus[\s\S]*?if \(!membership \|\|/);
  assert.match(membership, /membership\.plan !== "basic" && membership\.plan !== "large"/);
  assert.match(membership, /membership\.status !== "active" && membership\.status !== "past_due"/);
  assert.match(membership, /!membership\.paid_until/);
  assert.match(membership, /Number\.isFinite\(until\) && until > Date\.now\(\)/);
  assert.match(membership, /需要开通云会员/);
});

test("market activation is serialized for inserts and reactivation", async () => {
  const migration = await source(migrationPath);

  assert.match(
    migration,
    /from public\.user_memberships as m[\s\S]*?where m\.user_id = new\.user_id[\s\S]*?for update;/i
  );
  assert.match(
    migration,
    /from public\.market_posts as mp[\s\S]*?mp\.status = 'active'[\s\S]*?mp\.id is distinct from new\.id/i
  );
  assert.match(migration, /message = 'membership_inactive'/);
  assert.match(migration, /message = 'market_post_limit_reached'/);
  assert.match(
    migration,
    /before insert or update of status, user_id\s+on public\.market_posts/i
  );
});

test("R03(5) keeps ordinary public records open to visitors and admin-hidden records owner-only in Discover", async () => {
  const [migration, dynamicTest, acceptance] = await Promise.all([
    source("supabase/migrations/20261202090000_restore_guest_public_record_browsing.sql"),
    source("supabase/tests/membership_access_dynamic.sql"),
    source("docs/LifeSpace_权限全量验收规则_R02_20261202.md")
  ]);

  assert.match(migration, /create or replace function public\.is_record_effectively_public/);
  assert.match(migration, /create or replace function public\.is_record_hidden_for_current_owner/);
  assert.match(migration, /r\.user_id = \(select auth\.uid\(\)\)/);
  assert.match(migration, /grant execute on function public\.is_record_hidden_for_current_owner\(uuid\)[\s\S]*?to anon, authenticated, service_role/);
  const discoveryViews = migration.slice(migration.indexOf("create or replace view public.discovery_feed_view"));
  assert.doesNotMatch(discoveryViews, /from public\.record_moderation_states/);
  const effectivePublicStart = migration.indexOf("create or replace function public.is_record_effectively_public");
  const hiddenForOwnerStart = migration.indexOf("create or replace function public.is_record_hidden_for_current_owner");
  const discoveryFeedStart = migration.indexOf("create or replace view public.discovery_feed_view");
  assert.ok(effectivePublicStart >= 0 && hiddenForOwnerStart > effectivePublicStart && discoveryFeedStart > hiddenForOwnerStart);
  const effectivePublicFunction = migration.slice(effectivePublicStart, hiddenForOwnerStart);
  const hiddenForOwnerFunction = migration.slice(hiddenForOwnerStart, discoveryFeedStart);
  assert.doesNotMatch(effectivePublicFunction, /\(select auth\.uid\(\)\)\s+is not null/);
  assert.match(hiddenForOwnerFunction, /and \(select auth\.uid\(\)\) is not null/);
  assert.match(migration, /coalesce\(s\.is_hidden, false\) is false/);
  assert.match(migration, /r\.user_id = \(select auth\.uid\(\)\)/);
  assert.match(dynamicTest, /visitor lost ordinary public-record browsing/);
  assert.match(dynamicTest, /visitor could not browse the ordinary public record in Discover/);
  assert.match(dynamicTest, /visitor could not browse the public project in Discover/);
  assert.match(dynamicTest, /admin_user uuid not null/);
  assert.match(dynamicTest, /admin could not hide a public record/);
  assert.match(dynamicTest, /another user saw an admin-hidden record in Discover/);
  assert.match(dynamicTest, /author could not see their admin-hidden record in Discover/);
  assert.match(dynamicTest, /author was notified about the admin hide action/);
  assert.match(acceptance, /PRJ-12[\s\S]*?允许；不得将新建／上传容量限制擅自套用于已有记录编辑/);
});

test("the approved matrix and transition rules are documented", async () => {
  const docs = await source("docs/membership-access.md");

  assert.match(docs, /R03修\(5\)/);
  assert.match(docs, /\| 游客 \| 原 Free \| 有效 Plus \| Plus 降级 Free \|/);
  assert.match(docs, /指引概要 \| ✓ \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /云空间容量 \| 无 \| 30MB \| 1GB \| 30MB/);
  assert.match(docs, /完整种植参数、生长周期与养护指引 \| — \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /普通公开记录 \| ✓ \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /编辑本人云端记录 \\| — \\| 允许 \\| 允许 \\| 30MB 内允许，超过 30MB 禁止/);
  assert.match(docs, /评论、回复、关注用户／项目记录／经验卡、收藏经验卡、有帮助反馈、举报 \| — \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /创建经验卡／视频卡 \| — \| — \| ✓ \| —/);
  assert.match(docs, /公开经验卡 \| ✓ \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /公开视频卡 \| ✓ \| ✓ \| ✓ \| ✓/);
  assert.match(docs, /集市同时发布额度 \| 0 条 \| 0 条 \| 30 条 \| 0 条/);
  assert.match(docs, /没有规定游客浏览列表只显示 3 条/);
  assert.match(docs, /只有报名时仍有效的云会员可以申请试用／试种/);
  assert.match(docs, /商社会员面向个人经营者、苗圃、农场、工作室、小型商家和协作团队/);
  assert.match(docs, /商社空间＋成员账号/);
  assert.match(docs, /不允许多人共用同一登录账号和密码/);
  assert.match(docs, /受邀成员获得的是商社管理权限，不自动获得个人云会员权益/);
  assert.match(docs, /主动公开、或在本次报名中明确授权展示的种植经验/);
  assert.match(docs, /不得读取或披露报名者的私密项目、私密记录/);
  assert.match(docs, /¥64\/年或 US\$8\/year/);
  assert.match(docs, /新注册的正式账号直接属于 Free/);
  assert.match(docs, /Free 长期免费提供 30MB 云空间，不是限期试用/);
  assert.match(docs, /不再向新账号发放 30MB／90 天云端体验/);
  assert.match(docs, /Plus 到期回落 Free 后，云空间额度变为 30MB/);
  assert.match(docs, /所有原发布中的集市内容自动结束/);
  assert.match(docs, /历史 Trial／旧云体验字段及记录只为兼容、审计和既有账号保护保留/);
  assert.match(docs, /现有内部测试账号保留原有容量、到期日和集市额度/);
  assert.match(docs, /全量数据库、网页和 Android 回归检测通过后，才允许合并 main/);
  assert.match(docs, /已结束的集市条目不占 30 条额度/);
});

test("Plus expiry preserves existing records, photos and cards", async () => {
  const [zhCopy, enCopy] = await Promise.all([
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
  ]);

  assert.match(
    zhCopy,
    /Plus 到期回落 Free，保留历史记录、照片和经验卡/
  );
  assert.match(
    zhCopy,
    /主图计入容量，缩略图不计/
  );
  assert.match(
    enCopy,
    /Returning to Free preserves records, photos and Experience Cards/
  );
});

test("isolated database CI runs membership behavior and all concurrency suites", async () => {
  const runner = await source("scripts/run-isolated-database-tests.sh");

  assert.match(runner, /supabase\/tests\/membership_access_dynamic\.sql/);
  assert.match(
    runner,
    /supabase\/tests\/storage_upload_capacity_reservations_concurrency\.sql/
  );
  assert.match(runner, /supabase\/tests\/market_post_limit_concurrency\.sql/);
  assert.match(runner, /supabase\/tests\/signup_account_rollout_concurrency\.sql/);
  assert.match(runner, /find "supabase\/tests"[\s\S]*?-name '\*\.sql'/);
  assert.match(
    runner,
    /run_concurrency_sql_file "\$\{test_file\}"/
  );
});

test("membership fixtures keep guide usage linked to real auth identities", async () => {
  const fixture = await source("supabase/tests/membership_access_dynamic.sql");
  const authInsert = fixture.indexOf("insert into auth.users");

  assert.ok(authInsert > fixture.indexOf("insert into public.users"));
  assert.ok(authInsert < fixture.indexOf("insert into public.archives"));
  assert.match(fixture, /c\.local_user, c\.cloud_user, c\.trial_user, c\.expired_user, c\.other_user, c\.admin_user/);
  assert.match(fixture, /candidate\.created_by = c\.other_user/);
  assert.match(fixture, /usage\.archive_id = c\.archive_id/);
  assert.doesNotMatch(fixture, /disable trigger|session_replication_role/i);
});
