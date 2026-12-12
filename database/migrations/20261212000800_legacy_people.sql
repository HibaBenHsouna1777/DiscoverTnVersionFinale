-- Carries people data from the old public tables into the new model:
--   public.users  (is_admin, is_local, is_guide flags) -> app.user_roles, app.profiles
--   public.guides (bio, languages, locations, prices)  -> app.guides (active), app.guide_cities
-- Run after users exist in auth.users (scripts/migrate): select * from private.import_legacy_people();
-- Safe to rerun.

create or replace function private.import_legacy_people()
returns table (step text, rows_affected integer)
language plpgsql volatile
set search_path = ''
as $$
declare
  n integer;
begin
  if to_regclass('public.users') is not null then
    execute $q$
      insert into app.user_roles (user_id, role)
      select u.id, r.role::app.user_role
      from public.users u
      join auth.users a on a.id = u.id
      cross join lateral (values ('admin', u.is_admin), ('local', u.is_local), ('guide', u.is_guide)) r(role, flag)
      where r.flag is true
      on conflict do nothing $q$;
    get diagnostics n = row_count;
    step := 'roles from public.users'; rows_affected := n; return next;

    execute $q$
      update app.profiles p
         set is_local = coalesce(u.is_local, false),
             display_name = coalesce(nullif(u.name, ''), p.display_name)
        from public.users u
       where u.id = p.id $q$;
    get diagnostics n = row_count;
    step := 'profiles from public.users'; rows_affected := n; return next;
  end if;

  if to_regclass('public.guides') is not null then
    execute $q$
      insert into app.guides (profile_id, bio, languages, hourly_rate_tourist, hourly_rate_local, status, verified_at)
      select g.user_id,
             case when g.bio is not null then jsonb_build_object('fr', g.bio, 'en', g.bio) end,
             coalesce(g.languages, '{}'),
             coalesce(g.tourist_price, 30), coalesce(g.local_price, 10),
             'active', now()
      from public.guides g
      join app.profiles p on p.id = g.user_id
      on conflict (profile_id) do nothing $q$;
    get diagnostics n = row_count;
    step := 'guides'; rows_affected := n; return next;

    -- locations held city slugs (text[]); unknown slugs are skipped.
    execute $q$
      insert into app.guide_cities (guide_id, city_id)
      select ng.id, c.id
      from public.guides g
      join app.guides ng on ng.profile_id = g.user_id
      cross join lateral unnest(coalesce(g.locations, '{}')) loc(slug)
      join app.cities c on c.slug = loc.slug::extensions.citext
      on conflict do nothing $q$;
    get diagnostics n = row_count;
    step := 'guide cities'; rows_affected := n; return next;

    insert into app.user_roles (user_id, role)
    select profile_id, 'guide' from app.guides where status = 'active'
    on conflict do nothing;
  end if;
end $$;

revoke execute on function private.import_legacy_people() from public, anon, authenticated;
