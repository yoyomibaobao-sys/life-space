import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { reportAdmR09Preimage } from "../scripts/report-adm-r09-preimage.mjs";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/adm-r09-policy-preimage.json",import.meta.url),"utf8"));
test("signed ADM R09 policy inventory matches original 38-policy fingerprint",()=>{
  const report=reportAdmR09Preimage(fixture);
  assert.equal(report.actualPolicyCount,38);
  assert.equal(report.actualPolicyMd5,"d3208c0bceae6563bab8f7a55b4bd3d2");
  assert.deepEqual(report.differences,[]);
});
test("ADM R09 diagnostics identify actual ACL and policy drift without masking it",()=>{
  const actual=structuredClone(fixture);
  actual.relations.find(r=>r.relation==="storage.objects").acl="<default>";
  actual.policies[0].roles=["public"];
  actual.policies.pop();
  actual.policies.push({...actual.policies[0],policyname:"unexpected_policy"});
  const report=reportAdmR09Preimage(actual);
  assert.notEqual(report.actualPolicyMd5,report.expectedPolicyMd5);
  assert.ok(report.differences.some(r=>r.name==="storage.objects"&&r.field==="acl"));
  assert.ok(report.differences.some(r=>r.field==="roles"));
  assert.ok(report.differences.some(r=>r.change==="missing"));
  assert.ok(report.differences.some(r=>r.change==="unexpected"));
});
test("isolation runner reports catalog then still executes the unmodified original migration",()=>{
  const script=readFileSync(new URL("../scripts/run-isolated-database-tests.sh",import.meta.url),"utf8");
  const start=script.indexOf("Reporting historical ADM R09 preimage differences");
  assert.ok(start>=0);
  assert.match(script.slice(start), /report-adm-r09-preimage\.mjs[\s\S]*?fi[\s\S]*?run_sql_file "\$\{migration_file\}"/);
  const migration=readFileSync(new URL("../supabase/migrations/20261108130901_adm_record_moderation_minimal.sql",import.meta.url),"utf8");
  assert.match(migration,/rls_policy_inventory_preimage_mismatch/);
  assert.match(migration,/d3208c0bceae6563bab8f7a55b4bd3d2/);
});
