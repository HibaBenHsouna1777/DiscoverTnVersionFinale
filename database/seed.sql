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

-- ── Cities ──────────────────────────────────────────────────────────────────
-- The catalogue the site shipped with (formerly lib/region-data.ts). Places and
-- translations are added by the import pipeline and by contributors.
insert into app.cities (slug, name, description, governorate_id, center, status)
select v.slug, v.name::jsonb, v.description::jsonb, g.id,
       case when v.lng is null then null
            else extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography end,
       'published'
from (values
  ('tunis-city', '{"fr":"Tunis City","en":"Tunis City"}', '{"en":"Tunisia''s vibrant capital with a rich blend of history and modernity."}', 'tunis', 10.1815, 36.8065),
  ('medina-of-tunis', '{"fr":"Medina of Tunis","en":"Medina of Tunis"}', '{"en":"A UNESCO World Heritage site with narrow winding streets, traditional markets, and historic monuments."}', 'tunis', 10.17, 36.7985),
  ('carthage', '{"fr":"Carthage","en":"Carthage"}', '{"en":"Ancient city with impressive ruins from the Phoenician and Roman periods."}', 'tunis', 10.3253, 36.8528),
  ('sidi-bou-said', '{"fr":"Sidi Bou Said","en":"Sidi Bou Said"}', '{"en":"Picturesque blue and white village perched on a cliff overlooking the Mediterranean Sea."}', 'tunis', 10.3417, 36.8698),
  ('la-marsa', '{"fr":"La Marsa","en":"La Marsa"}', '{"en":"Upscale coastal suburb of Tunis with beautiful beaches and cafes."}', 'tunis', 10.3247, 36.8782),
  ('ben-arous-city', '{"fr":"Ben Arous","en":"Ben Arous"}', '{"en":"Industrial city and residential area south of Tunis."}', 'ben-arous', 10.2283, 36.7533),
  ('uthina', '{"fr":"Uthina","en":"Uthina"}', '{"en":"Ancient Roman city with well-preserved ruins including a large amphitheater."}', 'ben-arous', 10.173, 36.613),
  ('hammamet', '{"fr":"Hammamet","en":"Hammamet"}', '{"en":"Popular resort town known for its beaches and jasmine production."}', 'nabeul', 10.6178, 36.4022),
  ('nabeul-city', '{"fr":"Nabeul","en":"Nabeul"}', '{"en":"Known for its pottery and ceramics industry."}', 'nabeul', 10.7357, 36.4513),
  ('kelibia', '{"fr":"Kelibia","en":"Kelibia"}', '{"en":"Coastal town with a beautiful fortress and pristine beaches."}', 'nabeul', 11.0939, 36.8475),
  ('bizerte-city', '{"fr":"Bizerte","en":"Bizerte"}', '{"en":"Port city with a charming old harbor and beautiful beaches."}', 'bizerte', 9.8714, 37.2746),
  ('beja-city', '{"fr":"Béja","en":"Béja"}', '{"en":"Agricultural city surrounded by wheat fields and hills."}', 'beja', 9.1817, 36.7256),
  ('testour', '{"fr":"Testour","en":"Testour"}', '{"en":"Historic town with Andalusian influence and unique architecture."}', 'beja', 9.4431, 36.5513),
  ('dougga', '{"fr":"Dougga","en":"Dougga"}', '{"en":"Home to the best-preserved Roman ruins in North Africa."}', 'beja', 9.2203, 36.4237),
  ('tabarka', '{"fr":"Tabarka","en":"Tabarka"}', '{"en":"Coastal town known for its coral fishing, music festivals, and the Needles rock formation."}', 'jendouba', 8.758, 36.9544),
  ('ain-draham', '{"fr":"Ain Draham","en":"Ain Draham"}', '{"en":"Mountain town surrounded by cork oak forests, popular for winter tourism."}', 'jendouba', 8.687, 36.7792),
  ('bulla-regia', '{"fr":"Bulla Regia","en":"Bulla Regia"}', '{"en":"Ancient Roman city famous for its unique underground villas with preserved mosaics."}', 'jendouba', 8.7556, 36.5586),
  ('rafraf', '{"fr":"Rafraf","en":"Rafraf"}', '{"en":"A charming coastal town known for its beautiful beaches, traditional architecture, and relaxed atmosphere."}', 'bizerte', 10.1839, 37.1908),
  ('haouaria', '{"fr":"Haouaria","en":"Haouaria"}', '{"en":"A picturesque town on the Cap Bon peninsula famous for its bird sanctuary, dramatic cliffs, and ancient Roman quarries."}', 'nabeul', 11.0106, 37.0514),
  ('sousse-city', '{"fr":"Sousse","en":"Sousse"}', '{"en":"Coastal city with beautiful beaches, a historic medina, and the impressive Ribat fortress."}', 'sousse', 10.6346, 35.8245),
  ('port-el-kantaoui', '{"fr":"Port El Kantaoui","en":"Port El Kantaoui"}', '{"en":"Purpose-built tourist complex with a beautiful marina and golf courses."}', 'sousse', 10.595, 35.892),
  ('monastir-city', '{"fr":"Monastir","en":"Monastir"}', '{"en":"Coastal city with a magnificent Ribat fortress and the mausoleum of Habib Bourguiba."}', 'monastir', 10.8113, 35.7643),
  ('el-jem', '{"fr":"El Jem","en":"El Jem"}', '{"en":"Home to one of the best-preserved Roman amphitheaters in the world."}', 'mahdia', 10.7069, 35.2964),
  ('mahdia-city', '{"fr":"Mahdia","en":"Mahdia"}', '{"en":"Historic coastal city known for its textiles and fishing port."}', 'mahdia', 11.0622, 35.5047),
  ('chebba', '{"fr":"Chebba","en":"Chebba"}', '{"en":"Coastal town known for its fishing industry and beautiful beaches."}', 'mahdia', 11.1147, 35.2372),
  ('salakta', '{"fr":"Salakta","en":"Salakta"}', '{"en":"Ancient port city with Roman ruins and beautiful beaches."}', 'mahdia', 11.0386, 35.3936),
  ('kairouan-city', '{"fr":"Kairouan","en":"Kairouan"}', '{"en":"One of Islam''s holiest cities, featuring the Great Mosque of Kairouan."}', 'kairouan', 10.0969, 35.6781),
  ('oued-zitoun', '{"fr":"Oued Zitoun","en":"Oued Zitoun"}', '{"en":"Rural area known for its olive groves and traditional agriculture."}', 'kairouan', null, null),
  ('sbeitla', '{"fr":"Sbeitla","en":"Sbeitla"}', '{"en":"Site of the ancient Roman city of Sufetula with well-preserved temples and forum."}', 'kasserine', 9.1225, 35.2297),
  ('sfax-city', '{"fr":"Sfax","en":"Sfax"}', '{"en":"Tunisia''s second-largest city and industrial center with a well-preserved medina."}', 'sfax', 10.7603, 34.7406),
  ('kerkennah-islands', '{"fr":"Kerkennah Islands","en":"Kerkennah Islands"}', '{"en":"Archipelago known for traditional fishing methods and tranquil beaches."}', 'sfax', 11.19, 34.713),
  ('tozeur-city', '{"fr":"Tozeur","en":"Tozeur"}', '{"en":"Oasis town known for its date palms, unique architecture, and as a gateway to the Sahara Desert."}', 'tozeur', 8.1335, 33.9197),
  ('chebika', '{"fr":"Chebika","en":"Chebika"}', '{"en":"Mountain oasis with stunning waterfalls and desert landscapes."}', 'tozeur', 7.9358, 34.3197),
  ('tamerza', '{"fr":"Tamerza","en":"Tamerza"}', '{"en":"Largest mountain oasis in Tunisia with a beautiful canyon and waterfall."}', 'tozeur', 7.945, 34.385),
  ('douz', '{"fr":"Douz","en":"Douz"}', '{"en":"Known as the ''Gateway to the Sahara'', famous for its desert festival."}', 'kebili', 9.02, 33.457),
  ('ksar-ghilane', '{"fr":"Ksar Ghilane","en":"Ksar Ghilane"}', '{"en":"Desert oasis with hot springs and a Roman fort in the middle of the Sahara."}', 'kebili', 9.637, 32.987),
  ('gabes-city', '{"fr":"Gabès","en":"Gabès"}', '{"en":"Coastal city with the only seaside oasis in the Mediterranean."}', 'gabes', 10.0975, 33.8881),
  ('matmata', '{"fr":"Matmata","en":"Matmata"}', '{"en":"Berber town famous for its troglodyte dwellings and Star Wars filming locations."}', 'gabes', 9.969, 33.544),
  ('medenine-city', '{"fr":"Medenine","en":"Medenine"}', '{"en":"City known for its traditional Berber architecture and former ksour (fortified granaries)."}', 'medenine', 10.5053, 33.3547),
  ('djerba', '{"fr":"Djerba","en":"Djerba"}', '{"en":"Beautiful island with pristine beaches, traditional villages, and rich cultural heritage."}', 'medenine', 10.8451, 33.8075),
  ('houmt-souk', '{"fr":"Houmt Souk","en":"Houmt Souk"}', '{"en":"The main town on Djerba island, known for its markets and historic center."}', 'medenine', 10.8575, 33.8758),
  ('midoun', '{"fr":"Midoun","en":"Midoun"}', '{"en":"Second largest town on Djerba island with a traditional weekly market."}', 'medenine', 10.992, 33.808),
  ('aghir', '{"fr":"Aghir","en":"Aghir"}', '{"en":"Beach resort area on the southeast coast of Djerba island."}', 'medenine', 11.013, 33.765),
  ('zarzis', '{"fr":"Zarzis","en":"Zarzis"}', '{"en":"Coastal city known for its olive groves, beaches, and fishing port."}', 'medenine', 11.112, 33.504),
  ('tataouine-city', '{"fr":"Tataouine","en":"Tataouine"}', '{"en":"Desert city known for its Berber architecture and Star Wars filming locations."}', 'tataouine', 10.4518, 32.9297),
  ('ksar-ouled-soltane', '{"fr":"Ksar Ouled Soltane","en":"Ksar Ouled Soltane"}', '{"en":"Well-preserved fortified granary with distinctive architecture."}', 'tataouine', 10.517, 32.787)
) as v(slug, name, description, governorate, lng, lat)
join app.governorates g on g.slug = v.governorate
on conflict (slug) do nothing;
