# Purrform 社区扩展仓库（模板）

这是 `purrform/extensions`（占位名）的仓库模板：社区作者通过 Pull Request 提交 Purrform 扩展、划词动作和主题；Purrform 自己的官方扩展放在 `official/`。合并后由 GitHub Actions 打包、发布到 GitHub Releases，并生成两份各自签名的目录（catalog），一起部署在 GitHub Pages。Purrform 客户端分别读取这两份目录。

设计依据：Purrform 主仓库 `docs/adr/0030-community-extensions.md`、`docs/adr/0047-official-extensions-repo-and-presets.md`。

## 目录结构

```text
extensions/<id>/                 社区扩展（打包为 .purrext）
actions/<id>/                    社区划词动作（打包为 .purrpop）
themes/<id>/                     社区主题（打包为 .purrtheme）
official/extensions/<id>/        官方扩展（.purrext），id 必须以 app.purrform. 开头
official/actions/<id>/           官方划词动作（.purrpop），同上
revocations/                     撤销列表：source.json（明文）与 revocations.json（主密钥离线签名）
tools/                           工作流使用的 TypeScript 脚本（bun 运行）与单元测试
types/purrform.d.ts              扩展 API 类型，从 Purrform 主仓库同步
dist/                            只由工作流写入并部署到 Pages，不提交到 main（仅保留 .gitkeep）
docs/                            CONTRIBUTING.md（投稿指南）、REVIEW.md（评审与维护手册）
.github/                         工作流、复合 Action、CODEOWNERS、PR / Issue 模板
```

每个扩展目录都是独立的项目根：`manifest.json`（主题为 `theme.json`）、`main.ts`、可选的 `package.json` + `bun.lock`、`README.md`、图标。`id` 全局唯一、使用反向域名，目录名必须等于 `id`。社区目录拒绝 `app.purrform.*`；官方目录只收这个前缀，且没有官方主题。社区示例见 `extensions/com.example.hello/`。官方目录的布局见 `official/README.md`。

## 发布产物

| 位置 | 内容 |
| --- | --- |
| Release `<id>@<version>` | 唯一资产 `<id>-<version>.<ext>`；tag 一经创建不会被覆盖 |
| `https://<owner>.github.io/<repo>/catalog.v1.json` | 社区目录，社区密钥签名，30 天过期，每周重签 |
| `https://<owner>.github.io/<repo>/official/catalog.v1.json` | 官方目录，官方密钥签名，120 天过期，每周重签（要主人批准） |
| `https://<owner>.github.io/<repo>/official/stats.json` | 官方扩展的下载量与图标路径（不签名）；图标在 `official/icons/` |
| `https://<owner>.github.io/<repo>/revocations.json` | 撤销列表，主密钥离线签名，工作流只复制 |
| `https://<owner>.github.io/<repo>/stats.json` | 官网扩展页用的公开数据（不签名）：每个 id 的下载量、近 7 / 30 天下载量、上架与更新时间、图标路径 |
| `https://<owner>.github.io/<repo>/icons/<id>@<version>.png` | 最新版本清单 `icon` 指向的包内 PNG，供官网显示 |

目录 payload：`{format_version: 1, sequence, generated_at_unix, expires_at_unix, plugins: [...], themes: [...], revoked: []}`，每个条目为 `{manifest, sha256, size, package, summary: {en, zh-Hans}}`，`package` 是完整的 Releases 下载地址（tag 中的 `@` 编码为 `%40`）。每个 id 保留最近 3 个版本。

## 工作流

| 文件 | 触发 | 作用 |
| --- | --- | --- |
| `check.yml` | `pull_request` | 只读、无密钥：检查改动范围、校验、打包、比较版本，在 Job Summary 输出权限对比 |
| `publish.yml` | push 到 main（社区目录、`official/` 或 `revocations/revocations.json`）、手动 | 社区路径不变：打包 → Release → 签名社区目录。有待发布的官方项目时，另在 `official-catalog` 环境等主人批准后签名官方目录。Pages 同时带上两份目录 |
| `resign.yml` | 每周一、手动 | 不发新版本。社区目录 sequence + 1、有效期重新算 30 天；已发布的官方目录同样重签为 120 天，并要主人批准 |
| `prune.yml` | 每月 1 日、手动（默认 dry-run） | 删除两份目录都不再引用的 Release 与 tag |
| `stats.yml` | 每天、手动 | 不签名、不发版本：原样复制两份目录和撤销列表，重新生成各自的 `stats.json` 与 `icons/` 后部署 Pages |

