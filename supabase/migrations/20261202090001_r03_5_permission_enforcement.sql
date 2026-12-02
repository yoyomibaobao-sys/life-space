begin;

-- R03(5): full active-plant guidance is a registered-user right.
-- Keep the existing authenticated-only table ACLs and active species filter.
alter policy plant_care_guides_select_cloud_member on public.plant_care_guides
  using ((select auth.uid()) is not null and exists (
    select 1 from public.plant_species ps
    where ps.id=plant_care_guides.plant_id and ps.is_active=true));
alter policy plant_parameters_select_cloud_member on public.plant_parameters
  using ((select auth.uid()) is not null and exists (
    select 1 from public.plant_species ps
    where ps.id=plant_parameters.species_id and ps.is_active=true));
alter policy plant_growth_cycle_select_cloud_member on public.plant_growth_cycle
  using ((select auth.uid()) is not null and exists (
    select 1 from public.plant_species ps
    where ps.id=plant_growth_cycle.species_id and ps.is_active=true));
alter policy plant_light_cycle_select_cloud_member on public.plant_light_cycle
  using ((select auth.uid()) is not null and exists (
    select 1 from public.plant_species ps
    where ps.id=plant_light_cycle.species_id and ps.is_active=true));
alter policy plant_temperature_ranges_select_cloud_member on public.plant_temperature_ranges
  using ((select auth.uid()) is not null and exists (
    select 1 from public.plant_species ps
    where ps.id=plant_temperature_ranges.species_id and ps.is_active=true));
alter policy plant_parameter_score_guides_select_cloud_member on public.plant_parameter_score_guides
  using ((select auth.uid()) is not null);

-- R03(5) EXP-03 through EXP-09 and VID-04 through VID-08.
-- Separate paid content editing from owner visibility and deletion.
create or replace function public.can_edit_own_plus_content()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_active_plus((select auth.uid()));
$$;
revoke all on function public.can_edit_own_plus_content() from public, anon, authenticated;
grant execute on function public.can_edit_own_plus_content() to authenticated;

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



  if not public.can_edit_own_plus_content() then
    raise exception using errcode = 'P0001', message = 'experience_card_cloud_access_required';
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

alter policy experience_cards_update_description_owner_active on public.experience_cards
  using (user_id = (select auth.uid()) and (select public.can_edit_own_plus_content()))
  with check (user_id = (select auth.uid()) and (select public.can_edit_own_plus_content()));

-- Preserve existing owner RLS. Direct downgraded owner writes may only change
-- visibility, not card content. Trusted maintenance and FK actions are separate.
create or replace function private.enforce_video_card_owner_edit()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.can_edit_own_plus_content()
    and (to_jsonb(new) - 'visibility' - 'updated_at')
      is distinct from (to_jsonb(old) - 'visibility' - 'updated_at') then
    raise exception using errcode = '42501', message = 'video_card_plus_required';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_video_card_owner_edit() from public, anon, authenticated;
create trigger r03_5_video_card_owner_edit before update on public.video_cards
for each row execute function private.enforce_video_card_owner_edit();

notify pgrst, 'reload schema';

-- R03(5) PRJ-19/DOWN-19: visibility switching is an owner right,
-- including after downgrade. Retain the owner and trash checks.
create or replace function public.make_my_archive_public(p_archive_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_archive_id is null then
    return false;
  end if;

  perform 1
  from public.archives as a
  where a.id = p_archive_id
    and a.user_id = v_user_id
    and a.trashed_at is null
    and a.trash_entry_id is null
  for update;

  if not found then
    return false;
  end if;

  update public.archives as a
  set
    is_public = true,
    default_record_visibility = 'public'
  where a.id = p_archive_id
    and a.user_id = v_user_id
    and a.trashed_at is null;

  update public.records as r
  set visibility = 'public'
  where r.archive_id = p_archive_id
    and r.user_id = v_user_id
    and r.trashed_at is null;

  return true;
end;
$$;
comment on function public.make_my_archive_public(uuid) is
  'Owner-only project publication, including Free and downgraded Free; all active source records follow the project.';

notify pgrst, 'reload schema';

-- R03(5): historical Trial is an audit record, not a current entitlement.
-- Keep the helper signature and ACL; only a valid paid term confers paid rights.
create or replace function public.is_user_membership_active(p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id = p_user_id
      and m.plan in ('basic','large','seller')
      and m.paid_until > statement_timestamp()
      and (m.status = 'active' or (m.status = 'past_due' and exists (
        select 1 from public.membership_payments mp
        where mp.user_id=m.user_id and mp.plan in ('basic','large','seller')
          and mp.status='confirmed' and mp.service_started_at<=statement_timestamp()
          and mp.service_ends_at>statement_timestamp()
      )))
  );
$$;
comment on function public.is_user_membership_active(uuid) is
  'Effective paid entitlement only; historical Trial and administrator role do not grant paid rights.';
comment on function public.has_active_cloud_access() is
  'Legacy paid-access helper; ordinary Free cloud access is checked independently against current capacity.';

-- R03(5) MKT-05 through MKT-17: Free has zero market publishing quota;
-- paid members have 30. Historical trial quota is retained only in its row.
create or replace function public.get_user_market_post_limit(p_user_id uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case
      when m.plan in ('basic','large','seller')
        and public.is_user_membership_active(m.user_id) then 30
      else 0 end
    from public.user_memberships m
    where m.user_id = p_user_id
  ),0)::integer;
$$;

comment on function public.get_user_market_post_limit(uuid) is
  'R03(5): Free including legacy Trial and downgraded Free 0; valid paid membership 30.';

-- Preserve the membership row lock that serializes concurrent activations.
-- Effective entitlement, rather than a historic quota, governs all writes.
create or replace function private.enforce_market_activation_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_limit integer;
  v_active_count integer;
begin
  if new.status <> 'active' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'active'
    and old.user_id = new.user_id then return new; end if;
  perform 1 from public.user_memberships m
    where m.user_id=new.user_id for update;
  if not found then
    raise exception using errcode='P0001', message='membership_inactive';
  end if;
  v_limit := public.get_user_market_post_limit(new.user_id);
  if coalesce(v_limit,0)<=0 then
    raise exception using errcode='P0001', message='membership_inactive';
  end if;
  select count(*)::integer into v_active_count from public.market_posts mp
    where mp.user_id=new.user_id and mp.status='active'
      and mp.id is distinct from new.id;
  if v_active_count >= v_limit then
    raise exception using errcode='P0001', message='market_post_limit_reached';
  end if;
  return new;
end;
$$;

