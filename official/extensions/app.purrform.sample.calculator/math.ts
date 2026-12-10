// 只接受数字和固定函数，不执行任意代码。

const FUNCTIONS: Record<string, (n: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
}

/** 能算出结果时返回数字，否则返回 null。 */
export function evaluate(source: string): number | null {
  const text = source.trim()
    .replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-")
    .replace(/＋/g, "+").replace(/－/g, "-").replace(/＊/g, "*").replace(/／/g, "/")
    .replace(/（/g, "(").replace(/）/g, ")")
  if (text.length > 80 || (!/\d/.test(text) && !/[a-z]/i.test(text))) return null
  if (!/[+\-*/%^()]/.test(text) && !/[a-z]/i.test(text)) return null
  if (!/^[\d\s+\-*/%^().,a-z]+$/i.test(text)) return null
  try {
    const value = new Parser(text).parse()
    return Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}

/** 去掉多余的小数尾零。 */
export function formatNumber(value: number): string {
  if (Object.is(value, -0)) return "0"
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return value.toString()
  return String(Number(value.toPrecision(12)))
}

class Parser {
  private index = 0

  constructor(private readonly source: string) {}

  parse(): number {
    const value = this.expression()
    this.skip()
    if (this.index !== this.source.length) throw new Error("trailing")
    return value
  }

  private skip(): void {
    while (this.source[this.index] === " ") this.index += 1
  }

  private expression(): number {
    let value = this.term()
    for (;;) {
      this.skip()
      const operator = this.source[this.index]
      if (operator !== "+" && operator !== "-") return value
      this.index += 1
      const next = this.term()
      value = operator === "+" ? value + next : value - next
    }
  }

  private term(): number {
    let value = this.power()
    for (;;) {
      this.skip()
      const operator = this.source[this.index]
      if (operator !== "*" && operator !== "/" && operator !== "%") return value
      this.index += 1
      const next = this.power()
      if (operator === "*") value *= next
      else if (operator === "/") value /= next
      else value %= next
    }
  }

  private power(): number {
    const base = this.unary()
    this.skip()
    if (this.source[this.index] !== "^") return base
    this.index += 1
    const exponent = this.unary()
    if (Math.abs(exponent) > 32) throw new Error("exponent")
    return Math.pow(base, exponent)
  }

  private unary(): number {
    this.skip()
    if (this.source[this.index] === "-") {
      this.index += 1
      return -this.unary()
    }
    if (this.source[this.index] === "+") {
      this.index += 1
      return this.unary()
    }
    return this.primary()
  }

  private primary(): number {
    this.skip()
    if (this.source[this.index] === "(") {
      this.index += 1
      const value = this.expression()
      this.skip()
      if (this.source[this.index] !== ")") throw new Error("paren")
      this.index += 1
      return value
    }
    if (/[a-z]/i.test(this.source[this.index] ?? "")) return this.call()
    return this.number()
  }

  private call(): number {
    const start = this.index
    while (/[a-z]/i.test(this.source[this.index] ?? "")) this.index += 1
    const name = this.source.slice(start, this.index).toLowerCase()
    if (name === "pi") return Math.PI
    if (name === "e") return Math.E
    this.skip()
    if (this.source[this.index] !== "(") throw new Error("call")
    this.index += 1
    const argument = this.expression()
    this.skip()
    if (this.source[this.index] !== ")") throw new Error("call")
    this.index += 1
    const fn = FUNCTIONS[name]
    if (!fn) throw new Error("call")
    return fn(argument)
  }

  private number(): number {
    const start = this.index
    while (/[\d.]/.test(this.source[this.index] ?? "")) this.index += 1
    if (this.index === start || this.source.slice(start, this.index).split(".").length > 2) throw new Error("number")
    return Number(this.source.slice(start, this.index))
  }
}
