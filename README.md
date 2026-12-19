# Purrform 扩展仓库

Purrform 的扩展、划词动作和主题都从这里发布。官方扩展放在 `official/`，社区作者通过 Pull Request 提交到 `extensions/`、`actions/`、`themes/`。合并后，GitHub Actions 打包、建 Release，并签名两份目录：官方目录和社区目录，部署在本仓库的 GitHub Pages。Purrform App 的扩展中心和官网扩展页都直接读这两份目录，发布扩展不需要发新版 App，也不需要重建官网。

- 想写一个扩展：看 [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)。
- 维护者评审、下架、紧急撤销、密钥轮换：看 [docs/REVIEW.md](docs/REVIEW.md)。
- 第一次建仓库或迁移仓库：看 [docs/SETUP.md](docs/SETUP.md)。

English summary at the end.

## 用户怎么拿到扩展

在 Purrform 的扩展中心或官网扩展页点安装。App 先显示审查页：会用到哪些地方、要哪些权限、来自哪个目录。用户确认后才下载，下载后核对目录里记的 SHA-256 和清单，一致才安装。

| 来源 | 谁能发布 | 发布前的把关 |
|---|---|---|
| 官方目录 | 仓库主人 | PR 评审，合并后还要在 Environment `official-catalog` 里由主人批准 |
| 社区目录 | 任何人提 PR | `check.yml` 自动检查，CODEOWNERS 评审通过才能合并；合并即发布 |

同一个 id 在两份目录里都有时，App 以官方目录为准。社区目录拒绝 `app.purrform.*`，官方目录只收这个前缀。

## 目录结构

```text
extensions/<id>/                 社区扩展（打包为 .purrext）
actions/<id>/                    社区划词动作（.purrpop）
themes/<id>/                     社区主题（.purrtheme）
official/extensions/<id>/        官方扩展，id 以 app.purrform. 开头
official/actions/<id>/           官方划词动作，同上
revocations/                     撤销列表：source.json（明文）与 revocations.json（离线签名）
tools/                           工作流用的 TypeScript 脚本（bun 运行）与单元测试
types/purrform.d.ts              扩展 API 类型，与 @purrform/api 同步
dist/                            只由工作流写入并部署到 Pages，不提交（仅保留 .gitkeep）
docs/                            投稿指南、维护手册、建仓步骤
.github/                         工作流、复合 Action、config.env、CODEOWNERS、PR / Issue 模板
```

每个扩展目录都是独立的项目根：`manifest.json`（主题为 `theme.json`）、`main.ts`、可选的 `package.json` 与 `bun.lock`、`README.md`、图标。`id` 用反向域名，全局唯一，目录名必须等于 `id`。社区示例见 `extensions/com.example.hello/`，官方目录的约定见 [official/README.md](official/README.md)。

## 本地开发

```sh
bunx -p @purrform/api plugin-tool init my-extension com.example.my-extension
cd my-extension && bun install
bun run validate                          # 等于 plugin-tool validate .
bun run pack                              # 打出 .purrext，拖进 Purrform 的扩展中心试装
```

在本仓库里：

```sh
bun test tools/test                       # 工作流脚本的单元测试
plugin-tool validate extensions/<id>      # 主题：plugin-tool theme validate themes/<id>
plugin-tool pack extensions/<id> <输出文件>.purrext
```

## 发布产物

下表的 `<owner>/<repo>` 是本仓库在 GitHub 上的位置。

| 位置 | 内容 |
|---|---|
| Release `<id>@<version>` | 唯一资产 `<id>-<version>.<ext>`；tag 创建后不再覆盖 |
| `https://<owner>.github.io/<repo>/official/catalog.v1.json` | 官方目录，官方密钥签名，120 天过期 |
| `https://<owner>.github.io/<repo>/catalog.v1.json` | 社区目录，社区密钥签名，30 天过期，每周自动重签 |
| `https://<owner>.github.io/<repo>/revocations.json` | 撤销列表，离线签名，工作流只复制 |
| `https://<owner>.github.io/<repo>/stats.json`、`official/stats.json` | 官网扩展页用的公开数据（不签名）：下载量、近 7 / 30 天下载量、上架与更新时间、图标路径 |
| `https://<owner>.github.io/<repo>/icons/`、`official/icons/` | 最新版本清单 `icon` 指向的包内 PNG |
| Release `plugin-tool-v<version>` | 工作流用的 `plugin-tool`、`license-tool` 预编译版本，见下文「开发者工具」 |

目录 payload：`{format_version: 1, sequence, generated_at_unix, expires_at_unix, plugins: [...], themes: [...], revoked: []}`。每个条目是 `{manifest, sha256, size, package, summary: {en, zh-Hans}}`，`package` 是完整的 Release 下载地址（tag 里的 `@` 编码为 `%40`）。每个 id 保留最近 3 个版本。

重签只签目录这一个文件：读入已发布的目录，sequence 加 1，重算过期时间，签一次。扩展包不重新下载、打包或签名，App 用目录里的 SHA-256 核对包。所以扩展再多，重签也只要一两分钟，时间主要花在准备运行环境上。

