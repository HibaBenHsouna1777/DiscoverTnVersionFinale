"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { MultiSelect } from "@/components/ui/multi-select"
import { api, ApiError } from "@/lib/api-client"

export type MyGuide = {
  id: string
  status: "pending" | "active" | "suspended"
  bio: Record<string, string> | null
  languages: string[]
  hourly_rate_tourist: string
  hourly_rate_local: string
  city_slugs: string[]
}

const LANGUAGES = ["Arabic", "French", "English", "German", "Italian", "Spanish", "Russian"].map((l) => ({ value: l, label: l }))

/**
 * Creates (no `guide`) or edits the signed-in user's guide profile.
 * New profiles are pending until an admin approves them.
 */
export function GuideProfileForm({ guide, onSaved }: { guide: MyGuide | null; onSaved: (g: MyGuide) => void }) {
  const [bio, setBio] = useState(guide?.bio?.fr ?? guide?.bio?.en ?? guide?.bio?.ar ?? "")
  const [languages, setLanguages] = useState<string[]>(guide?.languages ?? [])
  const [cities, setCities] = useState<string[]>(guide?.city_slugs ?? [])
  const [touristPrice, setTouristPrice] = useState(Number(guide?.hourly_rate_tourist ?? 30))
  const [localPrice, setLocalPrice] = useState(Number(guide?.hourly_rate_local ?? 10))
  const [cityOptions, setCityOptions] = useState<{ value: string; label: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  useEffect(() => {
    api<{ slug: string; name: string }[]>("/api/cities")
      .then((rows) => setCityOptions(rows.map((c) => ({ value: c.slug, label: c.name }))))
      .catch(() => setError("Could not load the list of cities."))
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      const body = { bio, bio_lang: "fr", languages, city_slugs: cities, hourly_rate_tourist: touristPrice, hourly_rate_local: localPrice }
      if (guide) {
        const { guide: saved } = await api<{ guide: MyGuide }>("/api/guides/me", { method: "PATCH", body })
        setSuccess("Guide profile updated.")
        onSaved(saved)
      } else {
        await api("/api/guides", { body })
        const { guide: saved } = await api<{ guide: MyGuide }>("/api/guides/me")
        setSuccess("Application sent. An administrator will review it shortly.")
        onSaved(saved)
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {guide && guide.status !== "active" && (
        <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          {guide.status === "pending"
            ? "Your application is waiting for review. You will appear in guide listings once it is approved."
            : "Your guide profile is suspended. Contact us for details."}
        </div>
      )}

      <div>
        <Label htmlFor="bio">About you</Label>
        <Textarea id="bio" value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1 min-h-32"
          placeholder="Your experience, what you love to show visitors… (at least 20 characters)" required minLength={20} maxLength={2000} />
      </div>

      <div>
        <Label>Languages</Label>
        <MultiSelect options={LANGUAGES} selected={languages} onChange={setLanguages} placeholder="Languages you speak…" className="mt-1" />
      </div>

      <div>
        <Label>Cities</Label>
        <MultiSelect options={cityOptions} selected={cities} onChange={setCities} placeholder="Cities where you guide…" className="mt-1" />
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div>
          <Label htmlFor="touristPrice">Price for visitors (DT/hour)</Label>
          <Input id="touristPrice" type="number" min={0} step="0.5" value={touristPrice}
            onChange={(e) => setTouristPrice(Number(e.target.value))} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="localPrice">Price for locals (DT/hour)</Label>
          <Input id="localPrice" type="number" min={0} step="0.5" value={localPrice}
            onChange={(e) => setLocalPrice(Number(e.target.value))} className="mt-1" />
        </div>
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</div>}
      {success && <div className="rounded-md bg-green-50 p-3 text-sm text-green-700">{success}</div>}

      <div className="flex justify-end">
        <Button type="submit" disabled={saving || languages.length === 0 || cities.length === 0}>
          {saving ? "Saving…" : guide ? "Update guide profile" : "Apply as a guide"}
        </Button>
      </div>
    </form>
  )
}
