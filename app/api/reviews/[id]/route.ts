import { NextResponse } from "next/server"
import { z } from "zod"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

// Authors delete their own reviews; admins delete any (enforced by RLS).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser()
    const id = z.string().uuid().parse((await params).id)
    const deleted = await asUser(user.id, async (db) => {
      const { rowCount } = await db.query("delete from app.reviews where id = $1", [id])
      return rowCount
    })
    if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    return handleRouteError(err)
  }
}
