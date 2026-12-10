// 各工具共用的仓库布局规则：项目放在哪、项目可以包含哪些
// 文件、id 和 Release 名称长什么样。
//
// 社区项目在 `extensions/`、`actions/`、`themes/`。
// 官方项目在 `official/extensions/`、`official/actions/`（没有官方主题）。

export type Category = "extensions" | "actions" | "themes"
export type PackageExt = "purrext" | "purrpop" | "purrtheme"

export interface CategoryInfo {
  /** 项目根目录的清单文件。 */
  manifest: string
  /** `plugin-tool pack` 必须产出的包文件扩展名。 */
  ext: PackageExt
}

export const CATEGORIES: Record<Category, CategoryInfo> = {
  extensions: { manifest: "manifest.json", ext: "purrext" },
  actions: { manifest: "manifest.json", ext: "purrpop" },
  themes: { manifest: "theme.json", ext: "purrtheme" },
}

/** 官方目录收录的类别。主题只在社区目录。 */
export const OFFICIAL_CATEGORIES: readonly Category[] = ["extensions", "actions"]

/** 此前缀下的 id 属于 Purrform 官方目录。 */
export const RESERVED_PREFIX = "app.purrform."
/** 吊销条目把 id 限制在 120 个字符，项目也一样。 */
export const MAX_ID_LENGTH = 120

const ID_PART = /^[a-z0-9-]+$/

// 拉取请求可以在项目目录里新增或修改的路径。
// 图片只允许在顶层：plugin-tool 从项目根目录打包图片。
const ALLOWED_FILES: RegExp[] = [
  /^(manifest|theme|package|tsconfig)\.json$/,
  /^bun\.lock$/,
  /^(README|CHANGELOG)(\.[A-Za-z-]+)?\.md$/,
  /^LICENSE(\.(md|txt))?$/,
  /^\.gitignore$/,
  /^[A-Za-z0-9_.-]+\.(png|jpg|jpeg)$/,
  /^([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(ts|tsx|mts|js|mjs|json)$/,
]

export interface ProjectRef {
  category: Category
  id: string
  /** 相对于仓库根目录。社区是 `<category>/<id>`，官方是 `official/<category>/<id>`。 */
  dir: string
  /** 项目目录内的路径；目录本身则为空。 */
  inner: string
  /** 落在 `official/` 下。 */
  official: boolean
}

export function isCategory(value: string): value is Category {
  return Object.hasOwn(CATEGORIES, value)
}

export function isOfficialCategory(category: Category): boolean {
  return (OFFICIAL_CATEGORIES as readonly string[]).includes(category)
}

/** 反向 DNS：至少三段，每段由 [a-z0-9-] 组成，用点分隔。 */
export function isValidId(id: string): boolean {
  if (id.length === 0 || id.length > MAX_ID_LENGTH) return false
  const parts = id.split(".")
  return parts.length >= 3 && parts.every((part) => ID_PART.test(part))
}

export function isReservedId(id: string): boolean {
  return id === RESERVED_PREFIX.slice(0, -1) || id.startsWith(RESERVED_PREFIX)
}

/** 官方目录只收此前缀；`app.purrform` 本身（没有下一段）不算。 */
export function isOfficialId(id: string): boolean {
  return id.startsWith(RESERVED_PREFIX)
}

/** 仓库路径所属的项目；项目外的路径为 null。 */
export function projectOf(path: string): ProjectRef | null {
  const parts = path.split("/")
  const official = parts[0] === "official"
  if (official) parts.shift()
  const [category, id, ...rest] = parts
  if (!category || !isCategory(category) || !id || rest.length === 0) return null
  if (official && !isOfficialCategory(category)) return null
  const dir = official ? `official/${category}/${id}` : `${category}/${id}`
  return { category, id, dir, inner: rest.join("/"), official }
}

export function isAllowedProjectFile(inner: string): boolean {
  if (inner.split("/").includes("node_modules")) return false
  return ALLOWED_FILES.some((pattern) => pattern.test(inner))
}

/** 一个已发布版本的 Release 标签和资源名。 */
export function releaseNames(id: string, version: string, ext: PackageExt): { tag: string; file: string } {
  return { tag: `${id}@${version}`, file: `${id}-${version}.${ext}` }
}
