import { headers } from "next/headers"
import { NextResponse } from "next/server"
import { ZodError } from "zod"
import { auth } from "@/lib/auth/better-auth"
import { asUser, isPgError } from "@/lib/db"

export type SessionUser = { id: string; email: string; name: string; image?: string | null }

export class AuthError extends Error {
  constructor(public status: 401 | 403, message: string) {
    super(message)
  }
}

/** The signed-in user, or null. Verified by Better Auth (signed cookie or database). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) throw new AuthError(401, "Sign in required")
  return user
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser()
  if (!(await isAdmin(user.id))) throw new AuthError(403, "Admin only")
  return user
}

export function isAdmin(userId: string): Promise<boolean> {
  return asUser(userId, async (db) => {
    const { rows } = await db.query<{ is_admin: boolean }>("select private.is_admin() as is_admin")
    return Boolean(rows[0]?.is_admin)
  })
}

/** Maps auth and database errors to clean JSON responses; anything else is a 500 without internals. */
export function handleRouteError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status })
  }
  if (err instanceof ZodError) {
    return NextResponse.json({ error: "Invalid input", issues: err.flatten().fieldErrors }, { status: 400 })
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 })
  }
  // Errors raised on purpose by our SQL functions carry a meaningful code.
  for (const [code, status] of [
    ["22023", 400], ["22P02", 400], ["23503", 400], ["23514", 400], ["P0002", 404], ["42501", 403], ["23P01", 409], ["23505", 409], ["28000", 401],
  ] as const) {
    if (isPgError(err, code)) return NextResponse.json({ error: err.message }, { status })
  }
  console.error(err)
  return NextResponse.json({ error: "Internal error" }, { status: 500 })
}
