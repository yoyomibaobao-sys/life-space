-- Atomic production migration for project moderation.
-- Includes the final public-only administrator review boundary.
-- Intermediate QA-only permission iterations are intentionally not replayed here.
begin;
-- Local draft. Apply separately after database authorization.
create table public.archive_moderation_events (
 archive_id uuid not null, version bigint not null check (version>0),
 actor_id uuid not null, is_hidden boolean not null,
 occurred_at timestamptz not null default now(),
 primary key (archive_id,version)
);
alter table public.archive_moderation_events enable row level security;
revoke all on public.archive_moderation_events from public, anon, authenticated, service_role;
create trigger archive_moderation_immutable before update or delete on public.archive_moderation_events
 for each row execute function public.reject_record_moderation_event_mutation();

create function public.archive_unrestricted(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not coalesce((select e.is_hidden from public.archive_moderation_events e
 where e.archive_id=p_id order by version desc limit 1),false)
$$;
-- Public projection must not acquire an administrator override.
create function public.may_view_archive(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.archive_unrestricted(p_id) or exists (
 select 1 from public.archives where id=p_id and user_id=auth.uid())
 or coalesce(public.is_app_admin(auth.uid()),false)
$$;
revoke all on function public.archive_unrestricted(uuid),public.may_view_archive(uuid) from public,anon,authenticated;
grant execute on function public.may_view_archive(uuid) to anon,authenticated;
create policy archive_moderation_boundary on public.archives as restrictive for select
 to anon,authenticated using (public.may_view_archive(id));

create function public.admin_reviewable_record(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_app_admin(auth.uid()) and exists (
 select 1 from public.records r join public.archives a on a.id=r.archive_id and a.user_id=r.user_id
 where r.id=p_id and r.visibility='public' and a.is_public and a.user_id<>auth.uid()
 and a.trashed_at is null and a.trash_entry_id is null and r.trashed_at is null and r.trash_entry_id is null)
$$;
revoke all on function public.admin_reviewable_record(uuid) from public,anon,authenticated;
grant execute on function public.admin_reviewable_record(uuid) to authenticated;
create policy review_public_records on public.records for select to authenticated
 using (public.admin_reviewable_record(id));
create policy review_public_media on public.media for select to authenticated
 using (trashed_at is null and trash_entry_id is null and public.admin_reviewable_record(record_id)
 and exists(select 1 from public.records r where r.id=record_id and r.user_id=media.user_id));

create function public.admin_moderate_archive(p_id uuid,p_hide boolean,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v bigint;
begin
 if auth.uid() is null or public.is_app_admin(auth.uid()) is not true then
   raise insufficient_privilege;
 end if;
 perform 1 from public.archives where id=p_id and user_id<>auth.uid()
 and is_public and trashed_at is null and trash_entry_id is null for update;
 if not found then raise exception 'archive unavailable'; end if;
 select coalesce(max(version),0) into v from public.archive_moderation_events where archive_id=p_id;
 if v is distinct from p_expected_version or p_hide is distinct from public.archive_unrestricted(p_id)
 then raise exception 'stale moderation state'; end if;
 insert into public.archive_moderation_events(archive_id,version,actor_id,is_hidden)
 values(p_id,v+1,auth.uid(),p_hide);
 return jsonb_build_object('ok',true,'version',v+1,'is_hidden',p_hide);
end $$;

create function public.admin_review_status(p_archive uuid,p_records uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.is_app_admin(auth.uid()) is not true then
   raise insufficient_privilege;
 end if;
 return jsonb_build_object('actor',auth.uid(),'project',
 (select jsonb_build_object('is_hidden',not public.archive_unrestricted(a.id),
 'version',coalesce((select max(version) from public.archive_moderation_events where archive_id=a.id),0))
 from public.archives a where a.id=p_archive and a.is_public and a.user_id<>auth.uid()
 and a.trashed_at is null and a.trash_entry_id is null),
 'records', (select jsonb_object_agg(r.id,jsonb_build_object('is_hidden',coalesce(s.is_hidden,false),'version',coalesce(s.version,0)))
 from public.records r left join public.record_moderation_states s on s.record_id=r.id
 where r.id=any(p_records) and public.admin_reviewable_record(r.id)));
end $$;
revoke all on function public.admin_moderate_archive(uuid,boolean,bigint),public.admin_review_status(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.admin_moderate_archive(uuid,boolean,bigint),public.admin_review_status(uuid,uuid[]) to authenticated;
revoke execute on function public.get_my_record_moderation_status(uuid) from public,authenticated,anon;
create or replace function public.is_record_effectively_public(p_record_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.records r
    join public.archives a
      on a.id = r.archive_id
     and a.user_id = r.user_id
    left join public.record_moderation_states s
      on s.record_id = r.id
    where r.id = p_record_id
      and r.visibility = 'public'
      and a.is_public is true
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
      and public.archive_unrestricted(a.id)
      and coalesce(s.is_hidden, false) is false
  );
$$;

create or replace function public.is_record_hidden_for_current_owner(
  p_record_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.records r
    join public.archives a
      on a.id = r.archive_id
     and a.user_id = r.user_id
    left join public.record_moderation_states s
      on s.record_id = r.id
    where r.id = p_record_id
      and (select auth.uid()) is not null
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.visibility = 'public'
      and a.is_public is true
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
      and (s.is_hidden is true or not public.archive_unrestricted(a.id))
  );
$$;

create or replace function public.is_experience_card_public(p_card_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.experience_cards c
    join public.archives a on a.id=c.archive_id and a.user_id=c.user_id
    where c.id=p_card_id and c.status='published' and c.published_at is not null
      and c.source_record_count>=3 and a.is_public is true and public.archive_unrestricted(a.id)
      and a.trashed_at is null and a.trash_entry_id is null
      and (select count(*) from public.experience_card_records cr where cr.card_id=c.id)=c.source_record_count
      and not exists (
        select 1 from public.experience_card_records cr
        left join public.records r on r.id=cr.record_id
        left join public.record_moderation_states s on s.record_id=r.id
        where cr.card_id=c.id and (
          r.id is null or r.archive_id is distinct from c.archive_id
          or r.user_id is distinct from c.user_id or r.visibility is distinct from 'public'
          or r.trashed_at is not null or r.trash_entry_id is not null
          or coalesce(s.is_hidden,false) is true
        )
      )
  );
$$;

create or replace function public.can_read_public_record_media_object(
  p_object_name text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_object_name is not null
    and (
      exists (
        select 1
        from public.media m
        join public.records r on r.id = m.record_id
        join public.archives a on a.id = r.archive_id
        where m.trashed_at is null
          and m.trash_entry_id is null
          and m.user_id = r.user_id
          and exists (
            select 1
            from storage.objects o
            where o.bucket_id = 'media'
              and o.name = p_object_name
              and o.owner_id = m.user_id::text
          )
          and a.id = r.archive_id
          and (public.is_record_effectively_public(r.id) or public.admin_reviewable_record(r.id))
          and (
            coalesce(
              nullif(btrim(m.storage_path), ''),
              public.media_object_path_from_public_url(m.url)
            ) = p_object_name
            or coalesce(
              nullif(btrim(m.thumb_path), ''),
              public.media_object_path_from_public_url(m.thumb_url)
            ) = p_object_name
          )
      )
    );
$$;

-- Separate projection, never stored in the public feed cache.
create view public.admin_review_feed with (security_invoker=true,security_barrier=true) as
with public_records as (
  select
    r.id,
    r.archive_id,
    r.note,
    r.record_time,
    r.created_at,
    r.primary_image_url,
    r.comment_count,
    r.status_tag
  from public.records r
  where public.admin_reviewable_record(r.id)
), latest_public_records as (
 select * from public_records where not public.is_record_effectively_public(id)
),
public_record_stats as (
  select
    pr.archive_id,
    count(*)::bigint as public_record_count,
    coalesce(sum(coalesce(pr.comment_count, 0)::bigint), 0)::bigint as public_comment_count,
    coalesce(bool_or(pr.status_tag = 'help'), false) as has_public_help
  from public_records pr
  group by pr.archive_id
)
select
  a.id as archive_id,
  a.user_id as owner_user_id,
  a.title as archive_title,
  a.category,
  a.system_name,
  a.archive_summary,
  a.created_at as archive_created_at,
  a.ended_at as archive_ended_at,
  lpr.id as latest_public_record_id,
  lpr.note as latest_public_record_note,
  lpr.record_time as latest_public_record_time,
  lpr.created_at as latest_public_record_created_at,
  lpr.primary_image_url as latest_public_primary_image_url,
  a.species_name_snapshot,
  prs.public_record_count,
  prs.public_comment_count,
  prs.has_public_help,
  coalesce(lpr.record_time, lpr.created_at) as public_activity_at,
  pp.username as profile_display_name,
  pp.avatar_url as profile_avatar_url,
  nullif(
    concat_ws(
      ' ',
      nullif(trim(pp.country_name), ''),
      nullif(trim(pp.region_name), ''),
      nullif(trim(pp.city_name), '')
    ),
    ''
  ) as profile_region
from public_record_stats prs
join latest_public_records lpr on lpr.archive_id = prs.archive_id
join public.archives a
  on a.id = prs.archive_id
 and a.is_public is true
 and a.trashed_at is null
left join public.public_profiles pp on pp.id = a.user_id
order by public_activity_at desc nulls last, archive_id desc;

revoke all on public.admin_review_feed from public,anon,authenticated;
grant select on public.admin_review_feed to authenticated;
notify pgrst, 'reload schema';

-- Administrators cannot read private projects, private records, or their media.
-- Admin review remains limited to eligible public content.
create or replace function public.may_view_archive(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.archive_unrestricted(p_id)
    or exists (
      select 1
      from public.archives a
      where a.id = p_id
        and a.user_id = auth.uid()
    )
    or (
      coalesce(public.is_app_admin(auth.uid()), false)
      and exists (
        select 1
        from public.archives a
        where a.id = p_id
          and a.is_public is true
          and a.trashed_at is null
          and a.trash_entry_id is null
      )
    );
$$;

create or replace function public.can_access_record(p_record_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.records r
    join public.archives a
      on a.id = r.archive_id
     and a.user_id = r.user_id
    where r.id = p_record_id
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
      and (
        auth.uid() = r.user_id
        or public.is_record_effectively_public(r.id)
        or public.admin_reviewable_record(r.id)
      )
  );
$$;

drop policy if exists admin_review_archives_select on public.archives;

drop policy if exists admin_review_records_select on public.records;
drop policy if exists admin_read_records_select on public.records;
drop policy if exists review_public_records on public.records;
create policy review_public_records
  on public.records
  for select
  to authenticated
  using (public.admin_reviewable_record(id));

drop policy if exists admin_review_media_select on public.media;
drop policy if exists admin_read_media_select on public.media;
drop policy if exists review_public_media on public.media;
create policy review_public_media
  on public.media
  for select
  to authenticated
  using (
    trashed_at is null
    and trash_entry_id is null
    and public.admin_reviewable_record(record_id)
    and exists (
      select 1
      from public.records r
      where r.id = media.record_id
        and r.user_id = media.user_id
    )
  );

create or replace function public.can_read_public_record_media_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_object_name is not null
    and exists (
      select 1
      from public.media m
      join public.records r on r.id = m.record_id
      join public.archives a on a.id = r.archive_id
      where m.trashed_at is null
        and m.trash_entry_id is null
        and m.user_id = r.user_id
        and exists (
          select 1
          from storage.objects o
          where o.bucket_id = 'media'
            and o.name = p_object_name
            and o.owner_id = m.user_id::text
        )
        and a.id = r.archive_id
        and (
          public.is_record_effectively_public(r.id)
          or public.admin_reviewable_record(r.id)
        )
        and (
          coalesce(
            nullif(btrim(m.storage_path), ''),
            public.media_object_path_from_public_url(m.url)
          ) = p_object_name
          or coalesce(
            nullif(btrim(m.thumb_path), ''),
            public.media_object_path_from_public_url(m.thumb_url)
          ) = p_object_name
        )
    );
$$;

drop function if exists public.admin_can_read_record(uuid);

notify pgrst, 'reload schema';

commit;
