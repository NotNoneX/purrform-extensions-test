import { system } from "@purrform/api"

// 官方插件「系统状态」（ADR-0045）：积木胶囊里的 CPU、内存、电池、网络。积木默认不摆上屏幕，
// 用户在「轻量工具 › 积木胶囊」的「隐藏的积木」里挑。宿主每 2 秒最多跑一次，组收起时放慢到 30 秒。

const zh = (c: PurrformContext) => c.locale.startsWith("zh")

function percent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(value)
}

/** 两行形态里放得下的速率：每秒字节数写成最多 4 个字符，如 `820`、`12K`、`1.2M`。 */
export function compactRate(bytes: number): string {
  let value = Math.max(0, bytes)
  for (const unit of ["", "K", "M", "G", "T"]) {
    if (value < 1000 || unit === "T") {
      if (unit === "") return String(Math.round(value))
      return (value < 9.95 ? value.toFixed(1) : String(Math.round(value))) + unit
    }
    value /= 1000
  }
  return "—"
}

/** 读屏用的速率，例如「1.2 MB/秒」。 */
function spokenRate(bytes: number, z: boolean): string {
  const units = ["B", "KB", "MB", "GB"]
  let value = Math.max(0, bytes)
  let i = 0
  while (value >= 1000 && i < units.length - 1) { value /= 1000; i++ }
  const text = `${i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
  return z ? `${text}/秒` : `${text}/s`
}

function ring(name: string, value: number | null, color: PurrformCapsuleColor, locale: string, tap?: string): PurrformCapsuleItem {
  const text = value == null ? "—" : percent(value, locale)
  return { text, value: value ?? 0, color, title: `${name} ${text}`, ...(tap ? { handler: tap } : {}) }
}

export async function sample(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const s = await system.stats()
  const lowBattery = s.battery != null && s.battery < 0.2 && !s.charging
  const battery: PurrformCapsuleItem | null = !s.hasBattery ? null : {
    ...ring(z ? "电池" : "Battery", s.battery, "green", context.locale, "openBattery"),
    icon: s.charging ? "battery.100percent.bolt" : "battery.75percent",
    ...(lowBattery ? { tone: "warning" as const } : {}),
  }
  const up = s.upload == null ? "—" : compactRate(s.upload)
  const down = s.download == null ? "—" : compactRate(s.download)
  const spokenUp = s.upload == null ? "—" : spokenRate(s.upload, z)
  const spokenDown = s.download == null ? "—" : spokenRate(s.download, z)
  return {
    capsule: {
      cpu: { ...ring("CPU", s.cpu, "teal", context.locale, "openActivityMonitor"), icon: "cpu" },
      memory: { ...ring(z ? "内存" : "Memory", s.memory, "purple", context.locale, "openActivityMonitor"), icon: "memorychip" },
      battery,
      network: {
        lines: [{ text: `↑${up}`, color: "orange" }, { text: `↓${down}`, color: "teal" }],
        title: z ? `网络 上传 ${spokenUp}，下载 ${spokenDown}` : `Network up ${spokenUp}, down ${spokenDown}`,
        handler: "openActivityMonitor",
      },
    },
  }
}

/** 点 CPU、内存、网络：打开「活动监视器」（它会停在上次看的那一页）。 */
export function openActivityMonitor(): PurrformResult {
  return { open_app: "com.apple.ActivityMonitor" }
}

/** 点电池：打开「系统设置 › 电池」。 */
export async function openBattery(): Promise<PurrformResult> {
  await system.openSettings("battery")
  return null
}
