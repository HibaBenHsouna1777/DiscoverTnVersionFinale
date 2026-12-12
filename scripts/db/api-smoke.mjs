// End-to-end checks of the API routes against a running app.
//   BASE=http://localhost:3000 PSQL="docker exec -i discovertn-dev psql -U postgres -tA" node scripts/db/api-smoke.mjs
// PSQL is used only to grant roles (admin, local) to the throwaway test users.
import { execSync } from "node:child_process"

const BASE = process.env.BASE ?? "http://localhost:3000"
const PSQL = process.env.PSQL ?? "docker exec -i discovertn-dev psql -U postgres -tA"
const run = Date.now().toString(36)
let failed = 0

const sql = (q) => execSync(PSQL, { input: q }).toString().trim()

function check(name, ok, detail = "") {
  console.log(`${ok ? "ok    " : "FAIL  "} ${name}${ok ? "" : `  ${detail}`}`)
  if (!ok) failed++
}

async function signUp(tag) {
  const email = `smoke-${tag}-${run}@example.test`
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ email, password: "correct horse battery 9", name: `Smoke ${tag}` }),
  })
  const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ")
  const { user } = await res.json()
  return { id: user.id, email, cookie }
}

const call = (who, method, path, body) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(who ? { cookie: who.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) }))

const city = sql("select slug from app.cities where status = 'published' order by slug limit 1")
if (!city) {
  sql(`insert into app.cities (slug, name, status, governorate_id)
       values ('smoke-city', '{"fr":"Ville test","en":"Test city"}', 'published', (select min(id) from app.governorates))`)
}
const citySlug = city || "smoke-city"

const tourist = await signUp("tourist")
const local = await signUp("local")
const admin = await signUp("admin")
sql(`insert into app.user_roles (user_id, role) values ('${local.id}', 'local'), ('${admin.id}', 'admin') on conflict do nothing`)

// ── Places ──
let r = await call(null, "POST", "/api/places", { city_slug: citySlug, category: "cafe", name: "x" })
check("anonymous cannot propose a place", r.status === 401, r.status)

r = await call(tourist, "POST", "/api/places", { city_slug: citySlug, category: "cafe", name: "Tourist Cafe" })
check("a plain tourist cannot propose a place", r.status === 403, `${r.status} ${JSON.stringify(r.json)}`)

r = await call(local, "POST", "/api/places", { city_slug: citySlug, category: "cafe", name: "Café des Nattes", description: "Vue sur la mer", lat: 36.87, lng: 10.34, tags: ["view"] })
check("a local proposes a draft", r.status === 201 && r.json?.place?.status === "draft", `${r.status} ${JSON.stringify(r.json)}`)
const placeId = r.json?.place?.id
check("coordinates round-trip", Math.abs((r.json?.place?.lat ?? 0) - 36.87) < 1e-6)

r = await call(local, "POST", "/api/places", { city_slug: citySlug, category: "cafe", name: "Fake", status: "published" })
check("a local cannot publish directly", r.status === 403, r.status)

r = await call(null, "GET", `/api/places/${placeId}`)
check("drafts are hidden from visitors", r.status === 404, r.status)

r = await call(local, "GET", "/api/places?mine=1")
check("a contributor lists their drafts", r.json?.places?.some((p) => p.id === placeId), JSON.stringify(r.json))

r = await call(local, "PATCH", `/api/places/${placeId}`, { description: "Thé à la menthe", status: "in_review" })
check("a contributor edits and submits their draft", r.status === 200 && r.json?.place?.status === "in_review", `${r.status} ${JSON.stringify(r.json)}`)

r = await call(tourist, "PATCH", `/api/places/${placeId}`, { name: "Hijacked" })
check("others cannot edit it", r.status === 404, r.status)

r = await call(local, "POST", `/api/places/${placeId}/media`, { url: "https://evil.example/x.jpg" })
check("foreign photo URLs are refused", r.status === 400, r.status)

// Real upload: a 1x1 PNG through /api/upload-image into the configured storage.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64")
const form = new FormData()
form.append("file", new Blob([png], { type: "image/png" }), "dot.png")
let up = await fetch(`${BASE}/api/upload-image`, { method: "POST", headers: { origin: BASE, cookie: local.cookie }, body: form })
  .then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) }))
const uploadedUrl = up.json?.url
check("an image uploads to storage", up.status === 200 && typeof uploadedUrl === "string", `${up.status} ${JSON.stringify(up.json)}`)
const pub = uploadedUrl ? await fetch(uploadedUrl) : null
check("the uploaded image is publicly readable", pub?.status === 200 && pub.headers.get("content-type") === "image/png", pub?.status)
const fakeExe = new FormData()
fakeExe.append("file", new Blob([Buffer.from("MZ not an image")], { type: "image/png" }), "x.png")
up = await fetch(`${BASE}/api/upload-image`, { method: "POST", headers: { origin: BASE, cookie: local.cookie }, body: fakeExe })
check("files that are not really images are refused", up.status === 415, up.status)

