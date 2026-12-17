# 长卷 · handscroll — Agent 工作规约

技能入口：先读 `skill-ops`，再读 `dev-commons`；本仓为浏览器扩展，无类型技能（见 skill-ops 路由表；技能包 github.com/soldier-cv/skills）。
提交钩子：clone 后执行 `git config core.hooksPath .githooks`（中文提交说明由 commit-msg 钩子检查）。

## 0. 定位

纯本地的 Chrome / Edge MV3 扩展：长截图与录制，同一个框出两种产物。仓库 `/opt/code/handscroll-repo`（远端 `origin` = `https://github.com/soldier-cv/handscroll.git`），分支 `main`。需求台账在 `docs/requirements.md`，界面硬规格在 `docs/design.md`（v1.2.1 起视觉改 Material Design 3，v1.2.2 按 role 收敛配色，v1.2.10 收敛为「克制的仪器感」，见 §5 顶部），标志在 `docs/identity.md`，场景与录制配置在 `docs/scenarios.md`，消息流在 `docs/architecture.md`。

## 1. 运行环境事实

- Node ≥ 24（以 `package.json` 的 `engines` 为准）；CI 与发布流水线锁定 `26.14.0`，本地开发最低 24。版本以 `node -v` 为准，不要写死在文档里。
- 扩展产物在 `.output/chrome-mv3/`；加载方式 `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序。发版入口 `npm run zip` → `.output/handscroll-<版本>-chrome.zip`。
- 版本真源是 `package.json` + `wxt.config.ts` 的 `manifest.version` + git tag，CI 校验三者一致；不要另记一份版本号。
- 运行时图标只从 `public/icons/` 与 `public/favicon.ico` 进包；仓库根 `favicon.ico` 与 `favicon.svg` 供项目列表与离线预览识别，不参与扩展打包。`assets/logo/` 是母版与过程稿，**不要**把整个 `assets/` 设为 publicDir。
- 生成类型在 `.wxt/`（`npm run prepare` 产出），提交时不入库。
- 页内脚本 `entrypoints/injected.ts` 是 WXT 的 unlisted script，输出 `injected.js`，由 `chrome.scripting.executeScript({ files: ["injected.js"] })` 按需注入。
- 发布与更新端点：GitHub Releases（`soldier-cv/handscroll`）+ Gitee 镜像（`huaxudong/handscroll`），客户端 **Gitee 优先、GitHub 降级**（`gitee.com/api/v5/repos/.../releases/latest` → `api.github.com/repos/.../releases/latest` → `github.com/.../releases/latest` 页面跟随 302 读 tag）。`.github/workflows/release.yml` 在 tag `v*` 时构建 zip、发 GitHub Release 并同步 Gitee Release；`sync-gitee.yml` 推源码镜像。版本号唯一真源是 `package.json` + `wxt.config.ts` 的 `manifest.version` + git tag，三者必须一致，产物 manifest 再复核一遍。Gitee 镜像需要 `GITEE_TOKEN` Secret：缺失时用 `::error::` 标注但不阻断 GitHub 发版，国内用户升级依赖它。
- **Gitee 附件只保留当前 + 上一版**（单仓 1GB 总配额）：`release.yml` 同步后删除更早版本的 `handscroll-*.zip` 附件，不碰源码包；所有请求带 `--connect-timeout` / `--max-time` 与重试，多附件先小后大、单个失败继续。客户端会 HEAD 校验附件是否还在，404 就降级到另一条渠道——历史附件被清理不能变成死链。
- 升 `GITEE_TOKEN` / 改 `release.yml` 的清理逻辑后，必须人工确认「客户端拿到的旧版本命令不会 404」：附件被删时 `src/background/update.ts` 的 HEAD 探测要能落到 GitHub。
- 更新检查的主机权限是 `optional_host_permissions`，默认零网络权限；`chrome.permissions.request` 必须在用户手势里调（设置页「立即检查」按钮），不能放到 background / 页面加载时。

## 2. 硬规则（违反怎么发现）

1. **不做云服务**：不上传任何用户数据（画面 / 音频 / 结果）、不做账号体系、同步、遥测、CDN 远程字体；界面文案不出现账号、同步、上传、云端。**但允许只读地查询 GitHub / Gitee 的 Releases 元数据用于检查更新**——这是本地升级，不是云。检测：`grep -rE "fetch\(|https?://" src entrypoints` 只允许 `gitee.com` / `api.github.com` / `github.com` 的只读 GET（`releases/latest`），不得有 POST / 上传 / 其他第三方地址；下载命令里的 URL 必须由固定仓库常量 + 校验过的 tag 拼出，绝不采信响应里的 `download_url`。`optional_host_permissions` 是按需授予，默认安装零网络权限。
2. **不用 emoji / dingbat 当图标**：文档线框用等宽 ASCII 占位（图例见 `docs/design.md` §5 开头），界面图标走文字或 SVG。检测：全仓扫描 Unicode 表情区，线框框线全部齐平。
3. **界面走 Material Design 3 的克制实现**：色彩按 **role token** 组织，而不是按「用了几种颜色」评判——M3 有 26+ 标准角色，primary / secondary / tertiary / error 各有分工，同屏出现多个角色是正常的，关键是每个彩色元素都能说清自己承担哪个角色。`--primary` 深靛蓝只给最高强调（主行动、焦点、链接），`--tertiary` 朱砂只给「正在录」，`error` 红只留给真实错误；`--secondary` 与 `--surface-container*` 走中性灰，装饰（缩略图底、分隔、页脚）不得随手给色块。不做薰衣草色、满屏胶囊、版本徽章、绿色状态点；每个视图只留一个实心主按钮，其余靠白底、1px 描边与明度分层。token 唯一来源是 `src/ui/tokens.css`（旧名 `--tint` / `--label*` 等是兼容别名），形状用 `--sh-*` 小圆角，字体走 M3 type scale。检测：无头 Chrome 截图三张（弹窗 / 设置 / 结果），每个彩色元素都能对应到具名 role、无散落 hex、无渐变、tertiary 与 error 不混淆。
4. **不申请 `<all_urls>`**：只靠 `activeTab` + `scripting` 按需注入。检测：看 `.output/chrome-mv3/manifest.json` 的 `permissions` / `host_permissions`，必须无 `<all_urls>`。
5. **覆盖层要藏起来再抓帧**：`captureVisibleTab` 会拍到屏幕上的一切，采集每帧前必须 `overlay.hideForCapture()` + 两帧重绘。检测：`npm test` 跑通相关测试与抓帧状态验证。
6. **界面不堆需求说明文字**：需求描述、实现说明、设计思路严禁出现在页面 UI 上给用户看；页面只放状态、操作和简洁提示（如「全部在本地处理，不上传」）。检测：`grep -rnE "本功能实现|为了满足需求|根据需求" entrypoints/ src/ui/` 结果为 0 命中。

## 3. 开发与验证流程

- 开工先 `git fetch origin main && git pull --ff-only origin main` 拉齐远端。
- 改代码 → `npm run check`（typecheck + lint + format:check + test + build）→ 失败就地修，不允许留红。
- 改界面后，除了单测，还要用无头 Chrome 截图看一眼 `popup.html` / `options.html` / `result.html?list=1`：起 `python3 -m http.server 8765 --directory .output/chrome-mv3`，再用 `google-chrome --headless=new --screenshot=... http://127.0.0.1:8765/popup.html`。（无 chrome API 时页面会显示初始化提示，属正常。）
- 提交用 Conventional Commits：`<type>(<scope>): 中文描述`，一次提交只干一件事。

