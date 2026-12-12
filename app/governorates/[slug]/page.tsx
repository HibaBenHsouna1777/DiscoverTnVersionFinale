import { notFound } from "next/navigation"
import { CityGrid, PageHeader } from "@/components/content/cards"
import { getGovernorate, listCities, SITE_LANG } from "@/lib/content"

export const revalidate = 600

export default async function GovernoratePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const gov = await getGovernorate(SITE_LANG, slug)
  if (!gov) notFound()
  const cities = await listCities(SITE_LANG, { governorate: slug })
  return (
    <div className="container mx-auto px-4 pb-12 pt-24">
      <PageHeader title={`${gov.name} governorate`} crumbs={[{ href: "/regions", label: "Regions" }, { href: `/regions/${gov.region_slug}`, label: gov.region_name }]} />
      <CityGrid cities={cities} />
    </div>
  )
}
