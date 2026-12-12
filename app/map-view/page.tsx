import { CityMap } from "@/components/city-map"
import { CITY_COORDINATES } from "@/lib/city-coordinates"
import { cities } from "@/lib/region-data"

const markers = cities.flatMap((city) => {
  const coordinates = CITY_COORDINATES[city.slug]
  if (!coordinates) return []

  const position: [number, number] = [coordinates.latitude, coordinates.longitude]
  return [{ position, title: city.name }]
})

export default function MapPage() {
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <h1 className="mb-8 text-3xl font-bold">Map of Tunisia</h1>
      <div className="relative isolate">
        <CityMap center={[34, 9.5]} zoom={6} markers={markers} />
      </div>
    </div>
  )
}
