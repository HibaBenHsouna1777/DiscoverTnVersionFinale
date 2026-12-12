-- The project starts fresh on Neon: there is no Supabase data to import, so
-- the one-time import helpers (migrations 0700 and 0800) are removed.
drop function if exists private.import_legacy();
drop function if exists private.import_legacy_people();
drop function if exists private.legacy_coords(jsonb);
drop function if exists private.slugify(text);
