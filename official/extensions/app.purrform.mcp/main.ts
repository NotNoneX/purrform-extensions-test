import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { actions, environment, ui } from "@purrform/api"
import { allTools, cachedTools, callTool, listTools, type Tool } from "./client.ts"
import { describe, fromForm, fromJSON, isHttp, loadServers, MAX_SERVERS, merge, saveServers, type Server } from "./servers.ts"
import { actionID, argumentsFrom, formFields, oneLine, providedActions, textArgument, type Field } from "./tools.ts"

const zh = (c: PurrformContext) => c.locale.startsWith("zh")
type Ref = { server: string; tool: string }

function message(e: unknown, z: boolean): string {
  const m = e instanceof Error ? e.message : String(e)
  if (m === "timeout") return z ? "服务器没有及时响应" : "The server didn't answer in time"
  if (/ENOENT|not found|spawn/i.test(m)) return z ? `找不到这个命令：${oneLine(m, 80)}` : `Couldn't start the command: ${oneLine(m, 80)}`
  return oneLine(m, 160)
}

// ---- 动作来源（ADR-0052） ----

/** 只有一个必填文字参数的工具作为动作给出，出现在划词浮条，也能放进快捷轮盘、手势和动作链。 */
export async function listActions(): Promise<{ actions: unknown[] }> {
  const servers = await loadServers()
  const { tools } = await allTools(servers)
  return { actions: providedActions(tools) }
}

export async function runAction(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const id = String(input.action ?? "").split("/").slice(1).join("/")
  const text = input.items?.flatMap((i) => ("text" in i ? [i.text] : []))[0] ?? ""
  const tool = (await cachedTools()).find((t) => actionID(t) === id)
  const server = tool && (await loadServers()).find((s) => s.name === tool.server)
  const arg = tool && textArgument(tool)
  if (!tool || !server || !arg) return { hud: z ? "这个工具已经不在了" : "This tool is gone" }
  if (!text) return { hud: z ? "没有文字" : "No text" }
  try {
    const r = await callTool(server, tool.name, { [arg]: text })
    if (r.failed) return { hud: (z ? "工具报错：" : "The tool failed: ") + oneLine(r.text, 60) }
    if (!r.text) return { hud: z ? "工具没有返回文字" : "The tool returned no text" }
    return [{ copy: r.text }, { hud: (z ? "已复制：" : "Copied: ") + oneLine(r.text, 40) }]
  } catch (e) {
    return { hud: message(e, z) }
  }
}

// ---- 「MCP 工具」 ----

export async function tools(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const servers = await loadServers()
  if (!servers.length) return noServers(z)
  const { tools, failed } = await allTools(servers)
  const items: PurrformListItem[] = tools.map((t) => ({
    id: `${t.server}::${t.name}`,
    title: oneLine(t.title || t.name, 80),
    subtitle: t.description ? oneLine(t.description, 80) : undefined,
    section: t.server,
    keywords: [t.name, t.server],
    icon: textArgument(t) ? "text.cursor" : "hammer",
    actions: [{ title: z ? "运行" : "Run", push: "toolForm", payload: { server: t.server, tool: t.name } satisfies Ref }],
  }))
  for (const name of failed) {
    items.unshift({
      id: `failed::${name}`,
      title: z ? `连不上「${name}」` : `Couldn't reach “${name}”`,
      subtitle: z ? "下面是上次列出的工具" : "Showing the tools from last time",
      icon: "exclamationmark.triangle",
      section: z ? "连接" : "Connection",
      actions: [{ title: z ? "管理服务器" : "Manage Servers", push: "servers" }],
    })
  }
  return {
    list: {
      search_placeholder: z ? "搜索工具" : "Search tools",
      items,
      empty: { title: z ? "这些服务器没有工具" : "These servers have no tools", description: z ? "在「MCP 服务器」里检查连接" : "Check the connection in MCP Servers" },
    },
  }
}

