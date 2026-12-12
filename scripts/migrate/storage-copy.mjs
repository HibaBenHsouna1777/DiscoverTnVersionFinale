#!/usr/bin/env node
// Copies every file from Supabase Storage into the app's storage under
// legacy/<bucket>/<path>, then rewrites stored URLs in the database to the new
// address. Safe to rerun: files already copied are skipped.
//
// Target, as in lib/storage: Neon object storage when AWS_ENDPOINT_URL_S3 is
// set (bucket STORAGE_BUCKET, default "media"), else Cloudflare R2 (R2_*).
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//   node --env-file=.env.local scripts/migrate/storage-copy.mjs [--dry-run]

import { createClient } from "@supabase/supabase-js"
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3"
import pg from "pg"

const env = process.env
const SUPABASE_URL = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const need = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL: env.DATABASE_URL }
const missing = Object.keys(need).filter((k) => !need[k])
if (missing.length) {
  console.error(`Missing: ${missing.join(", ")}`)
  process.exit(1)
}
const DRY = process.argv.includes("--dry-run")

let target
if (env.AWS_ENDPOINT_URL_S3) {
  const bucket = env.STORAGE_BUCKET || "media"
  target = { name: "Neon object storage", bucket, client: new S3Client({ forcePathStyle: true }),
             base: env.STORAGE_PUBLIC_URL || `${env.AWS_ENDPOINT_URL_S3.replace(/\/+$/, "")}/${bucket}` }
} else if (env.R2_ACCOUNT_ID) {
  target = { name: "R2", bucket: env.R2_BUCKET, base: env.STORAGE_PUBLIC_URL || env.R2_PUBLIC_URL,
             client: new S3Client({ region: "auto", endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
               credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } }) }
} else {
  console.error("No storage target: run `neon env pull` (Neon object storage) or set the R2_* variables")
  process.exit(1)
}
console.log(`target: ${target.name}, bucket ${target.bucket}`)

const supabase = createClient(SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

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
    await target.client.send(new HeadObjectCommand({ Bucket: target.bucket, Key: key }))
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
    await target.client.send(new PutObjectCommand({
      Bucket: target.bucket, Key: key, ContentType: f.type,
      Body: new Uint8Array(await blob.arrayBuffer()),
      CacheControl: "public, max-age=31536000, immutable",
    }))
    copied++
    if (copied % 50 === 0) console.log(`  ${copied} copied...`)
  }
}
console.log(`files: ${copied} copied, ${skipped} already there`)

if (!DRY) {
  // Rewrite URLs that point at Supabase Storage.
  const from = `${SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/`
  const to = `${target.base.replace(/\/+$/, "")}/legacy/`
  const db = new pg.Client({ connectionString: env.DATABASE_URL_UNPOOLED || env.DATABASE_URL })
  await db.connect()
  for (const [table, column] of [["app.media", "url"], ["app.cities", "hero_image_url"], ["app.regions", "image_url"]]) {
    const { rowCount } = await db.query(
      `update ${table} set ${column} = replace(${column}, $1, $2) where ${column} like $1 || '%'`, [from, to])
    console.log(`urls: ${rowCount} rewritten in ${table}.${column}`)
  }
  await db.end()
}
