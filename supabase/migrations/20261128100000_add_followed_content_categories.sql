-- Private per-user categories for the existing Follow lists.
-- The "records" scope is the existing archive_follows list; experience_cards
-- is the existing experience_card_bookmarks list. Categories never own content.

create table if not exists public.followed_content_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  scope text not null check (scope in ('records', 'experience_cards')),
  name text not null check (
    char_length(btrim(name)) between 1 and 30
    and lower(btrim(name)) <> 'all'
    and btrim(name) <> '全部'
  ),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists followed_content_categories_owner_scope_name_uidx
  on public.followed_content_categories (user_id, scope, lower(btrim(name)));
create index if not exists followed_content_categories_owner_scope_order_idx
  on public.followed_content_categories (user_id, scope, sort_order, created_at);

create table if not exists public.followed_content_category_assignments (
  user_id uuid not null references public.users(id) on delete cascade,
  scope text not null check (scope in ('records', 'experience_cards')),
  item_id uuid not null,
  category_id uuid not null references public.followed_content_categories(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, scope, item_id)
);

create index if not exists followed_content_category_assignments_category_idx
  on public.followed_content_category_assignments (category_id, user_id, scope);

alter table public.followed_content_categories enable row level security;
alter table public.followed_content_category_assignments enable row level security;

drop trigger if exists trg_followed_content_categories_updated_at
  on public.followed_content_categories;
create trigger trg_followed_content_categories_updated_at
before update on public.followed_content_categories
for each row execute function public.set_updated_at();

drop trigger if exists trg_followed_content_category_assignments_updated_at
  on public.followed_content_category_assignments;
create trigger trg_followed_content_category_assignments_updated_at
before update on public.followed_content_category_assignments
for each row execute function public.set_updated_at();

drop policy if exists followed_content_categories_select_own
  on public.followed_content_categories;
create policy followed_content_categories_select_own
on public.followed_content_categories for select
using (user_id = (select auth.uid()));

drop policy if exists followed_content_categories_insert_own
  on public.followed_content_categories;
create policy followed_content_categories_insert_own
on public.followed_content_categories for insert
with check (user_id = (select auth.uid()));

drop policy if exists followed_content_categories_update_own
  on public.followed_content_categories;
create policy followed_content_categories_update_own
on public.followed_content_categories for update
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists followed_content_categories_delete_own
  on public.followed_content_categories;
create policy followed_content_categories_delete_own
on public.followed_content_categories for delete
using (user_id = (select auth.uid()));

drop policy if exists followed_content_category_assignments_select_own
  on public.followed_content_category_assignments;
create policy followed_content_category_assignments_select_own
on public.followed_content_category_assignments for select
using (user_id = (select auth.uid()));

drop policy if exists followed_content_category_assignments_insert_own
  on public.followed_content_category_assignments;
create policy followed_content_category_assignments_insert_own
on public.followed_content_category_assignments for insert
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.followed_content_categories c
    where c.id = category_id
      and c.user_id = (select auth.uid())
      and c.scope = followed_content_category_assignments.scope
  )
  and (
    (followed_content_category_assignments.scope = 'records' and exists (
      select 1 from public.archive_follows af
      where af.user_id = (select auth.uid()) and af.archive_id = item_id
    ))
    or
    (followed_content_category_assignments.scope = 'experience_cards' and exists (
      select 1 from public.experience_card_bookmarks b
      where b.user_id = (select auth.uid()) and b.card_id = item_id
    ))
  )
);

drop policy if exists followed_content_category_assignments_update_own
  on public.followed_content_category_assignments;
create policy followed_content_category_assignments_update_own
on public.followed_content_category_assignments for update
using (user_id = (select auth.uid()))
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.followed_content_categories c
    where c.id = category_id
      and c.user_id = (select auth.uid())
      and c.scope = followed_content_category_assignments.scope
  )
  and (
    (followed_content_category_assignments.scope = 'records' and exists (
      select 1 from public.archive_follows af
      where af.user_id = (select auth.uid()) and af.archive_id = item_id
    ))
    or
    (followed_content_category_assignments.scope = 'experience_cards' and exists (
      select 1 from public.experience_card_bookmarks b
      where b.user_id = (select auth.uid()) and b.card_id = item_id
    ))
  )
);

drop policy if exists followed_content_category_assignments_delete_own
  on public.followed_content_category_assignments;
create policy followed_content_category_assignments_delete_own
on public.followed_content_category_assignments for delete
using (user_id = (select auth.uid()));

revoke all on public.followed_content_categories from anon;
revoke all on public.followed_content_category_assignments from anon;
grant select, insert, update, delete on public.followed_content_categories to authenticated;
grant select, insert, update, delete on public.followed_content_category_assignments to authenticated;
