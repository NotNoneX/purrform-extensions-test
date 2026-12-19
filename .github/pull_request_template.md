<!-- 社区投稿：一个 PR 只改一个扩展目录。仓库本身（.github/、tools/、docs/）的改动请单独提 PR。官方扩展见文末，不要和社区目录混在同一次 PR。 -->

## 扩展

- id：`<reverse-dns id>`
- 版本：`x.y.z`（必须高于已发布版本）
- 类型：扩展 / 划词动作 / 主题
- 新提交 / 更新

## 改了什么

<!-- 面向用户的变化。更新时说明与上一版的差异。 -->

## 权限与声明

<!-- 列出新增的 permissions、declares.network / files / processes / native，并逐条说明用途。check 的 Job Summary 会给出与已发布版本的对比。 -->

## 自查

- [ ] 目录名与 `manifest.json`（主题为 `theme.json`）里的 `id` 一致，且不以 `app.purrform.` 开头
- [ ] `name`、`description` 同时提供 `en` 与 `zh-Hans`
- [ ] 本地 `plugin-tool validate`（主题：`plugin-tool theme validate`）通过
- [ ] 有依赖时提交了 `bun.lock`，没有提交 `node_modules/` 或打包产物
- [ ] 代码不上传用户数据到 `declares.network` 之外的地方，不混淆、不动态下载并执行代码
- [ ] 我有权以 MIT 许可证（见仓库根目录 `LICENSE`）发布这些代码与图标；第三方依赖的许可证与 MIT 兼容

## 官方扩展（只给 `official/`；社区投稿不要填）

- [ ] 这次只改 `official/extensions/` 或 `official/actions/`，可以包含多个官方项目，没有改社区目录
- [ ] 每个 id 都以 `app.purrform.` 开头，目录名与清单里的 id 一致
- [ ] 合并后需要仓库主人在 `official-catalog` 环境批准，才会签名并发布官方目录
