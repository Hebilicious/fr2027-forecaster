import { readFileSync } from "node:fs"
import { parse } from "yaml"
import { describe, expect, it } from "vitest"
import { initials, portrait } from "./portraits"

const root = new URL("../../../config/", import.meta.url)
const read = (name: string) => parse(readFileSync(new URL(name, root), "utf8")) as Record<string, unknown>

const field = read("candidates.yaml") as { candidates: { id: string }[] }
const noPortrait = (read("portraits.yaml").no_portrait ?? {}) as Record<string, string>
const files = Object.keys(import.meta.glob("./assets/portraits/*.webp")).map((path) =>
  path.replace("./assets/portraits/", "").replace(".webp", ""),
)

describe("portraits", () => {
  it("gives every candidate in config/candidates.yaml a portrait, or lists them in config/portraits.yaml", () => {
    const missing = field.candidates.map((c) => c.id).filter((id) => !files.includes(id) && !(id in noPortrait))
    expect(missing, "run `moon run web:portraits`, or list the id under no_portrait in config/portraits.yaml").toEqual(
      [],
    )
  })

  it("lists nobody who has a portrait, or who is not a candidate", () => {
    const ids = new Set(field.candidates.map((c) => c.id))
    for (const id of Object.keys(noPortrait)) {
      expect(files, `${id} has a portrait file and a no_portrait entry`).not.toContain(id)
      expect(ids.has(id), `${id} is not in config/candidates.yaml`).toBe(true)
    }
  })

  it("has a candidate for every portrait file", () => {
    const ids = new Set(field.candidates.map((c) => c.id))
    expect(files.filter((id) => !ids.has(id))).toEqual([])
  })

  it("returns the image when the file exists, and null when it does not", () => {
    for (const id of files) expect(portrait(id)?.src).toBeTruthy()
    expect(portrait("nobody")).toBeNull()
  })

  it("takes initials from the first and last words", () => {
    expect(initials("Selma Labib")).toBe("SL")
    expect(initials("Dominique de Villepin")).toBe("DV")
    expect(initials("Madonna")).toBe("M")
  })
})