function noServers(z: boolean): PurrformResult {
  return {
    list: {
      items: [
        { id: "add", title: z ? "添加 MCP 服务器" : "Add an MCP Server", icon: "plus", actions: [{ title: z ? "添加" : "Add", push: "addServer" }] },
        { id: "import", title: z ? "粘贴 mcpServers 配置导入" : "Import an mcpServers Config", icon: "doc.on.clipboard", actions: [{ title: z ? "导入" : "Import", push: "importServers" }] },
      ],
    },
  }
}

const pendingFile = () => join(environment.cacheDirectory, "form.json")
type Pending = Ref & { map: Field[] }

async function find(ref: Ref): Promise<{ server: Server; tool: Tool } | null> {
  const server = (await loadServers()).find((s) => s.name === ref.server)
  if (!server) return null
  const tool = (await cachedTools()).find((t) => t.server === ref.server && t.name === ref.tool)
    ?? (await listTools(server).catch(() => [])).find((t) => t.name === ref.tool)
  return tool ? { server, tool } : null
}

export async function toolForm(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const ref = input.payload as Ref
  const found = await find(ref)
  if (!found) return failure(z, z ? "这个工具已经不在了" : "This tool is gone")
  const { fields, map } = formFields(found.tool, z)
  if (!map.length) return run(found.server, found.tool, {}, z)
  await writeFile(pendingFile(), JSON.stringify({ ...ref, map } satisfies Pending))
  return {
    form: {
      title: oneLine(found.tool.title || found.tool.name, 60),
      fields,
      submit: { title: z ? "运行" : "Run", handler: "submitTool" },
    },
  }
}

export async function submitTool(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  let pending: Pending
  try {
    pending = JSON.parse(await readFile(pendingFile(), "utf8"))
  } catch {
    return failure(z, z ? "表单过期了，请重新打开这个工具" : "The form expired; open the tool again")
  }
  const found = await find(pending)
  if (!found) return failure(z, z ? "这个工具已经不在了" : "This tool is gone")
  const parsed = argumentsFrom((input.form ?? {}) as Record<string, unknown>, pending.map)
  if ("bad" in parsed) return failure(z, z ? `「${parsed.bad}」不是有效的 JSON` : `“${parsed.bad}” isn't valid JSON`)
  return run(found.server, found.tool, parsed.args, z)
}

async function run(server: Server, tool: Tool, args: Record<string, unknown>, z: boolean): Promise<PurrformResult> {
  try {
    const r = await callTool(server, tool.name, args)
    const body = r.text || (z ? "（没有返回文字）" : "(No text returned)")
    return {
      detail: {
        title: oneLine(tool.title || tool.name, 60),
        notice: r.failed ? { style: "failure", text: z ? "工具报告了错误" : "The tool reported an error" } : undefined,
        markdown: "```\n" + body.replaceAll("```", "ˋˋˋ") + "\n```",
        metadata: [{ label: z ? "服务器" : "Server", value: server.name }, { label: z ? "工具" : "Tool", value: tool.name }],
        actions: r.text ? [{ copy: r.text }, { paste: r.text }] : [],
      },
    }
  } catch (e) {
    return failure(z, message(e, z))
  }
}

function failure(z: boolean, text: string): PurrformResult {
  return { detail: { title: z ? "没有运行" : "Didn't Run", notice: { style: "failure", text }, markdown: "" } }
}

// ---- 「MCP 服务器」 ----

export async function servers(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const list = await loadServers()
  const items: PurrformListItem[] = list.map((s) => ({
    id: s.name,
    title: s.name,
    subtitle: oneLine(describe(s), 80),
    icon: isHttp(s) ? "network" : "terminal",
    actions: [
      { title: z ? "测试连接" : "Test Connection", run: "testServer", payload: s.name },
      { title: z ? "删除" : "Remove", run: "removeServer", payload: s.name, style: "destructive" },
      { title: z ? "添加服务器" : "Add Server", push: "addServer" },
    ],
  }))
  if (list.length < MAX_SERVERS) {
    items.push(
      { id: "::add", title: z ? "添加 MCP 服务器" : "Add an MCP Server", icon: "plus", section: z ? "添加" : "Add", actions: [{ title: z ? "添加" : "Add", push: "addServer" }] },
      { id: "::import", title: z ? "粘贴 mcpServers 配置导入" : "Import an mcpServers Config", icon: "doc.on.clipboard", section: z ? "添加" : "Add", actions: [{ title: z ? "导入" : "Import", push: "importServers" }] },
    )
  }
  return { list: { search_placeholder: z ? "搜索服务器" : "Search servers", items } }
}

