begin;
create table public.site_notices (
  id integer primary key default 1 check (id = 1),
  title text not null check (length(btrim(title)) > 0),
  body text not null check (length(btrim(body)) > 0)
);
alter table public.site_notices enable row level security;
revoke all on public.site_notices from public, anon, authenticated;
grant select on public.site_notices to anon, authenticated;
grant insert, update, delete on public.site_notices to authenticated;
create policy current_notice on public.site_notices for select to anon, authenticated
  using (true);
create policy admin_publish on public.site_notices for insert to authenticated
  with check (public.is_app_admin(auth.uid()));
create policy admin_edit on public.site_notices for update to authenticated
  using (public.is_app_admin(auth.uid()))
  with check (public.is_app_admin(auth.uid()));
create policy admin_withdraw on public.site_notices for delete to authenticated
  using (public.is_app_admin(auth.uid()));
commit;
