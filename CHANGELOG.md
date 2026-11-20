# 变更记录

格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 SemVer。本仓库版本号同时写在 `package.json` 与 `wxt.config.ts` 的 `manifest.version`，两处必须一致。

## v1.2.9 - 2026-11-20

### Added

- **结果列表显示真实缩略图**：长图取首帧、录像取一帧海报，落库时生成小尺寸 WebP 存进独立 `thumbs` 表；「全部结果」与弹窗「最近」直接显示小图，老数据回退文字占位。列表只读小图，不碰原图 / 录像 Blob。
- **弹窗最近列表可直接删除**：每行加删除按钮，两段式确认，删完就地刷新。

### Changed

- **采集滚动改为缓动动画**：rAF + easeInOutCubic，每帧 180–360ms，抓帧仍在动画结束、页面稳定后进行。页面不再一格一格跳，代价是每帧多约 0.3 秒。
- **标志 R 放大 1.15×**：工具栏 16px 下原 R 偏小、笔画不够醒目；笔画 28→32、高 112→129。设置页抬头与四个静态预览页的旧卷轴图标也一并换成新 R 印章。
- 图标生成脚本现在同时写 `assets/icons/` 与 `public/icons/`，避免只改源图、进包资源仍是旧的。

### Fixed

- **删除结果偶发不生效**：`tx()` 原来在 `request.onsuccess` 就返回，事务尚未提交，结果页紧接着跳转会把删除中断，条目「删了又回来」。现在等 `transaction.oncomplete` 才返回；删除时同事务清掉录制分片与缩略图，自动清理同步处理。

## v1.2.8 - 2026-11-18

### Added

- 录制时工具栏图标显示朱砂色 `REC` 角标（用 `chrome.action.setBadgeText`，最多 4 字符），完成 / 丢弃 / 失败 / 页面关闭时统一清除。

### Changed

- **标志改为「实心方印 + 挖空 R」**：R 取「记录 / 存档」之意，靛蓝 `--primary` 单色；空心印框方案在 16px 工具栏上描边细到看不见，已弃用。旧「卷心·印」与竖向卷轴也弃用。已重出母版 SVG、16–512 PNG、favicon 与横竖组合；朱砂继续只属于录制角标与 HUD（详见 `docs/identity.md` v2.0）。
- **下载命令加时间戳刷新**：解压后把固定目录里的文件时间戳刷成当前时间，避免 Chrome 因 zip 内的 1980 时间戳不认文件已变；设置页补一条「版本没变就去 chrome://extensions 点刷新」的兜底提示。

### Fixed

- **弹窗版本号硬编码 1.2.2**：版本号写死在 `popup/index.html`，升级后仍显示旧值，误以为没升级。现在从 `chrome.runtime.getManifest().version` 读取。
- **弹窗头部残留旧标志**：移除了写死的旧图标 SVG，品牌只在工具栏图标上出现一次。
- **「重载扩展」会关闭设置页**：`chrome.runtime.reload()` 会销毁当前扩展页面。按钮改为「打开扩展管理页」，在新标签打开 `chrome://extensions`，设置页不再突然关闭。

## v1.2.6 - 2026-11-18

### Changed

- **长截图三档预设换成速度滑杆**：移除「快速」档，设置页改为 30–100% 滑杆，默认 100% = 原均衡（1500ms / 80px），60% = 原稳定优先（2500ms / 120px），30% 最慢（4000ms / 150px）。等待上限与重叠带一起调；老设置里的 `preset` 自动迁移（稳定→60，均衡/快速→100）。滑杆旁实时显示推导出的每屏等待与重叠值。

## v1.2.5 - 2026-11-18

### Fixed

