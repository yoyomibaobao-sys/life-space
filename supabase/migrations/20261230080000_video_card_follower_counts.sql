-- Share totals only. Match video_cards_select_owner_or_public without exposing follower identities.
create view public.video_card_follower_counts with (security_barrier=true) as
select v.id as card_id, count(f.card_id) as follower_count
from public.video_cards v
left join public.video_card_follows f on f.card_id = v.id
where v.visibility = 'public' or v.user_id = (select auth.uid())
group by v.id;
revoke all on public.video_card_follower_counts from public, anon, authenticated;
grant select on public.video_card_follower_counts to anon, authenticated;
