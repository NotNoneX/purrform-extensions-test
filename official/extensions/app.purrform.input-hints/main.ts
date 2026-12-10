import { capsule, inputSource, modifiers } from "@purrform/api"

// 官方插件「输入提示」（ADR-0045）：积木胶囊里的输入法与修饰键。切换输入法时弹出约 2 秒，
// 之后一直显示当前输入法；大写锁定、Hyper、似乎卡住的修饰键会弹出来，卡住时点一下松开。

const zh = (c: PurrformContext) => c.locale.startsWith("zh")

/** 切换提示弹出多久。 */
const NOTICE_MS = 1600

type Source = { glyph: string; name: string; id: string }

function inputItem(s: Source | null, notice: boolean, z: boolean): PurrformCapsuleItem | null {
  if (!s) return null
  return { glyph: s.glyph, title: z ? `${s.name}，点一下切换输入法` : `${s.name}. Click to switch input sources`, handler: "next", notice }
}

function modifierItem(m: PurrformModifiers, z: boolean): PurrformCapsuleItem | null {
  if (m.stuck.length > 0) {
    const keys = m.stuck.join("")
    return {
      glyph: keys.length <= 2 ? keys : "⌘", tone: "warning", notice: true, handler: "release",
      title: z ? `${keys} 似乎卡住了，点一下松开` : `${keys} seems stuck. Click to release it.`,
    }
  }
  if (m.hyper) return { glyph: "✦", text: "Hyper", notice: true, title: "Hyper" }
  if (m.capsLock) return { icon: "capslock.fill", text: z ? "大写" : "Caps", notice: true, title: z ? "大写锁定已打开" : "Caps Lock is on" }
  // 什么都没按：积木变暗，画清单里的 ⌘ 图标。
  return null
}

/** 扩展启用时跑一次：画出当前状态，不弹出。 */
export async function show(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  return { capsule: { input: inputItem(await inputSource.current(), false, z), modifiers: modifierItem(await modifiers.current(), z) } }
}

export async function inputChanged(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const s = input as unknown as Source
  await capsule.update("input", inputItem(s, true, z))
  // 弹一会儿再收回，之后一直显示当前输入法。
  await Bun.sleep(NOTICE_MS)
  await capsule.update("input", inputItem(s, false, z))
  return null
}

export async function modifiersChanged(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  await capsule.update("modifiers", modifierItem(input as unknown as PurrformModifiers, zh(context)))
  return null
}

/** 点输入法：切到下一个输入法（和 ⌃Space 一样）。 */
export async function next(): Promise<PurrformResult> {
  await inputSource.next()
  return null
}

/** 点卡住的修饰键：补发松开。 */
export async function release(): Promise<PurrformResult> {
  await modifiers.release()
  return null
}
