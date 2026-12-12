import { z } from "zod"
import { asAnon } from "@/lib/db"
import { t } from "@/lib/db/i18n"

/** Active guides, optionally only those working in one city. Contact details are never public. */
export async function listGuides(lang: string, citySlug: string | null) {
  return asAnon(async (db) => {
    const { rows } = await db.query(
      `select g.id, g.display_name as name, g.avatar_url as photo_url,
              ${t("g.bio")} as bio, g.languages, '{}'::text[] as specialties,
              g.hourly_rate_tourist, g.hourly_rate_local, g.currency,
              g.rating_avg, g.rating_count, g.city_slugs
         from app.guide_cards g
        where $2::text is null or $2 = any (g.city_slugs)
        order by g.rating_avg desc nulls last, g.rating_count desc, g.display_name`,
      [lang, citySlug],
    )
    return rows
  })
}

export const guideInput = z.object({
  bio: z.string().trim().min(20).max(2000),
  bio_lang: z.enum(["ar", "fr", "en"]).default("fr"),
  languages: z.array(z.string().trim().min(2).max(30)).min(1).max(10),
  hourly_rate_tourist: z.number().min(0).max(10000),
  hourly_rate_local: z.number().min(0).max(10000),
  city_slugs: z.array(z.string().min(1).max(80)).min(1).max(20),
})
