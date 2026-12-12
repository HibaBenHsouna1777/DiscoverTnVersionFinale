import { z } from "zod"
import { t } from "@/lib/db/i18n"

export const CATEGORIES = [
  "attraction", "archaeological_site", "museum", "religious_site", "beach", "nature",
  "restaurant", "cafe", "hotel", "activity", "shopping", "nightlife", "other",
] as const

/** Columns returned for a place, in one language ($1). Expects aliases p (place) and c (city). */
export const PLACE_COLUMNS = `
  p.id, p.slug::text, p.category, p.subcategory,
  ${t("p.name")} as name, ${t("p.description")} as description,
  extensions.st_y(p.location::extensions.geometry) as lat,
  extensions.st_x(p.location::extensions.geometry) as lng,
  p.address, p.phone, p.website, p.opening_hours, p.price_level, p.avg_price_tnd, p.tags,
  p.rating_avg, p.rating_count, p.status, p.created_by, p.created_at, p.updated_at,
  c.slug::text as city_slug, ${t("c.name")} as city_name,
  (select m.url from app.media m where m.place_id = p.id and m.kind = 'image'
    order by m.sort_order, m.created_at limit 1) as image_url`

const lang = z.enum(["ar", "fr", "en"])
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable()

export const placeInput = z.object({
  city_slug: z.string().min(1).max(80),
  category: z.enum(CATEGORIES),
  subcategory: optionalText(80),
  name: z.string().trim().min(2).max(200),
  description: optionalText(10000),
  lang: lang.default("fr"),
  lat: z.number().min(30).max(38).optional().nullable(),    // Tunisia's bounding box, roughly
  lng: z.number().min(7).max(12).optional().nullable(),
  address: optionalText(300),
  phone: optionalText(40),
  website: z.string().url().max(300).optional().nullable(),
  opening_hours: z.record(z.array(z.tuple([z.string(), z.string()]))).optional().nullable(),
  price_level: z.number().int().min(1).max(4).optional().nullable(),
  avg_price_tnd: z.number().min(0).max(100000).optional().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  status: z.enum(["draft", "in_review", "published", "archived"]).optional(),
})
export type PlaceInput = z.infer<typeof placeInput>

/** URL-safe slug with a short random suffix, so two places may share a name. */
export function slugify(name: string) {
  const base = name
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return `${base || "place"}-${Math.random().toString(36).slice(2, 7)}`
}

export const CATEGORY_LABELS: Record<string, string> = {
  attraction: "Attraction", archaeological_site: "Archaeological site", museum: "Museum",
  religious_site: "Religious site", beach: "Beach", nature: "Nature", restaurant: "Restaurant",
  cafe: "Café", hotel: "Hotel", activity: "Activity", shopping: "Shopping", nightlife: "Nightlife", other: "Other",
}
