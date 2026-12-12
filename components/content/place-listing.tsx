import { PageHeader, PlaceGrid } from "@/components/content/cards"
import { Button } from "@/components/ui/button"
import { CATEGORY_GROUPS, listCities, listPlaces, listRegions, SITE_LANG, type CategoryGroup } from "@/lib/content"
import { CATEGORY_LABELS } from "@/lib/places"

const selectClass = "rounded-md border border-input bg-background px-3 py-2 text-sm"

export type ListingParams = { city?: string; region?: string; category?: string }

/** Server-rendered listing of one category group, filtered by query string (works without JavaScript). */
export async function PlaceListing({ group, title, subtitle, searchParams }: {
  group: CategoryGroup; title: string; subtitle: string; searchParams: ListingParams
}) {
  const categories: readonly string[] = CATEGORY_GROUPS[group]
  const category = searchParams.category && categories.includes(searchParams.category) ? searchParams.category : null
  const [places, regions, cities] = await Promise.all([
    listPlaces(SITE_LANG, { city: searchParams.city || null, region: searchParams.region || null, categories: category ? [category] : categories, limit: 120 }),
    listRegions(SITE_LANG),
    listCities(SITE_LANG, { region: searchParams.region || null }),
  ])

  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <PageHeader title={title} subtitle={subtitle} />
      <form className="mb-8 flex flex-wrap gap-3" method="get">
        <select name="region" defaultValue={searchParams.region ?? ""} className={selectClass}>
          <option value="">All regions</option>
          {regions.map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}
        </select>
        <select name="city" defaultValue={searchParams.city ?? ""} className={selectClass}>
          <option value="">All cities</option>
          {cities.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        {categories.length > 1 && (
          <select name="category" defaultValue={category ?? ""} className={selectClass}>
            <option value="">All kinds</option>
            {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </select>
        )}
        <Button type="submit">Filter</Button>
      </form>
      <PlaceGrid places={places} empty="Nothing matches these filters yet." />
    </div>
  )
}
