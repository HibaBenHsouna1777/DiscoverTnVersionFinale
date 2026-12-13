#!/usr/bin/env node
// Fills the database with real places from open data:
//   OpenStreetMap (Overpass API)  places, coordinates, contact details   ODbL-1.0
//   Wikidata                      names in ar/fr/en, short descriptions  CC0-1.0
//   Wikipedia                     longer descriptions for notable sights CC BY-SA 4.0
//   Wikimedia Commons             photos, with their own licence and author
//
//   node --env-file=.env.local scripts/data/import.mjs              fetch (cached) and import
//   node --env-file=.env.local scripts/data/import.mjs --dry-run    fetch and report, write nothing
//   ... --refresh       ignore the download cache (.data-cache/)
//   ... --no-wiki       OpenStreetMap only, skip Wikidata/Wikipedia/Commons
//
// Safe to rerun: each place is tracked in app.place_sources by its OSM id, and a
// place that a person has edited since the last import is left as it is
// (see private.import_places). City fields are only filled when empty.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import pg from "pg"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const cacheDir = join(root, ".data-cache")
const args = new Set(process.argv.slice(2))
const DRY = args.has("--dry-run")
const REFRESH = args.has("--refresh")
const WIKI = !args.has("--no-wiki")

// Generic client name: no project or personal details go to outside services.
const UA = "tourism-data-import/1.0 (open-data import script; node)"
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
if (!url && !DRY) {
  console.error("Set DATABASE_URL (use the direct, unpooled connection string).")
  process.exit(1)
}

mkdirSync(cacheDir, { recursive: true })
const log = (...a) => console.log(...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------------------------------------------------------------- HTTP + cache

async function http(target, init = {}, tries = 5) {
  for (let i = 1; ; i++) {
    let res
    try {
      res = await fetch(target, {
        ...init,
        signal: AbortSignal.timeout(init.method === "POST" ? 15 * 60_000 : 30_000),
        headers: { "User-Agent": UA, Accept: "application/json", ...init.headers },
      })
    } catch (e) {
      if (i >= tries) throw e
      log(`  ${new URL(target).host}: ${e.name === "TimeoutError" ? "timed out" : e.message}, retrying`)
      await sleep(2000 * i)
      continue
    }
    if (res.ok) return res.json()
    if (res.status === 404) return null
    if (i >= tries || ![429, 500, 502, 503, 504].includes(res.status)) {
      throw new Error(`${res.status} ${res.statusText} from ${new URL(target).host}`)
    }
    // Respect retry-after, but never stall the run for more than a minute per try.
    const wait = Math.min(Number(res.headers.get("retry-after")) * 1000 || 5000 * i, 60_000)
    log(`  ${res.status} from ${new URL(target).host}, retrying in ${Math.round(wait / 1000)}s`)
    await sleep(wait)
  }
}

function cached(name) {
  const file = join(cacheDir, `${name}.json`)
  const data = !REFRESH && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  return { data, save: () => writeFileSync(file, JSON.stringify(data)) }
}

// ---------------------------------------------------------------- OpenStreetMap

const AREA = `area["ISO3166-1"="TN"][admin_level=2]->.tn;`
const QUERIES = {
  sights: `
    nwr["tourism"~"^(attraction|museum|gallery|viewpoint|artwork|zoo|aquarium|theme_park)$"]["name"](area.tn);
    nwr["historic"~"^(archaeological_site|ruins|castle|fort|monument|city_gate|memorial|tomb|monastery)$"]["name"](area.tn);
    nwr["amenity"="place_of_worship"]["name"]["wikidata"](area.tn);
    nwr["amenity"="place_of_worship"]["name"]["historic"](area.tn);
    nwr["natural"~"^(beach|peak|cave_entrance|bay|wetland)$"]["name"](area.tn);
    nwr["leisure"~"^(park|nature_reserve|water_park|beach_resort|marina|golf_course)$"]["name"](area.tn);
    nwr["boundary"~"^(national_park|protected_area)$"]["name"](area.tn);`,
  food: `
    nwr["amenity"~"^(restaurant|fast_food|cafe|ice_cream|bar|pub|nightclub)$"]["name"](area.tn);`,
  stay: `
    nwr["tourism"~"^(hotel|guest_house|hostel|motel|apartment|camp_site|chalet)$"]["name"](area.tn);
    nwr["shop"~"^(mall|souvenir|craft|art|gift|antiques)$"]["name"](area.tn);
    nwr["amenity"="marketplace"]["name"](area.tn);`,
  settlements: `
    node["place"~"^(city|town|village|suburb)$"]["name"](area.tn);`,
}

async function overpass(name) {
  const file = join(cacheDir, `osm-${name}.json`)
  if (!REFRESH && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
  const q = `[out:json][timeout:600];${AREA}(${QUERIES[name]});out center tags;`
  let lastErr
  for (const endpoint of OVERPASS) {
    try {
      log(`  overpass ${name} ...`)
      const json = await http(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: q }),
      }, 3)
      writeFileSync(file, JSON.stringify(json.elements))
      return json.elements
    } catch (e) {
      lastErr = e
      log(`  ${new URL(endpoint).host} failed (${e.message}), trying the next server`)
    }
  }
  throw lastErr
}

