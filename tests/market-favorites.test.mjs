import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";

const migration = readFileSync(new URL("../supabase/migrations/20261219092244_market_favorites.sql",import.meta.url),"utf8");
test("ended favorites keep the same card colors and display a separate status", () => {
  const view = readFileSync("components/market/MobileMarketFeedCard.tsx", "utf8");
  assert.match(view, /<article style=\{mobileMarketCardStyle\}>/);
  assert.doesNotMatch(view, /grayscale\(/);
  assert.match(view, /item.status === "ended" \? t.market.ended : t.market.active/);
});

test("market favorites are private, unique, removable, and retain no deleted content", async () => {
  const db = new PGlite();
  const a = "00000000-0000-4000-8000-000000000001";
  const b = "00000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${a}'), ('${b}');
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      grant usage on schema auth to authenticated;
      create table public.market_posts(id uuid primary key,user_id uuid,status text);
      insert into public.market_posts values ('${a}','${a}','active'), ('${b}','${a}','ended');
      grant select on public.market_posts to authenticated;
      ${migration}
    `);
    const add = (user,post) => db.query("insert into market_favorites(user_id,post_id) values ($1,$2)",[user,post]);
    const list = async () => (await db.query("select post_id from market_favorites")).rows;
    await db.exec("set role anon");
    await assert.rejects(list(), {code:"42501"});
    await db.exec(`reset role; set role authenticated; set test.uid='${a}'`);
    await assert.rejects(add(a,a), {code:"42501"});
    await assert.rejects(add(b,a), {code:"42501"});
    await db.exec(`set test.uid='${b}'`);
    await assert.rejects(add(b,b), {code:"42501"});
    await add(b,a);
    await assert.rejects(add(b,a), {code:"23505"});
    await db.exec(`set test.uid='${a}'`);
    assert.deepEqual(await list(), []);
    await db.exec("delete from market_favorites");
    await db.exec(`reset role; update market_posts set status='ended'; set role authenticated; set test.uid='${b}'`);
    assert.deepEqual(await list(), [{post_id:a}]);
    await db.exec("reset role; delete from market_posts; set role authenticated");
    assert.deepEqual(await list(), [{post_id:null}]);
    await db.exec("delete from market_favorites");
    assert.deepEqual(await list(), []);
  } finally { await db.close(); }
});
