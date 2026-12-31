import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { build } from "esbuild";

test("membership decisions preserve explicit grants, Plus expiry and exact upload limits", async () => {
  const bundle = await build({
    entryPoints: ["lib/membership.ts"], bundle: true, write: false,
    platform: "node", format: "esm",
  });
  const api = await import("data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  const plus = { plan: "basic", status: "active", paid_until: "2099-01-01T00:00:00Z" };
  for (const account of [null, {}, { plan: "free" }, plus,
    { can_create_content: "true", can_create_market_post: "true" }]) {
    assert.equal(api.canCreateMembershipContent(account), false);
    assert.equal(api.canCreateMembershipMarketPost(account), false);
  }
  for (const allowed of [true, false]) {
    const account = { ...plus, can_create_content: allowed, can_create_market_post: !allowed };
    assert.equal(api.hasActivePlus(account), true);
    assert.equal(api.canCreateMembershipContent(account), allowed);
    assert.equal(api.canCreateMembershipMarketPost(account), !allowed);
  }
  for (const account of [null, { ...plus, plan: "free" }, { ...plus, status: "expired" },
    { ...plus, paid_until: "2000-01-01" }, { ...plus, paid_until: null }]) {
    assert.equal(api.hasActivePlus(account), false);
  }
  for (const limitBytes of [30_000_000, 1_000_000_000]) {
    const quota = { limitBytes, usedBytes: limitBytes - 1 };
    assert.equal(api.canUploadWithinStorageLimit({ ...quota, uploadBytes: 1 }), true);
    assert.equal(api.canUploadWithinStorageLimit({ ...quota, uploadBytes: 2 }), false);
    assert.equal(api.getStorageRemainingBytes({ limitBytes, usedBytes: limitBytes + 1 }), 0);
  }
});

test("admin review admits public records only and respects owner hiding and trash", async () => {
  const db = new PGlite();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$select current_setting('request.jwt.claim.sub')::uuid$$;
      create function public.is_app_admin(uuid) returns boolean language sql as
        $$select $1 = '${id(1)}'::uuid$$;
      create table archives(id uuid primary key, user_id uuid, is_public boolean,
        trashed_at timestamptz, trash_entry_id uuid);
      create table records(id uuid primary key, archive_id uuid, user_id uuid,
        visibility text, trashed_at timestamptz, trash_entry_id uuid);
      create table record_moderation_states(record_id uuid, is_hidden boolean, hidden_by uuid);
      insert into archives values ('${id(3)}','${id(2)}',true,null,null);
      insert into records values ('${id(4)}','${id(3)}','${id(2)}','public',null,null);
    `);
    await db.exec(readFileSync(new URL(
      "../supabase/migrations/20261214121000_admin_reviewable_record_qa_parity.sql",
      import.meta.url), "utf8"));
    const query = "select public.admin_reviewable_record($1) as allowed";
    await db.exec("set role anon");
    await assert.rejects(db.query(query, [id(4)]), /permission denied/);
    await db.exec("reset role");
    for (const [viewer, change, expected] of [
      [1, "", true],
      [5, "", false],
      [1, "update archives set is_public=false", false],
      [1, "update records set visibility='private'", false],
      [1, "update records set trashed_at=now()", false],
      [1, "update archives set trashed_at=now()", false],
      [1, `update records set user_id='${id(5)}'`, false],
      [1, `insert into record_moderation_states values ('${id(4)}',true,'${id(2)}')`, false],
      [1, `insert into record_moderation_states values ('${id(4)}',true,'${id(1)}')`, true],
    ]) {
      await db.exec("begin");
      try {
        if (change) await db.exec(change);
        await db.exec("set local role authenticated");
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [id(viewer)]);
        const { rows } = await db.query(query, [id(4)]);
        assert.equal(rows[0].allowed, expected, change || "viewer " + viewer);
      } finally {
        await db.exec("rollback");
      }
    }
  } finally {
    await db.close();
  }
});
