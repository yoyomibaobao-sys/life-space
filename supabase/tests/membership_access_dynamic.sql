-- LOCAL SUPABASE ONLY. Membership tiers, guide visibility, interaction gates,
-- legacy-trial compatibility, and market activation behavior.

begin;

create temporary table membership_access_test_context (
  local_user uuid not null,
  cloud_user uuid not null,
  trial_user uuid not null,
  expired_user uuid not null,
  other_user uuid not null,
  admin_user uuid not null,
  plant_id uuid not null,
  archive_id uuid not null,
  record_id uuid not null,
  expired_archive_id uuid not null,
  expired_record_id uuid not null,
  consultation_market_id uuid not null,
  trial_ended_market_id uuid not null,
  expired_active_market_id uuid not null,
  expired_ended_market_id uuid not null
);

grant select on membership_access_test_context to anon, authenticated;

insert into membership_access_test_context
select
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid();

insert into public.users (id, username, cloud_enabled)
select local_user, 'membership-local-free', false
from membership_access_test_context
union all
select cloud_user, 'membership-cloud', true
from membership_access_test_context
union all
select trial_user, 'membership-trial', true
from membership_access_test_context
union all
select expired_user, 'membership-expired', true
from membership_access_test_context
union all
select other_user, 'membership-other', true
from membership_access_test_context
union all
select admin_user, 'membership-admin', true
from membership_access_test_context;

do $$
begin
  if exists (
    select 1
    from public.user_memberships m
    where m.user_id in (
      select local_user from membership_access_test_context
      union all
      select cloud_user from membership_access_test_context
      union all
      select trial_user from membership_access_test_context
      union all
      select expired_user from membership_access_test_context
      union all
      select other_user from membership_access_test_context
      union all
      select admin_user from membership_access_test_context
    )
  ) then
    raise exception 'new public.users rows still received automatic trial memberships';
  end if;
end;
$$;

insert into public.profiles (id, username)
select local_user, 'membership-local-free'
from membership_access_test_context
union all
select cloud_user, 'membership-cloud'
from membership_access_test_context
union all
select trial_user, 'membership-trial'
from membership_access_test_context
union all
select expired_user, 'membership-expired'
from membership_access_test_context
union all
select other_user, 'membership-other'
from membership_access_test_context
union all
select admin_user, 'membership-admin'
from membership_access_test_context;

-- Guide candidate authors/usages reference auth.users. Seed matching identities
-- after the public fixtures so any signup trigger takes its idempotent path;
-- keep the real guide-usage trigger and foreign keys enabled for this test.
insert into auth.users (id, aud, role, email, created_at, updated_at)
select
  fixture.user_id,
  'authenticated',
  'authenticated',
  fixture.user_id::text || '@membership-fixture.example.test',
  now(),
  now()
from membership_access_test_context c
cross join lateral unnest(array[
  c.local_user, c.cloud_user, c.trial_user, c.expired_user, c.other_user, c.admin_user
]) as fixture(user_id);

do $$
declare
  v_local_user uuid := (
    select local_user from membership_access_test_context
  );
begin
  if (select storage_limit from public.profiles where id = v_local_user) <> 30000000 then
    raise exception 'Free profile did not receive long-term 30MB capacity';
  end if;
end;
$$;

insert into public.user_memberships (
  user_id,
  plan,
  status,
  trial_started_at,
  trial_ends_at,
  paid_until,
  storage_limit_bytes,
  base_market_post_limit
)
select
  cloud_user,
  'basic',
  'active',
  now(),
  now() + interval '6 months',
  now() + interval '1 year',
  123,
  7
from membership_access_test_context
union all
select
  trial_user,
  'trial',
  'trialing',
  now(),
  now() + interval '1 year',
  null,
  300000000,
  3
from membership_access_test_context
union all
select
  expired_user,
  'basic',
  'active',
  now(),
  now() + interval '6 months',
  now() + interval '1 day',
  456,
  9
from membership_access_test_context
union all
select
  other_user,
  'basic',
  'active',
  now(),
  now() + interval '6 months',
  now() + interval '1 year',
  789,
  11
from membership_access_test_context;

insert into public.market_post_quota_addons (
  user_id,
  extra_post_limit,
  starts_at,
  ends_at,
  note
)
select
  trial_user,
  10,
  now() - interval '1 hour',
  now() + interval '30 days',
  'ignored launch compatibility fixture'
