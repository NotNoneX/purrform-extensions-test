// 官网扩展页用的公开数据，和签名目录一起部署到 Pages（不签名，只用于展示和排序）：
//
//   dist/stats.json                    每个 id 的下载量、近 7 / 30 天下载量、上架与更新时间、图标路径
//   dist/icons/<id>@<version>.png      最新版本清单 `icon` 指向的包内 PNG
//
//   GH_TOKEN=… bun tools/site-data.ts --catalog dist/catalog.v1.json --repository <owner>/<repo>
//       --out dist [--previous <stats.json>] [--now <unix>]
//
// 下载量来自 GitHub Releases 的资源下载次数（累计值），按版本记在 `releases` 里：
// prune.yml 删掉旧 Release 后，它的下载次数仍然算数。近期下载量靠每天一份快照相减得到，
// 所以 stats.yml 每天跑一次；快照保留 HISTORY_DAYS 天。

import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type CatalogEntry, type CatalogIndex, latestPublished, parseCatalog } from "./lib/catalog.ts"

export const STATS_FORMAT = "purrform.catalog-stats"
export const HISTORY_DAYS = 35
const DAY = 86_400
/** 与 Purrform 核 `scan_icon::ICON_MAX_BYTES` 一致。 */
export const ICON_MAX_BYTES = 64 * 1024
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export interface ExtensionStats {
  downloads: number
  recent_7d: number
  recent_30d: number
  first_published_unix: number
  updated_unix: number
  /** 相对 Pages 根目录的图标路径；没有 PNG 图标时为 null。 */
  icon: string | null
  /** 版本 → 该版本 Release 的累计下载次数（含已被删掉的 Release）。 */
  releases: Record<string, number>
  /** `[当天 0 点 UTC, 当时的累计下载量]`，旧的在前。 */
  history: [number, number][]
}

export interface Stats {
  format: typeof STATS_FORMAT
  format_version: 1
  generated_at_unix: number
  extensions: Record<string, ExtensionStats>
}

/** GitHub「列出 Release」接口里用到的字段。 */
export interface Release {
  tag_name: string
  published_at: string | null
  assets: { download_count: number }[]
}

export interface Tally {
  /** 版本 → 下载次数。 */
  releases: Record<string, number>
  first: number
  updated: number
}

/** 按 `<id>@<version>` 标签汇总每个 id 各版本的下载次数、首次与最近一次发布时间。其他标签忽略。 */
export function tallyReleases(releases: Release[]): Map<string, Tally> {
  const out = new Map<string, Tally>()
  for (const release of releases) {
    const at = release.tag_name.lastIndexOf("@")
    if (at <= 0 || !release.published_at) continue
    const id = release.tag_name.slice(0, at)
    const version = release.tag_name.slice(at + 1)
    const when = Math.floor(Date.parse(release.published_at) / 1000)
    const tally = out.get(id) ?? { releases: {}, first: when, updated: when }
    tally.releases[version] = release.assets.reduce((sum, asset) => sum + asset.download_count, 0)
    tally.first = Math.min(tally.first, when)
    tally.updated = Math.max(tally.updated, when)
    out.set(id, tally)
  }
  return out
}

/** 上一份记下的各版本下载次数与这次读到的合并：取较大值，已删掉的 Release 保留旧值。 */
export function mergeReleases(before: Record<string, number>, now: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...before }
  for (const [version, count] of Object.entries(now)) out[version] = Math.max(count, out[version] ?? 0)
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
}

/**
 * 近 `days` 天的下载量：现在的累计值减去 `days` 天前那份快照。
 * 没有那么早的快照时，上架不满 `days` 天的全算近期，否则用最早的快照估算。
 */
export function recent(history: [number, number][], total: number, first: number, now: number, days: number): number {
  const cutoff = now - days * DAY
  const before = history.filter(([day]) => day <= cutoff).at(-1)
  const baseline = before ? before[1] : first >= cutoff ? 0 : (history[0]?.[1] ?? total)
  return Math.max(0, total - baseline)
}

/** 下一份统计：每个 id 记一份今天的快照（同一天覆盖），丢掉 HISTORY_DAYS 天以前的。 */
export function nextStats(
  ids: string[],
  tallies: Map<string, Tally>,
  icons: Map<string, string>,
  previous: Stats | null,
  now: number,
): Stats {
  const today = now - (now % DAY)
  const extensions: Record<string, ExtensionStats> = {}
  for (const id of [...ids].sort()) {
    const before = previous?.extensions[id]
    const tally = tallies.get(id) ?? { releases: {}, first: now, updated: now }
    const releases = mergeReleases(before?.releases ?? {}, tally.releases)
    const downloads = Object.values(releases).reduce((sum, count) => sum + count, 0)
    const first = Math.min(tally.first, before?.first_published_unix ?? tally.first)
    const history = (before?.history ?? []).filter(([day]) => day < today && day >= today - HISTORY_DAYS * DAY)
    extensions[id] = {
      downloads,
      recent_7d: recent(history, downloads, first, now, 7),
      recent_30d: recent(history, downloads, first, now, 30),
      first_published_unix: first,
      updated_unix: tally.updated,
      icon: icons.get(id) ?? null,
      releases,
      history: [...history, [today, downloads]],
    }
  }
  return { format: STATS_FORMAT, format_version: 1, generated_at_unix: now, extensions }
}

