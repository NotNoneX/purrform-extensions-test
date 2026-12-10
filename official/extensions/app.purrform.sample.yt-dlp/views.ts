import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { environment } from "@purrform/api"
import { join } from "node:path"
import type { Job } from "./jobs.ts"
import { listJobs } from "./jobs.ts"
import { bytes, cut, downloadFlags, fileName, friendlyError, host, progress, progressRatio, speed, stageText, stateText } from "./format.ts"

const DOWNLOADS = () => join(homedir(), "Downloads")

export function downloadsView(context: PurrformContext): PurrformResult {
  const z = context.locale.startsWith("zh")
  const jobs = listJobs(environment.dataDirectory)
  const items = jobs.map((job) => row(job, z))
  // 在末尾放一行，而不是藏一个手势：列表是已完成任务堆积的唯一地方，
  // 所以清空它的办法就该在这里。
  const done = jobs.filter((job) => job.state === "done" || job.state === "failed" || job.state === "cancelled")
  if (done.length > 0) items.push(clearRow(done.length, z))
  return {
    list: {
      items,
      search_placeholder: z ? "标题或链接" : "Title or link",
      empty: {
        title: z ? "没有下载任务" : "No downloads",
        description: z
          ? "在启动台里用“用 yt-dlp 下载”开始一个下载，完成状态会留在这里。"
          : "Start one with “Download with yt-dlp” in the launcher; finished ones stay listed here.",
      },
    },
  }
}

function row(job: Job, z: boolean): PurrformListItem {
  const running = job.state === "active" || job.state === "paused"
  // 回车打开详情：以前完成的下载会直接跳到文件，
  // 行就从视野里消失，没法再看它。
  const actions: PurrformAction[] = [
    { title: z ? "详情" : "Details", push: "detail", payload: { id: job.id } },
  ]
  if (running) {
    actions.push({
      title: job.state === "paused" ? (z ? "继续" : "Resume") : (z ? "暂停" : "Pause"),
      run: "toggle",
      payload: { id: job.id },
    })
    actions.push({ title: z ? "取消下载" : "Cancel download", run: "cancelJob", payload: { id: job.id } })
  } else if (job.state === "waiting") {
    actions.push({ title: z ? "取消下载" : "Cancel download", run: "cancelJob", payload: { id: job.id } })
  } else if (job.state === "done") {
    if (job.path) actions.push({ title: z ? "打开" : "Open", open_file: job.path })
    actions.push({ title: z ? "清除记录" : "Forget", run: "forgetJob", payload: { id: job.id } })
  } else {
    actions.push({ title: z ? "重试" : "Try again", run: "retry", payload: { id: job.id } })
    actions.push({ title: z ? "清除记录" : "Forget", run: "forgetJob", payload: { id: job.id } })
  }
  actions.push({ title: z ? "打开“下载”" : "Open Downloads", open_file: DOWNLOADS() })

  const parts = [stateText(job, z)]
  if (job.state === "done" && job.path) parts.push(fileName(job.path))
  if (job.state === "failed" && job.error) parts.push(friendlyError(job.error, z, job.cookie))
  return {
    id: job.id,
    title: cut(job.title || host(job.url), 200),
    subtitle: cut(parts.filter((part) => part.length > 0).join(" · "), 200),
    icon: icon(job),
    accessories: accessories(job, z).map((part) => cut(part, 40)),
    // 只要可搜索的词：完整链接很容易超过 40 个字符的上限。
    keywords: [cut(host(job.url), 40), job.audio ? "audio" : "video", job.state],
    actions,
    progress: progressRatio(job),
  }
}

/** 清空已完成、失败和已取消任务列表的那一行。 */
function clearRow(count: number, z: boolean): PurrformListItem {
  const label = z ? `清除已结束（${count}）` : `Clear finished (${count})`
  return {
    id: "clear-finished",
    title: label,
    subtitle: z ? "完成、失败和已取消的记录会从这里移除" : "Done, failed and cancelled jobs disappear from this list",
    icon: "trash",
    keywords: ["clear", "clear-finished"],
    actions: [{ title: label, run: "clearDone" }],
  }
}

