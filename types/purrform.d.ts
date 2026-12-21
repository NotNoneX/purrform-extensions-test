// 从 Purrform 同步：packages/plugin-sdk/purrform.d.ts（不要在这里改）。
// 更新时，把那个文件覆盖过来（保留这两行头注释）。

// `@purrform/api`（ADR-0023 §5）：Purrform 为插件做的事。插件在
// Bun 里以用户自己的权限运行，所以网络、文件、进程和
// 存储直接用 Bun / Node API（`fetch`、`node:fs`、`bun:sqlite`、
// `Bun.spawn`），只在清单的 `declares` 里声明。
//
// 处理函数是入口文件的具名导出：
//
//   import { ui } from "@purrform/api"
//   export async function translate(input: PurrformInput, context: PurrformContext) { … }
//
// 文件放在 `environment.dataDirectory` 这个私有目录里。

type PurrformEffect =
  | { replace: string }
  | { copy: string }
  /**
   * 文字之外的剪贴板内容，至少一项。`files` 是绝对路径，粘贴时是文件本身；
   * `image` 是图片路径，规则同 `vision.recognizeText`；`concealed` 打上
   * nspasteboard.org 的隐藏标记，剪贴板管理工具不记下它（密码之类）。
   */
  | { copy: { text?: string; html?: string; files?: string[]; image?: string; concealed?: boolean } }
  | { preview: string }
  | { insert: string }
  | { open_url: string }
  | { open_app: string }
  | { keys: string | (string | { combo: string; wait_ms?: number })[] }
  /**
   * 一条通知。带 `actions`（最多三个）时，每个按钮被点击会运行本
   * 扩展的一个处理函数，并把 `{ action: <title> }` 作为 `input.payload`。
   */
  | { notify: { title: string; body?: string; actions?: { title: string; run: string }[] } }
  /** 需要 `run_shortcut`。 */
  | { shortcut: string | { name: string; input?: string } }
  /** 需要 `services`。按名称调用 macOS 服务项；在 Windows 上是发送到目标。 */
  | { service: { name: string; text: string } }
  /** 需要 `reveal_files`。 */
  | { reveal: string }
  /** 一行确认，不关闭启动器。 */
  | { hud: string }
  /** 什么都不说，关闭启动器。 */
  | { close: true }
  /** 回到启动器第一页，并保持打开。 */
  | { pop: true }

/** 列表项或详情上的一个动作。种类键恰好一个。第一个
 * 动作在 Return 上运行，第二个在 ⌘Return 上运行。 */
type PurrformAction = {
  title?: string
  shortcut?: string
  /** `destructive`：启动器会标出来，并在运行前询问。 */
  style?: "default" | "destructive"
} & (
  | { copy: string }
  | { paste: string }
  | { open_url: string }
  | { open_app: string }
  | { title: string; push: string; payload?: unknown }
  | { title: string; run: string; payload?: unknown }
  /** 绝对路径或 `~/…`。 */
  | { open_file: string }
  /** 快速查看预览。 */
  | { quick_look: string }
  /** 在访达中显示。需要 `reveal_files` 或 `file_search`。 */
  | { reveal: string }
)
/** 列表项或详情上的一张图。恰好一个键。`url` 必须是 https；
 * `asset` 是包内的 PNG。 */
type PurrformImage = { file: string } | { file_icon: string } | { asset: string } | { url: string }

interface PurrformListItem {
  id?: string
  title: string
  subtitle?: string
  icon?: string
  /** 用来代替 `icon`：缩略图、文件图标或图片。 */
  image?: PurrformImage
  accessories?: string[]
  keywords?: string[]
  section?: string
  actions?: PurrformAction[]
  /**
   * 行还在进行时为 0…1（下载、上传、扫描）。启动器在行底部
   * 画一条细进度条。超出范围的值会被拒绝，这样过期的百分比
   * 不能画到行外面。
   */
  progress?: number
  /** 变淡并被键盘跳过：这一行还不能选。 */
  disabled?: boolean
}

