# 建仓步骤

第一次建扩展仓库、或者把它迁到新的组织时，按顺序做完下面每一步。密钥的生成和保管细节见 [REVIEW.md](REVIEW.md)。

下文的 `<owner>/<repo>` 是新仓库在 GitHub 上的位置。地址一旦发出去，已安装的 App 就按它读目录，迁移地址要随新版 App 一起发布，旧地址在用户普及新版前保持可用。

## 1. 仓库与 Pages

1. 用 Purrform 主仓库 `packages/plugin-catalog/community-repo/` 的内容建**公开**仓库。
2. Settings → Pages，来源选 “GitHub Actions”。
3. Settings → Actions → General：允许 GitHub Actions；Workflow permissions 保持默认的只读，工作流自己声明需要的权限。

## 2. 开发者工具

工作流需要 `plugin-tool` 与 `license-tool` 的预编译版本，放在本仓库的 Release `plugin-tool-v<version>`。在 Purrform 主仓库里由维护者执行：

```sh
PURRFORM_TOOLS_RELEASE_REPO=<owner>/<repo> scripts/release/publish_tools.sh --upload
```

确认 Release 里有 `plugin-tool-*`、`license-tool-*` 各三个平台的 `.tar.gz` 和对应的 `.sha256`。

## 3. `.github/config.env`

这个文件提交进仓库，所有工作流都从这里读，fork 来的 PR 也一样。值都是公开的；文件只接受下面六个键，格式不对时工作流直接失败。

| 键 | 值 |
|---|---|
| `PURRFORM_TOOL_REPO` | 发布工具的仓库，就是本仓库 `<owner>/<repo>` |
| `PURRFORM_TOOL_VERSION` | 第 2 步的工具版本，对应 tag `plugin-tool-v<version>` |
| `CATALOG_URL` | 留空，默认 `https://<owner>.github.io/<repo>/catalog.v1.json` |
| `COMMUNITY_CATALOG_PUBLIC_KEY` | 社区目录公钥（base64url），第 4 步生成 |
| `OFFICIAL_CATALOG_URL` | 留空，默认 `https://<owner>.github.io/<repo>/official/catalog.v1.json` |
| `OFFICIAL_CATALOG_PUBLIC_KEY` | 官方目录公钥（base64url），第 4 步生成；与 App 内置的官方目录公钥是同一把 |

## 4. 密钥与 Environment

在仓库外、不联网同步的目录里生成密钥，私钥权限 0600，存进密码管理器，不进任何仓库、聊天或日志。

1. 社区目录：`license-tool keygen-community <目录>`。
   - 新建 Environment `catalog-signing`：Deployment branches 只允许 `main`，**不设审核人**（合并就是把关，每周重签也不用等人）。
   - Environment secret `COMMUNITY_CATALOG_KEY` 放私钥种子；公钥写进 `config.env`，同时作为 App 和官网的社区目录公钥。
2. 官方目录：`license-tool keygen <目录>`。它同时写出许可证私钥和 `catalog-signing.key`，只用后者。
   - 新建 Environment `official-catalog`：只允许 `main`，Required reviewers 只设仓库主人。主人账号开启两步验证。
   - Environment secret `OFFICIAL_CATALOG_KEY` 放 `catalog-signing.key` 的内容；`catalog-signing.pub` 写进 `config.env`，同时作为 App 的 `PURRFORM_PLUGIN_CATALOG_PUBLIC_KEY`。
   - 这把私钥也用来离线签撤销列表，不要放进别的地方。
3. 四把公钥互不相同：授权公钥、Sparkle 公钥、官方目录公钥、社区目录公钥。

## 5. 撤销列表

用官方目录私钥签出第一份 `revocations/revocations.json` 并提交（`license-tool sign-revocations`，见 REVIEW.md「紧急撤销」）。撤销列表只能追加，sequence 不能回退。

## 6. 首次发布

Pages 上还没有目录时，签名步骤会因为取不到上一版而停下。仅首次：

1. Settings → Secrets and variables → Actions → Variables，新建 `CATALOG_BOOTSTRAP=true` 和 `OFFICIAL_CATALOG_BOOTSTRAP=true`。
2. 手动运行 Publish，在 `official-catalog` 里批准。
3. 确认 `https://<owner>.github.io/<repo>/catalog.v1.json`、`official/catalog.v1.json`、`revocations.json` 都返回 200。
4. **删掉这两个变量。** 留着的话，以后目录一旦取不到就会从 sequence 1 重新签，已经收过更高 sequence 的 App 会拒收。目录从 Pages 上丢了时按 REVIEW.md「Pages 上的官方目录丢了」恢复，不要重新打开这两个变量。

## 7. 分支保护与 CODEOWNERS

1. 把 `.github/CODEOWNERS` 里的团队名换成真实团队。`/official/` 保持只写仓库主人。
2. 给 `main` 设分支规则：必须通过 `Check`、必须有 CODEOWNERS 评审、不允许强制推送和删除。

## 8. 检查

- 用示例扩展 `extensions/com.example.hello/` 完整走一遍：开 PR → `check.yml` 通过且 Job Summary 列出权限 → 合并 → `publish.yml` 建 Release、签名、部署。走完后按 REVIEW.md「下架」撤掉示例，或者一开始就换成真实的首批扩展。
- Actions 页确认 `resign.yml`（每周一）、`prune.yml`（每月 1 日）、`stats.yml`（每天）都已启用。仓库 60 天没有提交时，GitHub 会停用定时工作流，要手动重新启用。
- 仓库通知：主人账号在 Settings → Notifications 里打开 Actions 失败邮件。官方目录快到期时靠定时的 `resign.yml` 失败来提醒。
