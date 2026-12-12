-- Row Level Security and grants.
--
-- Rules of thumb:
--   * Every table has RLS on. No policy = no access (except service_role).
--   * Public content is readable by anyone when published.
--   * Users read and change only their own rows.
--   * Money and roles are never written by clients: only by security-definer
--     functions or by the service role (webhooks, workers).
--   * auth.uid() is wrapped in (select ...) so Postgres evaluates it once per
--     query, not once per row.

grant usage on schema app       to anon, authenticated, service_role;
grant usage on schema billing   to authenticated, service_role;
grant usage on schema analytics to service_role;
grant usage on schema private   to anon, authenticated, service_role;   -- needed to call helpers inside policies
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.has_role(app.user_role), private.is_admin(),
                          private.is_account_member(uuid, billing.member_role),
                          private.f_unaccent(text), private.i18n_all(jsonb), private.join_tags(text[]), private.uuid_v7(),
                          private.grants_access(billing.subscription_status)
  to anon, authenticated;

grant all on all tables    in schema app, billing, analytics to service_role;
grant all on all sequences in schema app, billing, analytics to service_role;
grant execute on all functions in schema app, billing, private to service_role;

do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('app', 'billing', 'analytics')
  loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

-- ── Public content ──────────────────────────────────────────────────────────

grant select on app.regions, app.governorates, app.cities, app.places, app.media,
                app.guides, app.guide_cities, app.reviews, app.place_sources
  to anon, authenticated;

create policy read_all on app.regions      for select using (true);
create policy read_all on app.governorates for select using (true);
create policy read_published on app.cities for select using (status = 'published' or (select private.is_admin()));
create policy read_published on app.places for select
  using ((status = 'published' and deleted_at is null)
         or (select private.is_admin())
         or (owner_account_id is not null and private.is_account_member(owner_account_id)));
create policy read_published on app.media for select using (status = 'published' or (select private.is_admin()));
create policy read_active on app.guides for select
  using (status = 'active' or profile_id = (select auth.uid()) or (select private.is_admin()));
create policy read_all on app.guide_cities for select using (true);
create policy read_published on app.reviews for select
  using (status = 'published' or user_id = (select auth.uid()) or (select private.is_admin()));
create policy read_all on app.place_sources for select using (true);

-- Admins manage all content.
grant insert, update, delete on app.regions, app.governorates, app.cities, app.places, app.media,
                                app.guide_cities, app.place_sources
  to authenticated;
create policy admin_write on app.regions      for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on app.governorates for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on app.cities       for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on app.places       for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on app.media        for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on app.place_sources for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- Business owners edit the practical details of listings they claimed.
-- The policy limits which rows; the trigger limits which columns (column
-- grants cannot, because admins share the same database role).
create policy owner_edit on app.places for update to authenticated
  using (owner_account_id is not null and private.is_account_member(owner_account_id, 'admin'))
  with check (owner_account_id is not null and private.is_account_member(owner_account_id, 'admin'));

create or replace function private.guard_place_update() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  editable constant text[] := array['description', 'phone', 'website', 'opening_hours',
                                    'avg_price_tnd', 'attributes', 'updated_at', 'search'];
begin
  if current_user = 'authenticated' and not private.is_admin()
     and (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception 'owners may only edit description, contact details, hours, price and attributes'
      using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_owner_update before update on app.places
for each row execute function private.guard_place_update();

-- Guides manage their own cities.
create policy guide_cities_own on app.guide_cities for all to authenticated
  using (exists (select 1 from app.guides g where g.id = guide_id and g.profile_id = (select auth.uid())))
  with check (exists (select 1 from app.guides g where g.id = guide_id and g.profile_id = (select auth.uid())));

-- ── Own data ────────────────────────────────────────────────────────────────

grant select, update on app.profiles to authenticated;
create policy own_profile_read   on app.profiles for select to authenticated using (id = (select auth.uid()) or (select private.is_admin()));
create policy own_profile_update on app.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on app.user_roles to authenticated;
create policy own_roles on app.user_roles for select to authenticated using (user_id = (select auth.uid()) or (select private.is_admin()));
grant insert, delete on app.user_roles to authenticated;
create policy admin_roles on app.user_roles for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- Guide profile: a user creates and edits their own, but cannot activate or verify it.
grant insert on app.guides to authenticated;
grant update (bio, languages, hourly_rate_tourist, hourly_rate_local) on app.guides to authenticated;
create policy guide_create on app.guides for insert to authenticated
  with check (profile_id = (select auth.uid()) and status = 'pending' and verified_at is null);
create policy guide_edit on app.guides for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));

