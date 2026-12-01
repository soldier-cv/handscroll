# 长卷 · 实现结构

- 版本：v1.2（2026-11-16）—— 新增标注层（页内 + 结果页）、倒计时 / 自动停止、格式探测、GIF 导出与快速模式
- 配套：`design.md`（界面硬规格）、`interaction.md`（默认值）、`identity.md`（标志与用色）
- 读者：改代码的人。**界面尺寸、文案、状态以 design.md 为准，本文只讲代码怎么落地。**

## 1. 六个上下文

MV3 把扩展拆成互不共享内存的几块，靠消息通信：

| 上下文 | 入口 | 能做什么 | 不能做什么 |
| --- | --- | --- | --- |
| service worker | `entrypoints/background.ts` | 全局会话状态、`captureVisibleTab`、`tabCapture.getMediaStreamId`、IndexedDB、`chrome.tabs.create` | 持有 MediaStream、用 canvas |
| 弹窗 | `entrypoints/popup/` | 发起动作、显示录制状态、最近 3 条 | 长时间运行（点页面即关闭） |
| 选项页 | `entrypoints/options/` | 读写设置、检查更新 | — |
| 结果页 | `entrypoints/result/` | canvas 拼接、预览、标注、重命名、复制、下载、GIF 导出 | — |
| offscreen document | `entrypoints/offscreen.html` | 持有 MediaStream、MediaRecorder、`getDisplayMedia`、写 IndexedDB | 有界面 |
| injected script | `entrypoints/injected.ts` | 量页面、滚动、框选、Shadow DOM 覆盖层、Esc 取消 | 调用大部分 chrome API（只能 messaging） |

`injected.ts` 是 WXT 的 **unlisted script**：不在 `manifest.content_scripts` 里，构建只产出 `injected.js`。background 在用户点动作后执行 `chrome.scripting.executeScript({ files: ["injected.js"] })`，因此安装时不需要 `<all_urls>` 常驻权限。重复注入靠 `window.__handscrollReady` 去重；录制结束销毁覆盖层后会把标志复位。

## 2. 消息协议

`src/shared/messages.ts` 定义全部消息。前缀就是路由，因为 `chrome.runtime.sendMessage` 会广播给所有扩展上下文：

| 前缀 | 方向 | 谁处理 |
| --- | --- | --- |
| `ui:` | 弹窗 / 设置 / 结果 → background | `src/background/index.ts` |
| `bg:` | injected / offscreen → background | 同上 |
| `page:` | background → 指定标签页 | `src/content/index.ts`，用 `chrome.tabs.sendMessage` |
| `rec:` | background → offscreen | `src/offscreen/main.ts` |
| `state:` | background → 所有扩展页面 | 弹窗（`state:changed`） |

v1.2 新增：`bg:countdown`（offscreen → background → 页内 `page:countdown`），倒计时从 offscreen 逐秒发出，避开 service worker 休眠丢定时器的问题。

`onMessages(prefixes, handler)` 只处理命中前缀的消息，其余返回 `false`，避免多个监听器抢同一个响应通道。所有发送都走 `send()` / `sendToTab()`，捕获"没有接收者"并返回 `null` 而不是抛错。

## 3. 长截图闭环

```
弹窗 ui:capture(mode)
  └─ background.startCapture
       ├─ activeTab + 按需注入 injected.js
       ├─ mode=region → page:selectRegion → 返回文档坐标矩形
       ├─ page:startCapture（等待上限、重叠带、吸顶栏策略、标题）
       └─ 会话 state=capturing，广播 state:changed
            │
 injected.startCapture（程序自己滚，用户只看进度）
   ├─ buildScrollPlan：step = viewportHeight − overlapPx
   ├─ 每帧：scrollTo → waitForStable → 藏覆盖层 → 两帧重绘
   ├─ bg:grabFrame → background.captureVisibleTab → Blob 入内存
   ├─ bg:captureProgress → 广播进度
   └─ bg:captureDone → background.finishCapture → IndexedDB → 打开结果页
```

**重叠带**：相邻帧各让出一半，消掉接缝也消掉吸顶栏的重复。首尾不裁，保证不丢内容。位置计算是纯函数 `computeStitchLayout()`，有单测。

**自适应等待**：`waitForStable()` 等到没有待加载图片、且连续两次布局高度不变就提前结束，上限由采集速度滑杆给（100% = 1.5s，60% = 2.5s，30% = 4s），重叠带同步变化（80 / 120 / 150px）。滑杆调的不是滚动动画速度——滚动是瞬时 `scrollTo`。

**采集期间**：Shadow DOM 覆盖层吃掉滚轮与方向键、Esc 取消并保留已抓屏；吸顶 / 固定元素临时 `visibility:hidden`；结束后还原滚动位置、样式、DOM。

