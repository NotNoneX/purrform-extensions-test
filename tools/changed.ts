// 列出一次改动碰到的项目。
//
//   bun tools/changed.ts --mode pr      --base <sha> [--head HEAD]
//   bun tools/changed.ts --mode pending [--catalog <catalog.v1.json>] [--public-key <b64url>]
//       [--official-catalog <official/catalog.v1.json>] [--official-public-key <b64url>]
//   bun tools/changed.ts --mode dir     --dir extensions/<id>
//       --dir 也可以是 actions/<id>、themes/<id>、official/extensions/<id>、official/actions/<id>
//
// 在 stdout 打印项目的 JSON 数组；消息走 stderr。每个项目带 `official`。
// `pr`：要么只改一个社区项目，要么只改一个或多个官方项目（都在 `official/` 下），
// 不能两边都改，项目外也不能动。完全没碰到项目的拉取请求是给维护者的仓库改动
// （CODEOWNERS），这里列出空。
// `pending` 列出清单 id@version 还没进对应已发布目录的每个项目：社区项目对社区目录，
// 官方项目对官方目录。publish.yml 用它而不是 git diff，这样被取消或失败的那次运行
// 会被下一次再捡起来。

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type CatalogIndex, emptyIndex, parseCatalog } from "./lib/catalog.ts"
import {
  CATEGORIES,
  OFFICIAL_CATEGORIES,
  RESERVED_PREFIX,
  type Category,
  type PackageExt,
  type ProjectRef,
  isAllowedProjectFile,
  isOfficialId,
  isReservedId,
  isValidId,
  projectOf,
} from "./lib/projects.ts"

export interface Change {
  /** git status 字母：A、M、D、T …… */
  status: string
  path: string
}

export interface ChangedProject {
  category: Category
  id: string
  dir: string
  ext: PackageExt
  manifest: string
  official: boolean
}

export interface ChangeReport {
  projects: ChangedProject[]
  errors: string[]
}

/** 解析 `git diff --name-status --no-renames -z` 的输出。 */
export function parseNameStatus(raw: string): Change[] {
  const fields = raw.split("\0").filter((field) => field.length > 0)
  const changes: Change[] = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    changes.push({ status: fields[i]!.charAt(0), path: fields[i + 1]! })
  }
  return changes
}

function describe(category: Category, id: string, official: boolean): ChangedProject {
  const info = CATEGORIES[category]
  const dir = official ? `official/${category}/${id}` : `${category}/${id}`
  return { category, id, dir, ext: info.ext, manifest: `${dir}/${info.manifest}`, official }
}

function describeRef(ref: ProjectRef): ChangedProject {
  return describe(ref.category, ref.id, ref.official)
}

function idErrors(id: string, dir: string, official: boolean): string[] {
  if (!isValidId(id)) return [`${dir}: "${id}" is not a reverse-DNS id (three or more parts of a-z, 0-9 and -)`]
  if (official) {
    if (!isOfficialId(id)) return [`${dir}: official ids must start with ${RESERVED_PREFIX}`]
    return []
  }
  if (isReservedId(id)) return [`${dir}: ids under app.purrform. are reserved for Purrform`]
  return []
}

function outsideError(official: boolean, projects: ChangedProject[], outside: string[]): string {
  const scope = official ? "official/" : projects[0]!.dir
  return `files outside ${scope} belong in a separate pull request: ${outside.join(", ")}`
}

/** 按「社区一个项目，或只改官方项目」检查拉取请求的改动。 */
export function checkPullRequest(changes: Change[]): ChangeReport {
  const errors: string[] = []
  const touched = new Map<string, ChangedProject>()
  const outside: string[] = []
  for (const change of changes) {
    const ref = projectOf(change.path)
    if (!ref) {
      outside.push(change.path)
      continue
    }
    if (!touched.has(ref.dir)) touched.set(ref.dir, describeRef(ref))
    if (change.status !== "D" && !isAllowedProjectFile(ref.inner)) {
      errors.push(`${change.path}: this file type is not accepted in a project`)
    }
    if (change.status === "D" && ref.inner === CATEGORIES[ref.category].manifest) {
      errors.push(`${change.path}: removing a project is done by the maintainers (see docs/REVIEW.md)`)
    }
  }
  const projects = [...touched.values()]
  const official = projects.filter((project) => project.official)
  const community = projects.filter((project) => !project.official)
  if (official.length > 0 && community.length > 0) {
    errors.push(`a pull request may change community projects or official projects, not both: ${projects.map((p) => p.dir).join(", ")}`)
  } else if (community.length > 1) {
    errors.push(`a pull request may change one project; this one changes ${community.map((p) => p.dir).join(", ")}`)
  }
  if (projects.length > 0 && outside.length > 0) errors.push(outsideError(official.length > 0, projects, outside))
  for (const project of projects) errors.push(...idErrors(project.id, project.dir, project.official))
  return { projects, errors }
}

