import { notFound, permanentRedirect } from "next/navigation"
import { resolvePlaceId } from "@/lib/content"

// Old attractions URLs (current or legacy ids) now live at /places/[id].
export default async function LegacyAttractionsPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await resolvePlaceId((await params).id, "attractions")
  if (!id) notFound()
  permanentRedirect(`/places/${id}`)
}
