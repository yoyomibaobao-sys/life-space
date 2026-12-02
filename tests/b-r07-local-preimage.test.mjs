import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildR07LocalReplaySql } from "../scripts/restore-r07-local-preimage.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const manifest=JSON.parse(read("tests/fixtures/b-r07-market-function-fingerprints.json"));
const replay=JSON.parse(read("tests/fixtures/b-r07-local-replay-fingerprints.json"));
test("R07 local replay requires all 17 exact historical source and signed fingerprints before and after restoring",()=>{
  const sql=buildR07LocalReplaySql();
  const first=sql.indexOf("CREATE OR REPLACE FUNCTION");
  const last=sql.lastIndexOf("CREATE OR REPLACE FUNCTION");
  assert.match(sql,/^BEGIN;/);
  assert.equal((sql.match(/^CREATE OR REPLACE FUNCTION/gm)||[]).length,17);
  for (const row of manifest) {
    assert.ok(sql.indexOf(replay[row.canonical.split("(")[0].slice(7)])<first);
    assert.ok(sql.lastIndexOf(row.before_md5)>last);
    assert.ok(sql.indexOf(row.acl)<first);
  }
  assert.match(sql,/actual IS DISTINCT FROM v.body_md5/);
  assert.match(sql,/acl IS DISTINCT FROM v.expected_acl/);
  assert.match(sql,/secdef IS DISTINCT FROM true/);
  assert.match(sql,/owner IS DISTINCT FROM 'postgres'/);
  assert.match(sql,/RAISE EXCEPTION 'R07 local source mismatch/);
  assert.match(sql,/COMMIT;\s*$/);
});
test("R07 restore is invoked only in the isolated runner before the original migration",()=>{
  const runner=read("scripts/run-isolated-database-tests.sh");
  assert.match(runner,/if \[\[ "\$\(basename "\$\{migration_file\}"\)" == "20261110032043_r07_remove_membership_market_auto_end.sql" \]\]; then/);
  assert.match(runner,/restore-r07-local-preimage\.mjs --isolated-replay-only \|[\s\S]*?psql --username=postgres --dbname=postgres[\s\S]*?fi\s+run_sql_file "\$\{migration_file\}"/);
});
