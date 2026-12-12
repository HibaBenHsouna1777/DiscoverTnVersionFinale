"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api-client"
import { uploadImage } from "@/lib/uploads/client"

export type PlaceStatus = "draft" | "in_review" | "published" | "archived"
export type Place = {
  id: string
  slug: string
  category: string
  name: string
  description: string | null
  lat: number | null
  lng: number | null
  address: string | null
  phone: string | null
  website: string | null
  avg_price_tnd: string | null
  tags: string[]
  status: PlaceStatus
  city_slug: string
  city_name: string
  image_url: string | null
  rating_avg: string | null
  rating_count: number
  created_at: string
  media?: { id: string; url: string; kind: string }[]
}

export const CATEGORY_LABELS: Record<string, string> = {
  attraction: "Attraction", archaeological_site: "Archaeological site", museum: "Museum",
  religious_site: "Religious site", beach: "Beach", nature: "Nature", restaurant: "Restaurant",
  cafe: "Café", hotel: "Hotel", activity: "Activity", shopping: "Shopping", nightlife: "Nightlife", other: "Other",
}

export const STATUS_LABELS: Record<PlaceStatus, string> = {
  draft: "Draft", in_review: "Waiting for review", published: "Published", archived: "Archived",
}

const selectClass = "mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v))

/**
 * Create or edit a place. Contributors save drafts or send them for review;
 * admins (`admin`) choose any status. Photos are uploaded to storage and
 * attached once the place exists.
 */
export function PlaceForm({ place, admin = false, onSaved }: {
  place?: Place | null
  admin?: boolean
  onSaved: (p: Place) => void
}) {
  const [cities, setCities] = useState<{ slug: string; name: string }[]>([])
  const [f, setF] = useState({
    city_slug: place?.city_slug ?? "",
    category: place?.category ?? "attraction",
    name: place?.name ?? "",
    description: place?.description ?? "",
    address: place?.address ?? "",
    phone: place?.phone ?? "",
    website: place?.website ?? "",
    lat: place?.lat?.toString() ?? "",
    lng: place?.lng?.toString() ?? "",
    avg_price_tnd: place?.avg_price_tnd ?? "",
    tags: (place?.tags ?? []).join(", "),
    status: (place?.status ?? (admin ? "published" : "draft")) as PlaceStatus,
  })
  const [media, setMedia] = useState(place?.media ?? [])
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ slug: string; name: string }[]>("/api/cities").then(setCities).catch(() => setError("Could not load cities."))
  }, [])

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }))

  const save = async (status: PlaceStatus) => {
    setSaving(true)
    setError(null)
    try {
      const body = {
        category: f.category,
        name: f.name.trim(),
        description: f.description.trim() || null,
        address: f.address.trim() || null,
        phone: f.phone.trim() || null,
        website: f.website.trim() || null,
        lat: numOrNull(f.lat),
        lng: numOrNull(f.lng),
        avg_price_tnd: numOrNull(f.avg_price_tnd),
        tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
        lang: "fr",
      }
      // Photos are attached while the place is still editable by its author, then the status changes.
      const saved = place
        ? (await api<{ place: Place }>(`/api/places/${place.id}`, { method: "PATCH", body })).place
        : (await api<{ place: Place }>("/api/places", { body: { ...body, city_slug: f.city_slug, status: admin ? status : "draft" } })).place

      for (const [i, file] of files.entries()) {
        setProgress(`Uploading photo ${i + 1} of ${files.length}…`)
        const url = await uploadImage(file)
        await api(`/api/places/${saved.id}/media`, { body: { url, sort_order: media.length + i } })
      }
      setProgress(null)
      setFiles([])

      const final = saved.status === status ? saved
        : (await api<{ place: Place }>(`/api/places/${saved.id}`, { method: "PATCH", body: { status } })).place
      const fresh = (await api<{ place: Place }>(`/api/places/${final.id}`)).place
      setMedia(fresh.media ?? [])
      onSaved(fresh)
    } catch (err) {
      setProgress(null)
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Could not save.")
    } finally {
      setSaving(false)
    }
  }

  const removePhoto = async (id: string) => {
    if (!place) return
    try {
      await api(`/api/places/${place.id}/media?media_id=${id}`, { method: "DELETE" })
      setMedia((m) => m.filter((x) => x.id !== id))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove the photo.")
    }
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void save(admin ? f.status : "in_review")
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <Label htmlFor="city">City</Label>
          <select id="city" className={selectClass} value={f.city_slug} onChange={set("city_slug")} required disabled={!!place}>
            <option value="" disabled>Choose a city…</option>
            {cities.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="category">Category</Label>
          <select id="category" className={selectClass} value={f.category} onChange={set("category")}>
            {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>

      <div>
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={f.name} onChange={set("name")} required minLength={2} maxLength={200} className="mt-1" />
      </div>
      <div>
        <Label htmlFor="description">Description</Label>
        <Textarea id="description" value={f.description} onChange={set("description")} maxLength={10000} className="mt-1 min-h-28" />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="md:col-span-3">
          <Label htmlFor="address">Address</Label>
          <Input id="address" value={f.address} onChange={set("address")} maxLength={300} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="phone">Phone</Label>
          <Input id="phone" value={f.phone} onChange={set("phone")} maxLength={40} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="website">Website</Label>
          <Input id="website" type="url" value={f.website} onChange={set("website")} placeholder="https://…" className="mt-1" />
        </div>
        <div>
          <Label htmlFor="price">Average price (DT)</Label>
          <Input id="price" type="number" min={0} step="0.5" value={f.avg_price_tnd} onChange={set("avg_price_tnd")} className="mt-1" />
        </div>
        <div>
          <Label htmlFor="lat">Latitude</Label>
          <Input id="lat" type="number" step="any" min={30} max={38} value={f.lat} onChange={set("lat")} placeholder="36.8065" className="mt-1" />
        </div>
        <div>
          <Label htmlFor="lng">Longitude</Label>
          <Input id="lng" type="number" step="any" min={7} max={12} value={f.lng} onChange={set("lng")} placeholder="10.1815" className="mt-1" />
        </div>
        <div>
          <Label htmlFor="tags">Tags</Label>
          <Input id="tags" value={f.tags} onChange={set("tags")} placeholder="sea view, family" className="mt-1" />
        </div>
      </div>

      <div>
        <Label htmlFor="photos">Photos</Label>
        {media.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-3">
            {media.map((m) => (
              <div key={m.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m.url} alt="" className="h-20 w-28 rounded object-cover" />
                <button type="button" onClick={() => removePhoto(m.id)}
                  className="absolute right-1 top-1 rounded bg-white/90 px-1 text-xs text-red-600">Remove</button>
              </div>
            ))}
          </div>
        )}
        <Input id="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="mt-2"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG or WebP, up to 8 MB each.</p>
      </div>

      {admin && (
        <div>
          <Label htmlFor="status">Status</Label>
          <select id="status" className={selectClass} value={f.status} onChange={set("status")}>
            {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      )}

      {progress && <p className="text-sm text-muted-foreground">{progress}</p>}
      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</div>}

      <div className="flex justify-end gap-3">
        {admin ? (
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        ) : (
          <>
            <Button type="button" variant="outline" disabled={saving} onClick={() => save("draft")}>Save draft</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Send for review"}</Button>
          </>
        )}
      </div>
    </form>
  )
}
