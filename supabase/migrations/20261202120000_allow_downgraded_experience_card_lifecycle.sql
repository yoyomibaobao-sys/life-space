-- R03(5) EXP-10 through EXP-15 and DOWN-20 through DOWN-24.
-- Active Plus and previously paid owners (downgraded Free) may manage the
-- lifecycle of their existing Experience Cards. This is separate from editing
-- card content, which remains Plus-only in R03(5).
create or replace function public.can_manage_existing_experience_card()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      public.is_user_membership_active((select auth.uid()))
      or exists (
        select 1
        from public.user_memberships m
        where m.user_id = (select auth.uid())
          and m.plan in ('basic', 'large', 'seller')
          and m.paid_until is not null
      )
      or exists (
        select 1
        from public.membership_payments mp
        where mp.user_id = (select auth.uid())
          and mp.plan in ('basic', 'large', 'seller')
          and mp.status = 'confirmed'
      )
    );
$$;

revoke all on function public.can_manage_existing_experience_card()
  from public, anon, authenticated, service_role;
grant execute on function public.can_manage_existing_experience_card()
  to authenticated, service_role;
comment on function public.can_manage_existing_experience_card() is
  'R03(5): active Plus and previously paid downgraded Free may change visibility, generate/share local MP4, and delete their existing Experience Cards; original Free cannot. Content editing remains Plus-only.';

create or replace function public.publish_experience_card(p_card_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_card public.experience_cards%rowtype;
  v_record_ids uuid[];
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'experience_card_auth_required';
  end if;

  if not public.can_manage_existing_experience_card() then
    raise exception using errcode = 'P0001', message = 'experience_card_cloud_access_required';
  end if;

  select c.* into v_card
  from public.experience_cards c
  where c.id = p_card_id
  for update;

  if not found or v_card.user_id is distinct from v_user_id then
    raise exception using errcode = 'P0001', message = 'experience_card_not_found_or_forbidden';
  end if;

  select array_agg(cr.record_id order by r.record_time, r.created_at, r.id)
  into v_record_ids
  from public.experience_card_records cr
  join public.records r on r.id = cr.record_id
  where cr.card_id = v_card.id;

  if coalesce(cardinality(v_record_ids), 0) <> v_card.source_record_count then
    raise exception using errcode = 'P0001', message = 'experience_card_source_changed';
  end if;

  perform private.validate_experience_card_selection(
    v_user_id, v_card.archive_id, v_record_ids, v_card.cover_media_id
  );

  update public.archives a
  set is_public = true
  where a.id = v_card.archive_id
    and a.user_id = v_user_id
    and a.trashed_at is null
    and a.trash_entry_id is null;

  update public.records r
  set visibility = 'public'
  where r.id = any(v_record_ids)
    and r.archive_id = v_card.archive_id
    and r.user_id = v_user_id
    and r.trashed_at is null
    and r.trash_entry_id is null;

  update public.experience_cards c
  set status = 'published', published_at = now()
  where c.id = v_card.id;

  return true;
end;
$$;
revoke all on function public.publish_experience_card(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.publish_experience_card(uuid)
  to authenticated, service_role;
comment on function public.publish_experience_card(uuid) is
  'Publishes an owned existing card for active Plus or a previously paid downgraded Free owner, after source and ownership validation.';

create or replace function public.unpublish_experience_card(p_card_id uuid)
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

  if not public.can_manage_existing_experience_card() then
    raise exception using errcode = 'P0001', message = 'experience_card_cloud_access_required';
  end if;

  update public.experience_cards c
  set status = 'draft', published_at = null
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
  'Unpublishes an owned existing card for active Plus or a previously paid downgraded Free owner. Source record visibility is unchanged.';

create or replace function public.delete_experience_card(p_card_id uuid)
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

  if not public.can_manage_existing_experience_card() then
    raise exception using errcode = 'P0001', message = 'experience_card_cloud_access_required';
  end if;

  delete from public.experience_cards c
  where c.id = p_card_id
    and c.user_id = v_user_id;

  return found;
end;
$$;
revoke all on function public.delete_experience_card(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_experience_card(uuid)
  to authenticated, service_role;
comment on function public.delete_experience_card(uuid) is
  'Deletes only an owned Experience Card shell and its relation rows for active Plus or previously paid downgraded Free; source records and media are never deleted.';

notify pgrst, 'reload schema';
