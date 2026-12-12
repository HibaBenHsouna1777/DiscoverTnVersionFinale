import { Pool, type PoolClient } from "pg"

/**
 * One Postgres pool for the whole server (Neon in production, Docker locally).
 *
 * Every query that acts for a visitor goes through `asUser` / `asAnon`, which
 * switch to the `authenticated` / `anon` database role inside a transaction and
 * set the user id that `auth.uid()` reads. Row Level Security then applies
 * exactly as it would through Supabase.
 *
 * `asService` skips that and runs with the owner's rights: only for trusted
 * server code (webhooks, cron jobs, auth).
 */

declare global {
  // Reused across hot reloads in development.
  var __pgPool: Pool | undefined
}

function createPool() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error("DATABASE_URL is not set")
  return new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  })
}

/** The shared pool, created on first use (so builds don't need DATABASE_URL). */
export function getPool(): Pool {
  globalThis.__pgPool ??= createPool()
  return globalThis.__pgPool
}

type Work<T> = (db: PoolClient) => Promise<T>

async function inTransaction<T>(setup: [string, unknown[]] | null, work: Work<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query("begin")
    if (setup) await client.query(setup[0], setup[1])
    const result = await work(client)
    await client.query("commit")
    return result
  } catch (err) {
    await client.query("rollback").catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

const ACT_AS = "select set_config('role', $1, true), set_config('request.jwt.claim.sub', $2, true)"

/** Runs `work` as a signed-in user. RLS policies see auth.uid() = userId. */
export function asUser<T>(userId: string, work: Work<T>) {
  return inTransaction([ACT_AS, ["authenticated", userId]], work)
}

/** Runs `work` as an anonymous visitor. */
export function asAnon<T>(work: Work<T>) {
  return inTransaction([ACT_AS, ["anon", ""]], work)
}

/** Runs `work` with owner rights, bypassing RLS. Trusted server code only. */
export function asService<T>(work: Work<T>) {
  return inTransaction(null, work)
}

/** Postgres error code helper: e.g. isPgError(err, "23P01") for a booking overlap. */
export function isPgError(err: unknown, code: string): err is { code: string; message: string } {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === code
}
