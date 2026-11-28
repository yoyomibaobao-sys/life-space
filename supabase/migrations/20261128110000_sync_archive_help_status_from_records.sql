-- Project help status is a summary of active, non-trashed record statuses.
-- A project card never owns an independent help toggle.

create or replace function public.refresh_archive_help_status_from_records(p_archive_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_now timestamptz := now();
begin
  select case
    when coalesce(bool_or(r.status_tag = 'help'), false) then 'open'
    when coalesce(bool_or(r.status_tag = 'resolved'), false) then 'resolved'
    else 'none'
  end
  into v_status
  from public.records r
  where r.archive_id = p_archive_id
    and r.trashed_at is null;

  update public.archives a
  set help_status = v_status,
      help_updated_at = v_now,
      help_opened_at = case
        when v_status = 'open' then
          case when a.help_status = 'open' then coalesce(a.help_opened_at, v_now) else v_now end
        when v_status = 'none' then null
        else a.help_opened_at
      end,
      help_resolved_at = case
        when v_status = 'resolved' then
          case when a.help_status = 'resolved' then coalesce(a.help_resolved_at, v_now) else v_now end
        else null
      end
  where a.id = p_archive_id
    and (
      a.help_status is distinct from v_status
      or (v_status = 'open' and (a.help_opened_at is null or a.help_resolved_at is not null))
      or (v_status = 'resolved' and a.help_resolved_at is null)
      or (v_status = 'none' and (a.help_opened_at is not null or a.help_resolved_at is not null))
    );
end;
$$;

create or replace function public.sync_archive_help_status_from_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_archive_help_status_from_records(old.archive_id);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.archive_id is distinct from new.archive_id then
    perform public.refresh_archive_help_status_from_records(old.archive_id);
  end if;

  perform public.refresh_archive_help_status_from_records(new.archive_id);
  return new;
end;
$$;

drop trigger if exists trg_sync_archive_help_status_from_record on public.records;
create trigger trg_sync_archive_help_status_from_record
after insert or delete or update of status_tag, trashed_at, archive_id
on public.records
for each row execute function public.sync_archive_help_status_from_record();

-- Reconcile existing summaries once when this candidate migration is applied.
do $$
declare
  v_archive_id uuid;
begin
  for v_archive_id in select id from public.archives loop
    perform public.refresh_archive_help_status_from_records(v_archive_id);
  end loop;
end;
$$;

revoke all on function public.refresh_archive_help_status_from_records(uuid)
  from public, anon, authenticated;
revoke all on function public.sync_archive_help_status_from_record()
  from public, anon, authenticated;
