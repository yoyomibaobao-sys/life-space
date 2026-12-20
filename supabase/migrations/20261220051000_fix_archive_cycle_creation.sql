-- Starting a period does not restore, publish or change the visibility of a project.
-- Keep the existing owner, trash, cycle_enabled and row-lock checks in the private implementation.
create or replace function public.create_archive_cycle(
  p_archive_id uuid,
  p_started_at timestamptz
)
returns table(ok boolean, id uuid, cycle_no integer, error_code text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return query select false, null::uuid, null::integer, 'not_authenticated'::text;
    return;
  end if;
  if not coalesce(public.can_add_own_cloud_content(), false) then
    return query select false, null::uuid, null::integer, 'cloud_capacity_exceeded'::text;
    return;
  end if;
  return query
  select result.ok, result.id, result.cycle_no, result.error_code
  from private.create_archive_cycle_unchecked(p_archive_id, p_started_at) as result;
end;
$$;