**为什么抓帧前要藏覆盖层**：`captureVisibleTab` 拍的是屏幕上真实渲染的一切，HUD 会被拍进长图。所以每帧先 `visibility:hidden`，等两帧重绘再让 background 截图，之后恢复。

**缺口**：某帧抓失败或标签页被切到后台时，该帧留空，结果页右侧细条用 45° 斜纹标出，不用语义色（红点专属"正在录"）。

**超高页面**：canvas 单边 65535 px、总面积 268,435,456 px 是硬上限。`computeStitchLayout` 会算 `maxSegmentHeight`，结果页按段导出；设置里可选「截到上限」。

## 4. 录制闭环

```
弹窗 ui:record(source)
  └─ background.startRecord
       ├─ source=region → page:selectRegion（视口坐标，不转文档坐标）
       ├─ 创建 offscreen document（USER_MEDIA / DISPLAY_MEDIA）
       ├─ source=tab|region → tabCapture.getMediaStreamId
       ├─ rec:start（流 id、矩形、音频、码率、标题）
       └─ page:hud → 页内 HUD 计时 / 暂停 / 停止 / 丢弃
            │
 offscreen.main
   ├─ tab：getUserMedia(chromeMediaSource:'tab')
   ├─ screen：getDisplayMedia（浏览器弹系统选择器）
   ├─ audio：resolveAudioPlan(源, 档位) → 页面/系统音频 + 麦克风两路分别请求
   ├─ region：canvas 逐帧裁切后 captureStream(frameRate)，DPR 来自被录页面
   ├─ MediaRecorder(VP9/Opus)，码率 2/4/8 Mbps，暂停 / 恢复 / 丢弃
   └─ 成品 Blob 直接写 IndexedDB → bg:recordDone（只回元数据）
            │
 background.finishRecord → 打开结果页，HUD 收起
```

大 Blob 不经过消息通道：offscreen document 与 service worker 同属扩展源，共用 `src/shared/db.ts` 的 IndexedDB。消息里只有元数据。

录制分片先写 `chunks` store（每攒够 2 MB 落一次盘），停止时按序号读回拼成一个 Blob，再清掉分片；内存里始终只有一小段缓冲。`getDisplayMedia` 需要用户手势，而 offscreen document 没有界面，所以屏幕源会由浏览器弹系统选择器；这一步失败会回 `bg:recordError`，不会装作成功。

音频的三路语义（页面/系统音频、麦克风、混音）由 `src/recorder/audio-plan.ts` 的纯函数统一翻译，避免屏幕源把「麦克风」误当成共享音频；`REC_START` 的回包带 `audioTracks` 与 `warnings`，background 把实际配置和「没录到声音」一起拼进 HUD。帧率 30/60 只对屏幕源与框选 canvas 生效，标签页源跟随浏览器合成器，HUD 会写明。清晰度和帧率的场景依据见 `scenarios.md`。

**v1.2 录制控制**：`REC_START` 带 `countdownSec` / `autoStopSec` / `format` / `quickMode`。倒计时与自动停止的定时器都在 offscreen document —— service worker 会休眠，定时器不可靠。`REC_START` 立即回包，倒计时在后台异步跑完再真正 `MediaRecorder.start()`；倒计时中停止 / 丢弃会作废旧 recorder，并给后台回 `bg:recordError` 让会话退出录制态。MP4 由 `supportsMp4()` 运行时探测，不支持自动回退 WebM。快速模式下 offscreen 直接用 `downloadBlob` 落盘，后台不再打开结果页。

`service worker` 不能持有 MediaStream，弹窗又会在用户点页面时关闭，所以流只能放在 offscreen document。

## 5. 存储与设置

- `chrome.storage.local` 只放一份 `settings`（`src/shared/settings.ts` 的 `mergeSettings` 做校验，非法值忽略）。
- IndexedDB `handscroll / items` 放结果（`src/shared/db.ts`）：`blobs: Blob[]`、`frames?: FrameMeta[]`、`gaps`、`region`、`durationMs`。最近列表只读元数据，不把 Blob 拉进内存。
- 自动清理在 `onInstalled` 和设置变更时跑 `pruneItems(retentionDays)`。

## 6. 界面

`src/ui/tokens.css` 是 **克制的 Material Design 3** 的唯一色值来源（`--tint` / `--label*` / `--bg` / `--surface` 等兼容别名指向 M3 角色）；`app.css` 是组件。页内覆盖层的样式字符串在 `src/content/styles.ts`，关在 Shadow DOM 里，页面 CSS 碰不到。旧文档的 `paper-*` / `ink-*` 是已作废的 C · 素墨一印，`tokens.css` 里只留兼容别名。

标志资产见 `identity.md`：SVG 在 `assets/logo/`，运行时 PNG 从 `assets/icons/` 复制到 `public/icons/`。

## 7. 更新（本地升级，不是云服务）

