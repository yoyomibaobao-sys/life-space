import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../supabase/migrations/20261217034209_allow_free_owner_help_status_tag_sync.sql", import.meta.url),
  "utf8",
);

test("Free owners may maintain only the derived help tag on their own in-capacity records", () => {
  assert.ok(migration.includes("alter policy record_tags_insert_own_record"));
  assert.ok(migration.includes("alter policy record_tags_update_own_record"));
  assert.ok(migration.includes("public.can_edit_own_cloud_record()"));
  assert.ok(migration.includes("public.is_user_membership_active((select auth.uid()))"));
  assert.equal(migration.split("tag_type = 'status'").length - 1, 3);
  assert.equal(migration.split("tag = '求助'").length - 1, 3);
  assert.equal(migration.split("r.status_tag = 'help'").length - 1, 3);
  assert.ok(!migration.includes("record_tags_delete_own_record"));
  assert.ok(!migration.includes("adoption"));
});
