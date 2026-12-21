import { readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { environment } from "@purrform/api"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { isHttp, type Server } from "./servers.ts"

/** 一次调用最多 20 秒：连接和列工具各留够时间。 */
const CONNECT_MS = 8_000
const CALL_MS = 15_000

export type Tool = {
  server: string
  name: string
  title: string
  description: string
  schema: { properties?: Record<string, any>; required?: string[] }
}

/** 从访达或程序坞打开的 App 拿到的 PATH 很短，`npx`、`uvx` 常在这些目录里。 */
function path(): string {
  const home = homedir()
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", join(home, ".bun/bin"), join(home, ".local/bin"), join(home, ".cargo/bin")]
  return [...new Set([...(process.env.PATH ?? "").split(":"), ...extra].filter(Boolean))].join(":")
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms)
    p.then((v) => (clearTimeout(t), resolve(v)), (e) => (clearTimeout(t), reject(e)))
  })
}

export async function withClient<T>(server: Server, work: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "Purrform", version: environment.purrformVersion || "0" })
  const transport = isHttp(server)
    ? new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } })
    : new StdioClientTransport({
        command: server.command,
        args: server.args,
        env: { ...getDefaultEnvironment(), PATH: path(), ...server.env },
        stderr: "ignore",
      })
  try {
    await withTimeout(client.connect(transport), CONNECT_MS)
    return await work(client)
  } finally {
    await client.close().catch(() => {})
  }
}

export async function listTools(server: Server): Promise<Tool[]> {
  return withClient(server, async (c) => {
    const out: Tool[] = []
    let cursor: string | undefined
    do {
      const page = await withTimeout(c.listTools(cursor ? { cursor } : {}), CALL_MS)
      for (const t of page.tools) {
        out.push({
          server: server.name,
          name: t.name,
          title: t.title ?? t.annotations?.title ?? t.name,
          description: t.description ?? "",
          schema: (t.inputSchema ?? {}) as Tool["schema"],
        })
      }
      cursor = page.nextCursor
    } while (cursor && out.length < 500)
    return out
  })
}

export type Outcome = { text: string; failed: boolean }

export async function callTool(server: Server, tool: string, args: Record<string, unknown>): Promise<Outcome> {
  return withClient(server, async (c) => {
    const r: any = await withTimeout(c.callTool({ name: tool, arguments: args }), CALL_MS)
    const parts: string[] = []
    for (const item of r.content ?? []) {
      if (item.type === "text") parts.push(item.text)
      else if (item.type === "resource" && typeof item.resource?.text === "string") parts.push(item.resource.text)
      else if (item.type === "resource_link") parts.push(item.uri)
    }
    if (!parts.length && r.structuredContent) parts.push(JSON.stringify(r.structuredContent, null, 2))
    return { text: parts.join("\n\n"), failed: r.isError === true }
  })
}

const cacheFile = () => join(environment.cacheDirectory, "tools.json")

/** 上一次列出来的工具：连不上时还能显示，运行动作时据此找回是哪个服务器的哪个工具。 */
export async function cachedTools(): Promise<Tool[]> {
  try {
    const list = JSON.parse(await readFile(cacheFile(), "utf8"))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export type Listing = { tools: Tool[]; failed: string[] }

/** 同时连所有服务器；连不上的用上次的列表。 */
export async function allTools(servers: Server[]): Promise<Listing> {
  const cached = await cachedTools()
  const failed: string[] = []
  const lists = await Promise.all(
    servers.map(async (s) => {
      try {
        return await listTools(s)
      } catch {
        failed.push(s.name)
        return cached.filter((t) => t.server === s.name)
      }
    }),
  )
  const tools = lists.flat()
  await writeFile(cacheFile(), JSON.stringify(tools)).catch(() => {})
  return { tools, failed }
}
