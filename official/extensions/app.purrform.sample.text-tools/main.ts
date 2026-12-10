
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { environment } from "@purrform/api"

const zh = (c: PurrformContext) => c.locale.startsWith("zh")

// 插件自己保管数据：私有目录里的一个 JSON 文件。
const historyFile = join(environment.dataDirectory, "history.json")

async function loadHistory(): Promise<string[]> {
  try {
    return JSON.parse(await readFile(historyFile, "utf8"))
  } catch {
    return []
  }
}

const transforms: Record<string, (s: string) => string> = {
  upper: (s) => s.toUpperCase(),
  lower: (s) => s.toLowerCase(),
  reverse: (s) => [...s].reverse().join(""),
  trim: (s) => s.split("\n").map((l) => l.trim()).join("\n"),
}

// 一个表单：转换什么、怎么转换。
export function start(_input: PurrformInput, context: PurrformContext): PurrformResult {
  const z = zh(context)
  return {
    form: {
      title: z ? "转换文字" : "Transform Text",
      fields: [
        { id: "text", title: z ? "文字" : "Text", kind: "textarea", required: true },
        {
          id: "how", title: z ? "方式" : "How", kind: "dropdown", default: "upper",
          choices: [
            { value: "upper", title: z ? "大写" : "Upper case" },
            { value: "lower", title: z ? "小写" : "Lower case" },
            { value: "reverse", title: z ? "倒序" : "Reverse" },
            { value: "trim", title: z ? "去掉每行首尾空格" : "Trim each line" },
          ],
        },
      ],
      submit: { title: z ? "转换" : "Transform", handler: "transform" },
    },
  }
}

// 表单的提交：带复制 / 粘贴动作显示结果。
export async function transform(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const text = String(input.form?.text ?? "")
  const result = (transforms[String(input.form?.how ?? "upper")] ?? transforms.upper)(text)
  await writeFile(historyFile, JSON.stringify([result, ...(await loadHistory())].slice(0, 20)))
  return {
    detail: {
      markdown: "```\n" + result + "\n```",
      metadata: [
        { label: z ? "字符" : "Characters", value: String([...result].length) },
        { label: z ? "行" : "Lines", value: String(result.split("\n").length) },
      ],
      actions: [{ copy: result }, { paste: result }],
    },
  }
}

// 一个列表，启动器在你输入时过滤。
export async function history(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  return {
    list: {
      search_placeholder: z ? "搜索最近结果" : "Search recent results",
      empty: { title: z ? "还没有结果" : "No results yet", description: z ? "先运行“转换文字”" : "Run Transform Text first" },
      items: (await loadHistory()).map((h, i) => ({
        id: String(i),
        title: h.split("\n")[0].slice(0, 80) || "—",
        accessories: [String([...h].length)],
        actions: [{ copy: h }, { paste: h }, { title: z ? "查看全文" : "Show Full Text", push: "show", payload: { text: h } }],
      })),
    },
  }
}

export function show(input: PurrformInput): PurrformResult {
  const p = (input.payload ?? {}) as { text?: string }
  return { detail: { markdown: "```\n" + (p.text ?? "") + "\n```", actions: [{ copy: p.text ?? "" }] } }
}

// 一个无视图命令：也可以作为规则动作链里的一步。
export function timestamp(): PurrformResult {
  return { insert: String(Math.floor(Date.now() / 1000)) }
}
