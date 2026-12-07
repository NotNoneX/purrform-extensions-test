# 评审与维护手册

面向本仓库的维护者：评审 PR、处理报告、下架与紧急撤销。

## 安全模型

- `check.yml` 只用 `pull_request` 触发（从不使用 `pull_request_target`），token 只有 `contents: read`，拿不到任何 secret。PR 里的代码只会被 `bun build` 打包，不会被执行；依赖安装带 `--ignore-scripts`。
- 签名密钥 `COMMUNITY_CATALOG_KEY` 只存在于 Environment `catalog-signing`，只在 main 上的 `publish.yml` / `resign.yml` 里使用：写入 0600 临时文件，签完即删。
- 社区密钥只能签社区目录。客户端拒绝社区目录里任何 `app.purrform.*` 条目，并只从 GitHub Releases 地址下载、校验 SHA-256 与大小。
- 撤销列表由主密钥离线签名，主密钥从不进入 GitHub。社区密钥泄露时，可以在撤销列表的 `revoked_keys` 里吊销它。

## PR 评审清单

范围与元数据

- [ ] Check 通过；PR 只改一个扩展目录，目录名等于 `id`。
- [ ] `id` 是反向域名、看起来属于作者（不冒充他人品牌），不以 `app.purrform.` 开头。新 `id` 与已有扩展不易混淆。
- [ ] 更新时 `author` 与已发布版本一致；作者变更需原作者在 PR 里确认。
- [ ] `name`、`description` 有 `en` 与 `zh-Hans`，描述准确，不夸大。
- [ ] 图标、名称、文案没有侵权或不当内容。

权限（看 Check 的 Job Summary 里的 Permissions 表）

- [ ] 每个 `permissions` 都能在代码里找到对应用途，没有多申请。
- [ ] `declares.network` 的每个域名都有用途说明；没有通配到无关域名。
- [ ] `declares.files` 路径最小化；`declares.processes` / `declares.native` 只在确有必要时接受，并逐行读相关代码。
- [ ] 更新版本**新增**了权限或声明（表格有 ➕，或出现 WARNING）时，按新提交的标准重新评审。

代码

- [ ] 读完全部源码（含 `main.ts` 以外的文件）。没有混淆、压缩后的代码、`eval` / `new Function`、动态 `import()` 远程代码。
- [ ] 不上传选中文本、剪贴板、文件内容等用户数据，除非这就是功能本身且在描述里写明。
- [ ] 网络请求只发往声明的域名，失败时有处理，不阻塞界面。
- [ ] 用户可见文本按 `context.locale` 提供中英文。
- [ ] Review hints 里有 `min_api_above_needed`（声明的 `min_api` 比代码需要的高）时，问作者是否有意：较旧的 Purrform 会装不上，已装的用户也收不到这次更新。有 `min_api_below_needed`（warn，代码在做能力检测）时，确认每个更高 level 的调用都放在 `has()` / `apiLevel` 检测之后。
- [ ] 有依赖时：`bun.lock` 已提交；依赖来自 npm 公共仓库、维护正常、许可证兼容；没有不必要的大依赖（包上限 8 MiB，主题 3 MiB）。

主题

- [ ] `theme.json` 通过 `plugin-tool theme validate`；浅色、深色两套颜色都可读（文本与背景对比足够）。

合并前

- [ ] 在 Check 的 artifact `packages` 里下载包，必要时本地安装试用（`plugin-tool inspect <file>` 可看 sha256 与大小）。
- [ ] 使用 squash merge，提交信息写 `<id> <version>`。

## 合并之后

`publish.yml` 按目录（而不是 git diff）找出 `id@version` 不在已发布目录里的项目，所以失败或被取消的发布会在下一次运行时自动补上。也可以手动 `Run workflow` 重试。

- 已存在的 Release tag 永远不会被改写：同一文件的 tag 会被复用，内容不同则失败，此时让作者提升版本号。
- Release 已创建、但目录部署失败时，重新运行即可；目录与 Release 都只追加。

## 下架

作者请求或违反收录规则但不危害用户时：

1. 删除扩展目录的 PR 合并后，手动运行 `publish.yml`，在 `drop` 输入里填写该 `id`。目录不再列出它，已安装的用户不受影响。
2. 下个月的 `prune.yml` 会删除不再被引用的 Release；需要立即删除时手动运行 `prune.yml` 并取消 dry-run。

## 紧急撤销

扩展有恶意行为或严重安全问题时，除下架外还要让已安装的客户端停用它。撤销列表不会过期，客户端约每 6 小时检查一次。

1. 在离线、持有主密钥的机器上更新仓库，编辑 `revocations/source.json`：
   - `sequence` 加 1（必须大于已发布的值，客户端拒绝回退）；
   - `generated_at_unix` 设为当前 Unix 时间（`date +%s`）；
   - 在 `revoked` 里追加 `{"id": "<id>", "version": "<version>" 或 "*", "reason": {"en": "...", "zh-Hans": "..."}}`；
   - 吊销泄露的社区密钥时，把它的公钥（base64url）加入 `revoked_keys`。
2. 用主密钥签名（密钥文件权限必须是 0600）：

   ```sh
   license-tool sign-revocations /path/to/master.key revocations/source.json revocations/revocations.json
   ```

3. 检查 `revocations/revocations.json` 的 `format` 为 `purrform.revocations.v1`，提交 `source.json` 与 `revocations.json` 并推送到 main（走维护者的紧急 PR 流程）。
4. `publish.yml` 会因 `revocations/revocations.json` 变化而触发，把它原样复制到 Pages 的 `dist/revocations.json`。工作流从不签名这个文件。
5. 同时按「下架」把条目从目录中移除，并在报告 issue 里说明处理结果（安全细节走私密通道）。

## 社区密钥轮换

1. 用 `license-tool keygen-community <dir>` 生成新密钥对。
2. 新公钥随 Purrform 客户端版本发布（客户端内置可信的社区公钥）。客户端普及后，把 `COMMUNITY_CATALOG_KEY` 换成新私钥、`COMMUNITY_CATALOG_PUBLIC_KEY` 换成新公钥，手动运行 `resign.yml`。
3. 旧密钥泄露时，按「紧急撤销」把旧公钥加入 `revoked_keys`。

## 定期任务

| 工作流 | 时间（UTC） | 检查 |
| --- | --- | --- |
| `resign.yml` | 每周一 03:17 | 失败会让目录在 30 天后过期，需及时处理 |
| `prune.yml` | 每月 1 日 04:41 | 看 Job Summary 里删除的 tag 是否符合预期 |
