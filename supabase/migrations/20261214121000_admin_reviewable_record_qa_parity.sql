-- Match production's administrator review predicate to the QA-verified boundary.
-- Administrators can review eligible public records, but not owner-hidden records.
begin;

create or replace function public.admin_reviewable_record(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_app_admin(auth.uid()), false)
    and exists (
      select 1
      from public.records r
      join public.archives a
        on a.id = r.archive_id
       and a.user_id = r.user_id
      left join public.record_moderation_states s
        on s.record_id = r.id
      where r.id = p_id
        and r.visibility = 'public'
        and a.is_public is true
        and a.user_id <> auth.uid()
        and r.trashed_at is null
        and r.trash_entry_id is null
        and a.trashed_at is null
        and a.trash_entry_id is null
        and (
          coalesce(s.is_hidden, false) is false
          or public.is_app_admin(s.hidden_by)
        )
    );
$$;

revoke all on function public.admin_reviewable_record(uuid) from public, anon, authenticated;
grant execute on function public.admin_reviewable_record(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
