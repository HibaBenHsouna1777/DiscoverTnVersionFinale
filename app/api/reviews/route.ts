import { NextResponse } from "next/server"
import { z } from "zod"
import { getSessionUser, requireUser, handleRouteError } from "@/lib/auth/server"
import { asAnon, asUser } from "@/lib/db"

export const dynamic = "force-dynamic"

const target = z.union([
  z.object({ place_id: z.string().uuid() }),
  z.object({ guide_id: z.string().uuid() }),
  z.object({ city_slug: z.string().min(1).max(80) }),
])

// Reviews of one place, guide or city, newest first, with the author's public name.
export async function GET(req: Request) {
  try {
    const q = Object.fromEntries(new URL(req.url).searchParams)
    const by = target.parse(q)
    const limit = z.coerce.number().int().min(1).max(100).catch(50).parse(q.limit)

    const [column, value] =
      "place_id" in by ? ["r.place_id", by.place_id]
      : "guide_id" in by ? ["r.guide_id", by.guide_id]
      : ["r.city_id", by.city_slug]
    const where = column === "r.city_id"
      ? "r.city_id = (select id from app.cities where slug = $1)"
      : `${column} = $1::uuid`

    const user = await getSessionUser()
    const run = user ? (w: Parameters<typeof asAnon>[0]) => asUser(user.id, w) : asAnon
    const reviews = await run(async (db) => {
      const { rows } = await db.query(
        `select r.id, r.rating, r.body, r.lang, r.created_at, r.user_id,
                pp.display_name as author_name, pp.avatar_url as author_avatar,
                coalesce(r.user_id = auth.uid(), false) as mine
           from app.reviews r
           left join app.public_profiles pp on pp.id = r.user_id
          where ${where} and r.status = 'published'
          order by r.created_at desc
          limit $2`,
        [value, limit],
      )
      return rows
    })
    return NextResponse.json({ reviews })
  } catch (err) {
    return handleRouteError(err)
  }
}

const createReview = z.intersection(
  target,
  z.object({
    rating: z.number().int().min(1).max(5),
    body: z.string().trim().max(5000).optional(),
    lang: z.enum(["ar", "fr", "en"]).optional(),
  }),
)

// One review per user and target; posting again updates the earlier review.
export async function POST(req: Request) {
  try {
    const user = await requireUser()
    const input = createReview.parse(await req.json())

    const review = await asUser(user.id, async (db) => {
      const cityId = "city_slug" in input
        ? (await db.query("select id from app.cities where slug = $1", [input.city_slug])).rows[0]?.id
        : null
      if ("city_slug" in input && !cityId) {
        throw Object.assign(new Error("city not found"), { code: "P0002" })
      }
      const placeId = "place_id" in input ? input.place_id : null
      const guideId = "guide_id" in input ? input.guide_id : null
      const conflict = placeId ? "(user_id, place_id) where place_id is not null"
        : guideId ? "(user_id, guide_id) where guide_id is not null"
        : "(user_id, city_id) where city_id is not null"

      const { rows } = await db.query(
        `insert into app.reviews (user_id, place_id, guide_id, city_id, rating, body, lang)
         values (auth.uid(), $1, $2, $3, $4, $5, $6)
         on conflict ${conflict}
         do update set rating = excluded.rating, body = excluded.body, lang = excluded.lang
         returning id, rating, body, lang, created_at`,
        [placeId, guideId, cityId, input.rating, input.body || null, input.lang ?? null],
      )
      return rows[0]
    })
    return NextResponse.json({ review }, { status: 201 })
  } catch (err) {
    return handleRouteError(err)
  }
}
