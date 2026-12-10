
// 除非整段选区是链接，划词条本来就会藏起这个功能。
// `open_url` 只接受 https，所以裸域名会补上协议，http 会被提升。
export function openLink(input: PurrformInput, context: PurrformContext): PurrformResult {
  const raw = (input.text ?? "").trim()
  const url = httpsLink(raw)
  if (!url) {
    return { preview: context.locale.startsWith("zh") ? "这不是可以打开的链接" : "This link can't be opened" }
  }
  return { open_url: url }
}

function httpsLink(text: string): string | null {
  if (!text || /\s/.test(text) || text.length > 8000) return null
  if (/^https:\/\//i.test(text)) return text
  if (/^http:\/\//i.test(text)) return `https://${text.slice("http://".length)}`
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(text)) return null
  return `https://${text}`
}
