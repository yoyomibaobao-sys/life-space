-- Keep a removable placeholder after deletion; never copy listing content.
create table public.market_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.market_posts(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, post_id)
);
create index market_favorites_recent on public.market_favorites(user_id, created_at desc, id desc);
create index market_favorites_post on public.market_favorites(post_id);
alter table public.market_favorites enable row level security;
revoke all on public.market_favorites from public, anon, authenticated;
grant select, delete, insert(user_id, post_id) on public.market_favorites to authenticated;

create policy market_favorites_read on public.market_favorites for select to authenticated
  using (user_id = (select auth.uid()));
create policy market_favorites_remove on public.market_favorites for delete to authenticated
  using (user_id = (select auth.uid()));
create policy market_favorites_add on public.market_favorites for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.market_posts p
      where p.id = market_favorites.post_id and p.status = 'active'
        and p.user_id <> (select auth.uid())
    )
  );
