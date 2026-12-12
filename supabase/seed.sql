-- Reference data. Safe to rerun.

-- ── Regions and the 24 governorates ─────────────────────────────────────────

insert into app.regions (slug, name, sort_order) values
  ('grand-tunis',  '{"ar":"تونس الكبرى","fr":"Grand Tunis","en":"Greater Tunis"}', 1),
  ('nord-est',     '{"ar":"الشمال الشرقي","fr":"Nord-Est","en":"North East"}', 2),
  ('nord-ouest',   '{"ar":"الشمال الغربي","fr":"Nord-Ouest","en":"North West"}', 3),
  ('centre-est',   '{"ar":"الوسط الشرقي","fr":"Centre-Est","en":"Central East"}', 4),
  ('centre-ouest', '{"ar":"الوسط الغربي","fr":"Centre-Ouest","en":"Central West"}', 5),
  ('sud-est',      '{"ar":"الجنوب الشرقي","fr":"Sud-Est","en":"South East"}', 6),
  ('sud-ouest',    '{"ar":"الجنوب الغربي","fr":"Sud-Ouest","en":"South West"}', 7)
on conflict (slug) do nothing;

insert into app.governorates (region_id, slug, name)
select r.id, g.slug, g.name::jsonb
from (values
  ('grand-tunis',  'tunis',       '{"ar":"تونس","fr":"Tunis","en":"Tunis"}'),
  ('grand-tunis',  'ariana',      '{"ar":"أريانة","fr":"Ariana","en":"Ariana"}'),
  ('grand-tunis',  'ben-arous',   '{"ar":"بن عروس","fr":"Ben Arous","en":"Ben Arous"}'),
  ('grand-tunis',  'manouba',     '{"ar":"منوبة","fr":"Manouba","en":"Manouba"}'),
  ('nord-est',     'nabeul',      '{"ar":"نابل","fr":"Nabeul","en":"Nabeul"}'),
  ('nord-est',     'zaghouan',    '{"ar":"زغوان","fr":"Zaghouan","en":"Zaghouan"}'),
  ('nord-est',     'bizerte',     '{"ar":"بنزرت","fr":"Bizerte","en":"Bizerte"}'),
  ('nord-ouest',   'beja',        '{"ar":"باجة","fr":"Béja","en":"Beja"}'),
  ('nord-ouest',   'jendouba',    '{"ar":"جندوبة","fr":"Jendouba","en":"Jendouba"}'),
  ('nord-ouest',   'le-kef',      '{"ar":"الكاف","fr":"Le Kef","en":"El Kef"}'),
  ('nord-ouest',   'siliana',     '{"ar":"سليانة","fr":"Siliana","en":"Siliana"}'),
  ('centre-est',   'sousse',      '{"ar":"سوسة","fr":"Sousse","en":"Sousse"}'),
  ('centre-est',   'monastir',    '{"ar":"المنستير","fr":"Monastir","en":"Monastir"}'),
  ('centre-est',   'mahdia',      '{"ar":"المهدية","fr":"Mahdia","en":"Mahdia"}'),
  ('centre-est',   'sfax',        '{"ar":"صفاقس","fr":"Sfax","en":"Sfax"}'),
  ('centre-ouest', 'kairouan',    '{"ar":"القيروان","fr":"Kairouan","en":"Kairouan"}'),
  ('centre-ouest', 'kasserine',   '{"ar":"القصرين","fr":"Kasserine","en":"Kasserine"}'),
  ('centre-ouest', 'sidi-bouzid', '{"ar":"سيدي بوزيد","fr":"Sidi Bouzid","en":"Sidi Bouzid"}'),
  ('sud-est',      'gabes',       '{"ar":"قابس","fr":"Gabès","en":"Gabes"}'),
  ('sud-est',      'medenine',    '{"ar":"مدنين","fr":"Médenine","en":"Medenine"}'),
  ('sud-est',      'tataouine',   '{"ar":"تطاوين","fr":"Tataouine","en":"Tataouine"}'),
  ('sud-ouest',    'gafsa',       '{"ar":"قفصة","fr":"Gafsa","en":"Gafsa"}'),
  ('sud-ouest',    'tozeur',      '{"ar":"توزر","fr":"Tozeur","en":"Tozeur"}'),
  ('sud-ouest',    'kebili',      '{"ar":"قبلي","fr":"Kébili","en":"Kebili"}')
) g(region, slug, name)
join app.regions r on r.slug = g.region
on conflict (slug) do nothing;

