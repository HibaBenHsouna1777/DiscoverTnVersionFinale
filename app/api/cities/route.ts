import { NextResponse } from "next/server"
import { langFrom } from "@/lib/db/i18n"
import { listCities, searchCities } from "@/lib/content"

// Reads query parameters, so it is rendered per request; responses are small and indexed.
export const dynamic = "force-dynamic"

// GET /api/cities?region_slug=centre-est&lang=en  |  /api/cities?q=carth (name search, max 10)
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    const lang = langFrom(request.url)
    const q = params.get("q")?.trim().slice(0, 100)
    const rows = q
      ? await searchCities(lang, q)
      : await listCities(lang, { region: params.get("region_slug") })
    return NextResponse.json(rows)
  } catch (error) {
    console.error("cities:", error)
    return NextResponse.json({ error: "Failed to fetch cities" }, { status: 500 })
  }
}
