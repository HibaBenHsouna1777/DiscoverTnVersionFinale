import Link from "next/link"
import { MapPin, StarIcon } from "lucide-react"
import { CATEGORY_LABELS } from "@/lib/places"
import type { CitySummary, PlaceSummary } from "@/lib/content"

const placeholder = (q: string) => `/placeholder.svg?height=400&width=600&query=${encodeURIComponent(q)}`

/** A published place in a grid. Server-safe (no hooks). */
export function PlaceCard({ place, showCity = true }: { place: PlaceSummary; showCity?: boolean }) {
  return (
    <Link href={`/places/${place.id}`} className="group overflow-hidden rounded-lg border bg-white transition-shadow hover:shadow-md">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={place.image_url ?? placeholder(place.name)} alt="" loading="lazy" className="aspect-[3/2] w-full object-cover" />
      <div className="space-y-1 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{CATEGORY_LABELS[place.category] ?? place.category}</p>
        <h3 className="font-semibold leading-snug group-hover:underline">{place.name}</h3>
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          {showCity ? <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{place.city_name}</span> : <span />}
          {place.rating_avg !== null && (
            <span className="flex items-center gap-1"><StarIcon className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />{Number(place.rating_avg).toFixed(1)}</span>
          )}
        </div>
      </div>
    </Link>
  )
}

export function CityCard({ city }: { city: CitySummary }) {
  return (
    <Link href={`/cities/${city.slug}`} className="group overflow-hidden rounded-lg border bg-white transition-shadow hover:shadow-md">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={city.image_url ?? placeholder(`${city.name} Tunisia`)} alt="" loading="lazy" className="aspect-[3/2] w-full object-cover" />
      <div className="space-y-1 p-4">
        <h3 className="font-semibold group-hover:underline">{city.name}</h3>
        {city.description && <p className="line-clamp-2 text-sm text-muted-foreground">{city.description}</p>}
        <p className="text-xs text-muted-foreground">
          {[city.governorate_name, city.place_count ? `${city.place_count} places` : null].filter(Boolean).join(" · ")}
        </p>
      </div>
    </Link>
  )
}

export function PlaceGrid({ places, showCity, empty = "Nothing here yet." }: { places: PlaceSummary[]; showCity?: boolean; empty?: string }) {
  if (places.length === 0) return <p className="py-8 text-center text-muted-foreground">{empty}</p>
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {places.map((p) => <PlaceCard key={p.id} place={p} showCity={showCity} />)}
    </div>
  )
}

export function CityGrid({ cities }: { cities: CitySummary[] }) {
  if (cities.length === 0) return <p className="py-8 text-center text-muted-foreground">No cities yet.</p>
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {cities.map((c) => <CityCard key={c.slug} city={c} />)}
    </div>
  )
}

export function PageHeader({ title, subtitle, crumbs }: { title: string; subtitle?: string | null; crumbs?: { href: string; label: string }[] }) {
  return (
    <div className="mb-8 space-y-2">
      {crumbs && crumbs.length > 0 && (
        <nav className="text-sm text-muted-foreground">
          {crumbs.map((c, i) => (
            <span key={c.href}>{i > 0 && " / "}<Link href={c.href} className="hover:underline">{c.label}</Link></span>
          ))}
        </nav>
      )}
      <h1 className="text-3xl font-bold md:text-4xl">{title}</h1>
      {subtitle && <p className="max-w-3xl text-lg text-muted-foreground">{subtitle}</p>}
    </div>
  )
}