export function addServer(_input: PurrformInput, context: PurrformContext): PurrformResult {
  const z = zh(context)
  return {
    form: {
      title: z ? "添加 MCP 服务器" : "Add an MCP Server",
      fields: [
        { id: "about", kind: "description", title: z ? "MCP 服务器能做什么由它自己决定，只添加你信任的。" : "An MCP server decides what it does. Add only ones you trust." },
        { id: "name", title: z ? "名字" : "Name", required: true, placeholder: "github" },
        { id: "target", title: z ? "命令或网址" : "Command or URL", required: true, placeholder: "npx -y @modelcontextprotocol/server-everything" },
        { id: "pairs", title: z ? "环境变量或请求头" : "Environment or headers", kind: "textarea",
          placeholder: z ? "命令：每行 KEY=VALUE；网址：每行 Name: value" : "Command: KEY=VALUE per line; URL: Name: value per line" },
      ],
      submit: { title: z ? "添加" : "Add", handler: "saveServer" },
    },
  }
}

export async function saveServer(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const f = (input.form ?? {}) as Record<string, string>
  const parsed = fromForm(f.name ?? "", f.target ?? "", f.pairs ?? "")
  if (!parsed.ok) {
    await ui.toast({ style: "failure", title: parsed.reason === "name" ? (z ? "名字要 1–40 个字" : "The name needs 1–40 characters") : (z ? "不是有效的命令或网址" : "Not a valid command or URL") })
    return addServer(input, context)
  }
  return store([parsed.server], context)
}

export function importServers(_input: PurrformInput, context: PurrformContext): PurrformResult {
  const z = zh(context)
  return {
    form: {
      title: z ? "导入 mcpServers 配置" : "Import an mcpServers Config",
      fields: [
        { id: "about", kind: "description", title: z ? "粘贴 Claude、Cursor 等通用的 mcpServers JSON，同名的会被替换。" : "Paste an mcpServers JSON. Servers with the same name are replaced." },
        { id: "json", title: "JSON", kind: "textarea", required: true, placeholder: '{ "mcpServers": { "name": { "command": "npx", "args": [] } } }' },
      ],
      submit: { title: z ? "导入" : "Import", handler: "saveImport" },
    },
  }
}

export async function saveImport(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const added = fromJSON(String((input.form as Record<string, unknown> | undefined)?.json ?? ""))
  if (!added?.length) {
    await ui.toast({ style: "failure", title: z ? "里面没有找到服务器" : "No servers found in it" })
    return importServers(input, context)
  }
  return store(added, context)
}

async function store(added: Server[], context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  if (!(await saveServers(merge(await loadServers(), added)))) {
    await ui.toast({ style: "failure", title: z ? "存不下了" : "Couldn't save" })
  } else {
    await ui.toast({ style: "success", title: z ? `已添加 ${added.length} 个服务器` : `Added ${added.length} server${added.length === 1 ? "" : "s"}` })
    await actions.refresh()
  }
  return servers({} as PurrformInput, context)
}

export async function testServer(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const server = (await loadServers()).find((s) => s.name === input.payload)
  if (server) {
    try {
      const n = (await listTools(server)).length
      await ui.toast({ style: "success", title: z ? `连上了，有 ${n} 个工具` : `Connected: ${n} tool${n === 1 ? "" : "s"}` })
    } catch (e) {
      await ui.toast({ style: "failure", title: z ? "连不上" : "Couldn't connect", message: message(e, z) })
    }
  }
  return servers(input, context)
}

export async function removeServer(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const list = await loadServers()
  await saveServers(list.filter((s) => s.name !== input.payload))
  await actions.refresh()
  return servers(input, context)
}
