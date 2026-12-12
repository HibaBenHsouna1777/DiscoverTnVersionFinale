#!/usr/bin/env node
// Applies supabase/migrations/*.sql in order to DATABASE_URL (Neon or local).
// Each file runs in its own transaction and is recorded in public.schema_migrations
// with a checksum, so reruns skip applied files and edited files are reported.
//
//   node scripts/db/migrate.mjs            apply pending migrations
//   node scripts/db/migrate.mjs --seed     ... then run supabase/seed.sql (idempotent)
//   node scripts/db/migrate.mjs --status   list applied / pending

import { readFileSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const dir = join(root, "supabase", "migrations")
const args = new Set(process.argv.slice(2))

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
if (!url) {
  console.error("Set DATABASE_URL (Neon: use the direct, unpooled connection string).")
  process.exit(1)
}

const client = new pg.Client({ connectionString: url })
await client.connect()
client.on("notice", (n) => console.log(`  notice: ${n.message}`))

await client.query(`
  create table if not exists public.schema_migrations (
    version    text primary key,
    checksum   text not null,
    applied_at timestamptz not null default now()
  )`)

const applied = new Map(
  (await client.query("select version, checksum from public.schema_migrations")).rows.map((r) => [r.version, r.checksum]),
)
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
let failed = false

for (const file of files) {
  const sql = readFileSync(join(dir, file), "utf8")
  const checksum = createHash("sha256").update(sql).digest("hex").slice(0, 16)
  const version = file.replace(/\.sql$/, "")

  if (applied.has(version)) {
    const note = applied.get(version) === checksum ? "" : "  (file changed after it was applied: add a new migration instead)"
    if (args.has("--status") || note) console.log(`applied  ${file}${note}`)
    continue
  }
  if (args.has("--status")) {
    console.log(`pending  ${file}`)
    continue
  }

  process.stdout.write(`migrate  ${file} ... `)
  try {
    await client.query("begin")
    await client.query(sql)
    await client.query("insert into public.schema_migrations (version, checksum) values ($1, $2)", [version, checksum])
    await client.query("commit")
    console.log("ok")
  } catch (err) {
    await client.query("rollback")
    console.log("FAILED")
    console.error(`  ${err.message}`)
    failed = true
    break
  }
}

if (!failed && args.has("--seed")) {
  process.stdout.write("seed     seed.sql ... ")
  await client.query(readFileSync(join(root, "supabase", "seed.sql"), "utf8"))
  console.log("ok")
}

await client.end()
process.exit(failed ? 1 : 0)
