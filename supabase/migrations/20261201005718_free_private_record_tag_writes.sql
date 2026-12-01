-- Free registered owners may manage their own user-created behavior tags.
-- Preserve existing paid-member permissions and all read/delete policies.
-- Keep the registered-content quota guard for Free, and never grant writes to
-- someone else's records, trashed records, or trashed archives.
alter policy record_tags_insert_own_record on public.record_tags
with check (
  (
    public.is_user_membership_active((select auth.uid()))
    or (
      tag_type = 'behavior' and source = 'user'
      and (select public.can_add_own_cloud_content())
    )
  )
  and exists (
    select 1 from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and a.trashed_at is null
  )
);

alter policy record_tags_update_own_record on public.record_tags
using (
  (
    public.is_user_membership_active((select auth.uid()))
    or (tag_type = 'behavior' and source = 'user'
      and (select public.can_add_own_cloud_content()))
  )
  and exists (
    select 1 from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and a.trashed_at is null
  )
)
with check (
  (
    public.is_user_membership_active((select auth.uid()))
    or (tag_type = 'behavior' and source = 'user'
      and (select public.can_add_own_cloud_content()))
  )
  and exists (
    select 1 from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and a.trashed_at is null
  )
);
