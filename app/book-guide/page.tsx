import Link from "next/link"
import { StarIcon } from "lucide-react"
import { asAnon } from "@/lib/db"
import { t } from "@/lib/db/i18n"
import { listGuides } from "@/lib/guides"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

export const dynamic = "force-dynamic"

export default async function GuideListingPage({ searchParams }: { searchParams: Promise<{ city?: string; place?: string }> }) {
  const { city, place } = await searchParams
  const guides = await listGuides("fr", city ?? null)

  // Heading: the place or city the visitor came from, if any.
  const label = city || place
    ? await asAnon(async (db) => {
        const { rows } = await db.query(
          `select coalesce((select ${t("p.name")} from app.places p where p.id::text = $3),
                           (select ${t("c.name")} from app.cities c where c.slug = $2)) as label`,
          ["fr", city ?? null, place ?? null],
        )
        return rows[0]?.label as string | null
      })
    : null

  const query = new URLSearchParams()
  if (city) query.set("city", city)
  if (place) query.set("place", place)
  const qs = query.size ? `?${query}` : ""

  return (
    <div className="container mx-auto py-12">
      <h1 className="mb-2 text-center text-3xl font-bold">Find a Guide</h1>
      {label && <p className="mb-8 text-center text-gray-600">{place ? `For ${label}` : `In ${label}`}</p>}

      {guides.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {guides.map((g) => (
            <Card key={g.id}>
              <CardHeader className="flex flex-row items-center gap-4">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={g.photo_url ?? `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(g.name ?? "G")}`} alt={g.name ?? "Guide"} />
                  <AvatarFallback>{g.name?.charAt(0) ?? "G"}</AvatarFallback>
                </Avatar>
                <div>
                  <CardTitle className="text-lg">{g.name}</CardTitle>
                  <CardDescription>{g.languages.join(", ")}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {g.rating_avg !== null && (
                  <div className="mb-2 flex items-center">
                    <StarIcon className="mr-1 h-4 w-4 fill-yellow-400 text-yellow-400" />
                    <span>{Number(g.rating_avg).toFixed(1)} ({g.rating_count})</span>
                  </div>
                )}
                <p className="mb-4 line-clamp-4 text-sm text-gray-700">{g.bio}</p>
                <div className="flex justify-between text-sm">
                  <span>Visitors: {g.hourly_rate_tourist} DT/hour</span>
                  <span>Locals: {g.hourly_rate_local} DT/hour</span>
                </div>
              </CardContent>
              <CardFooter>
                <Button asChild className="w-full"><Link href={`/book-guide/${g.id}${qs}`}>Book This Guide</Link></Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : (
        <div className="py-12 text-center">
          <p className="mb-6 text-gray-500">No guides available for this location yet.</p>
          <Button asChild><Link href="/become-guide">Become a Guide</Link></Button>
        </div>
      )}
    </div>
  )
}
