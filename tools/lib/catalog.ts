// 社区目录索引（被签名的载荷）以及读取它的辅助函数。
// 结构见 Purrform 仓库的 core/crates/purrform-core/src/plugin/catalog.rs。

import { readFileSync } from "node:fs"
import { compareVersions } from "./semver.ts"

export const CATALOG_FORMAT = "purrform.plugin-catalog"
export const FORMAT_VERSION = 1

export type Localized = Record<string, string>

export interface CatalogEntry {
  manifest: Record<string, unknown> & { id: string; version: string }
  sha256: string
  size: number
  package: string
  summary: Localized
}

export interface Revocation {
  id: string
  version: string
  reason: Localized
}

export interface CatalogIndex {
  format_version: number
  sequence: number
  generated_at_unix: number
  expires_at_unix: number
  plugins: CatalogEntry[]
  themes: CatalogEntry[]
  revoked: Revocation[]
}

/** 带算法名的签名（与 Purrform 核的 `signed` 模块相同，ADR-0040）。 */
interface SignatureEntry {
  alg: string
  sig: string
}

interface Envelope {
  format: string
  payload: string
  signatures: SignatureEntry[]
}

const MAX_SIGNATURES = 4

/** 全新仓库的起始索引（序号 0，什么都还没发布）。 */
export function emptyIndex(): CatalogIndex {
  return { format_version: FORMAT_VERSION, sequence: 0, generated_at_unix: 0, expires_at_unix: 0, plugins: [], themes: [], revoked: [] }
}

function base64UrlDecode(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "base64url"))
}

/** 真正被签名的字节：`"purrform.sig\0" ‖ alg ‖ "\0" ‖ context ‖ "\0" ‖ payload`，context 是封套的 format。 */
export function signedMessage(alg: string, context: string, payload: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(`purrform.sig\0${alg}\0${context}\0`)
  const out = new Uint8Array(head.length + payload.length)
  out.set(head)
  out.set(payload, head.length)
  return out
}

/** 签名列表的形状：1–4 个，算法名小写且不重复。 */
function checkSignatures(entries: unknown): SignatureEntry[] {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_SIGNATURES) {
    throw new Error("catalog signatures are malformed")
  }
  const seen = new Set<string>()
  for (const e of entries as Partial<SignatureEntry>[]) {
    if (typeof e.alg !== "string" || !/^[a-z0-9-]{1,32}$/.test(e.alg) || typeof e.sig !== "string" || seen.has(e.alg)) {
      throw new Error("catalog signatures are malformed")
    }
    seen.add(e.alg)
  }
  return entries as SignatureEntry[]
}

/** 必须有一个能验证的 Ed25519 签名；不认识的算法（以后的抗量子签名）忽略。 */
async function verifySignatures(entries: SignatureEntry[], context: string, payload: Uint8Array, publicKey: string): Promise<boolean> {
  const entry = entries.find((e) => e.alg === "ed25519")
  if (!entry) return false
  const key = await crypto.subtle.importKey("raw", base64UrlDecode(publicKey), { name: "Ed25519" }, false, ["verify"])
  return crypto.subtle.verify({ name: "Ed25519" }, key, base64UrlDecode(entry.sig), signedMessage("ed25519", context, payload))
}

function checkIndex(value: unknown): CatalogIndex {
  const index = value as Partial<CatalogIndex>
  if (index.format_version !== FORMAT_VERSION) throw new Error(`unsupported catalog format_version ${index.format_version}`)
  if (!Number.isSafeInteger(index.sequence) || !Array.isArray(index.plugins)) throw new Error("catalog index is malformed")
  return { ...emptyIndex(), ...index } as CatalogIndex
}

/**
 * 读取签过名的封套（本地测试也可以是裸索引）并返回索引。
 * 给了 `publicKey`（base64url 的 Ed25519）时，签名必须能验证。
 */
export async function parseCatalog(text: string, publicKey?: string): Promise<CatalogIndex> {
  const document = JSON.parse(text) as Partial<Envelope> & Partial<CatalogIndex>
  if (document.format === undefined) {
    if (publicKey) throw new Error("catalog is not signed")
    return checkIndex(document)
  }
  if (document.format !== CATALOG_FORMAT || !document.payload) {
    throw new Error(`not a ${CATALOG_FORMAT} document`)
  }
  const signatures = checkSignatures(document.signatures)
  const payload = base64UrlDecode(document.payload)
  if (publicKey && !(await verifySignatures(signatures, CATALOG_FORMAT, payload, publicKey))) {
    throw new Error("catalog signature does not verify")
  }
  return checkIndex(JSON.parse(new TextDecoder().decode(payload)))
}

export async function readCatalogFile(path: string): Promise<CatalogIndex> {
  return parseCatalog(readFileSync(path, "utf8"))
}

/** 已为 `id` 发布的全部条目（插件和主题），最新在前。 */
export function publishedVersions(index: CatalogIndex, id: string): CatalogEntry[] {
  return [...index.plugins, ...index.themes]
    .filter((entry) => entry.manifest.id === id)
    .sort((a, b) => compareVersions(b.manifest.version, a.manifest.version))
}

export function latestPublished(index: CatalogIndex, id: string): CatalogEntry | undefined {
  return publishedVersions(index, id)[0]
}

/**
 * 包的 Release 下载 URL。标签 `<id>@<version>` 写成
 * `<id>%40<version>`，这是 Purrform 包 URL 检查接受的形式。
 */
export function packageUrl(repository: string, id: string, version: string, ext: string): string {
  const [owner, repo, ...rest] = repository.split("/")
  if (!owner || !repo || rest.length > 0) throw new Error(`repository must be <owner>/<repo>, got ${repository}`)
  return `https://github.com/${owner}/${repo}/releases/download/${id}%40${version}/${id}-${version}.${ext}`
}

/** 包 URL 指向的 `<id>@<version>` Release 标签；其他 URL 为 null。 */
export function tagOfPackageUrl(url: string): string | null {
  const match = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/([^/]+)\/[^/]+$/.exec(url)
  return match ? decodeURIComponent(match[1]!) : null
}
