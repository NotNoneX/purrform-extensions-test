const MAX = 2000

/** 不含空格的 http(s) 地址。其他内容在 yt-dlp 看到之前就会被拒绝。 */
export function httpUrl(text: string): string | null {
  const value = text.trim()
  if (value.length < 8 || value.length > MAX) return null
  if (/[\s\u0000-\u001f]/.test(value)) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (!url.hostname) return null
  return value
}
