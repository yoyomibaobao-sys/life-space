// Local historical replay only. Never import this file into a deployed migration.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { reportAdmR09Preimage } from "./report-adm-r09-preimage.mjs";

const fixture = name => JSON.parse(readFileSync(new URL("../tests/fixtures/"+name, import.meta.url),"utf8"));
const signed = fixture("adm-r09-policy-preimage.json");
const known = fixture("adm-r09-ci-replay-drift.json");
const qi = s => '"' + s.replaceAll('"','""') + '"';
const ql = s => "'" + s.replaceAll("'","''") + "'";
const key = p => [p.schemaname,p.tablename,p.policyname].join(".");
const storage = signed.relations.find(r=>r.relation==="storage.objects");
const observedStorage = known.differences.find(d=>d.kind==="relation"&&d.name==="storage.objects"&&d.field==="acl");
const target = signed.relations.map(r=>"("+r.relation.split(".").map(ql).join(",")+")").join(",");

function assertCatalog(hash,acl) {
  return `DO $r09_local_fixture$
DECLARE actual_hash text; actual_acl text;
BEGIN
  SELECT md5(coalesce(string_agg(concat_ws(chr(31),p.schemaname,p.tablename,p.policyname,p.permissive,array_to_string(p.roles,','),p.cmd,coalesce(p.qual,''),coalesce(p.with_check,'')),chr(30) ORDER BY p.schemaname,p.tablename,p.policyname),'')) INTO actual_hash
    FROM pg_catalog.pg_policies p WHERE (p.schemaname,p.tablename) IN (${target});
  SELECT relacl::text INTO actual_acl FROM pg_catalog.pg_class WHERE oid='storage.objects'::regclass;
  IF actual_hash IS DISTINCT FROM ${ql(hash)} OR actual_acl IS DISTINCT FROM ${ql(acl)} THEN
    RAISE EXCEPTION 'ADM R09 isolated fixture catalog mismatch: %, %',actual_hash,actual_acl;
  END IF;
END $r09_local_fixture$;`;
}

export function buildAdmR09LocalReplaySql(actual) {
  const report = reportAdmR09Preimage(actual);
  if (report.differences.length===0 && report.actualPolicyMd5===signed.policy_inventory_md5) return "-- Historical preimage already matches.\n";
  // Fail closed on any unknown difference; the archived original guard still runs.
  if (report.actualPolicyMd5!==known.actualPolicyMd5 ||
      JSON.stringify(report.differences)!==JSON.stringify(known.differences)) {
    throw Error("Unrecognized R09 local replay drift; refusing to restore historical fixture");
  }
  if (report.actualPolicyCount!==38 || known.differences.length!==17 ||
      !observedStorage || observedStorage.expected!==storage.acl) {
    throw Error("Invalid R09 signed replay evidence");
  }
  const changed = new Set(known.differences.filter(d=>d.kind==="policy").map(d=>d.name));
  if (changed.size!==11 || [...changed].some(n=>!n.startsWith("public."))) throw Error("Unexpected R09 local policy scope");
  const changes = signed.policies.filter(p=>changed.has(key(p))).map(p=>{
    if (p.schemaname!=="public" || !["INSERT","UPDATE"].includes(p.cmd)) throw Error("Unexpected replay policy operation");
    const clauses = [];
    if (p.qual!==null) clauses.push("USING ("+p.qual+")");
    if (p.with_check!==null) clauses.push("WITH CHECK ("+p.with_check+")");
    return "ALTER POLICY "+qi(p.policyname)+" ON "+qi(p.schemaname)+"."+qi(p.tablename)+" "+clauses.join(" ")+";";
  });
  if(changes.length!==11) throw Error("Missing signed policy");
  // pg_policies deparses expressions against the current role and search path.
  // Reproduce the ordinary migration session before comparing exact fingerprints.
  if (actual.replay_role !== "postgres" || !Array.isArray(actual.replay_search_path) ||
      !actual.replay_search_path.includes("public") ||
      actual.replay_search_path.some(s => typeof s !== "string" || !s || s.includes("\u0000"))) {
    throw Error("Missing ordinary migration session context for R09 replay");
  }
  const replayPath = "SET LOCAL search_path TO " + actual.replay_search_path.map(qi).join(", ") + ";";
  return [
    "BEGIN;",
    "SET LOCAL ROLE postgres;",
    replayPath,
    assertCatalog(known.actualPolicyMd5,observedStorage.actual),
    ...changes,
    "RESET ROLE;",
    "SET LOCAL ROLE supabase_storage_admin;",
    "REVOKE ALL ON storage.objects FROM service_role, authenticated, anon, postgres, supabase_storage_admin;",
    "GRANT ALL ON storage.objects TO supabase_storage_admin WITH GRANT OPTION;",
    "GRANT ALL ON storage.objects TO service_role;",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon;",
    "GRANT ALL ON storage.objects TO postgres WITH GRANT OPTION;",
    "RESET ROLE;",
    "SET LOCAL ROLE postgres;",
    replayPath,
    assertCatalog(signed.policy_inventory_md5,storage.acl),
    "RESET ROLE;",
    "COMMIT;"
  ].join("\n")+"\n";
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]!=="--isolated-replay-only") throw Error("This fixture is for the disposable local migration replay only");
  process.stdout.write(buildAdmR09LocalReplaySql(JSON.parse(readFileSync(0,"utf8"))));
}