interface PurrformListView {
  list: {
    items: PurrformListItem[]
    search_placeholder?: string
    /** 设上则由扩展自己过滤：调用时带 `{ query }`。 */
    on_search?: string
    /** 图标网格，2–8 列。 */
    columns?: number
    /** 下拉菜单；其处理函数被调用时带 `{ filter: { id: value } }`。 */
    filter?: { id?: string; title?: string; handler: string; choices: { value: string; title: string }[] }
    /** 列表末尾以 `{ offset }` 调用；返回的项会追加。 */
    on_more?: string
    /**
     * 与 `on_more` 一起为 `false`：列表已经完整，启动器不再询问。
     * 缺省表示「可能还有更多」。
     */
    has_more?: boolean
    /** 显示在行上方，用来代替命令标题。 */
    title?: string
    /** 扩展还在获取；启动器在行上方显示转圈。 */
    is_loading?: boolean
    /** 行上方的一行字：页面已经处理过的问题。 */
    notice?: { style?: "info" | "success" | "failure"; text: string }
    empty?: {
      title?: string
      description?: string
      /** SF Symbol。 */
      icon?: string
      /** 空状态上的按钮（形状与行动作相同）。 */
      actions?: PurrformAction[]
    }
  }
}

interface PurrformDetailView {
  detail: {
    title?: string
    markdown?: string
    metadata?: { label?: string; value?: string | string[]; kind?: "text" | "tags" | "link" | "separator" }[]
    actions?: PurrformAction[]
    /** 显示在列表旁边，而不是替换列表。 */
    side?: boolean
    /** 文字上方的一张图。 */
    image?: PurrformImage
    /** 扩展还在获取正文。 */
    is_loading?: boolean
    /** 文字上方的一行。 */
    notice?: { style?: "info" | "success" | "failure"; text: string }
  }
}

interface PurrformFormField {
  id: string
  title: string
  kind?: "text" | "textarea" | "password" | "checkbox" | "dropdown" | "date" | "file" | "tags" | "description" | "separator"
  placeholder?: string
  default?: string | boolean
  required?: boolean
  choices?: { value: string; title: string }[]
  validation?: { pattern: string; message?: string }
}

interface PurrformFormView {
  form: {
    title?: string
    fields: PurrformFormField[]
    submit: { title?: string; handler: string }
  }
}

type PurrformView = PurrformListView | PurrformDetailView | PurrformFormView

/**
 * 这一行正在做什么。灵动小岛按它上色，而不是去读标题；状态项会忽略它。
 * 其他值会被拒绝。
 *
 * `attention`（contract v4）：这一行需要用户（批准或提问）。灵动小岛会自己
 * 打开、保持在最前，直到这一行改变才离开，所以只在扩展真的在等待时使用。
 */
type PurrformTaskStatus = "running" | "paused" | "queued" | "done" | "failed" | "cancelled" | "attention"

/**
 * 灵动小岛行上的按钮、它右键菜单里的一项，或通知上的按钮。`run` 是本扩展
 * 一个处理函数的名字；在行上时，它会把该行的 `payload` 作为 `input.payload`。
 */
type PurrformMenuButton = {
  /** 1–24 个字符。 */
  title: string
  run: string
  /** SF Symbol 名称，最多 64 个字符。 */
  icon?: string
  /** `primary`：用户最可能要点的按钮；`destructive`：画成红色。 */
  style?: "primary" | "destructive"
}

/**
 * 灵动小岛行上的播放控件（contract v4）：播放/暂停、上一首/下一首和进度条。
 * `playing` 时宿主自己推进 `elapsed`，所以只在它发生跳变时再发新值。
 * 每个控件是一个处理函数名；`seek` 收到的 `input.payload` 是
 * `{ position }`（秒，见 `PurrformSeekPayload`）。
 */
type PurrformMenuMedia = {
  playing: boolean
  /** 距曲目开始的秒数。 */
  elapsed?: number
  /** 曲目长度，单位秒。没有它就没有进度条。 */
  duration?: number
  toggle: string
  previous?: string
  next?: string
  seek?: string
}

/** `media.seek` 处理函数作为 `input.payload` 收到的内容。 */
type PurrformSeekPayload = { position: number }

/**
 * 灵动小岛上的拖放目标（contract v4）。用户把接受的内容拖到灵动小岛上时
 * 显示 `title`；放下时以 `PurrformDropPayload` 作为 `input.payload` 调用 `run`。
 */
type PurrformMenuDrop = {
  /** 1–40 个字符，拖到灵动小岛上时显示。 */
  title: string
  run: string
  /** 接受什么。默认 `["files"]`。 */
  kinds?: ("files" | "text" | "url")[]
}

