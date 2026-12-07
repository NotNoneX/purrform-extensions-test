// 列出一次改动碰到的项目（extensions/<id>、actions/<id>、themes/<id>）。
//
//   bun tools/changed.ts --mode pr      --base <sha> [--head HEAD]
//   bun tools/changed.ts --mode pending [--catalog <catalog.v1.json>] [--public-key <b64url>]
//   bun tools/changed.ts --mode dir     --dir extensions/<id>
//
// 在 stdout 打印项目的 JSON 数组；消息走 stderr。
// `pr` 很严：每个拉取请求只能有一个项目，只能改它里面允许的文件，
// 项目外什么都不能动。完全没碰到项目的拉取请求是给维护者的仓库改动
// （CODEOWNERS），这里列出空。
// `pending` 列出清单 id@version 还没进已发布目录的每个项目。publish.yml
// 用它而不是 git diff，这样被取消或失败的那次运行会被下一次再捡起来。

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { type CatalogIndex, emptyIndex, parseCatalog } from "./lib/catalog.ts"
import {
  CATEGORIES,
  type Category,
  type PackageExt,
  isAllowedProjectFile,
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

function describe(category: Category, id: string): ChangedProject {
  const info = CATEGORIES[category]
  return { category, id, dir: `${category}/${id}`, ext: info.ext, manifest: `${category}/${id}/${info.manifest}` }
}

function idErrors(id: string, dir: string): string[] {
  if (!isValidId(id)) return [`${dir}: "${id}" is not a reverse-DNS id (three or more parts of a-z, 0-9 and -)`]
  if (isReservedId(id)) return [`${dir}: ids under app.purrform. are reserved for Purrform`]
  return []
}

/** 按「一个项目」规则检查拉取请求的改动。 */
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
    if (!touched.has(ref.dir)) touched.set(ref.dir, describe(ref.category, ref.id))
    if (change.status !== "D" && !isAllowedProjectFile(ref.inner)) {
      errors.push(`${change.path}: this file type is not accepted in a project`)
    }
    if (change.status === "D" && ref.inner === CATEGORIES[ref.category].manifest) {
      errors.push(`${change.path}: removing a project is done by the maintainers (see docs/REVIEW.md)`)
    }
  }
  const projects = [...touched.values()]
  if (projects.length > 1) errors.push(`a pull request may change one project; this one changes ${projects.map((p) => p.dir).join(", ")}`)
  if (projects.length > 0 && outside.length > 0) {
    errors.push(`files outside ${projects[0]!.dir} belong in a separate pull request: ${outside.join(", ")}`)
  }
  for (const project of projects) errors.push(...idErrors(project.id, project.dir))
  return { projects, errors }
}

/** `root` 里清单 id@version 尚未列入目录的项目。 */
export function pendingProjects(root: string, index: CatalogIndex): ChangeReport {
  const published = new Set([...index.plugins, ...index.themes].map((e) => `${e.manifest.id}@${e.manifest.version}`))
  const report: ChangeReport = { projects: [], errors: [] }
  for (const category of Object.keys(CATEGORIES) as Category[]) {
    if (!existsSync(join(root, category))) continue
    for (const id of readdirSync(join(root, category)).sort()) {
      const project = describe(category, id)
      if (!existsSync(join(root, project.manifest))) continue
      const manifest = JSON.parse(readFileSync(join(root, project.manifest), "utf8")) as { id?: unknown; version?: unknown }
      if (published.has(`${String(manifest.id)}@${String(manifest.version)}`)) continue
      report.errors.push(...idErrors(id, project.dir))
      report.projects.push(project)
    }
  }
  return report
}

/** 命令行点名的单个项目（workflow_dispatch）。 */
export function namedProject(dir: string, root: string): ChangeReport {
  const ref = projectOf(`${dir.replace(/\/+$/, "")}/`)
  if (!ref || ref.inner !== "") return { projects: [], errors: [`${dir}: expected extensions/<id>, actions/<id> or themes/<id>`] }
  const project = describe(ref.category, ref.id)
  if (!existsSync(join(root, project.manifest))) return { projects: [], errors: [`${project.manifest} does not exist`] }
  return { projects: [project], errors: idErrors(project.id, project.dir) }
}

/** 自 `base` 与 `head` 的合并基点以来的改动。 */
function gitDiff(base: string, head: string): Change[] {
  const range = `${base}...${head}`
  const result = Bun.spawnSync(["git", "diff", "--name-status", "--no-renames", "-z", range], { stderr: "pipe" })
  if (result.exitCode !== 0) throw new Error(`git diff ${range} failed: ${result.stderr.toString().trim()}`)
  return parseNameStatus(result.stdout.toString())
}

async function report(values: Record<string, string | undefined>, root: string): Promise<ChangeReport | null> {
  if (values.mode === "dir") return namedProject(values.dir ?? "", root)
  if (values.mode === "pr" && values.base) return checkPullRequest(gitDiff(values.base, values.head ?? "HEAD"))
  if (values.mode !== "pending") return null
  const index = values.catalog && existsSync(values.catalog)
    ? await parseCatalog(readFileSync(values.catalog, "utf8"), values["public-key"] || undefined)
    : emptyIndex()
  return pendingProjects(root, index)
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
    },
  })
  const result = await report(values, process.cwd())
  if (!result) {
    console.error("usage: changed.ts --mode pr --base <sha> [--head <sha>] | --mode pending [--catalog <file>] | --mode dir --dir <category>/<id>")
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
