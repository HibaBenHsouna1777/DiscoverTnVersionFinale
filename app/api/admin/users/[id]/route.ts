import { NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin, handleRouteError } from "@/lib/auth/server"
import { asUser } from "@/lib/db"

const role = z.enum(["tourist", "local", "business", "admin"]) // "guide" comes with guide approval
const body = z.object({
  add_roles: z.array(role).max(4).default([]),
  remove_roles: z.array(role).max(4).default([]),
}).strict()

// Grant or remove roles. Runs as the admin, so the database's admin policy applies too.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin()
    const id = z.string().uuid().parse((await params).id)
    const { add_roles, remove_roles } = body.parse(await req.json())
    if (id === admin.id && remove_roles.includes("admin")) {
      return NextResponse.json({ error: "You cannot remove your own admin role" }, { status: 400 })
    }

    const roles = await asUser(admin.id, async (db) => {
      if (add_roles.length) {
        await db.query(
          `insert into app.user_roles (user_id, role, granted_by)
           select $1, r::app.user_role, auth.uid() from unnest($2::text[]) r
           on conflict do nothing`,
          [id, add_roles],
        )
      }
      if (remove_roles.length) {
        await db.query("delete from app.user_roles where user_id = $1 and role::text = any ($2::text[])", [id, remove_roles])
      }
      const { rows } = await db.query(
        "select coalesce(array_agg(role::text order by role), '{}') as roles from app.user_roles where user_id = $1", [id])
      return rows[0].roles as string[]
    })
    return NextResponse.json({ id, roles })
  } catch (err) {
    return handleRouteError(err)
  }
}