// Order matters: the first rule that matches wins.
const RULES = [
  ["archaeological_site", (t) => /^(archaeological_site|ruins)$/.test(t.historic)],
  ["museum", (t) => /^(museum|gallery)$/.test(t.tourism)],
  ["religious_site", (t) => t.amenity === "place_of_worship" || t.historic === "monastery"],
  ["beach", (t) => t.natural === "beach" || t.leisure === "beach_resort"],
  ["nature", (t) => /^(peak|cave_entrance|bay|wetland)$/.test(t.natural) || /^(park|nature_reserve)$/.test(t.leisure) || /^(national_park|protected_area)$/.test(t.boundary)],
  ["activity", (t) => /^(zoo|aquarium|theme_park)$/.test(t.tourism) || /^(water_park|marina|golf_course)$/.test(t.leisure)],
  ["attraction", (t) => /^(attraction|viewpoint|artwork)$/.test(t.tourism) || !!t.historic],
  ["restaurant", (t) => /^(restaurant|fast_food)$/.test(t.amenity)],
  ["cafe", (t) => /^(cafe|ice_cream)$/.test(t.amenity)],
  ["nightlife", (t) => /^(bar|pub|nightclub)$/.test(t.amenity)],
  ["hotel", (t) => /^(hotel|guest_house|hostel|motel|apartment|camp_site|chalet)$/.test(t.tourism)],
  ["shopping", (t) => !!t.shop || t.amenity === "marketplace"],
]
const SIGHTS = new Set(["attraction", "archaeological_site", "museum", "religious_site", "beach", "nature", "activity"])

const categorize = (tags) => RULES.find(([, test]) => test(tags))?.[0]

// The type of the feature in OSM terms (kept as subcategory-like tag).
const kindOf = (t) => t.historic || t.tourism || t.amenity || t.natural || t.leisure || t.shop || t.boundary

// ---------------------------------------------------------------- text helpers

const ARABIC = /[؀-ۿ]/
const LATIN = /[A-Za-z]/

function slugBase(s) {
  return (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
}

const clean = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "") || null

function namesFromTags(t) {
  const out = {}
  if (clean(t["name:ar"])) out.ar = clean(t["name:ar"])
  if (clean(t["name:fr"])) out.fr = clean(t["name:fr"])
  if (clean(t["name:en"])) out.en = clean(t["name:en"])
  const n = clean(t.name)
  if (n) {
    // In Tunisia `name` is often "Arabic - French" or just one of them.
    const parts = n.split(/\s+[-–|/]\s+/)
    for (const p of parts.length > 1 ? parts : [n]) {
      if (ARABIC.test(p) && !LATIN.test(p)) out.ar ??= p
      else if (LATIN.test(p)) out.fr ??= p
    }
    if (!out.ar && !out.fr && !out.en) out.fr = n
  }
  return out
}

