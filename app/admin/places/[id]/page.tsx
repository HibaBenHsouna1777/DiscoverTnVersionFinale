"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PlaceForm, type Place } from "@/components/place-form"
import { api } from "@/lib/api-client"

export default function AdminEditPlacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [place, setPlace] = useState<Place | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ place: Place }>(`/api/places/${id}`).then((r) => setPlace(r.place)).catch(() => setError("Place not found."))
  }, [id])

  if (error) return <p className="container mx-auto px-4 py-12 text-red-600">{error}</p>
  if (!place) return null

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <Card>
        <CardHeader><CardTitle>Edit {place.name}</CardTitle></CardHeader>
        <CardContent><PlaceForm place={place} admin onSaved={() => router.push("/admin")} /></CardContent>
      </Card>
    </div>
  )
}