function publishedKeys(index: CatalogIndex): Set<string> {
  return new Set([...index.plugins, ...index.themes].map((entry) => `${entry.manifest.id}@${entry.manifest.version}`))
}

function scanCategory(root: string, category: Category, official: boolean, published: Set<string>, report: ChangeReport): void {
  const base = official ? join(root, "official", category) : join(root, category)
  if (!existsSync(base)) return
  for (const id of readdirSync(base).sort()) {
    const project = describe(category, id, official)
    if (!existsSync(join(root, project.manifest))) continue
    const manifest = JSON.parse(readFileSync(join(root, project.manifest), "utf8")) as { id?: unknown; version?: unknown }
    if (published.has(`${String(manifest.id)}@${String(manifest.version)}`)) continue
    report.errors.push(...idErrors(id, project.dir, official))
    report.projects.push(project)
  }
}

/** `root` 里清单 id@version 尚未列入对应目录的项目。`officialIndex` 缺省时官方项目都算未发布。 */
export function pendingProjects(root: string, index: CatalogIndex, officialIndex: CatalogIndex = emptyIndex()): ChangeReport {
  const report: ChangeReport = { projects: [], errors: [] }
  const communityPublished = publishedKeys(index)
  for (const category of Object.keys(CATEGORIES) as Category[]) scanCategory(root, category, false, communityPublished, report)
  const officialPublished = publishedKeys(officialIndex)
  for (const category of OFFICIAL_CATEGORIES) scanCategory(root, category, true, officialPublished, report)
  return report
}

/** 命令行点名的单个项目（workflow_dispatch）。 */
export function namedProject(dir: string, root: string): ChangeReport {
  const ref = projectOf(`${dir.replace(/\/+$/, "")}/`)
  if (!ref || ref.inner !== "") {
    return { projects: [], errors: [`${dir}: expected extensions/<id>, actions/<id>, themes/<id>, official/extensions/<id> or official/actions/<id>`] }
  }
  const project = describeRef(ref)
  if (!existsSync(join(root, project.manifest))) return { projects: [], errors: [`${project.manifest} does not exist`] }
  return { projects: [project], errors: idErrors(project.id, project.dir, project.official) }
}

/** 自 `base` 与 `head` 的合并基点以来的改动。 */
function gitDiff(base: string, head: string): Change[] {
  const range = `${base}...${head}`
  const result = Bun.spawnSync(["git", "diff", "--name-status", "--no-renames", "-z", range], { stderr: "pipe" })
  if (result.exitCode !== 0) throw new Error(`git diff ${range} failed: ${result.stderr.toString().trim()}`)
  return parseNameStatus(result.stdout.toString())
}

async function catalogFrom(path: string | undefined, publicKey: string | undefined): Promise<CatalogIndex> {
  if (!path || !existsSync(path)) return emptyIndex()
  return parseCatalog(readFileSync(path, "utf8"), publicKey || undefined)
}

async function report(values: Record<string, string | undefined>, root: string): Promise<ChangeReport | null> {
  if (values.mode === "dir") return namedProject(values.dir ?? "", root)
  if (values.mode === "pr" && values.base) return checkPullRequest(gitDiff(values.base, values.head ?? "HEAD"))
  if (values.mode !== "pending") return null
  const index = await catalogFrom(values.catalog, values["public-key"])
  const official = await catalogFrom(values["official-catalog"], values["official-public-key"])
  return pendingProjects(root, index, official)
}

async function run(): Promise<number> {
  const { values } = parseArgs({
    options: {
      mode: { type: "string", default: "pr" },
      base: { type: "string" },
      head: { type: "string", default: "HEAD" },
      dir: { type: "string" },
      catalog: { type: "string" },
      "public-key": { type: "string" },
      "official-catalog": { type: "string" },
      "official-public-key": { type: "string" },
    },
  })
  const result = await report(values, process.cwd())
  if (!result) {
    console.error(
      "usage: changed.ts --mode pr --base <sha> [--head <sha>] | --mode pending [--catalog <file>] [--official-catalog <file>] | --mode dir --dir <category>/<id>",
    )
    return 2
  }
  for (const error of result.errors) console.error(`error: ${error}`)
  if (result.errors.length > 0) return 1
  if (result.projects.length === 0) console.error("no project to handle")
  console.log(JSON.stringify(result.projects))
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
