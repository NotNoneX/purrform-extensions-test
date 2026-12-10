import { environment, status as island } from "@purrform/api"
import {
  blank, clock, elapsed, keep, load, pause, progress, remaining, resume, settle, start, statusOf, BREAK_MS, FOCUS_MS,
  type Mode, type TimerState,
} from "./state.ts"

const zh = (context: PurrformContext) => context.locale.startsWith("zh")

/** 分钟数是一项设置，这样计时器可以在一分钟内试出来。 */
function totalFor(mode: Mode, context: PurrformContext): number {
  const key = mode === "focus" ? "focus_minutes" : "break_minutes"
  const minutes = Number(context.settings[key])
  if (Number.isFinite(minutes) && minutes > 0) return Math.round(minutes * 60000)
  return mode === "focus" ? FOCUS_MS : BREAK_MS
}

function title(mode: Mode, z: boolean): string {
  if (mode === "break") return z ? "休息" : "Break"
  return z ? "专注" : "Focus"
}

/**
 * 页面。动作带着下一步状态变化，所以每个按钮都是按名字找到的同一个
 * `run` 处理函数，页面随后重新渲染即可。
 */
export function pomodoro(input: PurrformInput, context: PurrformContext): PurrformResult {
  const z = zh(context)
  const now = Date.now()
  const state = settle(load(environment.dataDirectory), now)
  return { list: { items: [row(state, now, z)], empty: { title: title(state.mode, z) } } }
}

export function begin(input: PurrformInput, context: PurrformContext): PurrformResult {
  const z = zh(context)
  const mode: Mode = String((input.payload as { mode?: string } | undefined)?.mode) === "break" ? "break" : "focus"
  const now = Date.now()
  keep(environment.dataDirectory, start(load(environment.dataDirectory), mode, now, totalFor(mode, context)))
  return pomodoro(input, context)
}

export function hold(input: PurrformInput, context: PurrformContext): PurrformResult {
  const dir = environment.dataDirectory
  keep(dir, pause(settle(load(dir), Date.now()), Date.now()))
  return pomodoro(input, context)
}

export function carryOn(input: PurrformInput, context: PurrformContext): PurrformResult {
  const dir = environment.dataDirectory
  keep(dir, resume(settle(load(dir), Date.now()), Date.now()))
  return pomodoro(input, context)
}

export function reset(input: PurrformInput, context: PurrformContext): PurrformResult {
  const dir = environment.dataDirectory
  const mode = load(dir).mode
  keep(dir, blank(mode, totalFor(mode, context)))
  return pomodoro(input, context)
}

/** 这一轮的整分钟长度，给灵动小岛的第二行用。 */
function minutes(ms: number): number {
  return Math.max(1, Math.round(ms / 60000))
}

/**
 * 灵动小岛。药丸显示剩余时间，行显示正在进行什么、还剩多少，通知只发一次，
 * 在发现这一轮已经结束的那次查看上。
 */
function menuOf(context: PurrformContext, mark = true): PurrformResult {
  const z = zh(context)
  const dir = environment.dataDirectory
  const now = Date.now()
  const state = settle(load(dir), now)
  const idle = !state.finishedAt && !state.running && state.elapsedMs === 0
  // 没有在跑的，也没有刚结束的：根本不显示药丸。
  if (idle) return { menu_bar: { title: "", items: [] } }

  const left = remaining(state, now)
  const done = Boolean(state.finishedAt)
  const word = statusOf(state)
  let notice: string | undefined
  if (done && state.announcedAt !== state.finishedAt) {
    notice = z
      ? state.mode === "focus"
        ? "专注结束，休息一下"
        : "休息结束，回到专注"
      : state.mode === "focus"
        ? "Focus finished — take a break"
        : "Break over — back to focus"
    // 页面这条路径在这里标记；常驻路径要等宿主接下推送才标记，
    // 这样推送失败以后仍能补上通知。
    if (mark) keep(dir, { ...state, announcedAt: state.finishedAt })
  }

  return {
    menu_bar: {
      title: done ? (z ? "已完成" : "done") : state.running ? clock(left) : `${z ? "暂停" : "paused"} ${clock(left)}`,
      items: [
        {
          // 灵动小岛的行：是什么，然后还剩多少，然后状态颜色。
          // 药丸只保留单纯的倒计时。
          title: title(state.mode, z),
          subtitle: done
            ? (z ? `已完成 · ${minutes(state.totalMs)} 分钟` : `Finished · ${minutes(state.totalMs)} min`)
            : `${clock(left)} · ${minutes(state.totalMs)} ${z ? "分钟" : "min"}`,
          icon: done ? "checkmark.circle" : state.running ? "timer" : "pause.circle",
          // 在灵动小岛上点这一行会打开这个页面。
          run: "pomodoro",
          open: "pomodoro",
          status: word,
          // 两位小数：进度条不需要更多，多一位数字
          // 就会再向灵动小岛推一次。
          progress: done ? 1 : Math.round(progress(state, now) * 100) / 100,
        },
      ],
      notice,
    },
  }
}

