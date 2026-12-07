<!-- 一个 PR 只改一个扩展目录。仓库本身（.github/、tools/、docs/）的改动请单独提 PR。 -->

## 扩展

- id：`<reverse-dns id>`
- 版本：`x.y.z`（必须高于已发布版本）
- 类型：启动器扩展 / 划词动作 / 主题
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
- [ ] 我有权以本仓库许可证发布这些代码与图标
