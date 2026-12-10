import { existsSync, mkdirSync } from "node:fs"
import { environment } from "@purrform/api"
import { httpUrl } from "./url.ts"
import {
  cancel, finishedNotice, forget, jobDir, listJobs, newJob, pause, queued, readJob, resume, running,
  takeFinished, withQueueLock, writeJobFile,
  type Job,
} from "./jobs.ts"
import { spawnWatcher } from "./watch.ts"
import { detailView, downloadsView, startFailedView } from "./views.ts"
import { concurrencyLimit, cookieAuth, cut, downloadFlags, host, pillState, progressRatio, stateIcon, stateText, statusWord } from "./format.ts"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

export function download(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = String(input.query ?? "").trim()
  const url = httpUrl(query)
  const z = zh(context)
  if (!url) return hint(z, query.length > 0)
  return {
    list: {
      on_search: "download",
      search_placeholder: z ? "视频的 https 链接" : "https link of the video",
      items: [row(z, url, false), row(z, url, true)],
    },
  }
}

function hint(z: boolean, rejected: boolean): PurrformResult {
  return {
    list: {
      on_search: "download",
      search_placeholder: z ? "视频的 https 链接" : "https link of the video",
      items: [],
      empty: {
        title: rejected ? (z ? "这不是 http 链接" : "Not an http link") : (z ? "贴上链接" : "Paste a link"),
        description: z
          ? "需要本机已经安装 yt-dlp。只下载这一条，文件保存到“下载”。"
          : "yt-dlp must already be installed. Downloads this one item into Downloads.",
      },
    },
  }
}

function row(z: boolean, url: string, audio: boolean): PurrformListItem {
  return {
    id: audio ? "audio" : "video",
    title: audio ? (z ? "只下载音频" : "Audio only") : (z ? "下载视频" : "Download video"),
    subtitle: cut(url, 200),
    icon: audio ? "music.note" : "film",
    actions: [{ title: z ? "开始" : "Start", run: "start", payload: { url, audio } }],
  }
}

/**
 * 在分离的监视器里开始下载，并留在可以暂停、取消和跟踪它的页面上。
 * 进度放在任务文件夹里，所以启动器和菜单栏读到的是同一份状态。
 */
/**
 * 下载开始前检查 Cookie 文件。
 *
 * 文件存在、但是从未登录的浏览器导出的，不会有 youtube.com 的 Cookie。
 * yt-dlp 随后会报告 "Sign in to confirm you're not a bot"，读起来像是设置被忽略了——
 * 所以在这里拦住，并说明这个文件实际哪里不对。
 */
function cookieProblem(cookie: string, z: boolean): { title: string; body: string } | null {
  if (!cookie) return null
  if (!existsSync(cookie)) {
    return {
      title: z ? "找不到 Cookie 文件" : "Cookie file not found",
      body: z ? `设置里的路径是 \`${cookie}\`，但这个文件不存在。` : `The path in settings is \`${cookie}\`, but no such file.`,
    }
  }
  if (cookieAuth(cookie) === "none") {
    return {
      title: z ? "Cookie 文件里没有 YouTube 的登录信息" : "The cookie file has no YouTube login",
      body: z
        ? "这个文件里没有 youtube.com 的 Cookie，导出时浏览器大概没有登录 YouTube。登录后重新导出，再把路径填到设置里。"
        : "It holds no youtube.com cookies at all, so the browser was probably signed out when it was exported. Sign in to YouTube, export again, then set that file in settings.",
    }
  }
  return null
}

export async function start(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const payload = input.payload as { url?: unknown; audio?: unknown } | undefined
  const url = httpUrl(String(payload?.url ?? ""))
  if (!url) return { preview: z ? "这不是 http 链接" : "Not an http link" }
  const bin = Bun.which("yt-dlp")
  if (!bin) {
    return {
      preview: z
        ? "没有找到 yt-dlp。请先安装，例如 brew install yt-dlp。"
        : "yt-dlp was not found. Install it first, for example: brew install yt-dlp.",
    }
  }
  const audio = payload?.audio === true
  const data = environment.dataDirectory
  const { flags, cookie } = downloadFlags(context.settings as Record<string, unknown>)
  const problem = cookieProblem(cookie, z)
  if (problem) return startFailedView(context, problem.title, problem.body)
  // 这个处理函数返回的页面会一直刷新，所以下载进行中 `start` 会再跑一次。
  // 返回列表而不是再排一个副本，保证一条链接对应一个下载。
  const already = listJobs(data).find(
    (job) =>
      job.url === url &&
      job.audio === audio &&
      (job.state === "waiting" || job.state === "active" || job.state === "paused"),
  )
  if (already) return downloadsView(context)
  const id = newJobId()
  mkdirSync(jobDir(data, id), { recursive: true })
  // 一律先排队：由泵决定有没有空位，这样一连串链接不会同时启动五个下载。
  newJob(data, id, url, audio, 0, flags, cookie, "waiting")
  await pump(context)
  if (readJob(data, id)?.state === "failed") {
    return startFailedView(
      context,
      z ? "没能开始下载" : "Could not start",
      z ? "后台进程没有启动成功，请再试一次。" : "The background process did not start. Please try again.",
    )
  }
  // 直接去列表，新任务在最上面。
  return downloadsView(context)
}

