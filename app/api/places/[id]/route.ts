import { NextResponse } from "next/server"
import { z } from "zod"
import { getSessionUser, requireUser, handleRouteError } from "@/lib/auth/server"
import { asAnon, asUser } from "@/lib/db"
import { langFrom } from "@/lib/db/i18n"
import { PLACE_COLUMNS, placeInput } from "@/lib/places"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ id: string }> }
const idOf = async (ctx: Ctx) => z.string().uuid().parse((await ctx.params).id)

const ONE = `select ${PLACE_COLUMNS},
                    (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'url', m.url, 'kind', m.kind)
                                               order by m.sort_order, m.created_at), '[]')
                       from app.media m where m.place_id = p.id) as media
               from app.places p join app.cities c on c.id = p.city_id
              where p.id = $2 and p.deleted_at is null`

// One place, if the caller may see it.
export async function GET(req: Request, ctx: Ctx) {
  try {
    const id = await idOf(ctx)
    const user = await getSessionUser()
    const params = [langFrom(req.url), id]
    const place = await (user
      ? asUser(user.id, async (db) => (await db.query(ONE, params)).rows[0])
      : asAnon(async (db) => (await db.query(ONE, params)).rows[0]))
    if (!place) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return NextResponse.json({ place })
  } catch (err) {
    return handleRouteError(err)
  }
}

const patchInput = placeInput.omit({ city_slug: true }).partial().strict()

/**
 * Edit a place. Which rows and columns may change is decided in the database:
 * admins anything, contributors their own drafts, business owners the
 * practical details of the listing they claimed.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const id = await idOf(ctx)
    const user = await requireUser()
    const input = patchInput.parse(await req.json())
    const lang = input.lang ?? "fr"

    const sets: string[] = []
    const params: unknown[] = [id]
    let langRef = ""
    const langParam = () => {
      if (!langRef) { params.push(lang); langRef = `$${params.length}::text` }
      return langRef
    }
    const set = (column: string, value: unknown, cast = "") => {
      params.push(value)
      sets.push(`${column} = $${params.length}${cast}`)
    }
    // Translated text is merged into the language given, leaving the other languages as they are.
    const setText = (column: string, value: string | null | undefined) => {
      if (value === undefined) return
      if (value === null) {
        sets.push(`${column} = nullif(${column} - ${langParam()}, '{}'::jsonb)`)
        return
      }
      const l = langParam()
      params.push(value)
      sets.push(`${column} = coalesce(${column}, '{}'::jsonb) || jsonb_build_object(${l}, $${params.length}::text)`)
    }

    setText("name", input.name)
    setText("description", input.description)
    if (input.category !== undefined) set("category", input.category, "::app.place_category")
    if (input.status !== undefined) set("status", input.status, "::app.content_status")
    for (const k of ["subcategory", "address", "phone", "website", "price_level", "avg_price_tnd"] as const) {
      if (input[k] !== undefined) set(k, input[k])
    }
    if (input.tags !== undefined) set("tags", input.tags)
    if (input.opening_hours !== undefined) {
      set("opening_hours", input.opening_hours ? JSON.stringify(input.opening_hours) : null, "::jsonb")
    }
    if (input.lat !== undefined || input.lng !== undefined) {
      if (input.lat == null || input.lng == null) sets.push("location = null")
      else {
        params.push(input.lng, input.lat)
        sets.push(`location = extensions.st_setsrid(extensions.st_makepoint($${params.length - 1}, $${params.length}), 4326)::extensions.geography`)
      }
    }
    if (sets.length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 })

    const place = await asUser(user.id, async (db) => {
      const { rowCount } = await db.query(
        `update app.places set ${sets.join(", ")} where id = $1 and deleted_at is null`, params)
      if (!rowCount) return null
      return (await db.query(ONE, [lang, id])).rows[0]
    })
    if (!place) return NextResponse.json({ error: "Not found or not yours to edit" }, { status: 404 })
    return NextResponse.json({ place })
  } catch (err) {
    return handleRouteError(err)
  }
}

/** Contributors delete their own drafts; admins archive any place (soft delete). */
export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const id = await idOf(ctx)
    const user = await requireUser()
    const done = await asUser(user.id, async (db) => {
      const { rows } = await db.query("select private.is_admin() as admin")
      const sql = rows[0].admin
        ? "update app.places set deleted_at = now(), status = 'archived' where id = $1 and deleted_at is null"
        : "update app.places set deleted_at = now() where id = $1 and created_by = auth.uid() and status in ('draft', 'in_review') and deleted_at is null"
      return (await db.query(sql, [id])).rowCount
    })
    if (!done) return NextResponse.json({ error: "Not found or not yours to delete" }, { status: 404 })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    return handleRouteError(err)
  }
}