create or replace function public.can_user_create_market_post(p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.get_user_market_post_limit(p_user_id) > 0
    and public.get_user_active_market_post_count(p_user_id)
      < public.get_user_market_post_limit(p_user_id);
$$;

-- Keep the existing concurrency/activation and ownership controls in place.
alter policy market_posts_update_own on public.market_posts
  using (user_id = (select auth.uid())
    and public.get_user_market_post_limit((select auth.uid())) > 0)
  with check (user_id = (select auth.uid())
    and public.get_user_market_post_limit((select auth.uid())) > 0);

alter policy market_media_insert_own_post on public.market_media
  with check (user_id = (select auth.uid())
    and public.get_user_market_post_limit((select auth.uid())) > 0
    and exists (select 1 from public.market_posts mp
      where mp.id = market_media.market_post_id
        and mp.user_id = (select auth.uid())));

alter policy market_media_update_own_post on public.market_media
  using (user_id = (select auth.uid())
    and public.get_user_market_post_limit((select auth.uid())) > 0
    and exists (select 1 from public.market_posts mp
      where mp.id = market_media.market_post_id
        and mp.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid())
    and public.get_user_market_post_limit((select auth.uid())) > 0
    and exists (select 1 from public.market_posts mp
      where mp.id = market_media.market_post_id
        and mp.user_id = (select auth.uid())));

create or replace function public.end_my_market_post(p_market_post_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_market_post_id is null
    or public.get_user_market_post_limit(v_user_id) <= 0 then
    return false;
  end if;
  update public.market_posts mp set status = 'ended'
  where mp.id = p_market_post_id and mp.user_id = v_user_id;
  return found;
end;
$$;
comment on function public.end_my_market_post(uuid) is
  'Owner-only manual ending with current market publishing entitlement; downgrade automation is separate.';

notify pgrst, 'reload schema';

-- R03(5) CAP-05: retire new 30MB/90-day claims; retain existing ledger readback.
create or replace function public.get_my_cloud_trial_offer()
returns table (
  eligible boolean,
  claimed boolean,
  can_claim boolean,
  reason text,
  claimed_at timestamptz,
  trial_ends_at timestamptz,
  cleanup_due_at timestamptz,
  storage_limit_bytes bigint,
  duration_days integer,
  handling_period_days integer,
  lifecycle_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_user public.users%rowtype;
  v_claim private.cloud_trial_claims%rowtype;
  v_settings private.cloud_trial_settings%rowtype;
  v_email_confirmed_at timestamptz;
  v_claimed boolean := false;
  v_has_paid_history boolean := false;
  v_can_claim boolean := false;
  v_reason text := 'unavailable';
  v_status text := 'unavailable';
  v_storage_bytes bigint := 0;
  v_unrealized_bytes bigint := 0;
begin
  select *
  into v_settings
  from private.cloud_trial_settings as s
  where s.singleton;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'cloud_trial_settings_missing';
  end if;

  if v_user_id is null then
    return query
    select
      false,
      false,
      false,
      'not_authenticated'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  select *
  into v_user
  from public.users as u
  where u.id = v_user_id;

  select au.email_confirmed_at
  into v_email_confirmed_at
  from auth.users as au
  where au.id = v_user_id;

  select *
  into v_claim
  from private.cloud_trial_claims as c
  where c.user_id = v_user_id;
  v_claimed := found;

  select exists (
    select 1
    from public.membership_payments as mp
    where mp.user_id = v_user_id
      and mp.status = 'confirmed'
  )
  into v_has_paid_history;

  if v_user.id is null then
    v_reason := 'account_not_ready';
  elsif v_user.is_internal_test then
    v_reason := 'internal_test_account';
  elsif v_user.status is distinct from 'active' then
    v_reason := 'account_inactive';
  elsif v_claimed then
    if v_claim.converted_to_paid_at is not null or v_has_paid_history then
      v_reason := 'converted_to_paid';
      v_status := 'converted_to_paid';
    elsif v_claim.cleanup_completed_at is not null then
      v_reason := 'cleanup_completed';
      v_status := 'cleanup_completed';
    elsif v_claim.cleanup_started_at is not null then
      v_reason := 'cleanup_in_progress';
      v_status := 'cleanup_in_progress';
    elsif v_claim.trial_ends_at > now() then
      v_reason := 'already_claimed';
      v_status := 'active';
    elsif v_claim.cleanup_due_at > now() then
      v_reason := 'handling_period';
      v_status := 'handling_period';
    else
      v_reason := 'cleanup_due';
      v_status := 'cleanup_due';
    end if;
  elsif v_email_confirmed_at is null then
    v_reason := 'email_not_confirmed';
  elsif v_has_paid_history then
    v_reason := 'paid_membership_history';
  elsif public.is_user_membership_active(v_user_id) then
    v_reason := 'membership_active';
  else
    v_reason := 'claims_disabled';
  end if;

  return query
  select
    (
      v_claimed
    ),
    v_claimed,
    v_can_claim,
    v_reason,
    case when v_claimed then v_claim.claimed_at else null end,
    case when v_claimed then v_claim.trial_ends_at else null end,
    case when v_claimed then v_claim.cleanup_due_at else null end,
    v_settings.storage_limit_bytes,
    v_settings.trial_duration_days,
    v_settings.handling_period_days,
    v_status;
end;
$$;

create or replace function public.claim_my_cloud_trial()
returns table (
  ok boolean,
  already_claimed boolean,
  reason text,
  claimed_at timestamptz,
  trial_ends_at timestamptz,
  cleanup_due_at timestamptz,
  storage_limit_bytes bigint,
  duration_days integer,
  handling_period_days integer,
  lifecycle_status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_user public.users%rowtype;
  v_claim private.cloud_trial_claims%rowtype;
  v_settings private.cloud_trial_settings%rowtype;
  v_email_confirmed_at timestamptz;
  v_claimed_at timestamptz := now();
  v_trial_ends_at timestamptz;
  v_cleanup_due_at timestamptz;
  v_storage_bytes bigint := 0;
  v_unrealized_bytes bigint := 0;
begin
  if v_user_id is null then
    return query
    select
      false,
      false,
      'not_authenticated'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      30000000::bigint,
      90,
      90,
      'unavailable'::text;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'membership-payment:' || v_user_id::text,
      0
    )
  );

  select *
  into v_settings
  from private.cloud_trial_settings as s
  where s.singleton
  for update;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'cloud_trial_settings_missing';
  end if;

  select *
  into v_claim
  from private.cloud_trial_claims as c
  where c.user_id = v_user_id
  for update;

  if found then
    return query
    select
      true,
      true,
      'already_claimed'::text,
      v_claim.claimed_at,
      v_claim.trial_ends_at,
      v_claim.cleanup_due_at,
      v_claim.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      case
        when v_claim.converted_to_paid_at is not null then 'converted_to_paid'
        when v_claim.cleanup_completed_at is not null then 'cleanup_completed'
        when v_claim.cleanup_started_at is not null then 'cleanup_in_progress'
        when v_claim.trial_ends_at > now() then 'active'
        when v_claim.cleanup_due_at > now() then 'handling_period'
        else 'cleanup_due'
      end;
    return;
  end if;

  select *
  into v_user
  from public.users as u
  where u.id = v_user_id
  for update;

  if not found or v_user.is_internal_test then
    return query
    select
      false,
      false,
      case
        when v_user.id is null then 'account_not_ready'
        else 'internal_test_account'
      end,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  if v_user.status is distinct from 'active' then
    return query
    select
      false,
      false,
      'account_inactive'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  select au.email_confirmed_at
  into v_email_confirmed_at
  from auth.users as au
  where au.id = v_user_id;

  if v_email_confirmed_at is null then
    return query
    select
      false,
      false,
      'email_not_confirmed'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  if exists (
    select 1
    from public.membership_payments as mp
    where mp.user_id = v_user_id
      and mp.status = 'confirmed'
  ) then
    return query
    select
      false,
      false,
      'paid_membership_history'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  if public.is_user_membership_active(v_user_id) then
    return query
    select
      false,
      false,
      'membership_active'::text,
      null::timestamptz,
      null::timestamptz,
      null::timestamptz,
      v_settings.storage_limit_bytes,
      v_settings.trial_duration_days,
      v_settings.handling_period_days,
      'unavailable'::text;
    return;
  end if;

  -- New claims are retired irrespective of the historical settings flag.
  return query select false, false, 'claims_disabled'::text,
    null::timestamptz, null::timestamptz, null::timestamptz,
    v_settings.storage_limit_bytes, v_settings.trial_duration_days,
    v_settings.handling_period_days, 'unavailable'::text;
end;
$$;
update private.cloud_trial_settings
set claims_enabled = false
where singleton and claims_enabled;
comment on function public.claim_my_cloud_trial() is
  'Retired new claim entry point; historical claim readback retained without changing original dates or quota.';
notify pgrst, 'reload schema';

-- R03(5) PRJ-12 through PRJ-24 / DOWN-10 through DOWN-27.
-- Distinguish original Free from a previously paid user. Paid history is
-- authoritative even if a renewal/refund changed the current membership row.
create or replace function public.can_edit_own_cloud_record()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (
        public.is_user_membership_active(p.id)
        or not (
          exists (select 1 from public.user_memberships m
            where m.user_id = p.id and m.plan in ('basic','large','seller')
              and m.paid_until is not null)
          or exists (select 1 from public.membership_payments mp
            where mp.user_id = p.id and mp.plan in ('basic','large','seller')
              and mp.status = 'confirmed')
        )
        or coalesce(p.storage_used,0) <= 30000000
      )
  );
$$;
revoke all on function public.can_edit_own_cloud_record() from public, anon, authenticated;
grant execute on function public.can_edit_own_cloud_record() to authenticated;

-- Ordinary registered users have long-term 30 MB, irrespective of any
-- legacy Trial date or historical capacity. Do not rewrite membership rows.
create or replace function public.get_user_storage_limit_bytes(p_user_id uuid)
returns bigint language sql stable security definer set search_path = ''
as $$
  select case
    when not exists (select 1 from auth.users u where u.id = p_user_id)
      and not exists (select 1 from public.users u where u.id = p_user_id) then 0
    when public.is_user_membership_active(p_user_id) and exists (
      select 1 from public.user_memberships m where m.user_id = p_user_id
        and m.plan in ('basic','large','seller')
    ) then 1000000000
    else 30000000 end::bigint;
$$;

alter policy archives_insert_own on public.archives with check (
  user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null
  and (select public.can_add_own_cloud_content())
  and help_status = 'none'
);
alter policy records_insert_own_active_archive on public.records with check (
  user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null
  and (select public.can_add_own_cloud_content())
  and exists (select 1 from public.archives a where a.id = records.archive_id
    and a.user_id = (select auth.uid()) and a.trashed_at is null
    and a.trash_entry_id is null
    and (a.is_public or records.visibility = 'private'))
);

-- Owner checks are retained for both old and new row. Column-specific
-- downgrade exceptions are enforced by the trigger rather than opening
-- content edits merely to allow visibility switching.
alter policy archives_update_own on public.archives
  using (user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null)
  with check (user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null);
alter policy records_update_own_archive on public.records
  using (user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null
    and exists (select 1 from public.archives a where a.id = records.archive_id
      and a.user_id = (select auth.uid()) and a.trashed_at is null and a.trash_entry_id is null))
  with check (user_id = (select auth.uid()) and trashed_at is null and trash_entry_id is null
    and exists (select 1 from public.archives a where a.id = records.archive_id
      and a.user_id = (select auth.uid()) and a.trashed_at is null and a.trash_entry_id is null
      and (a.is_public or records.visibility = 'private')));

create or replace function private.enforce_r03_cloud_owner_edit()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  -- Internal trigger-driven counters and narrowly-scoped owner/admin RPCs
  -- keep their existing authorization and must not be mistaken for user DML.
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'records' then
    if new.status_tag is distinct from old.status_tag
      and not public.can_add_own_cloud_content() then
      raise exception using errcode = '42501', message = 'cloud_capacity_exceeded';
    end if;
    if not public.can_edit_own_cloud_record()
      and (to_jsonb(new) - 'visibility' - 'updated_at')
        is distinct from (to_jsonb(old) - 'visibility' - 'updated_at') then
      raise exception using errcode = '42501', message = 'cloud_downgrade_read_only';
    end if;
  elsif tg_table_name = 'archives' then
    if not public.can_edit_own_cloud_record()
      and (to_jsonb(new) - 'is_public' - 'default_record_visibility' - 'updated_at')
        is distinct from (to_jsonb(old) - 'is_public' - 'default_record_visibility' - 'updated_at') then
      raise exception using errcode = '42501', message = 'cloud_downgrade_read_only';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_r03_cloud_owner_edit() from public, anon, authenticated;
create trigger r03_5_records_owner_edit before update on public.records
for each row execute function private.enforce_r03_cloud_owner_edit();
create trigger r03_5_archives_owner_edit before update on public.archives
for each row execute function private.enforce_r03_cloud_owner_edit();

alter policy record_locations_insert_own on public.record_locations with check (
  user_id = (select auth.uid()) and (select public.can_edit_own_cloud_record())
  and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = record_locations.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null)
);
alter policy record_locations_update_own on public.record_locations
  using (user_id = (select auth.uid()) and (select public.can_edit_own_cloud_record()))
  with check (user_id = (select auth.uid()) and (select public.can_edit_own_cloud_record())
    and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
      where r.id = record_locations.record_id and r.user_id = (select auth.uid())
        and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null)
  );

