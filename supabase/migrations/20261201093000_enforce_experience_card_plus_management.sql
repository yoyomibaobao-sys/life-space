-- Expired Plus owners retain their experience cards but may only delete them.
-- All card-management writes require the same active Plus predicate used for creation.
-- This migration is stacked on the market published_at baseline migration
-- (20261201033058) in the parent PR branch and must be replayed after it.
begin;

create or replace function public.can_manage_experience_cards()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and private.has_active_plus((select auth.uid()));
$$;

revoke all on function public.can_manage_experience_cards()
  from public, anon, authenticated, service_role;
grant execute on function public.can_manage_experience_cards()
  to authenticated;

comment on function public.can_manage_experience_cards() is
  'True only for the authenticated actor while their Plus entitlement is active; existing cards remain deletable after expiry.';

CREATE OR REPLACE FUNCTION public.save_experience_card(p_card_id uuid, p_archive_id uuid, p_title text, p_record_ids uuid[], p_cover_media_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_card_id uuid := p_card_id;
  v_existing public.experience_cards%rowtype;
  v_title text := btrim(coalesce(p_title, ''));
  v_record_count integer := coalesce(cardinality(p_record_ids), 0);
  v_was_published boolean := false;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_auth_required';
  end if;

  if not private.has_active_plus(v_user_id) then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_cloud_access_required';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 120 then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_title_invalid';
  end if;

  perform private.validate_experience_card_selection(
    v_user_id,
    p_archive_id,
    p_record_ids,
    p_cover_media_id
  );

  if v_card_id is null then
    insert into public.experience_cards (
      user_id,
      archive_id,
      title,
      cover_media_id,
      status,
      source_record_count,
      published_at
    )
    values (
      v_user_id,
      p_archive_id,
      v_title,
      p_cover_media_id,
      'draft',
      v_record_count,
      null
    )
    returning id into v_card_id;
  else
    select c.*
    into v_existing
    from public.experience_cards as c
    where c.id = v_card_id
    for update;

    if not found
       or v_existing.user_id is distinct from v_user_id
       or v_existing.archive_id is distinct from p_archive_id then
      raise exception using
        errcode = 'P0001',
        message = 'experience_card_not_found_or_forbidden';
    end if;

    v_was_published := v_existing.status = 'published';

    update public.experience_cards as c
    set
      title = v_title,
      cover_media_id = p_cover_media_id,
      source_record_count = v_record_count
    where c.id = v_card_id;

    delete from public.experience_card_records as cr
    where cr.card_id = v_card_id;
  end if;

  insert into public.experience_card_records (card_id, record_id)
  select v_card_id, selected.record_id
  from unnest(p_record_ids) as selected(record_id);

  if v_was_published then
    update public.archives as a
    set is_public = true
    where a.id = p_archive_id
      and a.user_id = v_user_id
      and a.trashed_at is null
      and a.trash_entry_id is null;

    update public.records as r
    set visibility = 'public'
    where r.id = any(p_record_ids)
      and r.archive_id = p_archive_id
      and r.user_id = v_user_id
      and r.trashed_at is null
      and r.trash_entry_id is null;
  end if;

  return v_card_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_experience_card(p_card_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_card public.experience_cards%rowtype;
  v_record_ids uuid[];
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_auth_required';
  end if;
  
  if not private.has_active_plus(v_user_id) then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_cloud_access_required';
  end if;




  select c.*
  into v_card
  from public.experience_cards as c
  where c.id = p_card_id
  for update;

  if not found or v_card.user_id is distinct from v_user_id then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_not_found_or_forbidden';
  end if;

  select array_agg(cr.record_id order by r.record_time, r.created_at, r.id)
  into v_record_ids
  from public.experience_card_records as cr
  join public.records as r
    on r.id = cr.record_id
  where cr.card_id = v_card.id;

  if coalesce(cardinality(v_record_ids), 0) <> v_card.source_record_count then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_source_changed';
  end if;

  perform private.validate_experience_card_selection(
    v_user_id,
    v_card.archive_id,
    v_record_ids,
    v_card.cover_media_id
  );

  update public.archives as a
  set is_public = true
  where a.id = v_card.archive_id
    and a.user_id = v_user_id
    and a.trashed_at is null;

  update public.records as r
  set visibility = 'public'
  where r.id = any(v_record_ids)
    and r.archive_id = v_card.archive_id
    and r.user_id = v_user_id
    and r.trashed_at is null;

  update public.experience_cards as c
  set
    status = 'published',
    published_at = now()
  where c.id = v_card.id;

  return true;
end;
$function$;

create or replace function public.unpublish_experience_card(
  p_card_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    return false;
  end if;
  
  if not private.has_active_plus(v_user_id) then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_cloud_access_required';
  end if;


  update public.experience_cards as c
  set
    status = 'draft',
    published_at = null
  where c.id = p_card_id
    and c.user_id = v_user_id;

  return found;
end;
$$;

revoke all on function public.unpublish_experience_card(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.unpublish_experience_card(uuid)
  to authenticated, service_role;

comment on function public.unpublish_experience_card(uuid) is
  'Stops public access to an owned card. Source record visibility is left unchanged so pre-existing public records are never silently made private.';

CREATE OR REPLACE FUNCTION public.update_experience_card_description(p_card_id uuid, p_description text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_auth_required';
  end if;
  
  if not public.can_manage_experience_cards() then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_cloud_access_required';
  end if;




  if v_description is not null and char_length(v_description) > 500 then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_description_invalid';
  end if;

  update public.experience_cards as card
  set description = v_description
  where card.id = p_card_id
    and card.user_id = v_user_id;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_not_found_or_forbidden';
  end if;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_experience_card_playback_selection(p_card_id uuid, p_media_ids uuid[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_card public.experience_cards%rowtype;
  v_media_ids uuid[] := coalesce(p_media_ids, array[]::uuid[]);
  v_media_count integer := coalesce(cardinality(v_media_ids), 0);
  v_valid_count integer := 0;
begin
  if v_user_id is null then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_auth_required';
  end if;
  
  if not private.has_active_plus(v_user_id) then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_cloud_access_required';
  end if;




  select c.*
  into v_card
  from public.experience_cards as c
  where c.id = p_card_id
  for update;

  if not found or v_card.user_id is distinct from v_user_id then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_not_found_or_forbidden';
  end if;

  if exists (
    select 1
    from unnest(v_media_ids) as selected(media_id)
    where selected.media_id is null
  ) or (
    select count(distinct selected.media_id)::integer
    from unnest(v_media_ids) as selected(media_id)
  ) <> v_media_count then
    raise exception using
      errcode = 'P0001',
      message = 'experience_card_playback_selection_invalid';
  end if;

  if v_media_count > 0 then
    select count(*)::integer
    into v_valid_count
    from public.media as m
    where m.id = any(v_media_ids)
      and m.user_id = v_user_id
      and m.trashed_at is null
      and m.trash_entry_id is null
      and (
        coalesce(m.mime_type, '') like 'image/%'
        or lower(coalesce(m.type, '')) in ('image', 'photo')
      )
      and exists (
        select 1
        from public.experience_card_records as cr
        where cr.card_id = v_card.id
          and cr.record_id = m.record_id
      );

    if v_valid_count <> v_media_count then
      raise exception using
        errcode = 'P0001',
        message = 'experience_card_playback_selection_invalid';
    end if;
  end if;

  update public.experience_cards as c
  set playback_media_ids = v_media_ids
  where c.id = v_card.id;

  return true;
end;
$function$;

drop policy if exists experience_cards_update_description_owner_active
  on public.experience_cards;
create policy experience_cards_update_description_owner_active
on public.experience_cards
for update
to authenticated
using (
  user_id = (select auth.uid())
  and public.can_manage_experience_cards()
)
with check (
  user_id = (select auth.uid())
  and public.can_manage_experience_cards()
);

notify pgrst, 'reload schema';
commit;
