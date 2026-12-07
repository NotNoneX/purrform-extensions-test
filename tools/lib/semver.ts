// Purrform 所理解的语义化版本：MAJOR.MINOR.PATCH，每段最多
// 九位数字，可选的预发布标记最多 32 个字符。
// 排序遵循 semver 2.0 §11，与 Purrform 仓库里的
// core/crates/purrform-core/src/plugin/version.rs 一致。

const VERSION_PATTERN = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z.-]{1,32}))?$/
const NUMERIC = /^\d+$/

interface ParsedVersion {
  core: number[]
  pre: string[]
}

export function isValidVersion(text: string): boolean {
  return VERSION_PATTERN.test(text)
}

function parse(text: string): ParsedVersion {
  const match = VERSION_PATTERN.exec(text)
  if (!match) throw new Error(`invalid version: ${text}`)
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] ? match[4].split(".") : [],
  }
}

function compareIdentifiers(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a)
  const bNumeric = NUMERIC.test(b)
  if (aNumeric && bNumeric) {
    const diff = BigInt(a) - BigInt(b)
    return diff === 0n ? 0 : diff < 0n ? -1 : 1
  }
  // 纯数字标识符的优先级始终低于含字母的标识符。
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

function comparePre(a: string[], b: string[]): number {
  // 正式版（没有预发布标记）高于它的任何预发布版。
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0) return 1
  if (b.length === 0) return -1
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = compareIdentifiers(a[i]!, b[i]!)
    if (order !== 0) return order
  }
  return Math.sign(a.length - b.length)
}

/** `a` < `b` 时为负，相等为零，`a` > `b` 时为正。输入无效则抛出。 */
export function compareVersions(a: string, b: string): number {
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < 3; i++) {
    const diff = left.core[i]! - right.core[i]!
    if (diff !== 0) return Math.sign(diff)
  }
  return comparePre(left.pre, right.pre)
}