未打包扩展不能改写自身文件，Windows 版 Chrome 也不允许自助 `.crx` 静默更新。所以更新链路是「检查版本 → 复制命令 → 人执行 → 重新加载」，不是静默自更新。版本元数据来自公开的 Releases，而不是自建服务。

```
设置页「更新」分组
  └─ ui:checkUpdate(force) → background/update.ts
       ├─ 没有 optional_host_permissions → 返回 permission 状态，零网络请求
       ├─ Gitee API（主通道，6s 超时）: gitee.com/api/v5/repos/huaxudong/handscroll/releases/latest
       │    └─ 有更新版 → 直接用；来源标 gitee，不打扰 GitHub
       ├─ Gitee 说「已是最新」→ GitHub API 短超时复核（3s，只用来证伪）
       │    └─ 复核到更新版 → 用 GitHub（镜像落后被纠正）；复核失败 → 维持「已是最新」
       ├─ Gitee 不可用 → GitHub API 正式兜底（6s）
       ├─ 两条 API 都不通 → github.com/.../releases/latest 跟随 302 读 tag（6s）
       ├─ parseReleaseDto() 只认 vX.Y.Z，URL 由固定仓库 + tag 拼出，不采信响应链接
       ├─ 有更新 → HEAD 附件地址；404 就换另一条渠道的同版本包，都缺包则报失败
       ├─ 下载命令：临时包按版本/哈希命名，-ErrorAction Stop，失败不进 Expand-Archive
       ├─ isNewer() 只比数字段（v1.2.3-custom 与 1.2.3 等价）
       └─ 结果写 storage.local，广播 update:changed
```

- 权限请求 `chrome.permissions.request` 必须在用户手势里发起，因此放在设置页「立即检查」按钮，不在 background 或页面加载时调。
- 6 小时内复用缓存；「立即检查」带 `force=true` 穿透。读缓存时先改判：`checking`（检查中途被关掉）→ `unknown`，已升到目标版本 → `latest`，超过 6 小时 → `stale` 并撤下旧命令——Gitee 的历史附件会按配额清理，旧命令不能继续给人。
- 发布侧见 README「部署 / 分发」：`release.yml` 在 tag `v*` 时发 GitHub Release 并同步 Gitee Release（只保留当前 + 上一版附件），`sync-gitee.yml` 推源码镜像。版本号真源是 `package.json` + `wxt.config.ts` 的 `manifest.version` + git tag，CI 校验三者与产物 manifest 一致。

**边界（AGENTS.md 硬规则 1）**：不做云服务——不上传任何画面 / 音频 / 结果，不做账号 / 同步 / 遥测。这里只有只读 GET，取回几百字节版本元数据；`optional_host_permissions` 默认不授予，装好扩展时是零网络权限。下载命令的 URL 完全由本地常量 + 校验过的 tag 拼出，绝不接响应里的 `download_url`。

## 8. 验证

```bash
npm run check
```

- `tsc --noEmit`：全量类型（含 `@types/chrome`）
- `oxlint`：TS 静态检查
- `prettier --check`：格式
- `vitest run`：`tests/geometry.test.ts`、`tests/settings.test.ts`、`tests/db.test.ts`、`tests/audio-plan.test.ts`、`tests/update.test.ts`、`tests/background-update.test.ts`、`tests/annotation.test.ts`（标注几何与渲染路径）、`tests/gif.test.ts`（GIF 时长与帧数上限）
- `wxt build`：产出 `.output/chrome-mv3`

纯函数（几何、设置合并）必须能单测；涉及 DOM / chrome API 的逻辑留在各上下文里，通过无头 Chrome 截图与手工加载扩展验证。

## 9. 标注与导出（v1.2）

- **数据模型单一**：`src/shared/annotation.ts` 定义 `Annotation` 联合类型与 `drawAnnotations()`，两处标注共用。工具条由 `createAnnotationToolbar()` 生成，外观由各自的 CSS 决定。
- **页内实时标注**：`src/content/annotate.ts` 在 Shadow DOM 里放一张 canvas。平时 `hs-hidden`，开启后才 `pointer-events:auto`；退出立刻把点击 / 滚轮还给页面。标注内容会被 `tabCapture` 一起录进视频，录制结束 `reset()` 清掉。
- **结果页长图标注**：`src/capture/annotate-result.ts` 在每张分段图的 `.img-wrap` 上盖 canvas，坐标按自然像素记录、导出时 `drawAnnotations()` 合成进 PNG。与裁剪互斥，避免替换 output 后标注错位。
- **点击涟漪 / 倒计时数字**：都在页内覆盖层的独立层里，`pointer-events:none`，不影响页面操作。
- **GIF**：`src/capture/gif.ts` 用 `gifenc` 逐帧 seek + 量化编码，10fps、最长 30 秒、宽度上限 480；只在结果页按需执行，不进采集链路。
- **重截 / 重录沿用原范围**：`StoredItem.region` 决定长图重截是否框选，`StoredItem.source` 决定录像重录的来源。
