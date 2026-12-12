import { NextResponse } from "next/server"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"
import { langFrom } from "@/lib/db/i18n"
import { guideInput, listGuides } from "@/lib/guides"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const citySlug = new URL(req.url).searchParams.get("city_slug")
    return NextResponse.json({ guides: await listGuides(langFrom(req.url), citySlug) })
  } catch (err) {
    return handleRouteError(err)
  }
}

// Apply to become a guide. The profile starts as pending; an admin activates it.
export async function POST(req: Request) {
  try {
    const user = await requireUser()
    const input = guideInput.parse(await req.json())

    const guide = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `insert into app.guides (profile_id, bio, languages, hourly_rate_tourist, hourly_rate_local)
         values (auth.uid(), jsonb_build_object($1::text, $2::text), $3, $4, $5)
         returning id, status`,
        [input.bio_lang, input.bio, input.languages, input.hourly_rate_tourist, input.hourly_rate_local],
      )
      const g = rows[0]
      const cities = await db.query(
        `insert into app.guide_cities (guide_id, city_id)
         select $1, id from app.cities where slug = any ($2::text[])
         returning city_id`,
        [g.id, input.city_slugs],
      )
      if (cities.rowCount === 0) throw Object.assign(new Error("no known city given"), { code: "22023" })
      return g
    })
    return NextResponse.json({ guide }, { status: 201 })
  } catch (err) {
    return handleRouteError(err)
  }
}
