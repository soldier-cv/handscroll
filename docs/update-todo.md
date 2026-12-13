# 扩展更新待办

基于 `a61428e` 的静态核查，尚未实施。未打包 MV3 扩展走下载命令与手动重载。

## 优先复核落后但仍高于本机的镜像版本

- [ ] [checkForUpdate](../src/background/update.ts) 在 Gitee 发现高于本机的版本且附件可达时直接返回，不复核 GitHub 是否还有更新的版本。补充与「已是最新」路径对称的权威源复核：限时对照 GitHub，优先采用权威结果；复核失败标明仅查到的来源。附件 404 换源与现有行为保持一致。
- [ ] 验收：本机 1.0.0、Gitee 1.1.0、GitHub 1.2.0 时应得到 1.2.0；GitHub 超时或失败时说明仅确认到 Gitee；Gitee 附件缺失时仍可落到 GitHub 或发布页。

## 统一 Gitee 通道的摘要校验

- [ ] [buildDownloadCommand](../src/shared/update.ts) 在带 `digest` 时校验 sha256；Gitee 通常无摘要，命令不含校验。评估发布侧提供摘要，或下载后换权威源核对同一文件，失败不覆盖扩展目录。
- [ ] Firefox 缺包退回 Chrome zip 时，`finish` 已清空 `command` 并写入 `reason`，[设置页](../entrypoints/options/main.ts)会展示。验收 Firefox 与 Chromium：缺包提示清晰、不生成可执行的错误命令；带摘要的 GitHub 命令校验失败时停在 catch。
