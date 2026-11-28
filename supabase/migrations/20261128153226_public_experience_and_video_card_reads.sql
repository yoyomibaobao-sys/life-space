-- Guests may browse public experience/video cards, never unrelated records.
-- Retain ordinary record RLS and the registered full-guide boundary.
create or replace function public.is_experience_card_public(p_card_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.experience_cards c
    join public.archives a on a.id=c.archive_id and a.user_id=c.user_id
    where c.id=p_card_id and c.status='published' and c.published_at is not null
      and c.source_record_count>=3 and a.is_public is true
      and a.trashed_at is null and a.trash_entry_id is null
      and (select count(*) from public.experience_card_records cr where cr.card_id=c.id)=c.source_record_count
      and not exists (
        select 1 from public.experience_card_records cr
        left join public.records r on r.id=cr.record_id
        left join public.record_moderation_states s on s.record_id=r.id
        where cr.card_id=c.id and (
          r.id is null or r.archive_id is distinct from c.archive_id
          or r.user_id is distinct from c.user_id or r.visibility is distinct from 'public'
          or r.trashed_at is not null or r.trash_entry_id is not null
          or coalesce(s.is_hidden,false) is true
        )
      )
  );
$$;

alter policy video_cards_select_owner_or_public on public.video_cards
  to anon, authenticated
  using (user_id=(select auth.uid()) or visibility='public');

-- No generic record/media grant: a caller must present a particular public card.
create function public.can_read_public_experience_card_media(p_card_id uuid,p_media_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_experience_card_public(p_card_id) and exists (
    select 1 from public.experience_cards c
    join public.experience_card_records cr on cr.card_id=c.id
    join public.media m on m.record_id=cr.record_id and m.user_id=c.user_id
    where c.id=p_card_id and m.id=p_media_id and m.type='image'
      and m.trashed_at is null and m.trash_entry_id is null
      and (c.playback_media_ids is null or m.id=any(c.playback_media_ids) or m.id=c.cover_media_id)
  );
$$;
revoke all on function public.can_read_public_experience_card_media(uuid,uuid) from public;
grant execute on function public.can_read_public_experience_card_media(uuid,uuid) to anon,authenticated;

-- Explicit whitelist: no location, EXIF, storage paths, or unrelated record fields.
create function public.get_public_experience_card_sources(p_card_ids uuid[])
returns table(card_id uuid, record jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, jsonb_build_object(
    'id',r.id,'archive_id',r.archive_id,'user_id',r.user_id,'note',r.note,
    'record_time',r.record_time,'created_at',r.created_at,'visibility',r.visibility,
    'status_tag',r.status_tag,
    'record_tags',coalesce((select jsonb_agg(jsonb_build_object('tag',t.tag,'tag_type',t.tag_type,'source',t.source,'is_active',t.is_active))
      from public.record_tags t where t.record_id=r.id and t.is_active is true),'[]'::jsonb),
    'media',coalesce((select jsonb_agg(jsonb_build_object(
      'id',m.id,'record_id',m.record_id,'user_id',m.user_id,'type',m.type,
      'sort_order',m.sort_order,'created_at',m.created_at,'mime_type',m.mime_type,'width',m.width,'height',m.height
    ) order by m.sort_order,m.created_at,m.id)
      from public.media m where m.record_id=r.id and m.user_id=c.user_id
        and m.type='image' and m.trashed_at is null and m.trash_entry_id is null
        and (c.playback_media_ids is null or m.id=any(c.playback_media_ids) or m.id=c.cover_media_id)),'[]'::jsonb)
  )
  from public.experience_cards c
  join public.experience_card_records cr on cr.card_id=c.id
  join public.records r on r.id=cr.record_id
  where c.id=any(p_card_ids) and cardinality(p_card_ids)<=100 and public.is_experience_card_public(c.id)
  order by c.id,r.record_time,r.created_at,r.id;
$$;
revoke all on function public.get_public_experience_card_sources(uuid[]) from public;
grant execute on function public.get_public_experience_card_sources(uuid[]) to anon,authenticated;
