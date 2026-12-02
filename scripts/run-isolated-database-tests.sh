#!/usr/bin/env bash

set -Eeuo pipefail

readonly project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly project_id="life-space"
readonly maintenance_migration="20260718120000_add_cloud_trash_purge_orchestration.sql"
readonly maintenance_test="supabase/tests/storage_upload_maintenance_window_dynamic.sql"
readonly membership_test="supabase/tests/membership_access_dynamic.sql"
readonly storage_concurrency_test="supabase/tests/storage_upload_capacity_reservations_concurrency.sql"
readonly market_concurrency_test="supabase/tests/market_post_limit_concurrency.sql"
readonly signup_rollout_concurrency_test="supabase/tests/signup_account_rollout_concurrency.sql"
readonly database_container="supabase_db_${project_id}"

cd "${project_root}"

for required_command in docker supabase psql; do
  if ! command -v "${required_command}" >/dev/null 2>&1; then
    echo "Missing required command: ${required_command}" >&2
    exit 1
  fi
done

for required_path in \
  "supabase/config.toml" \
  "supabase/schema.sql" \
  "supabase/migrations" \
  "supabase/tests" \
  "${maintenance_test}" \
  "${membership_test}" \
  "${storage_concurrency_test}" \
  "${market_concurrency_test}" \
  "${signup_rollout_concurrency_test}"; do
  if [[ ! -e "${required_path}" ]]; then
    echo "Missing required path: ${required_path}" >&2
    exit 1
  fi
done

if supabase status >/dev/null 2>&1; then
  echo "Refusing to replace an already-running local Supabase project." >&2
  exit 1
fi

started_database=false

cleanup() {
  if [[ "${started_database}" == "true" ]]; then
    supabase stop --no-backup --project-id "${project_id}" >/dev/null 2>&1 || true
  fi
}

trap cleanup EXIT

# The repository uses schema.sql as its historical baseline. Disable the CLI's
# automatic migration and seed pass so the test can restore that baseline first,
# then apply every committed migration in deterministic timestamp order.
SUPABASE_DB_MIGRATIONS_ENABLED=false \
SUPABASE_DB_SEED_ENABLED=false \
  supabase db start
started_database=true

# These are fixed local-only credentials created by the Supabase CLI. The script
# never links a hosted project and never reads repository or organization secrets.
export PGHOST="127.0.0.1"
export PGPORT="54322"
export PGDATABASE="postgres"
export PGUSER="postgres"
export PGPASSWORD="postgres"

readonly -a psql_args=(
  --no-psqlrc
  --quiet
  --set=ON_ERROR_STOP=on
  --set=VERBOSITY=verbose
)

run_sql_file() {
  local sql_file="$1"

  echo "Running ${sql_file}"
  psql "${psql_args[@]}" --file="${sql_file}"
}

run_concurrency_sql_file() {
  local sql_file="$1"

  if ! docker inspect "${database_container}" >/dev/null 2>&1; then
    echo "Missing isolated database container: ${database_container}" >&2
    exit 1
  fi

  # dblink rejects non-superuser callers when the local target uses trust
  # authentication. Run only concurrency fixtures as the local Supabase
  # administrator, inside the disposable database container; every migration
  # and other behavior test still runs through the ordinary postgres role.
  echo "Running ${sql_file} as the isolated Supabase administrator"
  docker exec --interactive "${database_container}" \
    psql \
      --username=supabase_admin \
      --dbname=postgres \
      "${psql_args[@]}" \
    < "${sql_file}"
}

run_sql_file "supabase/schema.sql"

# schema.sql is a schema-only dump, so it intentionally excludes rows from the
# Supabase-managed storage.buckets table. Older migrations assume these two
# project buckets were already created in Dashboard; reproduce that prerequisite
# with local-only fixture rows before replaying the migration chain.
echo "Seeding local Storage bucket fixtures"
psql "${psql_args[@]}" <<'SQL'
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values
  (
    'avatars',
    'avatars',
    true,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
  ),
  (
    'media',
    'media',
    true,
    20971520,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
  )
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
SQL

maintenance_test_ran=false
while IFS= read -r migration_file; do
  # PR #95's unapproved cleanup/maintenance migrations are source-only.
  # Never execute them, even against this disposable isolation database.
  case "$(basename "${migration_file}")" in
    20261010120000_cloud_trial_early_end.sql|\
    20261011150000_maintenance_run_audit.sql|\
    20261011160000_maintenance_run_partial_counts.sql|\
    20261012230036_manual_trial_cloud_cleanup.sql|\
    20261013000650_trial_cleanup_preview.sql|\
    20261013005152_trial_cleanup_job_provenance.sql|\
    20261013120000_trial_cleanup_execution_fence.sql|\
    20261013143000_trial_cleanup_capture_reference_fence.sql|\
    20261013160000_trial_cleanup_path_hold.sql|\
    20261013170000_trial_cleanup_restore_conflict.sql|\
    20261013180000_trial_cleanup_restore_claim.sql)
      echo "Skipping frozen PR #95 migration: ${migration_file}"
      continue
      ;;
  esac

  if [[ "$(basename "${migration_file}")" == "20261108130901_adm_record_moderation_minimal.sql" ]]; then
    echo "Inspecting the disposable local database's R09 preimage (read-only; no baseline mutation)"
    psql "${psql_args[@]}" <<'SQL'
