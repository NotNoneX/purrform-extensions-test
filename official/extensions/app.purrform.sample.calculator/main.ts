import { evaluate, formatNumber } from "./math.ts"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

export function calculate(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = String(input.query ?? "").trim()
  const value = query ? evaluate(query) : null
  const z = zh(context)
  if (value === null) {
    return {
      list: {
        on_search: "calculate",
        search_placeholder: z ? "算式，例如 (2+3)*4" : "Expression, e.g. (2+3)*4",
        items: [],
        empty: {
          title: query ? (z ? "这不是一个算式" : "Not an expression") : (z ? "输入算式" : "Type an expression"),
          description: z ? "支持 + − × ÷、括号、% 和 sqrt、round、pi" : "Supports + − × ÷, parentheses, % and sqrt, round, pi",
},
      },
    }
  }
  const text = formatNumber(value)
  return {
    list: {
      on_search: "calculate",
      items: [{
        id: "result",
        title: text,
        subtitle: query,
        icon: "equal",
        actions: [
          { copy: text },
          { paste: text },
        ],
      }],
    },
  }
}
