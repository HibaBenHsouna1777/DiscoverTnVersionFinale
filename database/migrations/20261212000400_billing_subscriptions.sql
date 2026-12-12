-- Billing: multi-tenant, provider-agnostic subscriptions.
--
-- account ──< account_members >── user        (a person, or a business with a team)
-- account ──< subscriptions ──< subscription_items >── price >── plan >── product
-- plan ──< plan_features >── feature           (what a plan unlocks, and how much)
-- account ──< usage_counters                   (atomic quota checks)
-- account ──< invoices ──< payments            (money; amounts in minor units)
--
-- An account can hold many subscriptions at once, but only one live
-- subscription per product. The billing cycle is run by the database
-- (renewal invoices, grace period, expiry), so any payment provider
-- (Konnect, Flouci, Stripe, manual transfer) only has to report payments.

create type billing.account_kind        as enum ('personal', 'organization');
create type billing.member_role         as enum ('owner', 'admin', 'member');
create type billing.billing_interval    as enum ('month', 'year', 'one_time');
create type billing.subscription_status as enum
  ('incomplete', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'expired');
create type billing.invoice_status      as enum ('draft', 'open', 'paid', 'void', 'uncollectible');
create type billing.feature_aggregate   as enum ('max', 'min', 'sum');

-- ── Accounts ────────────────────────────────────────────────────────────────