-- Activating or verifying a guide is an admin action, done through this function only.
create or replace function app.set_guide_status(p_guide_id uuid, p_status text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  update app.guides
     set status = p_status,
         verified_at = case when p_status = 'active' then coalesce(verified_at, now()) else verified_at end
   where id = p_guide_id;
  if p_status = 'active' then
    insert into app.user_roles (user_id, role, granted_by)
    select profile_id, 'guide', auth.uid() from app.guides where id = p_guide_id
    on conflict do nothing;
  end if;
end $$;
revoke execute on function app.set_guide_status(uuid, text) from public, anon;
grant execute on function app.set_guide_status(uuid, text) to authenticated;

-- Bookings: visible to the tourist and the guide; written only through app.create_booking / app.set_booking_status.
grant select on app.bookings to authenticated;
create policy booking_parties on app.bookings for select to authenticated
  using (tourist_id = (select auth.uid())
         or exists (select 1 from app.guides g where g.id = guide_id and g.profile_id = (select auth.uid()))
         or (select private.is_admin()));
grant execute on function app.create_booking(uuid, timestamptz, integer, uuid, uuid, text, text),
                          app.set_booking_status(uuid, app.booking_status)
  to authenticated;

-- Reviews: write your own, only as yourself.
grant insert, update (rating, body, lang), delete on app.reviews to authenticated;
create policy review_insert on app.reviews for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'published');
create policy review_update on app.reviews for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy review_delete on app.reviews for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

grant select on app.review_insights to anon, authenticated;
create policy read_all on app.review_insights for select using (true);

grant select, insert, update (feedback, title), delete on app.itineraries to authenticated;
create policy own on app.itineraries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, delete on app.saved_places to authenticated;
create policy own on app.saved_places for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Search runs with definer rights and returns published places only.
grant execute on function app.search_places(text, extensions.vector, text, app.place_category,
                                            double precision, double precision, integer, integer)
  to anon, authenticated;

-- place_chunks and embedding_jobs: service role only (AI service and worker). No policies on purpose.

-- ── Billing: members read their account; all writes go through the service role ──

grant select on billing.accounts, billing.account_members, billing.subscriptions, billing.subscription_items,
                billing.subscription_events, billing.invoices, billing.invoice_lines, billing.payments,
                billing.usage_counters
  to authenticated;
grant select on billing.products, billing.plans, billing.prices, billing.features, billing.plan_features
  to anon, authenticated;
grant usage on schema billing to anon;

create policy catalogue on billing.products      for select using (active);
create policy catalogue on billing.plans         for select using (active);
create policy catalogue on billing.prices        for select using (active);
create policy catalogue on billing.features      for select using (true);
create policy catalogue on billing.plan_features for select using (true);

create policy member_read on billing.accounts        for select to authenticated using (private.is_account_member(id));
create policy member_read on billing.account_members for select to authenticated using (private.is_account_member(account_id));
create policy member_read on billing.subscriptions   for select to authenticated using (private.is_account_member(account_id));
create policy member_read on billing.invoices        for select to authenticated using (private.is_account_member(account_id));
create policy member_read on billing.usage_counters  for select to authenticated using (private.is_account_member(account_id));
create policy member_read on billing.subscription_items for select to authenticated
  using (exists (select 1 from billing.subscriptions s where s.id = subscription_id and private.is_account_member(s.account_id)));
create policy member_read on billing.subscription_events for select to authenticated
  using (exists (select 1 from billing.subscriptions s where s.id = subscription_id and private.is_account_member(s.account_id)));
create policy member_read on billing.invoice_lines for select to authenticated
  using (exists (select 1 from billing.invoices i where i.id = invoice_id and private.is_account_member(i.account_id)));
create policy member_read on billing.payments for select to authenticated
  using (exists (select 1 from billing.invoices i where i.id = invoice_id and private.is_account_member(i.account_id)));

-- Customers may ask to cancel; the function checks they own the account.
create or replace function billing.cancel_my_subscription(p_subscription_id uuid, p_at_period_end boolean default true)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from billing.subscriptions s
                 where s.id = p_subscription_id and private.is_account_member(s.account_id, 'admin')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform billing.cancel_subscription(p_subscription_id, p_at_period_end);
end $$;

-- What the signed-in user's accounts are entitled to, for the UI.
create or replace function billing.my_entitlements()
returns table (account_id uuid, feature_code text, enabled boolean, limit_value bigint, used bigint)
language sql stable security definer
set search_path = ''
as $$
  select m.account_id, f.code, e.enabled, e.limit_value,
         coalesce((select c.used from billing.usage_counters c
                   where c.account_id = m.account_id and c.feature_code = f.code
                     and c.period_start = case f.reset_period when 'day' then date_trunc('day', now())
                                                              when 'month' then date_trunc('month', now())
                                                              else 'epoch'::timestamptz end), 0)
  from billing.account_members m
  cross join billing.features f
  cross join lateral billing.entitlement(m.account_id, f.code) e
  where m.user_id = auth.uid()
$$;

revoke execute on all functions in schema billing from public, anon;
grant execute on function billing.cancel_my_subscription(uuid, boolean), billing.my_entitlements() to authenticated;
-- consume_quota, record_payment, start_subscription, run_billing_cycle: service role only.
revoke execute on function billing.consume_quota(uuid, text, integer), billing.record_payment(uuid, text, text, bigint, char),
                           billing.start_subscription(uuid, uuid, integer, uuid, text), billing.run_billing_cycle(interval, integer),
                           billing.cancel_subscription(uuid, boolean), billing.entitlement(uuid, text)
  from authenticated;

revoke execute on function app.create_booking(uuid, timestamptz, integer, uuid, uuid, text, text),
                           app.set_booking_status(uuid, app.booking_status)
  from public, anon;
