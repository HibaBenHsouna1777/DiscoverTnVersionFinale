import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3"

/**
 * Cloudflare R2 through its S3-compatible API. Files are served from
 * R2_PUBLIC_URL (the bucket's r2.dev address or a custom domain), so reads
 * never pass through our server.
 */

let client: S3Client | null = null

function r2() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new Error("R2 is not configured (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY)")
  }
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  })
  return client
}

function bucket() {
  const name = process.env.R2_BUCKET
  if (!name) throw new Error("R2_BUCKET is not set")
  return name
}

export function publicUrl(key: string) {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "")
  if (!base) throw new Error("R2_PUBLIC_URL is not set")
  return `${base}/${key}`
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  await r2().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
      // Keys are unique (UUIDs), so files never change: cache for a year.
      CacheControl: "public, max-age=31536000, immutable",
    }),
  )
  return publicUrl(key)
}

export async function deleteObject(key: string) {
  await r2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }))
}
