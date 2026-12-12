import { NextResponse } from "next/server"
import { z } from "zod"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

// The client sends only what the user chose. app.create_booking() takes the
// user from the session and computes price and commission itself; the database
// rejects overlapping bookings for the same guide.
const BookingInput = z.object({
  guide_id: z.string().uuid(),
  location: z.string().trim().min(1).max(200),          // city slug
  date: z.string().refine((d) => !Number.isNaN(Date.parse(d)), "Invalid date"),
  hours: z.number().int().min(1).max(12),
  place_id: z.string().uuid().nullish(),
  notes: z.string().max(1000).nullish(),
})

export async function POST(request: Request) {
  try {
    const user = await requireUser()
    const parsed = BookingInput.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Invalid booking", issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      )
    }
    const b = parsed.data
    // Lets the client retry safely (double click, flaky network).
    const idempotencyKey = request.headers.get("idempotency-key")?.slice(0, 100) ?? null

    const booking = await asUser(user.id, async (db) => {
      const { rows } = await db.query(
        `select id, total_price, commission, status
           from app.create_booking($1, $2::timestamptz, $3,
                                   (select id from app.cities where slug = $4), $5, $6, $7)`,
        [b.guide_id, b.date, b.hours, b.location, b.place_id ?? null, b.notes ?? null, idempotencyKey],
      )
      return rows[0]
    })

    return NextResponse.json({ success: true, booking_id: booking.id, total_price: Number(booking.total_price) })
  } catch (err) {
    const res = handleRouteError(err)
    // Keep the { success, message } shape the booking form reads.
    const body = await res.json()
    return NextResponse.json({ success: false, message: body.error }, { status: res.status })
  }
}
