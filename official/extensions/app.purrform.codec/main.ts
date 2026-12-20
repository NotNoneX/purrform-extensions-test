// 编解码：一个接文字的动作（contributes.actions），在划词浮条和快捷轮盘上都能用，结果复制到剪贴板。
// 在 Purrform 的受限环境里运行（runtime: sandbox）：没有 Buffer、网络和文件，Base64 和 UTF-8 自己算。

type Codec = (text: string) => string

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function utf8(text: string): number[] {
  const out: number[] = []
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return out
}

/** 不是合法 UTF-8（比如解出来的是二进制）时返回 null。 */
function fromUtf8(bytes: number[]): string | null {
  let out = ""
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]
    const n = b < 0x80 ? 0 : b >> 5 === 6 ? 1 : b >> 4 === 14 ? 2 : b >> 3 === 30 ? 3 : -1
    if (n < 0) return null
    let c = n === 0 ? b : b & (0x3f >> n)
    for (let k = 1; k <= n; k++) {
      const next = bytes[i + k]
      if (next === undefined || next >> 6 !== 2) return null
      c = (c << 6) | (next & 63)
    }
    if ((n === 1 && c < 0x80) || (n === 2 && c < 0x800) || (n === 3 && (c < 0x10000 || c > 0x10ffff))) return null
    if (c >= 0xd800 && c <= 0xdfff) return null
    out += String.fromCodePoint(c)
    i += n + 1
  }
  return out
}

function toBase64(bytes: number[]): string {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]]
    out += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]
    out += c === undefined ? "=" : B64[c & 63]
  }
  return out
}

function fromBase64(text: string): number[] {
  const out: number[] = []
  let buffer = 0
  let bits = 0
  for (const ch of text.replace(/=+$/, "")) {
    buffer = (buffer << 6) | B64.indexOf(ch)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 255)
    }
  }
  return out
}

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }

const codecs: Record<string, Codec> = {
  "base64.encode": (t) => toBase64(utf8(t)),
  "base64.decode": (t) => {
    const clean = t.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) throw new Error("base64")
    const out = fromUtf8(fromBase64(clean))
    if (out === null) throw new Error("base64")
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
  if (!run || !text) return { hud: zh ? "没有文字" : "No text" }
  try {
    const out = run(text)
    return [{ copy: out }, { hud: (zh ? "已复制：" : "Copied: ") + head(out) }]
  } catch (e) {
    const why = failed[(e as Error).message]
    return { hud: why ? why[zh ? 0 : 1] : zh ? "转换失败" : "Couldn't convert" }
  }
}
