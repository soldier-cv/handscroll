<p align="center">
  <img src="assets/logo/handscroll-lockup-h.svg" alt="长卷 handscroll" width="320" />
</p>

# 长卷 · handscroll

一个 Chrome / Edge 扩展：**同一个框，两种产物**。框选一次，要静态证据就自动滚到底拼成一张长图，要过程证据就录一段视频，不必重框。

所有内容纯本地处理：不上传、不联网、不需要账号。界面里也不会出现账号、同步、上传、云端这些词。

## 是什么 / 解决什么问题

网页比屏幕高时，系统截图只能给一屏；手工滚动拼图会有缝隙、重复、错位，开发者工具的 full-size screenshot 对懒加载、吸顶栏、无限滚动都不友好。录屏则是同一件事的另一面：页面里"点了哪里、发生了什么"一屏说不清，系统录屏又会把浏览器边框、桌面、消息通知一起录进去。

长卷把这两件事合成一次框选：

| 能力 | 来源 | 产出 |
| --- | --- | --- |
| 长截图 · 整页 | 逐屏滚动 + 像素对齐拼接 | PNG（超高页自动分段）/ 剪贴板 |
| 长截图 · 框选 | 从框顶滚到页面底部，横向裁到框宽 | PNG |
| 录制 · 标签页 | `chrome.tabCapture` + offscreen document | 只含页面内容的 WebM |
| 录制 · 屏幕 | `getDisplayMedia`（系统选择器） | 整屏 / 选定窗口 |
| 录制 · 框选 | 全幅采集后按矩形实时裁切 | 精确尺寸的视频 |

录制分片边录边写本地 IndexedDB（内存只留约 2 MB 缓冲），长时间录制不会撑爆内存；成品不经过消息通道，只在扩展自己的库里流转。

需求基线见 [`docs/requirements.md`](docs/requirements.md)，界面规格见 [`docs/design.md`](docs/design.md)，标志与用色见 [`docs/identity.md`](docs/identity.md)，交互默认值见 [`docs/interaction.md`](docs/interaction.md)，场景与录制配置见 [`docs/scenarios.md`](docs/scenarios.md)，实现结构见 [`docs/architecture.md`](docs/architecture.md)。

## 快速开始

环境：Node ≥ 24（维护期 LTS）；仓库本地在 24.19.0 上开发，CI 与发布流水线锁定 Node 26.14.0（当前 Active LTS）。

```bash
npm install
npm run check          # typecheck + lint + format:check + test + build
npm run zip            # 产出 .output/handscroll-1.2.15-chrome.zip
```

**安装（三行，目录固定后就别再动）**

未打包扩展的 ID 由**目录路径**决定；路径一变，扩展 ID 变，设置与已存的结果（IndexedDB）会全部读不到。所以不要直接加载 `.output/chrome-mv3`（那是构建产物，会被重建），先解压到一个固定目录：

```powershell
# 本地构建后直接解压到固定目录（在仓库根目录执行）
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\handscroll" | Out-Null
Expand-Archive .output\handscroll-1.2.15-chrome.zip -DestinationPath "$env:LOCALAPPDATA\handscroll" -Force
```

从 Release 升级时，直接复制设置页给出的下载命令执行即可：包会下到按版本（有 sha256 时按哈希）命名的临时文件，校验通过才解压；下载失败就停在原地，不会用上一次留在 `%TEMP%` 的旧包覆盖当前扩展。**目标目录始终是同一个** `%LOCALAPPDATA%\handscroll`。

然后浏览器打开 `chrome://extensions`（Edge 是 `edge://extensions`）：右上角开「开发者模式」→「加载已解压的扩展程序」→ 选 `%LOCALAPPDATA%\handscroll`（目录里要能直接看到 `manifest.json`）。装好后工具栏出现印式图标即可用。

**日常使用**

