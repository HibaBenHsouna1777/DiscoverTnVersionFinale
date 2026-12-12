"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/contexts/auth-context"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PlaceForm, STATUS_LABELS, type Place } from "@/components/place-form"
import { api } from "@/lib/api-client"

// Edit one of my contributions while it is a draft or waiting for review.
export default function EditContributionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { user } = useAuth()
  const router = useRouter()
  const [place, setPlace] = useState<Place | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    api<{ place: Place }>(`/api/places/${id}`)
      .then(({ place }) => setPlace(place))
      .catch(() => setError("This place does not exist or is not yours."))
  }, [id, user])

  if (!user) return null
  if (error) return <p className="container mx-auto px-4 py-12 text-red-600">{error}</p>
  if (!place) return null

  const editable = user.is_admin || place.status === "draft" || place.status === "in_review"

  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>{place.name}</CardTitle>
          <CardDescription>Status: {STATUS_LABELS[place.status]}</CardDescription>
        </CardHeader>
        <CardContent>
          {editable
            ? <PlaceForm place={place} admin={user.is_admin} onSaved={() => router.push(user.is_admin ? "/admin" : "/dashboard")} />
            : <p className="text-sm">This place has been published; only moderators can change it now.</p>}
        </CardContent>
      </Card>
    </div>
  )
}
