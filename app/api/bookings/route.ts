import { NextResponse } from "next/server"
import { z } from "zod"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"
import { langFrom, t } from "@/lib/db/i18n"

export const dynamic = "force-dynamic"

// Bookings I made (?as=tourist, default) or bookings made with me as the guide (?as=guide).
export async function GET(req: Request) {
  try {
    const user = await requireUser()
    const as = z.enum(["tourist", "guide"]).catch("tourist").parse(new URL(req.url).searchParams.get("as"))
    const side = as === "guide"
      ? "b.guide_id in (select id from app.guides where profile_id = auth.uid())"
      : "b.tourist_id = auth.uid()"

    const bookings = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `select b.id, b.status, b.starts_at, b.ends_at, b.hours, b.unit_price, b.total_price,
                b.commission, b.net_amount, b.currency, b.notes, b.created_at,
                b.guide_id, gp.display_name as guide_name, gp.avatar_url as guide_avatar,
                b.tourist_id, tp.display_name as tourist_name,
                c.slug as city_slug, ${t("c.name")} as city_name
           from app.bookings b
           join app.guides g on g.id = b.guide_id
           left join app.public_profiles gp on gp.id = g.profile_id
           left join app.public_profiles tp on tp.id = b.tourist_id
           left join app.cities c on c.id = b.city_id
          where ${side}
          order by b.starts_at desc
          limit 200`,
        [langFrom(req.url)],
      )
      return rows
    })
    return NextResponse.json({ bookings })
  } catch (err) {
    return handleRouteError(err)
  }
}