- 点工具栏图标。选「整页」可直接点「长截图」或「录制」；选「框选」只有「开始框选」一个入口。拖出选区后，在框边选「截到页底」「录制框内」或「重选」。默认按 Enter 截到页底。设置中的录制来源若是「框选」，弹窗会默认打开框选；手动切回整页后，「录制」使用当前标签页。
- 框选时按方向键微调，按 `Esc` 取消；采集中按 `Esc` 停止并保留已截画面。重新打开弹窗可看到当前状态；录制中仍可正常点击和滚动网页。
- 完成后自动打开结果页。单段长图可预览、裁剪、复制和下载；超长多段图可复制首段、下载全部，不能整体裁剪。录像可播放和下载；「全部」看历史，默认保留 7 天，可在设置里调整。
- 升级：设置页 →「更新」→「立即检查」，只读查询 GitHub / Gitee Releases（Gitee 优先）；有新版本就复制下载命令到 PowerShell 执行，再点「打开扩展管理页」在那里点刷新。也可直接打开下载页：<https://gitee.com/huaxudong/handscroll/releases>（国内）/ <https://github.com/soldier-cv/handscroll/releases>

验证改动的完整命令：

```bash
npm run check        # typecheck + lint + format:check + test + build
```

单独跑：

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # oxlint
npm run format       # prettier --write
npm run test         # vitest run
npm run build        # wxt build
npm run zip          # wxt zip，产出可分发的 zip
```

## 技术栈与版本

开工前用 `npm view <pkg> version` 逐个核对过当前 latest（2026-11-15）：

| 工具 | 版本 | 用途 |
| --- | --- | --- |
| TypeScript | 7.0.2 | 全量类型检查（`tsc --noEmit`） |
| WXT | 0.21.5 | MV3 清单生成、多入口打包 |
| Vite | 8.3.8 | 构建 |
| Vitest | 5.1.0 | 纯函数单测 |
| oxlint | 1.93.0 | lint |
| Prettier | 3.10.1 | 格式 |
| `@types/chrome` | 0.3.7 | Chrome API 类型 |
| `fake-indexeddb` | 6.2.8 | 单测里替身 IndexedDB（验证分片落库） |

**为什么 lint 用 oxlint 而不是 ESLint**：TypeScript 7 的 npm 包只带原生 `tsc`，不再导出编译器 JS API；`typescript-eslint@8.72.2` 的 peer 明确要求 `typescript <6.1.0`，装不上。oxlint 自带 TS 解析器，不依赖 TypeScript 运行时。类型安全交给 `tsc`，风格交给 oxlint + Prettier。

**为什么用 WXT**：MV3 有 service worker、弹窗、选项页、结果页、offscreen document、按需注入脚本六种入口，手写 Vite 多入口与清单很容易漏；WXT 按 `entrypoints/` 目录约定自动生成。

## 目录

```text
handscroll/
  entrypoints/
    background.ts          service worker：编排、抓帧、状态广播
    injected.ts            按需注入的页内脚本（不在 content_scripts 里）
    popup/                 弹窗 S01 / S02 / S03
    options/               设置 S10
    result/                结果 S08 / S09 与「全部结果」
    offscreen.html         录制后台（持有 MediaStream）
  src/
    shared/                types / messages / settings / db（IndexedDB）/ update
    background/            采集与录制的编排、会话状态、更新检查
    content/               Shadow DOM 覆盖层、框选、自动滚动采集
    capture/               geometry（纯函数）/ stitch（canvas 拼接）
    recorder/              audio-plan.ts（3 源 × 4 档音频决策，纯函数）
    offscreen/             MediaRecorder、屏幕 / 标签页 / 框选裁切
    ui/                    tokens.css / app.css（克制的 Material Design 3）
  tests/                   6 个测试文件（几何 / 设置 / db / 音频 / 版本 / 后台更新）
  .github/workflows/       ci.yml（校验）/ release.yml（GitHub + Gitee 发版）/ sync-gitee.yml（源码镜像）
  assets/logo/             标志母版、生成器、过程稿
  assets/icons/            16/32/48/128/512 PNG（源）
  public/icons/            构建时复制到扩展包里的图标
  docs/                    需求、界面、交互、标志、场景配置、架构、参考
