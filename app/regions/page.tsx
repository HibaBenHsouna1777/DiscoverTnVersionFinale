import Link from "next/link"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { regions } from "@/lib/region-data"

export default function RegionsPage() {
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <h1 className="mb-8 text-3xl font-bold">Explore Regions</h1>
      <div className="grid gap-6 md:grid-cols-3">
        {regions.map((region) => (
          <Link key={region.slug} href={`/regions/${region.slug}`}>
            <Card className="h-full transition-shadow hover:shadow-lg">
              <CardHeader>
                <CardTitle>{region.name}</CardTitle>
                <CardDescription>{region.description}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
