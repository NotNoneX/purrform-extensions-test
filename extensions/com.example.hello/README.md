# Hello（示例扩展）

社区仓库自带的示例启动器扩展：在启动器里输入 “hello” 或 “打个招呼”，列出几句问候语，回车复制。

- 权限：`write_clipboard`（`copy` 动作需要它）。
- 网络 / 文件 / 进程：不使用。

新建扩展时可以复制这个目录，改掉 `manifest.json` 里的 `id`、`name`、`description` 和 `author`，目录名必须与 `id` 一致。
