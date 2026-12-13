-- Database tests (pgTAP). Run: supabase test db   or   scripts/db/test.sh
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;

select plan(66);

-- ── Helpers: act as a user ──────────────────────────────────────────────────
create function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', uid::text, true),   -- older auth.uid() reads this one
         set_config('role', 'authenticated', true)
$$;
create function pg_temp.anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true),
         set_config('role', 'anon', true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true),
         set_config('role', 'postgres', true)
$$;

-- ── Structure ───────────────────────────────────────────────────────────────
select is(
  (select count(*)::int from pg_tables where schemaname in ('app', 'billing', 'analytics') and not rowsecurity
     and tablename not like '%\_y20%' and tablename not like '%\_default'),
  0, 'RLS is enabled on every table');
select has_table('app', 'places', 'app.places exists');
select is((select count(*)::int from app.governorates), 24, '24 governorates seeded');
select ok((select count(*) from pg_inherits where inhparent = 'analytics.events'::regclass) >= 5,
          'analytics.events has monthly partitions');

-- ── Users ───────────────────────────────────────────────────────────────────
insert into auth.users (id, email, name) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.test',   'Admin'),
  ('00000000-0000-0000-0000-00000000000b', 'tourist@example.test', 'Tourist'),
  ('00000000-0000-0000-0000-00000000000c', 'guide@example.test',   'Guide'),
  ('00000000-0000-0000-0000-00000000000d', 'owner@example.test',   'Owner');

select is((select count(*)::int from app.profiles), 4, 'sign-up creates a profile');
select is((select count(*)::int from billing.accounts where kind = 'personal'), 4, 'sign-up creates a personal account');
select ok(exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-00000000000b' and role = 'tourist'),
          'sign-up grants the tourist role');
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000a', 'admin');

-- ── Content and visibility ──────────────────────────────────────────────────
insert into app.cities (id, slug, name, center, governorate_id) values
  ('10000000-0000-0000-0000-000000000001', 'tunis', '{"fr":"Tunis","en":"Tunis"}',
   extensions.st_point(10.1815, 36.8065, 4326)::extensions.geography,
   (select id from app.governorates where slug = 'tunis'));
insert into app.places (id, city_id, category, slug, name, description, tags, location, status) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'attraction', 'medina',
   '{"fr":"Médina de Tunis","en":"Medina of Tunis","ar":"مدينة تونس العتيقة"}',
   '{"en":"Old walled city with souks and mosques"}', '{unesco,history}',
   extensions.st_point(10.1700, 36.7990, 4326)::extensions.geography, 'published'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'restaurant', 'draft-place',
   '{"fr":"Brouillon"}', null, '{}', null, 'draft');

select ok(exists (select 1 from app.embedding_jobs where place_id = '20000000-0000-0000-0000-000000000001'),
          'new place is queued for embedding');

select pg_temp.anon();
select is((select count(*)::int from app.places), 1, 'anonymous visitors see published places only');
select throws_ok($$ insert into app.places (city_id, category, slug, name) values
                    ('10000000-0000-0000-0000-000000000001', 'other', 'x', '{"en":"x"}') $$,
                 '42501', null, 'anonymous visitors cannot write places');
select throws_ok($$ select count(*) from app.place_chunks $$, '42501', null, 'embeddings are hidden from the public API');
select is((select place_id from app.search_places('medina') limit 1), '20000000-0000-0000-0000-000000000001'::uuid,
          'keyword search finds a place');
select is((select place_id from app.search_places('MÉDINA') limit 1), '20000000-0000-0000-0000-000000000001'::uuid,
          'search ignores accents and case');
select is((select count(*)::int from app.search_places('medina', p_lat => 33.8, p_lng => 10.85, p_radius_m => 5000)), 0,
          'radius filter excludes far places');
select pg_temp.reset();

select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select throws_ok($$ update app.user_roles set role = 'admin' where user_id = '00000000-0000-0000-0000-00000000000b' $$,
                 '42501', null, 'users cannot make themselves admin');
select is((select count(*)::int from app.profiles), 1, 'users see only their own profile');
select pg_temp.reset();

-- ── Business owner may edit details, not status ─────────────────────────────
insert into billing.accounts (id, kind, name, owner_user_id) values
  ('30000000-0000-0000-0000-000000000001', 'organization', 'Café du Port', '00000000-0000-0000-0000-00000000000d');
