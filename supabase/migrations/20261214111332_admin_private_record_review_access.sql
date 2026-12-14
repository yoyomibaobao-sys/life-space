-- Admin moderation review may read active private and owner-hidden content.
-- Original user-authored record/project edits remain owner-only.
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
      where r.id = p_id
        and r.trashed_at is null
        and r.trash_entry_id is null
        and a.trashed_at is null
        and a.trash_entry_id is null
    );
$$;

revoke all on function public.admin_reviewable_record(uuid) from public, anon, authenticated;
grant execute on function public.admin_reviewable_record(uuid) to authenticated;

create or replace function public.can_access_record(p_record_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.records r
    join public.archives a
      on a.id = r.archive_id
     and a.user_id = r.user_id
    where r.id = p_record_id
      and r.trashed_at is null
      and r.trash_entry_id is null
      and a.trashed_at is null
      and a.trash_entry_id is null
      and (
        auth.uid() = r.user_id
        or public.is_record_effectively_public(r.id)
        or coalesce(public.is_app_admin(auth.uid()), false)
      )
  );
$$;

drop policy if exists admin_review_archives_select on public.archives;
create policy admin_review_archives_select
  on public.archives
  for select
  to authenticated
  using (
    coalesce(public.is_app_admin(auth.uid()), false)
    and trashed_at is null
    and trash_entry_id is null
  );

drop policy if exists review_public_records on public.records;
drop policy if exists admin_review_records_select on public.records;
create policy admin_review_records_select
  on public.records
  for select
  to authenticated
  using (public.admin_reviewable_record(id));

drop policy if exists review_public_media on public.media;
drop policy if exists admin_review_media_select on public.media;
create policy admin_review_media_select
  on public.media
  for select
  to authenticated
  using (
    trashed_at is null
    and trash_entry_id is null
    and public.admin_reviewable_record(record_id)
    and exists (
      select 1
      from public.records r
      where r.id = media.record_id
        and r.user_id = media.user_id
    )
  );

-- The existing Storage media_public_record_select policy delegates to
-- can_read_public_record_media_object(), which now sees the broader
-- admin_reviewable_record() scope while keeping object ownership/path checks.
notify pgrst, 'reload schema';
commit;
