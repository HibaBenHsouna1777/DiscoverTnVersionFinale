"use client"

import type React from "react"
import { useMemo, useState } from "react"
import Link from "next/link"
import { StarIcon } from "lucide-react"
import { useAuth } from "@/contexts/auth-context"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api-client"

export type BookableGuide = {
  id: string
  name: string | null
  photo_url: string | null
  bio: string | null
  languages: string[]
  hourly_rate_tourist: number
  hourly_rate_local: number
  currency: string
  rating_avg: number | null
  rating_count: number
  cities: { slug: string; name: string }[]
}

const selectClass = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm"

/**
 * Booking request for a guide. The price shown is an estimate; the server
 * prices the booking itself (local or visitor rate) and rejects overlaps.
 */
export default function GuideBookingForm({ guide, citySlug, placeId }: { guide: BookableGuide; citySlug?: string; placeId?: string }) {
  const { user } = useAuth()
  const [city, setCity] = useState(guide.cities.some((c) => c.slug === citySlug) ? citySlug! : guide.cities[0]?.slug ?? "")
  const [date, setDate] = useState("")
  const [time, setTime] = useState("09:00")
  const [hours, setHours] = useState(2)
  const [notes, setNotes] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ total: string; starts: Date } | null>(null)
  // One key per form instance: a double click or a retry cannot create two bookings.
  const idempotencyKey = useMemo(() => crypto.randomUUID(), [])

  const rate = user?.is_local ? guide.hourly_rate_local : guide.hourly_rate_tourist
  const minDate = new Date(Date.now() + 864e5).toISOString().slice(0, 10)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!date || !time || !city) {
      setError("Choose a city, a date and a time.")
      return
    }
    const starts = new Date(`${date}T${time}`)
    setSubmitting(true)
    try {
      const res = await api<{ success: boolean; message?: string; total_price?: number }>("/api/create-booking", {
        body: { guide_id: guide.id, location: city, date: starts.toISOString(), hours, place_id: placeId || null, notes: notes.trim() || null },
        headers: { "Idempotency-Key": idempotencyKey },
      })
      if (!res.success) throw new Error(res.message ?? "Booking failed")
      setDone({ total: String(res.total_price ?? rate * hours), starts })
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Booking failed. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  if (done) {
    return (
      <Card className="mx-auto w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-center text-green-600">Request sent</CardTitle>
          <CardDescription className="text-center">{guide.name} will confirm your tour shortly.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-center">
          <p className="font-medium">{done.starts.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}</p>
          <p className="font-medium">{hours} hours · {guide.cities.find((c) => c.slug === city)?.name}</p>
          <p className="font-medium">Total: {done.total} {guide.currency}</p>
        </CardContent>
        <CardFooter className="flex justify-center">
          <Button asChild><Link href="/dashboard">View my bookings</Link></Button>
        </CardFooter>
      </Card>
    )
  }

  return (
    <div className="mx-auto grid max-w-4xl grid-cols-1 gap-8 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Your guide</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center gap-4">
            <Avatar className="h-20 w-20">
              <AvatarImage src={guide.photo_url ?? undefined} alt={guide.name ?? "Guide"} />
              <AvatarFallback>{guide.name?.charAt(0) ?? "G"}</AvatarFallback>
            </Avatar>
            <div>
              <h3 className="text-lg font-semibold">{guide.name ?? "Guide"}</h3>
              {guide.rating_avg !== null && (
                <div className="flex items-center text-sm">
                  <StarIcon className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                  <span className="ml-1">{guide.rating_avg.toFixed(1)} ({guide.rating_count})</span>
                </div>
              )}
              <div className="mt-1 flex flex-wrap gap-1">
                {guide.languages.map((l) => <Badge key={l} variant="secondary" className="text-xs">{l}</Badge>)}
              </div>
            </div>
          </div>
          {guide.bio && <p className="text-sm text-gray-600">{guide.bio}</p>}
          <div className="flex flex-wrap gap-1">
            {guide.cities.map((c) => <Badge key={c.slug} variant="outline" className="text-xs">{c.name}</Badge>)}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-md border p-3 text-center">
              <p className="text-sm text-gray-500">Visitors</p>
              <p className="font-semibold">{guide.hourly_rate_tourist} {guide.currency}/hour</p>
            </div>
            <div className="rounded-md border p-3 text-center">
              <p className="text-sm text-gray-500">Locals</p>
              <p className="font-semibold">{guide.hourly_rate_local} {guide.currency}/hour</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Book {guide.name ?? "this guide"}</CardTitle>
          <CardDescription>Pay nothing now. The guide confirms the request first.</CardDescription>
        </CardHeader>
        <form onSubmit={submit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="city">City</Label>
              <select id="city" className={selectClass} value={city} onChange={(e) => setCity(e.target.value)} required>
                {guide.cities.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="date">Date</Label>
                <Input id="date" type="date" min={minDate} value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="time">Start time</Label>
                <Input id="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="hours">Hours</Label>
              <Input id="hours" type="number" min={1} max={12} value={hours} onChange={(e) => setHours(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes for the guide</Label>
              <Textarea id="notes" maxLength={1000} placeholder="Interests, meeting point, accessibility needs…" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <p className="text-sm">Estimated total: <span className="font-semibold">{rate * hours} {guide.currency}</span></p>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </CardContent>
          <CardFooter>
            {user ? (
              <Button type="submit" disabled={submitting || guide.cities.length === 0}>
                {submitting ? "Sending…" : "Request booking"}
              </Button>
            ) : (
              <Button asChild>
                <Link href={`/login?next=${encodeURIComponent(`/book-guide/${guide.id}`)}`}>Sign in to book</Link>
              </Button>
            )}
          </CardFooter>
        </form>
      </Card>
    </div>
  )
}
