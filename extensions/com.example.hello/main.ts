// 社区目录的示例启动器扩展。
// 类型来自 ../../types/purrform.d.ts（见 tsconfig.json）；不需要运行时 import。

const GREETINGS = [
  { en: "Hello", zh: "你好" },
  { en: "Good morning", zh: "早上好" },
  { en: "Goodbye", zh: "再见" },
]

export function hello(_input: PurrformInput, context: PurrformContext): PurrformResult {
  const zh = context.locale.startsWith("zh")
  return {
    list: {
      items: GREETINGS.map((greeting) => {
        const text = zh ? greeting.zh : greeting.en
        return { title: text, subtitle: zh ? greeting.en : greeting.zh, actions: [{ copy: text }] }
      }),
    },
  }
}