from membership_access_test_context;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;

  if not exists (
    select 1
    from public.user_memberships m
    where m.user_id = c.cloud_user
      and m.storage_limit_bytes = 1000000000
      and m.base_market_post_limit = 30
  ) then
    raise exception 'basic cloud plan was not normalized to 1 GB and 30 posts';
  end if;

  if not exists (
    select 1
    from public.user_memberships m
    where m.user_id = c.trial_user
      and m.storage_limit_bytes = 300000000
      and m.base_market_post_limit = 3
  ) then
    raise exception 'historical trial row was overwritten';
  end if;

  if (select storage_limit from public.profiles where id = c.cloud_user)
       <> 1000000000
     or (select storage_limit from public.profiles where id = c.trial_user)
       <> 30000000 then
    raise exception 'profile capacity did not synchronize from memberships';
  end if;

  if public.get_user_market_post_limit(c.local_user) <> 0
    or public.get_user_market_post_limit(c.cloud_user) <> 30 then
    raise exception 'R03(5) Free/Plus market quota mismatch';
  end if;

  if public.get_user_market_post_limit(c.trial_user) <> 0
    or public.is_user_membership_active(c.trial_user)
    or public.get_user_storage_limit_bytes(c.trial_user) <> 30000000 then
    raise exception 'historical Trial or reserved add-on changed current Free rights';
  end if;
end;
$$;

insert into public.plant_species (
  id,
  scientific_name,
  common_name,
  family,
  description,
  slug,
  category,
  sub_category,
  growth_type,
  entry_type,
  is_active,
  sort_order
)
select
  plant_id,
  'Testus membershipii',
  '会员权限测试植物',
  'Testaceae',
  '游客不应读取的物种描述',
  'membership-access-test-plant',
  'vegetable',
  'leafy',
  'annual',
  'species',
  true,
  99999
from membership_access_test_context;

insert into public.plant_species_i18n (
  plant_id,
  language_code,
  common_name,
  family,
  description
)
select
  plant_id,
  'zh',
  '会员权限测试植物',
  '测试科',
  '游客不应读取的本地化描述'
from membership_access_test_context;

insert into public.plant_species_aliases (
  species_id,
  language_code,
  alias_name,
  normalized_name,
  alias_type,
  relation_type
)
select
  plant_id,
  'zh',
  '权限测试别名',
  '权限测试别名',
  'alias',
  'exact'
from membership_access_test_context;

insert into public.plant_care_guides (
  plant_id,
  language_code,
  summary,
  planting_guide,
  care_guide
)
select
  plant_id,
  'zh',
  '注册后可以读取的基础概要',
  '仅云空间可读取的种植参数',
  '仅云空间可读取的完整养护内容'
from membership_access_test_context;

insert into public.plant_parameters (
  species_id,
  sun_score,
  need_trellis,
  container_friendly_score,
  indoor_friendly_score,
  balcony_friendly_score,
  soil_moisture_score,
  optimal_growth_temp_min,
  optimal_growth_temp_max
)
select plant_id, 4, true, 8, 5, 9, 3, 18, 26
from membership_access_test_context;

insert into public.plant_growth_cycle (
  species_id,
  germination_days,
  seedling_days,
  vegetative_days,
  flowering_days,
  harvest_days
)
select plant_id, 5, 12, 30, 10, 20
from membership_access_test_context;

insert into public.archives (
  id,
  user_id,
  title,
  category,
  species_id,
  is_public,
  system_name,
  species_name_snapshot
)
select
  archive_id,
  other_user,
  '会员权限公开种植项目',
  'plant',
  plant_id,
  true,
  '会员权限测试植物',
  '会员权限测试植物'
from membership_access_test_context;

do $$
begin
  if not exists (
    select 1
    from membership_access_test_context c
    join public.guide_candidate_usages usage
      on usage.archive_id = c.archive_id
     and usage.user_id = c.other_user
    join public.guide_candidates candidate
      on candidate.id = usage.candidate_id
     and candidate.created_by = c.other_user
     and candidate.category = 'plant'
     and candidate.normalized_name = public.normalize_guide_name('会员权限测试植物')
  ) then
    raise exception 'membership archive guide usage was not linked to its author';
  end if;
end;
$$;

insert into public.records (
  id,
  archive_id,
  user_id,
  note,
  visibility
)
select
  record_id,
  archive_id,
  other_user,
  '游客仍可在发现页查看的公开记录',
  'public'
from membership_access_test_context;

insert into public.archives (
  id,
  user_id,
  title,
  category,
  is_public,
  system_name
)
select
  expired_archive_id,
  expired_user,
  'expired-read-only-project',
  'other',
  true,
  'expired-read-only-guide'
from membership_access_test_context;

insert into public.records (
  id,
  archive_id,
  user_id,
  note,
  visibility
)
select
  expired_record_id,
  expired_archive_id,
  expired_user,
  'expired-read-only-record',
  'public'
from membership_access_test_context;

