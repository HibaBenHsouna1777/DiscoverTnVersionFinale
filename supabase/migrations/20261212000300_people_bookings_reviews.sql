-- People, guides, bookings, reviews, itineraries.

create type app.user_role as enum ('tourist', 'local', 'guide', 'business', 'admin');
create type app.booking_status as enum ('pending', 'confirmed', 'completed', 'cancelled', 'no_show');

create table app.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url   text,
  locale       text not null default 'fr' check (locale in ('ar', 'fr', 'en')),
  home_country char(2),
  is_local     boolean not null default false,
  interests    text[] not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger touch before update on app.profiles for each row execute function private.touch_updated_at();

-- Roles live in their own table: a user can be local and guide at once, and
-- the profile row (which users may edit) cannot grant itself admin.
create table app.user_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       app.user_role not null,
  granted_by uuid references auth.users (id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create or replace function private.has_role(r app.user_role) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from app.user_roles where user_id = auth.uid() and role = r)
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer
set search_path = ''
as $$ select private.has_role('admin') $$;

create table app.guides (
  id                  uuid primary key default private.uuid_v7(),
  profile_id          uuid not null unique references app.profiles (id) on delete cascade,
  bio                 app.i18n,
  languages           text[] not null default '{}',
  hourly_rate_tourist numeric(10, 2) not null check (hourly_rate_tourist >= 0),
  hourly_rate_local   numeric(10, 2) not null check (hourly_rate_local >= 0),
  currency            char(3) not null default 'TND',
  status              text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  verified_at         timestamptz,
  rating_avg          numeric(3, 2),
  rating_count        integer not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create trigger touch before update on app.guides for each row execute function private.touch_updated_at();

create table app.guide_cities (
  guide_id uuid not null references app.guides (id) on delete cascade,
  city_id  uuid not null references app.cities (id) on delete cascade,
  primary key (guide_id, city_id)
);
create index on app.guide_cities (city_id);

create table app.bookings (
  id              uuid primary key default private.uuid_v7(),
  guide_id        uuid not null references app.guides (id),
  tourist_id      uuid not null references app.profiles (id),
  city_id         uuid references app.cities (id),
  place_id        uuid references app.places (id),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  hours           smallint not null check (hours between 1 and 12),
  unit_price      numeric(10, 2) not null,
  total_price     numeric(10, 2) not null,
  commission      numeric(10, 2) not null,
  net_amount      numeric(10, 2) not null,
  currency        char(3) not null default 'TND',
  status          app.booking_status not null default 'pending',
  notes           text,
  idempotency_key text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at),
  check (total_price = commission + net_amount),
  -- A guide cannot hold two active bookings that overlap in time.
  constraint no_double_booking exclude using gist (
    guide_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('pending', 'confirmed')),
  unique (tourist_id, idempotency_key)
);
create index on app.bookings (tourist_id, starts_at desc);
create index on app.bookings (guide_id, starts_at desc);
create trigger touch before update on app.bookings for each row execute function private.touch_updated_at();

-- A review targets exactly one thing: a place, a guide or a city.
create table app.reviews (
  id         uuid primary key default private.uuid_v7(),
  user_id    uuid not null references app.profiles (id) on delete cascade,
  place_id   uuid references app.places (id) on delete cascade,
  guide_id   uuid references app.guides (id) on delete cascade,
  city_id    uuid references app.cities (id) on delete cascade,
  booking_id uuid references app.bookings (id),
  rating     smallint not null check (rating between 1 and 5),
  body       text check (length(body) <= 5000),
  lang       text check (lang in ('ar', 'fr', 'en')),
  status     app.content_status not null default 'published',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(place_id, guide_id, city_id) = 1)
);
create unique index reviews_one_per_place on app.reviews (user_id, place_id) where place_id is not null;
create unique index reviews_one_per_guide on app.reviews (user_id, guide_id) where guide_id is not null;
create unique index reviews_one_per_city  on app.reviews (user_id, city_id)  where city_id is not null;
create index on app.reviews (place_id, created_at desc) where place_id is not null;
create index on app.reviews (guide_id, created_at desc) where guide_id is not null;
create trigger touch before update on app.reviews for each row execute function private.touch_updated_at();

-- Keeps rating_avg / rating_count on places and guides current.
create or replace function private.refresh_rating() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in select * from (values (old.place_id, old.guide_id), (new.place_id, new.guide_id)) v(place_id, guide_id)
  loop
    if r.place_id is not null then
      update app.places p set (rating_avg, rating_count) = (
        select round(avg(rating), 2), count(*) from app.reviews
        where place_id = r.place_id and status = 'published')
      where p.id = r.place_id;
    end if;
    if r.guide_id is not null then
      update app.guides g set (rating_avg, rating_count) = (
        select round(avg(rating), 2), count(*) from app.reviews
        where guide_id = r.guide_id and status = 'published')
      where g.id = r.guide_id;
    end if;
  end loop;
  return null;
end $$;

create trigger refresh_rating after insert or update of rating, status or delete on app.reviews
for each row execute function private.refresh_rating();

-- AI output about a review, kept apart from what the user wrote.
create table app.review_insights (
  review_id      uuid not null references app.reviews (id) on delete cascade,
  aspect         text not null,           -- food, price, cleanliness, welcome, ...
  sentiment      real not null check (sentiment between -1 and 1),
  evidence       text,
  model          text not null,
  prompt_version text not null,
  created_at     timestamptz not null default now(),
  primary key (review_id, aspect)
);

create table app.itineraries (
  id             uuid primary key default private.uuid_v7(),
  user_id        uuid not null references app.profiles (id) on delete cascade,
  title          text,
  request        jsonb not null,
  plan           jsonb not null,
  model          text,
  prompt_version text,
  trace_id       text,
  feedback       smallint check (feedback in (-1, 1)),
  created_at     timestamptz not null default now()
);
create index on app.itineraries (user_id, created_at desc);

create table app.saved_places (
  user_id    uuid not null references app.profiles (id) on delete cascade,
  place_id   uuid not null references app.places (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
create index on app.saved_places (place_id);
