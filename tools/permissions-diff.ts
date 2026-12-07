// 把项目的权限和声明与它最新已发布版本比较，并打印
// 拉取请求作业摘要用的 Markdown。
//
//   bun tools/permissions-diff.ts --dir extensions/<id> [--catalog <catalog.v1.json>]
//
// 没有目录（或该 id 还没发布）时，每一项都算新增。

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type CatalogIndex, emptyIndex, latestPublished, parseCatalog } from "./lib/catalog.ts"
import { CATEGORIES, projectOf } from "./lib/projects.ts"

type Manifest = Record<string, unknown>

/** 审查者必须读代码才能判断的能力（发送输入、动文件、监视系统）。 */
export const SENSITIVE = new Set([
  "send_keys",
  "insert_text",
  "replace_selection",
  "clipboard_read",
  "clipboard_watch",
  "manage_files",
  "run_shortcut",
  "launch_app",
  "app_events",
  "system_events",
  "selection_live",
  "finder_selection",
])

export interface FacetDiff {
  label: string
  added: string[]
  removed: string[]
  kept: string[]
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function record(value: unknown): Manifest {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Manifest) : {}
}

function oauthFacet(manifest: Manifest): string[] {
  return (Array.isArray(manifest.oauth) ? manifest.oauth : []).map((raw) => {
    const provider = record(raw)
    const urls = ["authorize_url", "device_authorization_url", "token_url"]
      .map((key) => provider[key])
      .filter((url): url is string => typeof url === "string")
      .map((url) => URL.canParse(url) ? new URL(url).host : url)
    return `${String(provider.id)} (${[...new Set(urls)].join(", ")})`
  })
}

/** 清单里每个受审查的方面，表示成字符串列表。 */
export function facets(manifest: Manifest): Record<string, string[]> {
  const declares = record(manifest.declares)
  const contributes = record(manifest.contributes)
  const flags = (["processes", "native"] as const).filter((flag) => declares[flag] === true)
  return {
    permissions: strings(manifest.permissions),
    "declares.network": strings(declares.network),
    "declares.files": strings(declares.files),
    "declares (processes / native)": flags,
    oauth: oauthFacet(manifest),
    "contributes.events": (Array.isArray(contributes.events) ? contributes.events : []).map((event) =>
      JSON.stringify(record(event).on ?? event),
    ),
  }
}

export function diffManifests(current: Manifest, published: Manifest | undefined): FacetDiff[] {
  const now = facets(current)
  const before = published ? facets(published) : {}
  return Object.entries(now).map(([label, values]) => {
    const old = new Set(before[label] ?? [])
    const next = new Set(values)
    return {
      label,
      added: values.filter((value) => !old.has(value)),
      removed: [...old].filter((value) => !next.has(value)),
      kept: values.filter((value) => old.has(value)),
    }
  })
}

function mark(value: string, label: string): string {
  return label === "permissions" && SENSITIVE.has(value) ? `\`${value}\` ⚠️` : `\`${value}\``
}

function facetLine(diff: FacetDiff): string {
  const parts = [
    ...diff.added.map((value) => `➕ ${mark(value, diff.label)}`),
    ...diff.removed.map((value) => `➖ ~~${value}~~`),
    ...diff.kept.map((value) => mark(value, diff.label)),
  ]
  return `| ${diff.label} | ${parts.length > 0 ? parts.join("<br>") : "—"} |`
}

/** 给作业摘要的 Markdown。 */
export function renderMarkdown(dir: string, current: Manifest, published: Manifest | undefined): string {
  const lines = [`### ${dir}`, ""]
  const version = String(current.version)
  lines.push(published ? `Version ${String(published.version)} → **${version}**` : `New project, first version **${version}**`)
  lines.push("")
  if (dir.startsWith("themes/")) return [...lines, "Themes carry no code and no permissions.", ""].join("\n")
  const diffs = diffManifests(current, published)
  const grew = diffs.some((diff) => diff.added.length > 0)
  lines.push(grew && published ? "> [!WARNING]\n> This version asks for more than the published one. Review the new entries.\n" : "")
  lines.push("| Facet | Entries |", "| --- | --- |", ...diffs.map(facetLine), "")
  lines.push("➕ new since the published version · ➖ dropped · ⚠️ read the code that uses it", "")
  return lines.join("\n")
}

async function loadCatalog(path: string | undefined): Promise<CatalogIndex> {
  if (!path || !existsSync(path)) return emptyIndex()
  return parseCatalog(readFileSync(path, "utf8"))
}

async function run(): Promise<number> {
  const { values } = parseArgs({ options: { dir: { type: "string" }, catalog: { type: "string" } } })
  const ref = values.dir ? projectOf(`${values.dir.replace(/\/+$/, "")}/`) : null
  if (!ref) {
    console.error("usage: permissions-diff.ts --dir <category>/<id> [--catalog <catalog.v1.json>]")
    return 2
  }
  const current = JSON.parse(readFileSync(join(ref.dir, CATEGORIES[ref.category].manifest), "utf8")) as Manifest
  const published = latestPublished(await loadCatalog(values.catalog), ref.id)?.manifest
  console.log(renderMarkdown(ref.dir, current, published))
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
