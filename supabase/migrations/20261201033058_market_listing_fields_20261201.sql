begin;

-- Additive only: old posts and old clients retain their original location_text,
-- type/category identities, media references, quota and ownership policies.
alter table public.market_posts
  add column if not exists price_text text,
  add column if not exists transaction_methods text[] not null default '{}'::text[],
  add column if not exists transaction_place text,
  add column if not exists country_name text,
  add column if not exists region_name text,
  add column if not exists city_name text,
  add column if not exists published_at timestamptz;

alter table public.market_posts
  add constraint market_posts_transaction_methods_check
  check (transaction_methods <@ array['pickup','courier','delivery_to_place']::text[]
    and array_position(transaction_methods, null) is null
    and cardinality(transaction_methods) <= 3);

-- Only validate new titles and intentionally changed titles, not unrelated
-- lifecycle operations on a historical row. Existing category/type constraints
-- already enforce the stable four type IDs and valid category IDs.
create function public.validate_market_listing_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if nullif(btrim(new.title), '') is null then
      raise exception 'market_title_required' using errcode = '23514';
    end if;
  elsif new.title is distinct from old.title then
    if nullif(btrim(new.title), '') is null then
      raise exception 'market_title_required' using errcode = '23514';
    end if;
  end if;
  if new.post_type not in ('offer', 'wanted') then
    new.price_text := null;
  else
    new.price_text := nullif(btrim(new.price_text), '');
  end if;
  new.transaction_place := nullif(btrim(new.transaction_place), '');
  return new;
end;
$$;

revoke execute on function public.validate_market_listing_fields() from public;
create trigger trg_validate_market_listing_fields
before insert or update of title, post_type, price_text, transaction_place
on public.market_posts
for each row execute function public.validate_market_listing_fields();

-- A view counter must not make an otherwise unchanged listing look edited.
-- Preserve the existing end/republication timestamp behavior and function ACL.
create or replace function public.set_market_posts_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (to_jsonb(new) - array['view_count', 'updated_at', 'published_at']) is distinct from
     (to_jsonb(old) - array['view_count', 'updated_at', 'published_at']) then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  if new.status = 'ended' and old.status is distinct from 'ended' then
    new.ended_at := now();
  end if;
  if new.status = 'active' and old.status = 'ended' then
    new.ended_at := null;
  end if;
  return new;
end;
$$;

-- Older market rows were already published at creation. Preserve their original
-- publication time without making the historical listing look newly edited.
update public.market_posts
set published_at = created_at
where published_at is null;

alter table public.market_posts
  alter column published_at set default now();

-- Publication time is server-owned: set on creation, refresh on re-publish,
-- and preserve it on ending or ordinary edits. Clients cannot backdate it.
create or replace function public.set_market_posts_published_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.published_at := clock_timestamp();
  elsif new.status = 'active' and old.status = 'ended' then
    new.published_at := clock_timestamp();
  else
    new.published_at := old.published_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_market_posts_published_at() from public;
drop trigger if exists trg_market_posts_published_at on public.market_posts;
create trigger trg_market_posts_published_at
before insert or update of status, published_at
on public.market_posts
for each row execute function public.set_market_posts_published_at();

-- A formerly public listing may be visited through its stable share link after
-- ending. All source-record, media provenance, owner and moderation checks are
-- identical to the prior functions. The public feed and new-comment policy
-- continue to require active status. CREATE OR REPLACE preserves existing ACLs.

create or replace function public.can_access_market_post(
  p_market_post_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.market_posts mp
    where mp.id = p_market_post_id
      and (
        mp.user_id = auth.uid()
        or (
          (mp.status = 'active' or (mp.status = 'ended' and mp.published_at is not null))
          and (
            mp.source_record_id is null
            or public.is_record_effectively_public(mp.source_record_id)
          )
        )
      )
  );
$$;