/** `drop.run` 处理函数作为 `input.payload` 收到的内容。 */
type PurrformDropPayload = {
  /** 绝对路径。 */
  files?: string[]
  text?: string
  url?: string
}

/**
 * 灵动小岛上的一条一次性消息。灵动小岛会短暂打开，`sound: true` 时播放系统
 * 声音，VoiceOver 会把它读出来。
 */
type PurrformMenuNotice = {
  /** 最多 120 个字符。 */
  text: string
  style?: "info" | "success" | "failure"
  /** 1–2 个按钮。 */
  actions?: PurrformMenuButton[]
  sound?: boolean
}

type PurrformMenuItemBase = {
  /** 最多 60 个字符。 */
  title: string
  status?: PurrformTaskStatus
  /** 命令 id，由 `a-z`、`0-9` 和 `-` 组成，1–64 个字符。 */
  open?: string
  /** SF Symbol 名称，由 `A-Z a-z 0-9 . -` 组成，最多 64 个字符。 */
  icon?: string
  /** 灵动小岛上的第二行，最多 80 个字符。 */
  subtitle?: string
  /**
   * 药丸在多个进行中的任务之间轮换时，这一行显示的文字（「45% · 剩 1:20」），
   * 最多 24 个字符。没有它时药丸退回行标题，而行标题上通常没有数字。
   */
  pill?: string
  /** 仅 `run`：交给处理函数的 JSON，作为 `input.payload`，这样同一个菜单
   * 能说明指的是哪一行。 */
  payload?: unknown
  /** 画成灰色。 */
  disabled?: boolean
  /** 标题前的勾；每次都要带上，宿主不记住。 */
  checked?: boolean
  /** 行上方的分组标题，最多 40 个字符。 */
  section?: string
  /** 用来代替符号的图片，灵动小岛行上也会显示。 */
  image?: PurrformImage
} & (
  /** 条目还在进行时为 0…1，画成一条细进度条。 */
  | { progress?: number; indeterminate?: never }
  /** 正在进行，但没有可度量的进度：灵动小岛会让进度条动画。 */
  | { indeterminate: true; progress?: never }
) & (
  /**
   * Unix 纪元毫秒。宿主自己每秒走一次钟，所以扩展不必每秒推送：
   * `ends_at` 倒计时，`started_at` 正计时。
   */
  | { ends_at?: number; started_at?: never }
  | { started_at: number; ends_at?: never }
)

/** 只有 `run` 行可以带的字段；放在其他行上宿主会拒绝。 */
type PurrformMenuRunFields = {
  /** 灵动小岛行上的右键菜单，1–8 项。 */
  menu?: PurrformMenuButton[]
  /** 灵动小岛行上的播放控件。 */
  media?: PurrformMenuMedia
} & (
  /** 灵动小岛行上的一个按钮（「暂停」），这样常用动作不必打开页面。 */
  | { action?: PurrformMenuButton; actions?: never }
  /** 灵动小岛行上的 1–3 个按钮，用于批准/拒绝或单选提示。 */
  | { actions: PurrformMenuButton[]; action?: never }
)

/** 让 `copy` / `open_url` / 仅展示的行带不上仅 `run` 可用的字段。 */
type PurrformMenuNoRunFields = { action?: never; actions?: never; menu?: never; media?: never }

type PurrformMenuEntry =
  | PurrformMenuItemBase & PurrformMenuRunFields & { run: string }
  | PurrformMenuItemBase & PurrformMenuNoRunFields & { copy: string }
  | PurrformMenuItemBase & PurrformMenuNoRunFields & { open_url: string }

/**
 * `activity.start` / `update` / `end` 的一条实时行：字段与菜单项相同，但
 * `run`、`copy` 和 `open_url` 可选。没有它们时这一行只用于展示。
 */
type PurrformActivityItem =
  | PurrformMenuEntry
  | PurrformMenuItemBase & PurrformMenuNoRunFields & { run?: never; copy?: never; open_url?: never }