\echo === R09 preimage relation owner / ACL / RLS ===
select
  n.nspname as schema_name,
  c.relname as table_name,
  pg_catalog.pg_get_userbyid(c.relowner) as owner_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls,
  coalesce(c.relacl::text, '<default>') as acl
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where (n.nspname, c.relname) in (
  ('public','archives'),
  ('public','archive_cycles'),
  ('public','record_tags'),
  ('public','records'),
  ('public','media'),
  ('public','experience_cards'),
  ('public','experience_card_records'),
  ('public','market_posts'),
  ('public','market_media'),
  ('public','storage_upload_reservations'),
  ('public','storage_upload_reservation_paths'),
  ('public','support_submissions'),
  ('public','support_submission_admin_events'),
  ('storage','objects')
)
order by n.nspname, c.relname;

\echo === R09 preimage policy count / inventory hash ===
select
  count(*) as policy_count,
  md5(coalesce(string_agg(
    concat_ws(
      chr(31), p.schemaname, p.tablename, p.policyname, p.permissive,
      array_to_string(p.roles, ','), p.cmd, coalesce(p.qual, ''),
      coalesce(p.with_check, '')
    ),
    chr(30) order by p.schemaname, p.tablename, p.policyname
  ), '')) as policy_inventory_md5
from pg_catalog.pg_policies p
where (p.schemaname, p.tablename) in (
  ('public','archives'),
  ('public','archive_cycles'),
  ('public','record_tags'),
  ('public','records'),
  ('public','media'),
  ('public','experience_cards'),
  ('public','experience_card_records'),
  ('public','market_posts'),
  ('public','market_media'),
  ('public','storage_upload_reservations'),
  ('public','storage_upload_reservation_paths'),
  ('public','support_submissions'),
  ('public','support_submission_admin_events'),
  ('storage','objects')
);

\echo === R09 preimage policy details ===
select
  p.schemaname,
  p.tablename,
  p.policyname,
  p.permissive,
  array_to_string(p.roles, ',') as roles,
  p.cmd,
  md5(concat_ws(
    chr(31), p.schemaname, p.tablename, p.policyname, p.permissive,
    array_to_string(p.roles, ','), p.cmd, coalesce(p.qual, ''),
    coalesce(p.with_check, '')
  )) as policy_md5,
  coalesce(p.qual, '') as using_expression,
  coalesce(p.with_check, '') as with_check_expression
from pg_catalog.pg_policies p
where (p.schemaname, p.tablename) in (
  ('public','archives'),
  ('public','archive_cycles'),
  ('public','record_tags'),
  ('public','records'),
  ('public','media'),
  ('public','experience_cards'),
  ('public','experience_card_records'),
  ('public','market_posts'),
  ('public','market_media'),
  ('public','storage_upload_reservations'),
  ('public','storage_upload_reservation_paths'),
  ('public','support_submissions'),
  ('public','support_submission_admin_events'),
  ('storage','objects')
)
order by p.schemaname, p.tablename, p.policyname;
SQL
  fi

  run_sql_file "${migration_file}"

  if [[ "$(basename "${migration_file}")" == "${maintenance_migration}" ]]; then
    run_sql_file "${maintenance_test}"
    maintenance_test_ran=true
  fi
done < <(
  find "supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print |
    LC_ALL=C sort
)

if [[ "${maintenance_test_ran}" != "true" ]]; then
  echo "Did not find the migration required for the maintenance-window test." >&2
  exit 1
fi

while IFS= read -r test_file; do
  if [[ "${test_file}" == "${maintenance_test}" ]]; then
    continue
  fi

  if [[ "${test_file}" == "${storage_concurrency_test}" ||
        "${test_file}" == "${market_concurrency_test}" ||
        "${test_file}" == "${signup_rollout_concurrency_test}" ]]; then
    run_concurrency_sql_file "${test_file}"
    continue
  fi

  run_sql_file "${test_file}"
done < <(
  find "supabase/tests" -maxdepth 1 -type f -name '*.sql' -print |
    LC_ALL=C sort
)

echo "All isolated database migrations and SQL behavior tests passed."
