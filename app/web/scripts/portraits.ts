// Makes src/assets/portraits/<id>.webp for each candidate in config/candidates.yaml who has no file.
//
// The image comes from config/portraits.yaml (`image_urls`) when it names one for the candidate, else from the lead
// image of their French Wikipedia article (the title in config/sources.yaml), else from the image of their Wikidata
// item. scripts/portrait_crop.py finds the face and crops it. A candidate for whom nothing is found, or whose image has
// no face, is added to `no_portrait` in config/portraits.yaml with the reason, and the UI shows their initials.
//
// Run it with `moon run web:portraits`; the Live workflow runs it after a field change adds a candidate. It never
// touches an existing file unless `--refresh <id>[,<id>...]` names it, and `--pending` only prints the ids it would
// work on, one a line, changing nothing. Needs Python with scripts/requirements.txt
// (`PORTRAIT_PYTHON` names the interpreter, `python3` by default).

import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const ROOT = new URL("../../../", import.meta.url)
const PORTRAITS = new URL("../src/assets/portraits/", import.meta.url)
const CROP = fileURLToPath(new URL("./portrait_crop.py", import.meta.url))
const CONFIG = new URL("config/portraits.yaml", ROOT)
const USER_AGENT = "fr2027-forecaster (https://github.com/Hebilicious/fr2027-forecaster)"
const IMAGE_WIDTH = 1200

interface PortraitsConfig {
  image_urls?: Record<string, string>
  no_portrait?: Record<string, string>
}

const readYaml = <T>(path: string): T => parse(readFileSync(new URL(path, ROOT), "utf8")) as T

const candidates = readYaml<{ candidates: { id: string }[] }>("config/candidates.yaml").candidates.map((c) => c.id)
const titles = readYaml<{ candidates: Record<string, { wikipedia: string | null }> }>("config/sources.yaml").candidates
const config = readYaml<PortraitsConfig>("config/portraits.yaml")
const imageUrls = config.image_urls ?? {}
const noPortrait = config.no_portrait ?? {}

const refresh = new Set(
  (process.argv.includes("--refresh") ? (process.argv[process.argv.indexOf("--refresh") + 1] ?? "") : "")
    .split(",")
    .filter(Boolean),
)

async function get(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, redirect: "follow" })
    if (response.ok || attempt === 4 || ![429, 500, 502, 503, 504].includes(response.status)) return response
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt))
  }
}

async function json<T>(url: URL): Promise<T> {
  const response = await get(url.toString())
  if (!response.ok) throw new Error(`${url.host} answered ${response.status}`)
  return (await response.json()) as T
}

interface PageImages {
  query?: {
    pages: Record<string, { missing?: string; thumbnail?: { source: string }; pageprops?: { wikibase_item?: string } }>
  }
}

/** The lead image of a French Wikipedia article, else the image of its Wikidata item (P18); null when neither exists. */
async function wikipediaImage(title: string): Promise<string | null> {
  const api = new URL("https://fr.wikipedia.org/w/api.php")
  api.search = new URLSearchParams({
    action: "query",
    format: "json",
    redirects: "1",
    prop: "pageimages|pageprops",
    ppprop: "wikibase_item",
    piprop: "thumbnail",
    pithumbsize: String(IMAGE_WIDTH),
    titles: title.replaceAll("_", " "),
  }).toString()
  const page = Object.values((await json<PageImages>(api)).query?.pages ?? {})[0]
  if (!page || page.missing !== undefined) return null
  if (page.thumbnail) return page.thumbnail.source

  const item = page.pageprops?.wikibase_item
  if (!item) return null
  const wikidata = new URL("https://www.wikidata.org/w/api.php")
  wikidata.search = new URLSearchParams({
    action: "wbgetclaims",
    format: "json",
    entity: item,
    property: "P18",
  }).toString()
  const claims = await json<{ claims?: { P18?: { mainsnak: { datavalue?: { value: string } } }[] } }>(wikidata)
  const file = claims.claims?.P18?.[0]?.mainsnak.datavalue?.value
  return file
    ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replaceAll(" ", "_"))}?width=${IMAGE_WIDTH}`
    : null
}

/** Why no portrait was made, or null once the file is written. */
async function makePortrait(id: string, dir: string): Promise<string | null> {
  const title = titles[id]?.wikipedia ?? null
  let url = imageUrls[id] ?? null
  if (!url && title) url = await wikipediaImage(title)
  if (!url) {
    return title
      ? "No image on the French Wikipedia article or its Wikidata item."
      : "No French Wikipedia article, and no image address in config/portraits.yaml."
  }
  const response = await get(url)
  if (!response.ok) return `The image at ${url} answered ${response.status}.`
  const original = join(dir, id)
  writeFileSync(original, Buffer.from(await response.arrayBuffer()))
  const python = process.env["PORTRAIT_PYTHON"] ?? "python3"
  try {
    execFileSync(python, [CROP, original, fileURLToPath(new URL(`${id}.webp`, PORTRAITS))], {
      stdio: ["ignore", "inherit", "pipe"],
    })
    console.log(`${id}: portrait from ${url}`)
    return null
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status === 2) return `No face found in the image at ${url}.`
    throw error
  }
}

/** Lists `id` under `no_portrait` in config/portraits.yaml, keeping the rest of the file as it is. */
function recordNoPortrait(id: string, reason: string): void {
  const line = `  ${id}: ${JSON.stringify(reason)}\n`
  let text = readFileSync(CONFIG, "utf8")
  text = /^no_portrait: \{\}\s*$/m.test(text)
    ? text.replace(/^no_portrait: \{\}\s*$/m, `no_portrait:\n${line.trimEnd()}`)
    : `${text.trimEnd()}\n${line.trimEnd()}`
  writeFileSync(CONFIG, `${text}\n`)
}

const has = (id: string) => existsSync(new URL(`${id}.webp`, PORTRAITS))
const pending = candidates.filter((id) => !has(id) && (!(id in noPortrait) || id in imageUrls))
if (process.argv.includes("--pending")) {
  for (const id of pending) console.log(id)
  process.exit(0)
}

const dir = mkdtempSync(join(tmpdir(), "portraits-"))
let failed = false
try {
  for (const id of candidates) {
    if (!refresh.has(id) && !pending.includes(id)) continue
    const existing = has(id)
    try {
      const reason = await makePortrait(id, dir)
      if (reason !== null && !existing) {
        console.warn(`${id}: ${reason} Initials will show.`)
        if (!(id in noPortrait)) recordNoPortrait(id, reason)
      } else if (reason !== null) {
        console.warn(`${id}: ${reason} The existing portrait stays.`)
      }
    } catch (error) {
      // A network failure is not a finding: leave the candidate for the next run.
      failed = true
      console.error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
if (failed) process.exitCode = 1