- **升级后仍显示「有新版本」**：缓存里保留了升级前那次检查的结论，扩展文件已换成新版却没重算。现在读取缓存时若发现目标版本已不比当前版本新，就把它改成「已是最新」并清掉下载命令，不必重新联网。
- **重载扩展按钮会关闭设置页**：这是 MV3 的固有行为（`chrome.runtime.reload()` 会销毁所有扩展页面），按钮文案改为「重载扩展（关闭本页）」并加了 title 说明。注意重载**不会更新文件**，必须先执行下载命令解压覆盖到固定目录。

## v1.2.4 - 2026-11-18

### Changed

- **升级检查判别浏览器**：background 用 `navigator.userAgent` 区分 Chrome / Edge 与 Firefox，Release 的资产名按浏览器挑选（`handscroll-<版本>-chrome.zip` / `handscroll-<版本>-firefox.zip`，优先当前浏览器、没有则退回 Chrome）。当前只发布 Chromium 构建，Firefox 用户会看到新版本提示但不给下载命令，并说明「Firefox 适配中」；适配完成后放出 Firefox 资产即可自动生效。状态里也显示判别出的浏览器。

## v1.2.3 - 2026-11-18

### Changed

- **发布改为 GitHub Actions**：新增 `release.yml`（tag `v*` → `check` + `zip` → GitHub Release，同步 Gitee Release）与 `sync-gitee.yml`（源码镜像到 Gitee）；`ci.yml` 收敛为只做校验。Release 说明取 `CHANGELOG.md` 对应版本节，校验 tag / package.json / wxt.config.ts / 产物 manifest 四处一致。
- **升级检查改为 Releases 渠道**：从内网 `/res/handscroll/version.json` 切到 GitHub / Gitee Releases，**Gitee 优先、GitHub 降级**（镜像落后用 GitHub 短超时复核，复核失败维持「已是最新」，两条 API 不通走 Releases 页面兜底）。主机权限改为 gitee / api.github / github 三个具体域名，默认仍是零网络权限；下载命令只由固定仓库 + 校验过的 tag 拼出，不采信响应里的 URL。
- **移除内网分发链**：删除 `.woodpecker.yml` 与 `tools/ci/`（publish.py / write_version_endpoint.py / refresh_res_manifest.py / smoke_check.sh / INSTALL.md），不再有第二份版本真源。Gitee 镜像需要 `GITEE_TOKEN` Secret，缺失时用 `::error::` 标注但不阻断 GitHub 发版。

### Fixed

- **框选长截图在 `scroll-behavior: smooth` 页面上不滚动**：采集期间临时把根元素的平滑滚动压成即时滚动，并等待实际滚动落地后再抓帧，结束后还原原值与原优先级。此前每一帧都抓在几乎同一位置，结果只有一屏。
- **弹窗空闲页布局挤在一起**：给动作按钮、分隔线、最近列表分组补上间距，框选 / 整页两种状态下都不再粘连。

## v1.2.2 - 2026-11-18

### Changed

- 色彩规则改为 M3 **role 驱动**：不再按「同屏颜色数量」评判。朱砂 tertiary 用于录制、error 红只留给真实错误，绿色 `--success` 作为自定义状态角色保留；缩略图等装饰统一中性色。

## v1.2.1 - 2026-11-17

### Changed

- **界面重做为 Material Design 3**：以 role token 体系替换 iOS 风格，主色靛蓝 `#3B5BDB`、第三色朱砂 `#9C4145`；弹窗与设置页统一采用 M3 分段按钮、chip、pill 按钮、16/28px 圆角与 type scale。`src/ui/tokens.css` 仍是唯一色值来源，旧 token 名降级为兼容别名。
- 静态预览产物放在 `tools/preview/m3-popup.html` 与 `tools/preview/m3-settings.html`，并已发布到 static-deploy 供评审。

### Fixed

- 复核了 v1.2.0 分发包：service worker 正常启动、弹窗 / 设置 / 结果三页在 Chrome 157 下均可打开且无 console 报错；用真实浏览器重新加载新构建再次确认。

## v1.2.0 - 2026-11-16

### Added