r = await call(local, "POST", `/api/places/${placeId}/media`, { url: uploadedUrl })
check("a contributor attaches their upload", r.status === 201, `${r.status} ${JSON.stringify(r.json)}`)

r = await call(admin, "GET", "/api/places?status=in_review")
check("the admin sees the review queue", r.json?.places?.some((p) => p.id === placeId), JSON.stringify(r.json))

r = await call(admin, "PATCH", `/api/places/${placeId}`, { status: "published" })
check("the admin publishes", r.status === 200 && r.json?.place?.status === "published", `${r.status} ${JSON.stringify(r.json)}`)

r = await call(null, "GET", `/api/places/${placeId}?lang=fr`)
check("visitors now see it, with its photo", r.status === 200 && r.json?.place?.media?.length === 1 && r.json?.place?.description === "Thé à la menthe", JSON.stringify(r.json))

r = await call(local, "PATCH", `/api/places/${placeId}`, { name: "Renamed after publish" })
check("contributors cannot edit once published", r.status === 404, r.status)

r = await call(null, "GET", `/api/places?q=nattes&city_slug=${citySlug}`)
check("search finds the place", r.json?.places?.some((p) => p.id === placeId), JSON.stringify(r.json))

r = await call(null, "GET", `/api/places?city_slug=${citySlug}&category=cafe`)
check("listing by city and category", r.json?.places?.some((p) => p.id === placeId), r.status)

r = await call(null, "GET", "/api/places?category=spaceship")
check("bad filters are rejected", r.status === 400, r.status)

// ── Reviews ──
r = await call(null, "POST", "/api/reviews", { place_id: placeId, rating: 5 })
check("anonymous cannot review", r.status === 401, r.status)

r = await call(tourist, "POST", "/api/reviews", { place_id: placeId, rating: 4, body: "Nice" })
check("a tourist reviews a place", r.status === 201, `${r.status} ${JSON.stringify(r.json)}`)
r = await call(tourist, "POST", "/api/reviews", { place_id: placeId, rating: 5, body: "Even better" })
check("reviewing again updates the review", r.status === 201 && r.json?.review?.rating === 5, JSON.stringify(r.json))
const reviewId = r.json?.review?.id

r = await call(null, "GET", `/api/reviews?place_id=${placeId}`)
check("reviews are public with the author's name", r.json?.reviews?.length === 1 && r.json.reviews[0].author_name === "Smoke tourist" && r.json.reviews[0].mine === false, JSON.stringify(r.json))

r = await call(null, "GET", `/api/places/${placeId}`)
check("the place rating is updated", Number(r.json?.place?.rating_avg) === 5 && r.json?.place?.rating_count === 1, JSON.stringify(r.json?.place))

r = await call(tourist, "POST", "/api/reviews", { city_slug: citySlug, rating: 3, body: "Good city" })
check("a tourist reviews a city", r.status === 201, `${r.status} ${JSON.stringify(r.json)}`)
r = await call(null, "GET", `/api/reviews?city_slug=${citySlug}`)
check("city reviews are listed", r.json?.reviews?.length >= 1, JSON.stringify(r.json))

r = await call(tourist, "POST", "/api/reviews", { place_id: placeId, rating: 9 })
check("ratings outside 1..5 are rejected", r.status === 400, r.status)

r = await call(local, "DELETE", `/api/reviews/${reviewId}`)
check("others cannot delete a review", r.status === 404, r.status)
r = await call(tourist, "DELETE", `/api/reviews/${reviewId}`)
check("the author deletes their review", r.status === 204, r.status)

// ── Guides and bookings ──
r = await call(local, "POST", "/api/guides", { bio: "I have guided visitors around the medina for ten years.", languages: ["fr", "en"], hourly_rate_tourist: 40, hourly_rate_local: 25, city_slugs: [citySlug] })
check("a user applies to become a guide", r.status === 201 && r.json?.guide?.status === "pending", `${r.status} ${JSON.stringify(r.json)}`)
const guideId = r.json?.guide?.id

r = await call(local, "POST", "/api/guides", { bio: "I have guided visitors around the medina for ten years.", languages: ["fr"], hourly_rate_tourist: 1, hourly_rate_local: 1, city_slugs: [citySlug] })
check("one guide profile per user", r.status === 409, r.status)