create or replace function public.save_record_details(p_record_id uuid, p_note text, p_record_time timestamptz, p_location jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.can_edit_own_cloud_record() then raise exception 'Cloud record is read-only' using errcode = '42501'; end if;
  if p_record_time is null then raise exception 'Record time required'; end if;
  update public.records set note = p_note, record_time = p_record_time
    where id = p_record_id and user_id = (select auth.uid());
  if not found then raise exception 'Record not found or not editable' using errcode = '42501'; end if;
  perform public.set_record_location(p_record_id, p_location);
end;
$$;

notify pgrst, 'reload schema';
create or replace function public.set_record_location(p_record_id uuid, p_location jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null or not exists (
    select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = p_record_id and r.user_id = (select auth.uid()) and a.user_id = (select auth.uid())
      and r.trashed_at is null and a.trashed_at is null
  ) then raise exception 'Record not found or not owned' using errcode = '42501'; end if;
  if not public.can_edit_own_cloud_record() then raise exception 'Cloud record is read-only' using errcode = '42501'; end if;
  if p_location is null or p_location = 'null'::jsonb then
    delete from public.record_locations where record_id = p_record_id;
    return;
  end if;
  if jsonb_typeof(p_location) <> 'object' then raise exception 'Invalid location'; end if;
  insert into public.record_locations(record_id, user_id, label, latitude, longitude, source)
    values (p_record_id, (select auth.uid()), coalesce(p_location->>'label', ''),
      (p_location->>'latitude')::double precision, (p_location->>'longitude')::double precision,
      coalesce(p_location->>'source', 'manual'))
  on conflict (record_id) do update set label = excluded.label, latitude = excluded.latitude,
    longitude = excluded.longitude, source = excluded.source;
end;
$$;
notify pgrst, 'reload schema';

-- R03(5) MKT-21/22/23/24/25/26/29/30 and DOWN-08/09/29/30.
-- End only publication state, never delete data or media. Payment and quota
-- activation use the same owner advisory lock, preserving the renewal order.
create or replace function private.end_market_posts_after_membership_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := old.user_id;
  v_was_paid boolean := old.plan in ('basic','large','seller');
begin
  if not v_was_paid then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  -- A renewal before expiry is continuous. A renewal after expiry must not
  -- revive old publications even when the scheduled sweep has not yet run.
  if not public.is_user_membership_active(v_user_id)
    or old.paid_until <= statement_timestamp()
    or old.status in ('expired','canceled') then
    if not pg_catalog.pg_try_advisory_xact_lock(
      pg_catalog.hashtextextended('membership-payment:' || v_user_id::text,0)) then
      raise exception using errcode = '55P03', message = 'membership_update_in_progress_retry';
    end if;
    update public.market_posts mp set status = 'ended'
    where mp.user_id = v_user_id and mp.status = 'active';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function private.end_market_posts_after_membership_change() from public, anon, authenticated;
create trigger r03_5_market_membership_transition
after update of plan,status,paid_until or delete on public.user_memberships
for each row execute function private.end_market_posts_after_membership_change();

-- A natural time expiry does not itself update a row. The existing authenticated
-- maintenance endpoint invokes this service-only, bounded, idempotent sweep.
-- Historical active listings of users with zero publishing entitlement are
-- ended (never removed), including any historical Trial publications.
create or replace function public.process_market_membership_downgrades(p_limit integer default 25)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid;
  v_rows integer;
  v_ended integer := 0;
begin
  for v_user_id in
    select distinct mp.user_id from public.market_posts mp
    where mp.status = 'active' and public.get_user_market_post_limit(mp.user_id) <= 0
    order by mp.user_id
    limit greatest(1,least(coalesce(p_limit,25),100))
  loop
    if not pg_catalog.pg_try_advisory_xact_lock(
      pg_catalog.hashtextextended('membership-payment:' || v_user_id::text,0)) then
      continue;
    end if;
    if public.get_user_market_post_limit(v_user_id) > 0 then continue; end if;
    update public.market_posts mp set status = 'ended'
    where mp.user_id = v_user_id and mp.status = 'active';
    get diagnostics v_rows = row_count;
    v_ended := v_ended + v_rows;
  end loop;
  return v_ended;
end;
$$;
revoke all on function public.process_market_membership_downgrades(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.process_market_membership_downgrades(integer) to service_role;

notify pgrst, 'reload schema';

-- R03(5) CAP-06/15 and PRJ-15 through PRJ-17. Keep reservation IDs,
-- target ownership, trash isolation, byte accounting and concurrency locks.
alter policy media_insert_own_active_record on public.media with check (
  user_id = (select auth.uid()) and upload_reservation_id is not null
  and trashed_at is null and trash_entry_id is null
  and (select public.can_add_own_cloud_content())
  and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = media.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid()) and r.trashed_at is null and r.trash_entry_id is null
      and a.trashed_at is null and a.trash_entry_id is null)
);
alter policy media_update_own on public.media
  using (user_id = (select auth.uid()) and trashed_at is null
    and (select public.can_edit_own_cloud_record())
    and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
      where r.id = media.record_id and r.user_id = (select auth.uid())
        and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null))
  with check (user_id = (select auth.uid()) and upload_reservation_id is not null
    and trashed_at is null and trash_entry_id is null
    and (select public.can_add_own_cloud_content())
    and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
      where r.id = media.record_id and r.user_id = (select auth.uid())
        and a.user_id = (select auth.uid()) and r.trashed_at is null and r.trash_entry_id is null
        and a.trashed_at is null and a.trash_entry_id is null));