/** `menu_bar` 命令的返回值。 */
type PurrformMenuBar = {
  menu_bar: {
    /** 显示在状态项或刘海药丸上，最多 24 个字符。 */
    title?: string
    /**
     * 每件值得报告的事一条。在灵动小岛上每条是一行；在状态项上它们变成下拉菜单。
     *
     * `progress` 在条目还在进行时为 0…1，画成一条细进度条。`icon` 是显示在
     * 灵动小岛标题前的 SF Symbol 名称（ASCII），`subtitle` 是第二行——状态项
     * 都会忽略，因为放不下。`open` 是点灵动小岛这一行时打开的命令，这和在状态项
     * 菜单里选中该项是不同手势（那是 `run`、`copy` 或 `open_url` 做的），所以
     * 两者都可以设置。`indeterminate`、`ends_at` / `started_at`、`actions`、
     * `menu` 和 `media`（contract v4）同样只给灵动小岛。
     */
    items: (PurrformMenuEntry | { separator: true })[]
    /**
     * 只说一次，在某事完成的那次轮询上（「已完成 1 个下载」）。灵动小岛显示几秒；
     * 状态项会忽略。对象形式（contract v4）可以加样式、按钮和声音。
     */
    notice?: string | PurrformMenuNotice
    /** 让用户把文件、文字或链接拖到灵动小岛上。 */
    drop?: PurrformMenuDrop
  }
}

/** 处理函数的返回值：视图（视图命令）、效果、菜单栏、
 * 作为预览显示的字符串，或 null。 */
/**
 * `capsule` 命令的返回值。没写 `blocks` 的命令返回这一块的内容，`null` 表示现在没有内容（积木变暗）；
 * 写了 `blocks` 的命令按块 id 返回，没写到的块保持原样。
 */
type PurrformCapsuleResult = {
  capsule: PurrformCapsuleItem | null | Record<string, PurrformCapsuleItem | null>
}

type PurrformResult = PurrformView | PurrformMenuBar | PurrformCapsuleResult | PurrformEffect | PurrformEffect[] | string | null

/** `selection.populate` 的返回值：这一次要显示的功能。 */
interface PurrformPopulatedFunction {
  id: string
  title: string
  icon?: string
  /** 点击时调用。 */
  handler: string
  /** 点击时作为 `input.payload` 传回。 */
  payload?: unknown
}

type PurrformPopulation = { functions: PurrformPopulatedFunction[] } | PurrformPopulatedFunction[] | null

interface PurrformInput {
  /** 选中的文字（划词条功能与 `populate`）。 */
  text?: string
  /** Purrform 识别出的内容种类：url、email、base64、json、number、color、path、multiline_text、text。 */
  kinds?: string[]
  /** 选中内容可以原位替换。 */
  editable?: boolean
  /** 点的是划词条上的哪个功能。 */
  function?: string
  /** 该功能的 `contains` / `regex` 匹配到的部分（否则是整段文字）。 */
  matched?: string
  /** 正则捕获组（没参与的组为 null）。 */
  captures?: (string | null)[]
  /** 选区里找到的网页链接和邮箱地址。 */
  urls?: string[]
  emails?: string[]
  /** 选区所在的 App。 */
  app?: { id: string; name: string }
  /** 选区所在的网页（浏览器），有则提供。 */
  browser?: { url: string; title: string }
  /** 点击时按住的键。 */
  modifiers?: { command: boolean; option: boolean; shift: boolean; control: boolean }
  /** 配合 `capture: ["html"]` / `["markdown"]`（尽力而为）。 */
  html?: string
  markdown?: string
  /** 无视图命令运行前输入的一行（`accepts_argument`）。 */
  argument?: string
  /** 命令 `arguments` 的值，以 id 为键。 */
  arguments?: Record<string, string>
  /** 搜索文字。发给列表的 `on_search` 处理函数；用户在启动器里输入时，也发给标了 `root_search` 的视图命令。 */
  query?: string
  /** 提交的表单值，给表单的 `submit.handler`。 */
  form?: Record<string, string | boolean>
  /** 调用本处理函数的 push / run 动作的 `payload`。 */
  payload?: unknown
  /** 动作（`contributes.actions`）运行时是 `"action"`。 */
  event?: string
  /** 动作的 `id`。 */
  action?: string
  /** 动作：选中的选项（`options` 里的 `id`）；没有选项时不给。 */
  option?: string
  /** 动作拿到的东西：文件或文件夹给 `path`（这次授权给本扩展），网址给 `url`，文字给 `text`；不接输入的动作是空数组。 */
  items?: ({ path: string } | { url: string } | { text: string })[]
}

