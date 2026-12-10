// 每个下载一个文件夹，每项事实一个短文件。纯文本文件让
// shell 监视器不必组装 JSON，也让菜单处理函数不用启动任何东西就能读状态。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseProgress } from "./format.ts"

export type JobState = "waiting" | "active" | "paused" | "done" | "failed" | "cancelled"

export interface Job {
  id: string
  state: JobState
  url: string
  audio: boolean
  started: number
  title: string
  /** 预期字节数，yt-dlp 无法判断时为 0。 */
  total: number
  /** 目前磁盘上的字节数。 */
  size: number
  /** 最近一次采样的每秒字节数。 */
  speed: number
  /** 剩余秒数，未知时为 0。 */
  eta: number
  /** 百分比；yt-dlp 还没有总量时为 -1。 */
  percent: number
  /** 媒体到达之后的合并 / 提取音频 / 转换。 */
  stage: string
  path: string
  exit: string
  /** yt-dlp 放弃前打印的最后几行。 */
  error: string
  /** 这个任务启动时带的额外 yt-dlp 参数。 */
  flags: string
  /** 这个任务启动时用的导出 cookies.txt，没有则为 ""。 */
  cookie: string
  /** yt-dlp 发现文件已经下载过，跳过了传输。 */
  skipped: boolean
  pid: number
}

const STATE: JobState[] = ["waiting", "active", "paused", "done", "failed", "cancelled"]

/**
 * 一次只跑一个泵。页面和菜单栏都会跳动，两者同时决定启动
 * 同一个排队任务，就会把 yt-dlp 在一个文件夹里跑两遍。
 * 崩溃进程留下的锁，30 秒后忽略。
 */
