// Disposable isolated database replay only. Never use against a hosted database.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const manifest = JSON.parse(read("tests/fixtures/b-r07-market-function-fingerprints.json"));
const replay = JSON.parse(read("tests/fixtures/b-r07-local-replay-fingerprints.json"));
const rollback = read("supabase/rollbacks/20261110032043_r07_restore_membership_market_auto_end.sql");
const migration = read("supabase/migrations/20261110032043_r07_remove_membership_market_auto_end.sql");
const md5 = body => createHash("md5").update(body).digest("hex");
const name = identity => identity.match(/^public\.([a-z_][a-z0-9_]*)\(/)?.[1];
const q = s => "'" + s.replaceAll("'", "''") + "'";

function definitions(source) {
  const all = new Map();
  for (const m of source.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_][a-z0-9_]*)\([\s\S]*?AS \$function\$([\s\S]*?)\$function\$;/gi)) {
    if (all.has(m[1])) throw Error("Duplicate R07 function " + m[1]);
    all.set(m[1], { sql:m[0], hash:md5(m[2]) });
  }
  return all;
}

export function buildR07LocalReplaySql() {
  const pre = definitions(rollback);
  const post = definitions(migration);
  if (manifest.length !== 17 || pre.size !== 17 || post.size !== 17 || Object.keys(replay).length !== 17)
    throw Error("Invalid R07 function inventory");
  for (const row of manifest) {
    const n = name(row.canonical);
    if (!n || pre.get(n)?.hash !== row.before_md5 || post.get(n)?.hash !== row.after_md5 ||
        row.owner !== "postgres" || !/^[0-9a-f]{32}$/.test(replay[n] ?? ""))
      throw Error("R07 signed definition or replay fingerprint mismatch: " + row.canonical);
  }
  function guard(expected, label) {
    const values = manifest.map(row => "(" + [row.canonical, expected(row), row.acl].map(q).join(",") + ")").join(",\n");
    return `DO $r07_local_guard$
DECLARE v record; actual text; acl text; owner text; secdef boolean; failures text[] := ARRAY[]::text[];
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'R07 replay requires ordinary postgres role'; END IF;
  FOR v IN SELECT * FROM (VALUES
${values}
  ) AS expected(identity, body_md5, expected_acl) LOOP
    SELECT md5(p.prosrc), p.proacl::text, pg_get_userbyid(p.proowner), p.prosecdef
      INTO actual, acl, owner, secdef FROM pg_proc p WHERE p.oid=to_regprocedure(v.identity);
    IF NOT FOUND OR actual IS DISTINCT FROM v.body_md5 OR acl IS DISTINCT FROM v.expected_acl
      OR owner IS DISTINCT FROM 'postgres' OR secdef IS DISTINCT FROM true THEN
      failures := array_append(failures, format('%s body=%s acl=%s owner=%s secdef=%s', v.identity, actual, acl, owner, secdef));
    END IF;
  END LOOP;
  IF cardinality(failures) > 0 THEN RAISE EXCEPTION 'R07 local ${label} mismatch: %', array_to_string(failures, E'\\n'); END IF;
END $r07_local_guard$;`;
  }
  // The existing R07 rollback contains the original, reviewed historical definitions.
  // Rebuild only that exact function set, after proving the known older source replay.
  // No grants, role changes, data changes or production migration edits.
  return ["BEGIN;", guard(row => replay[name(row.canonical)], "source"), ...manifest.map(row => pre.get(name(row.canonical)).sql),
    guard(row => row.before_md5, "signed preimage"), "COMMIT;"].join("\n\n")+"\n";
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3 || process.argv[2] !== "--isolated-replay-only") throw Error("Use only in the disposable database replay");
  process.stdout.write(buildR07LocalReplaySql());
}
