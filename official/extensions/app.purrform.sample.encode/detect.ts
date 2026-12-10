export interface ColorValue {
  hex: string
  rgb: string
  hsl: string
  /** 0 到 1。没有透明通道时是 1。 */
  alpha: number
}

/** `#RGB`、`#RRGGBB` 或 `#RRGGBBAA`。 */
export function colorValue(source: string): ColorValue | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(source.trim())
  if (!match) return null
  let hex = match[1]
  if (hex.length === 3) hex = hex.split("").map((part) => part + part).join("")
  const hasAlpha = hex.length === 8
  const bytes = [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16))
  const alpha = hasAlpha ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1
  const [red, green, blue] = bytes
  const rgb = hasAlpha
    ? `rgba(${red}, ${green}, ${blue}, ${trim(alpha)})`
    : `rgb(${red}, ${green}, ${blue})`
  return { hex: `#${hex.toLowerCase()}`, rgb, hsl: hsl(red, green, blue, hasAlpha ? alpha : null), alpha }
}

/** 10 位秒或 13 位毫秒，且年份在 2000 到 2100 之间。 */
export function timeValue(source: string): string | null {
  const text = source.trim()
  if (!/^\d{10}$/.test(text) && !/^\d{13}$/.test(text)) return null
  const ms = text.length === 13 ? Number(text) : Number(text) * 1000
  const date = new Date(ms)
  const year = date.getFullYear()
  if (year < 2000 || year > 2100 || Number.isNaN(date.getTime())) return null
  return date.toLocaleString()
}

/** 像 Base64、并且解出来是可读文字时返回原文。 */
export function base64Text(source: string): string | null {
  const text = source.trim()
  if (text.length < 8 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null
  try {
    const decoded = Buffer.from(text, "base64").toString("utf8")
    if (!decoded || decoded.includes("\uFFFD")) return null
    if (![...decoded].every((char) => char === "\n" || char === "\t" || (char >= " " && char !== "\u007f"))) return null
    return decoded
  } catch {
    return null
  }
}

/** 含有 `%XX` 时尝试按 URL 解码。 */
export function urlText(source: string): string | null {
  const text = source.trim()
  if (!/%[0-9a-f]{2}/i.test(text)) return null
  try {
    const decoded = decodeURIComponent(text)
    return decoded === text ? null : decoded
  } catch {
    return null
  }
}

function trim(value: number): string {
  return String(Number(value.toFixed(3)))
}

function hsl(red: number, green: number, blue: number, alpha: number | null): string {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const light = (max + min) / 2
  const delta = max - min
  let hue = 0
  let saturation = 0
  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * light - 1))
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue *= 60
    if (hue < 0) hue += 360
  }
  const body = `${Math.round(hue)} ${Math.round(saturation * 100)}% ${Math.round(light * 100)}%`
  return alpha === null ? `hsl(${body})` : `hsla(${body} / ${trim(alpha)})`
}