## 4. 已知坑

- **TypeScript 7 的 npm 包只有原生 `tsc`，不导出编译器 JS API**，所以 `typescript-eslint` 用不了；lint 是 oxlint，别再往回加 ESLint 的 TS 插件。
- **`[hidden]` 会被组件 CSS 的 `display:flex` 覆盖**，`src/ui/app.css` 里有 `!important` 兜底，删了弹窗会同时显示空闲页和录制页。
- **覆盖层要常驻复用**：`bootstrapInjected` 里 `overlay.destroy()` 不能再在采集结束时调用，否则 `__handscrollReady` 仍为 true、实例却已失效，第二次框选 / 采集会静默失败。结束时只 `overlay.hideAll()`。
- **录制时 HUD 不能铺满可点区域**：`#handscroll-overlay-host` 默认 `pointer-events:none`，只有框选层 / 采集条 / HUD 胶囊自身 `pointer-events:auto`；滚轮拦截只在采集 / 框选期间生效，否则录制时页面点不动、滚不动。
- **框选走 `bg:regionResult` 回传**，不要把 `sendResponse` 挂在整段拖拽过程上；后台用 `page:ping` 握手确认注入脚本监听器就绪，避免 `executeScript` 后立刻 `sendMessage` 丢消息（这是「点了没反应」的根因）。
- **`getDisplayMedia` 在 offscreen document 里需要系统选择器**，失败要回 `bg:recordError` 并说明原因，不能装作成功。
- 用 WXT 的 `defineBackground` / `defineUnlistedScript` 必须 `export default`，否则构建报 "Default export not found"。
- **WXT 会从 options 入口自己推导 `options_ui` 并覆盖 `manifest` 里写的值**；本项目在 `wxt.config.ts` 的 `build:manifestGenerated` 钩子里把 `open_in_tab` 设成 `true`。

