// 官方插件「世界时钟」（行为规范 §43h）：积木胶囊里最多三块两行积木，上面城市、下面当地时间。
// 只用公开接口：两行形态、具名颜色、点按打开 App、定时刷新、设置。时区换算交给系统的 Intl。

/** IANA 时区、积木上的短名（每行最多 6 个字符）。设置里的完整名字写在清单里。 */
export const CITIES: Record<string, { zh: string; en: string }> = {
  "Asia/Tokyo": { zh: "东京", en: "Tokyo" },
  "Asia/Seoul": { zh: "首尔", en: "Seoul" },
  "Asia/Shanghai": { zh: "北京", en: "BJ" },
  "Asia/Hong_Kong": { zh: "香港", en: "HK" },
  "Asia/Singapore": { zh: "新加坡", en: "SG" },
  "Asia/Kolkata": { zh: "新德里", en: "Delhi" },
  "Asia/Dubai": { zh: "迪拜", en: "Dubai" },
  "Europe/Berlin": { zh: "柏林", en: "Berlin" },
  "Europe/Paris": { zh: "巴黎", en: "Paris" },
  "Europe/London": { zh: "伦敦", en: "London" },
  UTC: { zh: "UTC", en: "UTC" },
  "America/Sao_Paulo": { zh: "圣保罗", en: "SP" },
  "America/New_York": { zh: "纽约", en: "NYC" },
  "America/Chicago": { zh: "芝加哥", en: "CHI" },
  "America/Denver": { zh: "丹佛", en: "Denver" },
  "America/Los_Angeles": { zh: "洛杉矶", en: "LA" },
  "Pacific/Honolulu": { zh: "檀香山", en: "HNL" },
  "Pacific/Auckland": { zh: "奥克兰", en: "AKL" },
  "Australia/Sydney": { zh: "悉尼", en: "Sydney" },
  "Australia/Perth": { zh: "珀斯", en: "Perth" },
}

const DEFAULTS = ["Asia/Tokyo", "Europe/London", "America/New_York"]

/** 某个时区里的日期，比较用（YYYY-MM-DD 按字符串比就是按日期比）。 */
export function ymd(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

/** 积木上的时间：24 小时制「02:05」，12 小时制「2:05p」。 */
export function shortTime(date: Date, timeZone: string, hour12: boolean): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hourCycle: hour12 ? "h12" : "h23" })
    .formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ""
  const hour = hour12 ? get("hour") : get("hour").padStart(2, "0")
  return `${hour}:${get("minute")}${hour12 ? get("dayPeriod").charAt(0).toLowerCase() : ""}`
}

export function clockBlock(timeZone: string, now: Date, here: string, locale: string, hour12: boolean): PurrformCapsuleItem {
  const z = locale.startsWith("zh")
  const city = CITIES[timeZone] ?? { zh: timeZone, en: timeZone }
  const there = ymd(now, timeZone), home = ymd(now, here)
  const color: PurrformCapsuleColor | undefined = there < home ? "yellow" : there > home ? "blue" : undefined
  const spoken = new Intl.DateTimeFormat(locale, { timeZone, month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit", hour12 })
    .format(now)
  return {
    lines: [{ text: (z ? city.zh : city.en).slice(0, 6) }, { text: shortTime(now, timeZone, hour12), ...(color ? { color } : {}) }],
    title: `${z ? city.zh : city.en}${z ? "，" : ", "}${spoken}`.slice(0, 40),
    handler: "openClock",
  }
}

export async function render(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const now = new Date(), here = Intl.DateTimeFormat().resolvedOptions().timeZone
  const hour12 = context.settings.hour12 === true || context.settings.hour12 === "true"
  const zones = [1, 2, 3].map((i) => {
    const v = String(context.settings[`city${i}`] ?? "")
    return v in CITIES ? v : DEFAULTS[i - 1]
  })
  const [clock1, clock2, clock3] = zones.map((tz) => clockBlock(tz, now, here, context.locale, hour12))
  return { capsule: { clock1, clock2, clock3 } }
}

/** 点任何一块：打开系统「时钟」。 */
export function openClock(): PurrformResult {
  return { open_app: "com.apple.clock" }
}
