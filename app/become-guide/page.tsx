"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useAuth } from "@/contexts/auth-context"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { GuideProfileForm, type MyGuide } from "@/components/guide-profile-form"
import { api } from "@/lib/api-client"

// Signed-in only: middleware redirects visitors to /login?next=/become-guide.
export default function BecomeGuidePage() {
  const { user } = useAuth()
  const [guide, setGuide] = useState<MyGuide | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!user) return
    api<{ guide: MyGuide | null }>("/api/guides/me")
      .then(({ guide }) => setGuide(guide))
      .finally(() => setLoaded(true))
  }, [user])

  if (!user || !loaded) return null

  return (
    <div className="container mx-auto max-w-2xl px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>{guide ? "Your guide application" : "Become a guide"}</CardTitle>
          <CardDescription>
            {guide
              ? "You already have a guide profile. You can keep it up to date here or from your profile page."
              : "Share your city with visitors. Tell us about yourself; we review every application before it goes live."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GuideProfileForm guide={guide} onSaved={setGuide} />
          {guide?.status === "active" && (
            <p className="mt-4 text-sm">
              You are live. See your bookings on the <Link href="/dashboard" className="text-primary hover:underline">dashboard</Link>.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