export function withQueueLock<T>(data: string, fn: () => T): T | null {
  const lock = join(jobsRoot(data), "lock")
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      mkdirSync(lock)
      break
    } catch {
      if (attempt === 1) return null
      let age = 0
      try {
        age = Date.now() - statSync(lock).mtimeMs
      } catch {
        continue
      }
      if (age < 30_000) return null
      rmSync(lock, { recursive: true, force: true })
    }
  }
  try {
    return fn()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

export function jobsRoot(data: string): string {
  return join(data, "jobs")
}

export function jobDir(data: string, id: string): string {
  return join(jobsRoot(data), id)
}

/** id 就是文件夹名，所以其他内容在碰到路径之前就会被拒绝。 */
export function validId(id: string): boolean {
  return /^[a-z0-9]{6,40}$/.test(id)
}

export function writeJobFile(data: string, id: string, name: string, value: string): void {
  try {
    writeFileSync(join(jobDir(data, id), name), value)
  } catch {
    // 任务文件夹已经没了，不值得报错。
  }
}

export function newJob(
  data: string,
  id: string,
  url: string,
  audio: boolean,
  pid: number,
  flags: string,
  cookie = "",
  state: JobState = "active",
): void {
  mkdirSync(jobDir(data, id), { recursive: true })
  writeJobFile(data, id, "url", url)
  writeJobFile(data, id, "audio", audio ? "1" : "0")
  writeJobFile(data, id, "flags", flags)
  writeJobFile(data, id, "cookie", cookie)
  writeJobFile(data, id, "started", String(Date.now()))
  writeJobFile(data, id, "state", state)
  if (pid > 0) writeJobFile(data, id, "pid", String(pid))
}

function text(dir: string, name: string): string {
  try {
    return readFileSync(join(dir, name), "utf8").trim()
  } catch {
    return ""
  }
}

function number(dir: string, name: string): number {
  const value = Number.parseInt(text(dir, name), 10)
  return Number.isFinite(value) ? value : 0
}

export function readJob(data: string, id: string): Job | null {
  if (!validId(id)) return null
  const dir = jobDir(data, id)
  const state = text(dir, "state") as JobState
  if (!STATE.includes(state)) return null
  const total = number(dir, "total")
  // 分片下载时 yt-dlp 自己的百分比是准确的；采样器是它仍在解压、
  // 或服务器不发送进度时的后备。
  const live = parseProgress(text(dir, "progress"))
  const percent = live?.percent ?? (total > 0 ? Math.min(99, number(dir, "percent")) : -1)
  return {
    id,
    state,
    url: text(dir, "url"),
    audio: text(dir, "audio") === "1",
    started: number(dir, "started"),
    title: text(dir, "title"),
    total,
    size: number(dir, "size"),
    speed: live?.speed ?? number(dir, "speed"),
    eta: live?.eta ?? number(dir, "eta"),
    percent,
    stage: text(dir, "stage"),
    path: text(dir, "path"),
    exit: text(dir, "exit"),
    error: text(dir, "error").slice(0, 400),
    flags: text(dir, "flags"),
    // 这个读取器以前缺这一项，所以配置好的 Cookie 文件在创建时写了进去，
    // 之后却从没有传给 yt-dlp——下载一直失败，看起来就像根本没设置 Cookie。
    cookie: text(dir, "cookie"),
    skipped: text(dir, "skipped") === "1",
    pid: number(dir, "pid"),
  }
}

/**
 * 自上次轮询以来进入终态的任务，并忘掉它们。灵动小岛为这一批显示一条 `notice`，
 * 所以启动器关闭期间完成的下载仍会说出来。
 */
export function takeFinished(data: string, z: boolean): Job[] {
  const done = listJobs(data).filter((job) => job.state === "done" || job.state === "failed")
  const seenPath = join(data, "jobs", ".notified")
  let seen: string[] = []
  try {
    seen = readFileSync(seenPath, "utf8").split("\n").filter(Boolean)
  } catch {
    seen = []
  }
  const fresh = done.filter((job) => !seen.includes(job.id))
  if (fresh.length > 0) {
    try {
      writeFileSync(seenPath, [...seen, ...fresh.map((job) => job.id)].join("\n"))
    } catch {
      // 只读文件夹的代价只是重复通知一次。
    }
  }
  return fresh
}

/** 整批的一行：完成了、没完成，或两者都有。 */
export function finishedNotice(fresh: Job[], z: boolean): string | undefined {
  if (fresh.length === 0) return undefined
  const ok = fresh.filter((job) => job.state === "done").length
  const bad = fresh.length - ok
  const plural = (n: number) => (n > 1 ? "s" : "")
  if (bad === 0) return z ? `已完成 ${ok} 个下载` : `${ok} download${plural(ok)} finished`
  if (ok === 0) return z ? `${bad} 个下载没有完成` : `${bad} download${plural(bad)} didn't finish`
  return z ? `已完成 ${ok} 个，${bad} 个没有完成` : `${ok} finished, ${bad} didn't`
}

export function listJobs(data: string): Job[] {
  let names: string[] = []
  try {
    names = readdirSync(jobsRoot(data), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && validId(entry.name))
      .map((entry) => entry.name)
  } catch {
    return []
  }
  const jobs = names.map((id) => readJob(data, id)).filter((job): job is Job => job !== null)
  for (const job of jobs) reconcile(data, job)
  return jobs.sort((a, b) => b.started - a.started).slice(0, 30)
}

/**
 * 被重启杀掉的监视器会让任务永远显示 "active"。没有退出码时，
 * 传输只是中途停了，所以它回到队列，从部分文件接着下；
 * 一直死掉的任务则标为失败，而不是永远重启。
 */
function reconcile(data: string, job: Job): void {
  // 排队中的任务还没有进程；它不是死了。
  if (job.state !== "active" && job.state !== "paused") return
  if (!job.pid || Date.now() - job.started < 10_000) return
  if (alive(job.pid)) return
  const tries = number(jobDir(data, job.id), "requeues")
  if (!job.exit && tries < 3) {
    writeJobFile(data, job.id, "requeues", String(tries + 1))
    writeJobFile(data, job.id, "pid", "0")
    writeJobFile(data, job.id, "started", "0")
    writeJobFile(data, job.id, "state", "waiting")
    job.state = "waiting"
    job.pid = 0
    return
  }
  writeJobFile(data, job.id, "state", "failed")
  writeJobFile(data, job.id, "exit", job.exit || "?")
  job.state = "failed"
}

export function alive(pid: number): boolean {
  if (pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function signal(job: Job, name: string): boolean {
  // process.kill(0, …) 会向整个进程组发信号——不要猜。
  if (job.pid <= 0) return false
  try {
    process.kill(job.pid, name)
    return true
  } catch {
    return false
  }
}

export function pause(data: string, job: Job): boolean {
  if (job.state !== "active" || !signal(job, "SIGSTOP")) return false
  writeJobFile(data, job.id, "state", "paused")
  job.state = "paused"
  return true
}

export function resume(data: string, job: Job): boolean {
  if (job.state !== "paused" || !signal(job, "SIGCONT")) return false
  writeJobFile(data, job.id, "state", "active")
  job.state = "active"
  return true
}

/**
 * `pid` 的子进程，只往下一层。yt-dlp 会 fork ffmpeg 来合并和转换，
 * 这些子进程在只发给 yt-dlp 的信号之后仍然活着。
 */
function children(pid: number): number[] {
  try {
    const out = Bun.spawnSync(["/usr/bin/pgrep", "-P", String(pid)], { stdout: "pipe", stderr: "ignore" })
    return out.stdout
      .toString()
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter((value) => Number.isInteger(value) && value > 0)
  } catch {
    return []
  }
}

/** `pid` 的全部后代，最深的一层在前，这样不会剩下被重新认父的进程。 */
function tree(pid: number): number[] {
  const found: number[] = []
  let level = [pid]
  for (let depth = 0; depth < 4 && level.length > 0; depth += 1) {
    level = level.flatMap(children)
    found.push(...level)
  }
  return found.reverse()
}

export function cancel(data: string, job: Job): boolean {
  // 排队中：没有可发信号的东西，队列之后也不能再启动它。
  if (job.state === "waiting") {
    writeJobFile(data, job.id, "state", "cancelled")
    job.state = "cancelled"
    return true
  }
  if (job.state !== "active" && job.state !== "paused") return false
  // 从上次采样到现在，yt-dlp 可能已经退出；监视器这时仍有完成的文件要移动，
  // 所以不要把它标成已取消。
  if (!alive(job.pid)) {
    // 正在启动，但还没有进程：没有可发信号的东西。标上它，
    // 让监视器（和队列）放过它，而不是按钮点了没反应。
    if (job.pid <= 0) {
      writeJobFile(data, job.id, "cancelled", "1")
      writeJobFile(data, job.id, "state", "cancelled")
      job.state = "cancelled"
      return true
    }
    return false
  }
  writeJobFile(data, job.id, "cancelled", "1")
  // 已停止的进程在继续之前不会处理 TERM。
  signal(job, "SIGCONT")
  // 否则 yt-dlp 的 ffmpeg 子进程会在没有人接手的情况下把任务做完：
  // 先停子树，再停拥有它的进程。
  for (const child of tree(job.pid)) {
    try {
      process.kill(child, "SIGTERM")
    } catch {
      // 已经不在了。
    }
  }
  // 用 SIGTERM，不用 SIGINT：非交互 shell 用 `&` 启动的子进程
  // 会把 SIGINT 继承为忽略，所以 Ctrl-C 的信号到不了（部分文件
  // 反正会随任务文件夹一起删掉）。SIGKILL 作为兜底。
  const killed = signal(job, "SIGTERM")
  // 立刻标记：监视器自己的写入在这次调用返回之后才落地，
  // 否则列表会继续显示一个已经在停止的下载。
  writeJobFile(data, job.id, "state", "cancelled")
  job.state = "cancelled"
  if (killed && job.pid > 0) {
    Bun.spawn(["/bin/sh", "-c", `sleep 3; kill -9 ${job.pid}`], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  }
  return true
}

export function forget(data: string, job: Job): boolean {
  if (job.state === "active" || job.state === "paused" || job.state === "waiting") return false
  rmSync(jobDir(data, job.id), { recursive: true, force: true })
  return true
}

/** 队列可以启动的任务，最旧的在前。 */
export function queued(data: string): Job[] {
  return listJobs(data)
    .filter((job) => job.state === "waiting")
    .sort((a, b) => a.started - b.started)
}

export function running(data: string): Job[] {
  return listJobs(data).filter((job) => job.state === "active" || job.state === "paused")
}

export function exists(data: string, id: string): boolean {
  return validId(id) && existsSync(jobDir(data, id))
}
