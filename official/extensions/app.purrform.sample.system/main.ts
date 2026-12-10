import { readdir, rm } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ui } from "@purrform/api"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

async function run(command: string[]): Promise<void> {
  const proc = Bun.spawn(command, { stdout: "pipe", stderr: "pipe" })
  const code = await proc.exited
  if (code !== 0) {
    const detail = (await new Response(proc.stderr).text()).trim()
    throw new Error(detail || `${command[0]} exited ${code}`)
  }
}

async function script(source: string): Promise<string> {
  const proc = Bun.spawn(["/usr/bin/osascript", "-e", source], { stdout: "pipe", stderr: "pipe" })
  const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
  if (code !== 0) {
    const detail = (await new Response(proc.stderr).text()).trim()
    throw new Error(detail || "osascript failed")
  }
  return out.trim()
}

export async function lock(): Promise<null> {
  await script('tell application "System Events" to keystroke "q" using {control down, command down}')
  return null
}

export async function sleep(): Promise<null> {
  await run(["/usr/bin/pmset", "sleepnow"])
  return null
}

export async function darkMode(input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const current = await script('tell application "System Events" to tell appearance preferences to get dark mode')
  const next = current === "true" ? "false" : "true"
  await script(`tell application "System Events" to tell appearance preferences to set dark mode to ${next}`)
  const z = zh(context)
  return { preview: next === "true" ? (z ? "已切换到深色" : "Dark mode is on") : (z ? "已切换到浅色" : "Light mode is on") }
}

export async function emptyTrash(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  const ok = await ui.confirm({
    title: z ? "清倒废纸篓？" : "Empty the Trash?",
    message: z ? "里面的文件会被删除。" : "The files in it will be deleted.",
    confirm: z ? "清倒" : "Empty",
    cancel: z ? "取消" : "Cancel",
  })
  if (!ok) return null
  const { removed, failed } = await emptyTrashDirs()
  if (removed === 0 && failed === 0) return { preview: z ? "废纸篓是空的" : "The Trash is empty" }
  if (failed === 0) return { preview: z ? "废纸篓已清倒" : "Trash emptied" }
  return { preview: z ? `清倒了 ${removed} 项，还有 ${failed} 项没能删除` : `Removed ${removed}, ${failed} could not be deleted` }
}

export async function hiddenFiles(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const z = zh(context)
  let current = "0"
  try {
    current = await script('do shell script "defaults read com.apple.finder AppleShowAllFiles"')
  } catch {
    current = "0"
  }
  const show = current.trim() !== "1" && current.trim() !== "true"
  const ok = await ui.confirm({
    title: show ? (z ? "显示隐藏文件？" : "Show hidden files?") : (z ? "重新隐藏文件？" : "Hide hidden files again?"),
    message: z ? "访达会重新打开。" : "Finder will reopen.",
    confirm: z ? "继续" : "Continue",
    cancel: z ? "取消" : "Cancel",
  })
  if (!ok) return null
  await run(["/usr/bin/defaults", "write", "com.apple.finder", "AppleShowAllFiles", show ? "true" : "false"])
  await run(["/usr/bin/killall", "Finder"])
  return { preview: show ? (z ? "隐藏文件已显示" : "Hidden files are visible") : (z ? "隐藏文件已隐藏" : "Hidden files are hidden") }
}

/** 直接删废纸篓里的项目。不经过访达，避免脚本一直等权限框直到超时。 */
async function emptyTrashDirs(): Promise<{ removed: number; failed: number }> {
  const uid = String(process.getuid?.() ?? "")
  const dirs = [join(homedir(), ".Trash")]
  if (uid) {
    let volumes: string[] = []
    try {
      volumes = await readdir("/Volumes")
    } catch {
      volumes = []
    }
    for (const volume of volumes) dirs.push(join("/Volumes", volume, ".Trashes", uid))
  }
  let removed = 0
  let failed = 0
  for (const dir of dirs) {
    if (!dir.endsWith("/.Trash") && !dir.endsWith(`/.Trashes/${uid}`)) continue
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!name || name === "." || name === ".." || name === ".DS_Store" || name.includes("/") || name.includes("\\")) continue
      const target = join(dir, name)
      if (await removeEntry(target)) removed += 1
      else failed += 1
    }
  }
  return { removed, failed }
}

async function removeEntry(target: string): Promise<boolean> {
  try {
    await rm(target, { recursive: true, force: true })
    return true
  } catch {
    await run(["/usr/bin/chflags", "-R", "nouchg", target]).catch(() => undefined)
    try {
      await rm(target, { recursive: true, force: true })
      return true
    } catch {
      return false
    }
  }
}
