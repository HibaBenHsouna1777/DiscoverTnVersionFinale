import { NextResponse } from "next/server"
import { handleRouteError } from "@/lib/auth/server"
import { langFrom } from "@/lib/db/i18n"
import { listGuides } from "@/lib/guides"

export const dynamic = "force-dynamic"

// Kept for the existing /guides/by-city page; same data as /api/guides?city_slug=.
export async function GET(req: Request) {
  try {
    const citySlug = new URL(req.url).searchParams.get("city_slug")
    if (!citySlug) return NextResponse.json({ error: "city_slug parameter is required" }, { status: 400 })
    return NextResponse.json({ guides: await listGuides(langFrom(req.url), citySlug) })
  } catch (err) {
    return handleRouteError(err)
  }
}