const stripHtml = (s) => clean(String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'"))

function httpUrl(s) {
  const v = clean(s)
  if (!v) return null
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`
  try {
    const u = new URL(withScheme)
    return u.hostname.includes(".") && withScheme.length <= 300 ? u.href : null
  } catch {
    return null
  }
}

function km(a, b) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

const norm = (s) => slugBase(s).replace(/-/g, "")

// ---------------------------------------------------------------- Wikimedia

async function wikidata(ids) {
  const cache = cached("wikidata")
  const missing = [...new Set(ids)].filter((id) => /^Q\d+$/.test(id) && !(id in cache.data))
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50)
    const q = new URLSearchParams({
      action: "wbgetentities", ids: batch.join("|"), props: "labels|descriptions|claims|sitelinks",
      languages: "ar|fr|en", sitefilter: "arwiki|frwiki|enwiki", format: "json",
    })
    const json = await http(`https://www.wikidata.org/w/api.php?${q}`)
    for (const id of batch) {
      const e = json?.entities?.[id]
      if (!e || e.missing !== undefined) { cache.data[id] = null; continue }
      const pick = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v.value]))
      cache.data[id] = {
        labels: pick(e.labels),
        descriptions: pick(e.descriptions),
        image: e.claims?.P18?.[0]?.mainsnak?.datavalue?.value ?? null,
        sitelinks: Object.fromEntries(Object.entries(e.sitelinks ?? {}).map(([k, v]) => [k.replace("wiki", ""), v.title])),
      }
    }
    log(`  wikidata ${Math.min(i + 50, missing.length)}/${missing.length}`)
    cache.save()
    await sleep(300)
  }
  return cache.data
}

async function wikipedia(pages) {
  // pages: [{lang, title}]. The action API returns the intro of 20 articles per
  // request, which stays well inside Wikipedia's rate limits.
  const cache = cached("wikipedia")
  const byLang = {}
  for (const p of pages) {
    if (`${p.lang}:${p.title}` in cache.data) continue
    ;(byLang[p.lang] ??= new Set()).add(p.title)
  }
  for (const [lang, set] of Object.entries(byLang)) {
    const titles = [...set]
    for (let i = 0; i < titles.length; i += 20) {
      const batch = titles.slice(i, i + 20)
      const q = new URLSearchParams({
        action: "query", prop: "extracts|info|pageprops", exintro: "1", explaintext: "1", exlimit: "20",
        inprop: "url", ppprop: "disambiguation", redirects: "1", titles: batch.join("|"),
        format: "json", formatversion: "2",
      })
      const json = await http(`https://${lang}.wikipedia.org/w/api.php?${q}`)
      // Follow title normalisation and redirects back to the requested title.
      const alias = new Map()
      for (const n of [...(json?.query?.normalized ?? []), ...(json?.query?.redirects ?? [])]) alias.set(n.from, n.to)
      const resolve = (t) => { for (let k = 0; k < 3 && alias.has(t); k++) t = alias.get(t); return t }
      const pagesByTitle = new Map((json?.query?.pages ?? []).map((pg) => [pg.title, pg]))
      for (const t of batch) {
        const pg = pagesByTitle.get(resolve(t))
        const text = clean(pg?.extract)
        cache.data[`${lang}:${t}`] = pg && !pg.missing && !pg.pageprops && text && text.length > 40
          ? { extract: trimText(text, 1500), url: pg.fullurl ?? null }
          : null
      }
      log(`  wikipedia ${lang} ${Math.min(i + 20, titles.length)}/${titles.length}`)
      cache.save()
      await sleep(500)
    }
  }
  return cache.data
}

// Cut long text at the last sentence end before `max` characters.
function trimText(s, max) {
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("。"), cut.lastIndexOf("۔ "))
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`
}

async function commons(files) {
  const cache = cached("commons")
  const missing = [...new Set(files)].filter((f) => !(f in cache.data))
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50)
    const q = new URLSearchParams({
      action: "query", titles: batch.map((f) => `File:${f}`).join("|"), prop: "imageinfo",
      iiprop: "url|extmetadata|size", iiurlwidth: "1280",
      iiextmetadatafilter: "LicenseShortName|Artist|LicenseUrl", format: "json", formatversion: "2",
    })
    const json = await http(`https://commons.wikimedia.org/w/api.php?${q}`)
    const byTitle = new Map((json?.query?.pages ?? []).map((p) => [p.title.replace(/^File:/, ""), p]))
    for (const n of json?.query?.normalized ?? []) byTitle.set(n.from.replace(/^File:/, ""), byTitle.get(n.to.replace(/^File:/, "")))
    for (const f of batch) {
      const info = byTitle.get(f)?.imageinfo?.[0]
      const meta = info?.extmetadata ?? {}
      cache.data[f] = info
        ? {
            url: info.thumburl || info.url,
            page: info.descriptionurl,
            width: info.thumbwidth || info.width,
            height: info.thumbheight || info.height,
            license: stripHtml(meta.LicenseShortName?.value) ?? null,
            author: stripHtml(meta.Artist?.value)?.slice(0, 200) ?? null,
          }
        : null
    }
    log(`  commons ${Math.min(i + 50, missing.length)}/${missing.length}`)
    cache.save()
    await sleep(300)
  }
  return cache.data
}

