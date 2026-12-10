
const ENGINES: Record<string, string> = {
  google: "https://www.google.com/search?q=",
  bing: "https://www.bing.com/search?q=",
  duckduckgo: "https://duckduckgo.com/?q=",
  baidu: "https://www.baidu.com/s?wd=",
}

export function search(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = (input.text ?? "").replace(/\s+/g, " ").trim()
  if (!query) return { preview: context.locale.startsWith("zh") ? "没有可搜索的文字" : "Nothing to search" }
  const engine = String(context.settings.engine ?? "google")
  const base = ENGINES[engine] ?? ENGINES.google
  const url = (base + encodeURIComponent(query)).slice(0, 8000)
  return { open_url: url }
}
