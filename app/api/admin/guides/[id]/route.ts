import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

const body = z.object({ status: z.enum(["pending", "active", "suspended"]) }).strict()

// Activate, suspend or reset a guide. The database function re-checks admin rights.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin()
    const id = z.string().uuid().parse((await params).id)
    const { status } = body.parse(await req.json())
    await asUser(admin.id, (db) => db.query("select app.set_guide_status($1, $2)", [id, status]))
    return NextResponse.json({ id, status })
  } catch (err) {
    return handleRouteError(err)
  }
}
