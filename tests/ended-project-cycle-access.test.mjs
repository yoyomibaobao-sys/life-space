import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("creating a period on an existing public help project preserves ownership and capacity rules", async () => {
  const db = new PGlite();
  try {
    const original = readFileSync("supabase/migrations/20260827000119_add_archive_cycle_trash.sql", "utf8");
    const create = original.match(/create or replace function public\.create_archive_cycle\([^]*?\$\$;/i)[0];
    await db.exec(`
      create schema auth;
      create schema private;
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.owner',true)::uuid $$;
      create function public.can_add_own_cloud_content() returns boolean language sql as $$ select current_setting('test.capacity',true)::boolean $$;
      create table public.archives (id uuid primary key, user_id uuid, cycle_enabled boolean, trashed_at timestamptz, trash_entry_id uuid, is_public boolean, help_status text);
      create table public.archive_cycles (id uuid default gen_random_uuid(), archive_id uuid, cycle_no integer, display_name text, status text, started_at timestamptz, ended_at timestamptz);
      ${create.replace("public.create_archive_cycle", "private.create_archive_cycle_unchecked")}
      set test.owner='10000000-0000-4000-8000-000000000001';
      set test.capacity='true';
      insert into public.archives values ('20000000-0000-4000-8000-000000000002',auth.uid(),true,null,null,true,'open');
    `);
    await db.exec(readFileSync("supabase/migrations/20261220051000_fix_archive_cycle_creation.sql", "utf8"));
    const start = async () => (await db.query("select * from public.create_archive_cycle('20000000-0000-4000-8000-000000000002',now())")).rows[0];
    assert.equal((await start()).cycle_no, 1);
    assert.equal((await start()).cycle_no, 2);
    await db.exec("set test.capacity='false'");
    assert.equal((await start()).error_code, "cloud_capacity_exceeded");
    await db.exec("set test.capacity='true'; update public.archives set cycle_enabled=false");
    assert.equal((await start()).error_code, "archive_not_available");
    await db.exec("update public.archives set cycle_enabled=true,trashed_at=now()");
    assert.equal((await start()).error_code, "archive_not_available");
    await db.exec("update public.archives set trashed_at=null,user_id=gen_random_uuid()");
    assert.equal((await start()).error_code, "archive_not_available");
    assert.equal((await db.query("select count(*)::int n from public.archive_cycles")).rows[0].n, 2);
  } finally {
    await db.close();
  }
});