## 5. 决策日志

- 2026-11-14：配色定 C · 素墨一印（纸面面板 + 墨面覆盖层，唯一彩色是录制中的朱砂），见 `docs/design.md` §14.3。
- 2026-11-14：标志定 A · 卷心 · 印（墨印 + 挖空纸带），见 `docs/identity.md`。
- 2026-11-15：工具链按 npm latest 锁定；因 TS7 无 JS API，lint 选 oxlint。
- 2026-11-15：录制配置按场景复核（`docs/scenarios.md`）；音频四档、帧率、码率、DPR、HUD 实际配置对齐需求。
- 2026-11-15：**规则 1 从「不引入任何网络请求」改为「不做云服务」**：禁的是上传用户数据 / 账号 / 同步 / 遥测，放行只读的内网版本查询。采用本地端点方式做升级：`/res/handscroll/` 端点 + `optional_host_permissions` 按需授权 + 设置页「更新」分组 + 复制命令 + 重载；未打包扩展不静默自更新。远端 `origin` = `https://github.com/soldier-cv/handscroll.git`。
- 2026-11-16：**视觉方向从「C · 素墨一印」改为 iOS 风格**（系统蓝唯一强调色、分组圆角卡片、SF 字体栈），规则 3 同步改写；结果页从 520px 窄栏改为铺满标签页 + 可缩放查看器；**移除全局快捷键**（规则 2 之外的用途一并删）；框选消息流重做为 `page:ping` 握手 + `bg:regionResult` 回传，覆盖层改常驻复用，录制时 HUD 不再拦截页面点击 / 滚轮。发版 `v1.1.0`。
- 2026-11-16：**标注分两处**——录制中实时标注进视频，长图标注只在结果页成图上做；不做实时模糊（只遮视觉不删数据），不做视频剪辑（剪映的事）。新增点击高亮、倒计时 / 自动停止、重命名、MP4 运行时探测、GIF（≤30s）、快速模式；倒计时 / 自动停止定时器放 offscreen 规避 SW 休眠。发版 `v1.2.0`。
- 2026-11-17：**视觉方向从 iOS 风格改为 Material Design 3**（用户选定），规则 3 同步改写。靛蓝 `--primary` + 朱砂 `--tertiary`，M3 role token 与形状 / 字体比例；token 仍集中在 `src/ui/tokens.css`，旧名降级为兼容别名。弹窗与设置页同步重做，静态预览在 `tools/preview/m3-*.html`。发版 `v1.2.1`（仅补丁级，不跳 minor）。
- 2026-11-18：配色从「数颜色」回归 **M3 role 驱动**：tertiary 朱砂用于录制 / 强调，error 红只给真实错误，`--success` 作自定义状态色，装饰性缩略图一律中性。发版 `v1.2.2`（仅补丁级）。
- 2026-11-18：发布与升级从内网 `/res` 端点切到 **GitHub Releases + Gitee 镜像**（开源交付）：照 feisuo 做 **Gitee 优先、GitHub 降级**，镜像说「已是最新」时用 GitHub 短超时复核、复核失败维持原结论。删掉 `.woodpecker.yml` 与 `tools/ci/` 内网分发链；新增 `release.yml`（tag → GitHub Release + Gitee Release）与 `sync-gitee.yml`（源码镜像）。Gitee 仓库 `huaxudong/handscroll`，需 `GITEE_TOKEN` Secret。`optional_host_permissions` 改为 gitee / api.github / github 三个具体域名，仍无 `<all_urls>`、默认零网络权限；下载命令只由固定仓库 + 校验过的 tag 拼出，不采信响应 URL。
- 2026-11-18：长截图「预设」三档改为**速度滑杆**（30–100%，默认 100% = 原均衡，60% = 原稳定优先，30% = 4000ms/150px），移除快速档。`Settings.preset` → `captureSpeed`，等待上限与重叠带一起调（纯函数 `speedConfig()`，分段线性并在两端夹住）；老设置的 `preset` 在 `mergeSettings()` 里迁移。所谓「速度」其实是每屏等待上限 + 重叠带，滚动本身是瞬时 `scrollTo`，别在界面上写成滚动动画速度。
- 2026-12-17：标志改为靛蓝圆角方块上的展开长卷。母版仍是 `assets/logo/handscroll-icon.svg`，`build-mark.mjs` 不再生成旧的挖空 R。
- 2026-11-18：标志从「卷心·印」换成 **实心方印 + 挖空 R**（R = 记录 / 存档，`docs/identity.md` v2.0）：靛蓝 `--primary` 单色，不用朱砂（朱砂留给录制 `REC` 角标与 HUD）。空心印框方案在 16px 工具栏上描边细到看不见，弃用。旧「卷心·印」与竖向卷轴也弃用。母版 `build-mark.mjs` + `build-icons.mjs`（Chrome 无头出透明 PNG）+ `build-favicon.py` + `build-lockup.py`，几何常量只在母版一处。弹窗不再画静态标志，版本号从 manifest 读，不硬编码。
- 2026-11-18：升级检查增加**浏览器判别**：`navigator.userAgent` 含 `Firefox` 判 firefox，否则 chrome（不用 `runtime.getBrowserInfo()`，Firefox 没有）。Release 资产名 `-chrome.zip` / `-firefox.zip` 按浏览器挑，优先当前浏览器、没有退回 Chrome；只认严格匹配的资产名，不采信响应 URL。当前只发 Chromium 构建（`tabCapture` + `offscreen` 是 Chromium 专有），Firefox 用户报新版本但不给命令、提示「Firefox 适配中」。
- 2026-11-21：**界面全面重构为「克制的仪器感」**（用户要求去「小儿科」、要高级细腻），规则 3 同步改写。中性面为主，深靛蓝只给主行动与焦点、朱砂只给录制中，去掉薰衣草 / 满屏胶囊 / 版本徽章 / 绿色状态点，改小圆角 + 1px 描边 + 紧凑字阶 + SVG 线性图标；弹窗 / 设置 / 结果 / 覆盖层 HUD 统一到 `src/ui/tokens.css`。`src/ui/app.css` 整体重写，缩略图占位与删除键换图标，结果页一屏只留一个实心按钮并补返回入口。静态预览 `tools/preview/m3-*.html` 同步重写。发版 `v1.2.10`（仅补丁级，沿用视觉改动不跳 minor 的惯例）。
- 2026-11-27：**对齐 Google M3 规范与桌面人因的全面完善**：补齐整数 M3 Type Scale、4dp 同心圆角与 `color-mix` State Layers，隔离 `tertiary` 与 `error`；弹窗去切换跳动、动态展示录制配置并在录制态收起范围切换；设置页改左侧 Navigation Rail + 680px 阅读栏、布尔项改 M3 Switch（并修复布尔值未保存 bug）、滑杆补激活轨道与刻度、补「恢复默认」；结果页顶栏内联重命名 + 模态确认删除、底栏改为 M3 Contextual Toolbar + Snackbar、全部结果升级为筛选片 + 卡片网格；页内 HUD 支持拖拽与丢弃二次确认，修复暂停键定位 bug。发版 `v1.2.11`。
