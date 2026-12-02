import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { getCompletedMembershipCapture } from "../lib/paypal-order.ts";
import { isPayPalLivePaymentsEnabled } from "../lib/paypal-runtime.ts";

const root = process.cwd();
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

test("PayPal client keeps credentials server-only and uses fixed one-time US$8 Orders v2 checkout", () => {
  const paypal = read("lib/paypal.ts");
  const paypalOrder = read("lib/paypal-order.ts");
  const env = read(".env.example");

  assert.match(paypal, /import "server-only"/);
  assert.match(paypalOrder, /PAYPAL_MEMBERSHIP_AMOUNT = "8\.00"/);
  assert.match(paypalOrder, /PAYPAL_MEMBERSHIP_CURRENCY = "USD"/);
  assert.match(paypal, /https:\/\/api-m\.sandbox\.paypal\.com/);
  assert.match(paypal, /https:\/\/api-m\.paypal\.com/);
  assert.match(paypal, /\/v2\/checkout\/orders/);
  assert.match(paypal, /intent: "CAPTURE"/);
  assert.match(paypal, /custom_id: input\.paymentId/);
  assert.match(paypal, /invoice_id: input\.orderNumber/);
  assert.match(paypal, /shipping_preference: "NO_SHIPPING"/);
  assert.match(paypal, /\/capture`/);
  assert.match(paypal, /verify-webhook-signature/);
  assert.doesNotMatch(paypal, /SUBSCRIPTION|subscription_id|billing_plan/i);

  assert.match(env, /PAYPAL_ENV=sandbox/);
  assert.match(env, /PAYPAL_CLIENT_ID=/);
  assert.match(env, /PAYPAL_CLIENT_SECRET=/);
  assert.match(env, /PAYPAL_WEBHOOK_ID=/);
  assert.match(env, /PAYPAL_SITE_ORIGIN=/);
  assert.match(env, /NEXT_PUBLIC_PAYPAL_ENABLED=false/);
  assert.match(env, /PAYPAL_ENABLED=false/);
  assert.match(env, /SUPABASE_SERVICE_ROLE_KEY=/);
  assert.doesNotMatch(env, /NEXT_PUBLIC_PAYPAL_CLIENT_SECRET/);
});

test("production PayPal runtime refuses to silently fall back to Sandbox", () => {
  const paypal = read("lib/paypal.ts");
  assert.match(paypal, /configuredEnvironment = process\.env\.PAYPAL_ENV/);
  assert.match(paypal, /!configuredEnvironment && process\.env\.NODE_ENV === "production"/);
  assert.match(paypal, /throw new Error\("Missing PAYPAL_ENV\."/);
});

test("root Worker config stays fail-closed while the formal candidate enables PayPal Live", () => {
  const config = JSON.parse(read("wrangler.jsonc"));
  const formal = JSON.parse(read("wrangler.site-formal-candidate.jsonc"));

  assert.equal(config.name, "life-space-canary");
  assert.equal(config.keep_vars, true);
  assert.equal(config.vars.PAYPAL_ENV, "live");
  assert.equal(config.vars.PAYPAL_SITE_ORIGIN, "https://life-space.uk");
  assert.equal(config.vars.PAYPAL_ENABLED, "false");
  assert.equal(config.vars.NEXT_PUBLIC_PAYPAL_ENABLED, "false");
  assert.equal(formal.vars.PAYPAL_ENABLED, "true");
  assert.equal(formal.vars.NEXT_PUBLIC_PAYPAL_ENABLED, "true");
  assert.deepEqual(config.services, [{
    binding: "R2_BUSINESS_MEDIA_SERVICE",
    service: "life-space-business-media",
  }]);
  assert.deepEqual(config.ratelimits, [{
    name: "R2_MEDIA_MIRROR_RATE_LIMITER",
    namespace_id: "2026111801",
    simple: { limit: 60, period: 60 },
  }]);
  assert.equal(config.r2_buckets[0].bucket_name, "life-space-media-canary");
});

test("PayPal Live payment gate requires both flags, Live environment, and complete server credentials", () => {
  const env = {
    PAYPAL_ENABLED: "true",
    NEXT_PUBLIC_PAYPAL_ENABLED: "true",
    PAYPAL_ENV: "live",
    PAYPAL_CLIENT_ID: "test-client-id",
    PAYPAL_CLIENT_SECRET: "test-client-secret",
    PAYPAL_WEBHOOK_ID: "test-webhook-id",
    PAYPAL_SITE_ORIGIN: "https://life-space.uk",
    SUPABASE_URL: "https://eidltoikfpnrzxruvawf.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  };
  assert.equal(isPayPalLivePaymentsEnabled(env), true);
  assert.equal(isPayPalLivePaymentsEnabled({ ...env, PAYPAL_ENABLED: "false" }), false);
  assert.equal(isPayPalLivePaymentsEnabled({ ...env, NEXT_PUBLIC_PAYPAL_ENABLED: "false" }), false);
  assert.equal(isPayPalLivePaymentsEnabled({ ...env, PAYPAL_ENV: "sandbox" }), false);
  assert.equal(isPayPalLivePaymentsEnabled({ ...env, PAYPAL_WEBHOOK_ID: " " }), false);
  assert.equal(isPayPalLivePaymentsEnabled({ ...env, SUPABASE_SERVICE_ROLE_KEY: undefined }), false);
});

test("PayPal checkout and return routes fail closed when the Live payment gate is not satisfied", () => {
  const status = read("app/api/paypal/status/route.ts");
  const checkout = read("app/api/paypal/checkout/route.ts");
  const paymentReturn = read("app/api/paypal/return/route.ts");
  assert.match(status, /isPayPalLivePaymentsEnabled/);
  assert.match(checkout, /if \(!isPayPalLivePaymentsEnabled\(\)\)/);
  assert.match(paymentReturn, /if \(!isPayPalLivePaymentsEnabled\(\)\)/);
});

function validCompletedOrder() {
  return {
    id: "PAYPAL-ORDER-1",
    status: "COMPLETED",
    purchase_units: [
      {
        custom_id: "6e905938-776f-4666-92b1-da4c7f700839",
        invoice_id: "YS-20260913-ABC123",
        amount: { currency_code: "USD", value: "8.00" },
        payments: {
          captures: [
            {
              id: "PAYPAL-CAPTURE-1",
              status: "COMPLETED",
              amount: { currency_code: "USD", value: "8.00" },
              create_time: "2026-09-13T10:00:00Z",
            },
          ],
        },
      },
    ],
  };
}

test("canonical PayPal parsing accepts only one exact US$8 membership capture", () => {
  const valid = validCompletedOrder();
  assert.deepEqual(getCompletedMembershipCapture(valid), {
    paymentId: "6e905938-776f-4666-92b1-da4c7f700839",
    invoiceId: "YS-20260913-ABC123",
    paypalOrderId: "PAYPAL-ORDER-1",
    paypalCaptureId: "PAYPAL-CAPTURE-1",
    paidAt: "2026-09-13T10:00:00Z",
  });

  const missingInvoice = validCompletedOrder();
  delete missingInvoice.purchase_units[0].invoice_id;
  assert.equal(getCompletedMembershipCapture(missingInvoice), null);

  const wrongAmount = validCompletedOrder();
  wrongAmount.purchase_units[0].payments.captures[0].amount.value = "7.99";
  assert.equal(getCompletedMembershipCapture(wrongAmount), null);

  const multipleUnits = validCompletedOrder();
  multipleUnits.purchase_units.push(structuredClone(multipleUnits.purchase_units[0]));
  assert.equal(getCompletedMembershipCapture(multipleUnits), null);

  const multipleCompletedCaptures = validCompletedOrder();
  multipleCompletedCaptures.purchase_units[0].payments.captures.push({
    ...structuredClone(
      multipleCompletedCaptures.purchase_units[0].payments.captures[0]
    ),
    id: "PAYPAL-CAPTURE-2",
  });
  assert.equal(getCompletedMembershipCapture(multipleCompletedCaptures), null);
});

test("PayPal checkout is authenticated, server-priced, and bound to the existing LifeSpace payment order", () => {
  const route = read("app/api/paypal/checkout/route.ts");

  assert.match(route, /getAuthenticatedRequestClient/);
  assert.match(route, /hasValidMutationOrigin/);
  assert.match(route, /PAYPAL_MEMBERSHIP_CURRENCY/);
  assert.match(route, /PAYPAL_MEMBERSHIP_AMOUNT/);
  assert.match(route, /payment\.payment_method !== "paypal"/);
  assert.match(route, /bind_paypal_membership_order_json/);
  assert.match(route, /createPayPalMembershipOrder/);
  assert.match(route, /beginPayPalMembershipCapture/);
  assert.ok(route.indexOf("await beginPayPalMembershipCapture") < route.indexOf("capturePayPalOrder(payment.provider_order_id)"));
  assert.match(route, /confirmMembershipFromPayPalOrder/);
  assert.match(route, /getPayPalSiteOrigin/);
  assert.match(route, /orderNumber: payment\.order_number/);
});

test("PayPal return and verified webhooks can complete membership even if the payer closes the page", () => {
  const returnRoute = read("app/api/paypal/return/route.ts");
  const webhook = read("app/api/paypal/webhook/route.ts");

  assert.match(returnRoute, /beginPayPalMembershipCapture/);
  assert.ok(returnRoute.indexOf("await beginPayPalMembershipCapture") < returnRoute.indexOf("capturePayPalOrder(paypalOrderId)"));
  assert.match(returnRoute, /capturePayPalOrder/);
  assert.match(returnRoute, /confirmMembershipFromPayPalOrder/);
  assert.match(returnRoute, /provider_order_id/);

  assert.match(webhook, /verifyPayPalWebhookSignature/);
  assert.match(webhook, /CHECKOUT\.ORDER\.APPROVED/);
  assert.match(webhook, /PAYMENT\.CAPTURE\.COMPLETED/);
  assert.match(webhook, /capturePayPalOrder/);
  assert.match(webhook, /confirmMembershipFromPayPalOrder/);
  assert.match(webhook, /findPaymentByProviderOrderId/);
  assert.match(webhook, /if \(!payment\) return/);
  assert.ok(
    webhook.indexOf("findPaymentByProviderOrderId(paypalOrderId)") <
      webhook.indexOf("beginPayPalMembershipCapture(payment.id)") &&
    webhook.indexOf("beginPayPalMembershipCapture(payment.id)") <
      webhook.indexOf("capturePayPalOrder(paypalOrderId)")
  );
  const completedHandler = webhook.slice(
    webhook.indexOf("async function handleCompletedCapture"),
    webhook.indexOf("export async function POST"),
  );
  assert.equal(completedHandler.includes("capturePayPalOrder"), false);
  assert.equal(completedHandler.includes("beginPayPalMembershipCapture"), false);
  assert.match(webhook, /status: 503/);

  const membership = read("lib/paypal-membership.ts");
  assert.match(membership, /capture\.invoiceId !== expected\.orderNumber/);
  assert.match(membership, /capture\.paypalOrderId !== expected\.paypalOrderId/);
});

test("database confirmation is service-role-only and idempotently extends Plus by twelve months", () => {
  const migration = read(
    "supabase/migrations/20260911173500_add_paypal_auto_membership.sql"
  );

  assert.match(migration, /provider_order_id text/);
  assert.match(migration, /provider_capture_id text/);
  assert.match(migration, /membership_payments_provider_order_uidx/);
  assert.match(migration, /membership_payments_provider_capture_uidx/);
  assert.match(migration, /paypal_checkout_orders_api/);
  assert.match(migration, /paypal-orders-v2-v1/);
  assert.match(migration, /confirm_paypal_membership_payment_json/);
  assert.match(migration, /v_payment\.amount = 8\.00/);
  assert.match(migration, /interval '12 months'/);
  assert.match(migration, /1000000000/);
  assert.match(migration, /provider_capture_id = v_capture_id/);
  assert.match(migration, /to service_role/);
  assert.match(migration, /from public, anon, authenticated/);
});

test("payment page keeps Alipay proof review but removes proof upload from the PayPal path", () => {
  const page = read("app/membership/payment/page.tsx");
  const copy = read("lib/i18n/paypal-payment.ts");
  const statusRoute = read("app/api/paypal/status/route.ts");

  assert.match(page, /fetch\(resolveRuntimeCloudUrl\("\/api\/paypal\/checkout"\)/);
  assert.match(page, /fetch\(resolveRuntimeCloudUrl\("\/api\/paypal\/status"\)/);
  assert.match(page, /Capacitor\.isNativePlatform\(\)/);
  assert.match(page, /Browser\.open\(\{ url: url\.href \}\)/);
  assert.match(page, /requestAndroidRemoteApi<PayPalStatusResult>\("\/api\/paypal\/status"\)/);
  assert.match(page, /requestAndroidRemoteApi<PayPalCheckoutResult>\("\/api\/paypal\/checkout"/);
  assert.match(page, /if \(!isSuccess && !isApproval\) throw new Error\("invalid_paypal_destination"\)/);
  assert.match(page, /disabled=\{creating !== null \|\| !paypalPaymentReady\}/);
  assert.match(page, /disabled=\{paypalStarting \|\| !paypalPaymentReady\}/);
  assert.doesNotMatch(page, /NEXT_PUBLIC_PAYPAL_ENABLED/);
  assert.match(page, /order\.payment_method === "alipay" \? \(/);
  assert.match(page, /getPayPalPaymentCopy/);
  assert.match(copy, /付款成功后自动开通，无需上传付款凭证/);
  assert.match(copy, /No proof upload is needed/);
  assert.doesNotMatch(page, /paypal\.com\/ncp\/payment/);

  const runtimeGate = read("lib/paypal-runtime.ts");
  assert.match(statusRoute, /isPayPalLivePaymentsEnabled/);
  assert.match(runtimeGate, /PAYPAL_ENABLED/);
  assert.match(runtimeGate, /NEXT_PUBLIC_PAYPAL_ENABLED/);
  assert.match(runtimeGate, /PAYPAL_ENV\?\.trim\(\)\.toLowerCase\(\) === "live"/);
  assert.match(runtimeGate, /PAYPAL_CLIENT_SECRET/);
  assert.match(runtimeGate, /PAYPAL_WEBHOOK_ID/);
  assert.match(runtimeGate, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(statusRoute, /"Cache-Control": "no-store"/);
});
