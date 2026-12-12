import { notFound, permanentRedirect } from "next/navigation"
import { resolvePlaceId } from "@/lib/content"

// Old activities URLs (current or legacy ids) now live at /places/[id].
export default async function LegacyActivitiesPage({ params }: { params: Promise<{ id: string }> }) {
  const id = await resolvePlaceId((await params).id, "activities")
  if (!id) notFound()
  permanentRedirect(`/places/${id}`)
}