// ---------------------------------------------------------------- main

// The downloads can take a while, and an idle connection may be closed by the
// server meanwhile: read the cities, disconnect, and connect again to write.
async function connect() {
  const c = new pg.Client({ connectionString: url })
  c.on("error", (e) => console.error(`database connection: ${e.message}`))
  await c.connect()
  return c
}

let db = url ? await connect() : null
const cities = db
  ? (await db.query(`
      select c.id, c.slug::text as slug, c.name, c.description, c.hero_image_url,
             extensions.st_y(c.center::extensions.geometry) as lat,
             extensions.st_x(c.center::extensions.geometry) as lng
        from app.cities c order by c.slug`)).rows
  : []
log(`${cities.length} cities in the database`)
await db?.end()
const located = cities.filter((c) => c.lat != null)

log("OpenStreetMap")
const raw = []
for (const name of ["sights", "food", "stay"]) {
  const els = await overpass(name)
  log(`  ${name}: ${els.length} features`)
  raw.push(...els)
}
const settlements = await overpass("settlements")

// Map each feature to a place.
const seen = new Map()
let noCity = 0, noCategory = 0
for (const el of raw) {
  const key = `${el.type}/${el.id}`
  if (seen.has(key)) continue
  const tags = el.tags ?? {}
  const category = categorize(tags)
  if (!category) { noCategory++; continue }
  const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon
  if (lat == null) continue

  // Sights draw visitors from further away than a café does.
  const radius = SIGHTS.has(category) ? 30 : 12
  let city = null, best = Infinity
  for (const c of located) {
    const d = km({ lat, lng }, c)
    if (d < best) { best = d; city = c }
  }
  if (!city || best > radius) { noCity++; continue }

  const names = namesFromTags(tags)
  if (!Object.keys(names).length) continue

  const street = [clean(tags["addr:housenumber"]), clean(tags["addr:street"])].filter(Boolean).join(" ")
  const address = [street, clean(tags["addr:city"])].filter(Boolean).join(", ") || null
  const cuisine = (tags.cuisine ?? "").split(";").map((s) => s.trim()).filter(Boolean)
  const attributes = Object.fromEntries(Object.entries({
    osm_kind: kindOf(tags),
    cuisine: cuisine.length ? cuisine : null,
    stars: tags.stars ?? null,
    opening_hours_osm: tags.opening_hours ?? null,
    wheelchair: tags.wheelchair ?? null,
    heritage: tags.heritage ?? null,
    wikidata: tags.wikidata ?? null,
    distance_km: Math.round(best * 10) / 10,
  }).filter(([, v]) => v != null))

  seen.set(key, {
    source_id: key,
    url: `https://www.openstreetmap.org/${key}`,
    city_slug: city.slug,
    category,
    names,
    descriptions: {},
    lat, lng, address,
    phone: clean(tags.phone ?? tags["contact:phone"])?.slice(0, 40) ?? null,
    website: httpUrl(tags.website ?? tags["contact:website"] ?? tags.url),
    tags: [...new Set([kindOf(tags), ...cuisine].filter(Boolean).map((s) => s.toLowerCase().replace(/_/g, " ")))],
    attributes,
    wikidata: /^Q\d+$/.test(tags.wikidata ?? "") ? tags.wikidata : null,
    commonsFile: /^File:/.test(tags.wikimedia_commons ?? "") ? tags.wikimedia_commons.slice(5) : null,
    extra_sources: [],
    images: [],
  })
}
let places = [...seen.values()]
log(`  ${places.length} places near a city (${noCity} too far from every city, ${noCategory} uncategorised)`)

// One place per Wikidata item: keep the feature with the most detail.
const byQ = new Map()
for (const p of places) {
  if (!p.wikidata) continue
  const other = byQ.get(p.wikidata)
  const score = (x) => Object.keys(x.names).length + !!x.address + !!x.phone + !!x.website + (x.source_id.startsWith("way") ? 1 : 0)
  if (!other || score(p) > score(other)) byQ.set(p.wikidata, p)
}
places = places.filter((p) => !p.wikidata || byQ.get(p.wikidata) === p)

