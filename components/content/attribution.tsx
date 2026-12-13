import type { MediaItem, Source } from "@/lib/content"

// Credits required by the open-data licences: OpenStreetMap (ODbL) needs
// "© OpenStreetMap contributors", Wikipedia text (CC BY-SA) a link to the
// article, and each Commons photo its author and licence.

const LABELS: Record<string, string> = {
  osm: "© OpenStreetMap contributors",
  wikidata: "Wikidata",
  wikipedia: "Wikipedia",
}

export function Sources({ sources, photos = [] }: { sources: Source[]; photos?: Pick<MediaItem, "id" | "url" | "license" | "author">[] }) {
  const credited = photos.filter((p) => p.url.includes("wikimedia.org") && (p.author || p.license))
  const shown = sources.filter((s) => LABELS[s.source])
  if (!shown.length && !credited.length) return null
  return (
    <div className="space-y-1 border-t pt-4 text-xs text-muted-foreground">
      {shown.length > 0 && (
        <p>
          Sources:{" "}
          {shown.map((s, i) => (
            <span key={`${s.source}${s.url}`}>
              {i > 0 && " · "}
              {s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="hover:underline">{LABELS[s.source]}</a> : LABELS[s.source]}
              {s.license && s.source !== "osm" ? ` (${s.license})` : s.source === "osm" ? " (ODbL)" : ""}
            </span>
          ))}
        </p>
      )}
      {credited.length > 0 && (
        <p>
          {credited.length === 1 ? "Photo" : "Photos"}:{" "}
          {credited.map((p, i) => <span key={p.id}>{i > 0 && "; "}{photoCredit(p)}</span>)}, via Wikimedia Commons
        </p>
      )}
    </div>
  )
}

export const photoCredit = (p: { license: string | null; author: string | null }) =>
  [p.author, p.license].filter(Boolean).join(", ")