interface PurrformContext {
  trigger: "launcher" | "rule" | "variable" | "selection" | "populate" | "background" | "event"
  /** 由另一个扩展通过 `commands.call` 调用时，是谁在调用。 */
  caller?: { id: string }
  /** 用户运行命令时所在的 App（启动器和规则调用；前台是 Purrform 时没有）。 */
  app?: { id: string; name: string }
  /** 当前浅色还是深色。 */
  appearance: "light" | "dark"
  settings: Record<string, string | number | boolean>
  locale: string
  purrform_version: string
  /** 与 `@purrform/api` 的 `environment` 是同一个对象。 */
  environment: {
    dataDirectory: string
    cacheDirectory: string
    purrformVersion: string
    platform: string
    apiLevel: number
  }
}

type PurrformHandler = (
  input: PurrformInput,
  context: PurrformContext,
) => PurrformResult | PurrformPopulation | Promise<PurrformResult | PurrformPopulation>

/** 文件、文件夹或 App（`files.list`、`files.stat`、`files.search`）。 */
interface PurrformFileEntry {
  name: string
  path: string
  kind: "file" | "directory" | "app" | "symlink"
  hidden: boolean
  /** 字节数（仅文件）。 */
  size?: number
  /** 最后修改时间，自 1970 起的毫秒数。 */
  modified?: number
}
interface PurrformWindow {
  app: { id: string; name: string }
  title: string
  /** 点，原点在主显示器左上角。 */
  frame: PurrformRect
  minimized: boolean
  /** 窗口所在显示器的可见区域。 */
  display?: PurrformRect
}
interface PurrformRect { x: number; y: number; width: number; height: number }
type PurrformWindowPreset =
  | "left_half" | "right_half" | "top_half" | "bottom_half"
  | "left_third" | "center_third" | "right_third" | "left_two_thirds" | "right_two_thirds"
  | "top_left" | "top_right" | "bottom_left" | "bottom_right"
  | "maximize" | "almost_maximize" | "center"
/** 事件处理函数作为 `input` 收到的内容（`contributes.events`）。 */
type PurrformEventInput =
  | { event: "clipboard"; text: string; types: string[]; app: { id: string; name: string } }
  | { event: "app_activated"; app: { id: string; name: string } }
  /** 需要 `app_events`。 */
  | { event: "app_launched"; app: { id: string; name: string } }
  | { event: "app_quit"; app: { id: string; name: string } }
  /** 需要 `system_events`。 */
  | { event: "wake" }
  | { event: "display_changed" }
  /** 需要 `input_state`（ADR-0045）。输入法真的换了才发，光标进新输入框不算。 */
  | { event: "input_source_changed"; glyph: string; name: string; id: string }
  | ({ event: "modifiers_changed" } & PurrformModifiers)

