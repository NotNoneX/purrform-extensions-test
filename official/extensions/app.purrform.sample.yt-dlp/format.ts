import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Job } from "./jobs.ts"

/** 已登录 YouTube 会话携带的 Cookie。没有这些项的文件是访客文件：
 *  能正常加载，但 YouTube 仍会要求登录。 */
const AUTH_COOKIES = [
  "SID",
  "HSID",
  "SSID",
  "APISID",
  "SAPISID",
  "LOGIN_INFO",
  "__Secure-1PSID",
  "__Secure-3PSID",
]

/**
 * Netscape Cookie 文件对 YouTube 实际包含的内容。
 *
 * `none` — 完全没有 youtube.com 的 Cookie（未登录时导出，或文件不对）。
 * `partial` — 只有访客 Cookie，YouTube 会把请求当成匿名访问。
 * `full` — 登录项足够，YouTube 应能识别该账号。
 */
export function cookieAuth(path: string): "none" | "partial" | "full" {
  let text = ""
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return "none"
  }
  let rows = 0
  let login = 0
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue
    const parts = line.split("\t")
    if (parts.length < 7) continue
    if (!parts[0].includes("youtube.com")) continue
    rows += 1
    if (AUTH_COOKIES.includes(parts[5])) login += 1
  }
  if (rows === 0) return "none"
  return login >= 2 ? "full" : "partial"
}

/** 12345678 → "12.3 MB"。按字节计算，所以各语言环境下读起来一样。 */
export function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return ""
  const units = ["B", "KB", "MB", "GB"]
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${units[unit]}`
}

export function speed(value: number): string {
  const text = bytes(value)
  return text ? `${text}/s` : ""
}

export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ""
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`
}

/** 链接的主机名，这样没有标题的任务仍能说出它是什么。 */
export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

export function fileName(path: string): string {
  const parts = path.split("/")
  return parts[parts.length - 1] || path
}

/** 从一行 `[download] 45.2% of 1.2GiB at 2.3MiB/s ETA 00:12` 里取出的数字。 */
export interface Live {
  percent: number
  speed: number
  eta: number
}

const SCALE: Record<string, number> = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 }

/**
 * yt-dlp 在每次 `--newline` 更新时打印这一行；即使是分片下载
 * （HLS/DASH，磁盘上的字节会跳变），百分比也是准确的。
 */
export function parseProgress(line: string): Live | null {
  if (!line.includes("[download]")) return null
  const percent = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line)
  if (!percent) return null
  const rate = / at\s+([\d.]+)\s*([KMG]i?B)\/s/.exec(line)
  const scaled = rate ? Number(rate[1]) * (SCALE[rate[2]] ?? 1) : 0
  const left = /ETA\s+(?:(\d+):)?(\d+):(\d+)/.exec(line)
  const eta = left
    ? Number(left[1] ?? 0) * 3600 + Number(left[2]) * 60 + Number(left[3])
    : 0
  return {
    percent: Math.min(99, Math.floor(Number(percent[1]))),
    speed: Number.isFinite(scaled) ? Math.round(scaled) : 0,
    eta: Number.isFinite(eta) ? eta : 0,
  }
}

/** `--cookies-from-browser` 接受的浏览器，顺序与选择器展示一致。 */
export const COOKIE_BROWSERS = [
  "none", "safari", "chrome", "edge", "brave", "firefox", "chromium", "opera", "vivaldi",
]

/** 设置转成的结果：按空格拆开的参数，再加上一个文件路径。 */
export interface JobFlags {
  flags: string
  /** 单独作为一个参数传入，这样带空格的路径也能保留。 */
  cookie: string
}

/**
 * 额外的 yt-dlp 参数，跟任务一起保存，重试时按同样方式下载。
 * 只有来自固定列表的值才会进到 shell。
 */
export function downloadFlags(settings: Record<string, unknown> | undefined): JobFlags {
  const parts: string[] = []
  const cookie = expandHome(String(settings?.cookies_file ?? "").trim())
  const browser = String(settings?.cookies ?? "none")
  // yt-dlp 拒绝同时使用 --cookies 和 --cookies-from-browser，
  // 而从这个进程内部在 macOS 上能用的只有文件这一种。
  if (!cookie && browser !== "none" && COOKIE_BROWSERS.includes(browser)) {
    parts.push(`--cookies-from-browser ${browser}`)
  }
  // 默认关闭：重新封装需要 ffmpeg，不是每台 Mac 都有。
  if (settings?.remux === true) parts.push("--remux-video mp4")
  return { flags: parts.join(" "), cookie }
}

/** `~` 只在 shell 里展开，而 yt-dlp 原样拿到这条路径。 */
export function expandHome(path: string): string {
  if (!path.startsWith("~")) return path
  if (path === "~" || path === "~/") return homedir()
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path
}

