import { PlaceListing, type ListingParams } from "@/components/content/place-listing"

export const revalidate = 300

export default async function Page({ searchParams }: { searchParams: Promise<ListingParams> }) {
  return <PlaceListing group="restaurants" title="Restaurants & cafés" subtitle="Where to eat and drink, recommended by locals." searchParams={await searchParams} />
}
