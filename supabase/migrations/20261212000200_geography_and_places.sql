-- Geography and places. One `places` table replaces the per-city tables
-- (attractions_chebba, mahdia_restaurants, ...): the city is a column.

create type app.content_status as enum ('draft', 'in_review', 'published', 'archived');

create type app.place_category as enum (
  'attraction', 'archaeological_site', 'museum', 'religious_site', 'beach', 'nature',
  'restaurant', 'cafe', 'hotel', 'activity', 'shopping', 'nightlife', 'other'
);

create table app.regions (
  id          smallint generated always as identity primary key,
  slug        extensions.citext not null unique,
  name        app.i18n not null,
  description app.i18n,
  image_url   text,
  sort_order  smallint not null default 0
);

create table app.governorates (
  id        smallint generated always as identity primary key,
  region_id smallint not null references app.regions (id),
  slug      extensions.citext not null unique,
  name      app.i18n not null,
  boundary  extensions.geography(MultiPolygon, 4326)
);
create index on app.governorates (region_id);
create index on app.governorates using gist (boundary);

create table app.cities (
  id             uuid primary key default private.uuid_v7(),
  governorate_id smallint references app.governorates (id),
  slug           extensions.citext not null unique,
  name           app.i18n not null,
  description    app.i18n,
  center         extensions.geography(Point, 4326),
  hero_image_url text,
  status         app.content_status not null default 'published',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index on app.cities (governorate_id);
create index on app.cities using gist (center);
create trigger touch before update on app.cities for each row execute function private.touch_updated_at();

create table app.places (
  id               uuid primary key default private.uuid_v7(),
  city_id          uuid not null references app.cities (id),
  category         app.place_category not null,
  subcategory      text,
  slug             extensions.citext not null,
  name             app.i18n not null,
  description      app.i18n,
  location         extensions.geography(Point, 4326),
  address          text,
  phone            text,
  website          text,
  opening_hours    jsonb,          -- {"mon": [["09:00","18:00"]], ...}
  price_level      smallint check (price_level between 1 and 4),
  avg_price_tnd    numeric(10, 2) check (avg_price_tnd >= 0),
  attributes       jsonb not null default '{}',
  tags             text[] not null default '{}',
  rating_avg       numeric(3, 2),
  rating_count     integer not null default 0,
  quality_score    real,           -- data completeness 0..1, set by the pipeline
  owner_account_id uuid,           -- business that claimed the listing; FK added in billing migration
  status           app.content_status not null default 'draft',
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  search           tsvector generated always as (
                     setweight(to_tsvector('simple', private.f_unaccent(lower(private.i18n_all(name)))), 'A') ||
                     setweight(to_tsvector('simple', private.f_unaccent(lower(private.join_tags(tags)))), 'B') ||
                     setweight(to_tsvector('simple', private.f_unaccent(lower(coalesce(private.i18n_all(description), '')))), 'C')
                   ) stored,
  unique (city_id, slug)
);
-- Hot path: published places of one city and category.
create index places_live_idx on app.places (city_id, category) where status = 'published' and deleted_at is null;
create index on app.places using gist (location);
create index on app.places using gin (search);
create index on app.places using gin (tags);
create index places_name_trgm on app.places
  using gin (private.f_unaccent(lower(private.i18n_all(name))) extensions.gin_trgm_ops);
create index on app.places (owner_account_id) where owner_account_id is not null;
create trigger touch before update on app.places for each row execute function private.touch_updated_at();

-- Provenance: where each place came from, under which licence.
create table app.place_sources (
  source           text not null,     -- osm, overture, fsq, wikidata, legacy, manual
  source_id        text not null,
  place_id         uuid not null references app.places (id) on delete cascade,
  license          text,
  url              text,
  content_hash     text,
  match_confidence real,
  fetched_at       timestamptz not null default now(),
  primary key (source, source_id)
);
create index on app.place_sources (place_id);

create table app.media (
  id           uuid primary key default private.uuid_v7(),
  place_id     uuid references app.places (id) on delete cascade,
  city_id      uuid references app.cities (id) on delete cascade,
  kind         text not null check (kind in ('image', 'video')),
  url          text not null,
  width        integer,
  height       integer,
  license      text,
  author       text,
  caption      app.i18n,
  alt_text     app.i18n,
  ai_generated boolean not null default false,
  status       app.content_status not null default 'published',
  sort_order   smallint not null default 0,
  uploaded_by  uuid,
  created_at   timestamptz not null default now(),
  check (num_nonnulls(place_id, city_id) = 1)
);
create index on app.media (place_id, sort_order) where place_id is not null;
create index on app.media (city_id, sort_order) where city_id is not null;

-- Retrieval chunks for RAG: one row per place, language and chunk.
create table app.place_chunks (
  id              uuid primary key default private.uuid_v7(),
  place_id        uuid not null references app.places (id) on delete cascade,
  lang            text not null check (lang in ('ar', 'fr', 'en')),
  chunk_type      text not null,   -- description, practical, reviews_summary
  chunk_index     smallint not null default 0,
  content         text not null,
  content_hash    text not null,
  embedding       extensions.vector(1024),
  embedding_model text,
  updated_at      timestamptz not null default now(),
  tsv             tsvector generated always as (to_tsvector('simple', private.f_unaccent(lower(content)))) stored,
  unique (place_id, lang, chunk_type, chunk_index)
);
create index on app.place_chunks using hnsw (embedding extensions.vector_cosine_ops);
create index on app.place_chunks using gin (tsv);

-- Work queue for the embedding worker. Consumers claim rows with
-- `for update skip locked`, so many workers can run in parallel safely.
create table app.embedding_jobs (
  place_id    uuid primary key references app.places (id) on delete cascade,
  enqueued_at timestamptz not null default now(),
  attempts    smallint not null default 0,
  last_error  text
);

create or replace function private.enqueue_embedding() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT'
     or new.name is distinct from old.name
     or new.description is distinct from old.description
     or new.tags is distinct from old.tags then
    insert into app.embedding_jobs (place_id) values (new.id)
    on conflict (place_id) do update set enqueued_at = now(), attempts = 0, last_error = null;
  end if;
  return new;
end $$;

create trigger enqueue_embedding after insert or update on app.places
for each row execute function private.enqueue_embedding();
