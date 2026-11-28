-- Video cards are lightweight external references. Videos are never uploaded,
-- copied, embedded, or stored by LifeSpace.

create table if not exists public.video_card_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint video_card_categories_name_check
    check (
      char_length(btrim(name)) between 1 and 30
      and btrim(name) <> '全部'
      and lower(btrim(name)) <> 'all'
    )
);

create unique index if not exists video_card_categories_user_name_uidx
  on public.video_card_categories (user_id, lower(btrim(name)));

create index if not exists video_card_categories_user_order_idx
  on public.video_card_categories (user_id, sort_order, created_at, id);

create table if not exists public.video_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  video_url text not null,
  description text,
  source_type text not null default 'original',
  source_credit text,
  visibility text not null default 'private',
  category_id uuid references public.video_card_categories(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint video_cards_title_check
    check (char_length(btrim(title)) between 1 and 120),
  constraint video_cards_description_check
    check (description is null or char_length(description) <= 500),
  constraint video_cards_source_type_check
    check (source_type in ('original', 'quoted')),
  constraint video_cards_source_credit_check
    check (
      (source_type = 'original')
      or (source_type = 'quoted' and char_length(btrim(coalesce(source_credit, ''))) between 1 and 200)
    ),
  constraint video_cards_visibility_check
    check (visibility in ('private', 'public')),
  constraint video_cards_video_url_check
    check (
      char_length(btrim(video_url)) between 1 and 2048
      and (
        video_url ~* '^https://(www[.]|m[.])?youtube[.]com/watch[?].*v=[^&#]+'
        or video_url ~* '^https://(www[.]|m[.])?youtube[.]com/(shorts|live|embed)/[a-z0-9_-]+'
        or video_url ~* '^https://youtu[.]be/[a-z0-9_-]+'
        or video_url ~* '^https://(www[.]|m[.])?bilibili[.]com/video/(bv[a-z0-9]+|av[0-9]+)'
        or video_url ~* '^https://b23[.]tv/[a-z0-9_-]+'
      )
    )
);

create index if not exists video_cards_user_created_idx
  on public.video_cards (user_id, created_at desc, id desc);

create index if not exists video_cards_public_created_idx
  on public.video_cards (created_at desc, id desc)
  where visibility = 'public';

create index if not exists video_cards_category_created_idx
  on public.video_cards (category_id, created_at desc, id desc);

alter table public.video_card_categories enable row level security;
alter table public.video_cards enable row level security;

drop trigger if exists trg_video_card_categories_updated_at
  on public.video_card_categories;
create trigger trg_video_card_categories_updated_at
before update on public.video_card_categories
for each row
execute function public.set_updated_at();

drop trigger if exists trg_video_cards_updated_at
  on public.video_cards;
create trigger trg_video_cards_updated_at
before update on public.video_cards
for each row
execute function public.set_updated_at();

drop policy if exists video_card_categories_select_owner_or_public
  on public.video_card_categories;
drop policy if exists video_card_categories_select_owner
  on public.video_card_categories;
create policy video_card_categories_select_owner
on public.video_card_categories
for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists video_card_categories_insert_owner
  on public.video_card_categories;
create policy video_card_categories_insert_owner
on public.video_card_categories
for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists video_card_categories_update_owner
  on public.video_card_categories;
create policy video_card_categories_update_owner
on public.video_card_categories
for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists video_card_categories_delete_owner
  on public.video_card_categories;
create policy video_card_categories_delete_owner
on public.video_card_categories
for delete
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists video_cards_select_owner_or_public
  on public.video_cards;
create policy video_cards_select_owner_or_public
on public.video_cards
for select
to anon, authenticated
using (
  user_id = (select auth.uid())
  or visibility = 'public'
);

drop policy if exists video_cards_update_owner
  on public.video_cards;
create policy video_cards_update_owner
on public.video_cards
for update
to authenticated
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and (
    category_id is null
    or exists (
      select 1
      from public.video_card_categories as category
      where category.id = video_cards.category_id
        and category.user_id = (select auth.uid())
    )
  )
);

