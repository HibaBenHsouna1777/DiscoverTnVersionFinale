import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CityGrid, PageHeader, PlaceGrid } from "@/components/content/cards"
import { searchCities, searchPlaces, SITE_LANG } from "@/lib/content"

export const dynamic = "force-dynamic"

// Hybrid search: full text + fuzzy name matching (and vector similarity once embeddings exist).
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; city?: string }> }) {
  const { q: raw, city } = await searchParams
  const q = (raw ?? "").trim().slice(0, 200)
  const [cities, places] = q.length >= 2
    ? await Promise.all([searchCities(SITE_LANG, q), searchPlaces(SITE_LANG, q, { city: city || null })])
    : [[], []]

  return (
    <div className="container mx-auto space-y-10 px-4 pb-12 pt-24">
      <PageHeader title="Search" subtitle={q ? `Results for “${q}”` : "Find cities, sites, restaurants and things to do."} />
      <form method="get" className="flex max-w-xl gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Carthage, couscous, beach…" className="pl-9" autoFocus />
        </div>
        {city && <input type="hidden" name="city" value={city} />}
        <Button type="submit">Search</Button>
      </form>
      {q.length >= 2 && (
        <>
          {cities.length > 0 && (
            <section><h2 className="mb-4 text-2xl font-semibold">Cities</h2><CityGrid cities={cities} /></section>
          )}
          <section>
            <h2 className="mb-4 text-2xl font-semibold">Places</h2>
            <PlaceGrid places={places} empty={cities.length ? "No places match yet." : "Nothing found. Try another word."} />
          </section>
        </>
      )}
    </div>
  )
}
