"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAuth } from "@/contexts/auth-context"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PlaceForm } from "@/components/place-form"
import { useToast } from "@/hooks/use-toast"

// Signed-in only (middleware). Locals and guides may propose places; the database enforces it.
export default function ContributePage() {
  const { user } = useAuth()
  const router = useRouter()
  const { toast } = useToast()

  if (!user) return null

  // The confirmed "local" role, not the self-declared flag, is what the database checks.
  if (!user.roles.some((r) => r === "local" || r === "guide" || r === "admin")) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-12">
        <Card>
          <CardHeader>
            <CardTitle>Share a place</CardTitle>
            <CardDescription>Places are proposed by people who live in Tunisia and by our guides.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>If you live in Tunisia, tick “I live in Tunisia” on your <Link href="/profile/edit" className="text-primary hover:underline">profile</Link>; an administrator then confirms local contributors.</p>
            <p>Or <Link href="/become-guide" className="text-primary hover:underline">apply as a guide</Link>.</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>Share a place</CardTitle>
          <CardDescription>
            {user.is_admin ? "As an administrator you can publish directly." : "Save it as a draft or send it for review. A moderator checks every place before it is published."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PlaceForm admin={user.is_admin} onSaved={(p) => {
            toast({ title: "Saved", description: p.status === "in_review" ? "Sent for review. Thank you!" : "Saved." })
            router.push(user.is_admin ? "/admin" : "/dashboard")
          }} />
        </CardContent>
      </Card>
    </div>
  )
}
