// 打印已发布目录指向的 Release 标签（`<id>@<version>`），
// 每行一个。prune.yml 会删掉不在这份列表里的 Release。
//
//   bun tools/referenced-tags.ts --catalog <catalog.v1.json> [--public-key <b64url>]

import { readFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { type CatalogIndex, parseCatalog, tagOfPackageUrl } from "./lib/catalog.ts"

/** 每个插件和主题条目的标签；托管在别处的条目是错误。 */
export function referencedTags(index: CatalogIndex): string[] {
  const tags = new Set<string>()
  for (const entry of [...index.plugins, ...index.themes]) {
    const tag = tagOfPackageUrl(entry.package)
    if (!tag) throw new Error(`${entry.manifest.id}@${entry.manifest.version}: package is not a GitHub Releases URL`)
    tags.add(tag)
  }
  return [...tags].sort()
}

async function run(): Promise<number> {
  const { values } = parseArgs({ options: { catalog: { type: "string" }, "public-key": { type: "string" } } })
  if (!values.catalog) {
    console.error("usage: referenced-tags.ts --catalog <catalog.v1.json> [--public-key <b64url>]")
    return 2
  }
  const index = await parseCatalog(readFileSync(values.catalog, "utf8"), values["public-key"] || undefined)
  for (const tag of referencedTags(index)) console.log(tag)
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
