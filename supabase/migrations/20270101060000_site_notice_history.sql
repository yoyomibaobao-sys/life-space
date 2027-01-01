begin;
create table public.site_notice_history (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  archived_at timestamptz not null default now()
);
alter table public.site_notice_history enable row level security;
revoke all on public.site_notice_history from public, anon, authenticated;
grant select, insert, delete on public.site_notice_history to authenticated;
create policy notice_history_read on public.site_notice_history for select to authenticated
  using (public.is_app_admin(auth.uid()));
create policy notice_history_add on public.site_notice_history for insert to authenticated
  with check (public.is_app_admin(auth.uid()) and pg_trigger_depth() > 0);
create policy notice_history_delete on public.site_notice_history for delete to authenticated
  using (public.is_app_admin(auth.uid()));

create function public.archive_previous_site_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.title is distinct from new.title or old.body is distinct from new.body then
    insert into public.site_notice_history(title, body) values (old.title, old.body);
  end if;
  return null;
end;
$$;
revoke all on function public.archive_previous_site_notice() from public, anon, authenticated;
create trigger archive_previous_site_notice after update or delete on public.site_notices
for each row execute function public.archive_previous_site_notice();
commit;
