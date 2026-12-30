create view public.market_favorite_counts with (security_barrier = true) as
select p.id as post_id, count(f.post_id) as favorite_count
from public.market_posts p
left join public.market_favorites f on f.post_id = p.id
where public.can_access_market_post(p.id)
group by p.id;
revoke all on public.market_favorite_counts from public, anon, authenticated;
grant select on public.market_favorite_counts to anon, authenticated;
