import { ui } from "@purrform/api"

interface RawProcess {
  pid: number
  ppid: number
  command: string
  memory: string
}

interface ListedProcess extends RawProcess {
  name: string
  app: string | null
  locked: boolean
}

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

export async function list(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const query = String(input.query ?? "").trim().toLowerCase()
  const z = zh(context)
  const rows = (await listed(z)).filter((row) => {
    if (!query) return true
    const app = row.app?.toLowerCase() ?? ""
    return row.name.toLowerCase().includes(query) || row.command.toLowerCase().includes(query) || app.includes(query) || String(row.pid).includes(query)
  })
  return {
    list: {
      on_search: "list",
      search_placeholder: z ? "进程名、App 或 PID" : "Process, app, or PID",
      empty: { title: z ? "没有这个进程" : "No matching process" },
      items: rows.slice(0, 80).map((row) => item(row, z)),
    },
  }
}

export async function quit(input: PurrformInput, context: PurrformContext): Promise<null> {
  const payload = (input.payload ?? {}) as { pid?: number; name?: string; force?: boolean }
  const pid = Number(payload.pid)
  const name = String(payload.name ?? "")
  const z = zh(context)
  if (!Number.isInteger(pid) || pid <= 1 || (await listed(z)).some((row) => row.pid === pid && row.locked)) {
    await ui.toast({ style: "failure", title: z ? "不能结束本应用" : "This app stays running" })
    return null
  }
  const ok = await ui.confirm({
    title: payload.force ? (z ? `强制结束 ${name}？` : `Force quit ${name}?`) : (z ? `结束 ${name}？` : `Quit ${name}?`),
    message: `PID ${pid}`,
    confirm: z ? "结束" : "Quit",
    cancel: z ? "取消" : "Cancel",
  })
  if (!ok) return null
  const proc = Bun.spawn(["/bin/kill", payload.force ? "-KILL" : "-TERM", String(pid)], { stdout: "pipe", stderr: "pipe" })
  const code = await proc.exited
  if (code !== 0) {
    const detail = (await new Response(proc.stderr).text()).trim()
    await ui.toast({ style: "failure", title: z ? "没能结束" : "Couldn't quit", message: detail || name })
    return null
  }
  return { notify: { title: z ? "已结束" : "Quit", body: name } }
}

function item(row: ListedProcess, z: boolean): PurrformListItem {
  const tag = row.locked ? (z ? "本应用" : "This app") : row.app
  const result: PurrformListItem = {
    id: String(row.pid),
    title: row.name,
    subtitle: row.command.slice(0, 180),
    accessories: tag ? [tag.slice(0, 40), row.memory] : [row.memory],
  }
  if (!row.locked) {
    result.actions = [
      { title: z ? "结束" : "Quit", run: "quit", payload: { pid: row.pid, name: row.name, force: false } },
      { title: z ? "强制结束" : "Force Quit", run: "quit", payload: { pid: row.pid, name: row.name, force: true } },
    ]
  }
  return result
}

async function listed(z: boolean): Promise<ListedProcess[]> {
  const raw = await rawProcesses()
  const byPid = new Map(raw.map((row) => [row.pid, row]))
  const mine = ownerBundle(process.pid, byPid) ?? ownerBundle(process.ppid ?? 0, byPid)
  return raw.filter((row) => row.pid > 1).map((row) => {
    const bundle = ownerBundle(row.pid, byPid)
    const locked = row.pid === process.pid || row.pid === process.ppid || row.command.includes("/purrform-bun") || (mine !== null && bundle === mine)
    return { ...row, name: programName(row.command, z), app: bundle ? appName(bundle) : null, locked }
  })
}

async function rawProcesses(): Promise<RawProcess[]> {
  const proc = Bun.spawn(["/bin/ps", "-axo", "pid=,ppid=,rss=,command="], { stdout: "pipe", stderr: "pipe" })
  const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  if (code !== 0) throw new Error("ps failed")
  const rows: RawProcess[] = []
  for (const line of out.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line)
    if (!match) continue
    const command = match[4].trim()
    if (command === "<defunct>" || command.startsWith("/bin/ps ")) continue
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      command: command.slice(0, 400),
      memory: `${Math.round(Number(match[3]) / 1024)} MB`,
    })
  }
  return rows
}

/** 自己在某个 .app 里，或顺着父进程找到的那个 .app。 */
function ownerBundle(pid: number, byPid: Map<number, RawProcess>, seen = new Set<number>()): string | null {
  if (seen.has(pid)) return null
  seen.add(pid)
  const row = byPid.get(pid)
  if (!row) return null
  const own = appBundle(row.command)
  if (own) return own
  if (row.ppid <= 1) return null
  return ownerBundle(row.ppid, byPid, seen)
}

function appBundle(command: string): string | null {
  return /(\/(?:[^/\n]+\/)*?[^/\n]+\.app)\//.exec(command)?.[1] ?? null
}

function appName(bundle: string): string {
  return bundle.split("/").pop()?.replace(/\.app$/, "") || bundle
}

function programName(command: string, z: boolean): string {
  const hosted = /\/purrform-bun\b[\s\S]*\/Plugins\/([^/]+)\//.exec(command)?.[1]
  const runtime = z ? "插件运行环境" : "Plugin runtime"
  if (hosted) return `${runtime} · ${hosted.split(".").pop()}`.slice(0, 80)
  if (command.includes("/purrform-bun")) return runtime
  const bundle = appBundle(command)
  const at = command.indexOf("/Contents/MacOS/")
  if (at < 0 || !bundle) {
    const token = command.split(/\s+/)[0] ?? command
    return (token.split("/").pop() || token).slice(0, 80)
  }
  const app = appName(bundle)
  const tail = command.slice(at + "/Contents/MacOS/".length)
  const arg = tail.search(/\s+-\S/)
  let exe = arg >= 0 ? tail.slice(0, arg) : tail
  if (exe.startsWith(app + " ")) {
    const rest = exe.slice(app.length + 1)
    if (!rest.includes(" ") && rest[0] === rest[0]?.toLowerCase()) exe = app
  }
  return (exe.split("/").pop() || exe).slice(0, 80)
}
