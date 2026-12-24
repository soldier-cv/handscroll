<p align="center">
  <img src="assets/logo/handscroll-lockup-h.svg" alt="长卷 handscroll" width="320" />
</p>

# 长卷 · handscroll

[![Latest Release](https://img.shields.io/github/v/release/soldier-cv/handscroll?label=Release)](https://github.com/soldier-cv/handscroll/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Browser](https://img.shields.io/badge/Browser-Chrome%20%7C%20Edge%20(MV3)-informational)](#安装)

**纯本地的长截图与框选录屏浏览器扩展（Chrome / Edge）。** 同一个选区，两种产物：框选一次，需要静态证据就自动滚到底拼成一张长图，需要过程证据就录一段视频，无需重复框选。所有内容纯本地处理——不上传、不联网、不需要账号。

[下载最新版本（GitHub）](https://github.com/soldier-cv/handscroll/releases/latest) · [国内镜像（Gitee）](https://gitee.com/huaxudong/handscroll/releases) · [快速安装](#安装) · [设置说明](#配置)

<p align="center">
  <img src="docs/screenshots/popup.png" alt="长卷扩展弹窗：支持整页与框选切换、一键长截图与录制、查看最近本地记录" width="340" />
</p>

<details>
<summary>查看设置页预览</summary>

![长卷设置页：可配置长截图采集速度、吸顶栏处理、超高页分段以及录制来源、音频、清晰度与帧率](docs/screenshots/options.png)

</details>

## 核心特性

- **同一选区，长图与录屏兼得**：框选一次即可在框边直接选择「截到页底」或「录制框内」，支持方向键微调选区。
- **稳健的自动滚动拼接**：支持像素对齐拼接、吸顶栏临时隐藏与还原、超高页自动分段，减少重影与断层。
- **低内存本地落库**：录制分片边录边写入浏览器本地 IndexedDB（内存仅保留约 2 MB 缓冲），长时间录制不撑爆内存。
- **最小权限、完全离线**：不申请 `<all_urls>` 常驻权限，页内脚本按需注入；无 CDN、无遥测、无云端上传。
- **独立结果工作台**：采集完成后自动打开结果页，支持长图缩放、拖拽、裁剪、复制、下载以及录像回放与历史管理。

## 是什么

网页比屏幕高时，系统截图只能截一屏，手工拼图容易错位，开发者工具整页截图对懒加载和吸顶栏又不友好；而系统录屏会把浏览器边框、桌面和弹窗通知一并录进去。

长卷把这两类高频取证需求合并进一次克制的浏览器交互：

| 能力 | 来源 | 产出 |
| --- | --- | --- |
| 长截图 · 整页 | 逐屏滚动 + 像素对齐拼接 | PNG（超高页自动分段）/ 剪贴板 |
| 长截图 · 框选 | 从框顶滚到页面底部，横向裁到框宽 | PNG |
| 录制 · 标签页 | `chrome.tabCapture` + offscreen document | 仅含页面内容的 WebM |
| 录制 · 屏幕 | `getDisplayMedia`（系统选择器） | 整屏 / 选定窗口 WebM |
| 录制 · 框选 | 全幅采集后按矩形实时裁切 | 精确尺寸的 WebM 视频 |

- **适用场景**：产品文档归档、Bug 复现取证、长页面保存、干净的网页演示录屏。
- **明确边界**：纯本地浏览器扩展，不提供云端同步、账号体系或在线分享链接。

## 快速开始

## 安装

> **重要提示**：未打包扩展的 ID 由**目录路径**决定；路径一变，扩展 ID 会变化，导致设置与本地历史（IndexedDB）无法读取。请务必解压到一个**固定目录**，以后升级直接覆盖同一目录即可。

### 1. 下载发行包

从 [GitHub Releases](https://github.com/soldier-cv/handscroll/releases/latest)（或国内镜像 [Gitee Releases](https://gitee.com/huaxudong/handscroll/releases)）下载最新的 `handscroll-<version>-chrome.zip`。

### 2. 解压到固定目录

**Windows（PowerShell）**：

```powershell
$dest = "$env:LOCALAPPDATA\handscroll"
New-Item -ItemType Directory -Force $dest | Out-Null
Expand-Archive .\handscroll-<version>-chrome.zip -DestinationPath $dest -Force
```

**macOS / Linux**：

```bash
mkdir -p ~/.local/share/handscroll
unzip -o handscroll-<version>-chrome.zip -d ~/.local/share/handscroll
```

### 3. 在浏览器中加载扩展

1. 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择上一步解压好的固定目录（目录内应直接包含 `manifest.json`）。
4. **看到什么算成功**：浏览器工具栏出现长卷印式图标，点击即可弹出「整页 / 框选」操作面板。

### 日常使用

- **整页操作**：点击工具栏图标，在「整页」模式下直接点击「长截图」或「录制」。
- **框选操作**：切换到「框选」→「开始框选」，拖出选区后在框边选择「截到页底」「录制框内」或「重选」（默认按 `Enter` 截到页底，方向键微调，`Esc` 取消或中止采集并保留已截画面）。
- **查看与导出**：完成后自动打开结果页，可预览、裁剪、复制或下载；点击「全部」查看历史记录（默认保留 7 天）。
- **检查更新**：在设置页「更新」中点击「立即检查」（只读查询 Releases，Gitee 优先、GitHub 复核）；有新版时复制升级命令覆盖原固定目录，再到扩展管理页点「重新加载」。

> 如需从源码自行构建与打包，请参阅 [开发与构建指南](docs/development.md)。

## 部署

长卷为纯前端浏览器扩展，**无需部署任何服务端**。个人与团队使用只需分发 Release 中的 `handscroll-<version>-chrome.zip` 并按上方 [安装](#安装) 步骤加载即可。

自动化 CI、双平台（GitHub / Gitee）发版流水线与版本校验规则详见 [开发与构建指南](docs/development.md)。

## 配置

扩展无任何环境变量或构建时密钥。所有配置均在扩展「设置」页中点选即生效（保存在 `chrome.storage.local`）：

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| 采集速度 | `100%` | 滑杆 `30%–100%`：调整每屏最大等待上限与重叠带（`100%` 为 1.5s / 80px，`60%` 为 2.5s / 120px，`30%` 为 4s / 150px） |
| 吸顶栏 | 隐藏 | 采集时临时隐藏固定定位栏，结束后自动还原 |
| 超高页 | 自动分段 | 超过浏览器 canvas 尺寸上限时自动拆分为多张 |
| 默认来源 | 标签页 | 录制默认源：标签页 / 屏幕 / 框选（设为「框选」时弹窗默认打开框选模式） |
| 音频 | 关 | 关 / 页面声音 / 麦克风 / 混音（屏幕源下「页面声音」对应系统或共享标签页音频） |
| 清晰度 | 均衡 | 调整码率 `2 / 4 / 8 Mbps`，不改原始分辨率 |
| 帧率 | `30fps` | 可切换 `60fps`（标签页源跟随页面，屏幕源与框选按设定值） |
| 开始倒计时 | `3 秒` | 可选关或 3 秒，给手离开键盘留缓冲 |
| 自动停止 | 关 | 可设 5 / 10 / 30 分钟，防止长时间录制忘记停止 |
| 点击高亮 | 关 | 录制时在鼠标点击处绘制涟漪提示 |
| 自动清理 | `7 天` | 历史结果仅存本机，到期自动清理（可选不清理 / 7 天 / 30 天） |
| 快速模式 | 关 | 开启后录制停止直接下载，不打开结果页 |

各场景推荐组合见 [场景与录制配置](docs/scenarios.md)。

### 权限说明

仅申请 `activeTab`、`scripting`、`storage`、`tabCapture`、`offscreen`、`clipboardWrite`、`unlimitedStorage`，**不申请 `<all_urls>` 常驻主机权限**。更新检查域名通过 `optional_host_permissions` 按需授权，默认安装零网络权限。

## 已知限制

- **长截图需保持标签页在前台**：`captureVisibleTab` 只能抓取当前可见标签页，切到后台会导致该帧留出缺口（结果页以斜纹标出）。录制不受此限制。
- **屏幕录制需经系统选择器**：浏览器安全策略要求用户手动选择屏幕或窗口，扩展无法静默一键开录。
- **受限页面不可采集**：`chrome://`、扩展商店与浏览器内部页面无法注入采集，扩展会直接提示原因。
- **浏览器硬限制**：受 DRM 保护的画面、`captureVisibleTab` 约 2 次/秒的调用配额、canvas 单边 `65535 px` 与总面积 `268,435,456 px` 上限均为浏览器限制，超高页会自动分段。
- **录制格式**：当前稳定输出为 WebM（VP9，VP8 兜底）。
- **手动覆盖升级**：未打包扩展无法静默自更新，需按提示覆盖固定目录并在扩展管理页点击「重新加载」。
- **音频采集提示**：开启音频但未拿到音轨（如无声标签页、未勾选系统音频、麦克风被拒）时，录制 HUD 会当场说明原因。
- **本地存储随卸载清空**：所有结果存放在扩展自身的 IndexedDB 中，卸载扩展会一并清除，重要文件请及时下载。

## 文档与开发

| 文档 | 内容 |
| --- | --- |
| [开发与构建指南](docs/development.md) | 源码构建、测试命令、技术栈选型、目录结构与发版流水线 |
| [需求基线](docs/requirements.md) | 核心功能需求与约束 |
| [界面规格](docs/design.md) | Material Design 3 界面与组件规范 |
| [交互默认值](docs/interaction.md) | 弹窗、框选与结果页交互细节 |
| [场景与录制配置](docs/scenarios.md) | 不同使用场景的参数推荐与取舍依据 |
| [标志与视觉规范](docs/identity.md) | 图标、字标与配色系统 |
| [架构设计](docs/architecture.md) | 扩展多入口通信与数据流 |
| [参考资料](docs/references.md) | 浏览器 API 与规范参考 |
| [开发规约](AGENTS.md) & [变更记录](CHANGELOG.md) | 协作约定与各版本变更日志 |

## 许可

本项目采用 MIT 许可证开源，详见 [LICENSE](LICENSE)。
