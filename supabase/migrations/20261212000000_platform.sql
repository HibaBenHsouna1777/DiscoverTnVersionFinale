-- Platform: what a hosted backend used to provide, recreated on plain Postgres
-- (Neon in production, Docker in tests). Everything after this migration is
-- ordinary Postgres and does not depend on the hosting provider.
--
--   * an `extensions` schema for extension objects
--   * the database roles the app switches to per request: anon, authenticated, service_role
--   * the `auth` schema: Better Auth's tables, plus auth.uid() for RLS policies

create schema if not exists extensions;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

-- The app connects as the database owner and switches role per transaction
-- (see lib/db). It needs membership in these roles to do that.
grant anon, authenticated, service_role to current_user;

grant usage on schema extensions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

-- Better Auth tables (column names match lib/auth/better-auth.ts).
create table if not exists auth.users (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  email          text not null unique,
  email_verified boolean not null default false,
  image          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists auth.sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  token      text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sessions_user_id_idx on auth.sessions (user_id);

create table if not exists auth.accounts (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  account_id               text not null,
  provider_id              text not null,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index if not exists accounts_user_id_idx on auth.accounts (user_id);

create table if not exists auth.verifications (
  id         uuid primary key default gen_random_uuid(),
  identifier text not null,
  value      text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists verifications_identifier_idx on auth.verifications (identifier);

-- Auth data is reachable only by the server's owner connection.
alter table auth.users         enable row level security;
alter table auth.sessions      enable row level security;
alter table auth.accounts      enable row level security;
alter table auth.verifications enable row level security;

-- The current user's id, set per transaction by lib/db (asUser). Same name and
-- behaviour as Supabase's auth.uid(), so RLS policies stay portable.
create or replace function auth.uid() returns uuid
language sql stable
set search_path = ''
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant execute on function auth.uid() to anon, authenticated, service_role;
