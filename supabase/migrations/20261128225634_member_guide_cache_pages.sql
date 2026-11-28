-- UI14: versioned member guide pages. Existing RPCs are the authority for
-- every full guide. No RLS changes, no user records, no content edits.
begin;
create or replace function public.get_member_guide_cache_page(
  p_kind text,
  p_language text,
  p_offset integer default 0,
  p_revision text default null
) returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $body$
declare
  v_rows jsonb;
  v_count integer;
  v_revision text;
begin
  if (select auth.uid()) is null or p_kind not in ('plant','guide')
    or p_language not in ('zh','en') or p_offset is null
    or p_offset < 0 or p_offset > 100000 or p_offset % 40 <> 0 then
    return null;
  end if;
  if p_kind = 'plant' then
    select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', c.id, 'catalog', pg_catalog.to_jsonb(c),
        'detail', public.get_plus_plant_guide(c.id, p_language))
      order by c.sort_order asc nulls last, c.common_name asc, c.id asc
    ), '[]'::jsonb) into v_rows
    from public.get_public_plant_catalog(null, p_offset, 40) c;
  else
    select coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', c.id, 'catalog', pg_catalog.to_jsonb(c),
        'detail', public.get_member_guide_content(c.id, p_language))
      order by c.sort_order asc nulls last, c.name asc, c.id asc
    ), '[]'::jsonb) into v_rows
    from public.get_public_guide_catalog(null, p_offset, 40) c;
  end if;
  -- A denied existing guide RPC must not turn into a successful empty member cache.
  if exists (select 1 from pg_catalog.jsonb_array_elements(v_rows) r
    where r->'detail' is null or r->'detail' = 'null'::jsonb) then
    return null;
  end if;
  v_count := pg_catalog.jsonb_array_length(v_rows);
  v_revision := pg_catalog.md5(v_rows::text);
  return pg_catalog.jsonb_build_object('owner_id', (select auth.uid()),
    'kind', p_kind, 'language', p_language, 'offset', p_offset, 'count', v_count,
    'revision', v_revision, 'unchanged', p_revision is not null and p_revision = v_revision,
    'rows', case when p_revision = v_revision then null else v_rows end);
end;
$body$;
revoke all on function public.get_member_guide_cache_page(text,text,integer,text) from public, anon, authenticated;
grant execute on function public.get_member_guide_cache_page(text,text,integer,text) to authenticated;
commit;