insert into billing.account_members values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', 'owner');
update app.places set owner_account_id = '30000000-0000-0000-0000-000000000001'
 where id = '20000000-0000-0000-0000-000000000001';

select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select lives_ok($$ update app.places set phone = '+216 71 000 000' where id = '20000000-0000-0000-0000-000000000001' $$,
                'owner can edit contact details');
select throws_ok($$ update app.places set status = 'archived' where id = '20000000-0000-0000-0000-000000000001' $$,
                 '42501', null, 'owner cannot change status');
select pg_temp.reset();

-- ── Guides and bookings ─────────────────────────────────────────────────────
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
insert into app.guides (id, profile_id, languages, hourly_rate_tourist, hourly_rate_local)
values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', '{fr,en}', 50, 20);
select throws_ok($$ select app.set_guide_status('40000000-0000-0000-0000-000000000001', 'active') $$,
                 '42501', null, 'a guide cannot approve themselves');
select throws_ok($$ update app.guides set status = 'active' where id = '40000000-0000-0000-0000-000000000001' $$,
                 '42501', null, 'a guide cannot set their own status directly');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ select app.set_guide_status('40000000-0000-0000-0000-000000000001', 'active') $$, 'admin approves a guide');
select pg_temp.reset();
select ok(exists (select 1 from app.user_roles where user_id = '00000000-0000-0000-0000-00000000000c' and role = 'guide'),
          'approval grants the guide role');

select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select throws_ok($$ insert into app.bookings (guide_id, tourist_id, starts_at, ends_at, hours, unit_price, total_price, commission, net_amount)
                    values ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b',
                            now() + interval '1 day', now() + interval '1 day 2 hours', 2, 1, 1, 0, 1) $$,
                 '42501', null, 'bookings cannot be inserted directly with a chosen price');
select is((select total_price from app.create_booking('40000000-0000-0000-0000-000000000001',
                                                      date_trunc('hour', now()) + interval '2 days', 3, p_idempotency_key => 'k1')),
          150.00::numeric, 'price is computed by the server: 3 h x 50');
select is((select commission from app.bookings where idempotency_key = 'k1'), 30.00::numeric, 'default commission is 20%');
select is((select count(*)::int from app.create_booking('40000000-0000-0000-0000-000000000001',
                                                        date_trunc('hour', now()) + interval '2 days', 3, p_idempotency_key => 'k1')),
          1, 'retrying with the same key returns the same booking');
select is((select count(*)::int from app.bookings), 1, '... and does not create a second one');
select throws_ok($$ select app.create_booking('40000000-0000-0000-0000-000000000001',
                                              date_trunc('hour', now()) + interval '2 days 1 hour', 2) $$,
                 '23P01', null, 'overlapping booking for the same guide is rejected');
select pg_temp.reset();

-- ── Subscriptions ───────────────────────────────────────────────────────────
create temp table ids as
select (select id from billing.accounts where owner_user_id = '00000000-0000-0000-0000-00000000000b' and kind = 'personal') as tourist_acc,
       (select id from billing.accounts where owner_user_id = '00000000-0000-0000-0000-00000000000c' and kind = 'personal') as guide_acc,
       (select pr.id from billing.prices pr join billing.plans p on p.id = pr.plan_id
         where p.code = 'tourist_premium' and pr.billing_interval = 'month') as premium_price,
       (select pr.id from billing.prices pr join billing.plans p on p.id = pr.plan_id
         where p.code = 'guide_pro') as guide_price,
       (select pr.id from billing.prices pr join billing.plans p on p.id = pr.plan_id
         where p.code = 'business_basic') as basic_price;

-- Free tier: 3 trip plans a month.
select is((select allowed from billing.consume_quota((select tourist_acc from ids), 'ai_trip_plans')), true, 'free plan: trip plan 1 allowed');
do $$ begin perform billing.consume_quota((select tourist_acc from ids), 'ai_trip_plans');
             perform billing.consume_quota((select tourist_acc from ids), 'ai_trip_plans'); end $$;
select is((select allowed from billing.consume_quota((select tourist_acc from ids), 'ai_trip_plans')), false, 'free plan: trip plan 4 refused');

select is((select status::text from billing.start_subscription((select tourist_acc from ids), (select premium_price from ids))),
          'trialing', 'premium starts with a trial');
select is((select limit_value from billing.entitlement((select tourist_acc from ids), 'ai_trip_plans')), null::bigint,
          'premium makes trip plans unlimited');
