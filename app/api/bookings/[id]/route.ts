import { NextResponse } from "next/server"
import { z } from "zod"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

const body = z.object({ status: z.enum(["confirmed", "completed", "cancelled", "no_show"]) }).strict()

// Status changes; who may make which change is decided by app.set_booking_status.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser()
    const id = z.string().uuid().parse((await params).id)
    const { status } = body.parse(await req.json())
    const booking = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        "select id, status, starts_at, ends_at from app.set_booking_status($1, $2::app.booking_status)",
        [id, status],
      )
      return rows[0]
    })
    return NextResponse.json({ booking })
  } catch (err) {
    return handleRouteError(err)
  }
}
