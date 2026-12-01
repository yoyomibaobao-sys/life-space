-- Diagnostic only: read the same catalog relations as the signed ADM R09 guard.
-- This query never changes a policy, role, ACL or business row.
with target(schema_name, table_name) as (values
  ('public','archives'), ('public','archive_cycles'), ('public','record_tags'),
  ('public','records'), ('public','media'), ('public','experience_cards'),
  ('public','experience_card_records'), ('public','market_posts'),
  ('public','market_media'), ('public','storage_upload_reservations'),
  ('public','storage_upload_reservation_paths'), ('public','support_submissions'),
  ('public','support_submission_admin_events'), ('storage','objects')
), rel as (
  select n.nspname || '.' || c.relname as relation,
    pg_catalog.pg_get_userbyid(c.relowner) as owner,
    coalesce(c.relacl::text, '<default>') as acl,
    c.relrowsecurity as rls, c.relforcerowsecurity as force_rls,
    c.relkind::text as kind
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  join target t on t.schema_name=n.nspname and t.table_name=c.relname
), pol as (
  select p.schemaname, p.tablename, p.policyname, p.permissive,
    p.roles, p.cmd, p.qual, p.with_check
  from pg_catalog.pg_policies p
  join target t on t.schema_name=p.schemaname and t.table_name=p.tablename
)
select jsonb_build_object(
  'replay_role', current_user,
  'replay_search_path', pg_catalog.current_schemas(false),
  'relations', coalesce((select jsonb_agg(to_jsonb(r) order by relation) from rel r), '[]'::jsonb),
  'policies', coalesce((select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pol p), '[]'::jsonb)
);