select is((select allowed from billing.consume_quota((select tourist_acc from ids), 'ai_trip_plans')), true, 'quota allowed again');

select throws_ok($$ select billing.start_subscription((select tourist_acc from ids), (select premium_price from ids)) $$,
                 '23505', null, 'one live subscription per product');
select lives_ok($$ select billing.start_subscription((select tourist_acc from ids), (select basic_price from ids)) $$,
                'the same account can hold subscriptions to other products');
select is((select count(*)::int from billing.subscriptions where account_id = (select tourist_acc from ids)), 2,
          'account now has two live subscriptions');

-- Paid plan: invoice first, active after payment, duplicate webhook ignored.
do $$ begin perform billing.start_subscription((select guide_acc from ids), (select guide_price from ids)); end $$;
update billing.subscriptions set status = 'incomplete', trial_end = null where account_id = (select guide_acc from ids);
do $$ begin perform private.create_invoice(s.id, s.current_period_start, s.current_period_end)
  from billing.subscriptions s where s.account_id = (select guide_acc from ids); end $$;
create temp table inv as select * from billing.invoices where account_id = (select guide_acc from ids);
select is((select total_minor from inv), 46410::bigint, 'invoice adds 19% VAT: 39.000 + 7.410 TND');
select is(billing.record_payment((select id from inv), 'konnect', 'pay_1', 46410, 'TND'), true, 'payment recorded');
select is(billing.record_payment((select id from inv), 'konnect', 'pay_1', 46410, 'TND'), false, 'duplicate webhook is ignored');
select is((select status::text from billing.subscriptions where account_id = (select guide_acc from ids)), 'active',
          'payment activates the subscription');

-- Guide Pro lowers the commission on new bookings to 12%.
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select is((select commission from app.create_booking('40000000-0000-0000-0000-000000000001',
                                                     date_trunc('hour', now()) + interval '5 days', 2)),
          12.00::numeric, 'Guide Pro commission applies: 12% of 100');
select pg_temp.reset();

-- Billing clock: period ends -> renewal invoice + past_due -> expired after grace.
update billing.subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '10 days'
 where account_id = (select guide_acc from ids);
select is((select invoiced from billing.run_billing_cycle()), 1, 'billing cycle issues a renewal invoice');
select is((select status::text from billing.subscriptions where account_id = (select guide_acc from ids)), 'past_due',
          'late renewal gets a grace period, not immediate expiry');
select is((select expired from billing.run_billing_cycle(interval '7 days')), 0, 'still inside the grace period');
update billing.invoices set created_at = now() - interval '8 days'
 where account_id = (select guide_acc from ids) and status = 'open';
select is((select expired from billing.run_billing_cycle(interval '7 days')), 1, 'unpaid 7 days after the renewal invoice: expired');
select ok((select count(*) from billing.subscription_events s join billing.subscriptions x on x.id = s.subscription_id
           where x.account_id = (select guide_acc from ids)) >= 4, 'every status change is logged');

-- ── Contributions ───────────────────────────────────────────────────────────
insert into app.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000000b', 'local');
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select lives_ok($$ insert into app.places (id, city_id, category, slug, name, status, created_by) values
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-000000000001', 'cafe', 'cafe-local',
   '{"fr":"Café local"}', 'in_review', '00000000-0000-0000-0000-00000000000b') $$, 'a local can propose a place');
