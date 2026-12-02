import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(new URL("../supabase/migrations/20261202090001_r03_5_permission_enforcement.sql", import.meta.url), "utf8");
function definition(name) {
  const marker = "create or replace function " + name + "(";
  const start = sql.indexOf(marker);
  assert.ok(start >= 0, marker);
  const end = sql.indexOf("$$;", start);
  assert.ok(end > start);
  return sql.slice(start, end + 3);
}
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
test("R03 full guidance RLS allows registered Free, Plus and downgraded users but denies visitors and inactive species", async () => {
  const db = new PGlite();
  const tables = ["plant_care_guides","plant_parameters","plant_growth_cycle","plant_light_cycle","plant_temperature_ranges","plant_parameter_score_guides"];
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      grant usage on schema auth,public to anon,authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.plant_species(id uuid primary key,is_active boolean);
      insert into public.plant_species values ('${id(10)}',true),('${id(11)}',false);
      grant select on public.plant_species to authenticated;
    `);
    for (const table of tables) {
      const col = table === "plant_care_guides" ? "plant_id" : "species_id";
      await db.exec(`
        create table public.${table}(${col} uuid, details text);
        insert into public.${table} values ('${id(10)}','active'),('${id(11)}','inactive');
        alter table public.${table} enable row level security;
        grant select on public.${table} to authenticated;
        create policy ${table}_select_cloud_member on public.${table} for select to authenticated using(false);
      `);
    }
    const start = sql.indexOf("-- R03(5): full active-plant guidance");
    const end = sql.indexOf("-- R03(5) EXP-03",start);
    assert.ok(start >= 0 && end > start);
    await db.exec(sql.slice(start,end));
    for (const n of [1,2,3,4]) {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);
      for (const table of tables) {
        const {rows} = await db.query("select details from public." + table + " order by details");
        assert.deepEqual(rows.map(r=>r.details),table==="plant_parameter_score_guides"?["active","inactive"]:["active"]);
      }
    }
    await db.query("select set_config('request.jwt.claim.sub','',false)");
    for (const table of tables) assert.equal((await db.query("select details from public."+table)).rows.length,0);
    await db.exec("reset role; set role anon");
    for (const table of tables) await assert.rejects(db.query("select details from public."+table),/permission denied/);
  } finally { await db.close(); }
});

test("R03 current entitlement ignores all historic Trial dates and quotas, and serializes paid market activation", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create schema private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.users(id uuid primary key,is_internal_test boolean default false);
      create table public.profiles(id uuid primary key,storage_used bigint);
      create table public.user_memberships(user_id uuid primary key,plan text,status text,
        paid_until timestamptz,trial_started_at timestamptz,trial_ends_at timestamptz,
        storage_limit_bytes bigint,base_market_post_limit integer);
      create table public.membership_payments(user_id uuid,plan text,status text,
        service_started_at timestamptz,service_ends_at timestamptz);
      create table public.market_posts(id uuid primary key default gen_random_uuid(),user_id uuid,status text);
      create function public.get_user_active_market_post_count(p_user_id uuid) returns integer
        language sql stable as $$select count(*)::int from public.market_posts where user_id=p_user_id and status='active'$$;
      insert into public.users(id,is_internal_test) values
        ('${id(1)}',false),('${id(2)}',true),('${id(3)}',false),('${id(4)}',false),('${id(5)}',false);
      insert into auth.users select id from public.users;
      insert into public.profiles select id,0 from public.users;
      insert into public.user_memberships values
        ('${id(1)}','trial','trialing',null,now(),now()+interval '90 days',300000000,3),
        ('${id(2)}','trial','trialing',null,now(),null,1000000000,30),
        ('${id(3)}','basic','active',now()+interval '1 day',null,null,1000000000,30),
        ('${id(4)}','basic','expired',now()-interval '1 day',null,null,1000000000,30);
    `);
    for (const name of ["public.is_user_membership_active","public.get_user_market_post_limit",
      "public.get_user_storage_limit_bytes","public.can_user_create_market_post",
      "public.get_my_membership","private.enforce_market_activation_limit"]) {
      await db.exec(definition(name));
    }
    await db.exec("create trigger enforce_market before insert or update on public.market_posts for each row execute function private.enforce_market_activation_limit()");
    for (const n of [1,2,3,4,5]) {
      const paid = n === 3;
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);
      const {rows:[m]} = await db.query("select * from public.get_my_membership()");
      assert.equal(Number(m.storage_limit_bytes),paid?1000000000:30000000);
      assert.equal(m.market_post_limit,paid?30:0);
      assert.equal(m.can_create_market_post,paid);
      assert.equal(m.trial_ends_at,null);
      if (n===1 || n===2) { assert.equal(m.plan,"free"); assert.equal(m.status,"active"); }
      if (!paid) await assert.rejects(db.query("insert into public.market_posts(user_id,status) values ($1,'active')",[id(n)]),/membership_inactive/);
    }
    await db.query("insert into public.market_posts(user_id,status) select $1,'active' from generate_series(1,30)",[id(3)]);
    await assert.rejects(db.query("insert into public.market_posts(user_id,status) values ($1,'active')",[id(3)]),/market_post_limit_reached/);
    const {rows:[history]} = await db.query("select plan,base_market_post_limit,storage_limit_bytes from public.user_memberships where user_id=$1",[id(1)]);
    assert.equal(history.plan,"trial");
    assert.equal(history.base_market_post_limit,3);
    assert.equal(Number(history.storage_limit_bytes),300000000);
  } finally { await db.close(); }
});