`stats.json` 与 `icons/` 由 `tools/site-data.ts` 生成，publish / resign 也会顺带生成。下载量来自 Releases 的下载次数；近期下载量靠每天的快照相减，所以 `stats.yml` 要每天跑。这一步失败只会让官网少了新数据，不会挡住目录发布。

## 初始化新仓库

1. 用本目录内容创建公开仓库，打开 GitHub Pages，来源选 “GitHub Actions”。
2. 编辑 `.github/config.env`（提交进仓库，所有工作流都从这里读，fork 来的 PR 也一样）：
   - `PURRFORM_TOOL_REPO`：发布 `plugin-tool` / `license-tool` 预编译二进制的 Purrform 主仓库，如 `purrform/purrform`。
   - `PURRFORM_TOOL_VERSION`：工具版本，对应 Release tag `plugin-tool-v<version>`。
   - `CATALOG_URL`（可选）：已发布社区目录的地址，默认 `https://<owner>.github.io/<repo>/catalog.v1.json`。
   - `COMMUNITY_CATALOG_PUBLIC_KEY`：社区目录公钥（base64url），用于校验上一版社区目录。
   - `OFFICIAL_CATALOG_URL`（可选）：已发布官方目录的地址，默认 `https://<owner>.github.io/<repo>/official/catalog.v1.json`。
   - `OFFICIAL_CATALOG_PUBLIC_KEY`：官方目录公钥（base64url，`license-tool keygen` 的 `catalog-signing.pub`），用于校验上一版官方目录。与客户端内置的官方目录公钥是同一把。

   这些值都是公开的；文件只接受这六个键，格式不对时工作流直接失败。另外在仓库变量
   （Settings → Secrets and variables → Actions → Variables）里，仅首次发布时把 `CATALOG_BOOTSTRAP` 设为 `true`（允许目录不存在），发布成功后删除。
3. 新建 Environment `catalog-signing`，限制只允许 `main` 部署、需要维护者审批，放入 secret `COMMUNITY_CATALOG_KEY`（`license-tool keygen-community` 生成的私钥种子）。
4. 新建 Environment `official-catalog`：只允许 `main`，必需审批人只设仓库主人，放入 secret `OFFICIAL_CATALOG_KEY`（`license-tool keygen` 生成的 `catalog-signing.key`，不要把同时生成的许可证私钥放进来）。详见 `docs/REVIEW.md`。
5. 维护者用主密钥签出第一份 `revocations/revocations.json` 并提交（见 `docs/REVIEW.md`）。
6. 打开 main 的分支保护：必须通过 `Check`、必须有 CODEOWNERS 评审。
7. 把 `.github/CODEOWNERS` 里的团队名换成真实团队。`/official/` 保持只写仓库主人。

## 本地开发

```sh
bun test tools/test                       # 工具脚本单元测试
plugin-tool validate extensions/<id>      # 主题：plugin-tool theme validate themes/<id>
plugin-tool pack extensions/<id> /tmp/<id>.purrext
```

## English

Template for the Purrform extensions repository. Community contributors open one pull request per extension under `extensions/`, `actions/` or `themes/`. Official extensions live under `official/extensions/` and `official/actions/` with ids starting `app.purrform.`. `check.yml` validates and packs either kind with a read-only token and no secrets. After merge, `publish.yml` creates an immutable Release `<id>@<version>`, signs the community catalog with `license-tool sign-catalog` in the `catalog-signing` environment, and signs the official catalog with the same command and `OFFICIAL_CATALOG_KEY` in the `official-catalog` environment (owner approval). Both catalogs are deployed to GitHub Pages. `resign.yml` refreshes expiry weekly (30 days community, 120 days official), `prune.yml` removes releases neither catalog references, and `stats.yml` refreshes the unsigned website data daily. See `docs/CONTRIBUTING.md` and `docs/REVIEW.md` (Chinese).