select throws_ok($$ insert into app.places (city_id, category, slug, name, status, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'cafe', 'cafe-pub', '{"fr":"x"}', 'published', '00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, 'a local cannot publish directly');
select lives_ok($$ update app.places set name = '{"fr":"Café du coin"}' where id = '20000000-0000-0000-0000-0000000000c1' $$,
  'a contributor can edit their own draft');
select throws_ok($$ update app.places set status = 'published' where id = '20000000-0000-0000-0000-0000000000c1' $$,
  '42501', null, 'a contributor cannot publish their draft');
select lives_ok($$ insert into app.media (place_id, kind, url, uploaded_by) values
  ('20000000-0000-0000-0000-0000000000c1', 'image', 'https://img.example/c.jpg', '00000000-0000-0000-0000-00000000000b') $$,
  'a contributor can add photos to their draft');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select throws_ok($$ insert into app.places (city_id, category, slug, name, status, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'cafe', 'x2', '{"fr":"x"}', 'draft', '00000000-0000-0000-0000-00000000000b') $$,
  '42501', null, 'nobody can submit in someone else''s name');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select lives_ok($$ update app.places set status = 'published' where id = '20000000-0000-0000-0000-0000000000c1' $$,
  'an admin publishes the contribution');
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
update app.places set name = '{"fr":"Changed"}' where id = '20000000-0000-0000-0000-0000000000c1';
select pg_temp.reset();
select is((select name->>'fr' from app.places where id = '20000000-0000-0000-0000-0000000000c1'), 'Café du coin',
  'once published, the contributor can no longer edit it (RLS skips the row)');

-- ── Deleting an admin who granted roles ─────────────────────────────────────
insert into auth.users (id, email, name) values ('00000000-0000-0000-0000-0000000000ad', 'grantor@example.test', 'Grantor');
insert into app.user_roles (user_id, role, granted_by)
values ('00000000-0000-0000-0000-00000000000c', 'local', '00000000-0000-0000-0000-0000000000ad');
delete from auth.users where id = '00000000-0000-0000-0000-0000000000ad';
select is((select granted_by from app.user_roles where user_id = '00000000-0000-0000-0000-00000000000c' and role = 'local'), null,
          'deleting the granting admin keeps the role and clears granted_by');

-- ── Public views ────────────────────────────────────────────────────────────
select pg_temp.anon();
select is((select display_name from app.public_profiles where id = '00000000-0000-0000-0000-00000000000c'), 'Guide',
          'visitors see display names through the public view');
select is((select count(*)::int from information_schema.columns where table_schema = 'app' and table_name = 'public_profiles'), 3,
          'the public view exposes exactly three columns');
select is((select display_name from app.guide_cards where id = '40000000-0000-0000-0000-000000000001'), 'Guide',
          'active guides are listed with their name');
select pg_temp.reset();

-- ── Open-data import ────────────────────────────────────────────────────────
create temp table imp_item as select jsonb_build_array(jsonb_build_object(
  'source_id', 'node/1', 'url', 'https://www.openstreetmap.org/node/1', 'city_slug', 'chebba',
  'category', 'beach', 'slug', 'plage-test-n1', 'name', '{"fr":"Plage Test","ar":"شاطئ"}'::jsonb,
  'lat', 35.237, 'lng', 11.115, 'tags', '["sand"]'::jsonb, 'quality', 0.5,
  'extra_sources', '[{"source":"wikidata","source_id":"Q999999999","license":"CC0-1.0","url":"https://www.wikidata.org/wiki/Q999999999"}]'::jsonb,
  'images', '[{"url":"https://upload.wikimedia.org/test.jpg","license":"CC BY-SA 4.0","author":"Someone"}]'::jsonb),
  jsonb_build_object('source_id', 'node/2', 'city_slug', 'atlantis', 'category', 'beach', 'slug', 'x', 'name', '{"fr":"X"}'::jsonb)) as items;
select is((select private.import_places('osm', 'ODbL-1.0', items) from imp_item),
          '{"received": 2, "inserted": 1, "updated": 0, "kept_edits": 0, "no_city": 1}'::jsonb,
          'import inserts new places and reports items without a known city');
select is((select private.import_places('osm', 'ODbL-1.0', items)->>'updated' from imp_item), '1',
          're-importing updates instead of duplicating');
select is((select count(*)::int from app.place_sources ps join app.media m on m.place_id = ps.place_id
            where ps.source = 'osm' and ps.source_id = 'node/1'), 1, 'photo attached once, with its credit');
select is((select place_id from app.place_sources where source = 'wikidata' and source_id = 'Q999999999'),
          (select place_id from app.place_sources where source = 'osm' and source_id = 'node/1'), 'secondary source recorded');
update app.places set name = '{"fr":"Plage corrigée"}' where id = (select place_id from app.place_sources where source = 'osm' and source_id = 'node/1');
select is((select private.import_places('osm', 'ODbL-1.0', items)->>'kept_edits' from imp_item), '1',
          'a place edited by a person is not overwritten');
select is((select name->>'fr' from app.places where id = (select place_id from app.place_sources where source = 'osm' and source_id = 'node/1')),
          'Plage corrigée', 'the edit survives the import');

-- ── Account deletion ────────────────────────────────────────────────────────
insert into auth.users (id, email, name) values ('00000000-0000-0000-0000-0000000000ee', 'leaver@example.test', 'Leaver');
select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-0000000000ee' $$,
                'a user without billing history can be deleted');
select throws_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-00000000000c' $$,
                 '23503', null, 'a user with invoices cannot be deleted outright');

select * from finish();
rollback;
