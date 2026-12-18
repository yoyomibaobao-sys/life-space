-- Keep the derived project-help tag in sync for owners who already have
-- cloud edit capacity. This is narrower than general record_tags write access:
-- only the exact user-sourced "求助" tag is allowed, and only while the
-- owner's own, non-trashed record is marked status_tag = 'help'.
-- Membership, storage, record ownership, and trash checks remain in force.

alter policy record_tags_insert_own_record on public.record_tags
with check (
  (select public.can_edit_own_cloud_record())
  and (
    public.is_user_membership_active((select auth.uid()))
    or (tag_type = 'behavior' and source = 'user')
    or (
      tag_type = 'status'
      and source = 'user'
      and tag = '求助'
      and exists (
        select 1
        from public.records r
        where r.id = record_tags.record_id
          and r.status_tag = 'help'
      )
    )
  )
  and exists (
    select 1
    from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
  )
);

alter policy record_tags_update_own_record on public.record_tags
using (
  (select public.can_edit_own_cloud_record())
  and (
    public.is_user_membership_active((select auth.uid()))
    or (tag_type = 'behavior' and source = 'user')
    or (
      tag_type = 'status'
      and source = 'user'
      and tag = '求助'
      and exists (
        select 1
        from public.records r
        where r.id = record_tags.record_id
          and r.status_tag = 'help'
      )
    )
  )
  and exists (
    select 1
    from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
  )
)
with check (
  (select public.can_edit_own_cloud_record())
  and (
    public.is_user_membership_active((select auth.uid()))
    or (tag_type = 'behavior' and source = 'user')
    or (
      tag_type = 'status'
      and source = 'user'
      and tag = '求助'
      and exists (
        select 1
        from public.records r
        where r.id = record_tags.record_id
          and r.status_tag = 'help'
      )
    )
  )
  and exists (
    select 1
    from public.records r
    join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id
      and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
  )
);

notify pgrst, 'reload schema';
