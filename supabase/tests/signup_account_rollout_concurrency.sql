-- LOCAL SUPABASE ONLY. Run as supabase_admin so dblink can overlap formal
-- numbering and repeated claims against their database locks.

\set ON_ERROR_STOP on

create extension if not exists dblink schema extensions;

drop table if exists public.signup_account_rollout_test_context;
create table public.signup_account_rollout_test_context (
  user_one uuid not null,
  user_two uuid not null
);

revoke all on public.signup_account_rollout_test_context
  from public, anon, authenticated;

insert into public.signup_account_rollout_test_context
values (gen_random_uuid(), gen_random_uuid());

update private.signup_rollout_state
set
  account_class = 'a',
  last_registration_sequence = 0,
  trial_slots_granted = 0,
  trial_grants_enabled = false,
  updated_at = now()
where singleton;

update private.cloud_trial_settings
set
  storage_limit_bytes = 30000000,
  trial_duration_days = 90,
  handling_period_days = 30,
  platform_storage_pause_bytes = 700000000,
  claims_enabled = true,
  updated_at = now()
where singleton;

create or replace function public.signup_account_rollout_test_attempt(
  p_user_id uuid,
  p_email text,
  p_hold_seconds double precision
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_account_number text;
  v_trial_slot integer;
begin
  select created_account_number, granted_trial_slot
  into v_account_number, v_trial_slot
  from private.initialize_new_account(p_user_id, p_email, now());

  perform pg_catalog.pg_sleep(greatest(coalesce(p_hold_seconds, 0), 0));

  return format(
    '%s:%s',
    v_account_number,
    coalesce(v_trial_slot::text, 'none')
  );
end;
$$;

select extensions.dblink_connect(
  'signup_rollout_one',
  'dbname=postgres user=postgres'
);
select extensions.dblink_connect(
  'signup_rollout_two',
  'dbname=postgres user=postgres'
);

select extensions.dblink_send_query(
  'signup_rollout_one',
  format(
    'select public.signup_account_rollout_test_attempt(%L::uuid, %L, 2)',
    c.user_one,
    'signup-rollout-one@example.test'
  )
)
from public.signup_account_rollout_test_context as c;

select extensions.dblink_send_query(
  'signup_rollout_two',
  format(
    'select public.signup_account_rollout_test_attempt(%L::uuid, %L, 0)',
    c.user_two,
    'signup-rollout-two@example.test'
  )
)
from public.signup_account_rollout_test_context as c;

create temporary table signup_rollout_results (result text not null);
insert into signup_rollout_results
select *
from extensions.dblink_get_result('signup_rollout_one') as r(result text);
insert into signup_rollout_results
select *
from extensions.dblink_get_result('signup_rollout_two') as r(result text);

do $$
declare
  c public.signup_account_rollout_test_context%rowtype;
  v_year integer := extract(year from now() at time zone 'UTC')::integer;
begin
  select * into c from public.signup_account_rollout_test_context;

  if (
    select count(*)
    from public.users as u
    where u.id in (c.user_one, c.user_two)
      and not u.is_internal_test
      and u.registration_sequence in (1, 2)
      and u.account_number in (
        format('LSa%s001', v_year),
        format('LSa%s002', v_year)
      )
      and u.signup_trial_slot is null
      and u.signup_trial_granted_at is null
      and not u.cloud_enabled
  ) <> 2 then
    raise exception 'concurrent numbering did not create two local-free formal accounts';
  end if;

  if (
    select count(distinct u.registration_sequence)
    from public.users as u
    where u.id in (c.user_one, c.user_two)
  ) <> 2 then
    raise exception 'concurrent numbering produced a duplicate rank';
  end if;

  if exists (
    select 1
    from public.user_memberships as m
    where m.user_id in (c.user_one, c.user_two)
  ) then
    raise exception 'registration still created an automatic membership';
  end if;

  if (
    select count(*)
    from public.profiles as p
    where p.id in (c.user_one, c.user_two)
      and p.storage_limit = 30000000
  ) <> 2 then
    raise exception 'formal accounts did not start with long-term 30MB capacity';
  end if;

  if (
    select s.last_registration_sequence
    from private.signup_rollout_state as s
    where s.singleton
  ) <> 2 then
    raise exception 'formal account sequence is incorrect after concurrency';
  end if;
end;
$$;

select extensions.dblink_disconnect('signup_rollout_one');
select extensions.dblink_disconnect('signup_rollout_two');

-- Retrying account initialization must not consume a second number.
select *
from private.initialize_new_account(
  (select user_one from public.signup_account_rollout_test_context),
  'signup-rollout-one@example.test',
  now()
);

do $$
begin
  if (
    select last_registration_sequence
    from private.signup_rollout_state
    where singleton
  ) <> 2 then
    raise exception 'idempotent account retry consumed another rank';
  end if;
end;
$$;

-- Add matching confirmed Auth identities. The auth trigger takes the
-- initializer idempotency path because the public account rows already exist.
insert into auth.users (
  id,
  aud,
  role,
  email,
  email_confirmed_at,
  created_at,
  updated_at
)
select
  fixture.user_id,
  'authenticated',
  'authenticated',
  fixture.email,
  now(),
  now(),
  now()
from public.signup_account_rollout_test_context as c
cross join lateral (
  values
    (c.user_one, 'signup-rollout-one@example.test'),
    (c.user_two, 'signup-rollout-two@example.test')
) as fixture(user_id, email);

create or replace function public.cloud_trial_claim_test_attempt(
  p_user_id uuid,
  p_hold_seconds double precision
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_ok boolean;
  v_already_claimed boolean;
  v_trial_ends_at timestamptz;
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  select c.ok, c.already_claimed, c.trial_ends_at
  into v_ok, v_already_claimed, v_trial_ends_at
  from public.claim_my_cloud_trial() as c;

  perform pg_catalog.pg_sleep(greatest(coalesce(p_hold_seconds, 0), 0));

  return format(
    '%s:%s:%s',
    coalesce(v_ok::text, 'null'),
    coalesce(v_already_claimed::text, 'null'),
    coalesce(v_trial_ends_at::text, 'null')
  );
end;
$$;

select extensions.dblink_connect(
  'cloud_trial_claim_one',
  'dbname=postgres user=postgres'
);
select extensions.dblink_connect(
  'cloud_trial_claim_two',
  'dbname=postgres user=postgres'
);

select extensions.dblink_send_query(
  'cloud_trial_claim_one',
  format(
    'select public.cloud_trial_claim_test_attempt(%L::uuid, 2)',
    c.user_one
  )
)
from public.signup_account_rollout_test_context as c;

select extensions.dblink_send_query(
  'cloud_trial_claim_two',
  format(
    'select public.cloud_trial_claim_test_attempt(%L::uuid, 0)',
    c.user_one
  )
)
from public.signup_account_rollout_test_context as c;

create temporary table cloud_trial_claim_results (result text not null);
insert into cloud_trial_claim_results
select *
from extensions.dblink_get_result('cloud_trial_claim_one') as r(result text);
insert into cloud_trial_claim_results
select *
from extensions.dblink_get_result('cloud_trial_claim_two') as r(result text);

do $$
declare
  c public.signup_account_rollout_test_context%rowtype;
begin
  select * into c from public.signup_account_rollout_test_context;

  -- Both concurrent attempts must fail without creating or mutating account data,
  -- even with the old claims_enabled fixture deliberately set true.
  if exists (select 1 from private.cloud_trial_claims where user_id = c.user_one)
    or exists (select 1 from public.user_memberships where user_id = c.user_one) then
    raise exception 'retired concurrent claim created legacy membership data';
  end if;
  if (select count(*) from cloud_trial_claim_results where result like 'false:%') <> 2 then
    raise exception 'retired concurrent claims were not both rejected';
  end if;
end;
$$;

select extensions.dblink_disconnect('cloud_trial_claim_one');
select extensions.dblink_disconnect('cloud_trial_claim_two');

-- Seed a historical legacy claim directly in this isolated test database.
-- Keep legacy lifecycle/expiry/notification tests independent from new signup.
insert into private.cloud_trial_claims
  (user_id, claimed_at, trial_ends_at, cleanup_due_at, storage_limit_bytes, market_post_limit)
select user_one, now(), now() + interval '90 days', now() + interval '120 days',
  30000000, 3 from public.signup_account_rollout_test_context;
insert into public.user_memberships
  (user_id, plan, status, trial_started_at, trial_ends_at, storage_limit_bytes, base_market_post_limit)
select user_id, 'trial', 'trialing', claimed_at, trial_ends_at, storage_limit_bytes, market_post_limit
from private.cloud_trial_claims
where user_id = (select user_one from public.signup_account_rollout_test_context);
update public.users set cloud_enabled = true
where id = (select user_one from public.signup_account_rollout_test_context);

do $$
declare
  v_id uuid := (select user_one from public.signup_account_rollout_test_context);
begin
  perform set_config('request.jwt.claim.sub', v_id::text, true);
  if not exists (select 1 from public.claim_my_cloud_trial() c
    where c.ok and c.already_claimed)
    or (select count(*) from private.cloud_trial_claims where user_id=v_id) <> 1 then
    raise exception 'historical claim readback was not preserved';
  end if;
end;
$$;

-- A confirmed paid term permanently excludes a formal account from claiming
-- the one-time free trial, even when it does not currently have active access.
insert into public.membership_payments (
  user_id,
  plan,
  status,
  amount,
  currency,
  payment_method
)
select
  user_two,
  'basic',
  'confirmed',
  64,
  'CNY',
  'manual'
from public.signup_account_rollout_test_context;

do $$
declare
  c public.signup_account_rollout_test_context%rowtype;
  v_ok boolean;
  v_reason text;
begin
  select * into c from public.signup_account_rollout_test_context;
  perform set_config('request.jwt.claim.sub', c.user_two::text, true);

  select claim.ok, claim.reason
  into v_ok, v_reason
  from public.claim_my_cloud_trial() as claim;

  if coalesce(v_ok, false) or v_reason <> 'paid_membership_history' then
    raise exception 'confirmed paid history did not block a later free-trial claim';
  end if;

  if exists (
    select 1 from private.cloud_trial_claims as claim
    where claim.user_id = c.user_two
  ) then
    raise exception 'paid-history rejection still consumed a trial claim';
  end if;
end;
$$;

delete from public.membership_payments
where user_id = (select user_two from public.signup_account_rollout_test_context);

-- Historical claim plus a retired new claim at the old 30 MB
-- safety line. Registration remains intact while only the second claim pauses.
update private.cloud_trial_settings
set platform_storage_pause_bytes = 30000000,
    updated_at = now()
where singleton;

do $$
declare
  c public.signup_account_rollout_test_context%rowtype;
  v_ok boolean;
  v_reason text;
begin
  select * into c from public.signup_account_rollout_test_context;
  perform set_config('request.jwt.claim.sub', c.user_two::text, true);

  select claim.ok, claim.reason
  into v_ok, v_reason
  from public.claim_my_cloud_trial() as claim;

  if coalesce(v_ok, false) or v_reason <> 'claims_disabled' then
    raise exception 'retired claim did not remain blocked under storage pressure';
  end if;

  if not exists (
    select 1
    from public.users as u
    where u.id = c.user_two
      and not u.cloud_enabled
      and u.account_number is not null
  ) then
    raise exception 'paused claim modified or removed the formal account';
  end if;
end;
$$;

-- R03(5): old trial deadlines must not enqueue deletions or send obsolete
-- countdown notices. Preserve both the historical claim and actual content.
update private.cloud_trial_claims as claim
set claimed_at=now()-interval '181 days',
    trial_ends_at=now()-interval '91 days',
    cleanup_due_at=now()-interval '1 day',
    cleanup_started_at=null, cleanup_completed_at=null,
    cleanup_last_attempt_at=null, cleanup_attempt_count=0,
    cleanup_last_error_code=null, updated_at=now()
where claim.user_id=(select user_one from public.signup_account_rollout_test_context);

update public.user_memberships as membership
set status='expired',trial_started_at=claim.claimed_at,
    trial_ends_at=claim.trial_ends_at,updated_at=now()
from private.cloud_trial_claims claim
where membership.user_id=claim.user_id
  and claim.user_id=(select user_one from public.signup_account_rollout_test_context);

-- Use fixed, synthetic fixture identifiers in the disposable database.
insert into public.archives(id,user_id,title,category,is_public,system_name)
select '93a30305-0000-4000-8000-000000000001'::uuid,user_one,
       'R03 historical trial preservation','other',false,'R03 history'
from public.signup_account_rollout_test_context;

insert into public.records(id,archive_id,user_id,note,visibility)
select '93a30305-0000-4000-8000-000000000002'::uuid,
       '93a30305-0000-4000-8000-000000000001'::uuid,
       user_one,'R03 historical note','private'
from public.signup_account_rollout_test_context;

do $$
declare
  c public.signup_account_rollout_test_context%rowtype;
  before_claim jsonb;
  after_claim jsonb;
  before_jobs bigint;
  before_notices bigint;
  result jsonb;
begin
  select * into c from public.signup_account_rollout_test_context;
  select to_jsonb(claim) into before_claim from private.cloud_trial_claims claim
    where claim.user_id=c.user_one;
  select count(*) into before_jobs from public.storage_deletion_jobs where owner_user_id=c.user_one;
  select count(*) into before_notices from public.notifications where user_id=c.user_one;
  for attempt in 1..2 loop
    result:=public.process_cloud_trial_lifecycle(25);
    if coalesce((result->>'cleanup_started')::integer,-1)<>0
      or coalesce((result->>'cleanup_completed')::integer,-1)<>0
      or coalesce((result->>'notifications_created')::integer,-1)<>0 then
      raise exception 'retired lifecycle executed old cleanup/notification';
    end if;
  end loop;
  select to_jsonb(claim) into after_claim from private.cloud_trial_claims claim
    where claim.user_id=c.user_one;
  if before_claim is distinct from after_claim then
    raise exception 'retired lifecycle changed historical claim ledger';
  end if;
  if not exists(select 1 from public.archives where id='93a30305-0000-4000-8000-000000000001'
    and title='R03 historical trial preservation')
    or not exists(select 1 from public.records where id='93a30305-0000-4000-8000-000000000002'
    and note='R03 historical note') then
    raise exception 'retired lifecycle deleted historical project or record';
  end if;
  if before_jobs<>(select count(*) from public.storage_deletion_jobs where owner_user_id=c.user_one)
    or before_notices<>(select count(*) from public.notifications where user_id=c.user_one) then
    raise exception 'retired lifecycle created deletion jobs or stale notices';
  end if;
  perform set_config('request.jwt.claim.sub',c.user_one::text,true);
  if not exists(select 1 from public.get_my_membership() m where m.storage_limit_bytes=30000000) then
    raise exception 'historical trial owner did not return to long-term Free capacity';
  end if;
  if has_function_privilege('authenticated','public.process_cloud_trial_lifecycle(integer)','EXECUTE') then
    raise exception 'ordinary account may execute privileged maintenance RPC';
  end if;
end;
$$;

-- Clean up only the explicitly-created test fixture rows.
delete from public.records where id='93a30305-0000-4000-8000-000000000002';
delete from public.archives where id='93a30305-0000-4000-8000-000000000001';

delete from public.user_memberships
where user_id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);
delete from private.cloud_trial_claims
where user_id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);
delete from public.notifications
where user_id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);
delete from public.profiles
where id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);
delete from public.users
where id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);
delete from auth.users
where id in (
  select user_one from public.signup_account_rollout_test_context
  union all
  select user_two from public.signup_account_rollout_test_context
);

update private.signup_rollout_state
set
  account_class = 'a',
  last_registration_sequence = 0,
  trial_slots_granted = 0,
  trial_grants_enabled = false,
  updated_at = now()
where singleton;

update private.cloud_trial_settings
set
  platform_storage_pause_bytes = 700000000,
  claims_enabled = false,
  updated_at = now()
where singleton;

drop function public.cloud_trial_claim_test_attempt(uuid, double precision);
drop function public.signup_account_rollout_test_attempt(uuid, text, double precision);
drop table public.signup_account_rollout_test_context;