// Match each city to its OpenStreetMap settlement, for its Wikidata item.
const RANK = { city: 0, town: 1, village: 2, suburb: 3 }
for (const c of cities) {
  const cityNames = [c.slug, ...Object.values(c.name ?? {})].map(norm)
  const candidates = settlements
    .filter((s) => s.tags?.wikidata)
    .map((s) => {
      const names = Object.entries(s.tags).filter(([k]) => k === "name" || k.startsWith("name:")).map(([, v]) => norm(v))
      const nameMatch = names.some((n) => n && cityNames.some((cn) => cn && (n === cn || n.includes(cn) || cn.includes(n))))
      const d = c.lat != null ? km(c, { lat: s.lat, lng: s.lon }) : nameMatch ? 0 : Infinity
      return { s, d, nameMatch }
    })
    .filter((x) => (x.nameMatch && x.d < 25) || x.d < 3)
    .sort((a, b) => (b.nameMatch - a.nameMatch) || (RANK[a.s.tags.place] - RANK[b.s.tags.place]) || (a.d - b.d))
  c.wikidata = candidates[0]?.s.tags.wikidata ?? null
}
log(`  ${cities.filter((c) => c.wikidata).length}/${cities.length} cities matched to Wikidata`)

// ---------------------------------------------------------------- enrichment

if (WIKI) {
  log("Wikidata")
  const wd = await wikidata([...places.map((p) => p.wikidata), ...cities.map((c) => c.wikidata)].filter(Boolean))

  // Wikipedia only for sights and cities: that is where a paragraph helps.
  const wantWiki = [...places.filter((p) => p.wikidata && SIGHTS.has(p.category)), ...cities.filter((c) => c.wikidata)]
  const pages = []
  for (const x of wantWiki) {
    for (const [lang, title] of Object.entries(wd[x.wikidata]?.sitelinks ?? {})) pages.push({ lang, title })
  }
  log(`Wikipedia (${pages.length} pages)`)
  const wp = await wikipedia(pages)

  const files = [
    ...places.map((p) => wd[p.wikidata]?.image ?? p.commonsFile),
    ...cities.map((c) => wd[c.wikidata]?.image),
  ].filter(Boolean)
  log(`Commons (${new Set(files).size} photos)`)
  const cm = await commons(files)

  const enrich = (x, isSight) => {
    const e = wd[x.wikidata]
    const out = { names: {}, descriptions: {}, extra_sources: [], images: [] }
    if (e) {
      out.names = e.labels
      out.extra_sources.push({ source: "wikidata", source_id: x.wikidata, license: "CC0-1.0", url: `https://www.wikidata.org/wiki/${x.wikidata}` })
      for (const [lang, d] of Object.entries(e.descriptions)) out.descriptions[lang] = d
      if (isSight) {
        for (const [lang, title] of Object.entries(e.sitelinks)) {
          const page = wp[`${lang}:${title}`]
          if (!page) continue
          out.descriptions[lang] = page.extract
          out.extra_sources.push({ source: "wikipedia", source_id: `${lang}:${title}`, license: "CC BY-SA 4.0", url: page.url })
        }
      }
    }
    const file = e?.image ?? x.commonsFile
    const img = file && cm[file]
    if (img?.url) out.images.push({ url: img.url, license: img.license, author: img.author, page: img.page, width: img.width, height: img.height })
    return out
  }

  for (const p of places) {
    const e = enrich(p, SIGHTS.has(p.category))
    p.names = { ...e.names, ...p.names }          // OSM names win, Wikidata fills the gaps
    p.descriptions = e.descriptions
    p.extra_sources = e.extra_sources
    p.images = e.images
  }
  for (const c of cities) Object.assign(c, { enrich: c.wikidata ? enrich(c, true) : null })
}

// ---------------------------------------------------------------- final shape

function quality(p) {
  const langs = Object.keys(p.names).length
  return Math.round((
    0.10 +                                            // has a location
    0.15 * (langs / 3) +
    0.25 * (Object.keys(p.descriptions).length ? 1 : 0) +
    0.20 * (p.images.length ? 1 : 0) +
    0.10 * (p.address ? 1 : 0) +
    0.10 * (p.phone || p.website ? 1 : 0) +
    0.05 * (p.attributes.opening_hours_osm ? 1 : 0) +
    0.05 * (p.wikidata ? 1 : 0)
  ) * 100) / 100
}

