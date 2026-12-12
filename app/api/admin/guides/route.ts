import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin, handleRouteError } from "@/lib/auth/server"
import { asService } from "@/lib/db"
import { langFrom, t } from "@/lib/db/i18n"

export const dynamic = "force-dynamic"

// All guide profiles for moderation; ?status=pending for the application queue.
export async function GET(req: Request) {
  try {
    await requireAdmin()
    const status = z.enum(["pending", "active", "suspended"]).optional()
      .parse(new URL(req.url).searchParams.get("status") ?? undefined)

    // Service rights: the e-mail lives in auth.users, which app roles cannot read. Admin was checked above.
    const guides = await asService(async (db) => {
      const { rows } = await db.query(
        `select g.id, g.status, g.verified_at, g.created_at, ${t("g.bio")} as bio, g.languages,
                g.hourly_rate_tourist, g.hourly_rate_local, g.rating_avg, g.rating_count,
                p.id as profile_id, p.display_name, u.email,
                coalesce(array_agg(c.slug::text order by c.slug) filter (where c.slug is not null), '{}') as city_slugs
           from app.guides g
           join app.profiles p on p.id = g.profile_id
           join auth.users u on u.id = p.id
           left join app.guide_cities gc on gc.guide_id = g.id
           left join app.cities c on c.id = gc.city_id
          where $2::text is null or g.status = $2
          group by g.id, p.id, u.email
          order by g.created_at desc`,
        [langFrom(req.url), status ?? null],
      )
      return rows
    })
    return NextResponse.json({ guides })
  } catch (err) {
    return handleRouteError(err)
  }
}
