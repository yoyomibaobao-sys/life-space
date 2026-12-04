CREATE OR REPLACE FUNCTION public.set_comment_adoption(p_comment_id uuid, p_active boolean)
 RETURNS TABLE(adoption_id uuid, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_comment public.comments%rowtype;
  v_record public.records%rowtype;
begin
  if v_user_id is null then
    raise exception 'authentication required';
  end if;

  select c.*
    into v_comment
    from public.comments as c
   where c.id = p_comment_id;

  if not found then
    raise exception 'comment not found';
  end if;

  if v_comment.user_id = v_user_id then
    raise exception 'cannot adopt your own suggestion';
  end if;

  select r.*
    into v_record
    from public.records as r
   where r.id = v_comment.record_id;

  if not found
     or v_record.user_id is distinct from v_user_id
     or coalesce(v_record.status_tag, '') not in ('help', 'resolved')
     or not public.can_access_record(v_comment.record_id) then
    raise exception 'record is not available for adoption';
  end if;

  if not coalesce(p_active, false) then
    update public.comment_flowers as cf
       set revoked_at = coalesce(cf.revoked_at, now())
     where cf.comment_id = p_comment_id
       and cf.sender_user_id = v_user_id;

    return query
      select cf.id, cf.revoked_at
        from public.comment_flowers as cf
       where cf.comment_id = p_comment_id
         and cf.sender_user_id = v_user_id;
    return;
  end if;

  insert into public.comment_flowers (
    record_id,
    comment_id,
    sender_user_id,
    receiver_user_id,
    revoked_at,
    revoke_until,
    reason
  ) values (
    v_comment.record_id,
    v_comment.id,
    v_user_id,
    v_comment.user_id,
    null,
    now() + interval '7 days',
    '采纳'
  )
  on conflict (comment_id, sender_user_id)
  do update set
    revoked_at = null,
    record_id = excluded.record_id,
    receiver_user_id = excluded.receiver_user_id,
    reason = excluded.reason;

  return query
    select cf.id, cf.revoked_at
      from public.comment_flowers as cf
     where cf.comment_id = p_comment_id
       and cf.sender_user_id = v_user_id;
end;
$function$;