```

`public/` 只放运行时真正会加载的图标与 favicon；设计过程稿留在 `assets/` 里，不打进扩展包。

## 部署 / 分发

**三条 GitHub Actions 流水线，按交付物分工**（`project-repo-standards`）：

| 流水线 | 触发 | 目标 |
| --- | --- | --- |
| `.github/workflows/ci.yml` | push `main` / PR / 手动 | 只跑 `npm run check`，不发版 |
| `.github/workflows/release.yml` | tag `v*` / 手动 | `check` + `zip` → GitHub Release + Gitee Release（同一个 zip） |
| `.github/workflows/sync-gitee.yml` | push `main` / 手动 | 源码镜像到 Gitee，供国内克隆 |

版本号真源是 `package.json` 与 `wxt.config.ts` 的 `manifest.version`，两处必须一致；`release.yml` 再校验 **tag = package.json = wxt.config.ts = 产物 manifest**，任一不符就硬失败。Release 说明取 `CHANGELOG.md` 对应版本那一节（未归档则退回 `Unreleased`）。内网 `/res` 分发链（`.woodpecker.yml` + `tools/ci/`）已完全下线。

本地复现发版产物：

```bash
npm run check
npm run zip          # .output/handscroll-1.2.15-chrome.zip，与 Release 附件同名
```

**Gitee 镜像**：GitHub 仓库 `soldier-cv/handscroll`（[Releases](https://github.com/soldier-cv/handscroll/releases)），Gitee 仓库 `huaxudong/handscroll`（[Releases](https://gitee.com/huaxudong/handscroll/releases)）。镜像需要 GitHub 仓库 Secrets 里的 `GITEE_TOKEN`（Gitee 私人令牌，需 `repo` 权限）；缺失时 `release.yml` 用 `::error::` 标注并跳过镜像，GitHub Release 照常建成，但国内用户拿不到高速通道。

**升级是本地的，不是云服务**：扩展按 `optional_host_permissions` 申请 `https://gitee.com/*`、`https://api.github.com/*`、`https://github.com/*`，默认安装零网络权限；用户在设置页「更新」分组点「立即检查」时才授予并发出只读 GET。**Gitee 优先、GitHub 降级**：无论 Gitee 报「有更新」还是「已是最新」，都会用 GitHub 短超时复核——权威源更高就采用权威源，同版本且 GitHub 带 `digest` 时把摘要并进 Gitee 下载命令，复核失败维持镜像结论并标明仅确认到的来源；两条 API 都不通时走 GitHub Releases 页面跟随 302 读 tag。只取版本元数据，不上传任何画面、音频或结果；下载命令里的 URL 由固定仓库 + 校验过的 tag 拼出，不采信响应里的链接。不授权也能直接打开下载页手动更新。

**浏览器判别**：升级检查会从 `navigator.userAgent` 判别 Chrome / Edge 还是 Firefox，据此从 Release 资产里挑 `-chrome.zip` 或 `-firefox.zip`（优先当前浏览器，没有则退回 Chrome）。目前只发布 Chromium 构建——`chrome.tabCapture` 和 `chrome.offscreen` 是 Chromium 专有 API，Firefox 装得上也不能录制；Firefox 用户因此只会看到「有新版本 + Firefox 适配中」，不会拿到一条装不上的下载命令。状态行会显示判别结果。

**未打包扩展不能改写自身文件**，Windows 版 Chrome 也不允许自助 `.crx` 静默更新，所以升级是「检查版本 → 复制命令 → 人执行 → 重新加载」四步，不是静默自更新。注意重新加载只是载入**当前**目录里的文件，不会下载或解压新包——必须先执行下载命令把 zip 解压覆盖到 `%LOCALAPPDATA%\handscroll`，再去 `chrome://extensions` 点刷新。设置页的「打开扩展管理页」按钮会新开一个标签页，不会关闭当前设置页。版本号真源是 `package.json` + `wxt.config.ts` 的 `manifest.version` + git tag，CI 校验三者与产物一致；弹窗上的版本号直接从 manifest 读，不做硬编码。

固定目录 `%LOCALAPPDATA%\handscroll` 保证扩展 ID 不变，设置与已存结果（IndexedDB）不丢。

