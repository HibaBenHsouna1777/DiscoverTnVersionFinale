import { NextResponse } from "next/server"
import { asAnon } from "@/lib/db"
import { langFrom, t } from "@/lib/db/i18n"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    const rows = await asAnon(async (db) =>
      (await db.query(
        `select r.id, r.slug, ${t("r.name")} as name, ${t("r.description")} as description, r.image_url,
                (select count(*)::int from app.governorates g where g.region_id = r.id) as governorate_count
           from app.regions r
          order by r.sort_order`,
        [langFrom(request.url)],
      )).rows,
    )
    return NextResponse.json(rows)
  } catch (error) {
    console.error("regions:", error)
    return NextResponse.json({ error: "Failed to fetch regions" }, { status: 500 })
  }
}
