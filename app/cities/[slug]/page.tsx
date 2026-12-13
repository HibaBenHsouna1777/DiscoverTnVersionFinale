import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import type { Metadata } from "next"
import { MapPin } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader, PlaceGrid } from "@/components/content/cards"
import ReviewsSection from "@/components/reviews-section"
import { Sources, photoCredit } from "@/components/content/attribution"
import { CATEGORY_GROUPS, getCity, listPlaces, SITE_LANG } from "@/lib/content"
import { listGuides } from "@/lib/guides"

export const revalidate = 300

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const city = await getCity(SITE_LANG, (await params).slug)
  return city ? { title: `${city.name} | DiscoverTn`, description: city.description ?? undefined } : {}
}

const TABS = [
  ["attractions", "Attractions"], ["restaurants", "Food & drink"], ["activities", "Activities"], ["hotels", "Stay"],
] as const

export default async function CityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const city = await getCity(SITE_LANG, slug)
  if (!city) {
    // Old links used both "chebba" and "chebba-city": try the other form before giving up.
    const other = slug.endsWith("-city") ? slug.slice(0, -5) : `${slug}-city`
    if (await getCity(SITE_LANG, other)) permanentRedirect(`/cities/${other}`)
    notFound()
  }

  const [places, guides] = await Promise.all([
    listPlaces(SITE_LANG, { city: slug, limit: 200 }),
    listGuides(SITE_LANG, slug),
  ])
  const inGroup = (g: keyof typeof CATEGORY_GROUPS) => places.filter((p) => (CATEGORY_GROUPS[g] as readonly string[]).includes(p.category))
  const tabs = TABS.map(([g, label]) => ({ g, label, list: inGroup(g) }))
  const first = tabs.find((t) => t.list.length)?.g ?? "attractions"

  return (
    <div className="container mx-auto space-y-12 px-4 pb-12 pt-24">
      <div>
        <PageHeader title={city.name} subtitle={city.description}
          crumbs={[
            ...(city.region_slug ? [{ href: `/regions/${city.region_slug}`, label: city.region_name! }] : []),
            ...(city.governorate_slug ? [{ href: `/governorates/${city.governorate_slug}`, label: city.governorate_name! }] : []),
          ]} />
        {city.image_url && (
          <figure className="mb-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={city.image_url} alt={city.name} className="aspect-[21/9] w-full rounded-xl object-cover" />
            {city.image_credit && (
              <figcaption className="mt-1 text-right text-xs text-muted-foreground">Photo: {photoCredit(city.image_credit)}, via Wikimedia Commons</figcaption>
            )}
          </figure>
        )}
        <div className="flex flex-wrap gap-3">
          {city.lat !== null && (
            <Button asChild variant="outline">
              <a href={`https://www.openstreetmap.org/?mlat=${city.lat}&mlon=${city.lng}#map=13/${city.lat}/${city.lng}`} target="_blank" rel="noreferrer">
                <MapPin className="mr-2 h-4 w-4" />Map
              </a>
            </Button>
          )}
          <Button asChild><Link href={`/book-guide?city=${slug}`}>Find a guide in {city.name}</Link></Button>
        </div>
        {city.sources.length > 0 && <div className="mt-6"><Sources sources={city.sources} /></div>}
      </div>

      <section>
        <h2 className="mb-4 text-2xl font-semibold">What to see and do</h2>
        <Tabs defaultValue={first}>
          <TabsList>
            {tabs.map((t) => <TabsTrigger key={t.g} value={t.g}>{t.label} ({t.list.length})</TabsTrigger>)}
          </TabsList>
          {tabs.map((t) => (
            <TabsContent key={t.g} value={t.g} className="pt-4">
              <PlaceGrid places={t.list} showCity={false} empty={`No ${t.label.toLowerCase()} listed in ${city.name} yet.`} />
            </TabsContent>
          ))}
        </Tabs>
        <p className="mt-4 text-sm text-muted-foreground">
          Know a place we are missing? <Link href="/contribute" className="text-primary hover:underline">Share it</Link>.
        </p>
        {places.length > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            Place data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="hover:underline">OpenStreetMap contributors</a> (ODbL), Wikidata and Wikipedia.
          </p>
        )}
      </section>

      {guides.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl font-semibold">Local guides</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {guides.slice(0, 6).map((g) => (
              <Link key={g.id} href={`/book-guide/${g.id}?city=${slug}`} className="rounded-lg border bg-white p-4 hover:shadow">
                <p className="font-medium">{g.name}</p>
                <p className="text-sm text-muted-foreground">{g.languages.join(", ")} · {g.hourly_rate_tourist} DT/hour</p>
                {g.bio && <p className="mt-2 line-clamp-2 text-sm">{g.bio}</p>}
              </Link>
            ))}
          </div>
        </section>
      )}

      <ReviewsSection target={{ city_slug: slug }} name={city.name} />
    </div>
  )
}
