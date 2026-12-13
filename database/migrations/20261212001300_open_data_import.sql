-- Open-data import (OpenStreetMap, Wikidata, Wikipedia, Wikimedia Commons).
-- scripts/data/import.mjs fetches and maps the data; this file writes it.

-- Where a city's description and photo came from, for attribution.
create table app.city_sources (
  city_id    uuid not null references app.cities (id) on delete cascade,
  source     text not null,          -- wikidata, wikipedia
  source_id  text not null,
  license    text,
  url        text,
  fetched_at timestamptz not null default now(),
  primary key (city_id, source)
);
alter table app.city_sources enable row level security;
grant select on app.city_sources to anon, authenticated;
create policy read_all on app.city_sources for select using (true);

-- Fingerprint of the fields an import writes. place_sources.content_hash keeps
-- the value as of the last import: if the place no longer matches it, a person
-- changed it (edited, unpublished, archived) and later imports leave it alone.
create or replace function private.place_import_hash(p app.places) returns text
language sql stable
set search_path = ''
as $$
  select md5(jsonb_build_object(
    'name', p.name, 'description', p.description, 'category', p.category, 'city', p.city_id,
    'location', extensions.st_astext(p.location::extensions.geometry),
    'address', p.address, 'phone', p.phone, 'website', p.website, 'tags', p.tags,
    'status', p.status, 'deleted', p.deleted_at is not null)::text)
$$;

-- Writes one batch of places from one source. Each item:
--   { source_id, url, city_slug, category, slug, name: i18n, description: i18n,
--     lat, lng, address, phone, website, tags: [..], attributes: {..}, quality,
--     extra_sources: [{source, source_id, license, url}], images: [{url, license, author}] }
-- New places are published. Returns counts.
create or replace function private.import_places(p_source text, p_license text, p_items jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_total integer := jsonb_array_length(p_items);
  v_result jsonb;
begin
  drop table if exists pg_temp._imp;
  create temp table _imp on commit drop as
  select i.source_id, i.url, i.category, i.slug, i.name, i.description, i.lat, i.lng,
         i.address, i.phone, i.website, i.attributes, i.quality, i.extra_sources, i.images,
         array(select jsonb_array_elements_text(coalesce(i.tags, '[]'))) as tags,
         c.id as city_id, ps.place_id as existing_id, ps.content_hash as old_hash,
         null::uuid as id, null::text as action
  from jsonb_to_recordset(p_items) as i(
         source_id text, url text, city_slug text, category text, slug text, name jsonb, description jsonb,
         lat double precision, lng double precision, address text, phone text, website text, tags jsonb,
         attributes jsonb, quality real, extra_sources jsonb, images jsonb)
  join app.cities c on c.slug = i.city_slug::extensions.citext
  left join app.place_sources ps on ps.source = p_source and ps.source_id = i.source_id;

  -- Changed by a person since the last import: keep their version.
  update _imp i set action = 'skip', id = i.existing_id
    from app.places p
   where p.id = i.existing_id and private.place_import_hash(p) is distinct from i.old_hash;
  update _imp set action = 'update', id = existing_id where existing_id is not null and action is null;
  update _imp set action = 'insert', id = private.uuid_v7() where existing_id is null;

  update app.places p
     set city_id = i.city_id, category = i.category::app.place_category, name = i.name,
         description = i.description,
         location = case when i.lat is null then null
                         else extensions.st_setsrid(extensions.st_makepoint(i.lng, i.lat), 4326)::extensions.geography end,
         address = i.address, phone = i.phone, website = i.website, tags = i.tags,
         attributes = p.attributes || coalesce(i.attributes, '{}'), quality_score = i.quality
    from _imp i
   where i.action = 'update' and p.id = i.id;

  insert into app.places (id, city_id, category, slug, name, description, location, address, phone,
                          website, tags, attributes, quality_score, status)
  select i.id, i.city_id, i.category::app.place_category, i.slug, i.name, i.description,
         case when i.lat is null then null
              else extensions.st_setsrid(extensions.st_makepoint(i.lng, i.lat), 4326)::extensions.geography end,
         i.address, i.phone, i.website, i.tags, coalesce(i.attributes, '{}'), i.quality, 'published'
    from _imp i
   where i.action = 'insert'
  on conflict (city_id, slug) do nothing;
  delete from _imp i where i.action = 'insert' and not exists (select 1 from app.places p where p.id = i.id);

  insert into app.place_sources (source, source_id, place_id, license, url, content_hash, fetched_at)
  select p_source, i.source_id, i.id, p_license, i.url, private.place_import_hash(p), now()
    from _imp i join app.places p on p.id = i.id
   where i.action in ('insert', 'update')
  on conflict (source, source_id) do update
     set place_id = excluded.place_id, license = excluded.license, url = excluded.url,
         content_hash = excluded.content_hash, fetched_at = now();
  update app.place_sources ps set fetched_at = now()
    from _imp i where i.action = 'skip' and ps.source = p_source and ps.source_id = i.source_id;

  -- Secondary sources (Wikidata, Wikipedia) of the description and photos.
  insert into app.place_sources (source, source_id, place_id, license, url)
  select e->>'source', e->>'source_id', i.id, e->>'license', e->>'url'
    from _imp i, jsonb_array_elements(coalesce(i.extra_sources, '[]')) e
   where i.action in ('insert', 'update')
  on conflict (source, source_id) do update set license = excluded.license, url = excluded.url, fetched_at = now();

  insert into app.media (place_id, kind, url, license, author, status, sort_order)
  select i.id, 'image', m.value->>'url', m.value->>'license', m.value->>'author', 'published', (m.ordinality - 1)::smallint
    from _imp i, jsonb_array_elements(coalesce(i.images, '[]')) with ordinality m
   where i.action in ('insert', 'update')
     and not exists (select 1 from app.media x where x.place_id = i.id and x.url = m.value->>'url');

  select jsonb_build_object(
           'received', v_total,
           'inserted', count(*) filter (where action = 'insert'),
           'updated',  count(*) filter (where action = 'update'),
           'kept_edits', count(*) filter (where action = 'skip'),
           'no_city', v_total - count(*))
    into v_result from _imp;
  return v_result;
end $$;

revoke execute on function private.import_places(text, text, jsonb) from public;
revoke execute on function private.place_import_hash(app.places) from public;
