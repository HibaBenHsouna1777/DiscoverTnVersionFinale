// Checks the public, read-only pages and the old-URL redirects against a running app.
//   BASE=http://localhost:3000 PSQL="docker exec -i discovertn-dev psql -U postgres -tA" node scripts/db/pages-smoke.mjs
// Needs the seed (regions, governorates, cities). Creates one published place and removes it afterwards.
import { execSync } from "node:child_process"

const BASE = process.env.BASE ?? "http://localhost:3000"
const PSQL = process.env.PSQL ?? "docker exec -i discovertn-dev psql -U postgres -tA"
const sql = (q) => execSync(PSQL, { input: q }).toString().trim()
let failed = 0
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${name}${ok ? "" : `  ${detail}`}`)
  if (!ok) failed++
}
const get = (path) => fetch(BASE + path, { redirect: "manual" })
  .then(async (r) => ({ status: r.status, location: r.headers.get("location") ?? "", html: await r.text() }))
// React inserts <!-- --> between adjacent text pieces; compare on visible text.
const text = (html) => html.replace(/<!-- -->/g, "")

const run = Date.now().toString(36)
const legacyId = `smoke${run}`
const placeId = sql(`
  with p as (
    insert into app.places (city_id, category, slug, name, description, location, status, tags)
    select id, 'archaeological_site', 'smoke-ruins-${run}', '{"en":"Smoke Test Ruins","fr":"Ruines de test"}',
           '{"en":"Roman ruins by the sea, used by the page checks."}',
           extensions.st_setsrid(extensions.st_makepoint(11.11, 35.23), 4326)::extensions.geography, 'published', '{roman}'
      from app.cities where slug = 'chebba'
    returning id)
  insert into app.place_sources (source, source_id, place_id) select 'legacy', 'attractions_chebba:${legacyId}', id from p
  returning place_id;`).split("\n").find((l) => /^[0-9a-f-]{36}$/.test(l)) ?? ""
check("test place created", /^[0-9a-f-]{36}$/.test(placeId), placeId)

try {
  let r = await get("/regions")
  check("regions list", r.status === 200 && text(r.html).includes("Greater Tunis"), r.status)
  r = await get("/regions/grand-tunis")
  check("region page lists its governorates and cities", r.status === 200 && text(r.html).includes("Ariana") && text(r.html).includes("Carthage"), r.status)
  r = await get("/governorates")
  check("governorates list", r.status === 200 && text(r.html).includes("Medenine"), r.status)
  r = await get("/governorates/medenine")
  check("governorate page lists its cities", r.status === 200 && text(r.html).includes("Zarzis"), r.status)
  r = await get("/cities")
  check("cities list", r.status === 200 && text(r.html).includes("Sidi Bou Said"), r.status)
  r = await get("/cities/chebba")
  check("city page shows its places and reviews", r.status === 200 && text(r.html).includes("Smoke Test Ruins") && text(r.html).includes("Reviews for Chebba"), r.status)
  r = await get("/cities/nowhere-at-all")
  check("unknown city is a 404", r.status === 404, r.status)
  r = await get(`/places/${placeId}`)
  check("place page", r.status === 200 && text(r.html).includes("Roman ruins by the sea") && text(r.html).includes("Archaeological site"), r.status)
  r = await get("/places/not-a-uuid")
  check("bad place id is a 404", r.status === 404, r.status)
  r = await get("/attractions?city=chebba")
  check("attractions listing filtered by city", r.status === 200 && text(r.html).includes("Smoke Test Ruins"), r.status)
  r = await get("/restaurants?city=chebba")
  check("restaurants listing excludes attractions", r.status === 200 && !text(r.html).includes("Smoke Test Ruins"), r.status)
  r = await get("/search?q=ruines")
  check("search finds the place in another language", r.status === 200 && text(r.html).includes("Smoke Test Ruins"), r.status)
  r = await get("/search?q=sidi")
  check("search finds cities", text(r.html).includes("Sidi Bou Said"), r.status)
  r = await get("/map-view")
  check("map page", r.status === 200 && /\d+ cities on the map/.test(text(r.html)), r.status)

  // Old URLs.
  r = await get(`/attractions/${legacyId}`)
  check("legacy attraction id redirects to the place", r.status === 308 && r.location.endsWith(`/places/${placeId}`), `${r.status} ${r.location}`)
  r = await get(`/attractions/chebba/${legacyId}`)
  check("old per-city attraction URL redirects", r.status === 308 && r.location.endsWith(`/attractions/${legacyId}`), `${r.status} ${r.location}`)
  r = await get(`/restaurants/${placeId}`)
  check("current ids work under the old prefixes too", r.status === 308 && r.location.endsWith(`/places/${placeId}`), `${r.status} ${r.location}`)
  r = await get("/cities-regions/chebba-city")
  check("/cities-regions/... redirects", r.status === 308 && r.location.endsWith("/cities/chebba-city"), `${r.status} ${r.location}`)
  r = await get("/cities/chebba-city")
  check("-city slug variants resolve", r.status === 308 && r.location.endsWith("/cities/chebba"), `${r.status} ${r.location}`)
  r = await get("/sidi-bou-said")
  check("old city pages redirect", r.status === 308 && r.location.endsWith("/cities/sidi-bou-said"), `${r.status} ${r.location}`)
  r = await get("/regions/north-tunisia")
  check("old three-region pages redirect", r.status === 308 && r.location.endsWith("/regions"), `${r.status} ${r.location}`)
  r = await get("/api/cities?q=djer")
  check("city autocomplete API", r.status === 200 && JSON.parse(r.html).some((c) => c.slug === "djerba"), r.status)
} finally {
  sql(`delete from app.places where id = '${placeId}'`)
}

console.log(failed ? `\n${failed} check(s) failed.` : "\nAll page checks passed.")
process.exit(failed ? 1 : 0)
