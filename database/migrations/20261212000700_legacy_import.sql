-- Copies the old public-schema tables into the new model.
--
-- Run it with:  select * from private.import_legacy();
-- It discovers tables by name (attractions_chebba, mahdia_restaurants,
-- restaurants, ...), so it copes with the inconsistent legacy columns by
-- reading each row as JSON. Safe to rerun: rows already imported are
-- skipped through place_sources (source = 'legacy').
-- The old tables are left untouched; drop them once the frontend reads app.*.

create or replace function private.legacy_coords(j jsonb) returns extensions.geography
language plpgsql immutable
set search_path = ''
as $$
declare
  m text[];
  lat double precision;
  lng double precision;
begin
  if jsonb_typeof(j->'coordinates') = 'object' then
    lat := (j->'coordinates'->>'lat')::double precision;
    lng := coalesce(j->'coordinates'->>'lng', j->'coordinates'->>'lon')::double precision;
  elsif j ? 'latitude' then
    lat := (j->>'latitude')::double precision;
    lng := (j->>'longitude')::double precision;
  else
    -- Google Maps links: ".../@36.85,10.33,..." or "?q=36.85,10.33"
    m := regexp_match(coalesce(j->>'google_map_link', j->>'map_link', ''), '[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)');
    if m is not null then
      lat := m[1]::double precision;
      lng := m[2]::double precision;
    end if;
  end if;
  -- Keep only points inside Tunisia's bounding box.
  if lat between 30 and 38 and lng between 7 and 12 then
    return extensions.st_point(lng, lat, 4326)::extensions.geography;
  end if;
  return null;
exception when others then
  return null;
end $$;

create or replace function private.slugify(t text) returns text
language sql immutable
set search_path = ''
as $$
  select trim(both '-' from regexp_replace(lower(private.f_unaccent(coalesce(t, ''))), '[^a-z0-9]+', '-', 'g'))
$$;

create or replace function private.import_legacy()
returns table (source_table text, city_slug text, imported integer)
language plpgsql volatile
set search_path = ''
as $$
declare
  t record;
  r record;
  v_city uuid;
  v_place uuid;
  v_slug text;
  v_cat app.place_category;
  v_n integer;
  m text[];
begin
  -- Cities first.
  if to_regclass('public.cities') is not null then
    for r in execute 'select to_jsonb(c) as j from public.cities c' loop
      insert into app.cities (slug, name, description, hero_image_url)
      values (coalesce(r.j->>'slug', private.slugify(r.j->>'name')),
              jsonb_build_object('fr', r.j->>'name', 'en', r.j->>'name'),
              case when r.j->>'description' is not null
                   then jsonb_build_object('fr', r.j->>'description', 'en', r.j->>'description') end,
              coalesce(r.j->>'header_image', r.j->>'image_url', r.j->>'image'))
      on conflict (slug) do nothing;
    end loop;
  end if;

  for t in
    select c.relname,
           regexp_match(c.relname, '^(attractions|restaurants|activities)(?:_(.+))?$') as a,
           regexp_match(c.relname, '^(.+)_(attractions|restaurants|activities)$') as b
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and c.relname ~ '(^(attractions|restaurants|activities)(_.+)?$)|(^.+_(attractions|restaurants|activities)$)'
  loop
    v_cat := case coalesce(t.a[1], t.b[2])
               when 'attractions' then 'attraction' when 'restaurants' then 'restaurant'
               else 'activity' end::app.place_category;
    v_n := 0;

    for r in execute format('select to_jsonb(x) as j from public.%I x', t.relname) loop
      -- City: from the table name (attractions_chebba, mahdia_restaurants) or the row (city_slug / city_id).
      v_slug := coalesce(replace(coalesce(t.a[2], t.b[1]), '_', '-'), r.j->>'city_slug', r.j->>'city');
      if v_slug is null and r.j ? 'city_id' and to_regclass('public.cities') is not null then
        execute 'select slug from public.cities where id::text = $1' into v_slug using r.j->>'city_id';
      end if;
      if v_slug is null then
        continue;
      end if;

      insert into app.cities (slug, name)
      values (v_slug, jsonb_build_object('fr', initcap(replace(v_slug, '-', ' ')), 'en', initcap(replace(v_slug, '-', ' '))))
      on conflict (slug) do nothing;
      select id into v_city from app.cities where slug = v_slug::extensions.citext;

      if exists (select 1 from app.place_sources
                 where source = 'legacy' and source_id = t.relname || ':' || (r.j->>'id')) then
        continue;
      end if;

      insert into app.places (city_id, category, subcategory, slug, name, description, location,
                              opening_hours, attributes, tags, status)
      values (v_city, v_cat,
              coalesce(r.j->>'type', r.j->>'cuisine', r.j->>'cuisine_type'),
              private.slugify(r.j->>'name') || '-' || left(md5(t.relname || (r.j->>'id')), 6),
              jsonb_build_object('fr', r.j->>'name', 'en', r.j->>'name'),
              case when coalesce(r.j->>'description', r.j->>'comment') is not null
                   then jsonb_build_object('fr', coalesce(r.j->>'description', r.j->>'comment'),
                                           'en', coalesce(r.j->>'description', r.j->>'comment')) end,
              private.legacy_coords(r.j),
              case when r.j ? 'opening_hours' then jsonb_build_object('text', r.j->>'opening_hours') end,
              jsonb_strip_nulls(jsonb_build_object(
                'price_range', r.j->>'price_range', 'duration', r.j->>'duration',
                'difficulty', r.j->>'difficulty', 'legacy_rating', r.j->>'rating',
                'ranking', r.j->'ranking', 'contact', r.j->'contact',
                'google_map_link', r.j->>'google_map_link')),
              array_remove(array[lower(r.j->>'type'), lower(r.j->>'cuisine')], null),
              'published')
      returning id into v_place;

      insert into app.place_sources (source, source_id, place_id, license)
      values ('legacy', t.relname || ':' || (r.j->>'id'), v_place, 'own content');

      -- Images: photos[] / image / image_url
      insert into app.media (place_id, kind, url, sort_order)
      select v_place, 'image', u, (row_number() over ())::smallint - 1
      from (
        select jsonb_array_elements_text(case when jsonb_typeof(r.j->'photos') = 'array' then r.j->'photos' else '[]' end)
        union all select r.j->>'image'
        union all select r.j->>'image_url'
      ) s(u)
      where u is not null and u <> '';

      v_n := v_n + 1;
    end loop;

    source_table := t.relname;
    city_slug := coalesce(replace(coalesce(t.a[2], t.b[1]), '_', '-'), '(per row)');
    imported := v_n;
    return next;
  end loop;
end $$;

revoke execute on function private.import_legacy() from public, anon, authenticated;
