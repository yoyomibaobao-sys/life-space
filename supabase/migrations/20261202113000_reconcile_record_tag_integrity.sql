-- Reconcile PR127's user-created behavior tags with the newer R03(5) edit entitlement.
-- Original Free retains record editing; over-quota downgraded Free is read-only.
-- The previous paid tag rights and owner/delete isolation are retained.
alter policy record_tags_insert_own_record on public.record_tags
with check (
  (select public.can_edit_own_cloud_record())
  and (public.is_user_membership_active((select auth.uid())) or (tag_type = 'behavior' and source = 'user'))
  and exists (
    select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and r.trash_entry_id is null
      and a.trashed_at is null and a.trash_entry_id is null
  )
);
alter policy record_tags_update_own_record on public.record_tags
using (
  (select public.can_edit_own_cloud_record())
  and (public.is_user_membership_active((select auth.uid())) or (tag_type = 'behavior' and source = 'user'))
  and exists (
    select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and r.trash_entry_id is null
      and a.trashed_at is null and a.trash_entry_id is null
  )
)
with check (
  (select public.can_edit_own_cloud_record())
  and (public.is_user_membership_active((select auth.uid())) or (tag_type = 'behavior' and source = 'user'))
  and exists (
    select 1 from public.records r join public.archives a on a.id = r.archive_id
    where r.id = record_tags.record_id and r.user_id = (select auth.uid())
      and a.user_id = (select auth.uid())
      and r.trashed_at is null and r.trash_entry_id is null
      and a.trashed_at is null and a.trash_entry_id is null
  )
);
notify pgrst, 'reload schema';
