export type Lang = "ar" | "fr" | "en"

/** Picks the language from ?lang=..., defaulting to French. */
export function langFrom(url: string): Lang {
  const l = new URL(url).searchParams.get("lang")
  return l === "ar" || l === "en" ? l : "fr"
}

/** SQL for one language of an i18n column, falling back to the others. $1 must be the language. */
export const t = (column: string) =>
  `coalesce(${column}->>$1, ${column}->>'fr', ${column}->>'en', ${column}->>'ar')`
