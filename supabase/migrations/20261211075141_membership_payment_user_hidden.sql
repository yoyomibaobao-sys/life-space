-- Account-scoped display preference only. Financial orders remain immutable to buyers.
create table public.membership_payment_hidden (
  order_id uuid primary key references public.membership_payments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  hidden_at timestamptz not null default now()
);
alter table public.membership_payment_hidden enable row level security;
revoke all on public.membership_payment_hidden from public, anon, authenticated;
grant select on public.membership_payment_hidden to authenticated;
grant insert (order_id, user_id) on public.membership_payment_hidden to authenticated;
create policy membership_payment_hidden_read_own
  on public.membership_payment_hidden for select to authenticated
  using (user_id = (select auth.uid()));
create policy membership_payment_hidden_insert_own_canceled
  on public.membership_payment_hidden for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.membership_payments p
      where p.id = membership_payment_hidden.order_id and p.user_id = (select auth.uid())
        and p.status = 'canceled'
    )
  );
create index membership_payment_hidden_user_idx on public.membership_payment_hidden(user_id);
-- Security invoker retains both source tables' RLS. Explicit owner check also excludes admin's other orders.
-- A later status change (e.g. confirmed) always makes the order visible again.
create view public.my_visible_membership_payments with (security_invoker = true) as
  select p.* from public.membership_payments p
  where p.user_id = (select auth.uid())
    and (p.status is distinct from 'canceled' or not exists (
      select 1 from public.membership_payment_hidden h
      where h.order_id = p.id and h.user_id = p.user_id
    ));
revoke all on public.my_visible_membership_payments from public, anon, authenticated;
grant select on public.my_visible_membership_payments to authenticated;
