import { createHash, randomUUID } from "node:crypto"
import { base64Text, colorValue, timeValue, urlText } from "./detect.ts"
import { swatchFile } from "./swatch.ts"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

function item(id: string, title: string, subtitle: string, value: string, image?: string): PurrformListItem {
  return {
    id,
    title: title.slice(0, 200),
    subtitle: subtitle.slice(0, 200),
    image: image ? { file: image } : undefined,
    actions: [{ copy: value }, { paste: value }],
  }
}

/** 主搜索只在认得出内容时出现，避免每个词都占一行。 */
export function inspect(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = String(input.query ?? "").trim()
  const z = zh(context)
  if (!query) {
    return {
      list: {
        on_search: "transform",
        search_placeholder: z ? "贴上颜色、时间戳、Base64 或任意文字" : "Paste a color, timestamp, Base64 or any text",
        items: [],
        empty: { title: z ? "贴上要转换的内容" : "Paste something to convert" },
      },
    }
  }
  return { list: { items: recognized(query, z) } }
}

/** 打开命令之后，任意文字也可以编码。 */
export function transform(input: PurrformInput, context: PurrformContext): PurrformResult {
  const query = String(input.query ?? "").trim()
  const z = zh(context)
  const items = recognized(query, z)
  if (query) {
    items.push(
      item("b64", z ? "编成 Base64" : "Encode Base64", query, Buffer.from(query).toString("base64")),
      item("url", z ? "编成 URL" : "Encode URL", query, encodeURIComponent(query)),
      item("sha", "SHA-256", query, createHash("sha256").update(query).digest("hex")),
    )
  }
  return {
    list: {
      on_search: "transform",
      search_placeholder: z ? "贴上要转换的内容" : "Paste something to convert",
      items,
      empty: { title: z ? "贴上要转换的内容" : "Paste something to convert" },
    },
  }
}

export function uuid(_input: PurrformInput, _context: PurrformContext): PurrformResult {
  return { copy: randomUUID() }
}

function recognized(query: string, z: boolean): PurrformListItem[] {
  const items: PurrformListItem[] = []
  const color = colorValue(query)
  if (color) {
    const swatch = swatchFile(color.hex, color.alpha)
    items.push(
      item("hex", color.hex, z ? "颜色" : "Color", color.hex, swatch),
      item("rgb", color.rgb, color.hex, color.rgb, swatch),
      item("hsl", color.hsl, color.hex, color.hsl, swatch),
    )
  }
  const time = timeValue(query)
  if (time) items.push(item("time", time, z ? "时间戳" : "Timestamp", time))
  const decoded = base64Text(query)
  if (decoded) items.push(item("b64d", decoded, "Base64", decoded))
  const url = urlText(query)
  if (url) items.push(item("urld", url, "URL", url))
  return items
}