create table billing.accounts (
  id            uuid primary key default private.uuid_v7(),
  kind          billing.account_kind not null,
  name          text not null,
  -- Cascade lets a user with no billing history be deleted. Invoices reference
  -- the account without cascade, so anyone with invoices cannot be deleted
  -- outright (records must be kept): anonymize them instead.
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  billing_email extensions.citext,
  tax_id        text,                       -- matricule fiscal for Tunisian businesses
  country       char(2) not null default 'TN',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index one_personal_account on billing.accounts (owner_user_id) where kind = 'personal';
create trigger touch before update on billing.accounts for each row execute function private.touch_updated_at();

create table billing.account_members (
  account_id uuid not null references billing.accounts (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       billing.member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index on billing.account_members (user_id);

alter table app.places
  add constraint places_owner_account_fk foreign key (owner_account_id) references billing.accounts (id);

create or replace function private.is_account_member(acc uuid, min_role billing.member_role default 'member')
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from billing.account_members
    where account_id = acc and user_id = auth.uid()
      and case min_role when 'owner' then role = 'owner'
                        when 'admin' then role in ('owner', 'admin')
                        else true end)
$$;

-- ── Catalogue ───────────────────────────────────────────────────────────────

create table billing.products (
  id          smallint generated always as identity primary key,
  code        text not null unique,            -- tourist_premium, guide_pro, business_listing
  name        app.i18n not null,
  description app.i18n,
  audience    app.user_role not null,
  active      boolean not null default true
);

create table billing.plans (
  id         smallint generated always as identity primary key,
  product_id smallint not null references billing.products (id),
  code       text not null unique,
  name       app.i18n not null,
  tier       smallint not null default 0,      -- ordering for upgrades / downgrades
  active     boolean not null default true
);
create index on billing.plans (product_id);

-- Several prices per plan: currencies, monthly vs yearly, old prices kept for
-- existing subscribers (grandfathering) by setting active = false.
create table billing.prices (
  id                 uuid primary key default private.uuid_v7(),
  plan_id            smallint not null references billing.plans (id),
  currency           char(3) not null default 'TND',
  amount_minor       bigint not null check (amount_minor >= 0),   -- millimes for TND
  billing_interval   billing.billing_interval not null,
  interval_count     smallint not null default 1 check (interval_count > 0),
  trial_days         smallint not null default 0 check (trial_days >= 0),
  provider_price_ids jsonb not null default '{}',                 -- {"stripe": "price_..."}
  active             boolean not null default true,
  created_at         timestamptz not null default now()
);
create index on billing.prices (plan_id) where active;

create table billing.features (
  code            text primary key,            -- ai_trip_plans, featured_listing, ...
  description     text not null,
  aggregate       billing.feature_aggregate not null default 'max',
  reset_period    text not null default 'month' check (reset_period in ('day', 'month', 'never')),
  default_enabled boolean not null default false,
  default_limit   bigint                       -- null = unlimited when enabled
);

create table billing.plan_features (
  plan_id      smallint not null references billing.plans (id) on delete cascade,
  feature_code text not null references billing.features (code),
  enabled      boolean not null default true,
  limit_value  bigint,                         -- null = unlimited
  primary key (plan_id, feature_code)
);

-- ── Subscriptions ───────────────────────────────────────────────────────────

create table billing.subscriptions (
  id                       uuid primary key default private.uuid_v7(),
  account_id               uuid not null references billing.accounts (id),
  product_id               smallint not null references billing.products (id),
  status                   billing.subscription_status not null default 'incomplete',
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  trial_end                timestamptz,
  cancel_at_period_end     boolean not null default false,
  canceled_at              timestamptz,
  ended_at                 timestamptz,
  provider                 text not null default 'manual',
  provider_subscription_id text,
  metadata                 jsonb not null default '{}',
  version                  integer not null default 1,     -- optimistic locking for webhook races
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  check (current_period_end is null or current_period_end > current_period_start)
);
-- Many subscriptions per account, at most one live per product.
create unique index one_live_subscription_per_product on billing.subscriptions (account_id, product_id)
  where status in ('incomplete', 'trialing', 'active', 'past_due', 'paused');
create unique index on billing.subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;
create index subscriptions_renewal_due on billing.subscriptions (current_period_end)
  where status in ('trialing', 'active', 'past_due');
create trigger touch before update on billing.subscriptions for each row execute function private.touch_updated_at();

create table billing.subscription_items (
  id              uuid primary key default private.uuid_v7(),
  subscription_id uuid not null references billing.subscriptions (id) on delete cascade,
  price_id        uuid not null references billing.prices (id),
  quantity        integer not null default 1 check (quantity > 0),
  place_id        uuid references app.places (id),   -- e.g. which listing is featured
  created_at      timestamptz not null default now()
);
create index on billing.subscription_items (subscription_id);
create index on billing.subscription_items (place_id) where place_id is not null;

-- Append-only history of every status change.
create table billing.subscription_events (
  id              bigint generated always as identity primary key,
  subscription_id uuid not null references billing.subscriptions (id) on delete cascade,
  from_status     billing.subscription_status,
  to_status       billing.subscription_status not null,
  reason          text,
  created_at      timestamptz not null default now()
);
create index on billing.subscription_events (subscription_id, created_at);

create or replace function private.log_subscription_status() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into billing.subscription_events (subscription_id, from_status, to_status, reason)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status,
            current_setting('billing.reason', true));
  end if;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  return new;
end $$;

create trigger log_status_ins after insert on billing.subscriptions
for each row execute function private.log_subscription_status();
create trigger log_status_upd before update on billing.subscriptions
for each row execute function private.log_subscription_status();

-- ── Invoices and payments ───────────────────────────────────────────────────

create sequence billing.invoice_number_seq;

create table billing.invoices (
  id              uuid primary key default private.uuid_v7(),
  number          text not null unique
                    default 'INV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('billing.invoice_number_seq')::text, 7, '0'),
  account_id      uuid not null references billing.accounts (id),
  subscription_id uuid references billing.subscriptions (id),
  status          billing.invoice_status not null default 'open',
  currency        char(3) not null,
  subtotal_minor  bigint not null check (subtotal_minor >= 0),
  tax_rate_bp     integer not null default 1900,     -- basis points; 19% standard VAT in Tunisia
  tax_minor       bigint not null check (tax_minor >= 0),
  total_minor     bigint generated always as (subtotal_minor + tax_minor) stored,
  period_start    timestamptz,
  period_end      timestamptz,
  due_at          timestamptz not null default now() + interval '7 days',
  paid_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index on billing.invoices (account_id, created_at desc);
create index on billing.invoices (subscription_id);
create index invoices_open_due on billing.invoices (due_at) where status = 'open';
-- One renewal invoice per subscription period, even if the renewal job runs twice.
create unique index one_invoice_per_period on billing.invoices (subscription_id, period_start)
  where subscription_id is not null and status <> 'void';

create table billing.invoice_lines (
  id           bigint generated always as identity primary key,
  invoice_id   uuid not null references billing.invoices (id) on delete cascade,
  price_id     uuid references billing.prices (id),
  description  text not null,
  quantity     integer not null default 1,
  amount_minor bigint not null
);
create index on billing.invoice_lines (invoice_id);

create table billing.payments (
  id                  uuid primary key default private.uuid_v7(),
  invoice_id          uuid not null references billing.invoices (id),
  provider            text not null,
  provider_payment_id text not null,
  amount_minor        bigint not null check (amount_minor > 0),
  currency            char(3) not null,
  status              text not null check (status in ('succeeded', 'failed', 'refunded')),
  created_at          timestamptz not null default now(),
  unique (provider, provider_payment_id)          -- a webhook delivered twice is applied once
);
create index on billing.payments (invoice_id);

-- Raw webhook log: store first, process after. Primary key makes redelivery a no-op.
create table billing.webhook_events (
  provider     text not null,
  event_id     text not null,
  type         text not null,
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text,
  primary key (provider, event_id)
);
create index webhook_unprocessed on billing.webhook_events (received_at) where processed_at is null;

-- ── Usage and quotas ────────────────────────────────────────────────────────

create table billing.usage_counters (
  account_id   uuid not null references billing.accounts (id) on delete cascade,
  feature_code text not null references billing.features (code),
  period_start timestamptz not null,
  used         bigint not null default 0,
  primary key (account_id, feature_code, period_start)
);

-- Detailed usage log, partitioned by month so it can grow without slowing down.
create table billing.usage_events (
  id           uuid not null default private.uuid_v7(),
  account_id   uuid not null,
  feature_code text not null,
  quantity     integer not null,
  allowed      boolean not null,
  occurred_at  timestamptz not null default now(),
  metadata     jsonb not null default '{}',
  primary key (id, occurred_at)
) partition by range (occurred_at);
create table billing.usage_events_default partition of billing.usage_events default;
create index on billing.usage_events using brin (occurred_at);
create index on billing.usage_events (account_id, occurred_at);
select private.ensure_monthly_partitions('billing.usage_events');

-- ── Functions ───────────────────────────────────────────────────────────────

-- Statuses that grant features. past_due keeps access during the grace period.
create or replace function private.grants_access(s billing.subscription_status) returns boolean
language sql immutable
set search_path = ''
as $$ select s in ('trialing', 'active', 'past_due') $$;

-- What an account may use for one feature, combining every live subscription.
create or replace function billing.entitlement(p_account_id uuid, p_feature text)
returns table (enabled boolean, limit_value bigint)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  f billing.features;
  any_enabled boolean;
  any_unlimited boolean;
  agg_limit bigint;
begin
  select * into f from billing.features where code = p_feature;
  if not found then
    raise exception 'unknown feature %', p_feature using errcode = '22023';
  end if;

  select bool_or(pf.enabled),
         bool_or(pf.enabled and pf.limit_value is null),
         case f.aggregate
           when 'max' then max(pf.limit_value * si.quantity)
           when 'min' then min(pf.limit_value)
           when 'sum' then sum(pf.limit_value * si.quantity)::bigint
         end
    into any_enabled, any_unlimited, agg_limit
  from billing.subscriptions s
  join billing.subscription_items si on si.subscription_id = s.id
  join billing.prices pr on pr.id = si.price_id
  join billing.plan_features pf on pf.plan_id = pr.plan_id and pf.feature_code = p_feature and pf.enabled
  where s.account_id = p_account_id
    and private.grants_access(s.status)
    -- past_due keeps access after the period ends, until run_billing_cycle expires it.
    and (s.current_period_end is null or s.current_period_end > now() or s.status = 'past_due');

  if not coalesce(any_enabled, false) then
    return query select f.default_enabled, f.default_limit;
  elsif any_unlimited and f.aggregate <> 'min' then
    return query select true, null::bigint;
  elsif f.aggregate = 'sum' and f.default_limit is not null then
    return query select true, agg_limit + f.default_limit;    -- plan adds on top of the free allowance
  else
    return query select true, agg_limit;
  end if;
end $$;

-- Atomically spends quota. Safe under concurrency: the counter update only
-- succeeds while it stays within the limit. Called by the AI service.
create or replace function billing.consume_quota(p_account_id uuid, p_feature text, p_qty integer default 1)
returns table (allowed boolean, used bigint, limit_value bigint)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  e record;
  v_period timestamptz;
  v_used bigint;
  v_reset text;
begin
  if p_qty <= 0 then
    raise exception 'quantity must be positive' using errcode = '22023';
  end if;

  select * into e from billing.entitlement(p_account_id, p_feature);
  select reset_period into v_reset from billing.features where code = p_feature;
  v_period := case v_reset when 'day' then date_trunc('day', now())
                           when 'month' then date_trunc('month', now())
                           else 'epoch'::timestamptz end;

  if e.enabled and (e.limit_value is null or p_qty <= e.limit_value) then
    insert into billing.usage_counters as c (account_id, feature_code, period_start, used)
    values (p_account_id, p_feature, v_period, p_qty)
    on conflict (account_id, feature_code, period_start)
      do update set used = c.used + excluded.used
      where e.limit_value is null or c.used + excluded.used <= e.limit_value
    returning c.used into v_used;
  end if;

  insert into billing.usage_events (account_id, feature_code, quantity, allowed)
  values (p_account_id, p_feature, p_qty, v_used is not null);

  if v_used is null then
    select c.used into v_used from billing.usage_counters c
    where c.account_id = p_account_id and c.feature_code = p_feature and c.period_start = v_period;
    return query select false, coalesce(v_used, 0), e.limit_value;
  else
    return query select true, v_used, e.limit_value;
  end if;
end $$;

-- Starts a subscription for one price. Trial if the price has one, otherwise
-- 'incomplete' with an open invoice until the first payment arrives.
create or replace function billing.start_subscription(
  p_account_id uuid, p_price_id uuid, p_quantity integer default 1, p_place_id uuid default null,
  p_provider text default 'manual')
returns billing.subscriptions
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  pr billing.prices;
  v_product smallint;
  s billing.subscriptions;
  v_period interval;
begin
  select * into pr from billing.prices where id = p_price_id and active;
  if not found then
    raise exception 'price not available' using errcode = 'P0002';
  end if;
  select product_id into v_product from billing.plans where id = pr.plan_id;
  v_period := private.interval_of(pr);

  perform set_config('billing.reason', 'started', true);
  insert into billing.subscriptions (account_id, product_id, status, current_period_start,
                                     current_period_end, trial_end, provider)
  values (p_account_id, v_product,
          case when pr.trial_days > 0 then 'trialing' else 'incomplete' end::billing.subscription_status,
          now(),
          case when pr.trial_days > 0 then now() + make_interval(days => pr.trial_days) else now() + v_period end,
          case when pr.trial_days > 0 then now() + make_interval(days => pr.trial_days) end,
          p_provider)
  returning * into s;

  insert into billing.subscription_items (subscription_id, price_id, quantity, place_id)
  values (s.id, pr.id, p_quantity, p_place_id);

  if pr.trial_days = 0 then
    perform private.create_invoice(s.id, s.current_period_start, s.current_period_end);
  end if;
  return s;
exception when unique_violation then
  raise exception 'account already has a live subscription for this product' using errcode = '23505';
end $$;

create or replace function private.interval_of(pr billing.prices) returns interval
language sql immutable
set search_path = ''
as $$
  select case pr.billing_interval
    when 'month' then make_interval(months => pr.interval_count)
    when 'year' then make_interval(years => pr.interval_count)
    else interval '100 years' end
$$;

create or replace function private.create_invoice(p_subscription_id uuid, p_start timestamptz, p_end timestamptz)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  s billing.subscriptions;
  v_sub bigint;
  v_cur char(3);
  v_id uuid;
begin
  select * into s from billing.subscriptions where id = p_subscription_id;
  select sum(pr.amount_minor * si.quantity), min(pr.currency)
    into v_sub, v_cur
  from billing.subscription_items si join billing.prices pr on pr.id = si.price_id
  where si.subscription_id = s.id;

  insert into billing.invoices (account_id, subscription_id, currency, subtotal_minor, tax_minor, period_start, period_end)
  values (s.account_id, s.id, v_cur, v_sub, round(v_sub * 0.19), p_start, p_end)
  on conflict (subscription_id, period_start) where subscription_id is not null and status <> 'void' do nothing
  returning id into v_id;

  if v_id is not null then
    insert into billing.invoice_lines (invoice_id, price_id, description, quantity, amount_minor)
    select v_id, pr.id, pl.code, si.quantity, pr.amount_minor * si.quantity
    from billing.subscription_items si
    join billing.prices pr on pr.id = si.price_id
    join billing.plans pl on pl.id = pr.plan_id
    where si.subscription_id = s.id;
  end if;
  return v_id;
end $$;

-- Records a provider payment. Idempotent: the same provider payment id is
-- applied once. A full payment marks the invoice paid and activates or
-- renews the subscription.
create or replace function billing.record_payment(
  p_invoice_id uuid, p_provider text, p_provider_payment_id text, p_amount_minor bigint, p_currency char(3))
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  inv billing.invoices;
  v_paid bigint;
begin
  insert into billing.payments (invoice_id, provider, provider_payment_id, amount_minor, currency, status)
  values (p_invoice_id, p_provider, p_provider_payment_id, p_amount_minor, p_currency, 'succeeded')
  on conflict (provider, provider_payment_id) do nothing;
  if not found then
    return false;                       -- duplicate delivery
  end if;

  select * into inv from billing.invoices where id = p_invoice_id for update;
  if inv.currency <> p_currency then
    raise exception 'currency mismatch' using errcode = '22023';
  end if;

  select sum(amount_minor) into v_paid from billing.payments
  where invoice_id = inv.id and status = 'succeeded';

  if inv.status = 'open' and v_paid >= inv.total_minor then
    update billing.invoices set status = 'paid', paid_at = now() where id = inv.id;
    if inv.subscription_id is not null then
      perform set_config('billing.reason', 'payment received', true);
      update billing.subscriptions
         set status = 'active',
             current_period_start = inv.period_start,
             current_period_end = inv.period_end
       where id = inv.subscription_id and status in ('incomplete', 'trialing', 'active', 'past_due');
    end if;
  end if;
  return true;
end $$;

create or replace function billing.cancel_subscription(p_subscription_id uuid, p_at_period_end boolean default true)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  perform set_config('billing.reason', 'canceled by customer', true);
  if p_at_period_end then
    update billing.subscriptions set cancel_at_period_end = true, canceled_at = now()
    where id = p_subscription_id and status in ('trialing', 'active', 'past_due');
  else
    update billing.subscriptions set status = 'canceled', canceled_at = now(), ended_at = now()
    where id = p_subscription_id and status not in ('canceled', 'expired');
  end if;
end $$;

-- The billing clock, run every few minutes by a scheduler. Each step touches a
-- bounded batch and is safe to rerun.
--   1. Period ended and cancel requested      -> canceled
--   2. Period ended, renewal due              -> invoice for the next period, status past_due
--   3. renewal invoice unpaid after the grace -> expired
create or replace function billing.run_billing_cycle(p_grace interval default interval '7 days', p_batch integer default 500)
returns table (canceled integer, invoiced integer, expired integer)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  r record;
  n_cancel integer := 0;
  n_inv integer := 0;
  n_exp integer := 0;
begin
  perform set_config('billing.reason', 'period ended, cancel requested', true);
  with c as (
    update billing.subscriptions set status = 'canceled', ended_at = current_period_end
    where id in (select id from billing.subscriptions
                 where cancel_at_period_end and status in ('trialing', 'active', 'past_due')
                   and current_period_end <= now()
                 limit p_batch for update skip locked)
    returning 1)
  select count(*) into n_cancel from c;

  for r in
    select s.id, s.current_period_end, private.interval_of(pr) as step
    from billing.subscriptions s
    join lateral (select price_id from billing.subscription_items where subscription_id = s.id limit 1) si on true
    join billing.prices pr on pr.id = si.price_id
    where s.status in ('trialing', 'active') and not s.cancel_at_period_end
      and s.current_period_end <= now()
    limit p_batch
    for update of s skip locked
  loop
    if private.create_invoice(r.id, r.current_period_end, r.current_period_end + r.step) is not null then
      n_inv := n_inv + 1;
    end if;
    perform set_config('billing.reason', 'renewal invoice open', true);
    update billing.subscriptions set status = 'past_due' where id = r.id;
  end loop;

  perform set_config('billing.reason', 'unpaid after grace period', true);
  with x as (
    update billing.subscriptions set status = 'expired', ended_at = now()
    where id in (select id from billing.subscriptions
                 where status = 'past_due'
                   -- grace counts from when the renewal invoice was issued
                   and exists (select 1 from billing.invoices i
                               where i.subscription_id = billing.subscriptions.id and i.status = 'open'
                                 and i.created_at + p_grace <= now())
                 limit p_batch for update skip locked)
    returning 1)
  select count(*) into n_exp from x;

  return query select n_cancel, n_inv, n_exp;
end $$;
