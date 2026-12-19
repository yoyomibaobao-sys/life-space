alter table public.experience_cards
  add column if not exists view_count bigint not null default 0;

alter table public.experience_cards
  drop constraint if exists experience_cards_view_count_nonnegative;
alter table public.experience_cards
  add constraint experience_cards_view_count_nonnegative
  check (view_count >= 0);

create or replace function public.increment_experience_card_view_count(p_card_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  current_count bigint;
begin
  select c.user_id, c.view_count
    into owner_id, current_count
  from public.experience_cards as c
  join public.archives as a on a.id = c.archive_id
  where c.id = p_card_id
    and public.is_experience_card_public(c.id)
    and c.status = 'published'
    and a.is_public = true
    and a.trashed_at is null;

  if not found then
    return null;
  end if;

  if auth.uid() is not null and auth.uid() = owner_id then
    return current_count;
  end if;

  update public.experience_cards
  set view_count = view_count + 1
  where id = p_card_id
  returning view_count into current_count;

  return current_count;
end;
$$;

revoke all on function public.increment_experience_card_view_count(uuid) from public;
grant execute on function public.increment_experience_card_view_count(uuid)
  to anon, authenticated, service_role;

create or replace function public.increment_archive_view_count(p_archive_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  current_count integer;
begin
  select a.user_id, coalesce(a.view_count, 0)
    into owner_id, current_count
  from public.archives as a
  where a.id = p_archive_id
    and public.archive_unrestricted(a.id)
    and a.trash_entry_id is null
    and a.is_public is true
    and a.trashed_at is null;

  if not found then return 0; end if;
  if auth.uid() is not null and auth.uid() = owner_id then return current_count; end if;

  update public.archives
  set view_count = coalesce(view_count, 0) + 1
  where id = p_archive_id
  returning view_count into current_count;
  return current_count;
end;
$$;

create or replace function public.increment_market_post_view_count(p_market_post_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
  current_count integer;
begin
  select p.user_id, coalesce(p.view_count, 0)
    into owner_id, current_count
  from public.market_posts as p
  where p.id = p_market_post_id
    and public.can_access_market_post(p.id)
    and p.status = 'active';

  if not found then return 0; end if;
  if auth.uid() is not null and auth.uid() = owner_id then return current_count; end if;

  update public.market_posts
  set view_count = coalesce(view_count, 0) + 1
  where id = p_market_post_id
  returning view_count into current_count;
  return current_count;
end;
$$;

revoke all on function public.increment_market_post_view_count(uuid) from public;
grant execute on function public.increment_market_post_view_count(uuid)
  to anon, authenticated, service_role;
