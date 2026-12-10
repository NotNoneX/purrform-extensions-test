// 生成下一份目录索引（`license-tool sign-catalog` 要签的载荷），
// 来源是上一份目录加上新发布的包。
//
//   bun tools/build-catalog.ts --repository <owner>/<repo> --out <index.json>
//       [--previous <catalog.v1.json>] [--public-key <b64url>]
//       [--package <file>]… [--drop <id>]… [--keep 3] [--now <unix>] [--days 30]
//       [--kind community|official]
//
// 没有 --package 时只给原有条目换新序号和过期时间（resign.yml）。
// --drop 下架某个 id 的全部版本（维护者决定；吊销有害版本是 revocations.json 的事）。
// --kind official 只收 `app.purrform.*`，有效期默认 120 天；社区目录仍拒收这个前缀，有效期仍是 30 天。
// 两份目录的序号各自从自己的上一份加 1。

import { writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import {
  type CatalogEntry,
  type CatalogIndex,
  FORMAT_VERSION,
  type Localized,
  emptyIndex,
  packageUrl,
  parseCatalog,
} from "./lib/catalog.ts"
import { type PackedFile, readPackage } from "./lib/package.ts"
import { RESERVED_PREFIX, isOfficialId, isReservedId } from "./lib/projects.ts"
import { compareVersions } from "./lib/semver.ts"

export const DEFAULT_KEEP = 3
export const DEFAULT_LIFETIME_DAYS = 30
/** 官方目录有效期。社区目录仍用 DEFAULT_LIFETIME_DAYS。 */
export const OFFICIAL_LIFETIME_DAYS = 120

export type CatalogKind = "community" | "official"
const DAY_SECONDS = 24 * 60 * 60
const SUMMARY_LOCALES = ["en", "zh-Hans"]

export interface BuildOptions {
  repository: string
  now: number
  keep?: number
  lifetimeDays?: number
  /** 要去掉其原有条目的 id。 */
  drop?: string[]
  /** 缺省是社区目录。 */
  kind?: CatalogKind
}

/** 目录摘要取自清单描述：en 和 zh-Hans，没有中文时退回 en。 */
export function summaryOf(manifest: Record<string, unknown>): Localized {
  const description = (manifest.description ?? {}) as Localized
  const fallback = description.en ?? Object.values(description)[0] ?? ""
  return Object.fromEntries(SUMMARY_LOCALES.map((locale) => [locale, description[locale] ?? fallback]))
}

export function entryFor(packed: PackedFile, repository: string): CatalogEntry {
  const { id, version } = packed.manifest
  return {
    manifest: packed.manifest,
    sha256: packed.sha256,
    size: packed.size,
    package: packageUrl(repository, id, version, packed.ext),
    summary: summaryOf(packed.manifest),
  }
}

function acceptId(id: string, kind: CatalogKind): void {
  if (kind === "official") {
    if (!isOfficialId(id)) throw new Error(`${id}: official catalog only lists ids under ${RESERVED_PREFIX}`)
    return
  }
  if (isReservedId(id)) throw new Error(`${id}: ids under app.purrform. are reserved`)
}

/** 把 `added` 加进 `entries`；同一个 id 和版本出现两次是错误。 */
export function mergeEntries(entries: CatalogEntry[], added: CatalogEntry[], kind: CatalogKind = "community"): CatalogEntry[] {
  for (const entry of entries) acceptId(entry.manifest.id, kind)
  const seen = new Set(entries.map((entry) => `${entry.manifest.id}@${entry.manifest.version}`))
  const merged = [...entries]
  for (const entry of added) {
    acceptId(entry.manifest.id, kind)
    const key = `${entry.manifest.id}@${entry.manifest.version}`
    if (seen.has(key)) throw new Error(`${key} is already in the catalog; publish a new version instead`)
    seen.add(key)
    merged.push(entry)
  }
  return merged
}

/** 每个 id 保留最新的 `keep` 个版本，先按 id 再按最新在前排序。 */
export function keepLatest(entries: CatalogEntry[], keep: number): CatalogEntry[] {
  const byId = new Map<string, CatalogEntry[]>()
  for (const entry of entries) {
    const list = byId.get(entry.manifest.id) ?? []
    list.push(entry)
    byId.set(entry.manifest.id, list)
  }
  return [...byId.keys()].sort().flatMap((id) =>
    byId
      .get(id)!
      .sort((a, b) => compareVersions(b.manifest.version, a.manifest.version))
      .slice(0, keep),
  )
}

/** 下一份索引：原有条目加上 `packages`，序号 + 1，过期时间重新计算。 */
export function buildIndex(previous: CatalogIndex, packages: PackedFile[], options: BuildOptions): CatalogIndex {
  const kind = options.kind ?? "community"
  if (kind !== "community" && kind !== "official") throw new Error("kind must be community or official")
  const keep = options.keep ?? DEFAULT_KEEP
  const lifetimeDays = options.lifetimeDays ?? (kind === "official" ? OFFICIAL_LIFETIME_DAYS : DEFAULT_LIFETIME_DAYS)
  const lifetime = lifetimeDays * DAY_SECONDS
  if (!Number.isInteger(keep) || keep < 1) throw new Error("keep must be a positive integer")
  const dropped = new Set(options.drop ?? [])
  const listed = (entries: CatalogEntry[]) => entries.filter((entry) => !dropped.has(entry.manifest.id))
  const plugins = packages.filter((p) => !p.isTheme).map((p) => entryFor(p, options.repository))
  const themes = packages.filter((p) => p.isTheme).map((p) => entryFor(p, options.repository))
  return {
    format_version: FORMAT_VERSION,
    sequence: previous.sequence + 1,
    generated_at_unix: options.now,
    expires_at_unix: options.now + lifetime,
    plugins: keepLatest(mergeEntries(listed(previous.plugins), plugins, kind), keep),
    themes: keepLatest(mergeEntries(listed(previous.themes), themes, kind), keep),
    // 吊销来自主密钥签过的 revocations.json，不从这里来。
    revoked: [],
  }
}

function integer(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new Error(`--${name} must be an integer`)
  return parsed
}

async function run(): Promise<number> {
  const { values } = parseArgs({
    options: {
      repository: { type: "string" },
      previous: { type: "string" },
      "public-key": { type: "string" },
      package: { type: "string", multiple: true, default: [] },
      drop: { type: "string", multiple: true, default: [] },
      keep: { type: "string" },
      now: { type: "string" },
      days: { type: "string" },
      kind: { type: "string", default: "community" },
      out: { type: "string" },
    },
  })
  if (!values.repository || !values.out) {
    console.error("usage: build-catalog.ts --repository <owner>/<repo> --out <index.json> [--kind community|official] [--previous <file>] [--package <file>]…")
    return 2
  }
  if (values.kind !== "community" && values.kind !== "official") throw new Error("--kind must be community or official")
  const previous = values.previous
    ? await parseCatalog(await Bun.file(values.previous).text(), values["public-key"] || undefined)
    : emptyIndex()
  const index = buildIndex(previous, values.package!.map(readPackage), {
    repository: values.repository,
    now: integer(values.now, Math.floor(Date.now() / 1000), "now"),
    keep: integer(values.keep, DEFAULT_KEEP, "keep"),
    lifetimeDays: integer(values.days, values.kind === "official" ? OFFICIAL_LIFETIME_DAYS : DEFAULT_LIFETIME_DAYS, "days"),
    drop: values.drop,
    kind: values.kind,
  })
  writeFileSync(values.out, `${JSON.stringify(index, null, 2)}\n`)
  console.error(`catalog sequence ${index.sequence}: ${index.plugins.length} plugin and ${index.themes.length} theme entries`)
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