r = await call(null, "GET", `/api/guides?city_slug=${citySlug}`)
check("pending guides are not listed", !r.json?.guides?.some((g) => g.id === guideId), JSON.stringify(r.json))

r = await call(local, "PATCH", "/api/guides/me", { hourly_rate_tourist: 45, bio: "Ten years of medina walks and stories." })
check("a guide edits their profile", r.status === 200 && Number(r.json?.guide?.hourly_rate_tourist) === 45, `${r.status} ${JSON.stringify(r.json)}`)

r = await call(local, "PATCH", `/api/admin/guides/${guideId}`, { status: "active" })
check("a guide cannot activate themselves", r.status === 403, r.status)

r = await call(admin, "GET", "/api/admin/guides?status=pending")
check("the admin sees pending applications", r.json?.guides?.some((g) => g.id === guideId && g.email === local.email), JSON.stringify(r.json))

r = await call(admin, "PATCH", `/api/admin/guides/${guideId}`, { status: "active" })
check("the admin activates the guide", r.status === 200, `${r.status} ${JSON.stringify(r.json)}`)

r = await call(null, "GET", `/api/guides/by-city?city_slug=${citySlug}`)
check("active guides are listed, without contact details", r.json?.guides?.some((g) => g.id === guideId && g.name === "Smoke local" && !("email" in g)), JSON.stringify(r.json))

const when = new Date(Date.now() + 7 * 864e5); when.setUTCHours(9, 0, 0, 0)
r = await fetch(`${BASE}/api/create-booking`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: BASE, cookie: tourist.cookie, "idempotency-key": `smoke-${run}` },
  body: JSON.stringify({ guide_id: guideId, location: citySlug, date: when.toISOString(), hours: 2 }),
}).then(async (x) => ({ status: x.status, json: await x.json() }))
check("a tourist books the guide", r.json?.success === true, `${r.status} ${JSON.stringify(r.json)}`)

r = await call(tourist, "GET", "/api/bookings")
const booking = r.json?.bookings?.[0]
check("the tourist sees the booking, priced by the server", booking?.guide_id === guideId && Number(booking.total_price) === 90, JSON.stringify(r.json))

r = await call(local, "GET", "/api/bookings?as=guide")
check("the guide sees it too", r.json?.bookings?.some((b) => b.id === booking?.id && b.tourist_name === "Smoke tourist"), JSON.stringify(r.json))

r = await call(admin, "GET", "/api/bookings")
check("bookings are not mixed between users", !r.json?.bookings?.some((b) => b.id === booking?.id), JSON.stringify(r.json))

r = await call(tourist, "PATCH", `/api/bookings/${booking?.id}`, { status: "confirmed" })
check("a tourist cannot confirm", r.status === 403, r.status)
r = await call(local, "PATCH", `/api/bookings/${booking?.id}`, { status: "confirmed" })
check("the guide confirms", r.status === 200 && r.json?.booking?.status === "confirmed", `${r.status} ${JSON.stringify(r.json)}`)
r = await call(tourist, "PATCH", `/api/bookings/${booking?.id}`, { status: "cancelled" })
check("the tourist cancels", r.status === 200 && r.json?.booking?.status === "cancelled", `${r.status} ${JSON.stringify(r.json)}`)

r = await call(tourist, "POST", "/api/reviews", { guide_id: guideId, rating: 5, body: "Great walk" })
check("a tourist reviews a guide", r.status === 201, `${r.status} ${JSON.stringify(r.json)}`)

// ── Clean-up ──
if (uploadedUrl && process.env.AWS_ENDPOINT_URL_S3) {
  // Remove the test image (Neon object storage; credentials from the environment).
  const { S3Client, DeleteObjectCommand } = await import("@aws-sdk/client-s3")
  const bucket = process.env.STORAGE_BUCKET || "media"
  const key = new URL(uploadedUrl).pathname.split(`/${bucket}/`)[1]
  if (key) await new S3Client({ forcePathStyle: true }).send(new DeleteObjectCommand({ Bucket: bucket, Key: decodeURIComponent(key) }))
}
r = await call(admin, "DELETE", `/api/places/${placeId}`)
check("the admin archives the place", r.status === 204, r.status)
r = await call(null, "GET", `/api/places/${placeId}`)
check("archived places disappear", r.status === 404, r.status)

sql(`delete from app.reviews where user_id in ('${tourist.id}', '${local.id}', '${admin.id}');
     delete from app.bookings where tourist_id = '${tourist.id}';
     delete from app.places where id = '${placeId}';
     delete from auth.users where id in ('${tourist.id}', '${local.id}', '${admin.id}');`)

console.log(failed ? `\n${failed} check(s) failed.` : "\nAll API checks passed.")
process.exit(failed ? 1 : 0)