/** 下载列表，每一行带暂停 / 继续 / 取消按钮。 */
export async function downloads(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  await pump(context)
  return downloadsView(context)
}

/**
 * 有空位时启动排队的任务。这里没有定时器：页面（每秒）和菜单栏（每两秒）
 * 已经在要状态，一个下载完成就会把空位让给下一个。
 */

export async function pump(context: PurrformContext): Promise<void> {
  const data = environment.dataDirectory
  const limit = concurrencyLimit(context.settings as Record<string, unknown>)
  if (running(data).length >= limit) return
  const bin = Bun.which("yt-dlp")
  if (!bin) return
  // 在锁里挑选并标记，在锁外启动：监视器花的时间远超过下一次跳动，
  // 两次跳动不能把同一个任务启动两遍。
  const picked = withQueueLock(data, () => {
    const free = limit - running(data).length
    if (free <= 0) return [] as Job[]
    const out: Job[] = []
    for (const job of queued(data)) {
      if (out.length >= free) break
      // 从这里起它就是正在运行的任务，所以“进程是不是死了”的宽限
      // 必须从现在算，而不是从排队时算。
      writeJobFile(data, job.id, "started", String(Date.now()))
      // 监视器报出 pid 之前保持没有 pid：上一次尝试留下的旧数字
      // 可能指向这个任务从未启动过的进程。
      writeJobFile(data, job.id, "pid", "0")
      writeJobFile(data, job.id, "state", "active")
      out.push(job)
    }
    return out
  }) ?? []
  for (const job of picked) {
    const started = await spawnWatcher(context, bin, job.id, job.url, job.audio, job.flags, job.cookie)
    if (!started) writeJobFile(data, job.id, "state", "failed")
  }
}

/** 单个任务的按钮：暂停正在进行的下载，继续已暂停的。 */
export async function toggle(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const data = environment.dataDirectory
  const job = target(input, context)
  if (job) {
    if (job.state === "paused") resume(data, job)
    else pause(data, job)
  }
  await pump(context)
  return downloadsView(context)
}

export async function cancelJob(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const job = target(input, context)
  if (job) cancel(environment.dataDirectory, job)
  // 空位现在空出来了，下一个排队的下载可以马上开始。
  await pump(context)
  return downloadsView(context)
}

export async function forgetJob(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const job = target(input, context)
  if (job) forget(environment.dataDirectory, job)
  await pump(context)
  return downloadsView(context)
}

/** 一次丢掉所有已完成、失败和已取消的任务。 */
export function clearDone(_input: PurrformInput, context: PurrformContext): PurrformResult {
  const data = environment.dataDirectory
  for (const job of listJobs(data)) {
    if (job.state === "done" || job.state === "failed" || job.state === "cancelled") forget(data, job)
  }
  return downloadsView(context)
}

/** 重新开始一个放弃了的任务，保留它的文件夹和部分下载。 */
export async function retry(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const data = environment.dataDirectory
  const job = target(input, context)
  if (!job || (job.state !== "failed" && job.state !== "cancelled")) return downloadsView(context)
  const bin = Bun.which("yt-dlp")
  if (!bin) {
    return {
      preview: z
        ? "没有找到 yt-dlp。请先安装，例如 brew install yt-dlp。"
        : "yt-dlp was not found. Install it first, for example: brew install yt-dlp.",
    }
  }
  // 每次重试都重新读设置：第一次尝试之后填上的 Cookie 文件必须生效，
  // 而不是被忽略、再被报告成“去设置 Cookie 文件”。
  const { flags, cookie } = downloadFlags(context.settings as Record<string, unknown>)
  const problem = cookieProblem(cookie, z)
  if (problem) return startFailedView(context, problem.title, problem.body)
  writeJobFile(data, job.id, "flags", flags)
  writeJobFile(data, job.id, "cookie", cookie)
  writeJobFile(data, job.id, "error", "")
  writeJobFile(data, job.id, "pid", "0")
  writeJobFile(data, job.id, "started", "0")
  writeJobFile(data, job.id, "progress", "")
  writeJobFile(data, job.id, "stage", "")
  writeJobFile(data, job.id, "exit", "")
  writeJobFile(data, job.id, "path", "")
  // 回到队列：重试和一条新链接一样排队等轮次。
  writeJobFile(data, job.id, "state", "waiting")
  // 选项与第一次尝试相同，所以重试不会改变结果。
  await pump(context)
  return downloadsView(context)
}

/** 一行打开的页面：一个任务的全部内容，以及它自己的按钮。 */
export function detail(input: PurrformInput, context: PurrformContext): PurrformResult {
  const job = target(input, context)
  return job ? detailView(context, job) : downloadsView(context)
}

export async function pauseAll(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const data = environment.dataDirectory
  for (const job of active(context)) pause(data, job)
  return downloadsView(context)
}

export async function resumeAll(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const data = environment.dataDirectory
  for (const job of active(context)) resume(data, job)
  await pump(context)
  return downloadsView(context)
}

