# 变更记录

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 SemVer。本仓库版本号同时写在 `package.json` 与 `wxt.config.ts` 的 `manifest.version`，两处必须一致。

## Unreleased

### Added

- **本地升级（不做云服务）**：`/res/handscroll/` 分发端点（zip + sha256 + version.json/txt + INSTALL.md + CHANGELOG + 卡片清单），`tools/ci/publish.py` 等 4 个脚本 + `.woodpecker.yml`（tag / manual → 落盘 + smoke）。
- 设置页新增「更新」分组：当前版本、立即检查、更新命令原文、复制命令、安装说明、重载扩展；`src/shared/update.ts` 版本比较与端点解析、`src/background/update.ts` 按需授权 + 6h 缓存 + 状态广播。
- `optional_host_permissions: ["http://100.64.0.88:8088/*"]`，默认安装零网络权限；只在用户点「检查更新」时申请并发出一次只读 GET。
- 8 个更新相关单测（版本比较、端点校验、授权 / 缓存 / 失败边界）。
- 远端 `origin` = `https://github.com/soldier-cv/handscroll.git`。
- 音频四档（关 / 页面声音 / 麦克风 / 混音），`src/recorder/audio-plan.ts` 统一翻译 3 源 × 4 档，修复屏幕源把「麦克风」误当共享音频的语义错位。
- 帧率 30 / 60 设置项；标签页源明确标注「跟随页面」，不承诺做不到的 60fps。
- 框选录制使用被录页面的真实 DPR，不再写死 1。
- 录制 HUD 显示本次实际生效的来源 / 帧率 / 清晰度 / 音频档位；要了声音却没拿到音轨时当场说明。
- `docs/scenarios.md`：场景 × 配置矩阵、默认值依据、明确不做的能力。

### Changed

- **规则 1 从「不引入任何网络请求」改为「不做云服务」**：禁的是上传用户数据 / 账号 / 同步 / 遥测，放行只读的内网版本查询（`AGENTS.md` §2、`README.md`、`docs/architecture.md`）。
- 清晰度码率对齐 FR-R10 与交互文档：2 / 4 / 8 Mbps，默认 4（原 1.5 / 3 / 6）。
- `requirements.md` D7 的视觉方向从旧的「C · 墨黑」修正为「C · 素墨一印」。
- S10 设置线框与规则补上预设、四档音频、帧率及三条不撒谎的说明。
- README 补「部署 / 分发」段与固定目录安装步骤；CI 从「tag 与 package.json 一致」升级为「tag / package.json / 产物 manifest 三处一致」。
- `AGENTS.md` 按 `project-repo-standards` 的六节骨架补齐仓库地址、版本真源、每条硬规则的检测方式，去掉通用套话。
- 新增仓库根 `favicon.svg`，供 OpenChamber 项目列表识别（不参与扩展打包）。

## v1.0.0 - 2026-11-15

首个可加载的 MV3 版本：长截图与录制两条闭环都通，纯本地、不上云。

### Added

- 长截图：整页与框选两种范围，程序自动滚动、自适应等待、重叠带拼接、缺口标记、超高页自动分段。
- 录制：标签页 / 屏幕 / 框选三种来源，offscreen document 持有流，分片边录边写 IndexedDB（内存只留 2 MB 缓冲），暂停 / 恢复 / 丢弃，WebM 落本地。
- 结果页：长图预览与裁剪、复制到剪贴板、下载、重截；录像预览与下载；「全部结果」列表与 7 天自动清理。
- 设置页：三档长截图预设、吸顶栏、超高页、默认来源、音频、清晰度、自动清理；点选即生效。
- 快捷键 `Alt+Shift+S` / `Alt+Shift+R`，冲突时引导去 `chrome://extensions/shortcuts`。
- 弹窗三态（整页 / 框选 / 录制中）、状态常驻广播、底部「全部在本地处理，不上传」。
- 标志「卷心 · 印」：墨印 + 挖空纸带，横排 / 竖排组合与反白版，16–512 px 图标。
- C · 素墨一印 设计 token（纸面面板 + 墨面覆盖层，唯一彩色是录制中的朱砂）。
- 文档：需求 v0.4、界面规格 v1.2、交互默认值、标志规范、实现结构、参考对照。
- 工程：TypeScript 7 / WXT 0.21.5 / Vite 8 / Vitest 5 / oxlint / Prettier，27 个单测（含 IndexedDB 分片落库），CI 检查。

### Known limitations

- 长截图期间标签页切到后台会留缺口（`captureVisibleTab` 只能拍可见标签页）。
- 屏幕录制必须由用户在系统选择器里选源。
- 浏览器内部页面、DRM 画面不能采集。
