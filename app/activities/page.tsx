import { PlaceListing, type ListingParams } from "@/components/content/place-listing"

export const revalidate = 300

export default async function Page({ searchParams }: { searchParams: Promise<ListingParams> }) {
  return <PlaceListing group="activities" title="Activities" subtitle="Things to do: tours, markets, nightlife and more." searchParams={await searchParams} />
}