-- ── Billing catalogue ───────────────────────────────────────────────────────
-- Prices are placeholders to adjust; amounts are in millimes (1 TND = 1000).

insert into billing.features (code, description, aggregate, reset_period, default_enabled, default_limit) values
  ('ai_trip_plans',          'AI trip plans per month',                       'sum', 'month', true,  3),
  ('ai_chat_messages',       'Travel assistant messages per month',           'sum', 'month', true,  50),
  ('offline_guides',         'Download city guides for offline use',          'max', 'never', false, null),
  ('guide_priority_ranking', 'Guide profile ranked higher in search',         'max', 'never', false, null),
  ('booking_commission_bp',  'Platform commission on bookings, basis points', 'min', 'never', true,  2000),
  ('max_listings',           'Business listings that can be managed',         'sum', 'never', false, 0),
  ('featured_listing',       'Listing shown first in its city and category',  'max', 'never', false, null),
  ('analytics_dashboard',    'Views, saves and booking analytics',            'max', 'never', false, null)
on conflict (code) do nothing;

insert into billing.products (code, name, audience) values
  ('tourist_premium',  '{"fr":"Voyageur Premium","en":"Traveller Premium","ar":"المسافر المميز"}', 'tourist'),
  ('guide_pro',        '{"fr":"Guide Pro","en":"Guide Pro","ar":"المرشد المحترف"}', 'guide'),
  ('business_listing', '{"fr":"Fiche établissement","en":"Business listing","ar":"صفحة المؤسسة"}', 'business')
on conflict (code) do nothing;

insert into billing.plans (product_id, code, name, tier)
select p.id, v.code, v.name::jsonb, v.tier
from (values
  ('tourist_premium',  'tourist_premium',   '{"fr":"Premium","en":"Premium"}', 1),
  ('guide_pro',        'guide_pro',         '{"fr":"Pro","en":"Pro"}', 1),
  ('business_listing', 'business_basic',    '{"fr":"Essentiel","en":"Basic"}', 1),
  ('business_listing', 'business_featured', '{"fr":"Mise en avant","en":"Featured"}', 2)
) v(product, code, name, tier)
join billing.products p on p.code = v.product
on conflict (code) do nothing;

insert into billing.plan_features (plan_id, feature_code, enabled, limit_value)
select pl.id, v.feature, true, v.lim
from (values
  ('tourist_premium',   'ai_trip_plans',          null::bigint),
  ('tourist_premium',   'ai_chat_messages',       1000),
  ('tourist_premium',   'offline_guides',         null),
  ('guide_pro',         'guide_priority_ranking', null),
  ('guide_pro',         'booking_commission_bp',  1200),
  ('guide_pro',         'ai_chat_messages',       500),
  ('business_basic',    'max_listings',           1),
  ('business_basic',    'analytics_dashboard',    null),
  ('business_featured', 'max_listings',           5),
  ('business_featured', 'analytics_dashboard',    null),
  ('business_featured', 'featured_listing',       null)
) v(plan, feature, lim)
join billing.plans pl on pl.code = v.plan
on conflict do nothing;

insert into billing.prices (plan_id, currency, amount_minor, billing_interval, trial_days)
select pl.id, 'TND', v.amount, v.intv::billing.billing_interval, v.trial
from (values
  ('tourist_premium',   15000,  'month', 7),
  ('tourist_premium',   120000, 'year',  7),
  ('guide_pro',         39000,  'month', 14),
  ('business_basic',    49000,  'month', 0),
  ('business_featured', 99000,  'month', 0),
  ('business_featured', 990000, 'year',  0)
) v(plan, amount, intv, trial)
join billing.plans pl on pl.code = v.plan
where not exists (select 1 from billing.prices x where x.plan_id = pl.id and x.billing_interval = v.intv::billing.billing_interval);