create or replace function public.can_access_market_media(
  p_market_media_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.market_media mm
    join public.market_posts mp
      on mp.id = mm.market_post_id
     and mp.user_id = mm.user_id
    where mm.id = p_market_media_id
      and (
        -- Owner may read their own market-media metadata, even if a stored
        -- reference becomes stale. The Storage bytes gate remains separate.
        mp.user_id = auth.uid()
        or (
          (
            (
              mm.source_media_id is not null
          and exists (
            select 1
            from public.media m
            left join public.records r
              on r.id = m.record_id
            left join public.archives a
              on a.id = r.archive_id
            where m.id = mm.source_media_id
              and m.user_id = mm.user_id
              and m.trashed_at is null
              and m.trash_entry_id is null
              and (
                m.record_id is null
                or (
                  r.id is not null
                  and r.user_id = m.user_id
                  and a.id is not null
                  and a.user_id = m.user_id
                )
              )
              and (
                mm.source_record_id is null
                or mm.source_record_id = m.record_id
              )
              and coalesce(
                nullif(btrim(mm.path), ''),
                public.media_object_path_from_public_url(mm.url),
                nullif(btrim(m.storage_path), ''),
                public.media_object_path_from_public_url(m.url)
              ) = coalesce(
                nullif(btrim(m.storage_path), ''),
                public.media_object_path_from_public_url(m.url)
              )
              and coalesce(
                nullif(btrim(mm.thumb_path), ''),
                public.media_object_path_from_public_url(mm.thumb_url),
                nullif(btrim(m.thumb_path), ''),
                public.media_object_path_from_public_url(m.thumb_url)
              ) is not distinct from coalesce(
                nullif(btrim(m.thumb_path), ''),
                public.media_object_path_from_public_url(m.thumb_url)
              )
              and exists (
                select 1
                from storage.objects main_object
                where main_object.bucket_id = 'media'
                  and main_object.name = coalesce(
                    nullif(btrim(m.storage_path), ''),
                    public.media_object_path_from_public_url(m.url)
                  )
                  and main_object.owner_id = m.user_id::text
              )
              and (
                coalesce(
                  nullif(btrim(m.thumb_path), ''),
                  public.media_object_path_from_public_url(m.thumb_url)
                ) is null
                or exists (
                  select 1
                  from storage.objects thumb_object
                  where thumb_object.bucket_id = 'media'
                    and thumb_object.name = coalesce(
                      nullif(btrim(m.thumb_path), ''),
                      public.media_object_path_from_public_url(m.thumb_url)
                    )
                    and thumb_object.owner_id = m.user_id::text
                )
              )
          )
        )
        or (
          mm.source_media_id is null
          and mm.source_record_id is not null
          and exists (
            select 1
            from public.records r
            join public.archives a
              on a.id = r.archive_id
             and a.user_id = r.user_id
            join public.media m
              on m.record_id = r.id
             and m.user_id = r.user_id
            where r.id = mm.source_record_id
              and r.user_id = mm.user_id
              and a.user_id = mm.user_id
              and m.trashed_at is null
              and m.trash_entry_id is null
              and coalesce(
                nullif(btrim(mm.path), ''),
                public.media_object_path_from_public_url(mm.url)
              ) is not null
              and coalesce(
                nullif(btrim(mm.path), ''),
                public.media_object_path_from_public_url(mm.url)
              ) = coalesce(
                nullif(btrim(m.storage_path), ''),
                public.media_object_path_from_public_url(m.url)
              )
              and coalesce(
                nullif(btrim(mm.thumb_path), ''),
                public.media_object_path_from_public_url(mm.thumb_url)
              ) is not distinct from coalesce(
                nullif(btrim(m.thumb_path), ''),
                public.media_object_path_from_public_url(m.thumb_url)
              )
              and exists (
                select 1
                from storage.objects main_object
                where main_object.bucket_id = 'media'
                  and main_object.name = coalesce(
                    nullif(btrim(m.storage_path), ''),
                    public.media_object_path_from_public_url(m.url)
                  )
                  and main_object.owner_id = r.user_id::text
              )
              and (
                coalesce(
                  nullif(btrim(m.thumb_path), ''),
                  public.media_object_path_from_public_url(m.thumb_url)
                ) is null
                or exists (
                  select 1
                  from storage.objects thumb_object
                  where thumb_object.bucket_id = 'media'
                    and thumb_object.name = coalesce(
                      nullif(btrim(m.thumb_path), ''),
                      public.media_object_path_from_public_url(m.thumb_url)
                    )
                    and thumb_object.owner_id = r.user_id::text
                )
              )
          )
        )
        or (
          mm.source_media_id is null
          and mm.source_record_id is null
          and mm.upload_reservation_id is not null
          and exists (
            select 1
            from public.storage_upload_reservations r
            join public.storage_upload_reservation_paths main_path
              on main_path.reservation_id = r.id
             and main_path.owner_user_id = r.owner_user_id
             and main_path.path_kind = 'main'
            where r.id = mm.upload_reservation_id
              and r.owner_user_id = mm.user_id
              and r.target_type = 'market_media'
              and r.target_id = mm.id
              and r.target_parent_id = mm.market_post_id
              and r.status = 'settled'
              and r.settled_at is not null
              and r.cancelled_at is null
              and r.actual_bytes is not null
              and r.actual_bytes > 0
              and r.actual_bytes <= r.reserved_bytes
              and r.actual_bytes = main_path.actual_bytes + coalesce((
                select sum(thumb_path.actual_bytes)
                from public.storage_upload_reservation_paths thumb_path
                where thumb_path.reservation_id = r.id
                  and thumb_path.owner_user_id = r.owner_user_id
                  and thumb_path.path_kind = 'thumb'
              ), 0)
              and main_path.object_path = coalesce(
                nullif(btrim(mm.path), ''),
                public.media_object_path_from_public_url(mm.url)
              )
              and main_path.actual_bytes > 0
              and main_path.actual_bytes <= main_path.reserved_bytes
              and main_path.active is false
              and main_path.deactivated_at is not null
              and (
                select count(*)
                from public.storage_upload_reservation_paths main_check
                where main_check.reservation_id = r.id
                  and main_check.owner_user_id = r.owner_user_id
                  and main_check.path_kind = 'main'
              ) = 1
              and (
                select count(*)
                from public.storage_upload_reservation_paths thumb_check
                where thumb_check.reservation_id = r.id
                  and thumb_check.owner_user_id = r.owner_user_id
                  and thumb_check.path_kind = 'thumb'
              ) <= 1
              and not exists (
                select 1
                from public.storage_upload_reservation_paths path_check
                where path_check.reservation_id = r.id
                  and (
                    path_check.owner_user_id is distinct from r.owner_user_id
                    or path_check.path_kind not in ('main', 'thumb')
                    or path_check.actual_bytes is null
                    or path_check.active is distinct from false
                    or path_check.deactivated_at is null
                  )
              )
              and exists (
                select 1
                from storage.objects main_object
                where main_object.bucket_id = 'media'
                  and main_object.name = main_path.object_path
                  and main_object.owner_id = r.owner_user_id::text
              )
              and (
                coalesce(
                  nullif(btrim(mm.thumb_path), ''),
                  public.media_object_path_from_public_url(mm.thumb_url)
                ) is null
                and not exists (
                  select 1
                  from public.storage_upload_reservation_paths thumb_path
                  where thumb_path.reservation_id = r.id
                    and thumb_path.owner_user_id = r.owner_user_id
                    and thumb_path.path_kind = 'thumb'
                    and thumb_path.actual_bytes > 0
                )
                or exists (
                  select 1
                  from public.storage_upload_reservation_paths thumb_path
                  where thumb_path.reservation_id = r.id
                    and thumb_path.owner_user_id = r.owner_user_id
                    and thumb_path.path_kind = 'thumb'
                    and thumb_path.object_path = coalesce(
                      nullif(btrim(mm.thumb_path), ''),
                      public.media_object_path_from_public_url(mm.thumb_url)
                    )
                    and thumb_path.actual_bytes > 0
                    and thumb_path.actual_bytes <= thumb_path.reserved_bytes
                    and thumb_path.active is false
                    and thumb_path.deactivated_at is not null
                    and exists (
                      select 1
                      from storage.objects thumb_object
                      where thumb_object.bucket_id = 'media'
                        and thumb_object.name = thumb_path.object_path
                        and thumb_object.owner_id = r.owner_user_id::text
                    )
                )
              )
          )
        )
      )
      and (
        (mp.status = 'active' or (mp.status = 'ended' and mp.published_at is not null))
          and (
            mp.source_record_id is null
            or public.is_record_effectively_public(mp.source_record_id)
          )
          and (
            mm.source_record_id is null
            or public.is_record_effectively_public(mm.source_record_id)
          )
          and (
            mm.source_media_id is null
            or exists (
              select 1
              from public.media public_source_media
              where public_source_media.id = mm.source_media_id
                and (
                  public_source_media.record_id is null
                  or public.is_record_effectively_public(public_source_media.record_id)
                )
            )
          )
      )
    )
  )
  );