export async function cancelAll(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const data = environment.dataDirectory
  for (const job of pending(context)) cancel(data, job)
  await pump(context)
  return downloadsView(context)
}

/**
 * 菜单栏项。空标题且没有项目时会移除该项，所以只在有东西要报告时
 * 才出现在菜单栏里。
 */
export async function menu(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  await pump(context)
  const z = zh(context)
  const data = environment.dataDirectory
  // 上次轮询以来完成的，说一次。
  const notice = finishedNotice(takeFinished(data, z), z)
  const jobs = listJobs(data)
  const working = jobs.filter(
    (job) => job.state === "active" || job.state === "paused" || job.state === "waiting",
  )
  // 已完成和失败的任务留在灵动小岛上，直到被清除：启动器关闭期间
  // 结束的下载不能一声不响地消失。
  const terminal = jobs
    .filter((job) => job.state === "done" || job.state === "failed" || job.state === "cancelled")
    .sort((a, b) => Number(b.started) - Number(a.started))
  if (working.length === 0 && terminal.length === 0) return { menu_bar: { title: "", items: [], notice } }

  const items: PurrformMenuBar["menu_bar"]["items"] = []
  for (const job of working.slice(0, 4)) {
    // 灵动小岛画的是状态行，不是按钮：第一行是名字，第二行是详情，
    // 点一下打开列表。`open` 旁边不要放 `run`，否则一次点击会做两件事。
    items.push({
      title: cut(job.title || host(job.url), 60),
      subtitle: cut(stateText(job, z), 80),
      icon: stateIcon(job),
      progress: progressRatio(job),
      status: statusWord(job),
      // 轮到这个任务时药丸显示什么：同时多个下载，各自带上自己的百分比和倒计时。
      pill: cut(`${job.state === "paused" ? "‖" : "↓"} ${pillState(job, z)}`, 24),
      // 状态项的菜单入口打开列表；灵动小岛行通过 `open` 打开同一页面。
      run: "downloads",
      open: "downloads",
    })
  }
  if (terminal.length > 0) {
    if (items.length > 0) items.push({ separator: true })
    for (const job of terminal.slice(0, 3)) {
      items.push({
        title: cut(job.title || host(job.url), 60),
        subtitle: cut(stateText(job, z), 80),
        icon: stateIcon(job),
        status: statusWord(job),
        run: "downloads",
        open: "downloads",
      })
    }
  }
  items.push({ separator: true })
  if (working.some((job) => job.state === "active")) items.push({ title: z ? "全部暂停" : "Pause all", run: "pauseAll" })
  if (working.some((job) => job.state === "paused")) items.push({ title: z ? "全部继续" : "Resume all", run: "resumeAll" })
  if (working.length > 0) items.push({ title: z ? "全部取消" : "Cancel all", run: "cancelAll" })
  if (terminal.length > 0) {
    items.push({ title: z ? "清除已结束" : "Clear finished", run: "clearDone" })
  }
  items.push({ separator: true })
  items.push({ title: z ? "查看下载" : "Show downloads", run: "downloads" })

  const one = working.length === 1 ? working[0] : null
  const lead = working.find((job) => job.state === "active") ?? working[0] ?? null
  let title = `↓ ${working.length}`
  if (one) {
    const arrow = one.state === "paused" ? "‖" : "↓"
    title = cut(`${arrow} ${pillState(one, z)}`.trim(), 24)
  } else if (lead) {
    // 多个任务：正在传输的那一个的数字，以及它后面队列里还有多少。
    const arrow = lead.state === "paused" ? "‖" : "↓"
    const more = working.length > 1 ? (z ? ` · 共 ${working.length}` : ` · ${working.length}`) : ""
    title = cut(`${arrow} ${pillState(lead, z)}${more}`.trim(), 24)
  } else if (working.length === 0 && terminal.length > 0) {
    const failed = terminal.filter((job) => job.state === "failed").length
    const n = terminal.length
    // 不要 "!"/"✓" 前缀：灵动小岛会画状态点和带色的小块，
    // 文字只需要说出有多少。
    title = failed > 0
      ? z
        ? `${failed} 个未完成`
        : `${failed} not finished`
      : z
        ? `${n} 个已完成`
        : `${n} done`
    title = cut(title, 24)
  }
  return { menu_bar: { title, items, notice } }
}

/** 正在进行的下载，暂停和继续作用在这些上面。 */
function active(context: PurrformContext): Job[] {
  return listJobs(environment.dataDirectory).filter((job) => job.state === "active" || job.state === "paused")
}

/** 正在进行加上排队：“全部取消”要停掉的那些。 */
function pending(context: PurrformContext): Job[] {
  return listJobs(environment.dataDirectory).filter(
    (job) => job.state === "active" || job.state === "paused" || job.state === "waiting",
  )
}

function target(input: PurrformInput, context: PurrformContext): Job | null {
  const payload = input.payload as { id?: unknown } | undefined
  const id = String(payload?.id ?? "")
  if (id) return readJob(environment.dataDirectory, id)
  const only = active(context)
  return only.length === 1 ? only[0] : null
}

function newJobId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toLowerCase()
}
