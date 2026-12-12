import { NextResponse } from "next/server"
import { z } from "zod"
import { getSessionUser, requireUser, handleRouteError } from "@/lib/auth/server"
import { asAnon, asUser } from "@/lib/db"
import { langFrom } from "@/lib/db/i18n"
import { CATEGORIES, PLACE_COLUMNS, placeInput, slugify } from "@/lib/places"

export const dynamic = "force-dynamic"

const listQuery = z.object({
  city_slug: z.string().max(80).optional(),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().min(2).max(200).optional(),
  // mine=1: my own contributions, any status. status=in_review: the moderation queue (admins see it; others get nothing).
  mine: z.literal("1").optional(),
  status: z.enum(["draft", "in_review", "published", "archived"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
})

/**
 * Places visible to the caller (RLS decides: published for everyone, plus
 * one's own drafts, plus everything for admins). With ?q= the hybrid search
 * ranks published places instead.
 */
export async function GET(req: Request) {
  try {
    const q = listQuery.parse(Object.fromEntries(new URL(req.url).searchParams))
    const user = await getSessionUser()
    if (q.mine && !user) return NextResponse.json({ places: [] })

    const params: unknown[] = [langFrom(req.url)]
    const where = ["p.deleted_at is null"]
    let from = "app.places p"
    let order = "p.rating_count desc, p.created_at desc"

    if (q.q) {
      params.push(q.q, q.city_slug ?? null, q.category ?? null, q.limit)
      from = `app.search_places($2, null, $3, $4::app.place_category, null, null, 20000, $5) s
              join app.places p on p.id = s.place_id`
      order = "s.score desc"
    } else {
      if (q.city_slug) { params.push(q.city_slug); where.push(`c.slug = $${params.length}`) }
      if (q.category) { params.push(q.category); where.push(`p.category = $${params.length}::app.place_category`) }
      if (q.status) { params.push(q.status); where.push(`p.status = $${params.length}::app.content_status`) }
      else if (!q.mine) where.push("p.status = 'published'")
      if (q.mine) where.push("p.created_by = auth.uid()")
    }
    params.push(q.limit)

    const sql = `select ${PLACE_COLUMNS}
                   from ${from}
                   join app.cities c on c.id = p.city_id
                  where ${where.join(" and ")}
                  order by ${order}
                  limit $${params.length}`
    const places = await (user
      ? asUser(user.id, async (db) => (await db.query(sql, params)).rows)
      : asAnon(async (db) => (await db.query(sql, params)).rows))
    return NextResponse.json({ places })
  } catch (err) {
    return handleRouteError(err)
  }
}

/**
 * Propose a place. Locals and guides create drafts or send them for review;
 * admins may publish directly. Row-level security enforces both.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser()
    const input = placeInput.parse(await req.json())

    const place = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `insert into app.places (city_id, category, subcategory, slug, name, description, location,
                                 address, phone, website, opening_hours, price_level, avg_price_tnd,
                                 tags, status, created_by)
         select c.id, $2::app.place_category, $3, $4,
                jsonb_build_object($1::text, $5::text),
                case when $6::text is null then null else jsonb_build_object($1::text, $6::text) end,
                case when $7::float8 is null or $8::float8 is null then null
                     else extensions.st_setsrid(extensions.st_makepoint($8, $7), 4326)::extensions.geography end,
                $9, $10, $11, $12::jsonb, $13, $14, coalesce($15::text[], '{}'),
                $16::app.content_status, auth.uid()
           from app.cities c
          where c.slug = $17
         returning id`,
        [input.lang, input.category, input.subcategory ?? null, slugify(input.name), input.name,
         input.description || null, input.lat ?? null, input.lng ?? null, input.address ?? null,
         input.phone ?? null, input.website ?? null,
         input.opening_hours ? JSON.stringify(input.opening_hours) : null,
         input.price_level ?? null, input.avg_price_tnd ?? null, input.tags ?? null,
         input.status ?? "draft", input.city_slug],
      )
      if (!rows[0]) throw Object.assign(new Error("city not found"), { code: "P0002" })
      return (await db.query(
        `select ${PLACE_COLUMNS} from app.places p join app.cities c on c.id = p.city_id where p.id = $2`,
        [input.lang, rows[0].id],
      )).rows[0]
    })
    return NextResponse.json({ place }, { status: 201 })
  } catch (err) {
    return handleRouteError(err)
  }
}