- **录制/长图标注**：录制中实时在屏幕上画笔/箭头/矩形标注并录入视频；长图在结果页成图上二次标注；标注数据支持撤销、重做与清空。
- **倒计时与自动停止**：录制支持 3s 倒计时启动与定时自动停止（定时器运行在 offscreen 规避 Service Worker 挂起）。
- **录制点击高亮**：录制中点击页面展示动态高亮波纹圈，方便教程与操作演示。
- **导出增强**：新增 GIF 动图导出（≤30s，纯本地调色）、结果页重命名标题、运行时 MP4 支持探测。
- **长截图快速模式**：预设新增快速模式（0.8s 等待 / 60px 重叠带），提升长页采集效率。
- **设置项扩展**：设置页新增倒计时预设、自动停止上限、点击高亮开关及重命名支持。

## v1.1.0 - 2026-11-16

**BREAKING**：移除全局快捷键（`Alt+Shift+S` / `Alt+Shift+R`）。这两个快捷键从 manifest、后台、弹窗与设置页一并删除，不再占用 `chrome.commands`；入口统一为点工具栏图标。之前设过快捷键的用户升级后快捷键失效，请改用弹窗按钮。

### Changed

- **界面重做为 iOS 风格**：系统蓝 `#007AFF` 作唯一强调色，分组圆角卡片、SF 字体栈、大标题、分段控件与开关态；`src/ui/tokens.css` 仍是唯一色值来源（原「素墨一印」的纸 / 墨 token 映射为 iOS 系统色）。
- **结果页改为铺满整个标签页**：不再写死 520px 居中窄栏，预览区随窗口高度伸展，宽屏不再是大片留白。
- **规则 1 从「不引入任何网络请求」改为「不做云服务」**：禁的是上传用户数据 / 账号 / 同步 / 遥测，放行只读的内网版本查询（`AGENTS.md` §2、`README.md`、`docs/architecture.md`）。
- 清晰度码率对齐 FR-R10 与交互文档：2 / 4 / 8 Mbps，默认 4（原 1.5 / 3 / 6）。
- `requirements.md` D7 的视觉方向从旧的「C · 墨黑」修正为「C · 素墨一印」。
- S10 设置线框与规则补上预设、四档音频、帧率及三条不撒谎的说明。
- README 补「部署 / 分发」段与固定目录安装步骤；CI 从「tag 与 package.json 一致」升级为「tag / package.json / 产物 manifest 三处一致」。
- `AGENTS.md` 按 `project-repo-standards` 的六节骨架补齐仓库地址、版本真源、每条硬规则的检测方式，去掉通用套话。
- 新增仓库根 `favicon.svg`，供项目列表识别（不参与扩展打包）。

### Added

- **长图查看器**：适应宽度 / 100% / 多级缩放、`Ctrl/⌘ + 滚轮` 围绕光标缩放、放大后拖拽平移、双向滚动，长图能放大看清并滚到底部。
- **裁剪重做**：缩放态下按原图像素裁切，拖框实时显示裁剪尺寸，裁剪结果即下载 / 复制的内容。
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

### Fixed

- **框选截图 / 框选录制**：重做框选消息流——后台注入后用 `page:ping` 握手确认监听器就绪，框选改成「fire-and-forget 触发 + `bg:regionResult` 回传」，弹窗立刻关闭，用户直接在页面上拖框。修复注入竞态导致的「点了没反应」。
- **覆盖层生命周期**：一次采集结束后覆盖层不再被销毁（改为常驻复用），修复第二次框选 / 采集拿到失效实例而静默失败的问题。
- **录制期间鼠标点击与滚轮**：HUD 覆盖层改为 `pointer-events: none`，只有控制条本身可点，页面照常点击与滚动；滚轮拦截只在采集 / 框选期间生效，录制时放行。

### Removed

- 快捷键：manifest `commands`、后台 `chrome.commands` 监听、弹窗 kbd 提示、设置页「快捷键 / 去修改」行与冲突提示。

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
