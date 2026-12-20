# 投稿指南

本仓库收录 Purrform 的社区扩展和主题。合并后由工作流自动打包、发布到 GitHub Releases，并写入签名的社区目录，用户在 Purrform 里即可安装。

`official/` 只放 Purrform 自己的官方扩展，不接受社区投稿。社区 PR 不要改这个目录，也不要使用 `app.purrform.` 开头的 id。

## 基本规则

- **一个 PR 只改一个扩展目录**，且只能包含该目录内允许的文件（见下文）。`check.yml` 会拒绝同时改多个扩展、或改到目录外的 PR，也会拒绝社区目录和 `official/` 混在同一次 PR 里。仓库本身（`.github/`、`tools/`、`docs/`）的修改请单独提 PR。
- `id` 全局唯一，使用反向域名（至少 3 段，每段 `[a-z0-9-]`，总长不超过 120），例如 `com.example.weather`。目录名必须等于 `id`。`app.purrform.*` 为官方保留，不接受。
- 每次更新都必须提升 `version`（`MAJOR.MINOR.PATCH`，可带 `-pre` 后缀），且高于目录里已发布的版本。已发布的版本不会被覆盖或重新发布。
- `name`、`description` 同时提供 `en` 和 `zh-Hans`；用户可见的文案不要硬编码在一种语言里，按 `context.locale` 选择。
- 不得混淆代码、动态下载并执行代码、收集与功能无关的用户数据，或把数据发送到 `declares.network` 之外的地方。

## 目录与文件

| 类型 | 目录 | 清单 | 产物 |
| --- | --- | --- | --- |
| 扩展 | `extensions/<id>/` | `manifest.json`（`contributes` 里的命令、划词浮条功能、积木等，可以同时有） | `.purrext` |
| 主题 | `themes/<id>/` | `theme.json` | `.purrtheme` |

允许的文件：`manifest.json` / `theme.json`、`main.ts`（或 `main.mjs` / `main.js`）及其他 `.ts` / `.js` / `.json` 源文件、`package.json` + `bun.lock`、`tsconfig.json`、`README.md`、`CHANGELOG.md`、`LICENSE`、`.gitignore`、顶层的 `.png` / `.jpg` 图标。不要提交 `node_modules/` 和打包产物。

## 开始

1. 复制 `extensions/com.example.hello/`，改掉目录名和 `manifest.json` 里的 `id`、`name`、`description`、`author`、`icon`。
   图标放一张正方形 PNG（推荐 256×256，128–1024 像素，不超过 64 KB），`icon` 写它的文件名（如 `icon.png`）。
   官网扩展页和 Purrform 都显示这张图；`icon` 写 SF Symbol 名或单个字符也能用，但官网只能显示占位色块，`plugin-tool scan` 会提示。
2. 类型定义在 `types/purrform.d.ts`（从 Purrform 主仓库同步，不要在这里修改），示例的 `tsconfig.json` 已经引用它。
3. 有第三方依赖时，在扩展目录里 `bun add <pkg>`，并提交 `package.json` 与 `bun.lock`。CI 用 `bun install --frozen-lockfile --ignore-scripts --production` 安装，**不会运行 install 脚本**；依赖会被打进包里。
4. 本地校验与打包（`plugin-tool` 随 npm 包 `@purrform/api` 安装，在扩展目录里用 `bunx plugin-tool …`；也可以从 Purrform 主仓库 Releases 下载）。`@purrform/api` 写在 `devDependencies` 里，CI 的 `--production` 安装不会装它，打包结果不受影响：

   ```sh
   plugin-tool validate extensions/<id>
   plugin-tool pack extensions/<id> /tmp/<id>.purrext
   # 主题
   plugin-tool theme validate themes/<id>
   plugin-tool theme pack themes/<id> /tmp/<id>.purrtheme
   ```

5. 提交 PR，按模板填写权限说明。

## 权限

`permissions` 和 `declares` 只申请真正用到的项，并在 PR 里逐条说明用途：

- `declares.network`：要访问的域名；未声明就使用 `fetch` / `WebSocket` 等会被 `plugin-tool` 拒绝。
- `declares.files`、`declares.processes`、`declares.native`：文件路径、子进程、原生库。`processes` 与 `native` 只在没有替代方案时才会被接受，评审会更严格。
- 每个 PR 的 Check 运行结果里有一份 “Permissions” 摘要，对比本次与已发布版本的差异。新增权限的更新需要重新评审。

## 合并之后

`publish.yml` 会创建 Release `<id>@<version>`（唯一资产 `<id>-<version>.<ext>`），更新并签名目录，部署到 GitHub Pages。客户端大约每 6 小时检查一次目录。目录里每个 id 保留最近 3 个版本，更早的 Release 会在每月清理时删除。

## 下架与问题报告

- 作者要下架自己的扩展：提 issue（`报告` 模板）或 PR 删除目录，由维护者执行下架。
- 发现恶意或严重安全问题：使用仓库的私密漏洞报告，不要公开提交。维护者可以发布撤销列表，让已安装的客户端停用指定版本。

## 运行环境

扩展默认在 Purrform 的受限环境里跑：不能联网、读写文件或运行程序，用户不用下载运行环境，安装页也不会显示「以你的身份运行」的警告。只有真的需要时才写 `"runtime": "bun"`，并在 `declares` 里写清要哪些主机、文件、进程。`plugin-tool validate` 会检查声明和代码对不对得上；声明了却没用到的能力，评审时会请你删掉。

## 许可证

提交即表示你同意以 MIT 许可证发布这些代码和图标（见仓库根目录 `LICENSE`）。扩展用到的 npm 依赖要和 MIT 兼容；图标不能用别人的商标或未授权的图片。