-- Record tags follow the existing record edit entitlement.
alter policy record_tags_insert_own_record on public.record_tags with check (
  (select public.can_edit_own_cloud_record())
  and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null)
);
alter policy record_tags_update_own_record on public.record_tags
  using ((select public.can_edit_own_cloud_record())
    and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
      where r.id = record_tags.record_id and r.user_id = (select auth.uid())
        and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null))
  with check ((select public.can_edit_own_cloud_record())
    and exists (select 1 from public.records r join public.archives a on a.id = r.archive_id
      where r.id = record_tags.record_id and r.user_id = (select auth.uid())
        and a.user_id = (select auth.uid()) and r.trashed_at is null and a.trashed_at is null));

create or replace function public.reserve_storage_upload(
  p_reservation_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_target_parent_id uuid,
  p_storage_path text,
  p_storage_bytes bigint,
  p_thumb_path text default null,
  p_thumb_bytes bigint default 0
)
returns table (
  ok boolean,
  reservation_id uuid,
  status text,
  reserved_bytes bigint,
  actual_bytes bigint,
  storage_used bigint,
  storage_limit_bytes bigint,
  remaining_bytes bigint,
  message text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_target_type text := nullif(btrim(p_target_type), '');
  v_storage_path text := nullif(btrim(p_storage_path), '');
  v_thumb_path text := nullif(btrim(p_thumb_path), '');
  v_storage_bytes bigint := coalesce(p_storage_bytes, 0);
  v_thumb_bytes bigint := coalesce(p_thumb_bytes, 0);
  v_reserved_bytes bigint := v_storage_bytes + v_thumb_bytes;
  v_user_capacity_reserved_bytes bigint := v_storage_bytes;
  v_reservation public.storage_upload_reservations%rowtype;
  v_used bigint := 0;
  v_limit bigint := 0;
  v_accepting boolean := false;
begin
  if v_user_id is null then
    return query select false, null::uuid, null::text, 0::bigint, null::bigint,
      0::bigint, 0::bigint, 0::bigint, 'not_authenticated'::text;
    return;
  end if;

  v_limit := coalesce(public.get_user_storage_limit_bytes(v_user_id), 0);

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('storage-upload-owner:' || v_user_id::text, 0)
  );

  select r.*
  into v_reservation
  from public.storage_upload_reservations r
  where r.id = p_reservation_id
  for update;

  select coalesce(p.storage_used, 0)
  into v_used
  from public.profiles p
  where p.id = v_user_id
  for update;

  if v_reservation.id is not null then
    if v_reservation.owner_user_id is distinct from v_user_id
       or v_reservation.target_type is distinct from v_target_type
       or v_reservation.target_id is distinct from p_target_id
       or v_reservation.target_parent_id is distinct from p_target_parent_id
       or v_reservation.reserved_bytes is distinct from v_reserved_bytes
       or not exists (
         select 1
         from public.storage_upload_reservation_paths rp
         where rp.reservation_id = v_reservation.id
           and rp.owner_user_id = v_user_id
           and rp.path_kind = 'main'
           and rp.object_path = v_storage_path
           and rp.reserved_bytes = v_storage_bytes
       )
       or (
         v_thumb_path is null
         and exists (
           select 1 from public.storage_upload_reservation_paths rp
           where rp.reservation_id = v_reservation.id and rp.path_kind = 'thumb'
         )
       )
       or (
         v_thumb_path is not null
         and not exists (
           select 1
           from public.storage_upload_reservation_paths rp
           where rp.reservation_id = v_reservation.id
             and rp.owner_user_id = v_user_id
             and rp.path_kind = 'thumb'
             and rp.object_path = v_thumb_path
             and rp.reserved_bytes = v_thumb_bytes
         )
       ) then
      return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
        coalesce(v_used, 0), v_limit, greatest(v_limit - coalesce(v_used, 0), 0),
        'reservation_conflict'::text;
      return;
    end if;

    if v_reservation.status = 'reserved' then
      return query select true, v_reservation.id, v_reservation.status,
        v_reservation.reserved_bytes, null::bigint, coalesce(v_used, 0), v_limit,
        greatest(v_limit - coalesce(v_used, 0), 0), 'already_reserved'::text;
    elsif v_reservation.status = 'settled' then
      return query select true, v_reservation.id, v_reservation.status,
        v_reservation.reserved_bytes, v_reservation.actual_bytes,
        coalesce(v_used, 0), v_limit,
        greatest(v_limit - coalesce(v_used, 0), 0), 'already_settled'::text;
    else
      return query select false, v_reservation.id, v_reservation.status,
        v_reservation.reserved_bytes, null::bigint, coalesce(v_used, 0), v_limit,
        greatest(v_limit - coalesce(v_used, 0), 0), 'already_cancelled'::text;
    end if;
    return;
  end if;

  select c.accepting_new_reservations
  into v_accepting
  from public.storage_upload_control c
  where c.singleton;

  if not coalesce(v_accepting, false) then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      coalesce(v_used, 0), v_limit, greatest(v_limit - coalesce(v_used, 0), 0),
      'upload_maintenance'::text;
    return;
  end if;

  if p_reservation_id is null
     or v_target_type not in ('media', 'market_cover', 'market_media')
     or p_target_id is null
     or v_storage_path is null
     or v_storage_bytes <= 0
     or v_reserved_bytes <= 0
     or left(v_storage_path, 1) = '/'
     or v_storage_path ~* '^https?://'
     or split_part(v_storage_path, '/', 1) <> v_user_id::text
     or not public.private_storage_upload_target_path_is_valid(
       v_user_id, v_target_type, p_target_id, p_target_parent_id, v_storage_path
     )
     or (
       (v_thumb_path is null and v_thumb_bytes <> 0)
       or (v_thumb_path is not null and v_thumb_bytes <= 0)
     )
     or (
       v_thumb_path is not null
       and (
         left(v_thumb_path, 1) = '/'
         or v_thumb_path ~* '^https?://'
         or split_part(v_thumb_path, '/', 1) <> v_user_id::text
         or v_thumb_path = v_storage_path
         or not public.private_storage_upload_target_path_is_valid(
           v_user_id, v_target_type, p_target_id, p_target_parent_id, v_thumb_path
         )
       )
     ) then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      coalesce(v_used, 0), v_limit, greatest(v_limit - coalesce(v_used, 0), 0),
      'invalid_reservation'::text;
    return;
  end if;

  if not public.private_validate_storage_upload_target(
    v_user_id, v_target_type, p_target_id, p_target_parent_id
  ) then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      coalesce(v_used, 0), v_limit, greatest(v_limit - coalesce(v_used, 0), 0),
      'target_not_found_or_forbidden'::text;
    return;
  end if;

  if v_limit <= 0 or
     (v_target_type in ('market_cover','market_media')
       and public.get_user_market_post_limit(v_user_id) <= 0) then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      coalesce(v_used, 0), v_limit, greatest(v_limit - coalesce(v_used, 0), 0),
      'membership_inactive'::text;
    return;
  end if;

  if v_used + v_user_capacity_reserved_bytes > v_limit then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      v_used, v_limit, greatest(v_limit - v_used, 0), 'storage_limit_exceeded'::text;
    return;
  end if;

  if exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'media'
      and o.name = any(array_remove(array[v_storage_path, v_thumb_path], null::text))
  ) or exists (
    select 1
    from public.get_referenced_storage_paths(
      'media', array_remove(array[v_storage_path, v_thumb_path], null::text)
    )
  ) then
    return query select false, null::uuid, null::text, v_reserved_bytes, null::bigint,
      v_used, v_limit, greatest(v_limit - v_used, 0), 'storage_path_in_use'::text;
    return;
  end if;

  insert into public.storage_upload_reservations (
    id, owner_user_id, reserved_bytes, target_type, target_id, target_parent_id
  ) values (
    p_reservation_id, v_user_id, v_reserved_bytes,
    v_target_type, p_target_id, p_target_parent_id
  );

  insert into public.storage_upload_reservation_paths (
    reservation_id, owner_user_id, object_path, path_kind, reserved_bytes
  ) values (
    p_reservation_id, v_user_id, v_storage_path, 'main', v_storage_bytes
  );

  if v_thumb_path is not null then
    insert into public.storage_upload_reservation_paths (
      reservation_id, owner_user_id, object_path, path_kind, reserved_bytes
    ) values (
      p_reservation_id, v_user_id, v_thumb_path, 'thumb', v_thumb_bytes
    );
  end if;

  update public.profiles p
  set
    storage_used = v_used + v_user_capacity_reserved_bytes,
    storage_limit = v_limit,
    updated_at = now()
  where p.id = v_user_id
  returning p.storage_used into v_used;

  return query select true, p_reservation_id, 'reserved'::text,
    v_reserved_bytes, null::bigint, v_used, v_limit,
    greatest(v_limit - v_used, 0), 'reserved'::text;
