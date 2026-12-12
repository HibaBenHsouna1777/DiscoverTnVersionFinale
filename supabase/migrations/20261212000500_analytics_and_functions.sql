-- Analytics events, sign-up wiring, and the server-side functions the app calls.

-- ── Analytics ───────────────────────────────────────────────────────────────

create table analytics.events (
  id           uuid not null default private.uuid_v7(),
  occurred_at  timestamptz not null default now(),
  user_id      uuid,
  anonymous_id text,
  session_id   text,
  type         text not null,       -- view_place, search, save_place, start_booking, plan_trip, ...
  place_id     uuid,
  city_id      uuid,
  props        jsonb not null default '{}',
  primary key (id, occurred_at)
) partition by range (occurred_at);
create table analytics.events_default partition of analytics.events default;
create index on analytics.events using brin (occurred_at);
create index on analytics.events (user_id, occurred_at) where user_id is not null;
create index on analytics.events (place_id, occurred_at) where place_id is not null;
select private.ensure_monthly_partitions('analytics.events');

-- Schedule partition creation and the billing clock when pg_cron is available
-- (it is on Supabase). Skipped quietly elsewhere, e.g. in CI.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('ensure-partitions', '15 3 * * *', $c$
    select private.ensure_monthly_partitions('analytics.events');
    select private.ensure_monthly_partitions('billing.usage_events');
  $c$);
  perform cron.schedule('billing-cycle', '*/10 * * * *', 'select billing.run_billing_cycle()');
exception when others then
  raise notice 'pg_cron not available, schedule these jobs elsewhere: %', sqlerrm;
end $$;

-- ── New user: profile, tourist role, personal billing account ───────────────

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_account uuid;
begin
  insert into app.profiles (id, display_name, avatar_url)
  values (new.id, coalesce(nullif(new.name, ''), split_part(new.email, '@', 1)), new.image)
  on conflict (id) do nothing;

  insert into app.user_roles (user_id, role) values (new.id, 'tourist') on conflict do nothing;

  insert into billing.accounts (kind, name, owner_user_id, billing_email)
  values ('personal', coalesce(nullif(new.name, ''), new.email), new.id, new.email)
  returning id into v_account;
  insert into billing.account_members (account_id, user_id, role) values (v_account, new.id, 'owner');

  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

-- ── Bookings ────────────────────────────────────────────────────────────────

-- The only way to create a booking. Identity comes from the JWT, prices from
-- the guide's rates and the guide's plan (commission). Overlaps are rejected
-- by the no_double_booking constraint.
create or replace function app.create_booking(
  p_guide_id uuid, p_starts_at timestamptz, p_hours integer,
  p_city_id uuid default null, p_place_id uuid default null,
  p_notes text default null, p_idempotency_key text default null)
returns app.bookings
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  g app.guides;
  b app.bookings;
  v_local boolean;
  v_rate numeric(10, 2);
  v_bp bigint;
  v_total numeric(10, 2);
  v_commission numeric(10, 2);
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '28000';
  end if;
  if p_hours is null or p_hours not between 1 and 12 then
    raise exception 'hours must be between 1 and 12' using errcode = '22023';
  end if;
  if p_starts_at < now() then
    raise exception 'start time is in the past' using errcode = '22023';
  end if;

  if p_idempotency_key is not null then
    select * into b from app.bookings where tourist_id = v_uid and idempotency_key = p_idempotency_key;
    if found then
      return b;
    end if;
  end if;

  select * into g from app.guides where id = p_guide_id and status = 'active';
  if not found then
    raise exception 'guide not available' using errcode = 'P0002';
  end if;
  if g.profile_id = v_uid then
    raise exception 'you cannot book yourself' using errcode = '22023';
  end if;

  select is_local into v_local from app.profiles where id = v_uid;
  v_rate := case when coalesce(v_local, false) then g.hourly_rate_local else g.hourly_rate_tourist end;
  v_total := v_rate * p_hours;

  -- Commission rate (basis points) is a plan feature: Guide Pro pays less.
  select e.limit_value into v_bp
  from billing.accounts a, billing.entitlement(a.id, 'booking_commission_bp') e
  where a.owner_user_id = g.profile_id and a.kind = 'personal';
  v_commission := round(v_total * coalesce(v_bp, 2000) / 10000.0, 2);

  insert into app.bookings (guide_id, tourist_id, city_id, place_id, starts_at, ends_at, hours,
                            unit_price, total_price, commission, net_amount, currency, notes, idempotency_key)
  values (g.id, v_uid, p_city_id, p_place_id, p_starts_at, p_starts_at + make_interval(hours => p_hours), p_hours,
          v_rate, v_total, v_commission, v_total - v_commission, g.currency, left(p_notes, 1000), p_idempotency_key)
  returning * into b;
  return b;
