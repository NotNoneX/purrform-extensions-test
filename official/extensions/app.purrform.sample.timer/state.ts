// 一个番茄钟只是一个开始时间和两个数字，所以整个状态就是
// 一个小 JSON 文件。没有守护进程：每个表面（页面、灵动小岛、菜单
// 栏）都从这份文件和时钟重新算出同样的数字。
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export type Mode = "focus" | "break"

export interface TimerState {
  mode: Mode
  /** 这一轮持续多久。 */
  totalMs: number
  /** 当前这一段开始的纪元毫秒；暂停时为 0。 */
  startedAt: number
  /** `startedAt` 之前已经用掉的时间。 */
  elapsedMs: number
  running: boolean
  /** 时间耗尽的时刻；还有剩余时为 0。 */
  finishedAt: number
  /** 这次结束被宣布的时刻。避免通知重复。 */
  announcedAt: number
}

export const FOCUS_MS = 25 * 60 * 1000
export const BREAK_MS = 5 * 60 * 1000

export function blank(mode: Mode = "focus", totalMs?: number): TimerState {
  return {
    mode,
    totalMs: totalMs && totalMs > 0 ? totalMs : mode === "focus" ? FOCUS_MS : BREAK_MS,
    startedAt: 0,
    elapsedMs: 0,
    running: false,
    finishedAt: 0,
    announcedAt: 0,
  }
}

function path(dir: string): string {
  return join(dir, "timer.json")
}

export function load(dir: string): TimerState {
  try {
    const raw = JSON.parse(readFileSync(path(dir), "utf8")) as Partial<TimerState>
    const mode: Mode = raw.mode === "break" ? "break" : "focus"
    return {
      mode,
      totalMs: Number(raw.totalMs) > 0 ? Number(raw.totalMs) : mode === "focus" ? FOCUS_MS : BREAK_MS,
      startedAt: Number(raw.startedAt) || 0,
      elapsedMs: Math.max(0, Number(raw.elapsedMs) || 0),
      running: raw.running === true,
      finishedAt: Number(raw.finishedAt) || 0,
      announcedAt: Number(raw.announcedAt) || 0,
    }
  } catch {
    return blank()
  }
}

export function save(dir: string, state: TimerState): void {
  mkdirSync(dir, { recursive: true })
  // 整份写完再改名：常驻处理函数和页面动作从两个进程写
  // 这个文件，写一半会把计时器重置掉。
  const temporary = `${path(dir)}.tmp`
  writeFileSync(temporary, JSON.stringify(state), "utf8")
  renameSync(temporary, path(dir))
}

/** 时间一到就把这一轮标成结束。幂等。 */
export function settle(state: TimerState, now: number): TimerState {
  if (state.finishedAt || !state.totalMs) return state
  if (elapsed(state, now) < state.totalMs) return state
  return { ...state, running: false, elapsedMs: state.totalMs, startedAt: 0, finishedAt: now }
}

export function elapsed(state: TimerState, now: number): number {
  const running = state.running && state.startedAt > 0 ? now - state.startedAt : 0
  return Math.min(state.totalMs, state.elapsedMs + Math.max(0, running))
}

export function remaining(state: TimerState, now: number): number {
  if (state.finishedAt) return 0
  return Math.max(0, state.totalMs - elapsed(state, now))
}

/** 0…1，启动器的行和灵动小岛的进度条画的是同一个数。 */
export function progress(state: TimerState, now: number): number {
  if (!state.totalMs) return 0
  return Math.min(1, elapsed(state, now) / state.totalMs)
}

export type Word = "running" | "paused" | "done" | "queued"

export function statusOf(state: TimerState): Word {
  if (state.finishedAt) return "done"
  if (state.running) return "running"
  return "paused"
}

/** `mm:ss`，向上取整，这样第一秒会完整显示。 */
export function clock(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
}

export function start(state: TimerState, mode: Mode, now: number, totalMs?: number): TimerState {
  return { ...blank(mode, totalMs), startedAt: now, running: true }
}

export function pause(state: TimerState, now: number): TimerState {
  if (!state.running) return state
  const spent = elapsed(state, now)
  // 第一秒内暂停等于从未开始：留着一段零长度的暂停，会留下一行
  // 什么也不说、也恢复不出用户认得的内容。
  if (spent < 1000) return blank(state.mode, state.totalMs)
  return { ...state, elapsedMs: spent, startedAt: 0, running: false }
}

export function resume(state: TimerState, now: number): TimerState {
  if (state.running || state.finishedAt) return state
  return { ...state, startedAt: now, running: true }
}

/** 处理函数改了状态就写回去，这样调用方可以保持简短。 */
export function keep(dir: string, state: TimerState): TimerState {
  save(dir, state)
  return state
}
