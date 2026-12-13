import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { Globe, MapPin, Phone, StarIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageHeader, PlaceGrid } from "@/components/content/cards"
import ReviewsSection from "@/components/reviews-section"
import { Sources } from "@/components/content/attribution"
import { getPlace, listPlaces, SITE_LANG } from "@/lib/content"
import { CATEGORY_LABELS } from "@/lib/places"

export const revalidate = 300

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const load = async (id: string) => (UUID.test(id) ? getPlace(SITE_LANG, id) : null)

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const place = await load((await params).id)
  return place ? { title: `${place.name}, ${place.city_name} | DiscoverTn`, description: place.description?.slice(0, 160) } : {}
}

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

export default async function PlacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const place = await load(id)
  if (!place) notFound()

  const nearby = (await listPlaces(SITE_LANG, { city: place.city_slug, limit: 7 })).filter((p) => p.id !== place.id).slice(0, 6)
  const photos = place.media.filter((m) => m.kind === "image")

  return (
    <div className="container mx-auto space-y-10 px-4 pb-12 pt-24">
      <PageHeader title={place.name}
        crumbs={[{ href: "/cities", label: "Cities" }, { href: `/cities/${place.city_slug}`, label: place.city_name }]} />

      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="secondary">{CATEGORY_LABELS[place.category] ?? place.category}</Badge>
        {place.rating_avg !== null && (
          <span className="flex items-center gap-1 text-sm">
            <StarIcon className="h-4 w-4 fill-yellow-400 text-yellow-400" />{Number(place.rating_avg).toFixed(1)} ({place.rating_count} reviews)
          </span>
        )}
        {place.tags.map((t) => <Badge key={t} variant="outline">{t}</Badge>)}
      </div>

      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {photos.slice(0, 6).map((m, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={m.id} src={m.url} alt={m.caption ?? place.name} className={`w-full rounded-lg object-cover ${i === 0 ? "col-span-2 row-span-2 aspect-[4/3]" : "aspect-[4/3]"}`} />
          ))}
        </div>
      )}

      <div className="grid gap-10 md:grid-cols-3">
        <div className="space-y-4 md:col-span-2">
          {place.description ? <p className="whitespace-pre-line text-lg leading-relaxed">{place.description}</p>
            : <p className="text-muted-foreground">No description yet.</p>}
          <Sources sources={place.sources} photos={photos.slice(0, 6)} />
        </div>
        <aside className="space-y-4 rounded-lg border bg-white p-5 text-sm">
          {place.address && <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0" />{place.address}</p>}
          {place.phone && <p className="flex gap-2"><Phone className="h-4 w-4 shrink-0" /><a href={`tel:${place.phone}`}>{place.phone}</a></p>}
          {place.website && <p className="flex gap-2"><Globe className="h-4 w-4 shrink-0" /><a href={place.website} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{place.website.replace(/^https?:\/\//, "")}</a></p>}
          {place.avg_price_tnd && <p>Average price: {place.avg_price_tnd} DT</p>}
          {place.opening_hours && (
            <div>
              <p className="mb-1 font-medium">Opening hours</p>
              {DAYS.filter((d) => place.opening_hours?.[d]).map((d) => (
                <p key={d} className="flex justify-between capitalize"><span>{d}</span><span>{place.opening_hours![d].map(([a, b]) => `${a}–${b}`).join(", ")}</span></p>
              ))}
            </div>
          )}
          {place.lat !== null && (
            <Button asChild variant="outline" className="w-full">
              <a href={`https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lng}#map=17/${place.lat}/${place.lng}`} target="_blank" rel="noreferrer">Open in map</a>
            </Button>
          )}
          <Button asChild className="w-full"><Link href={`/book-guide?city=${place.city_slug}&place=${place.id}`}>Visit with a guide</Link></Button>
        </aside>
      </div>

      <ReviewsSection target={{ place_id: place.id }} name={place.name} />

      {nearby.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl font-semibold">More in {place.city_name}</h2>
          <PlaceGrid places={nearby} showCity={false} />
        </section>
      )}
    </div>
  )
}
