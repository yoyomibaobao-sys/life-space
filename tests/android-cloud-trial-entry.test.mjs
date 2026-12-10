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

test("retired invitation and expiry reminder are absent for every account", () => {
  for (const file of ["components/profile/AndroidCloudTrialEntry.tsx", "components/archive-ui/AndroidCloudTrialReminder.tsx"]) {
    assert.throws(() => read(file), { code: "ENOENT" });
  }
});

test("Android My Space offers Free 30MB and paid Plus without exposing retired trial actions", () => {
  const shell = read("mobile-offline-src/main.tsx");
  assert.doesNotMatch(shell, /<AndroidCloudTrialReminder|<AndroidCloudTrialEntry|supabase\.rpc\("claim_my_cloud_trial"\)/);
  assert.match(shell, /Free 云空间（30 MB）；Plus 云空间为 1 GB/);
  assert.match(shell, /language === "zh" \? "会员类别说明" : "Membership benefits"/);
  assert.doesNotMatch(shell, /联网后可开通 Plus 云会员/);
  assert.match(shell, /data-android-cloud-access-options="true"/);
  assert.match(shell, /screen\.kind === "list" && auth\.status === "signed-out" && !hasAuthenticatedIdentity \? \(\s*<AndroidBrandIntroduction/);
  assert.match(shell, /sourceFilter === "cloud" && auth\.status === "signed-in" && online && !cloudReadable/);
  assert.match(shell, /renderCloudAccessOptions\(\)/);
  assert.match(shell, /setScreen\(\{ kind: "membership-payment" \}\)/);
  assert.match(shell, /!canCreateMembershipContent\(membership\)/);
  // Historical offer reads may remain for existing data, but must not be a claim entry point.
  assert.match(shell, /supabase\.rpc\("get_my_cloud_trial_offer"\)/);
  assert.doesNotMatch(shell, /Date\.parse\(membership\.trial_ends_at/);
  assert.match(shell, /data-android-shell-page="cloud-create-access"/);
});