/** 失败行的含义，给不看 yt-dlp 输出的人。 */
const REASONS: {
  test: RegExp
  zh: string
  en: string
  withCookie?: { zh: string; en: string }
  withCookiePartial?: { zh: string; en: string }
}[] = [
  {
    test: /Sign in to confirm you.re not a bot|confirm you.re not a bot/i,
    zh: "YouTube 要确认这不是自动请求。用浏览器扩展导出 cookies.txt，填到设置的“Cookie 文件”里再试。",
    en: "YouTube wants proof this is not a bot. Export cookies.txt from your browser and set it as the Cookie file.",
    withCookie: {
      zh: "这次带上了 Cookie 文件（{file}），YouTube 仍然要确认这不是自动请求。文件里的登录已经失效了：在已登录 YouTube 的浏览器里重新导出一次。",
      en: "This attempt used {file} and YouTube still wants proof it is not a bot. The login in that file has expired: export it again from a browser signed in to YouTube.",
    },
    withCookiePartial: {
      zh: "这次带上了 Cookie 文件（{file}），但里面没有 SID、HSID、LOGIN_INFO 这些登录项，只有访客 Cookie，所以 YouTube 仍然当这是未登录访问。请在已经登录 YouTube 的浏览器里重新导出——导出时不要只选当前站点的一部分。",
      en: "This attempt used {file}, but that file has visitor cookies only — no SID, HSID or LOGIN_INFO — so YouTube still treats the request as signed out. Export it again from a browser signed in to YouTube, without limiting the export to a subset.",
    },
  },
  {
    test: /cookies database|Failed to decrypt|KeyringError|Unable to obtain|decrypt cookie/i,
    zh: "读不到浏览器的 Cookie：macOS 不允许扩展进程读取浏览器的数据，授予“完全磁盘访问权限”也不起作用。请在浏览器里导出 cookies.txt，填到设置的“Cookie 文件”里。",
    en: "The browser's cookies can't be read: macOS blocks extension processes from that data, and Full Disk Access does not change it. Export cookies.txt from your browser and set it as the Cookie file.",
    withCookie: {
      zh: "这次读的是浏览器，而不是 Cookie 文件：只要填了“Cookie 文件”，扩展就不会再去读浏览器。检查设置里那个路径是不是写错了，或者清空“读取浏览器”。",
      en: "This attempt read the browser, not a cookie file: once “Cookie file” is set the extension never reads the browser. Check that path, or clear “Read cookies from browser”.",
    },
  },
  {
    test: /Private video|Video unavailable|members-only|not available in your country/i,
    zh: "这个视频不可用，或者需要账号权限。",
    en: "This video is unavailable or needs an account.",
  },
  {
    test: /Unsupported URL/i,
    zh: "这个链接不支持下载。",
    en: "This link is not supported.",
  },
  {
    test: /HTTP Error (403|429)/i,
    zh: "网站拒绝了这次请求，可能需要 Cookie，或者稍后再试。",
    en: "The site refused the request; it may need cookies, or a later try.",
  },
  {
    test: /ffmpeg.*not found|ffmpeg is not installed|Postprocessing/i,
    zh: "缺少 ffmpeg。装好再试，或者关掉设置里的“转成 MP4”。",
    en: "ffmpeg is missing. Install it, or turn off “Convert to MP4”.",
  },
  {
    test: /Requested format is not available/i,
    zh: "没有可用的清晰度。",
    en: "No format is available.",
  },
  {
    test: /live event|is live|premieres in/i,
    zh: "直播或首播暂不支持。",
    en: "Live streams are not supported yet.",
  },
]

export function friendlyError(error: string, z: boolean, cookie = ""): string {
  const lines = error.split("\n").map((line) => line.trim()).filter((line) => line.length > 0)
  for (const reason of REASONS) {
    if (!reason.test.test(error)) continue
    // 让人去配置一份已经配好的 Cookie 文件，读起来像是 bug，
    // 所以要说明这次实际用的那个文件发生了什么。
    if (cookie && reason.withCookie) {
      // 文件存在但没有登录信息是常见情况，对它说“已过期”
      // 会让人去重新导出同一份东西。
      const partial = reason.withCookiePartial && cookieAuth(cookie) === "partial"
      const text = partial
        ? (z ? reason.withCookiePartial!.zh : reason.withCookiePartial!.en)
        : (z ? reason.withCookie.zh : reason.withCookie.en)
      return text.replace("{file}", cut(fileName(cookie), 80))
    }
    return z ? reason.zh : reason.en
  }
  const line = lines.find((entry) => /^ERROR/i.test(entry)) ?? lines[lines.length - 1] ?? ""
  return cut(line.replace(/^ERROR:\s*/i, ""), 160)
}