/** 一个任务知道的全部，包括一行里放不下的部分。 */
export function detailView(context: PurrformContext, job: Job): PurrformResult {
  const z = context.locale.startsWith("zh")
  const running = job.state === "active" || job.state === "paused"
  const actions: PurrformAction[] = []
  if (running) {
    actions.push({
      title: job.state === "paused" ? (z ? "继续" : "Resume") : (z ? "暂停" : "Pause"),
      run: "toggle",
      payload: { id: job.id },
    })
    actions.push({ title: z ? "取消下载" : "Cancel download", run: "cancelJob", payload: { id: job.id } })
  }
  if (job.state === "waiting") {
    actions.push({ title: z ? "取消下载" : "Cancel download", run: "cancelJob", payload: { id: job.id } })
  }
  if (job.state === "done" && job.path) actions.push({ title: z ? "打开" : "Open", open_file: job.path })
  if (job.state === "failed" || job.state === "cancelled") {
    actions.push({ title: z ? "重试" : "Try again", run: "retry", payload: { id: job.id } })
  }
  if (job.state === "failed") {
    actions.push({ title: z ? "查看输出" : "Show output", open_file: logPath(job.id) })
    // yt-dlp 自己对失败的说明，用于 bug 报告或论坛帖子。
    const log = logText(job.id)
    if (log) actions.push({ title: z ? "复制日志" : "Copy log", copy: log })
  }
  actions.push({ title: z ? "复制链接" : "Copy link", copy: job.url })
  actions.push({ title: z ? "清除记录" : "Forget", run: "forgetJob", payload: { id: job.id } })
  actions.push({ title: z ? "打开“下载”" : "Open Downloads", open_file: DOWNLOADS() })

  // 否则，Cookie 文件出现之前失败的那次尝试会一直让用户去设置
  // 一份他们已经设置过的文件，所以这种情况说明发生了什么变化，
  // 而不是重复那条指示。
  const lateCookie = downloadFlags(context.settings as Record<string, unknown>).cookie
  const awaitsCookieRetry = !job.cookie && lateCookie.length > 0
  const markdown: string[] = [`**${stateText(job, z)}**`]
  if (job.state === "failed" && job.error && !awaitsCookieRetry) {
    markdown.push("", friendlyError(job.error, z, job.cookie))
  }
  if (job.state === "done" && job.path) {
    markdown.push("", z ? `已经保存到 \`${job.path}\`` : `Saved to \`${job.path}\``)
  }
  if (awaitsCookieRetry && (job.state === "failed" || job.state === "cancelled")) {
    markdown.push("", z
      ? `这次没带 Cookie 就开始，所以被拒了。点「重试」会带上现在的设置（${cut(fileName(lateCookie), 60)}）。`
      : `This attempt started without a cookie file, so it was refused. “Try again” uses the current settings (${cut(fileName(lateCookie), 60)}).`)
  }
  if (job.state === "waiting") {
    markdown.push("", z
      ? "前面还有下载在进行，轮到它时会自动开始，不需要留在这个页面。"
      : "Earlier downloads are still running. This one starts on its own when a slot frees up; you do not need to stay here.")
  }
  if (running) {
    markdown.push("", z
      ? "下载在后台进行，关掉启动台也会继续。完成后会收到一条通知。"
      : "It keeps downloading in the background after the launcher closes. You'll get a notification when it finishes.")
  }

  type Row = { label: string; value: string; kind?: "text" | "link" }
  const metadata: Row[] = [{ label: z ? "链接" : "Link", value: job.url, kind: "link" }]
  const size = bytes(job.total || job.size)
  if (size) metadata.push({ label: z ? "大小" : "Size", value: size })
  if (running && job.speed > 0) metadata.push({ label: z ? "速度" : "Speed", value: speed(job.speed) })
  metadata.push({
    label: z ? "开始于" : "Started",
    value: new Date(job.started).toLocaleString(context.locale),
  })
  if (job.cookie) metadata.push({ label: z ? "Cookie 文件" : "Cookie file", value: job.cookie })

  return {
    detail: {
      title: cut(fileName(job.path) || job.title || host(job.url), 200),
      markdown: markdown.join("\n"),
      metadata,
      actions,
    },
  }
}

/** 根本无法开始新下载时，用来代替它显示的内容。 */
export function startFailedView(context: PurrformContext, title: string, body: string): PurrformResult {
  const z = context.locale.startsWith("zh")
  return {
    detail: {
      title,
      markdown: body,
      metadata: [{ label: z ? "保存到" : "Saved to", value: DOWNLOADS() }],
      actions: [{ title: z ? "打开“下载”" : "Open Downloads", open_file: DOWNLOADS() }],
    },
  }
}

/** 一个任务的 yt-dlp 自身输出，失败后保留。 */
function logPath(id: string): string {
  return join(environment.dataDirectory, "jobs", id, "log")
}

/** 那段日志的尾部，上限远低于该动作的 100k 限制。 */
function logText(id: string): string {
  try {
    return readFileSync(logPath(id), "utf8").slice(-20_000).trim()
  } catch {
    return ""
  }
}

function icon(job: Job): string {
  switch (job.state) {
    case "active":
      return job.audio ? "music.note" : "arrow.down.circle"
    case "paused":
      return "pause.circle"
    case "done":
      return "checkmark.circle"
    case "cancelled":
      return "xmark.circle"
    default:
      return "exclamationmark.circle"
  }
}

function accessories(job: Job, z: boolean): string[] {
  if (job.state === "active" || job.state === "paused") {
    const stage = stageText(job.stage, z)
    if (stage) return [progress(job)]
    return [progress(job), speed(job.speed)].filter((part) => part.length > 0)
  }
  if (job.state === "waiting") return []
  const size = bytes(job.total || job.size)
  return size ? [size] : []
}
