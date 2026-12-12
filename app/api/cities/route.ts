import { NextResponse } from "next/server"
import { asAnon } from "@/lib/db"
import { langFrom, t } from "@/lib/db/i18n"

export const revalidate = 600

// GET /api/cities?region_slug=centre-est&lang=en
export async function GET(request: Request) {
  try {
    const regionSlug = new URL(request.url).searchParams.get("region_slug")
    const rows = await asAnon(async (db) =>
      (await db.query(
        `select c.id, c.slug, ${t("c.name")} as name, ${t("c.description")} as description,
                c.hero_image_url as image_url, g.slug as governorate, r.slug as region,
                extensions.st_y(c.center::extensions.geometry) as lat,
                extensions.st_x(c.center::extensions.geometry) as lng,
                (select count(*)::int from app.places p
                  where p.city_id = c.id and p.status = 'published' and p.deleted_at is null) as place_count
           from app.cities c
           left join app.governorates g on g.id = c.governorate_id
           left join app.regions r on r.id = g.region_id
          where $2::text is null or r.slug = $2::extensions.citext
          order by 3`,
        [langFrom(request.url), regionSlug],
      )).rows,
    )
    return NextResponse.json(rows)
  } catch (error) {
    console.error("cities:", error)
    return NextResponse.json({ error: "Failed to fetch cities" }, { status: 500 })
  }
}
