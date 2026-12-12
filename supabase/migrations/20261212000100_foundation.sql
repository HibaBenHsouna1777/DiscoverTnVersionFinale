-- Foundation: extensions, schemas, shared helpers.
--
-- Schemas
--   app        tourism domain: geography, places, guides, bookings, reviews
--   billing    accounts, plans, subscriptions, invoices, usage
--   analytics  high-volume event data, partitioned by month
--   private    helper functions; never exposed through the Data API

create extension if not exists postgis    with schema extensions;
create extension if not exists vector     with schema extensions;
create extension if not exists pg_trgm    with schema extensions;
create extension if not exists unaccent   with schema extensions;
create extension if not exists citext     with schema extensions;
create extension if not exists btree_gist with schema extensions;

create schema if not exists app;
create schema if not exists billing;
create schema if not exists analytics;
create schema if not exists private;

revoke all on schema private from public;

-- Time-ordered UUID (version 7). Rows inserted together sit together in the
-- primary-key index, which keeps inserts fast on very large tables.
create or replace function private.uuid_v7() returns uuid
language sql volatile parallel safe
set search_path = ''
as $$
  select encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
              placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
              from 1 for 6),
      52, 1), 53, 1),
    'hex')::uuid
$$;

-- unaccent() is only STABLE; this wrapper pins the dictionary so it can be
-- used in generated columns and indexes.
create or replace function private.f_unaccent(text) returns text
language sql immutable parallel safe strict
set search_path = ''
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, $1) $$;

create or replace function private.touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Multilingual text: {"ar": "...", "fr": "...", "en": "..."}, at least one language.
create domain app.i18n as jsonb
  check (
    jsonb_typeof(value) = 'object'
    and value ?| array['ar', 'fr', 'en']
    and value - 'ar' - 'fr' - 'en' = '{}'::jsonb      -- no other keys
  );

-- Concatenates every language of an i18n value for full-text indexing.
create or replace function private.i18n_all(j jsonb) returns text
language sql immutable parallel safe
set search_path = ''
as $$ select coalesce(j->>'en', '') || ' ' || coalesce(j->>'fr', '') || ' ' || coalesce(j->>'ar', '') $$;

-- array_to_string is only STABLE in general; for text[] it is deterministic.
create or replace function private.join_tags(t text[]) returns text
language sql immutable parallel safe
set search_path = ''
as $$ select coalesce(array_to_string(t, ' '), '') $$;

-- Creates monthly partitions for a range-partitioned table, from last month to
-- months_ahead in the future. Safe to run repeatedly (scheduled daily).
create or replace function private.ensure_monthly_partitions(parent regclass, months_ahead int default 3)
returns void
language plpgsql
set search_path = ''
as $$
declare
  nsp text;
  rel text;
  m date;
begin
  select n.nspname, c.relname into nsp, rel
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where c.oid = parent;

  for m in
    select generate_series(date_trunc('month', now()) - interval '1 month',
                           date_trunc('month', now()) + make_interval(months => months_ahead),
                           interval '1 month')::date
  loop
    execute format(
      'create table if not exists %I.%I partition of %I.%I for values from (%L) to (%L)',
      nsp, rel || '_' || to_char(m, '"y"YYYY"m"MM'), nsp, rel, m, (m + interval '1 month')::date);
  end loop;
end $$;
