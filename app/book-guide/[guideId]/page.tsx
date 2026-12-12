import { notFound } from "next/navigation"
import { z } from "zod"
import { asAnon } from "@/lib/db"
import { t } from "@/lib/db/i18n"
import GuideBookingForm, { type BookableGuide } from "@/components/guide-booking-form"

export const dynamic = "force-dynamic"

export default async function GuideBookingPage({ params, searchParams }: {
  params: Promise<{ guideId: string }>
  searchParams: Promise<{ city?: string; place?: string }>
}) {
  const { guideId } = await params
  const { city, place } = await searchParams
  if (!z.string().uuid().safeParse(guideId).success) notFound()

  // Only active guides are bookable; app.guide_cards lists exactly those.
  const guide = await asAnon(async (db) => {
    const { rows } = await db.query(
      `select g.id, g.display_name as name, g.avatar_url as photo_url, ${t("g.bio")} as bio, g.languages,
              g.hourly_rate_tourist::float8, g.hourly_rate_local::float8, g.currency,
              g.rating_avg::float8, g.rating_count,
              coalesce((select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', ${t("c.name")}) order by c.slug)
                          from app.cities c where c.slug = any (g.city_slugs)), '[]') as cities
         from app.guide_cards g where g.id = $2`,
      ["fr", guideId],
    )
    return rows[0] as BookableGuide | undefined
  })
  if (!guide) notFound()

  return (
    <div className="container mx-auto py-12">
      <h1 className="mb-8 text-center text-3xl font-bold">Book Your Guide</h1>
      <GuideBookingForm guide={guide} citySlug={city} placeId={place} />
    </div>
  )
}
