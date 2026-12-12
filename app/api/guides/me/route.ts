import { NextResponse } from "next/server"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"
import { guideInput } from "@/lib/guides"

export const dynamic = "force-dynamic"

const MY_GUIDE = `
  select g.id, g.status, g.verified_at, g.bio, g.languages,
         g.hourly_rate_tourist, g.hourly_rate_local, g.currency, g.rating_avg, g.rating_count,
         coalesce(array_agg(c.slug::text order by c.slug) filter (where c.slug is not null), '{}') as city_slugs
    from app.guides g
    left join app.guide_cities gc on gc.guide_id = g.id
    left join app.cities c on c.id = gc.city_id
   where g.profile_id = auth.uid()
   group by g.id`

// The signed-in user's guide profile (any status), or null.
export async function GET() {
  try {
    const user = await requireUser()
    const guide = await asUser(user.id, async (db) => (await db.query(MY_GUIDE)).rows[0] ?? null)
    return NextResponse.json({ guide })
  } catch (err) {
    return handleRouteError(err)
  }
}

// Edit one's guide profile. Status and verification stay admin-only.
export async function PATCH(req: Request) {
  try {
    const user = await requireUser()
    const input = guideInput.partial().strict().parse(await req.json())

    const guide = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `update app.guides set
           bio = case when $1::text is null then bio
                      else coalesce(bio, '{}'::jsonb) || jsonb_build_object($2::text, $1::text) end,
           languages = coalesce($3, languages),
           hourly_rate_tourist = coalesce($4, hourly_rate_tourist),
           hourly_rate_local = coalesce($5, hourly_rate_local)
         where profile_id = auth.uid()
         returning id`,
        [input.bio ?? null, input.bio_lang ?? "fr", input.languages ?? null,
         input.hourly_rate_tourist ?? null, input.hourly_rate_local ?? null],
      )
      const id = rows[0]?.id
      if (!id) throw Object.assign(new Error("you are not a guide yet"), { code: "P0002" })

      if (input.city_slugs) {
        await db.query("delete from app.guide_cities where guide_id = $1", [id])
        await db.query(
          `insert into app.guide_cities (guide_id, city_id)
           select $1, id from app.cities where slug = any ($2::text[])`,
          [id, input.city_slugs],
        )
      }
      return (await db.query(MY_GUIDE)).rows[0]
    })
    return NextResponse.json({ guide })
  } catch (err) {
    return handleRouteError(err)
  }
}
