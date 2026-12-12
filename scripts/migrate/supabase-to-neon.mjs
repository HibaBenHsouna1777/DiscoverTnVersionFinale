#!/usr/bin/env node
// One-time move of users and legacy data from Supabase to Neon.
//
//   SUPABASE_DB_URL=postgres://...supabase.co:5432/postgres \
//   DATABASE_URL=postgres://...neon.tech/neondb?sslmode=require \
//   node scripts/migrate/supabase-to-neon.mjs [--dry-run]
//
// Steps (each safe to rerun):
//   1. auth users      Supabase auth.users + identities -> Neon auth.users / auth.accounts
//                      Same ids, so legacy foreign keys stay valid. Password hashes
//                      (bcrypt) are kept: Better Auth verifies them on sign-in.
//   2. legacy tables   pg_dump of Supabase's public schema -> Neon public schema
//                      (runs pg_dump/psql inside the discovertn-pg:17 Docker image)
//   3. import          private.import_legacy() and private.import_legacy_people()
//
// Run `node scripts/db/migrate.mjs` against Neon first. Files are moved
// separately by scripts/migrate/storage-to-r2.mjs.

import { execSync } from "node:child_process"
import pg from "pg"

const SRC = process.env.SUPABASE_DB_URL
const DST = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
const DRY = process.argv.includes("--dry-run")
if (!SRC || !DST) {
  console.error("Set SUPABASE_DB_URL (Supabase > Settings > Database, direct connection) and DATABASE_URL (Neon).")
  process.exit(1)
}

const src = new pg.Client({ connectionString: SRC, ssl: { rejectUnauthorized: false } })
const dst = new pg.Client({ connectionString: DST })
await src.connect()
await dst.connect()

// ── 1. Users ──────────────────────────────────────────────────────────────
const { rows: users } = await src.query(`
  select u.id, u.email, u.encrypted_password, u.email_confirmed_at is not null as verified,
         coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as name,
         u.raw_user_meta_data->>'avatar_url' as image, u.created_at,
         coalesce(json_agg(json_build_object('provider', i.provider, 'provider_id', i.provider_id))
                  filter (where i.provider is not null and i.provider <> 'email'), '[]') as identities
  from auth.users u
  left join auth.identities i on i.user_id = u.id
  where u.email is not null and u.deleted_at is null
  group by u.id`)
console.log(`users: ${users.length} found in Supabase`)

let moved = 0
for (const u of users) {
  if (DRY) continue
  await dst.query("begin")
  try {
    const { rowCount } = await dst.query(
      `insert into auth.users (id, email, name, email_verified, image, created_at)
       values ($1, lower($2), $3, $4, $5, $6) on conflict do nothing`,
      [u.id, u.email, u.name, u.verified, u.image, u.created_at],
    )
    if (rowCount) {
      if (u.encrypted_password) {
        await dst.query(
          `insert into auth.accounts (user_id, account_id, provider_id, password) values ($1, $2, 'credential', $3)`,
          [u.id, u.id, u.encrypted_password],
        )
      }
      for (const i of u.identities) {
        await dst.query(`insert into auth.accounts (user_id, account_id, provider_id) values ($1, $2, $3)`, [
          u.id, i.provider_id, i.provider,
        ])
      }
      moved++
    }
    await dst.query("commit")
  } catch (err) {
    await dst.query("rollback")
    console.error(`  user ${u.email}: ${err.message}`)
  }
}
console.log(`users: ${moved} moved${DRY ? " (dry run)" : ""}`)

// ── 2. Legacy tables ──────────────────────────────────────────────────────
const { rows: tables } = await src.query(
  `select tablename from pg_tables where schemaname = 'public' order by 1`,
)
console.log(`legacy tables: ${tables.map((t) => t.tablename).join(", ")}`)
await src.end()

if (!DRY) {
  // pg_dump and psql run in Docker, so nothing needs installing locally.
  // Errors on Supabase-only objects (old policies, helper functions) are expected and skipped.
  const docker = `docker run --rm -i --network host discovertn-pg:17`
  execSync(
    `${docker} pg_dump "${SRC}" --schema=public --no-owner --no-acl --exclude-table=public.schema_migrations | ` +
      `${docker} psql "${DST}" -q -v ON_ERROR_STOP=0`,
    { stdio: ["ignore", "inherit", "inherit"], shell: true },
  )
}

// ── 3. Import into the new model ──────────────────────────────────────────
if (!DRY) {
  for (const fn of ["private.import_legacy()", "private.import_legacy_people()"]) {
    const { rows } = await dst.query(`select * from ${fn}`)
    console.log(`${fn}:`)
    for (const r of rows) console.log(`  ${Object.values(r).join("  ")}`)
  }
}

await dst.end()
console.log(DRY ? "Dry run done: nothing was written." : "Done. Next: node scripts/migrate/storage-to-r2.mjs")