/** 媒体本身到达之后的阶段，来自 yt-dlp 自己的标记。 */
export function stageText(stage: string, z: boolean): string {
  switch (stage) {
    case "merging":
      return z ? "正在合并音视频" : "Merging audio and video"
    case "audio":
      return z ? "正在提取音频" : "Extracting audio"
    case "converting":
      return z ? "正在转换格式" : "Converting"
    case "fixing":
      return z ? "正在处理" : "Fixing the stream"
    case "metadata":
      return z ? "正在写入信息" : "Writing metadata"
    default:
      return ""
  }
}

/** 菜单栏一行用的短词：任务现在在哪。 */
export function shortState(job: Job, z: boolean): string {
  if (job.state === "waiting") return z ? "排队" : "queued"
  if (job.state === "paused") return z ? "已暂停" : "paused"
  if (job.stage) return z ? "处理中" : "processing"
  return progress(job) || (z ? "开始中" : "starting")
}

/**
 * 药丸上这一条任务的一行：正在做什么、还剩多久。药丸不再在任务之间轮流显示，
 * 所以数字必须写在上面——光一个 "youtu.be" 什么也说明不了。
 */
export function pillState(job: Job, z: boolean): string {
  const state = shortState(job, z)
  const eta = clock(job.eta)
  if (!eta || job.state !== "active") return state
  return `${state} · ${z ? "剩 " : ""}${eta}`
}

/**
 * 这一行要填多少，0…1。已完成的下载不是进度条，排队中的还没开始，
 * 所以两者都保持 `undefined`。
 */
export function progressRatio(job: Job): number | undefined {
  if (job.state !== "active") return undefined
  if (job.stage) return 0.99
  if (job.percent >= 0) return Math.min(0.99, job.percent / 100)
  return undefined
}

/** 同时可以跑多少个下载；其余的在列表里等待。 */
export function concurrencyLimit(settings: Record<string, unknown> | undefined): number {
  const value = Number.parseInt(String(settings?.concurrent ?? "2"), 10)
  if (!Number.isFinite(value)) return 2
  return Math.min(4, Math.max(1, value))
}

/** 已知时显示 "45%"，否则显示磁盘上的字节数。 */
export function progress(job: Job): string {
  if (job.percent >= 0) return `${job.percent}%`
  return bytes(job.size)
}

/** 灵动小岛画在行旁边的符号：它是什么，而不是进行得怎么样。 */
export function stateIcon(job: Job): string {
  switch (job.state) {
    case "waiting":
      return "clock"
    case "paused":
      return "pause.circle"
    case "done":
      return "checkmark.circle"
    case "failed":
      return "exclamationmark.triangle"
    case "cancelled":
      return "xmark.circle"
    default:
      return job.stage ? "gearshape.2" : "arrow.down.circle"
  }
}

export function stateText(job: Job, z: boolean): string {
  switch (job.state) {
    case "waiting":
      return z ? "排队中 · 等待前面的下载" : "Queued · waiting for a free slot"
    case "paused":
      return z ? `已暂停 · ${progress(job)}` : `Paused · ${progress(job)}`
    case "done":
      if (job.skipped) return z ? "已完成 · 文件已存在" : "Finished · already there"
      return z ? "已完成" : "Finished"
    case "failed":
      return z ? `没有完成${job.exit ? ` · 退出码 ${job.exit}` : ""}` : `Did not finish${job.exit ? ` · exit ${job.exit}` : ""}`
    case "cancelled":
      return z ? "已取消" : "Cancelled"
    default: {
      // yt-dlp 传完了，正在合并或转换。
      const stage = stageText(job.stage, z)
      if (stage) return `${stage} · ${progress(job)}`
      // 刚添加：yt-dlp 还没打印任何东西，所以说明这一点，
      // 而不是显示一个空的百分比。
      if (job.percent < 0 && job.size === 0) return z ? "已添加 · 准备中" : "Added · starting"
      return [progress(job), speed(job.speed), clock(job.eta) ? (z ? `剩余 ${clock(job.eta)}` : `${clock(job.eta)} left`) : ""]
        .filter((part) => part.length > 0)
        .join(" · ")
    }
  }
}

export function cut(text: string, limit: number): string {
  if (text.length <= limit) return text
  return `${text.slice(0, limit - 1)}…`
}

/**
 * 灵动小岛用来给行上色的词。`waiting` 是扩展自己给排队任务用的状态，
 * `running` 是菜单契约给正在进行的下载用的状态。
 */
export function statusWord(job: Job): "running" | "paused" | "queued" | "done" | "failed" | "cancelled" {
  if (job.state === "active") return "running"
  if (job.state === "waiting") return "queued"
  return job.state
}
