import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const signed = JSON.parse(readFileSync(new URL("../tests/fixtures/adm-r09-policy-preimage.json", import.meta.url), "utf8"));
const policyKey = p => [p.schemaname,p.tablename,p.policyname].join(".");
const policyFields = ["permissive","roles","cmd","qual","with_check"];
const relationFields = ["owner","acl","rls","force_rls","kind"];
const digest = rows => createHash("md5").update(rows.map(p =>
  [p.schemaname,p.tablename,p.policyname,p.permissive,p.roles.join(","),p.cmd,p.qual??"",p.with_check??""].join("\x1f")
).join("\x1e")).digest("hex");

function diffRows(expected, actual, key, fields, kind) {
  const left = new Map(expected.map(row => [key(row),row]));
  const right = new Map(actual.map(row => [key(row),row]));
  const result = [];
  for (const [name,row] of left) {
    const other = right.get(name);
    if (!other) {
      result.push({kind,name,change:"missing"});
      continue;
    }
    for (const field of fields) {
      if (JSON.stringify(row[field]) !== JSON.stringify(other[field])) {
        result.push({kind,name,field,expected:row[field],actual:other[field]});
      }
    }
  }
  for (const name of right.keys()) {
    if (!left.has(name)) result.push({kind,name,change:"unexpected"});
  }
  return result;
}

export function reportAdmR09Preimage(actual) {
  if (signed.relations.length !== 14 || signed.policies.length !== 38 ||
      digest(signed.policies) !== "d3208c0bceae6563bab8f7a55b4bd3d2" ||
      signed.policy_inventory_md5 !== digest(signed.policies)) {
    throw Error("Signed R09 diagnostic fixture no longer matches migration");
  }
  if (!Array.isArray(actual.relations) || !Array.isArray(actual.policies)) {
    throw Error("Missing actual R09 catalog inventory");
  }
  const differences = [
    ...diffRows(signed.relations,actual.relations,r=>r.relation,relationFields,"relation"),
    ...diffRows(signed.policies,actual.policies,policyKey,policyFields,"policy"),
  ];
  return { expectedPolicyCount:signed.policies.length, actualPolicyCount:actual.policies.length,
    expectedPolicyMd5:signed.policy_inventory_md5, actualPolicyMd5:digest(actual.policies), differences };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = reportAdmR09Preimage(JSON.parse(readFileSync(0,"utf8")));
  console.log("ADM R09 isolated catalog diagnostics (read-only):");
  console.log(JSON.stringify(result,null,2));
  // The original migration is still run unchanged and decides pass/fail.
}