## 工作流

| 文件 | 触发 | 作用 |
|---|---|---|
| `check.yml` | `pull_request` | 只读、无密钥：检查改动范围、校验、打包、比较版本，在 Job Summary 列出权限变化 |
| `publish.yml` | push 到 main（`extensions/`、`actions/`、`themes/`、`official/`、`revocations/revocations.json`）、手动 | 打包新版本、建 Release、签名社区目录并部署。有官方项目时，另在 `official-catalog` 等主人批准后签名官方目录，再部署一次 |
| `resign.yml` | 每周一自动、手动 | 自动运行只重签社区目录，不需要批准，并检查官方目录还剩几天（不到 21 天时失败提醒）。手动运行时默认连官方目录一起重签，官方那一步要主人批准 |
| `prune.yml` | 每月 1 日、手动（默认 dry-run） | 删除两份目录都不再引用的 Release 与 tag |
| `stats.yml` | 每天、手动 | 不签名：原样复制两份目录和撤销列表，重新生成 `stats.json` 与 `icons/` 后部署。手动运行时可以从之前的 Publish 产物恢复丢掉的官方目录 |

`publish.yml`、`resign.yml`、`prune.yml`、`stats.yml` 共用并发组 `publish`，同一时间只有一个在写 Pages。官方作业等批准期间会占着这个组，所以要及时批准。

## 安全模型

- PR 里的代码只被 `bun build` 打包，不执行；依赖安装带 `--ignore-scripts`。`check.yml` 只用 `pull_request` 触发，拿不到任何 secret。
- 社区密钥 `COMMUNITY_CATALOG_KEY` 只在 Environment `catalog-signing`，只允许 main 使用。官方密钥 `OFFICIAL_CATALOG_KEY` 只在 Environment `official-catalog`，只允许 main，且每次都要主人批准。签名时写入 0600 临时文件，签完即删。
- App 用两把不同的公钥分别验证两份目录，并拒绝社区目录里的 `app.purrform.*`。包只从本仓库的 Release 下载，核对 SHA-256 和大小。
- 撤销列表由离线密钥签名，这把私钥从不进入 GitHub。社区密钥泄露时，可以在撤销列表里吊销它。
- 每个目录带 sequence 和过期时间，App 不接受比已收到的更旧的目录，防止重放。

## 日常运维

| 什么时候 | 做什么 |
|---|---|
| 有官方 PR 合并 | 收到 `official-catalog` 的审批通知后批准 |
| 每周一 | 看一眼 `resign.yml` 是否成功；失败时社区目录 30 天后过期 |
| 官方目录剩不到 21 天 | 每周一的 `resign.yml` 会失败，GitHub 发邮件提醒。手动运行 `resign.yml` 并批准 |
| 每天 | `stats.yml` 自动运行；停了只是官网的下载量不再更新 |
| 工具规则变了 | 维护者重新发布 `plugin-tool-v<version>`，见下节 |

故障处理（官方目录从 Pages 上消失、密钥轮换、紧急撤销）见 [docs/REVIEW.md](docs/REVIEW.md)。

## 开发者工具

工作流从本仓库的 Release `plugin-tool-v<version>` 下载 `plugin-tool` 与 `license-tool`（`.github/actions/purrform-tools`），并核对每个压缩包旁边的 `.sha256`。版本由 `.github/config.env` 的 `PURRFORM_TOOL_VERSION` 指定。工具源码不公开，由 Purrform 维护者编译后上传（主仓库 `scripts/release/publish_tools.sh`），包含 macOS（Apple 芯片、Intel）和 Linux x64 三个平台。

扩展作者不用碰这些：本地开发用 npm 包 `@purrform/api` 带的 `plugin-tool`。

## 许可证

整个仓库以 MIT 许可证发布（[LICENSE](LICENSE)），包括官方扩展源码、工作流和工具脚本。社区投稿按同一许可证提交，PR 模板里会请作者确认；扩展用到的第三方依赖需要与 MIT 兼容。`plugin-tool`、`license-tool` 的预编译程序不在仓库里，不属于这份许可证。

## English

This repository publishes Purrform extensions, selection actions and themes. Official items live under `official/` (ids start with `app.purrform.`); community authors open one pull request per item under `extensions/`, `actions/` or `themes/`.

`check.yml` validates and packs every pull request with a read-only token and no secrets. After merge, `publish.yml` creates an immutable Release `<id>@<version>` and signs two catalogs with `license-tool sign-catalog`: the community catalog in the `catalog-signing` environment (merging is the gate), and the official catalog in the `official-catalog` environment (the owner approves each run). Both are deployed to GitHub Pages, where the Purrform app and website read them directly. `resign.yml` re-signs the community catalog every week without approval; the official catalog (120 days) is re-signed by running it manually and approving. `prune.yml` removes releases neither catalog references, and `stats.yml` refreshes the unsigned website data daily.

Everything in this repository is MIT licensed, and contributions are accepted under the same license. See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) to write an extension, [docs/REVIEW.md](docs/REVIEW.md) for maintenance and [docs/SETUP.md](docs/SETUP.md) to set up the repository (Chinese).
