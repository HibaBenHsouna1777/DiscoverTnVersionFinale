"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { CATEGORY_LABELS, STATUS_LABELS, type Place } from "@/components/place-form"
import { api } from "@/lib/api-client"

/** Places I proposed, with their moderation status. */
export function ContributionsPanel() {
  const [places, setPlaces] = useState<Place[] | null>(null)

  useEffect(() => {
    api<{ places: Place[] }>("/api/places?mine=1&limit=200").then((r) => setPlaces(r.places)).catch(() => setPlaces([]))
  }, [])

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>My contributions</CardTitle>
          <CardDescription>Places you shared. Moderators review them before they go live.</CardDescription>
        </div>
        <Button asChild size="sm"><Link href="/contribute">Share a place</Link></Button>
      </CardHeader>
      <CardContent>
        {places === null ? <p className="text-sm text-muted-foreground">Loading…</p>
          : places.length === 0 ? <p className="text-sm text-muted-foreground">You have not shared any place yet.</p>
          : (
            <ul className="divide-y">
              {places.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-muted-foreground">{CATEGORY_LABELS[p.category] ?? p.category} · {p.city_name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={p.status === "published" ? "default" : "secondary"}>{STATUS_LABELS[p.status]}</Badge>
                    {(p.status === "draft" || p.status === "in_review") && (
                      <Button asChild size="sm" variant="outline"><Link href={`/contribute/${p.id}`}>Edit</Link></Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </CardContent>
    </Card>
  )
}
