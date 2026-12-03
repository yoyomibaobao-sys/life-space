alter table public.video_cards
  drop constraint video_cards_source_credit_check,
  add constraint video_cards_source_credit_check check (source_type = 'original' or char_length(coalesce(source_credit, '')) <= 200),
  drop constraint video_cards_video_url_check,
  add constraint video_cards_video_url_check
    check (
      char_length(btrim(video_url)) between 1 and 2048
      and (
        video_url ~* '^https://(www[.]|m[.])?youtube[.]com/watch[?].*v=[^&#]+'
        or video_url ~* '^https://(www[.]|m[.])?youtube[.]com/(shorts|live|embed)/[a-z0-9_-]+'
        or video_url ~* '^https://youtu[.]be/[a-z0-9_-]+'
        or video_url ~* '^https://(www[.]|m[.])?bilibili[.]com/video/(bv[a-z0-9]+|av[0-9]+)'
        or video_url ~* '^https://(b23[.]tv|bili2233[.]cn)/[a-z0-9_-]+/?([?#].*)?
      )
    )
      )
    );

create or replace function public.create_video_card(
  p_title text,
  p_video_url text,
  p_description text default null,
  p_source_type text default 'original',
  p_source_credit text default null,
  p_visibility text default 'private',
  p_category_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_video_url text := btrim(coalesce(p_video_url, ''));
  v_source_type text := lower(btrim(coalesce(p_source_type, 'original')));
  v_source_credit text := nullif(btrim(coalesce(p_source_credit, '')), '');
  v_visibility text := lower(btrim(coalesce(p_visibility, 'private')));
  v_card_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = 'P0001', message = 'video_card_auth_required';
  end if;

  if not private.has_active_plus(v_user_id) then
    raise exception using errcode = 'P0001', message = 'video_card_plus_required';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 120 then
    raise exception using errcode = 'P0001', message = 'video_card_title_invalid';
  end if;

  if char_length(v_video_url) < 1 or char_length(v_video_url) > 2048
     or not (
       v_video_url ~* '^https://(www[.]|m[.])?youtube[.]com/watch[?].*v=[^&#]+'
       or v_video_url ~* '^https://(www[.]|m[.])?youtube[.]com/(shorts|live|embed)/[a-z0-9_-]+'
       or v_video_url ~* '^https://youtu[.]be/[a-z0-9_-]+'
       or v_video_url ~* '^https://(www[.]|m[.])?bilibili[.]com/video/(bv[a-z0-9]+|av[0-9]+)'
       or v_video_url ~* '^https://(b23[.]tv|bili2233[.]cn)/[a-z0-9_-]+/?([?#].*)?
     ) then
    raise exception using errcode = 'P0001', message = 'video_card_url_unsupported';
  end if;

  if p_description is not null and char_length(p_description) > 500 then
    raise exception using errcode = 'P0001', message = 'video_card_description_invalid';
  end if;

  if v_source_type not in ('original', 'quoted')
     or (v_source_type = 'quoted' and
         char_length(v_source_credit) > 200) then
    raise exception using errcode = 'P0001', message = 'video_card_source_invalid';
  end if;

  if v_visibility not in ('private', 'public') then
    raise exception using errcode = 'P0001', message = 'video_card_visibility_invalid';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.video_card_categories as category
    where category.id = p_category_id
      and category.user_id = v_user_id
  ) then
    raise exception using errcode = 'P0001', message = 'video_card_category_forbidden';
  end if;

  insert into public.video_cards (
    user_id, title, video_url, description, source_type,
    source_credit, visibility, category_id
  )
  values (
    v_user_id, v_title, v_video_url, nullif(btrim(coalesce(p_description, '')), ''),
    v_source_type, v_source_credit, v_visibility, p_category_id
  )
  returning id into v_card_id;

  return v_card_id;
end;
$$;
     ) then
    raise exception using errcode = 'P0001', message = 'video_card_url_unsupported';
  end if;

  if p_description is not null and char_length(p_description) > 500 then
    raise exception using errcode = 'P0001', message = 'video_card_description_invalid';
  end if;

  if v_source_type not in ('original', 'quoted')
     or (v_source_type = 'quoted' and
         (v_source_credit is null or char_length(v_source_credit) > 200)) then
    raise exception using errcode = 'P0001', message = 'video_card_source_invalid';
  end if;

  if v_visibility not in ('private', 'public') then
    raise exception using errcode = 'P0001', message = 'video_card_visibility_invalid';
  end if;

  if p_category_id is not null and not exists (
    select 1
    from public.video_card_categories as category
    where category.id = p_category_id
      and category.user_id = v_user_id
  ) then
    raise exception using errcode = 'P0001', message = 'video_card_category_forbidden';
  end if;

  insert into public.video_cards (
    user_id, title, video_url, description, source_type,
    source_credit, visibility, category_id
  )
  values (
    v_user_id, v_title, v_video_url, nullif(btrim(coalesce(p_description, '')), ''),
    v_source_type, v_source_credit, v_visibility, p_category_id
  )
  returning id into v_card_id;

  return v_card_id;
end;
$$;
