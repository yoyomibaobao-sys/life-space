-- R03修(5): visitors may browse ordinary public records and public projects.
-- Keep all visibility, trash and moderation checks. Admin-hidden records remain
-- absent for every other viewer, while their author retains the Discover entry.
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
      and coalesce(s.is_hidden, false) is false
  );
$$;

revoke all on function public.is_record_effectively_public(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_record_effectively_public(uuid)
  to anon, authenticated;

comment on function public.is_record_effectively_public(uuid) is
  'Returns true for public, non-trashed, non-moderated records regardless of visitor authentication; private and admin-hidden records remain false.';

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
    join public.record_moderation_states s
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
      and s.is_hidden is true
  );
$$;

revoke all on function public.is_record_hidden_for_current_owner(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_record_hidden_for_current_owner(uuid)
  to anon, authenticated, service_role;

comment on function public.is_record_hidden_for_current_owner(uuid) is
  'Returns true only when the authenticated caller owns the specified public record and an administrator has hidden it. It exposes no other users moderation state.';

create or replace view public.discovery_feed_view
with (security_invoker = true, security_barrier = true)
as
select
  r.id as record_id,
  r.archive_id,
  r.user_id,
  r.note,
  r.record_time,
  r.status_tag,
  r.primary_image_url,
  r.comment_count,
  r.media_count,
  a.title as archive_title,
  a.category as archive_category,
  a.species_id,
  a.species_name_snapshot,
  p.username,
  p.avatar_url,
  a.system_name,
  a.record_count as archive_record_count,
  a.view_count as archive_view_count,
  a.status as archive_status,
  a.ended_at as archive_ended_at,
  a.help_status as archive_help_status,
  a.help_opened_at as archive_help_opened_at,
  a.help_resolved_at as archive_help_resolved_at
from public.records r
join public.archives a on a.id = r.archive_id
left join public.public_profiles p on p.id = r.user_id
where public.is_record_effectively_public(r.id)
   or (
     r.user_id = (select auth.uid())
     and r.visibility = 'public'
     and a.user_id = r.user_id
     and a.is_public is true
     and r.trashed_at is null
     and r.trash_entry_id is null
     and a.trashed_at is null
     and a.trash_entry_id is null
     and public.is_record_hidden_for_current_owner(r.id)
   )
order by r.record_time desc;

create or replace view public.discovery_view
with (security_invoker = true, security_barrier = true)
as
select
  id,
  archive_id,
  note,
  record_time,
  user_id,
  archive_title,
  username,
  image_url,
  rn_archive,
  rn_user
from (
  select
    r.id,
    r.archive_id,
    r.note,
    r.record_time,
    r.user_id,
    a.title as archive_title,
    p.username,
    r.primary_image_url as image_url,
    row_number() over (
      partition by r.archive_id
      order by r.record_time desc
    ) as rn_archive,
    row_number() over (
      partition by r.user_id
      order by r.record_time desc
    ) as rn_user
  from public.records r
  join public.archives a on a.id = r.archive_id
  left join public.public_profiles p on p.id = r.user_id
  where public.is_record_effectively_public(r.id)
     or (
       r.user_id = (select auth.uid())
       and r.visibility = 'public'
       and a.user_id = r.user_id
       and a.is_public is true
       and r.trashed_at is null
       and r.trash_entry_id is null
       and a.trashed_at is null
       and a.trash_entry_id is null
       and public.is_record_hidden_for_current_owner(r.id)
     )
) ranked
where rn_archive = 1
  and rn_user <= 4;

create or replace view public.discovery_project_feed_view
with (security_invoker = true, security_barrier = true)
as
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
  where public.is_record_effectively_public(r.id)
     or (
       r.user_id = (select auth.uid())
       and r.visibility = 'public'
       and r.trashed_at is null
       and r.trash_entry_id is null
       and exists (
         select 1
         from public.archives a2
         where a2.id = r.archive_id
           and a2.user_id = r.user_id
           and a2.is_public is true
           and a2.trashed_at is null
           and a2.trash_entry_id is null
       )
       and public.is_record_hidden_for_current_owner(r.id)
     )
),
latest_public_records as (
  select distinct on (pr.archive_id)
    pr.id,
    pr.archive_id,
    pr.note,
    pr.record_time,
    pr.created_at,
    pr.primary_image_url
  from public_records pr
  order by pr.archive_id, pr.record_time desc nulls last,
    pr.created_at desc nulls last, pr.id desc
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

notify pgrst, 'reload schema';