// Slugs are unique per city; sorting by OSM id keeps them the same between runs.
places.sort((a, b) => a.source_id.localeCompare(b.source_id, "en", { numeric: true }))
const used = new Map()
const items = places.map((p) => {
  const base = slugBase(p.names.en ?? p.names.fr ?? "") || `${p.category.replace(/_/g, "-")}-${p.source_id.split("/")[1]}`
  const taken = used.get(p.city_slug) ?? new Set()
  used.set(p.city_slug, taken)
  let slug = base, n = 2
  while (taken.has(slug)) slug = `${base}-${n++}`
  taken.add(slug)
  return {
    source_id: p.source_id, url: p.url, city_slug: p.city_slug, category: p.category, slug,
    name: p.names,
    description: Object.keys(p.descriptions).length ? p.descriptions : null,
    lat: p.lat, lng: p.lng, address: p.address, phone: p.phone, website: p.website,
    tags: p.tags, attributes: p.attributes, quality: quality(p),
    extra_sources: p.extra_sources,
    images: p.images.map(({ url, license, author }) => ({ url, license, author })),
  }
})

const count = (f) => items.filter(f).length
const byCategory = {}
for (const i of items) byCategory[i.category] = (byCategory[i.category] ?? 0) + 1
const byCity = {}
for (const i of items) byCity[i.city_slug] = (byCity[i.city_slug] ?? 0) + 1
log("\nReady to import")
log(`  ${items.length} places, ${count((i) => i.description)} with a description, ${count((i) => i.images.length)} with a photo`)
log(`  by category: ${Object.entries(byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`)
log(`  cities without places: ${cities.filter((c) => !byCity[c.slug]).map((c) => c.slug).join(", ") || "none"}`)

if (DRY || !url) {
  writeFileSync(join(cacheDir, "items.json"), JSON.stringify(items, null, 1))
  log(`\nDry run: nothing written. Items saved to .data-cache/items.json`)
  process.exit(0)
}
db = await connect()

// ---------------------------------------------------------------- write

log("\nWriting places")
const totals = { received: 0, inserted: 0, updated: 0, kept_edits: 0, no_city: 0 }
for (let i = 0; i < items.length; i += 500) {
  const { rows } = await db.query("select private.import_places('osm', 'ODbL-1.0', $1::jsonb) as r", [JSON.stringify(items.slice(i, i + 500))])
  for (const k of Object.keys(totals)) totals[k] += rows[0].r[k]
  log(`  ${Math.min(i + 500, items.length)}/${items.length}`)
}
log(`  inserted ${totals.inserted}, updated ${totals.updated}, kept ${totals.kept_edits} edited by people, ${totals.no_city} without a city`)

// Cities: fill empty fields only, never overwrite.
if (WIKI) {
  log("Writing cities")
  let filled = 0
  await db.query("begin")
  for (const c of cities) {
    const e = c.enrich
    if (!e) continue
    const name = { ...e.names, ...(c.name ?? {}) }
    const description = c.description ?? (Object.keys(e.descriptions).length ? e.descriptions : null)
    const img = e.images[0]
    const { rowCount } = await db.query(
      `update app.cities set name = $2::jsonb, description = $3::jsonb, hero_image_url = coalesce(hero_image_url, $4)
        where id = $1 and (name is distinct from $2::jsonb or description is distinct from $3::jsonb
                           or (hero_image_url is null and $4::text is not null))`,
      [c.id, JSON.stringify(name), description && JSON.stringify(description), img?.url ?? null],
    )
    filled += rowCount
    for (const s of e.extra_sources) {
      await db.query(
        `insert into app.city_sources (city_id, source, source_id, license, url) values ($1, $2, $3, $4, $5)
         on conflict (city_id, source) do update set source_id = excluded.source_id, license = excluded.license,
                                                    url = excluded.url, fetched_at = now()`,
        [c.id, s.source, s.source_id, s.license, s.url],
      )
    }
    if (img) {
      await db.query(
        `insert into app.media (city_id, kind, url, width, height, license, author, status)
         select $1, 'image', $2, $3, $4, $5, $6, 'published'
          where not exists (select 1 from app.media where city_id = $1 and url = $2)`,
        [c.id, img.url, img.width ?? null, img.height ?? null, img.license, img.author],
      )
    }
  }
  await db.query("commit")
  log(`  ${filled} cities filled in`)
}

await db.end()
log("Done.")
