import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3"

/**
 * File storage over the S3 API. Two providers, chosen from the environment:
 *
 * - Neon object storage (default when AWS_ENDPOINT_URL_S3 is set; `neon
 *   deploy`/`neon env pull` write these variables). Files go to the
 *   public-read bucket STORAGE_BUCKET (default "media", declared in neon.ts)
 *   and branch together with the database.
 * - Cloudflare R2 when R2_ACCOUNT_ID is set instead.
 *
 * Public URL of a file: STORAGE_PUBLIC_URL (e.g. a CDN in front of the
 * bucket) if set, else the provider's own address. Keys are unique (UUIDs),
 * so files never change and are cached for a year.
 */

type Provider = { client: S3Client; bucket: string; publicBase: string; name: "neon" | "r2" }

let provider: Provider | null = null

function resolve(): Provider {
  if (provider) return provider
  const env = process.env
  const override = env.STORAGE_PUBLIC_URL?.replace(/\/+$/, "")

  if (env.AWS_ENDPOINT_URL_S3) {
    const bucket = env.STORAGE_BUCKET || "media"
    const endpoint = env.AWS_ENDPOINT_URL_S3.replace(/\/+$/, "")
    // Credentials and region come from the standard AWS_* variables.
    provider = {
      name: "neon",
      bucket,
      client: new S3Client({ forcePathStyle: true }), // Neon requires path-style addressing
      publicBase: override || `${endpoint}/${bucket}`,
    }
  } else if (env.R2_ACCOUNT_ID) {
    const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = env
    const base = override || env.R2_PUBLIC_URL?.replace(/\/+$/, "")
    if (!R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET || !base) {
      throw new Error("R2 is not fully configured (R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL)")
    }
    provider = {
      name: "r2",
      bucket: R2_BUCKET,
      client: new S3Client({
        region: "auto",
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
      }),
      publicBase: base,
    }
  } else {
    throw new Error("File storage is not configured: run `neon env pull` (Neon object storage) or set the R2_* variables")
  }
  return provider
}

export function publicUrl(key: string) {
  return `${resolve().publicBase}/${key}`
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  const p = resolve()
  await p.client.send(new PutObjectCommand({
    Bucket: p.bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  }))
  return publicUrl(key)
}

export async function deleteObject(key: string) {
  const p = resolve()
  await p.client.send(new DeleteObjectCommand({ Bucket: p.bucket, Key: key }))
}
