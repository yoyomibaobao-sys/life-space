-- Administrators cannot read private projects, private records, or their media.
-- Admin review remains limited to eligible public content.
begin;

create or replace function public.may_view_archive(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.archive_unrestricted(p_id)
    or exists (
      select 1
      from public.archives a
      where a.id = p_id
        and a.user_id = auth.uid()
    )
    or (
      coalesce(public.is_app_admin(auth.uid()), false)
      and exists (
        select 1
        from public.archives a
        where a.id = p_id
          and a.is_public is true
          and a.trashed_at is null
          and a.trash_entry_id is null
      )
    );
$$;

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
        or public.admin_reviewable_record(r.id)
      )
  );
$$;

drop policy if exists admin_review_archives_select on public.archives;

drop policy if exists admin_review_records_select on public.records;
drop policy if exists admin_read_records_select on public.records;
drop policy if exists review_public_records on public.records;
create policy review_public_records
  on public.records
  for select
  to authenticated
  using (public.admin_reviewable_record(id));

drop policy if exists admin_review_media_select on public.media;
drop policy if exists admin_read_media_select on public.media;
drop policy if exists review_public_media on public.media;
create policy review_public_media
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

create or replace function public.can_read_public_record_media_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_object_name is not null
    and exists (
      select 1
      from public.media m
      join public.records r on r.id = m.record_id
      join public.archives a on a.id = r.archive_id
      where m.trashed_at is null
        and m.trash_entry_id is null
        and m.user_id = r.user_id
        and exists (
          select 1
          from storage.objects o
          where o.bucket_id = 'media'
            and o.name = p_object_name
            and o.owner_id = m.user_id::text
        )
        and a.id = r.archive_id
        and (
          public.is_record_effectively_public(r.id)
          or public.admin_reviewable_record(r.id)
        )
        and (
          coalesce(
            nullif(btrim(m.storage_path), ''),
            public.media_object_path_from_public_url(m.url)
          ) = p_object_name
          or coalesce(
            nullif(btrim(m.thumb_path), ''),
            public.media_object_path_from_public_url(m.thumb_url)
          ) = p_object_name
        )
    );
$$;

drop function if exists public.admin_can_read_record(uuid);

notify pgrst, 'reload schema';
commit;