-- Create ended/reactivation fixtures while the transitional and paid accounts
-- are active. The expired account is moved past due immediately afterwards.
insert into public.market_posts (
  id,
  user_id,
  title,
  post_type,
  item_category,
  status
)
select
  consultation_market_id,
  other_user,
  'registered-consultation-fixture',
  'offer',
  'seed',
  'active'
from membership_access_test_context
union all
select
  trial_ended_market_id,
  trial_user,
  'trial-ended-reactivation-fixture',
  'offer',
  'seed',
  'ended'
from membership_access_test_context
union all
select
  expired_active_market_id,
  expired_user,
  'expired-active-fixture',
  'offer',
  'seed',
  'active'
from membership_access_test_context
union all
select
  expired_ended_market_id,
  expired_user,
  'expired-ended-fixture',
  'offer',
  'seed',
  'ended'
from membership_access_test_context;

insert into public.follows (follower_id, following_id)
select expired_user, other_user
from membership_access_test_context;

update public.user_memberships m
set
  status = 'expired',
  paid_until = now() - interval '1 day'
from membership_access_test_context c
where m.user_id = c.expired_user;

-- Simulate retained Plus data exceeding the new Free limit.
update public.profiles p set storage_used=30000001
from membership_access_test_context c where p.id=c.expired_user;

do $$
declare c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  if not exists (select 1 from public.market_posts mp where mp.id=c.expired_active_market_id
    and mp.status='ended' and mp.title='expired-active-fixture' and mp.ended_at is not null) then
    raise exception 'R03(5) downgrade did not end and retain the active market listing';
  end if;
  if not exists (select 1 from public.market_posts mp where mp.id=c.expired_ended_market_id
    and mp.status='ended' and mp.title='expired-ended-fixture') then
    raise exception 'R03(5) downgrade changed an already ended listing';
  end if;
  if public.process_market_membership_downgrades(25) <> 0 then
    raise exception 'R03(5) repeated downgrade sweep was not idempotent';
  end if;
end;
$$;

-- Visitors: directory columns and ordinary public content remain readable,
-- while overview text, guide details, and guide-related records stay hidden.
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
set local role anon;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;

  if not exists (
    select 1
    from public.plant_species ps
    where ps.id = c.plant_id
      and ps.common_name = '会员权限测试植物'
      and ps.category = 'vegetable'
  ) then
    raise exception 'visitor could not read safe plant directory columns';
  end if;

  if not exists (
    select 1
    from public.plant_species_i18n psi
    where psi.plant_id = c.plant_id
      and psi.common_name = '会员权限测试植物'
  ) then
    raise exception 'visitor could not read safe localized directory columns';
  end if;

  if not exists (
    select 1
    from public.plant_species_aliases psa
    where psa.species_id = c.plant_id
      and psa.alias_name = '权限测试别名'
  ) then
    raise exception 'visitor could not read safe plant aliases';
  end if;

  if not exists (
    select 1
    from public.records r
    where r.id = c.record_id
      and r.visibility = 'public'
  ) then
    raise exception 'visitor lost ordinary public-record browsing';
  end if;

  if not exists (
    select 1 from public.discovery_feed_view v where v.record_id = c.record_id
  ) then
    raise exception 'visitor could not browse the ordinary public record in Discover';
  end if;

  if not exists (
    select 1 from public.discovery_project_feed_view v where v.archive_id = c.archive_id
  ) then
    raise exception 'visitor could not browse the public project in Discover';
  end if;

  begin
    perform ps.description
    from public.plant_species ps
    where ps.id = c.plant_id;
    raise exception 'visitor read the plant description';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform psi.description
    from public.plant_species_i18n psi
    where psi.plant_id = c.plant_id;
    raise exception 'visitor read the localized overview';
  exception when insufficient_privilege then
    null;
  end;

  if not exists (
    select 1
    from public.get_plant_basic_overviews(c.plant_id, 'zh') overview
    where overview.species_id = c.plant_id
  ) then
    raise exception 'visitor could not read the public basic overview RPC';
  end if;

  begin
    perform *
    from public.get_plant_core_parameters(c.plant_id);
    raise exception 'visitor called the registered-only core-parameter RPC';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform pcg.summary
    from public.plant_care_guides pcg
    where pcg.plant_id = c.plant_id;
    raise exception 'visitor read full guide data';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform v.archive_id
    from public.plant_related_archives_view v
    where v.species_id = c.plant_id;
    raise exception 'visitor read guide-related planting records';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;

-- Admin-hidden public records disappear for everyone except the author in Discover.
insert into public.app_admins (user_id)
select admin_user
from membership_access_test_context c
where not exists (
  select 1 from public.app_admins a where a.user_id = c.admin_user
);

create temporary table membership_moderation_notice_baseline (
  notification_count bigint not null
) on commit drop;