declare module "@purrform/api" {
  export const ui: {
    /** 替换当前启动器视图，每次调用最多 300 次。达到上限或视图无效时
     * 解析为 false。 */
    update(view: PurrformView): Promise<boolean>
    toast(opts: { style?: "info" | "success" | "failure"; title?: string; message?: string }): Promise<null>
    confirm(opts: { title?: string; message?: string; confirm?: string; cancel?: string }): Promise<boolean>
  }
  /**
   * 仅用于常驻的 `menu_bar` 处理函数（`interval_seconds: 0`）：立刻发送
   * 菜单，而不是把它作为返回值。Purrform 保留最近一次，直到下一次推送，
   * 灵动小岛会马上响应。
   */
  export const status: { push(menu: PurrformMenuBar): void }
  /**
   * 来自任意命令、任意触发的灵动小岛实时行，不限于 `menu_bar` 命令。每一条
   * 都显示在本扩展下，直到结束。同时最多 8 条；启动它的进程退出时会替你
   * 结束。用户在扩展详情里关掉「灵动小岛」后什么都不显示。需要在清单里写
   * `"surfaces": ["island"]`（ADR-0046），否则报 `undeclared_surface`。
   */
  export const activity: {
    /** 显示一行，并解析为它的 id。 */
    start(item: PurrformActivityItem): Promise<string>
    /** 用 `item` 替换这一行。 */
    update(id: string, item: PurrformActivityItem): Promise<void>
    /** 移除这一行。带 `item`（例如状态 `done`）时，那个最终状态会先
     * 停留几秒。 */
    end(id: string, item?: PurrformActivityItem): Promise<void>
  }
  /** 系统状态（ADR-0045），不需要权限。`stats` 第一次调用时 CPU 和网速还没有差值，为 `null`。 */
  export const system: {
    stats(): Promise<PurrformSystemStats>
    /** 打开系统设置的某一页，只给用户发起的调用（例如点积木）。 */
    openSettings(pane: "battery" | "keyboard"): Promise<boolean>
  }
  /** 当前输入法（ADR-0045），需要 `input_state`。`next` 切到下一个，只给用户发起的调用。 */
  export const inputSource: {
    current(): Promise<{ glyph: string; name: string; id: string } | null>
    next(): Promise<boolean>
  }
  /**
   * 修饰键状态（ADR-0045），需要 `input_state`。`release` 给似乎卡住的修饰键补发松开，
   * 还需要 `send_keys`，只给用户发起的调用；没有卡住的键时返回 `false`。
   */
  export const modifiers: {
    current(): Promise<PurrformModifiers>
    release(): Promise<boolean>
  }
  /**
   * 积木胶囊里的积木（ADR-0044）。积木在清单里声明成 `mode: "capsule"` 的命令，
   * 处理函数返回这一块的内容（`PurrformCapsuleItem` 或 `null`），宿主按 `interval` /
   * `interval_seconds` / `schedule` 刷新。摆在哪里由用户决定。用户关掉积木胶囊或
   * 「显示扩展的内容」时返回 `unavailable`。
   */
  export const capsule: {
    /** 立刻给积木 `block` 换内容，`null` 清空。块 id 是 `blocks` 里的 id，没写 `blocks` 的命令用命令 id。
     * 清单里没有这块或用户关掉了它所在的命令时报 `unknown_capsule_block`。每块每秒最多画 4 次，
     * 多出来的只画最后一次。 */
    update(block: string, item: PurrformCapsuleItem | null): Promise<void>
  }
  /** 需要 `clipboard_read`，并且必须是用户发起的调用。 */
  export const clipboard: { readText(): Promise<string | null> }
  /**
   * 前台 App 里选中的文字，给启动器命令和规则用。需要 `selected_text`，并且
   * 必须是用户发起的调用。只通过辅助功能读取，不碰剪贴板；密码框、没有选中
   * 或读不到时为 null。
   */
  export const selection: {
    read(): Promise<{
      text: string
      editable: boolean
      app: { id: string; name: string }
      browser?: { url: string; title: string }
    } | null>
  }
  /** 一台 MCP 服务器：本地命令或网址。值都已填好，可能含令牌，不要写进日志或返回给界面。 */
  type PurrformMCPServer =
    | { name: string; command: string; args: string[]; env: Record<string, string> }
    | { name: string; url: string; headers: Record<string, string> }
  /** 「设置 › MCP 服务器」（ADR-0052）。需要 `mcp_servers` 权限，只在 Bun 里可用。
   * 用户改了列表时，宿主会重新调用本扩展的动作来源 `list`。 */
  export const mcp: {
    servers(): Promise<PurrformMCPServer[]>
  }
  /** 动作来源（`contributes.action_providers`，ADR-0052）。 */
  export const actions: {
    /** 列表变了（例如用户加了一个 MCP 服务器）：宿主稍后重新调用各个 `list`。
     * 在 `list` 里调用、或清单里没有动作来源时报 `not_allowed_now`。 */
    refresh(): Promise<null>
  }
  export const commands: {
    /** 本次调用返回后再运行本扩展的另一条命令。 */
    launch(id: string, args?: Record<string, string>): Promise<boolean>
    /** 需要正在运行的命令带 `dynamic_subtitle`。 */
    setSubtitle(text: string): Promise<null>
    /**
     * 请另一个扩展运行它的一个函数，并把回答作为文本返回。只能调用对方在
     * `contributes.provides` 里列出的函数，否则以 `not_provided` 失败。被调用方
     * 以 `background` 触发运行，看不到选区、屏幕和按键，`context.caller` 是
     * 调用方的 id。最多三层调用。
     */
    call(id: string, handler: string, input?: Record<string, unknown>): Promise<string | null>
  }
  /**
   * 一个跟着用户跨设备走的小型键值存储（属于加密同步），200 个键、
   * 256 KB。值是字符串，每个最多 64 KB。不需要权限；大小由宿主强制。
   */
  export const storage: {
    get(key: string): Promise<string | null>
    set(key: string, value: string): Promise<boolean>
    remove(key: string): Promise<boolean>
    keys(): Promise<string[]>
    clear(): Promise<null>
  }
  /** 可丢弃，仅本机：最多 10 MB / 500 条的 LRU。 */
  export const cache: {
    get(key: string): Promise<string | null>
    set(key: string, value: string): Promise<boolean>
    clear(): Promise<null>
  }
  /**
   * 进程比启动它的那次调用活得更久的任务。Purrform 负责记账，检查 pid
   * 是否还是同一个进程，并清掉旧条目；灵动小岛显示还活着的那些。
   */
  export const jobs: {
    start(opts: { title: string; subtitle?: string; pid?: number; payload?: unknown }): Promise<PurrformJob>
    update(id: string, patch: { state?: "queued" | "running" | "paused" | "done" | "failed" | "cancelled"; percent?: number; note?: string; subtitle?: string; title?: string }): Promise<PurrformJob>
    finish(id: string, state: "done" | "failed" | "cancelled", note?: string): Promise<PurrformJob>
    all(): Promise<PurrformJob[]>
    cancel(id: string): Promise<PurrformJob>
    forget(id: string): Promise<boolean>
  }
  /** 访达里选中的路径。需要 `finder_selection`，并且必须是用户发起的调用。 */
  export const finder: { selection(): Promise<string[]> }
  /** 需要 `screen_capture`，并且必须是用户发起的调用。返回 PNG 的
   * 路径，取消时为 null。 */
  export const screen: { capture(opts?: { mode?: "interactive" | "screen" }): Promise<string | null> }
  /**
   * 图片里的文字，由 macOS 识别。只读三种图：本扩展 `screen.capture` 截的屏、
   * 本扩展自己文件夹里的文件，以及用户在 15 分钟内交给它的文件（访达选区、
   * `files.pick`、文件参数、表单文件字段、拖到灵动小岛上的文件）。其他路径以
   * `not_granted` 失败。
   */
  export const vision: {
    recognizeText(path: string, opts?: { languages?: string[]; fast?: boolean }): Promise<{
      text: string
      lines: { text: string; confidence: number; box: PurrformRect }[]
    }>
  }
  /** 需要 `window_control`；从定时运行和事件调用时还需要 `background_scripts`。 */
  export const windows: {
    focused(): Promise<PurrformWindow | null>
    list(opts?: { app?: string }): Promise<PurrformWindow[]>
    /** 移动焦点窗口（或 `app` 的最前窗口）。 */
    setFrame(opts: { app?: string; preset?: PurrformWindowPreset; frame?: PurrformRect; display?: "next" | "previous" }): Promise<PurrformWindow | null>
  }
  export const files: {
    /** 需要 `file_search`：主文件夹里的名字和 App，来自
     * Purrform 的索引，精确匹配和前缀匹配排在前面。 */
    search(query: string, opts?: { kind?: "any" | "file" | "folder" | "app"; limit?: number }): Promise<PurrformFileEntry[]>
    /**
     * 需要 `manage_files`，并且必须是用户发起的调用。trash 移到废纸篓；
     * move 需要一个目标文件夹。每次调用最多 50 条路径，Purrform 自己的数据
     * 以 `forbidden_path` 拒绝。有路径不是用户交给本扩展的（见 `vision`），
     * Purrform 会先列出文件问用户，用户取消时以 `cancelled` 失败。
     * `failed` 是没处理成的路径。
     */
    trash(paths: string[]): Promise<{ moved: number; failed: string[] }>
    move(paths: string[], to: string): Promise<{ moved: number; failed: string[] }>
    /**
     * 打开面板让用户选，这样扩展不必伪造路径。不需要权限，但必须是用户发起
     * 的调用。选中的路径算作用户交给本扩展的。
     */
    pick(opts?: { kind?: "file" | "folder"; multiple?: boolean }): Promise<string[]>
  }
  /** 由 Purrform 完成登录，并保管、刷新令牌。 */
  export const oauth: {
    signIn(id: string): Promise<boolean>
    /**
     * 给清单里写了 `device_authorization_url` 的服务走设备码流程：打开浏览器、
     * 显示验证码，并立刻返回 "pending"。结果用 `status(id)` 轮询。必须是用户
     * 发起的调用。
     */
    deviceSignIn(id: string): Promise<"pending" | "signed_in" | "unsupported">
    signOut(id: string): Promise<boolean>
    status(id: string): Promise<"signed_in" | "signed_out" | "expired">
    /** 自己去发送的访问令牌；已登出时为 null。 */
    token(id: string): Promise<string | null>
  }
  export const environment: {
    /** 本插件的私有文件夹；一直保留到卸载。 */
    readonly dataDirectory: string
    /** 随时可能被清空。 */
    readonly cacheDirectory: string
    readonly purrformVersion: string
    readonly platform: string
    /**
     * 本 App 提供的 API 级别（ADR-0031）。拿它和你需要的级别比较，
     * 然后降级，而不是在较旧的 App 上做到一半才失败。
     */
    readonly apiLevel: number
  }
  /** 本 App 提供该名称的 API 时为 true，例如 `has("activity.start")`。 */
  export function has(name: string): boolean
}

