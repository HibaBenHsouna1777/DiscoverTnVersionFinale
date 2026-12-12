import Link from "next/link"
import { PageHeader } from "@/components/content/cards"
import { listGovernorates, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function GovernoratesPage() {
  const governorates = await listGovernorates(SITE_LANG)
  const byRegion = new Map<string, typeof governorates>()
  for (const g of governorates) byRegion.set(g.region_slug, [...(byRegion.get(g.region_slug) ?? []), g])
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <PageHeader title="Governorates" subtitle="Tunisia's 24 governorates, by region." />
      <div className="space-y-8">
        {[...byRegion.entries()].map(([region, list]) => (
          <section key={region}>
            <h2 className="mb-3 text-xl font-semibold"><Link href={`/regions/${region}`} className="hover:underline">{list[0].region_name}</Link></h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {list.map((g) => (
                <Link key={g.slug} href={`/governorates/${g.slug}`} className="rounded-lg border bg-white p-4 hover:shadow">
                  <p className="font-medium">{g.name}</p>
                  <p className="text-xs text-muted-foreground">{g.city_count} cities</p>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
