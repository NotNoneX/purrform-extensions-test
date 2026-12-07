# revocations/

- `source.json`：撤销列表的明文（payload），由维护者手工编辑。
- `revocations.json`：用主密钥离线签名后的文件（`purrform.revocations.v1` 信封），提交到 main 后由 `publish.yml` 原样复制到 Pages 的 `dist/revocations.json`。

模板里**没有** `revocations.json`：仓库初始化时由维护者按 `docs/REVIEW.md`「紧急撤销」一节签出第一份并提交。在它存在之前，`publish.yml` 不会发布撤销文件（会在日志里给出警告）。
workflow 只复制这个文件，**从不**签名它；主密钥不进入 GitHub。
