# 参考实现（长截图 / 录屏）

调研时间：2026-11-14。星数与最近提交以当天 GitHub 为准。

## 长截图

| 项目 | 星 | 协议 | MV3 | 最近提交 | 值得看什么 |
| --- | --- | --- | --- | --- | --- |
| [Open-Capture/OpenCapture](https://github.com/Open-Capture/OpenCapture) | 58 | AGPL-3.0 | 是 | 2026-10 | **权限模型**：只要 `activeTab`/`scripting`/`downloads`/`storage`，无 `host_permissions`、无常驻 content script，点图标才注入。图像处理走 Rust/WASM。三商店在架 |
| [zluckyhou/longshot](https://github.com/zluckyhou/longshot) | 7 | MIT | 是 | 2026-11 | **唯一"新 + 宽松许可"的底座**：`activeTab`/`scripting`/`downloads`/`storage`/`offscreen`/`clipboardWrite`，结构干净 |
| [mrcoles/full-page-screen-capture-chrome-extension](https://github.com/mrcoles/full-page-screen-capture-chrome-extension) | 1516 | MIT | **否（MV2）** | 2026-08 | GoFullPage 的公开源码，Chrome 22 时代写法。商店版跑私有分支，公开仓库 ≠ 上架二进制 |
| [HelpFreedom/web-shot](https://github.com/HelpFreedom/web-shot) | 23 | GPL-3.0 | 是 | 2026-10 | 滚动 + 存下载 + 复制剪贴板的完整小闭环 |
| [katehostetler/full-page-capture](https://github.com/katehostetler/full-page-capture) | 2 | MIT | 是 | 2026-10 | 带 vitest 单测 + e2e（在 Chromium 里加载扩展真跑），测试写法可抄 |
| [lxieyang/screenshot-extension](https://github.com/lxieyang/screenshot-extension) | 35 | MIT | 否 | 2020 | 老代码，读思路可以 |

内置能力（不用装扩展，也是最好的参照）：

- **Chrome DevTools** → `Ctrl+Shift+P` → `Capture full size screenshot`：走 CDP `Page.captureScreenshot` + `captureBeyondViewport`，一次成像，**没有拼接接缝问题**，代价是需要 DevTools 打开（扩展里等价物是 `chrome.debugger` 权限）
- **Edge** → `Ctrl+Shift+S` Web capture，支持整页
- **Firefox** → 右键 `Take Screenshot`，支持整页；源码在 mozilla-central 内（MPL-2.0），独立仓库 `mozilla-services/screenshots` 已于 2023 归档

## 录屏

| 项目 | 星 | 协议 | MV3 | 最近提交 | 值得看什么 |
| --- | --- | --- | --- | --- | --- |
| [alyssaxuu/screenity](https://github.com/alyssaxuu/screenity) | 18989 | GPL-3.0 | 是 | 2026-11 | 事实标准。`offscreenrecorder.html`（offscreen 持流）、`region.html`（框选）、`camera.html`、编辑器；标签页 / 区域 / 桌面 / 摄像头、麦克风 + 系统音 |
| 其余 `chrome-extension-screen-recorder` 类项目 | < 20 | 多为 MIT | 部分 | — | 基本是 MediaRecorder demo，没有框选与长录制写盘 |

Screenity 的 manifest 是反面参照：`host_permissions: ["<all_urls>"]` + 全站 content script。功能换来的权限代价，商店审核时要写清楚。

## 许可证的现实影响

- **MIT**：`longshot`、`mrcoles`、`katehostetler`、`lxieyang`。可以拿来改、闭源分发。
- **GPL-3.0**：`screenity`、`web-shot`。抄代码 → 整个扩展必须 GPL 开源。
- **AGPL-3.0**：`OpenCapture`。比 GPL 更紧，网络分发也算。适合只读架构、不抄代码。

## 对本项目的三条结论

1. **组合是空位**：`OpenCapture` 做长截图不做录制，`Screenity` 做录制不做长截图。两条能力放一个扩展、共用"点了才注入"的权限模型，目前没有开源先例。
2. **架构直接对齐两家**：权限与注入抄 `OpenCapture`，录制生命周期（offscreen + 框选 + 悬浮条）抄 `Screenity`。都不抄代码，只抄结构。
3. **省时间的路径**：长截图以 MIT 的 `longshot` 为底改造，录制自己写。这条比"从零写拼接"省 1–2 周，但要把它的拼接质量验一遍（接缝、吸顶栏、懒加载）。
