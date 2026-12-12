import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin, handleRouteError } from "@/lib/auth/server"
import { asService } from "@/lib/db"

export const dynamic = "force-dynamic"

const query = z.object({
  q: z.string().trim().max(100).optional(),
  // People who said they live in Tunisia but are not confirmed locals yet.
  local_requests: z.literal("1").optional(),
})

// Users for administration: search by name or e-mail.
export async function GET(req: Request) {
  try {
    await requireAdmin()
    const q = query.parse(Object.fromEntries(new URL(req.url).searchParams))
    // Service rights: e-mails live in auth.users. Admin was checked above.
    const users = await asService(async (db) => {
      const { rows } = await db.query(
        `select u.id, u.email, p.display_name, p.is_local, u.created_at,
                coalesce(array_agg(r.role::text order by r.role) filter (where r.role is not null), '{}') as roles
           from auth.users u
           join app.profiles p on p.id = u.id
           left join app.user_roles r on r.user_id = u.id
          where ($1::text is null or u.email ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
            and (not $2 or (p.is_local and not exists
                   (select 1 from app.user_roles x where x.user_id = u.id and x.role = 'local')))
          group by u.id, p.id
          order by u.created_at desc
          limit 100`,
        [q.q?.replace(/[%_\\]/g, "\\$&") || null, Boolean(q.local_requests)],
      )
      return rows
    })
    return NextResponse.json({ users })
  } catch (err) {
    return handleRouteError(err)
  }
}
