-- Run only in an isolated synthetic PostgreSQL database.
-- These fixture functions reproduce the production decision for paid access
-- and the current capacity check; no real account data is needed.
create role authenticated nologin;
create role anon nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated, anon;
create table public.profiles(id uuid primary key, storage_used bigint, paid boolean);
create table public.archives(id uuid primary key, user_id uuid not null, is_public boolean not null, trashed_at timestamptz);
create table public.records(id uuid primary key, archive_id uuid references public.archives, user_id uuid not null, visibility text not null, trashed_at timestamptz);
create table public.record_tags(record_id uuid references public.records, tag text not null, tag_type text not null, source text not null, is_active boolean not null default true, primary key(record_id,tag,tag_type));
create function public.is_user_membership_active(p_user_id uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select p.paid from public.profiles p where id=p_user_id), false)
$$;
create function public.get_user_storage_limit_bytes(p_user_id uuid) returns bigint language sql stable security definer set search_path='' as $$
  select coalesce((select case when p.paid then 1000000000 else 30000000 end from public.profiles p where id=p_user_id),0)::bigint
$$;
create function public.can_add_own_cloud_content() returns boolean language sql stable set search_path='' as $$
  select exists (select 1 from public.profiles p where p.id=(select auth.uid()) and public.get_user_storage_limit_bytes(p.id)>0 and coalesce(p.storage_used,0)<=public.get_user_storage_limit_bytes(p.id))
$$;
grant select on public.profiles,public.records,public.archives to authenticated,anon;
grant select,insert,update,delete on public.record_tags to authenticated,anon;
alter table public.profiles enable row level security;
alter table public.archives enable row level security;
alter table public.records enable row level security;
alter table public.record_tags enable row level security;
create policy profiles_select_own on public.profiles for select using (auth.uid()=id);
create policy archives_select_own_or_public on public.archives for select using (trashed_at is null and (is_public or auth.uid()=user_id));
create policy records_select_own_or_public on public.records for select using (trashed_at is null and exists(select 1 from public.archives a where a.id=records.archive_id and a.trashed_at is null and (auth.uid()=records.user_id or (a.is_public and records.visibility='public'))));
create policy record_tags_select_own_or_public_record on public.record_tags for select using (exists(select 1 from public.records r join public.archives a on a.id=r.archive_id where r.id=record_tags.record_id and r.trashed_at is null and a.trashed_at is null and (r.user_id=auth.uid() or (r.visibility='public' and a.is_public))));
create policy record_tags_delete_own_record on public.record_tags for delete using (exists(select 1 from public.records r join public.archives a on a.id=r.archive_id where r.id=record_tags.record_id and r.user_id=auth.uid() and r.trashed_at is null and a.trashed_at is null));
create policy record_tags_insert_own_record on public.record_tags for insert to authenticated with check (public.is_user_membership_active((select auth.uid())) and exists(select 1 from public.records r join public.archives a on a.id=r.archive_id where r.id=record_tags.record_id and r.user_id=(select auth.uid()) and r.trashed_at is null and a.trashed_at is null));
create policy record_tags_update_own_record on public.record_tags for update to authenticated using (public.is_user_membership_active((select auth.uid())) and exists(select 1 from public.records r join public.archives a on a.id=r.archive_id where r.id=record_tags.record_id and r.user_id=(select auth.uid()) and r.trashed_at is null and a.trashed_at is null)) with check (public.is_user_membership_active((select auth.uid())) and exists(select 1 from public.records r join public.archives a on a.id=r.archive_id where r.id=record_tags.record_id and r.user_id=(select auth.uid()) and r.trashed_at is null and a.trashed_at is null));
insert into public.profiles values ('00000000-0000-0000-0000-000000000001',100,false),('00000000-0000-0000-0000-000000000002',100,true),('00000000-0000-0000-0000-000000000003',30000001,false);
insert into public.archives values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',false,null),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',true,null),('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003',false,null),('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',false,now());
insert into public.records values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','private',null),('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','public',null),('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','private',null),('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','private',now()),('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','private',null);
insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','old','behavior','user',false),('20000000-0000-0000-0000-000000000001','automatic','behavior','system',true),('20000000-0000-0000-0000-000000000003','history','behavior','user',true);
-- Fail unless an SQL statement is rejected specifically by an RLS privilege check.
create function public.expect_rls_denied(statement text) returns void language plpgsql security invoker as $$
begin
  execute statement;
  raise exception 'unexpectedly allowed: %', statement;
exception when insufficient_privilege then
  raise notice 'PASS expected RLS rejection';
end
$$;
create function public.assert_true(condition boolean, description text) returns void language plpgsql as $$
begin if condition is distinct from true then raise exception 'FAIL: %',description; end if; raise notice 'PASS %',description; end
$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','web','behavior','user',true)$q$);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','app','behavior','user',true) on conflict(record_id,tag,tag_type) do update set is_active=true,source=excluded.source$q$);
reset role;
-- MIGRATION UNDER TEST
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','web','behavior','user',true);
select public.assert_true(exists(select 1 from public.record_tags where tag='web'), 'Free website INSERT');
insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','app','behavior','user',true) on conflict(record_id,tag,tag_type) do update set is_active=true,source=excluded.source;
select public.assert_true(exists(select 1 from public.record_tags where tag='app'), 'Free APP UPSERT');
insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','old','behavior','user',true) on conflict(record_id,tag,tag_type) do update set is_active=true,source=excluded.source;
select public.assert_true((select is_active from public.record_tags where tag='old'), 'Free re-add inactive user tag');
update public.record_tags set is_active=false where tag='app';
select public.assert_true(not (select is_active from public.record_tags where tag='app'), 'Free removes own user tag');
update public.record_tags set is_active=false where tag='automatic';
select public.assert_true((select is_active from public.record_tags where tag='automatic'), 'Free cannot update automatic tags');
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','fake','behavior','system',true)$q$);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000002','other','behavior','user',true)$q$);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000004','trashed record','behavior','user',true)$q$);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000005','trashed archive','behavior','user',true)$q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
insert into public.record_tags values ('20000000-0000-0000-0000-000000000002','plus','behavior','user',true);
select public.assert_true(exists(select 1 from public.record_tags where tag='plus'), 'Plus owner still writes');
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000001','plus other','behavior','user',true)$q$);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000003','overquota','behavior','user',true)$q$);
select public.assert_true(exists(select 1 from public.record_tags where tag='history'), 'Overquota owner retains historical tags');
delete from public.record_tags where tag='history';
select public.assert_true(not exists(select 1 from public.record_tags where tag='history'), 'Existing owner delete permission remains');
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
select public.expect_rls_denied($q$insert into public.record_tags values ('20000000-0000-0000-0000-000000000002','guest','behavior','user',true)$q$);
reset role;