// 这个文件是全局脚本（不是模块），顶层声明本来就是全局的；`declare global` 在这里
// 不合法，会让 TypeScript 丢掉里面的类型。
/** `capsule` 命令的返回值与 `capsule.update` 的内容。 */
interface PurrformCapsuleItem {
  /** 图标下的一行字，1–8 个字符。和 `lines` 二选一；只有 `glyph` 时可以不写。 */
  text?: string
  /**
   * 两行形态，例如上传 / 下载：正好 2 行，每行 1–6 个字符，每行可选 `color`。
   * 不画图标和圆环，不能和 `text`、`icon`、`value`、`color` 同用。
   */
  lines?: [PurrformCapsuleLine, PurrformCapsuleLine]
  /** 给读屏的完整说明，1–40 个字符、一行。不写时读 `text`。 */
  title?: string
  /** 0–1 的圆环进度。不写时只显示图标。 */
  value?: number
  /** SF Symbol 名，例如 `bolt.fill`。不写时用命令或清单里的图标。和 `glyph` 二选一。 */
  icon?: string
  /** 代替图标的一两个字，例如输入法的「中」「A」。和 `icon` 二选一；只写它时 `text` 可以不写。 */
  glyph?: string
  /**
   * 不等指针移上去，积木自己弹出来（输入法切换、修饰键卡住这类提示），内容在就一直弹着，
   * 配合 `seconds` 让它过一会儿收回。需要 `capsule_notice`，没申请时忽略。
   */
  notice?: boolean
  /** 圆环和图标下那行字的颜色。不写时圆环 `orange`、字白色。 */
  color?: PurrformCapsuleColor
  /** `warning` 显示成黄色（盖过 `color`）。默认 `normal`。 */
  tone?: "normal" | "warning"
  /** 多少秒后清空（1–3600）。不写就一直显示，直到下次刷新或 `update`。 */
  seconds?: number
  /** 点它时运行的处理函数（入口文件的具名导出）。不写时不能点。 */
  handler?: string
}