## 配置

没有环境变量、没有构建时 secret。用户可见的设置是设置页里的八项，点选即生效、没有保存按钮，存在 `chrome.storage.local`：

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 采集速度 | 100% | 滑杆 30–100%，100% = 原均衡（每屏最多等 1.5s、重叠 80px），60% = 原稳定优先（2.5s/120px），30% 更慢（4s/150px）；实际调的是等待上限与重叠带，滚动本身是瞬时的 |
| 吸顶栏 | 隐藏 | 采集时临时隐藏，结束后还原 |
| 超高页 | 自动分段 | 超过 canvas 上限时拆成多张，不是硬拼一张 |
| 录制默认来源 | 标签页 | 标签页 / 屏幕 / 框选 |
| 音频 | 关 | 关 / 页面声音 / 麦克风 / 混音。屏幕源下「页面声音」是系统或共享标签页音频，麦克风是独立一路 |
| 清晰度 | 均衡 | 只改码率 2 / 4 / 8 Mbps，**不改分辨率**（分辨率由画面源决定） |
| 帧率 | 30fps | 可切 60；标签页源由浏览器决定，只有屏幕源与框选 canvas 按设定值走 |
| 自动清理 | 7 天 | 结果只存本机，到期自动删 |

各场景该用哪一组取值、默认值为什么这样定，见 [`docs/scenarios.md`](docs/scenarios.md)。录制 HUD 会显示本次实际生效的来源 / 帧率 / 清晰度 / 音频档位；要了声音却没拿到音轨时当场说明，不静默产出无声视频。

v1.1 起**不再占用全局快捷键**（`chrome.commands` 已移除），统一从工具栏图标进入；界面为克制的 Material Design 3（深靛蓝只给主行动、朱砂只给录制中，小圆角 + 细描边），结果页铺满标签页并支持缩放 / 拖拽 / 裁剪。

### 权限

`activeTab`、`scripting`、`storage`、`tabCapture`、`offscreen`、`clipboardWrite`、`unlimitedStorage`。**不申请 `<all_urls>` 常驻主机权限**：页内脚本由 `chrome.scripting.executeScript` 在用户点动作后才注入，安装提示不会索要"读取所有网站的数据"。下载走页面里的 `<a download>`，不用 `chrome.downloads`。

## 已知限制 / 故障排查

- **长截图请保持标签页在前台**。`captureVisibleTab` 只能拍当前可见的标签页；被切到后台时该帧会留成缺口（结果页细条用斜纹标出），不会静默拍错页面。录制不受影响，`tabCapture` 在后台也继续。
- **屏幕录制会弹系统选择器**，浏览器要求由用户选一个屏幕或窗口，扩展不能替你决定；这一步不承诺"一键开录"。
- `chrome://`、扩展商店、浏览器内部页面不能采集或录制，扩展会直接说明原因并给出口。
- 受 DRM 保护的画面、`captureVisibleTab` 约 2 次/秒的配额、canvas 单边 65535 px 与总面积 268,435,456 px 上限都是浏览器硬限制；超高页面因此自动分段。
- **格式目前只有 WebM**（VP9，VP8 兜底）。MP4 / H.264 要等 WebCodecs 实测通过才加，设置页不摆没验证过的选项。
- **升级不会自动改写扩展文件**：未打包扩展做不到静默自更新，检查出新版本后仍需人执行一条命令并点「重新加载」。检查更新本身只是一次只读 GET，不是云服务。
- **声音能录到吗**：能，四档可选，默认是关。选了非「关」却没拿到音轨（无声标签页、系统未共享音频、麦克风被拒），HUD 会写明原因。
- 结果存在扩展自己的 IndexedDB 里，卸载扩展会一起清掉。要长期保存请用结果页的「下载」。
- 离线可跑：没有 CDN、没有远程字体、没有遥测。字体走系统栈，字标已转曲。

## 开发规约

见 [`AGENTS.md`](AGENTS.md)。变更记录见 [`CHANGELOG.md`](CHANGELOG.md)，许可证见 [`LICENSE`](LICENSE)。