exception when exclusion_violation then
  raise exception 'the guide is already booked at that time' using errcode = '23P01';
end $$;

-- Guides confirm or decline; tourists cancel their own.
create or replace function app.set_booking_status(p_booking_id uuid, p_status app.booking_status)
returns app.bookings
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  b app.bookings;
  v_is_guide boolean;
begin
  select * into b from app.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  select exists (select 1 from app.guides where id = b.guide_id and profile_id = auth.uid()) into v_is_guide;

  if not (
       (v_is_guide and b.status = 'pending' and p_status in ('confirmed', 'cancelled'))
    or (v_is_guide and b.status = 'confirmed' and p_status in ('completed', 'no_show', 'cancelled'))
    or (b.tourist_id = auth.uid() and b.status in ('pending', 'confirmed') and p_status = 'cancelled')
    or private.is_admin()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update app.bookings set status = p_status where id = b.id returning * into b;
  return b;
end $$;

-- ── Search ──────────────────────────────────────────────────────────────────

-- Hybrid search: keyword (full text + trigram) and semantic (vector) results
-- merged with reciprocal rank fusion. Pass p_embedding = null for keyword-only.
-- Optional filters: city, category, and a radius around a point.
create or replace function app.search_places(
  p_query text,
  p_embedding extensions.vector(1024) default null,
  p_city_slug text default null,
  p_category app.place_category default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_m integer default 20000,
  p_limit integer default 20)
returns table (place_id uuid, score double precision, keyword_rank integer, semantic_rank integer)
-- Definer rights so it can read embeddings, which callers cannot. It filters to
-- published places itself and returns only ids and scores.
language sql stable security definer
set search_path = ''
as $$
  with candidates as (
    select p.id, p.search, p.name
    from app.places p
    join app.cities c on c.id = p.city_id
    where p.status = 'published' and p.deleted_at is null
      and (p_city_slug is null or c.slug = p_city_slug::extensions.citext)
      and (p_category is null or p.category = p_category)
      and (p_lat is null or extensions.st_dwithin(
             p.location, extensions.st_point(p_lng, p_lat, 4326)::extensions.geography, p_radius_m))
  ),
  q as (
    select websearch_to_tsquery('simple', private.f_unaccent(lower(p_query))) as tsq,
           private.f_unaccent(lower(p_query)) as plain
  ),
  keyword as (
    select c.id, row_number() over (order by
             ts_rank_cd(c.search, q.tsq) + extensions.similarity(private.f_unaccent(lower(private.i18n_all(c.name))), q.plain) desc
           )::integer as rnk
    from candidates c, q
    where c.search @@ q.tsq
       or extensions.similarity(private.f_unaccent(lower(private.i18n_all(c.name))), q.plain) > 0.3
    order by rnk
    limit 100
  ),
  semantic as (
    select id, row_number() over (order by dist)::integer as rnk
    from (
      select ch.place_id as id, min(ch.embedding operator(extensions.<=>) p_embedding) as dist
      from app.place_chunks ch
      where p_embedding is not null and ch.embedding is not null
        and ch.place_id in (select id from candidates)
      group by ch.place_id
      order by dist
      limit 100
    ) s
  )
  select coalesce(k.id, s.id),
         coalesce(1.0 / (60 + k.rnk), 0) + coalesce(1.0 / (60 + s.rnk), 0),
         k.rnk, s.rnk
  from keyword k
  full join semantic s on s.id = k.id
  order by 2 desc
  limit least(p_limit, 100)
$$;
