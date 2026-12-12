import { notFound, permanentRedirect } from "next/navigation"
import { resolvePlaceId } from "@/lib/content"

// Old restaurants URLs (current or legacy ids) now live at /places/[id].
export default async function LegacyRestaurantsPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await resolvePlaceId((await params).id, "restaurants")
  if (!id) notFound()
  permanentRedirect(`/places/${id}`)
}
