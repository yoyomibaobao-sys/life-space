-- Retain follow records and old notifications. Only the subscriber can read the relationship.
alter policy "allow read" on public.follows using (follower_id = (select auth.uid()));
alter policy "archive follows allow read" on public.archive_follows using (user_id = (select auth.uid()));

create or replace function public.get_my_follower_count()
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.follows where following_id = (select auth.uid());
$$;
revoke all on function public.get_my_follower_count() from public, anon;
grant execute on function public.get_my_follower_count() to authenticated;

-- Deliberate aggregate-only boundary. Apply archive visibility including moderation.
create view public.archive_follower_counts with (security_barrier=true) as
  select f.archive_id, a.user_id as owner_id, count(*) as follower_count
  from public.archive_follows f join public.archives a on a.id=f.archive_id
  where a.trashed_at is null and a.trash_entry_id is null
    and (a.is_public is true or a.user_id=(select auth.uid()))
    and public.may_view_archive(a.id)
  group by f.archive_id,a.user_id;
revoke all on public.archive_follower_counts from public,anon,authenticated;
grant select on public.archive_follower_counts to anon,authenticated;

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in
 ('comment','user_follow','archive_follow','flower','followed_archive_record','experience_comment',
  'experience_helpful','market_comment','market_reply','cloud_trial','report_update','feedback_update',
  'experience_follow','video_follow'));

create policy hide_legacy_follow_notices on public.notifications as restrictive for all
 using (type not in ('user_follow','archive_follow','experience_follow','video_follow')
   or (actor_user_id is null and metadata->>'anonymous_follow'='true'));

create or replace function private.notify_anonymous_follow()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipient uuid;
  actor uuid;
  kind text;
  caption text;
  target text;
  project uuid;
begin
  if tg_table_name='follows' then
    actor := new.follower_id;
    recipient := new.following_id;
    kind := 'user_follow';
    caption := '你新增了 1 位关注者';
  elsif tg_table_name='archive_follows' then
    actor := new.user_id;
    project := new.archive_id;
    select user_id, '你的项目「'||coalesce(title,'未命名项目')||'」新增 1 人关注'
      into recipient,caption from public.archives where id=project;
    kind := 'archive_follow';
    target := '/archive/'||project::text;
  elsif tg_table_name='experience_card_bookmarks' then
    actor := new.user_id;
    select user_id, '你的经验卡「'||coalesce(title,'未命名经验卡')||'」新增 1 人关注'
      into recipient,caption from public.experience_cards where id=new.card_id;
    kind := 'experience_follow';
    target := '/experience-cards/'||new.card_id::text;
  elsif tg_table_name='video_card_follows' then
    actor := new.user_id;
    select user_id, '你的媒体卡「'||coalesce(title,'未命名媒体卡')||'」新增 1 人关注'
      into recipient,caption from public.video_cards where id=new.card_id;
    kind := 'video_follow';
    target := '/video-cards/'||new.card_id::text||'/edit';
  end if;
  if recipient is not null and recipient <> actor then
    perform public.create_notification(recipient,null,kind,caption,null,project,null,null,target,
      '{"anonymous_follow":true}'::jsonb);
  end if;
  return new;
end;
$$;
revoke all on function private.notify_anonymous_follow() from public,anon,authenticated;
drop trigger trg_notify_follow_insert on public.follows;
drop trigger trg_notify_archive_follow_insert on public.archive_follows;
create trigger notify_anonymous_follow after insert on public.follows
 for each row execute function private.notify_anonymous_follow();
create trigger notify_anonymous_follow after insert on public.archive_follows
 for each row execute function private.notify_anonymous_follow();
create trigger notify_anonymous_follow after insert on public.experience_card_bookmarks
 for each row execute function private.notify_anonymous_follow();
create trigger notify_anonymous_follow after insert on public.video_card_follows
 for each row execute function private.notify_anonymous_follow();
