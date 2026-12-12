-- Public face of a profile: only what is shown next to reviews and guide
-- cards. The view runs with its owner's rights (profiles themselves stay
-- private under RLS), so it must never expose more than these columns.
create view app.public_profiles with (security_barrier) as
  select id, display_name, avatar_url
  from app.profiles;

grant select on app.public_profiles to anon, authenticated;

-- Active guides with their public details, for listings and booking pages.
create view app.guide_cards with (security_barrier) as
  select g.id, g.profile_id, pp.display_name, pp.avatar_url, g.bio, g.languages,
         g.hourly_rate_tourist, g.hourly_rate_local, g.currency, g.rating_avg, g.rating_count,
         coalesce(array_agg(c.slug::text order by c.slug) filter (where c.slug is not null), '{}') as city_slugs
  from app.guides g
  join app.public_profiles pp on pp.id = g.profile_id
  left join app.guide_cities gc on gc.guide_id = g.id
  left join app.cities c on c.id = gc.city_id
  where g.status = 'active'
  group by g.id, pp.display_name, pp.avatar_url;

grant select on app.guide_cards to anon, authenticated;