/** 读取上一份统计；格式不对就当作没有（统计只影响排序，不该让发布失败）。 */
export function parseStats(text: string): Stats | null {
  try {
    const stats = JSON.parse(text) as Partial<Stats>
    if (stats.format !== STATS_FORMAT || stats.format_version !== 1 || typeof stats.extensions !== "object") return null
    return stats as Stats
  } catch {
    return null
  }
}

/** 包 JSON 里清单 `icon` 指向的 PNG 字节；不是 PNG 或超过上限时为 null。 */
export function iconOf(packageJson: string): Uint8Array | null {
  const document = JSON.parse(packageJson) as { manifest?: { icon?: unknown }; assets?: Record<string, string> }
  const icon = document.manifest?.icon
  if (typeof icon !== "string" || !icon.endsWith(".png")) return null
  const b64 = document.assets?.[icon]
  if (typeof b64 !== "string") return null
  const bytes = new Uint8Array(Buffer.from(b64, "base64"))
  if (bytes.length > ICON_MAX_BYTES || !PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return null
  return bytes
}

/** 每个 id 的最新条目（插件和主题）。 */
export function latestEntries(index: CatalogIndex): CatalogEntry[] {
  const ids = new Set([...index.plugins, ...index.themes].map((entry) => entry.manifest.id))
  return [...ids].sort().map((id) => latestPublished(index, id)!)
}

async function fetchReleases(repository: string, token: string | undefined): Promise<Release[]> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" }
  if (token) headers.authorization = `Bearer ${token}`
  const all: Release[] = []
  for (let page = 1; page <= 50; page++) {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, { headers })
    if (!response.ok) throw new Error(`listing releases: HTTP ${response.status}`)
    const batch = (await response.json()) as Release[]
    all.push(...batch)
    if (batch.length < 100) return all
  }
  throw new Error("listing releases: more than 5000 releases")
}

/** 下载包并核对目录里的 SHA-256，再取出图标；任何一步失败都只是没有图标。 */
async function fetchIcon(entry: CatalogEntry): Promise<Uint8Array | null> {
  try {
    const response = await fetch(entry.package, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length !== entry.size || createHash("sha256").update(bytes).digest("hex") !== entry.sha256) return null
    return iconOf(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

async function run(): Promise<number> {
  const { values } = parseArgs({
    options: {
      catalog: { type: "string" },
      repository: { type: "string" },
      out: { type: "string" },
      previous: { type: "string" },
      now: { type: "string" },
    },
  })
  if (!values.catalog || !values.repository || !values.out) {
    console.error("usage: site-data.ts --catalog <catalog.v1.json> --repository <owner>/<repo> --out <dir> [--previous <stats.json>]")
    return 2
  }
  const now = values.now ? Number(values.now) : Math.floor(Date.now() / 1000)
  if (!Number.isSafeInteger(now)) throw new Error("--now must be an integer")
  const index = await parseCatalog(await Bun.file(values.catalog).text())
  const previous = values.previous && (await Bun.file(values.previous).exists()) ? parseStats(await Bun.file(values.previous).text()) : null
  const entries = latestEntries(index)
  const icons = new Map<string, string>()
  mkdirSync(join(values.out, "icons"), { recursive: true })
  for (const entry of entries) {
    const png = await fetchIcon(entry)
    if (!png) continue
    const path = `icons/${entry.manifest.id}@${entry.manifest.version}.png`
    writeFileSync(join(values.out, path), png)
    icons.set(entry.manifest.id, path)
  }
  const tallies = tallyReleases(await fetchReleases(values.repository, process.env.GH_TOKEN))
  const stats = nextStats(entries.map((e) => e.manifest.id), tallies, icons, previous, now)
  writeFileSync(join(values.out, "stats.json"), `${JSON.stringify(stats)}\n`)
  console.error(`stats for ${entries.length} ids, ${icons.size} icons`)
  return 0
}

if (import.meta.main) {
  run().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(`error: ${error instanceof Error ? error.message : String(error)}`)
      process.exit(1)
    },
  )
}
