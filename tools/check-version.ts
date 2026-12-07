// 检查打包好的包能不能发布：id 与项目目录一致，版本比该 id
// 已发布的每个版本都新。
//
//   bun tools/check-version.ts --dir extensions/<id> --package <file> [--catalog <catalog.v1.json>] [--public-key <b64url>]

import { existsSync, readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { type CatalogIndex, emptyIndex, latestPublished, parseCatalog } from "./lib/catalog.ts"
import { readPackage } from "./lib/package.ts"
import { CATEGORIES, projectOf } from "./lib/projects.ts"
import { compareVersions, isValidVersion } from "./lib/semver.ts"

/** 阻止 `dir` 里 `id` 的 `version` 发布的问题；可以发出去时为空。 */
export function versionErrors(dir: string, id: string, version: string, ext: string, index: CatalogIndex): string[] {
  const ref = projectOf(`${dir.replace(/\/+$/, "")}/`)
  if (!ref) return [`${dir}: not a project directory`]
  const errors: string[] = []
  if (ref.id !== id) errors.push(`${dir}: the manifest id is ${id}; the directory must be named after it`)
  if (CATEGORIES[ref.category].ext !== ext) errors.push(`${dir}: a .${ext} package belongs in a different top-level directory`)
  if (!isValidVersion(version)) return [...errors, `${id}: version ${version} is not MAJOR.MINOR.PATCH[-pre]`]
  const latest = latestPublished(index, id)
  if (latest && compareVersions(version, latest.manifest.version) <= 0) {
    errors.push(`${id}: version ${version} must be greater than the published ${latest.manifest.version}`)
  }
  return errors
}

async function run(): Promise<number> {
  const { values } = parseArgs({
    options: { dir: { type: "string" }, package: { type: "string" }, catalog: { type: "string" }, "public-key": { type: "string" } },
  })
  if (!values.dir || !values.package) {
    console.error("usage: check-version.ts --dir <category>/<id> --package <file> [--catalog <catalog.v1.json>] [--public-key <b64url>]")
    return 2
  }
  const packed = readPackage(values.package)
  const index =
    values.catalog && existsSync(values.catalog)
      ? await parseCatalog(readFileSync(values.catalog, "utf8"), values["public-key"] || undefined)
      : emptyIndex()
  const errors = versionErrors(values.dir, packed.manifest.id, packed.manifest.version, packed.ext, index)
  for (const error of errors) console.error(`error: ${error}`)
  if (errors.length === 0) console.error(`${packed.manifest.id} ${packed.manifest.version} can be published`)
  return errors.length === 0 ? 0 : 1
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
