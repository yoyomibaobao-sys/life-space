import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("retired cloud-trial invitation is not shown in profile or My Space", () => {
  const androidProfile = read("components/profile/AndroidProfileController.tsx");
  const webProfile = read("app/profile/page.tsx");
  const webSpace = read("app/archive/page.tsx");
  const zh = read("lib/i18n/zh.ts");
  assert.doesNotMatch(androidProfile, /AndroidCloudTrialEntry/);
  assert.doesNotMatch(webProfile, /CloudTrialEntry/);
  assert.doesNotMatch(webSpace, /CloudTrialEntry/);
  assert.doesNotMatch(zh, /trial_title|trial_description|每个正式账号可领取一次30MB云端体验/);
  assert.match(androidProfile, /RecordPhotoQualityPreference/);
  assert.match(zh, /data_protection_title: "Plus 回落 Free 后的数据保护特权条款"/);
});

test("paid and internal accounts do not get the invitation; offline does not claim", () => {
  const entry = read("components/profile/AndroidCloudTrialEntry.tsx");
  for (const state of ["paid_membership_history", "converted_to_paid", "internal_test_account", "membership_active"]) {
    assert.ok(entry.includes(state));
  }
  assert.match(entry, /if \(!userId \|\| !online\)/);
  assert.match(entry, /if \(!userId \|\| !online \|\| !offer\?\.can_claim \|\| offer\.claimed \|\| busy\.current\) return;/);
});

test("Android My Space offers Free 30MB and paid Plus without exposing retired trial actions", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.doesNotMatch(shell, /<AndroidCloudTrialReminder|<AndroidCloudTrialEntry|supabase\.rpc\("claim_my_cloud_trial"\)/);
  assert.match(shell, /Free 云空间（30 MB）；Plus 云空间为 1 GB/);
  assert.match(shell, /language === "zh" \? "会员类别说明" : "Membership benefits"/);
  assert.doesNotMatch(shell, /联网后可开通 Plus 云会员/);
  assert.match(shell, /data-android-cloud-access-options="true"/);
  assert.match(shell, /sourceFilter === "cloud" && !offlineOwnerRead && auth\.status !== "checking"/);
  assert.match(shell, /renderCloudAccessOptions\(\)/);
  assert.match(shell, /setScreen\(\{ kind: "membership-payment" \}\)/);
  assert.match(shell, /!canCreateMembershipContent\(membership\)/);
  // Historical offer reads may remain for existing data, but must not be a claim entry point.
  assert.match(shell, /supabase\.rpc\("get_my_cloud_trial_offer"\)/);
  assert.doesNotMatch(shell, /Date\.parse\(membership\.trial_ends_at/);
  assert.match(shell, /data-android-shell-page="cloud-create-access"/);
});
