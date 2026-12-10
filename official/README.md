# 官方扩展

这里只放 Purrform 自己发布的扩展和划词动作。社区投稿不要改这个目录，见 `docs/CONTRIBUTING.md`。

## 布局

```text
official/extensions/<id>/    扩展，清单 manifest.json，打包为 .purrext
official/actions/<id>/       划词动作，清单 manifest.json，打包为 .purrpop
```

没有官方主题。`id` 必须是反向域名，并且以 `app.purrform.` 开头；目录名等于 `id`。允许的文件与社区项目相同（见 `docs/CONTRIBUTING.md`）。

一次 PR 可以改一个或多个官方项目，但不能同时改 `extensions/`、`actions/`、`themes/`，也不能改项目以外的文件。`/official/` 的 CODEOWNERS 只有仓库主人。

## 发布

合并之后，`publish.yml` 在 GitHub Environment `official-catalog` 里等主人批准，然后创建 Release `<id>@<version>`，用 `license-tool sign-catalog` 和 `OFFICIAL_CATALOG_KEY` 签名 `official/catalog.v1.json`（有效期 120 天），和社区目录一起部署到 GitHub Pages。操作步骤、环境和密钥见 `docs/REVIEW.md`。