$$;

create or replace function public.can_read_public_market_media_object(
  p_object_name text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_object_name is not null
    and (
      exists (
        select 1
        from public.market_media mm
        join public.market_posts mp
          on mp.id = mm.market_post_id
         and mp.user_id = mm.user_id
        left join public.media source_media
          on source_media.id = mm.source_media_id
        where public.can_access_market_media(mm.id)
          and exists (
            select 1
            from storage.objects authorized_object
            where authorized_object.bucket_id = 'media'
              and authorized_object.name = p_object_name
              and authorized_object.owner_id = mm.user_id::text
          )
          and p_object_name in (
            coalesce(
              nullif(btrim(mm.path), ''),
              public.media_object_path_from_public_url(mm.url),
              nullif(btrim(source_media.storage_path), ''),
              public.media_object_path_from_public_url(source_media.url)
            ),
            coalesce(
              nullif(btrim(mm.thumb_path), ''),
              public.media_object_path_from_public_url(mm.thumb_url),
              nullif(btrim(source_media.thumb_path), ''),
              public.media_object_path_from_public_url(source_media.thumb_url)
            )
          )
      )
      or exists (
        select 1
        from public.market_posts mp
        join public.storage_upload_reservations r
          on r.id = mp.cover_upload_reservation_id
         and r.owner_user_id = mp.user_id
        join public.storage_upload_reservation_paths main_path
          on main_path.reservation_id = r.id
         and main_path.owner_user_id = r.owner_user_id
         and main_path.path_kind = 'main'
        where (
            mp.user_id = auth.uid()
            or (
              (mp.status = 'active' or (mp.status = 'ended' and mp.published_at is not null))
              and (
                mp.source_record_id is null
                or public.is_record_effectively_public(mp.source_record_id)
              )
            )
          )
          and r.target_type = 'market_cover'
          and r.target_id = mp.id
          and r.target_parent_id is null
          and r.status = 'settled'
          and r.settled_at is not null
          and r.cancelled_at is null
          and r.actual_bytes is not null
          and r.actual_bytes > 0
          and r.actual_bytes <= r.reserved_bytes
          and r.actual_bytes = main_path.actual_bytes + coalesce((
            select sum(thumb_path.actual_bytes)
            from public.storage_upload_reservation_paths thumb_path
            where thumb_path.reservation_id = r.id
              and thumb_path.owner_user_id = r.owner_user_id
              and thumb_path.path_kind = 'thumb'
          ), 0)
          and main_path.object_path = coalesce(
            nullif(btrim(mp.cover_image_path), ''),
            public.media_object_path_from_public_url(mp.cover_image_url)
          )
          and main_path.actual_bytes > 0
          and main_path.actual_bytes <= main_path.reserved_bytes
          and main_path.active is false
          and main_path.deactivated_at is not null
          and (
            select count(*)
            from public.storage_upload_reservation_paths main_check
            where main_check.reservation_id = r.id
              and main_check.owner_user_id = r.owner_user_id
              and main_check.path_kind = 'main'
          ) = 1
          and (
            select count(*)
            from public.storage_upload_reservation_paths thumb_check
            where thumb_check.reservation_id = r.id
              and thumb_check.owner_user_id = r.owner_user_id
              and thumb_check.path_kind = 'thumb'
          ) <= 1
          and not exists (
            select 1
            from public.storage_upload_reservation_paths path_check
            where path_check.reservation_id = r.id
              and (
                path_check.owner_user_id is distinct from r.owner_user_id
                or path_check.path_kind not in ('main', 'thumb')
                or path_check.actual_bytes is null
                or path_check.active is distinct from false
                or path_check.deactivated_at is null
              )
          )
          and exists (
            select 1
            from storage.objects main_object
            where main_object.bucket_id = 'media'
              and main_object.name = main_path.object_path
              and main_object.owner_id = r.owner_user_id::text
          )
          and (
            coalesce(
              nullif(btrim(mp.cover_thumb_path), ''),
              public.media_object_path_from_public_url(mp.cover_thumb_url)
            ) is null
            and not exists (
              select 1
              from public.storage_upload_reservation_paths thumb_path
              where thumb_path.reservation_id = r.id
                and thumb_path.owner_user_id = r.owner_user_id
                and thumb_path.path_kind = 'thumb'
                and thumb_path.actual_bytes > 0
            )
            or exists (
              select 1
              from public.storage_upload_reservation_paths thumb_path
              where thumb_path.reservation_id = r.id
                and thumb_path.owner_user_id = r.owner_user_id
                and thumb_path.path_kind = 'thumb'
                and thumb_path.object_path = coalesce(
                  nullif(btrim(mp.cover_thumb_path), ''),
                  public.media_object_path_from_public_url(mp.cover_thumb_url)
                )
                and thumb_path.actual_bytes > 0
                and thumb_path.actual_bytes <= thumb_path.reserved_bytes
                and thumb_path.active is false
                and thumb_path.deactivated_at is not null
                and exists (
                  select 1
                  from storage.objects thumb_object
                  where thumb_object.bucket_id = 'media'
                    and thumb_object.name = thumb_path.object_path
                    and thumb_object.owner_id = r.owner_user_id::text
                )
            )
          )
          and (
            main_path.object_path = p_object_name
            or coalesce(
              nullif(btrim(mp.cover_thumb_path), ''),
              public.media_object_path_from_public_url(mp.cover_thumb_url)
            ) = p_object_name
          )
      )
      or exists (
        select 1
        from public.market_posts mp
        join public.market_media mm
          on mm.market_post_id = mp.id
         and mm.user_id = mp.user_id
        left join public.media source_media
          on source_media.id = mm.source_media_id
        where (
            mp.user_id = auth.uid()
            or (
              (mp.status = 'active' or (mp.status = 'ended' and mp.published_at is not null))
              and (
                mp.source_record_id is null
                or public.is_record_effectively_public(mp.source_record_id)
              )
            )
          )
          and public.can_access_market_media(mm.id)
          and exists (
            select 1
            from storage.objects authorized_object
            where authorized_object.bucket_id = 'media'
              and authorized_object.name = p_object_name
              and authorized_object.owner_id = mm.user_id::text
          )
          and coalesce(
            nullif(btrim(mp.cover_image_path), ''),
            public.media_object_path_from_public_url(mp.cover_image_url)
          ) = coalesce(
            nullif(btrim(mm.path), ''),
            public.media_object_path_from_public_url(mm.url),
            nullif(btrim(source_media.storage_path), ''),
            public.media_object_path_from_public_url(source_media.url)
          )
          and coalesce(
            nullif(btrim(mp.cover_thumb_path), ''),
            public.media_object_path_from_public_url(mp.cover_thumb_url)
          ) is not distinct from coalesce(
            nullif(btrim(mm.thumb_path), ''),
            public.media_object_path_from_public_url(mm.thumb_url),
            nullif(btrim(source_media.thumb_path), ''),
            public.media_object_path_from_public_url(source_media.thumb_url)
          )
          and p_object_name in (
            coalesce(
              nullif(btrim(mp.cover_image_path), ''),
              public.media_object_path_from_public_url(mp.cover_image_url)
            ),
            coalesce(
              nullif(btrim(mp.cover_thumb_path), ''),
              public.media_object_path_from_public_url(mp.cover_thumb_url)
            )
          )
      )
    );
$$;

notify pgrst, 'reload schema';
commit;