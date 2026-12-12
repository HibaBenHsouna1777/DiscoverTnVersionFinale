import Link from "next/link"
import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/auth/server"
import { asUser } from "@/lib/db"
import { Button } from "@/components/ui/button"
import { BookingsPanel } from "@/components/dashboard/bookings-panel"
import { ContributionsPanel } from "@/components/dashboard/contributions-panel"

export const dynamic = "force-dynamic"

export default async function Dashboard() {
  const user = await getSessionUser()
  if (!user) redirect("/login?next=/dashboard")

  const me = await asUser(user.id, async (db) => {
    const { rows } = await db.query(
      `select p.display_name,
              coalesce(array_agg(r.role::text) filter (where r.role is not null), '{}') as roles,
              (select g.status from app.guides g where g.profile_id = p.id) as guide_status
         from app.profiles p
         left join app.user_roles r on r.user_id = p.id
        where p.id = auth.uid()
        group by p.id`,
    )
    return rows[0] as { display_name: string | null; roles: string[]; guide_status: string | null } | undefined
  })

  const roles = me?.roles ?? []
  const isAdmin = roles.includes("admin")
  const canContribute = isAdmin || roles.includes("local") || roles.includes("guide")

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow">
        <div className="container mx-auto flex flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Dashboard</h1>
            <p className="text-gray-600">Welcome back, {me?.display_name || user.name || user.email}</p>
          </div>
          <div className="flex gap-2">
            {isAdmin && <Button asChild variant="outline"><Link href="/admin">Administration</Link></Button>}
            <Button asChild variant="outline"><Link href="/profile/edit">Edit profile</Link></Button>
          </div>
        </div>
      </header>

      <main className="container mx-auto space-y-6 px-4 py-8">
        {me?.guide_status === "pending" && (
          <div className="rounded-md bg-amber-50 p-4 text-sm text-amber-800">
            Your guide application is waiting for review. <Link href="/become-guide" className="underline">See it</Link>.
          </div>
        )}
        {me?.guide_status && me.guide_status !== "pending" && <BookingsPanel as="guide" />}
        <BookingsPanel as="tourist" />
        {canContribute && <ContributionsPanel />}
        {!me?.guide_status && (
          <div className="rounded-lg bg-white p-6 shadow">
            <h2 className="mb-2 text-lg font-semibold">Know your city well?</h2>
            <p className="mb-4 text-sm text-gray-600">Guide visitors and get paid for it.</p>
            <Button asChild><Link href="/become-guide">Become a guide</Link></Button>
          </div>
        )}
      </main>
    </div>
  )
}