/** 常驻处理函数隔多久看一次钟。 */
const RESIDENT_TICK = 250

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * 灵动小岛靠推送而不是轮询：`interval_seconds: 0` 让这个处理函数一直运行，
 * 倒计时在变化的那一秒就动，而不是等到下一次轮询，菜单没变时什么也不发。
 */
export async function status(input: PurrformInput, context: PurrformContext): Promise<void> {
  const dir = environment.dataDirectory
  let shown = ""
  for (;;) {
    // 绝不提前标记：通知要等宿主真正接下，才算送达。
    const menu = menuOf(context, false)
    const json = JSON.stringify(menu)
    if (json !== shown) {
      try {
        island.push(menu)
        shown = json
        const state = settle(load(dir), Date.now())
        if (state.finishedAt && state.announcedAt !== state.finishedAt) {
          keep(dir, { ...state, announcedAt: state.finishedAt })
        }
      } catch {
        // 还没有人在听：下次查看再试。
      }
    }
    await sleep(RESIDENT_TICK)
  }
}

function row(state: TimerState, now: number, z: boolean): PurrformListItem {
  const done = Boolean(state.finishedAt)
  const left = remaining(state, now)
  const spent = Math.round(elapsed(state, now) / 60000)
  const total = Math.round(state.totalMs / 60000)
  const actions: PurrformAction[] = []
  if (done) {
    actions.push({ title: z ? "开始专注" : "Start focus", run: "begin", payload: { mode: "focus" } })
    actions.push({ title: z ? "开始休息" : "Start break", run: "begin", payload: { mode: "break" } })
  } else if (state.running) {
    actions.push({ title: z ? "暂停" : "Pause", run: "hold" })
    actions.push({ title: z ? "重置" : "Reset", run: "reset" })
  } else if (state.elapsedMs > 0) {
    actions.push({ title: z ? "继续" : "Continue", run: "carryOn" })
    actions.push({ title: z ? "重置" : "Reset", run: "reset" })
  } else {
    actions.push({ title: z ? "开始专注" : "Start focus", run: "begin", payload: { mode: "focus" } })
    actions.push({ title: z ? "开始休息" : "Start break", run: "begin", payload: { mode: "break" } })
  }
  return {
    id: "timer",
    title: done ? `${title(state.mode, z)} · ${z ? "已完成" : "finished"}` : `${title(state.mode, z)} · ${clock(left)}`,
    subtitle: done
      ? `${total} ${z ? "分钟" : "min"}`
      : `${spent} / ${total} ${z ? "分钟" : "min"}`,
    icon: state.mode === "break" ? "cup.and.saucer" : "timer",
    accessories: [done ? (z ? "完成" : "done") : state.running ? (z ? "进行中" : "running") : (z ? "已暂停" : "paused")],
    progress: done ? 1 : progress(state, now),
    actions,
  }
}

/** 留着，这样 `state.ts` 里的时长从这里也能看见。 */
export const durations = { focus: FOCUS_MS, break: BREAK_MS }
