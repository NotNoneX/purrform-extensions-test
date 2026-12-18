// 编解码（ADR-0049）：快捷轮盘上的一格，拖进来的文字按选中的扇叶编码或解码，结果复制到剪贴板。
// 只处理文字：不联网、不读写文件、不调用别的程序。

type Codec = (text: string) => string

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }

const codecs: Record<string, Codec> = {
  "base64.encode": (t) => Buffer.from(t, "utf8").toString("base64"),
  "base64.decode": (t) => {
    const clean = t.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw new Error("base64")
    const out = Buffer.from(clean, "base64").toString("utf8")
    // 解出来不是文字（二进制）时 UTF-8 会出现替换字符。
    if (out.includes("\ufffd")) throw new Error("base64")
    return out
  },
  "url.encode": (t) => encodeURIComponent(t),
  "url.decode": (t) => {
    try {
      return decodeURIComponent(t.replace(/\+/g, " "))
    } catch {
      throw new Error("url")
    }
  },
  "html.encode": (t) =>
    t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"),
  "html.decode": (t) =>
    t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
      if (body[0] === "#") {
        const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
      }
      return named[body.toLowerCase()] ?? whole
    }),
  "unicode.encode": (t) =>
    Array.from(t)
      .map((ch) => {
        const code = ch.codePointAt(0) ?? 0
        if (code < 0x80) return ch
        return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`
      })
      .join(""),
  "unicode.decode": (t) =>
    t.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})/gi, (whole, wide?: string, narrow?: string) => {
      const code = parseInt(wide ?? narrow ?? "", 16)
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }),
}

const failed: Record<string, [string, string]> = {
  base64: ["不是有效的 Base64", "Not valid Base64"],
  url: ["不是有效的 URL 编码", "Not valid URL encoding"],
}

/** 结果的开头，放在确认里。 */
function head(text: string): string {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > 40 ? `${line.slice(0, 40)}…` : line
}

export function codec(input: PurrformInput & { option?: string; items?: { text?: string }[] }, context: PurrformContext): PurrformResult {
  const zh = context.locale.startsWith("zh")
  const text = input.items?.find((i) => typeof i.text === "string")?.text ?? ""
  const run = codecs[input.option ?? ""]
  if (!run || !text) return { hud: zh ? "没有拖进文字" : "No text was dropped" }
  try {
    const out = run(text)
    return [{ copy: out }, { hud: (zh ? "已复制：" : "Copied: ") + head(out) }]
  } catch (e) {
    const why = failed[(e as Error).message]
    return { hud: why ? why[zh ? 0 : 1] : zh ? "转换失败" : "Couldn't convert" }
  }
}
