import { CityGrid, PageHeader } from "@/components/content/cards"
import { listCities, listRegions, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function CitiesPage() {
  const [cities, regions] = await Promise.all([listCities(SITE_LANG), listRegions(SITE_LANG)])
  return (
    <div className="container mx-auto space-y-10 px-4 pb-12 pt-24">
      <PageHeader title="Explore Tunisian Cities"
        subtitle="From coastal towns to desert oases, Roman ruins to living medinas." />
      {regions.map((r) => {
        const list = cities.filter((c) => c.region_slug === r.slug)
        return list.length ? (
          <section key={r.slug}>
            <h2 className="mb-4 text-2xl font-semibold">{r.name}</h2>
            <CityGrid cities={list} />
          </section>
        ) : null
      })}
    </div>
  )
}
