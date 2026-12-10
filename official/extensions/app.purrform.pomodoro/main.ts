import { capsule, storage } from "@purrform/api"

// 官方插件「番茄钟积木」（行为规范 §43g）：积木胶囊里的番茄钟。只用公开接口：积木的圆环、颜色、
// 自己弹出（`capsule_notice`）、点按处理函数、定时刷新、存储和设置。
// 宿主每 2 秒最多刷新一次，积木所在的组收起时最快 30 秒一次，所以收着时到点的提示可能晚一点。

type Phase = "idle" | "focus" | "rest"

export interface State {
  phase: Phase
  /** 计时中：到点的时刻（毫秒）。 */
  endsAt: number | null
  /** 暂停中：还剩多少毫秒。 */
  left: number | null
  /** 这一段一共多少毫秒（画圆环）。 */
  total: number
  /** 本地日期 YYYY-MM-DD 和那天完成了几个专注。 */
  day: string
  done: number
}

export interface Settings {
  focus: number
  rest: number
  autoRest: boolean
}

const KEY = "state"
const MINUTE = 60_000

const zh = (c: PurrformContext) => c.locale.startsWith("zh")

export function settingsOf(c: PurrformContext): Settings {
  const n = (v: unknown, fallback: number, max: number) => {
    const x = Math.round(Number(v))
    return Number.isFinite(x) && x >= 1 ? Math.min(x, max) : fallback
  }
  const auto = c.settings.auto_rest
  return { focus: n(c.settings.focus_minutes, 25, 120), rest: n(c.settings.rest_minutes, 5, 60), autoRest: auto !== false && auto !== "false" }
}

export function localDay(now: number): string {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function idle(now: number, s: Settings, done = 0): State {
  return { phase: "idle", endsAt: null, left: null, total: s.focus * MINUTE, day: localDay(now), done }
}

function begin(phase: Phase, now: number, s: Settings, from: State): State {
  const total = (phase === "rest" ? s.rest : s.focus) * MINUTE
  return { ...from, phase, endsAt: now + total, left: null, total }
}

/** 过零点清零今天的个数。 */
function rollDay(state: State, now: number): State {
  const day = localDay(now)
  return state.day === day ? state : { ...state, day, done: 0 }
}

/** 时间到了就进下一段：专注 → 休息（或回到没开始），休息 → 没开始。返回新状态和要弹出的提示。 */
export function advance(state: State, now: number, s: Settings): { state: State; notice: "rest" | "focus" | null } {
  let next = rollDay(state, now)
  if (next.endsAt == null || now < next.endsAt) return { state: next, notice: null }
  if (next.phase === "focus") {
    next = { ...next, done: next.done + 1 }
    return { state: s.autoRest ? begin("rest", next.endsAt ?? now, s, next) : idle(now, s, next.done), notice: "rest" }
  }
  return { state: idle(now, s, next.done), notice: "focus" }
}

/** 点积木：没开始 → 开始专注；计时中 → 暂停；暂停 → 继续。 */
export function toggle(state: State, now: number, s: Settings): State {
  if (state.phase === "idle") return begin("focus", now, s, state)
  if (state.endsAt != null) return { ...state, endsAt: null, left: Math.max(0, state.endsAt - now) }
  return { ...state, endsAt: now + (state.left ?? 0), left: null }
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
}

export function timerBlock(state: State, now: number, s: Settings, z: boolean, notice: "rest" | "focus" | null): PurrformCapsuleItem {
  if (notice) {
    const text = notice === "rest" ? (z ? "休息一下" : "Break") : (z ? "开始专注" : "Focus")
    return { text, icon: notice === "rest" ? "cup.and.saucer.fill" : "play.fill", color: notice === "rest" ? "green" : "red",
      title: notice === "rest" ? (z ? "专注结束，休息一下" : "Focus done, take a break") : (z ? "休息结束，开始专注" : "Break over, time to focus"),
      notice: true, seconds: 8, handler: "tap" }
  }
  if (state.phase === "idle") {
    return { text: clock(s.focus * MINUTE), icon: "timer", title: z ? "番茄钟，点一下开始专注" : "Pomodoro, click to start focusing", handler: "tap" }
  }
  const paused = state.endsAt == null
  const left = paused ? state.left ?? 0 : (state.endsAt ?? now) - now
  const what = state.phase === "rest" ? (z ? "休息" : "Break") : (z ? "专注" : "Focus")
  return {
    text: clock(left),
    value: Math.min(1, Math.max(0, left / state.total)),
    color: state.phase === "rest" ? "green" : "red",
    icon: paused ? "pause.fill" : state.phase === "rest" ? "cup.and.saucer.fill" : "timer",
    title: z ? `${what}${paused ? "已暂停" : ""}，还剩 ${clock(left)}` : `${what}${paused ? " paused" : ""}, ${clock(left)} left`,
    handler: "tap",
  }
}

export function todayBlock(state: State, z: boolean): PurrformCapsuleItem {
  return {
    lines: [{ text: z ? "今天" : "Today" }, { text: z ? `${state.done} 个` : String(state.done), color: "orange" }],
    title: z ? `今天完成了 ${state.done} 个专注` : `${state.done} focus runs today`,
  }
}

async function load(now: number, s: Settings): Promise<State> {
  try {
    const raw = await storage.get(KEY)
    if (raw) return JSON.parse(raw) as State
  } catch {
    // 存的东西坏了就从头开始。
  }
  return idle(now, s)
}

const save = (state: State) => storage.set(KEY, JSON.stringify(state))

function blocks(state: State, now: number, s: Settings, z: boolean, notice: "rest" | "focus" | null) {
  return { timer: timerBlock(state, now, s, z, notice), today: todayBlock(state, z) }
}

/** 定时刷新：到点就换段并弹出提示。 */
export async function render(_input: PurrformInput, context: PurrformContext): Promise<PurrformResult> {
  const now = Date.now(), s = settingsOf(context), z = zh(context)
  const before = await load(now, s)
  const { state, notice } = advance(before, now, s)
  if (JSON.stringify(state) !== JSON.stringify(before)) await save(state)
  return { capsule: blocks(state, now, s, z, notice) }
}

async function change(context: PurrformContext, f: (state: State, now: number, s: Settings) => State): Promise<PurrformResult> {
  const now = Date.now(), s = settingsOf(context), z = zh(context)
  const state = f(advance(await load(now, s), now, s).state, now, s)
  await save(state)
  const b = blocks(state, now, s, z, null)
  await capsule.update("timer", b.timer)
  await capsule.update("today", b.today)
  return null
}

export const tap = (_input: PurrformInput, context: PurrformContext) => change(context, toggle)

export const startFocus = (_input: PurrformInput, context: PurrformContext) =>
  change(context, (state, now, s) => begin("focus", now, s, state))

export const reset = (_input: PurrformInput, context: PurrformContext) =>
  change(context, (state, now, s) => idle(now, s, state.done))
