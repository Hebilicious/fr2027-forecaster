// Candidates' portraits: one 144 px square WebP per candidate at src/assets/portraits/<id>.webp,
// cropped around the face by scripts/portrait_crop.py. `moon run web:portraits` makes the files
// (the Live workflow runs it whenever a field change adds a candidate). The UI shows them in
// black and white. Someone without a file shows initials; config/portraits.yaml lists who.

const files = import.meta.glob<string>("./assets/portraits/*.webp", { eager: true, import: "default" })

export interface Portrait {
  readonly src: string
}

/** The candidate's portrait, or `null` when there is no file for them. */
export function portrait(candidateId: string): Portrait | null {
  const src = files[`./assets/portraits/${candidateId}.webp`]
  return src ? { src } : null
}

/** Two initials for a candidate without a portrait: the first and the last word of the name. */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? ""
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : ""
  return (first + last).toUpperCase()
}
