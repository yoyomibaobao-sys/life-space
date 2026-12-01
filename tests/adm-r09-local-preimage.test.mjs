import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildAdmR09LocalReplaySql } from "../scripts/restore-adm-r09-local-preimage.mjs";
const fixture = name=>JSON.parse(readFileSync(new URL("./fixtures/"+name,import.meta.url),"utf8"));
const signed=fixture("adm-r09-policy-preimage.json");
const known=fixture("adm-r09-ci-replay-drift.json");
const actual=structuredClone(signed);
actual.replay_role="postgres";
actual.replay_search_path=["public","extensions"];
for(const d of known.differences) {
  const row=d.kind==="relation"?actual.relations.find(x=>x.relation===d.name):actual.policies.find(x=>[x.schemaname,x.tablename,x.policyname].join(".")===d.name);
  assert.equal(row[d.field],d.expected);
  row[d.field]=d.actual;
}
test("exact signed catalog needs no restoration",()=>{
  assert.match(buildAdmR09LocalReplaySql(signed),/already matches/);
});
test("only observed historical drift restores eleven existing policies and storage ACL inside a guarded transaction",()=>{
  const sql=buildAdmR09LocalReplaySql(actual);
  assert.equal((sql.match(/^ALTER POLICY /gm)||[]).length,11);
  assert.match(sql,/^BEGIN;/);
  const context='SET LOCAL ROLE postgres;\nSET LOCAL search_path TO "public", "extensions";';
  assert.equal(sql.split(context).length-1,2);
  assert.ok(sql.indexOf(context)<sql.indexOf(known.actualPolicyMd5));
  assert.ok(sql.lastIndexOf(context)<sql.lastIndexOf(signed.policy_inventory_md5));
  assert.ok(sql.indexOf('SET LOCAL ROLE supabase_storage_admin;')>sql.indexOf('ALTER POLICY'));
  assert.match(sql,/COMMIT;\s*$/);
  assert.ok(sql.indexOf(known.actualPolicyMd5)<sql.indexOf("ALTER POLICY"));
  assert.ok(sql.lastIndexOf(signed.policy_inventory_md5)>sql.indexOf("RESET ROLE"));
  assert.match(sql,/GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon;/);
  assert.doesNotMatch(sql,/DROP POLICY|DISABLE ROW LEVEL SECURITY|ALTER ROLE/);
});
test("missing or unexpected migration session context fails closed",()=>{
  for(const mutate of [x=>delete x.replay_search_path,x=>x.replay_role="supabase_admin",x=>x.replay_search_path=["extensions"]]) {
    const x=structuredClone(actual);mutate(x);
    assert.throws(()=>buildAdmR09LocalReplaySql(x),/Missing ordinary migration session context/);
  }
});
test("unknown policy, ACL or relation drift fails closed",()=>{
  for(const mutate of [
    x=>x.policies[0].qual="true",
    x=>x.relations.find(r=>r.relation==="storage.objects").acl="<default>",
    x=>x.relations[0].rls=false,
    x=>x.policies.pop(),
  ]) {
    const x=structuredClone(actual);mutate(x);
    assert.throws(()=>buildAdmR09LocalReplaySql(x),/Unrecognized R09 local replay drift/);
  }
});
test("restore is restricted to historical replay before the unchanged migration",()=>{
  const script=readFileSync(new URL("../scripts/run-isolated-database-tests.sh",import.meta.url),"utf8");
  assert.match(script,/node scripts\/report-adm-r09-preimage\.mjs\r?\n\s+echo "Restoring signed historical ADM R09 local preimage"/);
  assert.match(script,/restore-adm-r09-local-preimage\.mjs --isolated-replay-only \|\s*docker exec --interactive "\$\{database_container\}" \\\s*psql --username=supabase_admin --dbname=postgres "\$\{psql_args\[@\]\}" --file=-/);
  assert.match(script,/if ! docker inspect "\$\{database_container\}" >\/dev\/null 2>&1; then/);
  assert.match(script,/run_sql_file\(\) \{[\s\S]*?psql "\$\{psql_args\[@\]\}" --file="\$\{sql_file\}"/);
  assert.match(script,/Restoring signed historical ADM R09 local preimage[\s\S]*?run_sql_file "\$\{migration_file\}"/);
});
