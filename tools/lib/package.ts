// 读取打包好的 .purrext / .purrpop / .purrtheme 文件。包是
// `plugin-tool pack` / `plugin-tool theme pack` 写出的 JSON 文档：
// { "format": "purrform.ext" | "purrform.pop" | "purrform.theme", "manifest": {…}, … }。

import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { basename, extname } from "node:path"
import type { PackageExt } from "./projects.ts"

/** Purrform 目录检查强制的包大小上限。 */
export const MAX_PACKAGE_BYTES = 8 * 1024 * 1024
export const MAX_THEME_BYTES = 3 * 1024 * 1024

const FORMATS: Record<PackageExt, string> = {
  purrext: "purrform.ext",
  purrpop: "purrform.pop",
  purrtheme: "purrform.theme",
}

export interface PackedFile {
  path: string
  ext: PackageExt
  isTheme: boolean
  manifest: Record<string, unknown> & { id: string; version: string }
  /** 文件字节的小写十六进制 SHA-256。 */
  sha256: string
  size: number
}

function extOf(path: string): PackageExt {
  const ext = extname(path).slice(1)
  if (!Object.hasOwn(FORMATS, ext)) throw new Error(`${basename(path)}: not a .purrext, .purrpop or .purrtheme file`)
  return ext as PackageExt
}

/** 解析包，并检查格式与文件扩展名一致。 */
export function readPackage(path: string): PackedFile {
  const ext = extOf(path)
  const bytes = readFileSync(path)
  const document = JSON.parse(bytes.toString("utf8")) as { format?: string; manifest?: PackedFile["manifest"] }
  if (document.format !== FORMATS[ext]) throw new Error(`${basename(path)}: format ${document.format} does not match .${ext}`)
  const manifest = document.manifest
  if (!manifest || typeof manifest.id !== "string" || typeof manifest.version !== "string") {
    throw new Error(`${basename(path)}: package has no manifest id/version`)
  }
  const isTheme = ext === "purrtheme"
  const limit = isTheme ? MAX_THEME_BYTES : MAX_PACKAGE_BYTES
  if (bytes.length === 0 || bytes.length > limit) throw new Error(`${basename(path)}: ${bytes.length} bytes, limit ${limit}`)
  return {
    path,
    ext,
    isTheme,
    manifest,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    size: bytes.length,
  }
}
