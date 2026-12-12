import { NextResponse } from "next/server"
import { z } from "zod"
import { requireUser, handleRouteError, isAdmin } from "@/lib/auth/server"
import { asUser } from "@/lib/db"
import { publicUrl } from "@/lib/storage/r2"

type Ctx = { params: Promise<{ id: string }> }

const body = z.object({
  url: z.string().url().max(1000),
  kind: z.enum(["image", "video"]).default("image"),
  sort_order: z.number().int().min(0).max(1000).default(0),
}).strict()

/**
 * Attach a photo, already uploaded through /api/upload-image, to a place.
 * Contributors may only attach their own uploads to their own drafts; admins any https URL.
 */
export async function POST(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser()
    const placeId = z.string().uuid().parse((await ctx.params).id)
    const input = body.parse(await req.json())

    const admin = await isAdmin(user.id)
    if (!admin && !input.url.startsWith(publicUrl(`uploads/${user.id}/`))) {
      return NextResponse.json({ error: "Upload the file first, then attach its URL" }, { status: 400 })
    }
    if (!input.url.startsWith("https://")) {
      return NextResponse.json({ error: "Only https URLs" }, { status: 400 })
    }

    const media = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `insert into app.media (place_id, kind, url, sort_order, uploaded_by, status)
         values ($1, $2, $3, $4, auth.uid(), 'published')
         returning id, url, kind, sort_order`,
        [placeId, input.kind, input.url, input.sort_order],
      )
      return rows[0]
    })
    return NextResponse.json({ media }, { status: 201 })
  } catch (err) {
    return handleRouteError(err)
  }
}

/** Remove a photo: ?media_id=. RLS limits contributors to their own drafts. */
export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const user = await requireUser()
    const placeId = z.string().uuid().parse((await ctx.params).id)
    const mediaId = z.string().uuid().parse(new URL(req.url).searchParams.get("media_id"))
    const deleted = await asUser(user.id, async (db) =>
      (await db.query("delete from app.media where id = $1 and place_id = $2", [mediaId, placeId])).rowCount)
    if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    return handleRouteError(err)
  }
}
