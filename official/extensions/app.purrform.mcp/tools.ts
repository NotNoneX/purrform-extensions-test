import { createHash } from "node:crypto"
import type { Tool } from "./client.ts"

/** 最多给出 32 个动作（宿主的上限）。 */
export const MAX_ACTIONS = 32

/** 只有一个必填文字参数的工具：选中的文字就是那个参数。 */
export function textArgument(t: Tool): string | null {
  const props = t.schema.properties ?? {}
  const required = t.schema.required ?? []
  const names = required.length ? required : Object.keys(props)
  if (names.length !== 1) return null
  const type = props[names[0]]?.type
  return type === undefined || type === "string" ? names[0] : null
}

/** 动作 id 只能是 [a-z0-9_.-]、最多 40 个字符：可读的前缀加上哈希，名字再怪也不会撞。 */
export function actionID(t: Tool): string {
  const slug = `${t.server}.${t.name}`.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "")
  const hash = createHash("sha1").update(`${t.server}\0${t.name}`).digest("hex").slice(0, 8)
  return `${slug.slice(0, 31) || "tool"}-${hash}`
}

export function oneLine(text: string, max: number): string {
  const s = text.replace(/\s+/g, " ").trim()
  return [...s].length > max ? [...s].slice(0, max - 1).join("") + "…" : s
}

export function providedActions(tools: Tool[]) {
  return tools
    .filter((t) => textArgument(t) !== null)
    .slice(0, MAX_ACTIONS)
    .map((t) => ({
      id: actionID(t),
      title: oneLine(t.title || t.name, 40) || t.name.slice(0, 40),
      icon: "hammer",
      input: { text: true },
      places: ["selection"],
    }))
}

export type Field = { id: string; arg: string; type: string }

/** 按工具参数（JSON Schema）生成表单。字段 id 用 f0、f1……，参数名可能有宿主不认的字符。 */
export function formFields(t: Tool, zh: boolean): { fields: PurrformFormField[]; map: Field[] } {
  const props = t.schema.properties ?? {}
  const required = new Set(t.schema.required ?? [])
  const fields: PurrformFormField[] = []
  const map: Field[] = []
  if (t.description) fields.push({ id: "about", title: oneLine(t.description, 60), kind: "description" })
  Object.entries(props).slice(0, 20).forEach(([arg, p], i) => {
    const id = `f${i}`
    const type = Array.isArray(p?.type) ? p.type.find((x: string) => x !== "null") : p?.type
    const title = oneLine(String(p?.title ?? arg), 40) || "—"
    const placeholder = p?.description ? oneLine(String(p.description), 100) : undefined
    const base = { id, title, placeholder, required: required.has(arg) }
    if (Array.isArray(p?.enum) && p.enum.length && p.enum.length <= 50 && p.enum.every((v: unknown) => [...String(v)].length <= 60)) {
      fields.push({ ...base, kind: "dropdown", default: p.enum.map(String).includes(String(p.default)) ? String(p.default) : String(p.enum[0]), choices: p.enum.map((v: unknown) => ({ value: String(v), title: String(v) })) })
    } else if (type === "boolean") {
      fields.push({ ...base, kind: "checkbox", default: p.default === true })
    } else if (type === "number" || type === "integer") {
      fields.push({ ...base, kind: "text", default: p.default === undefined ? undefined : String(p.default),
        validation: { pattern: type === "integer" ? "^-?\\d+$" : "^-?\\d+(\\.\\d+)?$", message: zh ? `${title}要填数字` : `${title} must be a number` } })
    } else if (type === "string" || type === undefined) {
      fields.push({ ...base, kind: p?.format || (p?.maxLength ?? 1000) < 200 ? "text" : "textarea", default: typeof p?.default === "string" ? p.default : undefined })
    } else {
      fields.push({ ...base, kind: "textarea", placeholder: zh ? "JSON" : "JSON", default: p.default === undefined ? undefined : JSON.stringify(p.default) })
    }
    map.push({ id, arg, type: type ?? "string" })
  })
  return { fields, map }
}

/** 表单的值换回工具参数；空着的可选参数不传。JSON 写错时返回参数名。 */
export function argumentsFrom(form: Record<string, unknown>, map: Field[]): { args: Record<string, unknown> } | { bad: string } {
  const args: Record<string, unknown> = {}
  for (const f of map) {
    const v = form[f.id]
    if (v === undefined || v === "") continue
    if (f.type === "boolean") args[f.arg] = v === true
    else if (f.type === "number" || f.type === "integer") args[f.arg] = Number(v)
    else if (f.type === "string") args[f.arg] = String(v)
    else {
      try {
        args[f.arg] = JSON.parse(String(v))
      } catch {
        return { bad: f.arg }
      }
    }
  }
  return { args }
}
