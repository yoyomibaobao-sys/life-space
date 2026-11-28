-- Match experience-card visibility: only registered users may read public cards.
-- Keep the anonymous SELECT grant for an empty result rather than a permission error.
alter policy video_cards_select_owner_or_public on public.video_cards
  to anon, authenticated
  using ((select auth.uid()) is not null and (user_id = (select auth.uid()) or visibility = 'public'));
