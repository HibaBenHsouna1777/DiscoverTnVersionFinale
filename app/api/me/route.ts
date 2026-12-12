import { NextResponse } from "next/server"
import { z } from "zod"
import { getSessionUser, requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

export const dynamic = "force-dynamic"

// The signed-in user's profile and roles, in the shape the existing UI expects.
export async function GET() {
  try {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ user: null })

    const me = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `select p.display_name, p.avatar_url, p.locale, p.is_local, p.interests,
                coalesce(array_agg(r.role::text) filter (where r.role is not null), '{}') as roles  -- ::text so pg returns a JS array
           from app.profiles p
           left join app.user_roles r on r.user_id = p.id
          where p.id = auth.uid()
          group by p.id`,
      )
      return rows[0]
    })

    const roles: string[] = me?.roles ?? []
    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: me?.display_name ?? user.name,
        avatar_url: me?.avatar_url ?? user.image ?? null,
        locale: me?.locale ?? "fr",
        interests: me?.interests ?? [],
        roles,
        is_admin: roles.includes("admin"),
        is_guide: roles.includes("guide"),
        is_local: Boolean(me?.is_local) || roles.includes("local"),
        is_tourist: roles.includes("tourist"),
      },
    })
  } catch (err) {
    return handleRouteError(err)
  }
}

const ProfileUpdate = z
  .object({
    display_name: z.string().trim().min(1).max(80),
    locale: z.enum(["ar", "fr", "en"]),
    is_local: z.boolean(),
    interests: z.array(z.string().trim().min(1).max(40)).max(20),
  })
  .partial()
  .strict()

// Updates the caller's own profile. RLS limits the update to their row.
export async function PATCH(request: Request) {
  try {
    const user = await requireUser()
    const parsed = ProfileUpdate.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid profile", issues: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const entries = Object.entries(parsed.data)
    if (entries.length === 0) return NextResponse.json({ ok: true })

    // Column names come from the strict zod schema above, never from the request.
    const sets = entries.map(([column], i) => `${column} = $${i + 1}`).join(", ")
    await asUser(user.id, (db) =>
      db.query(`update app.profiles set ${sets} where id = auth.uid()`, entries.map(([, value]) => value)),
    )
    return NextResponse.json({ ok: true })
  } catch (err) {
    return handleRouteError(err)
  }
}
