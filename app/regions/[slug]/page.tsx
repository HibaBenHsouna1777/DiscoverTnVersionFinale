import Link from "next/link"
import { notFound } from "next/navigation"
import { CityGrid, PageHeader, PlaceGrid } from "@/components/content/cards"
import { CATEGORY_GROUPS, getRegion, listCities, listGovernorates, listPlaces, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function RegionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const region = await getRegion(SITE_LANG, slug)
  if (!region) notFound()
  const [governorates, cities, places] = await Promise.all([
    listGovernorates(SITE_LANG, slug),
    listCities(SITE_LANG, { region: slug }),
    listPlaces(SITE_LANG, { region: slug, categories: CATEGORY_GROUPS.attractions, limit: 6 }),
  ])

  return (
    <div className="container mx-auto space-y-12 px-4 pb-12 pt-24">
      <div>
        <PageHeader title={region.name} subtitle={region.description} crumbs={[{ href: "/regions", label: "Regions" }]} />
        <div className="flex flex-wrap gap-2">
          {governorates.map((g) => (
            <Link key={g.slug} href={`/governorates/${g.slug}`} className="rounded-full border px-3 py-1 text-sm hover:bg-muted">{g.name}</Link>
          ))}
        </div>
      </div>
      <section>
        <h2 className="mb-4 text-2xl font-semibold">Cities</h2>
        <CityGrid cities={cities} />
      </section>
      {places.length > 0 && (
        <section>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-2xl font-semibold">Top attractions</h2>
            <Link href={`/attractions?region=${slug}`} className="text-sm text-primary hover:underline">See all</Link>
          </div>
          <PlaceGrid places={places} />
        </section>
      )}
    </div>
  )
}
