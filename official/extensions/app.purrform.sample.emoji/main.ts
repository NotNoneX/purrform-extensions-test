import { EMOJI } from "./data.ts"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

function matches(query: string): [string, string][] {
  const text = query.trim().toLowerCase()
  if (!text) return EMOJI.slice(0, 80)
  const ranked = EMOJI.flatMap(([symbol, words]) => {
    if (symbol === query.trim()) return [{ symbol, words, score: 0 }]
    const parts = words.toLowerCase().split(/\s+/)
    if (parts.some((part) => part.startsWith(text))) return [{ symbol, words, score: 1 }]
    if (words.toLowerCase().includes(text)) return [{ symbol, words, score: 2 }]
    return []
  })
  ranked.sort((a, b) => a.score - b.score)
  return ranked.slice(0, 80).map(({ symbol, words }) => [symbol, words])
}

function label(words: string, chinese: boolean): string {
  const parts = words.split(/\s+/)
  const zhWords = parts.filter((part) => /[\u4e00-\u9fff]/.test(part))
  const enWords = parts.filter((part) => !/[\u4e00-\u9fff]/.test(part))
  return (chinese ? zhWords : enWords).slice(0, 3).join(" ") || parts[0] || ""
}

export function find(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = String(input.query ?? "")
  const z = zh(context)
  const found = matches(query)
  return {
    list: {
      on_search: "find",
      search_placeholder: z ? "搜索表情，例如 笑、火、赞" : "Search emoji, e.g. smile, fire",
      empty: { title: z ? "没有这个表情" : "No emoji" },
      items: found.map(([symbol, words]) => ({
        id: words.slice(0, 40),
        title: `${symbol}  ${label(words, z)}`.slice(0, 80),
        actions: [{ copy: symbol }, { paste: symbol }],
      })),
    },
  }
}