drop policy if exists video_cards_delete_owner
  on public.video_cards;
create policy video_cards_delete_owner
on public.video_cards
for delete
to authenticated
using (user_id = (select auth.uid()));

revoke all on table public.video_card_categories
  from public, anon, authenticated;
revoke all on table public.video_cards
  from public, anon, authenticated;

grant select on table public.video_card_categories
  to authenticated;
grant insert, update, delete on table public.video_card_categories
  to authenticated;
grant select on table public.video_cards
  to anon, authenticated;
grant update, delete on table public.video_cards
  to authenticated;

create or replace function public.create_video_card(
  p_title text,
  p_video_url text,
  p_description text default null,
  p_source_type text default 'original',
  p_source_credit text default null,
  p_visibility text default 'private',
  p_category_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_video_url text := btrim(coalesce(p_video_url, ''));
  v_source_type text := lower(btrim(coalesce(p_source_type, 'original')));
  v_source_credit text := nullif(btrim(coalesce(p_source_credit, '')), '');
  v_visibility text := lower(btrim(coalesce(p_visibility, 'private')));
  v_card_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'video_card_auth_required';
  end if;

  if not private.has_active_plus(v_user_id) then
    raise exception using errcode = 'P0001', message = 'video_card_plus_required';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 120 then
    raise exception using errcode = 'P0001', message = 'video_card_title_invalid';
  end if;

  if char_length(v_video_url) < 1 or char_length(v_video_url) > 2048
     or not (
       v_video_url ~* '^https://(www[.]|m[.])?youtube[.]com/watch[?].*v=[^&#]+'
       or v_video_url ~* '^https://(www[.]|m[.])?youtube[.]com/(shorts|live|embed)/[a-z0-9_-]+'
       or v_video_url ~* '^https://youtu[.]be/[a-z0-9_-]+'
       or v_video_url ~* '^https://(www[.]|m[.])?bilibili[.]com/video/(bv[a-z0-9]+|av[0-9]+)'
       or v_video_url ~* '^https://b23[.]tv/[a-z0-9_-]+'
     ) then
    raise exception using errcode = 'P0001', message = 'video_card_url_unsupported';
  end if;

  if p_description is not null and char_length(p_description) > 500 then
    raise exception using errcode = 'P0001', message = 'video_card_description_invalid';
  end if;

  if v_source_type not in ('original', 'quoted')
     or (v_source_type = 'quoted' and
         (v_source_credit is null or char_length(v_source_credit) > 200)) then
    raise exception using errcode = 'P0001', message = 'video_card_source_invalid';
  end if;

  if v_visibility not in ('private', 'public') then
    raise exception using errcode = 'P0001', message = 'video_card_visibility_invalid';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.video_card_categories as category
    where category.id = p_category_id
      and category.user_id = v_user_id
  ) then
    raise exception using errcode = 'P0001', message = 'video_card_category_forbidden';
  end if;

  insert into public.video_cards (
    user_id, title, video_url, description, source_type,
    source_credit, visibility, category_id
  )
  values (
    v_user_id, v_title, v_video_url, nullif(btrim(coalesce(p_description, '')), ''),
    v_source_type, v_source_credit, v_visibility, p_category_id
  )
  returning id into v_card_id;

  return v_card_id;
end;
$$;

revoke all on function public.create_video_card(text, text, text, text, text, text, uuid)
  from public, anon;
grant execute on function public.create_video_card(text, text, text, text, text, text, uuid)
  to authenticated;

comment on table public.video_cards is
  'User-created references to external YouTube/Bilibili videos. Video bytes are never uploaded or hosted by LifeSpace.';
comment on table public.video_card_categories is
  'Owner-managed flat categories for video cards. Deleting a category leaves its cards intact and unclassified.';
comment on column public.video_cards.visibility is
  'private cards are owner-only; public cards appear in the Experience section.';
