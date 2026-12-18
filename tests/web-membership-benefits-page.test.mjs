import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("data protection list is consistent across web and Android app", async () => {
  const [list, benefitsPage, membershipPage, androidPage] = await Promise.all([
    read("components/membership/DataProtectionList.tsx"),
    read("app/membership/benefits/page.tsx"),
    read("app/membership/page.tsx"),
    read("components/profile/AndroidProfileInfoPage.tsx"),
  ]);

  assert.ok(list.includes("const DATA_PROTECTION_ITEM_INDICES = [0, 3, 5];"));
  assert.ok(list.includes("<li key={index}>"));
  assert.ok(list.includes("<strong key="));
  assert.ok(list.includes("不因会员到期、取消或退款而自动清除"));
  assert.ok(list.includes("不因降级改变历史照片画质"));
  assert.ok(list.includes("恢复相应容量和会员权益"));
  assert.ok(list.includes("is not automatically removed due to membership expiry, cancellation or refund"));
  assert.ok(list.includes("Downgrading does not change the quality of existing photos."));
  assert.ok(list.includes("the corresponding storage and benefits are restored"));
  assert.doesNotMatch(list, /value=/);

  for (const page of [benefitsPage, membershipPage, androidPage]) {
    assert.ok(page.includes("<DataProtectionList style={"));
    assert.ok(!page.includes("data_protection_items.map"));
  }
});

test("web membership benefits page keeps its existing web-only sections", async () => {
  const page = await read("app/membership/benefits/page.tsx");
  assert.ok(page.includes("Capacitor.isNativePlatform()"));
  assert.ok(page.includes("useSyncExternalStore"));
  assert.ok(page.includes("const isWeb = !isNativeApp;"));
  assert.ok(page.includes("{!isWeb ? ("));
  assert.ok(page.includes("t.membership_page.rules_title"));
  assert.ok(page.includes("t.membership_page.open_now"));
});
