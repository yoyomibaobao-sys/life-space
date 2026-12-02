import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

const migrationPath =
  "supabase/migrations/20260825064702_membership_refund_workflow.sql";

test("refund policy is enforced by an ownership-checked, RPC-only table", async () => {
  const migration = await source(migrationPath);

  assert.match(migration, /create table if not exists public\.membership_refund_requests/i);
  assert.match(migration, /payment_id uuid not null unique/i);
  assert.match(migration, /alter table public\.membership_refund_requests enable row level security/i);
  assert.match(
    migration,
    /revoke all on table public\.membership_refund_requests[\s\S]*?from public, anon, authenticated/i
  );
  assert.match(migration, /create or replace function public\.get_my_membership_refunds_json/i);
  assert.match(migration, /where mp\.user_id = v_user_id/i);
  assert.match(migration, /create or replace function public\.request_membership_refund_json/i);
  assert.match(migration, /interval '7 days'/i);
  assert.match(migration, /interval '180 days'/i);
  assert.match(migration, /round\(v_payment\.amount \* 0\.5, 2\)/i);
  assert.match(migration, /v_payment\.service_started_at > now\(\)[\s\S]*?'unused_renewal_full'/i);
  assert.match(migration, /pg_advisory_xact_lock/i);
});

test("administrator refunds require approval, an external refund, and an exact amount", async () => {
  const [migration, admin] = await Promise.all([
    source(migrationPath),
    source("app/admin/memberships/page.tsx"),
  ]);

  assert.match(migration, /'approved_pending_refund'/i);
  assert.match(migration, /create or replace function public\.admin_approve_membership_refund_json/i);
  assert.match(migration, /create or replace function public\.admin_complete_membership_refund_json/i);
  assert.match(migration, /refund_reference_required/i);
  assert.match(migration, /refund_amount_mismatch/i);
  assert.match(migration, /status = 'completed'[\s\S]*?refund_reference = v_reference/i);
  assert.match(migration, /status = 'refunded'/i);
  assert.match(migration, /benefits_ended_at = v_benefits_end/i);
  assert.match(migration, /if v_status = 'refunded'[\s\S]*?'refund_workflow_required'/i);
  assert.match(migration, /trg_prevent_payment_change_during_open_refund/i);

  assert.match(admin, /id="refund-review"/);
  assert.match(admin, /admin_approve_membership_refund_json/);
  assert.match(admin, /admin_complete_membership_refund_json/);
  assert.match(admin, /p_refund_reference: refundReference/);
  assert.match(admin, /p_confirmed_amount: Number\(expectedAmount\)/);
  assert.doesNotMatch(admin, /handleUpdatePaymentStatus/);
  assert.doesNotMatch(admin, /onClick=\{\(\) => void .*"refunded"/);
});

test("users cannot submit self-service refunds; manual administrator processing remains available", async () => {
  const [refundPage, profile, payment, accountDelete, analytics, mobileProfile, offlineProfile, refundMigration] = await Promise.all([
    source("app/membership/refund/page.tsx"),
    source("app/profile/page.tsx"),
    source("app/membership/payment/page.tsx"),
    source("app/api/account/delete/route.ts"),
    source("components/AnalyticsTracker.tsx"),
    source("components/profile/MobileProfilePresentation.tsx"),
    source("components/profile/OfflineAndroidProfilePage.tsx"),
    source("supabase/migrations/20261129133655_disable_user_self_service_refunds.sql"),
  ]);

  assert.match(refundPage, /redirect\("\/profile"\)/);
  assert.doesNotMatch(refundPage, /get_my_membership_refunds_json|request_membership_refund_json/);
  assert.doesNotMatch(profile, /refundLabel:|refund_request_nav/);
  assert.doesNotMatch(mobileProfile, /membership\/refund/);
  assert.doesNotMatch(offlineProfile, /membership\/refund/);
  assert.match(profile, /admin_get_membership_refund_queue_count/);
  assert.doesNotMatch(payment, /href="\/membership\/refund"/);
  assert.match(accountDelete, /存在未完成的退款申请/);
  assert.match(accountDelete, /"submitted", "approved_pending_refund"/);
  assert.match(analytics, /"\/membership\/refund"/);
  assert.match(refundMigration, /revoke all on function public\.get_my_membership_refunds_json\(\)/i);
  assert.match(refundMigration, /revoke all on function public\.request_membership_refund_json\(uuid, text\)/i);
  assert.match(refundMigration, /to service_role/i);
  assert.match(refundMigration, /administrator_refund_workflow_access_changed/);
});

test("public legal pages omit retired refund policy and retain statutory rights", async () => {
  const [content, shell, footer, analytics] = await Promise.all([
    source("lib/legal-content.ts"),
    source("components/legal/LegalShell.tsx"),
    source("components/SiteFooter.tsx"),
    source("components/AnalyticsTracker.tsx"),
  ]);

  for (const route of ["privacy", "terms", "contact"]) {
    await source(`app/legal/${route}/page.tsx`);
    assert.match(footer, new RegExp(`href="/legal/${route}"`));
    assert.match(analytics, new RegExp(`"/legal/${route}"`));
  }

  assert.match(shell, /getLegalContent\(language\)/);
  assert.match(content, /有时·耕作 \/ LifeSpace for Cultivation/);
  assert.match(content, /yoyomibaobao@gmail\.com/);
  assert.match(content, /本地离线项目默认保存在当前设备/);
  assert.match(content, /统计表不保存搜索词、页面内容、精确位置或邮箱/);
  assert.match(content, /付款凭证存放在私有空间/);
  assert.match(content, /未满14周岁/);
  await assert.rejects(source("app/legal/refunds/page.tsx"), { code: "ENOENT" });
  for (const text of [content, shell, footer, analytics]) {
    assert.doesNotMatch(text, /\/legal\/refunds|nav\.refunds|付款确认后的7个自然日内申请|第8个自然日起至第180个自然日内申请|7-day full refund|180-day half refund/);
  }
  assert.doesNotMatch(content, /refunds:\s*\{/);
  assert.match(content, /本服务不提供站内自助退款申请及自动退款功能。用户依法享有的法定权利不受影响。/);
  assert.match(content, /This service does not offer in-product self-service refund requests or automatic refunds. Statutory rights are unaffected./);
  const [routes, android, sitemap, zh, en, rules] = await Promise.all([
    source("lib/android-shell-app-routes.ts"),
    source("components/profile/AndroidProfileInfoPage.tsx"),
    source("app/sitemap.ts"),
    source("lib/i18n/zh.ts"),
    source("lib/i18n/en.ts"),
    source("AGENTS.md"),
  ]);
  for (const text of [routes, android, sitemap]) {
    assert.doesNotMatch(text, /legal-refunds|\/legal\/refunds|terms\|refunds\|contact|"terms", "refunds", "contact"/);
  }
  for (const text of [zh, en]) assert.doesNotMatch(text, /refund_request_page:\s*\{/);
  assert.match(rules, /用户自助退款申请及自动退款功能永久关闭/);
  assert.match(content, /当前不自动续费/);
  assert.match(content, /我们不出售个人信息/);
});
