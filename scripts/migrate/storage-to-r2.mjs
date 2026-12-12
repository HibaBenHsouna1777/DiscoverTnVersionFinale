#!/usr/bin/env node
// Copies every file from Supabase Storage to Cloudflare R2 under legacy/<bucket>/<path>,
// then rewrites stored URLs in the Neon database to point at R2. Safe to rerun:
// files already in R2 are skipped.
//
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=... R2_PUBLIC_URL=... \
//   DATABASE_URL=... node scripts/migrate/storage-to-r2.mjs [--dry-run]

import { createClient } from "@supabase/supabase-js"
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3"
import pg from "pg"

const env = process.env
const need = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL", "DATABASE_URL"]
const missing = need.filter((k) => !env[k])
if (missing.length) {
  console.error(`Missing: ${missing.join(", ")}`)
  process.exit(1)
}
const DRY = process.argv.includes("--dry-run")

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})
const r2 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
})

async function* walk(bucket, prefix = "") {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw error
    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) yield* walk(bucket, path)   // a folder
      else yield { path, type: item.metadata?.mimetype ?? "application/octet-stream" }
    }
    if (data.length < 1000) return
  }
}

async function exists(key) {
  try {
    await r2.send(new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: key }))
    return true
  } catch {
    return false
  }
}

const { data: buckets, error } = await supabase.storage.listBuckets()
if (error) throw error

let copied = 0
let skipped = 0
for (const b of buckets) {
  for await (const f of walk(b.name)) {
    const key = `legacy/${b.name}/${f.path}`
    if (await exists(key)) {
      skipped++
      continue
    }
    if (DRY) {
      console.log(`would copy ${b.name}/${f.path}`)
      continue
    }
    const { data: blob, error: dlErr } = await supabase.storage.from(b.name).download(f.path)
    if (dlErr) {
      console.error(`  download failed ${b.name}/${f.path}: ${dlErr.message}`)
      continue
    }
    await r2.send(new PutObjectCommand({
      Bucket: env.R2_BUCKET, Key: key, ContentType: f.type,
      Body: new Uint8Array(await blob.arrayBuffer()),
      CacheControl: "public, max-age=31536000, immutable",
    }))
    copied++
    if (copied % 50 === 0) console.log(`  ${copied} copied...`)
  }
}
console.log(`files: ${copied} copied, ${skipped} already in R2`)

if (!DRY) {
  // Rewrite URLs that point at Supabase Storage.
  const from = `${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/`
  const to = `${env.R2_PUBLIC_URL.replace(/\/+$/, "")}/legacy/`
  const db = new pg.Client({ connectionString: env.DATABASE_URL_UNPOOLED || env.DATABASE_URL })
  await db.connect()
  for (const [table, column] of [["app.media", "url"], ["app.cities", "hero_image_url"], ["app.regions", "image_url"]]) {
    const { rowCount } = await db.query(
      `update ${table} set ${column} = replace(${column}, $1, $2) where ${column} like $1 || '%'`, [from, to])
    console.log(`urls: ${rowCount} rewritten in ${table}.${column}`)
  }
  await db.end()
}
