import Link from "next/link"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/content/cards"
import { listGovernorates, listRegions, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function RegionsPage() {
  const [regions, governorates] = await Promise.all([listRegions(SITE_LANG), listGovernorates(SITE_LANG)])
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <PageHeader title="Explore Regions" subtitle="Tunisia's seven regions, from the green north-west to the Sahara." />
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {regions.map((r) => (
          <Link key={r.slug} href={`/regions/${r.slug}`}>
            <Card className="h-full transition-shadow hover:shadow-lg">
              <CardHeader>
                <CardTitle>{r.name}</CardTitle>
                {r.description && <CardDescription>{r.description}</CardDescription>}
                <p className="text-sm text-muted-foreground">
                  {governorates.filter((g) => g.region_slug === r.slug).map((g) => g.name).join(", ")}
                </p>
                <p className="text-xs text-muted-foreground">{r.city_count} cities · {r.place_count} places</p>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
