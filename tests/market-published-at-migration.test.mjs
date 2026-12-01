import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const migration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261201033058_market_listing_fields_20261201.sql"),
  "utf8",
);
const sqlTest = fs.readFileSync(
  path.join(root, "supabase/tests/market_published_at.sql"),
  "utf8",
);

test("market publication timestamp is schema-backed and legacy rows are backfilled", () => {
  assert.match(migration, /add column if not exists published_at timestamptz/i);
  assert.match(
    migration,
    /update public\.market_posts\s+set published_at = created_at\s+where published_at is null/i,
  );
  assert.match(migration, /alter column published_at set default now\(\)/i);
  assert.match(migration, /array\['view_count', 'updated_at', 'published_at'\]/i);
});

test("market publication timestamp is server-owned on insert and re-publication", () => {
  assert.match(migration, /create or replace function public\.set_market_posts_published_at\(\)/i);
  assert.match(migration, /new\.published_at := clock_timestamp\(\)/i);
  assert.match(migration, /new\.status = 'active' and old\.status = 'ended'/i);
  assert.match(migration, /new\.published_at := old\.published_at/i);
  assert.match(migration, /before insert or update of status, published_at/i);
  assert.match(migration, /drop trigger if exists trg_market_posts_published_at/i);
});

test("SQL integration fixture checks migration state and trigger lifecycle", () => {
  for (const marker of [
    "market_posts.published_at default is missing",
    "market_posts legacy publication timestamps were not backfilled",
    "publication backfill changed updated_at",
    "new market publication timestamp was not server-set",
    "ending a listing changed its publication timestamp",
    "re-publishing a listing did not refresh its publication timestamp",
    "client-supplied publication timestamp was not rejected",
  ]) assert.ok(sqlTest.includes(marker), marker);
});