-- Restore private categories for followed media. Preserve existing owner and follow checks.

alter table public.followed_content_categories
  drop constraint followed_content_categories_scope_check,
  add constraint followed_content_categories_scope_check check (scope in ('records', 'experience_cards', 'video_cards'));

alter table public.followed_content_category_assignments
  drop constraint followed_content_category_assignments_scope_check,
  add constraint followed_content_category_assignments_scope_check check (scope in ('records', 'experience_cards', 'video_cards'));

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
    or
    (followed_content_category_assignments.scope = 'video_cards' and exists (
      select 1 from public.video_card_follows vf
      where vf.user_id = (select auth.uid()) and vf.card_id = item_id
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
    or
    (followed_content_category_assignments.scope = 'video_cards' and exists (
      select 1 from public.video_card_follows vf
      where vf.user_id = (select auth.uid()) and vf.card_id = item_id
    ))
  )
);
