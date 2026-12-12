import { PlaceListing, type ListingParams } from "@/components/content/place-listing"

export const revalidate = 300

export default async function Page({ searchParams }: { searchParams: Promise<ListingParams> }) {
  return <PlaceListing group="attractions" title="Attractions" subtitle="Historic sites, museums, beaches and natural wonders across Tunisia." searchParams={await searchParams} />
}
