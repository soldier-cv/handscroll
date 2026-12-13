# 扩展更新待办

基于 `a61428e` 的静态核查，本轮已落地镜像新版本的权威源复核与摘要策略。未打包 MV3 扩展走下载命令与手动重载。

## 优先复核落后但仍高于本机的镜像版本

- [x] [checkForUpdate](../src/background/update.ts) 在 Gitee 发现高于本机的版本且附件可达时，限时对照 GitHub（`PROBE_TIMEOUT_MS`）；选择规则见 [preferAuthoritativeRelease](../src/shared/update.ts)。权威源更高则采用；复核失败标明「仅确认到 Gitee」。附件 404 换源与现有行为保持一致。
- [x] 验收用例（单测）：本机 1.0.0、Gitee 1.1.0、GitHub 1.2.0 → 1.2.0；GitHub 失败 → 保留 Gitee 并带来源说明；同版本 → 保留 Gitee。Gitee 附件缺失时仍可落到 GitHub。

## 统一 Gitee 通道的摘要校验

- [x] **结论**：GitHub 附件自带 `digest`（`sha256:`），客户端 [buildDownloadCommand](../src/shared/update.ts) 在有摘要时先校验再解压，失败不覆盖扩展目录。Gitee 通常无摘要；本轮在权威源复核同版本时把 GitHub digest 并进 Gitee 下载命令（同一文件）。发布侧新增 `SHA256SUMS` 供人工核验（旧客户端与纯 Gitee / 页面兜底路径不消费该文件）。无 digest 的旧 Release / 纯 Gitee 路径仍可升级。未做扩展商店签名以外的额外签章。
- [x] Firefox 缺包：`finish` 已清空 `command` 并写入 `reason`，设置页会展示——作为验收项保留，未改坏；同版本下若 GitHub 补齐 Firefox 包则优先切换权威源。带摘要的 GitHub 命令校验失败时停在 catch。
- [ ] 真实浏览器上一公开版替换重载、带摘要命令校验失败停住：**未测**（需真机浏览器手动验收）。

### 本轮验收记录

| 项 | 结果 |
|---|---|
| `npm run check`（typecheck + oxlint + prettier + vitest + build） | 通过 |
| `release.yml` 从 `CHANGELOG.md` 提取 `## [Unreleased]` 说明 | 已核验匹配 |
| 真实扩展替换重载 | **未测**（需浏览器宿主手动流程） |