end;
$$;

create or replace function public.set_market_post_cover(
  p_market_post_id uuid,
  p_cover_path text,
  p_cover_thumb_path text,
  p_upload_reservation_id uuid
)
returns table (ok boolean, job_id uuid, error_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_post public.market_posts%rowtype;
  v_old_path text;
  v_old_thumb_path text;
  v_old_reservation_id uuid;
  v_job_id uuid;
  v_source_id uuid;
begin
  if v_user_id is null then
    return query select false, null::uuid, 'not_authenticated'::text;
    return;
  end if;

  if public.get_user_market_post_limit(v_user_id) <= 0 then
    return query select false, null::uuid, 'membership_inactive'::text;
    return;
  end if;

  select mp.* into v_post
  from public.market_posts mp
  where mp.id = p_market_post_id
  for update;

  if not found or v_post.user_id is distinct from v_user_id then
    return query select false, null::uuid, 'not_found_or_forbidden'::text;
    return;
  end if;

  if p_cover_path is null then
    if p_cover_thumb_path is not null or p_upload_reservation_id is not null then
      return query select false, null::uuid, 'invalid_cover'::text;
      return;
    end if;
  elsif p_upload_reservation_id is not null then
    if not exists (
      select 1
      from public.storage_upload_reservations r
      join public.storage_upload_reservation_paths rp
        on rp.reservation_id = r.id and rp.path_kind = 'main'
      where r.id = p_upload_reservation_id
        and r.owner_user_id = v_user_id
        and r.target_type = 'market_cover'
        and r.target_id = p_market_post_id
        and r.target_parent_id is null
        and r.status in ('reserved', 'settled')
        and rp.object_path = p_cover_path
    ) then
      return query select false, null::uuid, 'reservation_not_found_or_forbidden'::text;
      return;
    end if;
  elsif not exists (
    select 1
    from public.market_media mm
    where mm.market_post_id = p_market_post_id
      and mm.user_id = v_user_id
      and mm.path = p_cover_path
      and coalesce(mm.thumb_path, '') = coalesce(p_cover_thumb_path, '')
  ) then
    return query select false, null::uuid, 'cover_source_not_allowed'::text;
    return;
  end if;

  v_old_path := v_post.cover_image_path;
  v_old_thumb_path := v_post.cover_thumb_path;
  v_old_reservation_id := v_post.cover_upload_reservation_id;

  -- Link the old paths while their main/thumbnail roles are still present in
  -- market_posts. The queue trigger persists that role before the row changes.
  if v_old_path is not null
     and v_old_path is distinct from p_cover_path
     and not exists (
       select 1 from public.market_media mm
       where mm.path = v_old_path
     )
     and (
       v_old_reservation_id is not null
       or v_old_path like v_user_id::text || '/market/%'
     ) then
    v_source_id := coalesce(v_old_reservation_id, gen_random_uuid());
    insert into public.storage_deletion_jobs (
      owner_user_id, source_type, source_id, status
    ) values (
      v_user_id, 'market_cover', v_source_id, 'pending'
    )
    on conflict (source_type, source_id) do update
      set updated_at = now()
    returning id into v_job_id;

    perform public.private_link_market_storage_path(
      v_job_id, v_old_path, v_old_reservation_id
    );
    if v_old_thumb_path is not null then
      perform public.private_link_market_storage_path(
        v_job_id, v_old_thumb_path, v_old_reservation_id
      );
    end if;
  end if;

  perform set_config('app.market_cover_rpc', 'allowed', true);
  update public.market_posts mp
  set
    cover_image_url = null,
    cover_image_path = p_cover_path,
    cover_thumb_url = null,
    cover_thumb_path = p_cover_thumb_path,
    cover_upload_reservation_id = p_upload_reservation_id
  where mp.id = p_market_post_id;

  if v_job_id is not null then
    perform public.refresh_storage_deletion_job_status(v_job_id);
  end if;

  return query select true, v_job_id, null::text;
end;
$$;
notify pgrst, 'reload schema';

-- R03(5) CAP-01 through CAP-05: return the same effective entitlement from
-- the account RPC and profile cache. Legacy membership dates are unchanged.
create or replace function public.get_my_membership()
returns table (
  user_id uuid, plan text, status text, trial_started_at timestamptz,
  trial_ends_at timestamptz, paid_until timestamptz, storage_limit_bytes bigint,
  base_market_post_limit integer, active_market_post_count integer,
  market_post_limit integer, can_create_content boolean, can_create_market_post boolean
)
language sql stable security definer set search_path = ''
as $$
  select u.id, case when m.plan in ('basic','large','seller')
      then m.plan else 'free' end::text,
    case
      when m.user_id is null or m.plan not in ('basic','large','seller')
        then 'active'
      when m.plan in ('basic','large','seller') and public.is_user_membership_active(u.id)
        then case when m.status='past_due' then 'past_due' else 'active' end
      when m.status='canceled' then 'canceled'
      else 'expired'
    end::text,
    null::timestamptz, null::timestamptz,
    case when m.plan in ('basic','large','seller') then m.paid_until else null end,
    public.get_user_storage_limit_bytes(u.id),
    public.get_user_market_post_limit(u.id),
    public.get_user_active_market_post_count(u.id),
    public.get_user_market_post_limit(u.id),
    (p.id is not null and public.get_user_storage_limit_bytes(u.id) > 0
      and coalesce(p.storage_used,0) <= public.get_user_storage_limit_bytes(u.id)),
    public.can_user_create_market_post(u.id)
  from public.users u
  left join public.user_memberships m on m.user_id=u.id
  left join public.profiles p on p.id=u.id
  where u.id=(select auth.uid());
$$;

create or replace function private.enforce_basic_cloud_plan()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_now timestamptz := statement_timestamp();
begin
  if new.plan = 'basic' then
    if new.paid_until > v_now and
      (new.status='active' or (new.status='past_due' and exists(
        select 1 from public.membership_payments mp
        where mp.user_id=new.user_id and mp.plan in ('basic','large','seller')
          and mp.status='confirmed' and mp.service_started_at<=v_now
          and mp.service_ends_at>v_now))) then
      new.storage_limit_bytes := 1000000000;
      new.base_market_post_limit := 30;
    else
      new.storage_limit_bytes := 30000000;
      new.base_market_post_limit := 0;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_enforce_basic_cloud_plan on public.user_memberships;
create trigger trg_enforce_basic_cloud_plan
before insert or update of plan,status,paid_until,storage_limit_bytes,base_market_post_limit
on public.user_memberships for each row execute function private.enforce_basic_cloud_plan();

create or replace function private.enforce_profile_storage_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.storage_limit := public.get_user_storage_limit_bytes(new.id);
  return new;
end;
$$;
revoke all on function private.enforce_profile_storage_limit() from public, anon, authenticated;
drop trigger if exists trg_enforce_profile_storage_limit on public.profiles;
create trigger trg_enforce_profile_storage_limit
before insert or update of storage_limit on public.profiles
for each row execute function private.enforce_profile_storage_limit();

create or replace function private.sync_membership_profile_storage()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid;
begin
  if tg_op='DELETE' then v_user_id:=old.user_id; else v_user_id:=new.user_id; end if;
  update public.profiles p set storage_limit=public.get_user_storage_limit_bytes(v_user_id)
    where p.id=v_user_id and p.storage_limit is distinct from public.get_user_storage_limit_bytes(v_user_id);
  if tg_op='DELETE' then return old; else return new; end if;
end;
$$;

create or replace function private.sync_new_free_profile_storage()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles p set storage_limit=public.get_user_storage_limit_bytes(new.id)
  where p.id=new.id and p.storage_limit is distinct from public.get_user_storage_limit_bytes(new.id);
  return new;
end;
$$;
revoke all on function private.sync_new_free_profile_storage() from public, anon, authenticated;
create trigger r03_5_sync_new_free_profile_storage after insert on public.users
for each row execute function private.sync_new_free_profile_storage();

-- Cache only: never modify storage_used, historical membership or media.
update public.profiles p set storage_limit=public.get_user_storage_limit_bytes(p.id)
where p.storage_limit is distinct from public.get_user_storage_limit_bytes(p.id);

notify pgrst, 'reload schema';

-- R03(5) EXP-08/09: persistent playback selection is a card content edit.
-- Local MP4 generation and sharing do not call this mutation.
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



  if not public.is_user_membership_active(v_user_id) then
    raise exception using errcode = 'P0001', message = 'experience_card_cloud_access_required';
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
notify pgrst, 'reload schema';
-- R03(5) CAP-07/09: verified resolution of newly uploaded record photos.
-- Storage metadata/filename and client dimensions are not verification.
-- The trusted server reads the actual object and binds its observation to
-- the reservation, immutable object identity and version. Historical media
-- are untouched. This is the resolution gate, not a JPEG quality encoder.
create table private.r03_record_photo_verification (
  reservation_id uuid not null references public.storage_upload_reservations(id) on delete cascade,
  object_path text not null,
  object_id uuid not null,
  object_version text not null,
  actual_bytes bigint not null check (actual_bytes > 0),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  verified_at timestamptz not null default now(),
  primary key (reservation_id, object_path)
);
alter table private.r03_record_photo_verification enable row level security;
revoke all on private.r03_record_photo_verification from public, anon, authenticated, service_role;

create or replace function public.get_r03_record_photo_verification_target(
  p_owner_user_id uuid, p_object_path text
)
returns table (
  reservation_id uuid, object_id uuid, object_version text,
  path_kind text, reserved_bytes bigint, standard_required boolean,
  already_verified boolean
)
language sql stable security definer set search_path = ''
as $$
  select r.id, o.id, o.version, rp.path_kind, rp.reserved_bytes,
    not (public.is_user_membership_active(p_owner_user_id) and exists (
      select 1 from public.user_memberships m where m.user_id=p_owner_user_id
        and m.plan in ('basic','large')
    )),
    exists (
      select 1 from private.r03_record_photo_verification v
      where v.reservation_id = r.id and v.object_path = rp.object_path
        and v.object_id = o.id and v.object_version = o.version
        and greatest(v.width, v.height) <= case when rp.path_kind = 'thumb' then 600 else 1800 end
    )
  from public.storage_upload_reservations r
  join public.storage_upload_reservation_paths rp on rp.reservation_id = r.id
    and rp.owner_user_id = r.owner_user_id
  join storage.objects o on o.bucket_id = 'media' and o.name = rp.object_path
    and o.owner_id = r.owner_user_id::text
  where r.owner_user_id = p_owner_user_id and rp.object_path = p_object_path
    and r.target_type = 'media' and r.status = 'reserved' and rp.active
    and rp.path_kind in ('main','thumb') and nullif(o.version,'') is not null
    and public.private_validate_storage_upload_target(
      p_owner_user_id, r.target_type, r.target_id, r.target_parent_id);
$$;
revoke all on function public.get_r03_record_photo_verification_target(uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_r03_record_photo_verification_target(uuid,text) to service_role;

create or replace function public.record_r03_record_photo_verification(
  p_owner_user_id uuid, p_object_path text, p_reservation_id uuid,
  p_object_id uuid, p_object_version text, p_actual_bytes bigint,
  p_width integer, p_height integer
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare t record;
begin
  select * into t from public.get_r03_record_photo_verification_target(
    p_owner_user_id, p_object_path);
  if not found or t.reservation_id is distinct from p_reservation_id
    or t.object_id is distinct from p_object_id
    or t.object_version is distinct from p_object_version
    or coalesce(p_actual_bytes,0) <= 0 or p_actual_bytes > t.reserved_bytes
    or p_actual_bytes is distinct from public.private_owned_media_object_size(p_owner_user_id,p_object_path)
    or coalesce(p_width,0) <= 0 or coalesce(p_height,0) <= 0
    or greatest(p_width,p_height) > (case when t.path_kind='thumb' then 600 else 1800 end)
    then return false; end if;
  insert into private.r03_record_photo_verification
    (reservation_id,object_path,object_id,object_version,actual_bytes,width,height)
  values (p_reservation_id,p_object_path,p_object_id,p_object_version,p_actual_bytes,p_width,p_height)
  on conflict (reservation_id,object_path) do update set
    object_id=excluded.object_id,object_version=excluded.object_version,
    actual_bytes=excluded.actual_bytes,width=excluded.width,height=excluded.height,
    verified_at=now();
  return true;
end;
$$;
revoke all on function public.record_r03_record_photo_verification(uuid,text,uuid,uuid,text,bigint,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.record_r03_record_photo_verification(uuid,text,uuid,uuid,text,bigint,integer,integer)
  to service_role;

-- Helper for the row-level attachment guard; all identifiers are constrained
-- to the authenticated owner and exact active media reservation.
create or replace function public.get_own_r03_verified_photo_dimensions(
  p_media_id uuid,p_record_id uuid,p_reservation_id uuid,p_path text,p_thumb_path text
)
returns table(width integer,height integer)
language sql stable security definer set search_path = ''
as $$
  select v.width,v.height
  from public.storage_upload_reservations r
  join private.r03_record_photo_verification v
    on v.reservation_id=r.id and v.object_path=p_path
  join public.storage_upload_reservation_paths rp
    on rp.reservation_id=r.id and rp.object_path=p_path and rp.path_kind='main'
    and rp.owner_user_id=r.owner_user_id and rp.active
  join storage.objects o on o.bucket_id='media' and o.name=v.object_path
    and o.id=v.object_id and o.version=v.object_version and o.owner_id=r.owner_user_id::text
  where r.id=p_reservation_id and r.owner_user_id=(select auth.uid())
    and r.target_type='media' and r.target_id=p_media_id and r.target_parent_id=p_record_id
    and r.status='reserved' and v.actual_bytes<=rp.reserved_bytes
    and v.actual_bytes=case when coalesce(o.metadata->>'size','') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else null end
    and greatest(v.width,v.height)<=1800
    and (p_thumb_path is null or exists (
      select 1 from private.r03_record_photo_verification tv
      join public.storage_upload_reservation_paths tp
        on tp.reservation_id=tv.reservation_id and tp.object_path=tv.object_path
        and tp.path_kind='thumb' and tp.active and tp.owner_user_id=r.owner_user_id
      join storage.objects so on so.bucket_id='media' and so.name=tv.object_path
        and so.id=tv.object_id and so.version=tv.object_version and so.owner_id=r.owner_user_id::text
      where tv.reservation_id=r.id and tv.object_path=p_thumb_path
        and tv.actual_bytes<=tp.reserved_bytes and greatest(tv.width,tv.height)<=600
        and tv.actual_bytes=case when coalesce(so.metadata->>'size','') ~ '^[0-9]+$' then (so.metadata->>'size')::bigint else null end
    ));
$$;
revoke all on function public.get_own_r03_verified_photo_dimensions(uuid,uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.get_own_r03_verified_photo_dimensions(uuid,uuid,uuid,text,text) to authenticated;

create or replace function private.enforce_r03_verified_record_photo()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare d record;
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op='UPDATE' and
    (new.user_id,new.record_id,new.storage_path,new.thumb_path,new.url,new.thumb_url,new.upload_reservation_id)
    is not distinct from
    (old.user_id,old.record_id,old.storage_path,old.thumb_path,old.url,old.thumb_url,old.upload_reservation_id)
    then
      -- Unchanged historical photo references remain usable after downgrade.
      -- Owners may not relabel their physical dimensions or byte accounting.
      if (new.width,new.height,new.type,new.mime_type,new.size_bytes,new.size_mb)
        is distinct from (old.width,old.height,old.type,old.mime_type,old.size_bytes,old.size_mb) then
        raise exception using errcode='42501',message='record_photo_metadata_immutable';
      end if;
      return new;
    end if;
  if public.can_edit_own_plus_content() then return new; end if;
  if new.user_id is distinct from (select auth.uid())
    or new.storage_path is null or new.url is not null or new.thumb_url is not null then
    raise exception using errcode='42501',message='record_photo_verification_required';
  end if;
  select * into d from public.get_own_r03_verified_photo_dimensions(
    new.id,new.record_id,new.upload_reservation_id,new.storage_path,new.thumb_path);
  if not found then
    raise exception using errcode='42501',message='record_photo_verification_required';
  end if;
  new.width:=d.width;
  new.height:=d.height;
  new.type:='image';
  new.mime_type:='image/jpeg';
  return new;
end;
$$;
revoke all on function private.enforce_r03_verified_record_photo() from public, anon, authenticated;
create trigger r03_verified_record_photo before insert or update on public.media
for each row execute function private.enforce_r03_verified_record_photo();

-- Recover an existing staging reservation without inventing a new media ID.
-- The exact record, paths and byte counts must match; never expose another
-- owner's reservation or relax the original reservation capacity checks.
create or replace function public.get_my_r03_record_photo_reservation(
  p_record_id uuid,p_path text,p_thumb_path text,p_bytes bigint,p_thumb_bytes bigint
)
returns table(reservation_id uuid,media_id uuid)
language sql stable security definer set search_path = ''
as $$
  select r.id,r.target_id
  from public.storage_upload_reservations r
  join public.storage_upload_reservation_paths rp on rp.reservation_id=r.id
    and rp.owner_user_id=r.owner_user_id and rp.path_kind='main' and rp.active
  where r.owner_user_id=(select auth.uid()) and r.target_type='media'
    and r.target_parent_id=p_record_id and r.status='reserved'
    and rp.object_path=p_path and rp.reserved_bytes=p_bytes
    and public.private_validate_storage_upload_target(r.owner_user_id,r.target_type,r.target_id,r.target_parent_id)
    and (
      (p_thumb_path is null and p_thumb_bytes=0 and not exists (
        select 1 from public.storage_upload_reservation_paths tp
        where tp.reservation_id=r.id and tp.path_kind='thumb'
      ))
      or (p_thumb_path is not null and exists (
        select 1 from public.storage_upload_reservation_paths tp
        where tp.reservation_id=r.id and tp.owner_user_id=r.owner_user_id
          and tp.path_kind='thumb' and tp.active
          and tp.object_path=p_thumb_path and tp.reserved_bytes=p_thumb_bytes
      ))
    );
$$;
revoke all on function public.get_my_r03_record_photo_reservation(uuid,text,text,bigint,bigint)
  from public, anon, authenticated;
grant execute on function public.get_my_r03_record_photo_reservation(uuid,text,text,bigint,bigint)
  to authenticated;

-- Keep the existing byte-reservation fence. A verified or already-referenced
-- record object cannot be overwritten before the reservation is settled.
create or replace function public.can_upload_reserved_media_object(p_object_name text,p_metadata jsonb)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.storage_upload_reservation_paths rp
    join public.storage_upload_reservations r on r.id=rp.reservation_id
    where rp.owner_user_id=auth.uid() and r.owner_user_id=auth.uid()
      and r.status = 'reserved' and rp.active and rp.object_path=p_object_name
      and coalesce(p_metadata->>'contentLength',p_metadata->>'size','') ~ '^[0-9]+$'
      and coalesce(p_metadata->>'contentLength',p_metadata->>'size')::bigint <= rp.reserved_bytes
      and (r.target_type<>'media' or (
        not exists (select 1 from storage.objects o where o.bucket_id='media' and o.name=p_object_name)
        and not exists (select 1 from public.get_referenced_storage_paths('media',array[p_object_name]))
        and not exists (
          select 1 from private.r03_record_photo_verification v
          join storage.objects o on o.bucket_id='media' and o.name=v.object_path
            and o.id=v.object_id and o.version=v.object_version
          where v.reservation_id=r.id and v.object_path=p_object_name
        )
      ))
  );
$$;
notify pgrst, 'reload schema';
-- R03(5) DOWN-09: retire the obsolete timed trial deletion workflow.
-- Preserve the historical claim ledger, existing notifications, user data,
-- and explicit owner/admin deletion functions. Keep the scheduled RPC's
-- result contract so existing maintenance callers remain compatible.
create or replace function public.process_cloud_trial_lifecycle(p_limit integer default 25)
returns jsonb language sql security definer set search_path = ''
as $$
  select jsonb_build_object(
    'processed',0,
    'notifications_created',0,
    'converted_to_paid',0,
    'cleanup_started',0,
    'cleanup_completed',0,
    'cleanup_failed',0
  );
$$;
revoke all on function public.process_cloud_trial_lifecycle(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.process_cloud_trial_lifecycle(integer) to service_role;
comment on function public.process_cloud_trial_lifecycle(integer) is
  'Retired automatic trial lifecycle. No automatic archival, notification, or deletion after Free became long-term. Historical claims are retained.';
-- R03 community access is independent of cloud capacity and membership.
-- Existing follows are retained, but new follows may only target public projects.
alter policy "archive follows allow insert own" on public.archive_follows
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.archives a
      where a.id = archive_follows.archive_id and a.is_public is true
        and a.trashed_at is null and a.trash_entry_id is null
    )
  );

-- Retain access to one's own historical follows without disclosing private
-- project identifiers through other users' follow rows.
alter policy "archive follows allow read" on public.archive_follows
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.archives a
      where a.id = archive_follows.archive_id and a.is_public is true
        and a.trashed_at is null and a.trash_entry_id is null
    )
  );

alter policy comments_update_own on public.comments
  using ((select auth.uid()) = user_id and public.can_access_record(record_id))
  with check ((select auth.uid()) = user_id and public.can_access_record(record_id));

-- Ownership and the original parent must not be reassigned by a comment edit.
-- Existing comments remain intact; ordinary text edits remain permitted.
create or replace function private.enforce_r03_comment_identity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  identity_key text;
begin
  if current_user = 'authenticated' then
    foreach identity_key in array array[
      'id','user_id','record_id','card_id','market_post_id','parent_comment_id','created_at'
    ] loop
      if (to_jsonb(new)->identity_key) is distinct from (to_jsonb(old)->identity_key) then
        raise exception using errcode='42501', message='comment_identity_immutable';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_r03_comment_identity() from public, anon, authenticated;
create trigger r03_comment_identity before update on public.comments
for each row execute function private.enforce_r03_comment_identity();
create trigger r03_comment_identity before update on public.experience_card_comments
for each row execute function private.enforce_r03_comment_identity();
create trigger r03_comment_identity before update on public.market_comments
for each row execute function private.enforce_r03_comment_identity();

-- Preserve the existing report contract, rate limits, deduplication and history;
-- reject new reports targeting records no longer effectively public.
create or replace function public.submit_support_submission(
  p_kind text,
  p_category text,
  p_content text default '',
  p_source_url text default null,
  p_target_type text default null,
  p_target_id text default null,
  p_target_url text default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_kind text := lower(trim(coalesce(p_kind,'')));
  v_category text := lower(trim(coalesce(p_category,'')));
  v_content text := trim(coalesce(p_content,''));
  v_source_url text := nullif(trim(coalesce(p_source_url,'')),'');
  v_target_type text := nullif(lower(trim(coalesce(p_target_type,''))),'');
  v_target_id text := nullif(trim(coalesce(p_target_id,'')),'');
  v_target_url text := nullif(trim(coalesce(p_target_url,'')),'');
  v_target_key text;
  v_existing_id uuid;
  v_existing_status text;
  v_created_id uuid;
  v_recent_count integer;
  v_archive_id uuid;
begin
  if v_user_id is null then
    return jsonb_build_object('ok',false,'error','authentication_required');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_user_id) then
    return jsonb_build_object('ok',false,'error','profile_required');
  end if;
  if v_kind not in ('feedback','report') then
    return jsonb_build_object('ok',false,'error','invalid_kind');
  end if;

  if v_kind = 'feedback' then
    if v_category not in ('feature','problem','experience','other') then
      return jsonb_build_object('ok',false,'error','invalid_category');
    end if;
    if char_length(v_content) < 1 or char_length(v_content) > 4000 then
      return jsonb_build_object('ok',false,'error','invalid_content');
    end if;
  else
    if v_category not in ('violence_threat_hate','harassment_privacy_fraud','other_severe') then
      return jsonb_build_object('ok',false,'error','invalid_category');
    end if;
    if char_length(v_content) > 4000 then
      return jsonb_build_object('ok',false,'error','invalid_content');
    end if;
    if v_target_type is null or v_target_type <> 'record' then
      return jsonb_build_object('ok',false,'error','invalid_target');
    end if;
    if v_target_id is null or v_target_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return jsonb_build_object('ok',false,'error','invalid_target');
    end if;

    -- Only publicly visible records within publicly visible, non-trashed projects.
    -- The supplied URL is untrusted. Derive the project association and URL from DB.
    select r.archive_id into v_archive_id
    from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = v_target_id::uuid
      and public.is_record_effectively_public(r.id)
      and r.visibility = 'public'
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.is_public is true
      and a.trashed_at is null
      and a.trash_entry_id is null;
    if v_archive_id is null then
      return jsonb_build_object('ok',false,'error','target_unavailable');
    end if;
    v_target_url := '/archive/' || lower(v_archive_id::text) || '?record=' || lower(v_target_id);

    -- Canonical ID prevents duplicate-report bypass through forged URL/seed.
    v_target_id := lower(v_target_id);
    v_target_key := v_target_type || ':' || md5(v_target_id);
    select s.id,s.status into v_existing_id,v_existing_status
    from public.support_submissions s
    where s.user_id = v_user_id and s.kind = 'report'
      and s.target_key = v_target_key and s.status in ('submitted','needs_info')
    order by s.created_at desc limit 1;
    if v_existing_id is not null then
      return jsonb_build_object('ok',true,'duplicate',true,'id',v_existing_id,'status',v_existing_status);
    end if;
  end if;

  select count(*)::integer into v_recent_count
  from public.support_submissions s
  where s.user_id = v_user_id and s.created_at >= now() - interval '24 hours';
  if v_recent_count >= 20 then
    return jsonb_build_object('ok',false,'error','rate_limited');
  end if;

  insert into public.support_submissions (
    user_id,kind,category,content,source_url,target_type,target_id,target_url,target_key
  ) values (
    v_user_id,v_kind,v_category,v_content,
    case when v_source_url is null then null else left(v_source_url,2000) end,
    case when v_kind='report' then v_target_type else null end,
    case when v_kind='report' then v_target_id else null end,
    case when v_kind='report' then v_target_url else null end,
    v_target_key
  ) returning id into v_created_id;
  return jsonb_build_object('ok',true,'duplicate',false,'id',v_created_id,'status','submitted');
exception when unique_violation then
  if v_kind <> 'report' or v_target_key is null then raise; end if;
  select s.id,s.status into v_existing_id,v_existing_status
  from public.support_submissions s
  where s.user_id=v_user_id and s.kind='report' and s.target_key=v_target_key
    and s.status in ('submitted','needs_info')
  order by s.created_at desc limit 1;
  if v_existing_id is null then raise; end if;
  return jsonb_build_object('ok',true,'duplicate',true,'id',v_existing_id,'status',v_existing_status);
end;
$$;
revoke all on function public.submit_support_submission(text,text,text,text,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.submit_support_submission(text,text,text,text,text,text,text)
  to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
