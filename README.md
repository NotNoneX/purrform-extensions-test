# Purrform 社区扩展仓库（模板）

这是 `purrform/extensions`（占位名）的仓库模板：社区作者通过 Pull Request 提交 Purrform 启动器扩展、划词动作和主题，合并后由 GitHub Actions 打包、发布到 GitHub Releases，并生成签名的社区目录（catalog），部署在 GitHub Pages。Purrform 客户端读取这份目录来展示和安装社区扩展。

设计依据：Purrform 主仓库 `docs/adr/0030-community-extensions.md`。

## 目录结构

```text
extensions/<id>/      启动器扩展（打包为 .purrext）
actions/<id>/         划词动作（打包为 .purrpop）
themes/<id>/          主题（打包为 .purrtheme）
revocations/          撤销列表：source.json（明文）与 revocations.json（主密钥离线签名）
tools/                工作流使用的 TypeScript 脚本（bun 运行）与单元测试
types/purrform.d.ts   扩展 API 类型，从 Purrform 主仓库同步
dist/                 只由工作流写入并部署到 Pages，不提交到 main（仅保留 .gitkeep）
docs/                 CONTRIBUTING.md（投稿指南）、REVIEW.md（评审与维护手册）
.github/              工作流、复合 Action、CODEOWNERS、PR / Issue 模板
```

每个扩展目录都是独立的项目根：`manifest.json`（主题为 `theme.json`）、`main.ts`、可选的 `package.json` + `bun.lock`、`README.md`、图标。`id` 全局唯一、使用反向域名，目录名必须等于 `id`；`app.purrform.*` 为官方保留。示例见 `extensions/com.example.hello/`。

## 发布产物

| 位置 | 内容 |
| --- | --- |
| Release `<id>@<version>` | 唯一资产 `<id>-<version>.<ext>`；tag 一经创建不会被覆盖 |
| `https://<owner>.github.io/<repo>/catalog.v1.json` | 社区目录，社区密钥签名，30 天过期，每周重签 |
| `https://<owner>.github.io/<repo>/revocations.json` | 撤销列表，主密钥离线签名，工作流只复制 |
| `https://<owner>.github.io/<repo>/stats.json` | 官网扩展页用的公开数据（不签名）：每个 id 的下载量、近 7 / 30 天下载量、上架与更新时间、图标路径 |
| `https://<owner>.github.io/<repo>/icons/<id>@<version>.png` | 最新版本清单 `icon` 指向的包内 PNG，供官网显示 |

目录 payload：`{format_version: 1, sequence, generated_at_unix, expires_at_unix, plugins: [...], themes: [...], revoked: []}`，每个条目为 `{manifest, sha256, size, package, summary: {en, zh-Hans}}`，`package` 是完整的 Releases 下载地址（tag 中的 `@` 编码为 `%40`）。每个 id 保留最近 3 个版本。

## 工作流

| 文件 | 触发 | 作用 |
| --- | --- | --- |
| `check.yml` | `pull_request` | 只读、无密钥：检查改动范围、校验、打包、比较版本，在 Job Summary 输出权限对比 |
| `publish.yml` | push 到 main（扩展目录或 `revocations/revocations.json`）、手动 | 打包新版本 → 创建 Release → 构建并签名目录 → 部署 Pages |
| `resign.yml` | 每周一、手动 | 不发新版本，只把目录 sequence + 1 并延长有效期后重签 |
| `prune.yml` | 每月 1 日、手动（默认 dry-run） | 删除目录不再引用的 Release 与 tag |
| `stats.yml` | 每天、手动 | 不签名、不发版本：原样复制已发布的目录和撤销列表，重新生成 `stats.json` 与 `icons/` 后部署 Pages |

`stats.json` 与 `icons/` 由 `tools/site-data.ts` 生成，publish / resign 也会顺带生成。下载量来自 Releases 的下载次数；近期下载量靠每天的快照相减，所以 `stats.yml` 要每天跑。这一步失败只会让官网少了新数据，不会挡住目录发布。

## 初始化新仓库

1. 用本目录内容创建公开仓库，打开 GitHub Pages，来源选 “GitHub Actions”。
2. 编辑 `.github/config.env`（提交进仓库，所有工作流都从这里读，fork 来的 PR 也一样）：
   - `PURRFORM_TOOL_REPO`：发布 `plugin-tool` / `license-tool` 预编译二进制的 Purrform 主仓库，如 `purrform/purrform`。
   - `PURRFORM_TOOL_VERSION`：工具版本，对应 Release tag `plugin-tool-v<version>`。
   - `CATALOG_URL`（可选）：已发布目录的地址，默认 `https://<owner>.github.io/<repo>/catalog.v1.json`。
   - `COMMUNITY_CATALOG_PUBLIC_KEY`：社区目录公钥（base64url），用于校验上一版目录。

   这些值都是公开的；文件只接受这四个键，格式不对时工作流直接失败。另外在仓库变量
   （Settings → Secrets and variables → Actions → Variables）里，仅首次发布时把 `CATALOG_BOOTSTRAP` 设为 `true`（允许目录不存在），发布成功后删除。
3. 新建 Environment `catalog-signing`，限制只允许 `main` 部署、需要维护者审批，放入 secret `COMMUNITY_CATALOG_KEY`（`license-tool keygen-community` 生成的私钥种子）。
4. 维护者用主密钥签出第一份 `revocations/revocations.json` 并提交（见 `docs/REVIEW.md`）。
5. 打开 main 的分支保护：必须通过 `Check`、必须有 CODEOWNERS 评审。
6. 把 `.github/CODEOWNERS` 里的团队名换成真实团队。

## 本地开发

```sh
bun test tools/test                       # 工具脚本单元测试
plugin-tool validate extensions/<id>      # 主题：plugin-tool theme validate themes/<id>
plugin-tool pack extensions/<id> /tmp/<id>.purrext
```

## English

Template for the Purrform community extensions repository. Contributors open one pull request per extension under `extensions/`, `actions/` or `themes/`. `check.yml` validates and packs it with a read-only token and no secrets. After merge, `publish.yml` creates an immutable Release `<id>@<version>`, builds the catalog with `tools/build-catalog.ts`, signs it with `license-tool sign-catalog` in the `catalog-signing` environment and deploys `dist/` to GitHub Pages. `resign.yml` refreshes the catalog's expiry weekly, `prune.yml` removes releases the catalog no longer references, and `stats.yml` refreshes the unsigned website data (`stats.json`, `icons/`) daily. See `docs/CONTRIBUTING.md` and `docs/REVIEW.md` (Chinese).