/** 积木胶囊的颜色，按名字取；都在黑底上看得清，主题可以替换。 */
type PurrformCapsuleColor = "blue" | "teal" | "green" | "yellow" | "orange" | "red" | "purple" | "pink"

/** `system.stats()` 的结果。0–1 的比例；上传、下载是每秒字节数。没有电池的 Mac `hasBattery` 为 false。 */
interface PurrformSystemStats {
  cpu: number | null
  memory: number | null
  battery: number | null
  charging: boolean
  hasBattery: boolean
  upload: number | null
  download: number | null
}

/** 修饰键状态：`stuck` 是似乎卡住的键（⌃⌥⇧⌘），按这个顺序。 */
interface PurrformModifiers {
  capsLock: boolean
  hyper: boolean
  stuck: string[]
}

/** 两行形态里的一行：文字，或带颜色的文字。 */
type PurrformCapsuleLine = string | { text: string; color?: PurrformCapsuleColor }

/** 一行形状的任务记录，即 `jobs.*` 的返回值。 */
interface PurrformJob {
  id: string
  title: string
  subtitle: string
  state: "queued" | "running" | "paused" | "done" | "failed" | "cancelled" | "lost"
  percent?: number
  note: string
  pid?: number
  startedAt: string
  updatedAt: string
}
