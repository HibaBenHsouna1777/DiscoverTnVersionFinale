// Server only: uses the database pool.
import { cache } from "react"
import { asAnon } from "@/lib/db"
import { t, type Lang } from "@/lib/db/i18n"
import { PLACE_COLUMNS } from "@/lib/places"

// Read-side data for public pages. Everything runs as the anonymous role, so
// row-level security guarantees only published content is shown.

export type RegionSummary = { slug: string; name: string; description: string | null; governorate_count: number; city_count: number; place_count: number }
export type GovernorateSummary = { slug: string; name: string; region_slug: string; region_name: string; city_count: number }
export type CitySummary = {
  slug: string; name: string; description: string | null; image_url: string | null
  governorate_slug: string | null; governorate_name: string | null; region_slug: string | null; region_name: string | null
  lat: number | null; lng: number | null; place_count: number
}
export type PlaceSummary = {
  id: string; slug: string; category: string; subcategory: string | null; name: string; description: string | null
  lat: number | null; lng: number | null; address: string | null; phone: string | null; website: string | null
  opening_hours: Record<string, [string, string][]> | null; price_level: number | null; avg_price_tnd: string | null
  tags: string[]; rating_avg: string | null; rating_count: number; city_slug: string; city_name: string; image_url: string | null
}
export type PlaceDetail = PlaceSummary & { media: { id: string; url: string; kind: string; caption: string | null }[] }

/** Category groups behind the /attractions, /restaurants and /activities listings. */
export const CATEGORY_GROUPS = {
  attractions: ["attraction", "archaeological_site", "museum", "religious_site", "beach", "nature"],
  restaurants: ["restaurant", "cafe"],
  activities: ["activity", "shopping", "nightlife"],
  hotels: ["hotel"],
} as const
export type CategoryGroup = keyof typeof CATEGORY_GROUPS

const CITY_COLUMNS = `
  c.slug::text, ${t("c.name")} as name, ${t("c.description")} as description, c.hero_image_url as image_url,
  g.slug::text as governorate_slug, ${t("g.name")} as governorate_name,
  r.slug::text as region_slug, ${t("r.name")} as region_name,
  extensions.st_y(c.center::extensions.geometry) as lat, extensions.st_x(c.center::extensions.geometry) as lng,
  (select count(*)::int from app.places p where p.city_id = c.id and p.status = 'published' and p.deleted_at is null) as place_count`
const CITY_FROM = `app.cities c
  left join app.governorates g on g.id = c.governorate_id
  left join app.regions r on r.id = g.region_id`

const query = <T>(sql: string, params: unknown[]) => asAnon(async (db) => (await db.query(sql, params)).rows as T[])

export const listRegions = cache((lang: Lang) => query<RegionSummary>(
  `select r.slug::text, ${t("r.name")} as name, ${t("r.description")} as description,
          (select count(*)::int from app.governorates g where g.region_id = r.id) as governorate_count,
          (select count(*)::int from app.cities c join app.governorates g on g.id = c.governorate_id where g.region_id = r.id) as city_count,
          (select count(*)::int from app.places p join app.cities c on c.id = p.city_id join app.governorates g on g.id = c.governorate_id
            where g.region_id = r.id and p.status = 'published' and p.deleted_at is null) as place_count
     from app.regions r order by r.sort_order, 2`, [lang]))

export const getRegion = cache(async (lang: Lang, slug: string) =>
  (await query<RegionSummary>(
    `select r.slug::text, ${t("r.name")} as name, ${t("r.description")} as description, 0 as governorate_count, 0 as city_count, 0 as place_count
       from app.regions r where r.slug = $2`, [lang, slug]))[0] ?? null)

export const listGovernorates = cache((lang: Lang, regionSlug: string | null = null) => query<GovernorateSummary>(
  `select g.slug::text, ${t("g.name")} as name, r.slug::text as region_slug, ${t("r.name")} as region_name,
          (select count(*)::int from app.cities c where c.governorate_id = g.id) as city_count
     from app.governorates g join app.regions r on r.id = g.region_id
    where $2::text is null or r.slug = $2
    order by r.sort_order, 2`, [lang, regionSlug]))

export const getGovernorate = cache(async (lang: Lang, slug: string) =>
  (await query<GovernorateSummary>(
    `select g.slug::text, ${t("g.name")} as name, r.slug::text as region_slug, ${t("r.name")} as region_name, 0 as city_count
       from app.governorates g join app.regions r on r.id = g.region_id where g.slug = $2`, [lang, slug]))[0] ?? null)

