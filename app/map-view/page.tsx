import { CityMap } from "@/components/city-map"
import { PageHeader } from "@/components/content/cards"
import { listCities, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function MapPage() {
  const cities = await listCities(SITE_LANG)
  const markers = cities
    .filter((c) => c.lat !== null && c.lng !== null)
    .map((c) => ({ position: [c.lat!, c.lng!] as [number, number], title: c.name }))
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <PageHeader title="Map of Tunisia" subtitle={`${markers.length} cities on the map.`} />
      <div className="relative isolate">
        <CityMap center={[34, 9.5]} zoom={6} markers={markers} />
      </div>
    </div>
  )
}
