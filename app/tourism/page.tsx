import RegionsShowcase from "@/components/regions-showcase"
import { CityGrid } from "@/components/content/cards"
import { listCities, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function TourismPage() {
  const cities = (await listCities(SITE_LANG)).slice(0, 12)
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-gradient-to-r from-blue-600 to-purple-600 py-20 text-white">
        <div className="container mx-auto px-4 text-center">
          <h1 className="mb-4 text-4xl font-bold md:text-5xl">Explore Tunisia</h1>
          <p className="mx-auto max-w-3xl text-xl md:text-2xl">Regions, cities and the places locals love.</p>
        </div>
      </div>
      <div className="container mx-auto space-y-12 px-4 py-12">
        <RegionsShowcase />
        <section>
          <h2 className="mb-6 text-2xl font-semibold">Popular cities</h2>
          <CityGrid cities={cities} />
        </section>
      </div>
    </div>
  )
}
