-- One MVCC snapshot. The manifest is authoritative, including deletions.
create or replace function public.owner_record_delta(p_archive uuid, p_known jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'archive', to_jsonb(a),
    'cycles', coalesce((select jsonb_agg(to_jsonb(c) order by c.cycle_no desc)
      from public.archive_cycles c where c.archive_id = a.id), '[]'::jsonb),
    'entries', (
      with items as materialized (
        select r.id, r.record_time, to_jsonb(r) || jsonb_build_object(
          'media', coalesce((select jsonb_agg(to_jsonb(m) order by m.sort_order, m.created_at, m.id)
            from public.media m where m.record_id = r.id), '[]'::jsonb),
          'record_tags', coalesce((select jsonb_agg(to_jsonb(t) order by t.tag, t.tag_type, t.source, t.is_active)
            from (select tag, tag_type, source, is_active from public.record_tags
              where record_id = r.id) t), '[]'::jsonb)
        ) as body
        from public.records r where r.archive_id = a.id
      ), versions as materialized (
        select *, encode(sha256(convert_to(body::text, 'UTF8')), 'hex') as version from items
      )
      select coalesce(jsonb_agg(jsonb_build_array(id, version,
        case when (p_known ->> id::text) is distinct from version then body end)
        order by record_time desc, id), '[]'::jsonb) from versions
    )
  )
  from public.archives a
  where a.id = p_archive and a.user_id = auth.uid() and a.trashed_at is null;
$$;
revoke all on function public.owner_record_delta(uuid,jsonb) from public, anon;
grant execute on function public.owner_record_delta(uuid,jsonb) to authenticated;