insert into membership_moderation_notice_baseline(notification_count)
select count(*)
from public.notifications n
where n.user_id = (select other_user from membership_access_test_context);

select set_config(
  'request.jwt.claim.sub',
  (select admin_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
  v_result jsonb;
begin
  select * into c from membership_access_test_context;
  v_result := public.admin_moderate_record(
    c.record_id, 'hide', 'other_severe', null, gen_random_uuid(), 0::bigint, null
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true then
    raise exception 'admin could not hide a public record: %', v_result;
  end if;
end;
$$;

reset role;

select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);
set local role anon;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  if public.is_record_hidden_for_current_owner(c.record_id) then
    raise exception 'visitor learned the admin-hidden state of a record';
  end if;
  if exists (
    select 1 from public.discovery_feed_view v where v.record_id = c.record_id
  ) then
    raise exception 'visitor saw an admin-hidden record in Discover';
  end if;
  if exists (
    select 1 from public.discovery_project_feed_view v where v.archive_id = c.archive_id
  ) then
    raise exception 'visitor saw a project whose only public record is admin-hidden';
  end if;
end;
$$;

reset role;

select set_config(
  'request.jwt.claim.sub',
  (select local_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  if public.is_record_hidden_for_current_owner(c.record_id) then
    raise exception 'another user learned the admin-hidden state of a record';
  end if;
  if exists (
    select 1 from public.discovery_feed_view v where v.record_id = c.record_id
  ) then
    raise exception 'another user saw an admin-hidden record in Discover';
  end if;
  if exists (
    select 1 from public.discovery_project_feed_view v where v.archive_id = c.archive_id
  ) then
    raise exception 'another user saw a project whose only public record is admin-hidden';
  end if;
end;
$$;

reset role;

select set_config(
  'request.jwt.claim.sub',
  (select other_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  if not public.is_record_hidden_for_current_owner(c.record_id) then
    raise exception 'author could not verify their own admin-hidden state';
  end if;
  if not exists (
    select 1 from public.discovery_feed_view v where v.record_id = c.record_id
  ) then
    raise exception 'author could not see their admin-hidden record in Discover';
  end if;
  if not exists (
    select 1 from public.discovery_project_feed_view v where v.archive_id = c.archive_id
  ) then
    raise exception 'author could not see their admin-hidden project in Discover';
  end if;
end;
$$;

reset role;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  if (select notification_count from membership_moderation_notice_baseline)
     <> (select count(*) from public.notifications n where n.user_id = c.other_user) then
    raise exception 'author was notified about the admin hide action';
  end if;
end;
$$;

select set_config(
  'request.jwt.claim.sub',
  (select admin_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
  v_result jsonb;
begin
  select * into c from membership_access_test_context;
  v_result := public.admin_moderate_record(
    c.record_id, 'restore', null, null, gen_random_uuid(), 1::bigint, null
  );
  if coalesce((v_result->>'ok')::boolean, false) is not true then
    raise exception 'admin could not restore the public record after visibility test: %', v_result;
  end if;
end;
$$;

reset role;

-- Registered local-free: overview, narrow core parameters, and marketplace
-- consultation work; full guidance, social writes, and publishing still fail.
select set_config(
  'request.jwt.claim.sub',
  (select local_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;

  if public.has_active_cloud_access() then
    raise exception 'local-free account gained cloud access';
  end if;

  if not exists (
    select 1
    from public.get_plant_basic_overviews(c.plant_id, 'zh') o
    where o.summary = '注册后可以读取的基础概要'
  ) then
    raise exception 'registered local-free account could not read the basic overview';
  end if;

  if not exists (
    select 1
    from public.get_plant_core_parameters(c.plant_id) p
    where p.sun_score = 4
      and p.need_trellis = true
      and p.container_friendly_score = 8
      and p.indoor_friendly_score = 5
      and p.balcony_friendly_score = 9
  ) then
    raise exception 'registered local-free account could not read the core parameter subset';
  end if;

  if (select count(*) from public.plant_care_guides where plant_id = c.plant_id) <> 1
     or (select count(*) from public.plant_parameters where species_id = c.plant_id) <> 1
     or (select count(*) from public.plant_growth_cycle where species_id = c.plant_id) <> 1 then
    raise exception 'R03 Free account lost complete plant guidance';
  end if;

  begin
    perform v.archive_id
    from public.plant_related_archives_view v
    where v.species_id = c.plant_id;
    raise exception 'local-free account read guide-related records';
  exception when insufficient_privilege then
    null;
  end;

  -- R03(5) COM-06: all registered users may follow.
  insert into public.follows (follower_id, following_id)
  values (c.local_user, c.other_user);
  if not exists (select 1 from public.follows
    where follower_id=c.local_user and following_id=c.other_user) then
    raise exception 'Free account could not follow another registered user';
  end if;

  begin
    insert into public.record_likes (record_id, user_id)
    values (c.record_id, c.local_user);
    raise exception 'local-free account created a like';
  exception when insufficient_privilege then
    null;
  end;

  -- R03(5) COM-02: Free can comment on an accessible public record.
  insert into public.comments (record_id, user_id, content)
  values (c.record_id, c.local_user, 'Free comment allowed');
  if not exists (select 1 from public.comments
    where record_id=c.record_id and user_id=c.local_user and content='Free comment allowed') then
    raise exception 'Free account could not comment';
  end if;

  if not public.can_edit_own_cloud_record() or not public.can_add_own_cloud_content()
    or not exists (select 1 from public.get_my_membership() m
      where m.plan='free' and m.storage_limit_bytes=30000000 and m.market_post_limit=0
      and m.can_create_content and not m.can_create_market_post) then
    raise exception 'R03(5) Free cloud permissions or effective membership RPC incorrect';
  end if;

  insert into public.market_comments (
    market_post_id,
    user_id,
    content
  )
  values (
    c.consultation_market_id,
    c.local_user,
    'local-free marketplace consultation'
  );

  if not exists (
    select 1
    from public.market_comments mc
    where mc.market_post_id = c.consultation_market_id
      and mc.user_id = c.local_user
  ) then
    raise exception 'registered local-free account could not consult on an active market post';
  end if;

  insert into public.user_plant_interests (user_id, species_id)
  values (c.local_user, c.plant_id);
  if not exists (select 1 from public.user_plant_interests
                 where user_id = c.local_user and species_id = c.plant_id) then
    raise exception 'Free account could not read its own plant favorite';
  end if;
  begin
    insert into public.user_plant_interests (user_id, species_id)
    values (c.cloud_user, c.plant_id);
    raise exception 'Free account saved a plant for another account';
  exception when insufficient_privilege then
    null;
  end;
  delete from public.user_plant_interests
  where user_id = c.local_user and species_id = c.plant_id;
  if not found then
    raise exception 'Free account could not remove its own plant favorite';
  end if;

  begin
    insert into public.market_posts (
      user_id,
      title,
      post_type,
      item_category,
      status
    )
    values (
      c.local_user,
      'local-free-market-rejected',
      'offer',
      'seed',
      'active'
    );
    raise exception 'local-free market insert was accepted';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm <> 'membership_inactive' then
        raise;
      end if;
  end;
end;
$$;

reset role;

-- Paid cloud: full guidance and all representative cloud interactions work.
select set_config(
  'request.jwt.claim.sub',
  (select cloud_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;

  if not public.has_active_cloud_access() then
    raise exception 'paid cloud account lost cloud access';
  end if;

  if (select count(*) from public.plant_care_guides where plant_id = c.plant_id) <> 1
     or (select count(*) from public.plant_parameters where species_id = c.plant_id) <> 1
     or (select count(*) from public.plant_growth_cycle where species_id = c.plant_id) <> 1 then
    raise exception 'paid cloud account could not read complete guidance';
  end if;

  insert into public.follows (follower_id, following_id)
  values (c.cloud_user, c.other_user);

  insert into public.record_likes (record_id, user_id)
  values (c.record_id, c.cloud_user);

  insert into public.comments (record_id, user_id, content)
  values (c.record_id, c.cloud_user, 'cloud member comment');

  insert into public.user_plant_interests (user_id, species_id)
  values (c.cloud_user, c.plant_id);

  insert into public.market_posts (
    user_id,
    title,
    post_type,
    item_category,
    status
  )
  values (
    c.cloud_user,
    'cloud-market-allowed',
    'offer',
    'seed',
    'active'
  );
end;
$$;

reset role;

-- Historical Trial users have the same current rights as ordinary Free.
select set_config(
  'request.jwt.claim.sub',
  (select trial_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
  v_index integer;
begin
  select * into c from membership_access_test_context;

  if public.has_active_cloud_access() then
    raise exception 'legacy Trial retained paid entitlement';
  end if;
  if not public.can_add_own_cloud_content() then
    raise exception 'legacy Trial lost Free creation within capacity';
  end if;
  if (select count(*) from public.plant_care_guides where plant_id=c.plant_id) <> 1
     or (select count(*) from public.plant_parameters where species_id=c.plant_id) <> 1
     or (select count(*) from public.plant_growth_cycle where species_id=c.plant_id) <> 1 then
    raise exception 'legacy Trial lost registered full guidance';
  end if;
  if not exists(select 1 from public.get_my_membership() m
       where m.plan='free' and m.status='active' and m.storage_limit_bytes=30000000
         and m.market_post_limit=0 and m.trial_ends_at is null
         and m.can_create_content and not m.can_create_market_post) then
    raise exception 'legacy Trial did not receive effective Free rights';
  end if;

  begin
    insert into public.market_posts (
      user_id,
      title,
      post_type,
      item_category,
      status
    )
    values (
      c.trial_user,
      'trial-publication-rejected',
      'offer',
      'seed',
      'active'
    );
    raise exception 'historical Trial incorrectly published a new market post';
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm <> 'membership_inactive' then
        raise;
      end if;
  end;

  begin
    update public.market_posts
    set status = 'active'
    where id = c.trial_ended_market_id;
    if found then raise exception 'historical Trial reactivated an ended market post'; end if;
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm <> 'membership_inactive' then
        raise;
      end if;
  end;

  if public.get_user_active_market_post_count(c.trial_user) <> 0
     or not exists(select 1 from public.market_posts
       where id=c.trial_ended_market_id and status='ended'
         and title='trial-ended-reactivation-fixture') then
    raise exception 'historical ended market post was modified or removed';
  end if;
end;
$$;

reset role;

-- Active owners can switch the whole project between private and public in
-- one operation. Existing active records and future defaults stay aligned.
select set_config(
  'request.jwt.claim.sub',
  (select other_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;

  if not public.make_my_archive_private(c.archive_id) then
    raise exception 'active owner could not make the whole project private';
  end if;

  if exists (
    select 1
    from public.archives as a
    where a.id = c.archive_id
      and (a.is_public or a.default_record_visibility <> 'private')
  ) or exists (
    select 1
    from public.records as r
    where r.id = c.record_id
      and r.visibility <> 'private'
  ) then
    raise exception 'project privacy did not propagate to all records and defaults';
  end if;

  if not public.make_my_archive_public(c.archive_id) then
    raise exception 'active owner could not make the whole project public';
  end if;

  if not exists (
    select 1
    from public.archives as a
    where a.id = c.archive_id
      and a.is_public
      and a.default_record_visibility = 'public'
  ) or exists (
    select 1
    from public.records as r
    where r.id = c.record_id
      and r.visibility <> 'public'
  ) then
    raise exception 'project publication did not propagate to all records and defaults';
  end if;
end;
$$;

reset role;

-- Expired users may wind down and remove existing state, but cannot reactivate
-- or read cloud-only guide data.
select set_config(
  'request.jwt.claim.sub',
  (select expired_user::text from membership_access_test_context),
  true
);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;

do $$
declare
  c membership_access_test_context%rowtype;
  v_rows integer;
  v_ok boolean;
  v_error_code text;
begin
  select * into c from membership_access_test_context;

  if public.has_active_cloud_access() then
    raise exception 'expired account retained paid access';
  end if;
  if (select count(*) from public.plant_care_guides where plant_id=c.plant_id) <> 1
     or (select count(*) from public.plant_parameters where species_id=c.plant_id) <> 1
     or (select count(*) from public.plant_growth_cycle where species_id=c.plant_id) <> 1 then
    raise exception 'R03 downgraded Free account lost complete guidance';
  end if;

  if not exists (
    select 1
    from public.get_plant_basic_overviews(c.plant_id, 'zh') o
    where o.summary = '注册后可以读取的基础概要'
  ) then
    raise exception 'expired account lost registered local-free overview access';
  end if;

  if not exists (
    select 1
    from public.get_plant_core_parameters(c.plant_id) p
    where p.sun_score = 4
      and p.need_trellis = true
  ) then
    raise exception 'expired account lost registered core-parameter access';
  end if;

  if not exists (
    select 1
    from public.archives as a
    where a.id = c.expired_archive_id
      and a.user_id = c.expired_user
  ) or not exists (
    select 1
    from public.records as r
    where r.id = c.expired_record_id
      and r.user_id = c.expired_user
  ) then
    raise exception 'expired owner lost read access to retained cloud content';
  end if;

  if public.can_edit_own_cloud_record() or public.can_add_own_cloud_content() then
    raise exception 'over-capacity downgraded account is not read-only';
  end if;
  begin
    update public.archives set title = 'expired-edit-should-not-apply'
    where id = c.expired_archive_id;
    if found then raise exception 'expired account edited retained cloud content'; end if;
  exception when insufficient_privilege then
    if sqlerrm <> 'cloud_downgrade_read_only' then raise; end if;
  end;
  begin
    update public.records set note='forbidden over-capacity edit'
    where id=c.expired_record_id;
    if found then raise exception 'over-capacity downgrade edited existing record'; end if;
  exception when insufficient_privilege then
    if sqlerrm <> 'cloud_downgrade_read_only' then raise; end if;
  end;
  begin
    update public.records set status_tag='help'
    where id=c.expired_record_id;
    if found then raise exception 'over-capacity downgrade changed help status'; end if;
  exception when insufficient_privilege then
    if sqlerrm <> 'cloud_capacity_exceeded' then raise; end if;
  end;

  if not public.make_my_archive_private(c.expired_archive_id) then
    raise exception 'expired account could not make its project private';
  end if;

  if exists (
    select 1
    from public.archives as a
    where a.id = c.expired_archive_id
      and a.is_public
  ) or exists (
    select 1
    from public.records as r
    where r.id = c.expired_record_id
      and r.visibility <> 'private'
  ) then
    raise exception 'visibility downgrade did not make project records private';
  end if;

  -- R03(5) PRJ-19/DOWN-19: the existing owner can switch both ways.
  if not public.make_my_archive_public(c.expired_archive_id) then
    raise exception 'downgraded owner could not republish a private project';
  end if;

  if not exists (
    select 1 from public.archives a
    where a.id = c.expired_archive_id and a.is_public
      and a.default_record_visibility = 'public'
  ) or not exists (
    select 1 from public.records r
    where r.id = c.expired_record_id and r.visibility = 'public'
  ) then
    raise exception 'downgraded project publication did not propagate';
  end if;

  if not public.make_my_archive_private(c.expired_archive_id) then
    raise exception 'downgraded owner could not switch visibility back';
  end if;

  -- Direct owner visibility updates must also retain their narrow permission.
  update public.archives set is_public=true, default_record_visibility='public'
  where id=c.expired_archive_id;
  get diagnostics v_rows=row_count;
  if v_rows <> 1 then
    raise exception 'over-capacity owner could not switch project visibility';
  end if;

  begin
    insert into public.records (
      archive_id,
      user_id,
      note,
      visibility
    ) values (
      c.expired_archive_id,
      c.expired_user,
      'expired-new-record-should-fail',
      'private'
    );
    raise exception 'expired account inserted a new cloud record';
  exception when insufficient_privilege then
    null;
  end;

  select cycle.ok, cycle.error_code
  into v_ok, v_error_code
  from public.create_archive_cycle(c.expired_archive_id, now()) as cycle;
  if v_ok is distinct from false or v_error_code is distinct from 'cloud_capacity_exceeded' then
    raise exception 'over-capacity account must not start a new archive cycle';
  end if;

  -- R03(5) MKT-08/13/15/17C: downgrade does not permit manual writes.
  if public.get_user_market_post_limit(c.expired_user) <> 0 then
    raise exception 'downgraded account retained market publishing quota';
  end if;
  if public.end_my_market_post(c.expired_active_market_id) then
    raise exception 'downgraded account manually ended an existing market post';
  end if;
  update public.market_posts set title = 'forbidden downgrade edit'
  where id = c.expired_active_market_id;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'downgraded account edited market content';
  end if;

  begin
    update public.market_posts
    set status = 'active'
    where id = c.expired_ended_market_id;
    get diagnostics v_rows = row_count;
    if v_rows <> 0 then
      raise exception 'expired account reactivated an ended market post';
    end if;
  exception
    when insufficient_privilege then
      null;
    when raise_exception then
      if sqlerrm <> 'membership_inactive' then
        raise;
      end if;
  end;

  delete from public.follows
  where follower_id = c.expired_user
    and following_id = c.other_user;

  if exists (
    select 1
    from public.follows
    where follower_id = c.expired_user
      and following_id = c.other_user
  ) then
    raise exception 'expired account could not remove an existing follow';
  end if;

  select trash.ok, trash.error_code
  into v_ok, v_error_code
  from public.move_record_to_trash(c.expired_record_id) as trash;
  if not coalesce(v_ok, false) then
    raise exception 'expired account could not move a retained record to trash: %', v_error_code;
  end if;

  select restore.ok, restore.error_code
  into v_ok, v_error_code
  from public.restore_record_from_trash(c.expired_record_id) as restore;
  if coalesce(v_ok, false) or v_error_code <> 'membership_inactive' then
    raise exception 'expired account restored cloud content without renewing';
  end if;
end;
$$;

reset role;
-- R03(5) DOWN-25/26/27: at exactly 30MB, recover edit access.
update public.profiles p set storage_used=30000000
from membership_access_test_context c where p.id=c.expired_user;
select set_config('request.jwt.claim.sub',(select expired_user::text from membership_access_test_context),true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$
begin
  if not public.can_edit_own_cloud_record() or not public.can_add_own_cloud_content() then
    raise exception 'downgraded account failed to regain permitted rights at 30MB';
  end if;
  if has_function_privilege('authenticated','public.process_market_membership_downgrades(integer)','EXECUTE') then
    raise exception 'ordinary user can invoke privileged downgrade sweep';
  end if;
end;
$$;
reset role;

-- Reopening Plus must not automatically reactivate ended listings.
update public.user_memberships m set plan='basic',status='active',paid_until=now()+interval '1 year'
from membership_access_test_context c where m.user_id=c.expired_user;
do $$
begin
  if exists (select 1 from public.market_posts mp join membership_access_test_context c
    on mp.user_id=c.expired_user where mp.status='active') then
    raise exception 'renewal automatically reactivated old market posts';
  end if;
end;
$$;
-- PRJ-12/14: an original Free or paid Plus owner may edit existing
-- record text even when their quota is exceeded. New content remains denied.
insert into public.archives(id,user_id,title,category,is_public,system_name)
select '93a30305-0000-4000-8000-000000000011'::uuid,local_user,'Free existing project','other',false,'R03 Free'
from membership_access_test_context
union all
select '93a30305-0000-4000-8000-000000000012'::uuid,cloud_user,'Plus existing project','other',false,'R03 Plus'
from membership_access_test_context;
insert into public.records(id,archive_id,user_id,note,visibility)
select '93a30305-0000-4000-8000-000000000013'::uuid,
  '93a30305-0000-4000-8000-000000000011'::uuid,local_user,'old Free note','private'
from membership_access_test_context
union all
select '93a30305-0000-4000-8000-000000000014'::uuid,
  '93a30305-0000-4000-8000-000000000012'::uuid,cloud_user,'old Plus note','private'
from membership_access_test_context;
update public.profiles p set storage_used=case when p.id=c.local_user then 30000001 else 1000000001 end
from membership_access_test_context c where p.id in (c.local_user,c.cloud_user);
set local role authenticated;
do $$
declare c membership_access_test_context%rowtype;
begin
  select * into c from membership_access_test_context;
  perform set_config('request.jwt.claim.sub',c.local_user::text,true);
  if not public.can_edit_own_cloud_record() or public.can_add_own_cloud_content() then
    raise exception 'over-capacity original Free entitlement is incorrect';
  end if;
  update public.records set note='edited Free note' where id='93a30305-0000-4000-8000-000000000013';
  if not found then raise exception 'over-capacity Free existing record edit denied'; end if;
  perform set_config('request.jwt.claim.sub',c.cloud_user::text,true);
  if not public.can_edit_own_cloud_record() or public.can_add_own_cloud_content() then
    raise exception 'over-capacity Plus entitlement is incorrect';
  end if;
  update public.records set note='edited Plus note' where id='93a30305-0000-4000-8000-000000000014';
  if not found then raise exception 'over-capacity Plus existing record edit denied'; end if;
  update public.records set note='cross-account edit' where id='93a30305-0000-4000-8000-000000000013';
  if found then raise exception 'cross-account record edit permitted'; end if;
end;
$$;
reset role;

-- VID-01 through VID-10: create while Plus, downgrade, retain visibility
-- and deletion, and deny content edits and cross-account private reads.
select set_config('request.jwt.claim.sub',(select cloud_user::text from membership_access_test_context),true);
set local role authenticated;
select set_config('r03.video_card_id',public.create_video_card('R03 video','https://youtu.be/dQw4w9WgXcQ')::text,true);
reset role;
update public.user_memberships m set status='expired',paid_until=now()-interval '1 day'
from membership_access_test_context c where m.user_id=c.cloud_user;
set local role authenticated;
do $$
declare v_id uuid := current_setting('r03.video_card_id')::uuid;
begin
  update public.video_cards set visibility='public' where id=v_id;
  if not found then raise exception 'downgraded owner cannot publish existing video card'; end if;
  begin
    update public.video_cards set title='forbidden video edit' where id=v_id;
    if found then raise exception 'downgraded owner edited video content'; end if;
  exception when insufficient_privilege then
    if sqlerrm <> 'video_card_plus_required' then raise; end if;
  end;
  update public.video_cards set visibility='private' where id=v_id;
  if not found then raise exception 'downgraded owner cannot make video card private'; end if;
end;
$$;
reset role;
select set_config('request.jwt.claim.sub',(select admin_user::text from membership_access_test_context),true);
set local role authenticated;
do $$
begin
  if exists(select 1 from public.video_cards where id=current_setting('r03.video_card_id')::uuid) then
    raise exception 'admin read another owner private video card';
  end if;
end;
$$;
reset role;
select set_config('request.jwt.claim.sub',(select cloud_user::text from membership_access_test_context),true);
set local role authenticated;
do $$
begin
  delete from public.video_cards where id=current_setting('r03.video_card_id')::uuid;
  if not found then raise exception 'downgraded owner cannot delete own video card'; end if;
end;
$$;
reset role;

select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', '', true);

rollback;
