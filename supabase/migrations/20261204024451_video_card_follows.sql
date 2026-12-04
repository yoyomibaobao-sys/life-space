create table public.video_card_follows (
  user_id uuid not null references public.users(id) on delete cascade,
  card_id uuid not null references public.video_cards(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, card_id)
);
create index video_card_follows_card_idx on public.video_card_follows(card_id);
alter table public.video_card_follows enable row level security;
revoke all on public.video_card_follows from public, anon, authenticated;
grant select, insert, delete on public.video_card_follows to authenticated;
create policy read_own on public.video_card_follows for select to authenticated using (user_id = (select auth.uid()));
create policy remove_own on public.video_card_follows for delete to authenticated using (user_id = (select auth.uid()));
create policy follow_public on public.video_card_follows for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.video_cards v where v.id = card_id and v.visibility = 'public' and v.user_id <> (select auth.uid())
  )
);
