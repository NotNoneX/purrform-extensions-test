import { storage } from "@purrform/api"

/** 本地命令（stdio）或网址（Streamable HTTP）。存在 Purrform 加密的扩展存储里，里面可能有令牌。 */
export type Server =
  | { name: string; command: string; args: string[]; env: Record<string, string> }
  | { name: string; url: string; headers: Record<string, string> }

export const isHttp = (s: Server): s is Extract<Server, { url: string }> => "url" in s

const KEY = "servers"
export const MAX_SERVERS = 20

export async function loadServers(): Promise<Server[]> {
  try {
    const list = JSON.parse((await storage.get(KEY)) ?? "[]")
    return Array.isArray(list) ? list.filter(valid) : []
  } catch {
    return []
  }
}

export async function saveServers(list: Server[]): Promise<boolean> {
  return storage.set(KEY, JSON.stringify(list))
}

function valid(s: any): s is Server {
  if (!s || typeof s.name !== "string" || !s.name) return false
  if (typeof s.url === "string") return /^https?:\/\//.test(s.url) && typeof s.headers === "object"
  return typeof s.command === "string" && Array.isArray(s.args) && typeof s.env === "object"
}

export function describe(s: Server): string {
  return isHttp(s) ? s.url : [s.command, ...s.args].join(" ")
}

/** 按空格拆命令行，引号里的空格不拆。 */
export function splitCommand(line: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  for (const m of line.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

/** 每行 `KEY=VALUE`（本地命令的环境变量）或 `Name: value`（HTTP 请求头）。 */
export function parsePairs(text: string, separator: "=" | ":"): Record<string, string> {
  const out: Record<string, string> = {}
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    const i = line.indexOf(separator)
    if (!line || i <= 0) continue
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

export type Parsed = { ok: true; server: Server } | { ok: false; reason: "name" | "target" }

export function fromForm(name: string, target: string, pairs: string): Parsed {
  const n = name.trim()
  const t = target.trim()
  if (!n || [...n].length > 40) return { ok: false, reason: "name" }
  if (/^https?:\/\//.test(t)) {
    try {
      new URL(t)
    } catch {
      return { ok: false, reason: "target" }
    }
    return { ok: true, server: { name: n, url: t, headers: parsePairs(pairs, ":") } }
  }
  const [command, ...args] = splitCommand(t)
  if (!command) return { ok: false, reason: "target" }
  return { ok: true, server: { name: n, command, args, env: parsePairs(pairs, "=") } }
}

/** 通用的 `{ "mcpServers": { 名字: { command, args, env } | { url, headers } } }`，也接受不带外层的写法。 */
export function fromJSON(text: string): Server[] | null {
  let doc: any
  try {
    doc = JSON.parse(text)
  } catch {
    return null
  }
  const map = doc?.mcpServers ?? doc?.servers ?? doc
  if (!map || typeof map !== "object" || Array.isArray(map)) return null
  const out: Server[] = []
  for (const [name, v] of Object.entries<any>(map)) {
    if (!v || typeof v !== "object" || !name.trim()) continue
    const str = (o: any) => Object.fromEntries(Object.entries(o ?? {}).filter(([, x]) => typeof x === "string")) as Record<string, string>
    if (typeof v.url === "string" && /^https?:\/\//.test(v.url)) out.push({ name: name.trim(), url: v.url, headers: str(v.headers) })
    else if (typeof v.command === "string" && v.command) {
      out.push({ name: name.trim(), command: v.command, args: Array.isArray(v.args) ? v.args.map(String) : [], env: str(v.env) })
    }
  }
  return out
}

/** 同名的换成新的，其余加在后面。 */
export function merge(list: Server[], added: Server[]): Server[] {
  const names = new Set(added.map((s) => s.name))
  return [...list.filter((s) => !names.has(s.name)), ...added].slice(0, MAX_SERVERS)
}