export const listCities = cache((lang: Lang, filter: { region?: string | null; governorate?: string | null } = {}) => query<CitySummary>(
  `select ${CITY_COLUMNS} from ${CITY_FROM}
    where ($2::text is null or r.slug = $2) and ($3::text is null or g.slug = $3)
    order by place_count desc, 2`, [lang, filter.region ?? null, filter.governorate ?? null]))

export const getCity = cache(async (lang: Lang, slug: string) =>
  (await query<CitySummary>(`select ${CITY_COLUMNS} from ${CITY_FROM} where c.slug = $2`, [lang, slug]))[0] ?? null)

export type PlaceFilter = { city?: string | null; region?: string | null; categories?: readonly string[] | null; limit?: number }

export const listPlaces = cache((lang: Lang, f: PlaceFilter = {}) => query<PlaceSummary>(
  `select ${PLACE_COLUMNS}
     from app.places p
     join app.cities c on c.id = p.city_id
     left join app.governorates g on g.id = c.governorate_id
     left join app.regions r on r.id = g.region_id
    where p.status = 'published' and p.deleted_at is null
      and ($2::text is null or c.slug = $2)
      and ($3::text is null or r.slug = $3)
      and ($4::text[] is null or p.category::text = any ($4))
    order by p.rating_count desc, p.quality_score desc nulls last, 5
    limit $5`,
  [lang, f.city ?? null, f.region ?? null, f.categories ? [...f.categories] : null, f.limit ?? 60]))

/** Hybrid (keyword + semantic when available) search over published places. */
export const searchPlaces = cache((lang: Lang, q: string, f: { city?: string | null; category?: string | null } = {}) => query<PlaceSummary>(
  `select ${PLACE_COLUMNS}
     from app.search_places($2, null, $3, $4::app.place_category, null, null, 20000, 40) s
     join app.places p on p.id = s.place_id
     join app.cities c on c.id = p.city_id
    order by s.score desc`, [lang, q, f.city ?? null, f.category ?? null]))

export const searchCities = cache((lang: Lang, q: string) => query<CitySummary>(
  `select ${CITY_COLUMNS} from ${CITY_FROM}
    where private.f_unaccent(lower(private.i18n_all(c.name))) like '%' || private.f_unaccent(lower($2)) || '%'
    order by place_count desc, 2 limit 10`, [lang, q]))

export const getPlace = cache(async (lang: Lang, id: string) =>
  (await query<PlaceDetail>(
    `select ${PLACE_COLUMNS},
            (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'url', m.url, 'kind', m.kind, 'caption', ${t("m.caption")})
                                       order by m.sort_order, m.created_at), '[]')
               from app.media m where m.place_id = p.id and m.status = 'published') as media
       from app.places p join app.cities c on c.id = p.city_id
      where p.id = $2::uuid and p.status = 'published' and p.deleted_at is null`, [lang, id]))[0] ?? null)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Finds a place from an id in an old URL: a current place id, or the id a
 * row had in the legacy tables (attractions, restaurants_chebba, ...), which
 * the import kept in place_sources as "<table>:<id>".
 */
export async function resolvePlaceId(param: string, legacyKind?: "attractions" | "restaurants" | "activities"): Promise<string | null> {
  const id = decodeURIComponent(param).slice(0, 100)
  return asAnon(async (db) => {
    if (UUID.test(id)) {
      const { rows } = await db.query("select id from app.places where id = $1 and status = 'published' and deleted_at is null", [id])
      if (rows[0]) return rows[0].id as string
    }
    const { rows } = await db.query(
      `select ps.place_id from app.place_sources ps join app.places p on p.id = ps.place_id
        where ps.source = 'legacy' and split_part(ps.source_id, ':', 2) = $1
          and p.status = 'published' and p.deleted_at is null
        order by (split_part(ps.source_id, ':', 1) like $2 || '%' or split_part(ps.source_id, ':', 1) like '%' || $2) desc
        limit 1`,
      [id, legacyKind ?? ""],
    )
    return (rows[0]?.place_id as string) ?? null
  })
}

/** Language of public pages. The interface is English; content falls back to French, then Arabic. */
export const SITE_LANG: Lang = "en"
