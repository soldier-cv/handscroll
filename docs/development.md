# 开发、构建与发版指南

本文档面向 `handscroll`（长卷）的开发者与维护者，收录源码构建、技术栈选型理由、目录结构、CI/发版流水线及更新检查机制。

## 环境与构建命令

- **Node.js**：要求 Node ≥ 24（CI 与发版流水线使用当前 Active LTS）。

```bash
npm install
npm run check          # typecheck + lint + format:check + test + build
npm run zip            # 产出 .output/handscroll-<version>-chrome.zip
```

单项命令：

```bash
npm run typecheck      # tsc --noEmit
npm run lint           # oxlint
npm run format         # prettier --write
npm run test           # vitest run
npm run build          # wxt build
npm run zip            # wxt zip，产出可分发的 zip 包
```

本地构建后安装测试时，请将 `.output/handscroll-<version>-chrome.zip` 解压到固定目录加载，避免直接指向会被重建的 `.output/chrome-mv3` 导致扩展 ID 变化。

## 技术栈与选型说明

| 工具 | 用途 |
| --- | --- |
| TypeScript | 全量静态类型检查（`tsc --noEmit`） |
| WXT | MV3 清单生成与多入口打包 |
| Vite | 构建工具 |
| Vitest | 纯函数单元测试 |
| oxlint | 代码静态检查 |
| Prettier | 代码格式化 |
| `@types/chrome` | Chrome Extension API 类型定义 |
| `fake-indexeddb` | 单测中模拟 IndexedDB 分片落库 |

具体锁定的依赖版本以根目录 [`package.json`](../package.json) 为准。

- **为什么用 oxlint 而不是 ESLint**：TypeScript 7 的 npm 包仅提供原生 `tsc`，不再导出编译器 JS API，与依赖旧版 TS 运行时的 `typescript-eslint` 存在 peer 依赖冲突。oxlint 内置 TS 解析器、不依赖 TS 运行时，配合 `tsc`（类型安全）与 Prettier（格式）即可覆盖完整校验。
- **为什么用 WXT**：MV3 扩展同时包含 service worker、popup、options、result、offscreen document 与按需注入脚本六类入口，手写多入口 Vite 配置与清单极易遗漏，WXT 按 `entrypoints/` 目录约定自动生成清单与产物。

## 目录结构

```text
handscroll/
  entrypoints/
    background.ts          service worker：编排、抓帧、状态广播
    injected.ts            按需注入的页内脚本（不写入静态 content_scripts）
    popup/                 弹窗界面
    options/               设置页
    result/                结果查看器与「全部结果」历史页
    offscreen.html         录制后台（持有 MediaStream）
  src/
    shared/                types / messages / settings / db（IndexedDB）/ update
    background/            采集与录制编排、会话状态、更新检查
    content/               Shadow DOM 覆盖层、框选、自动滚动采集与标注
    capture/               geometry（纯函数）/ stitch（canvas 拼接）/ gif / thumbnail
    recorder/              audio-plan.ts（3 源 × 4 档音频决策，纯函数）
    offscreen/             MediaRecorder、屏幕 / 标签页 / 框选裁切
    ui/                    tokens.css / app.css（Material Design 3）
  tests/                   12 个测试文件（标注 / 音频 / 后台更新 / 采集流 / 滚动 / 裁切 / db / 几何 / gif / 录制徽章 / 设置 / 更新）
  .github/workflows/       ci.yml（校验）/ release.yml（GitHub + Gitee 发版）/ sync-gitee.yml（源码镜像）
  assets/                  标志母版、图标源文件与过程稿（不打进扩展包）
  public/                  运行时加载的图标与 favicon
  docs/                    需求、界面、交互、标志、场景配置、架构与截图
```

`public/` 仅存放运行时真正加载的图标与 favicon；设计过程稿保留在 `assets/`，不会打进扩展包。

## CI 与发版流水线

三条 GitHub Actions 流水线按交付物分工：

| 流水线 | 触发条件 | 职责 |
| --- | --- | --- |
| `.github/workflows/ci.yml` | push `main` / PR / 手动 | 运行 `npm run check`，不发版 |
| `.github/workflows/release.yml` | tag `v*` / 手动 | `check` + `zip` → 发布 GitHub Release 并同步至 Gitee Release |
| `.github/workflows/sync-gitee.yml` | push `main` / 手动 | 同步源码到 Gitee 镜像仓库 |

- **版本号真源校验**：`package.json` 与 `wxt.config.ts` 中的 `manifest.version` 必须一致；`release.yml` 会强制校验 **tag = package.json = wxt.config.ts = 产物 manifest**，任一不一致即中止发布。
- **Release 说明**：自动提取 [`CHANGELOG.md`](../CHANGELOG.md) 中对应版本章节（未归档则回退 `Unreleased`）。
- **Gitee 镜像凭据**：同步 Gitee Release 依赖仓库 Secrets 中的 `GITEE_TOKEN`（需 `repo` 权限）。缺失时流水线会标错并跳过镜像，GitHub Release 仍正常创建。

## 本地更新检查机制

扩展通过 `optional_host_permissions` 声明 `https://gitee.com/*`、`https://api.github.com/*` 与 `https://github.com/*`，默认安装零网络权限；仅在用户在设置页点击「立即检查」并授权后发起只读 GET 请求：

1. **Gitee 优先、GitHub 复核**：无论 Gitee 返回「有更新」还是「已是最新」，都会以短超时向 GitHub 复核；若权威源版本更高则采用权威源，同版本且 GitHub 提供 `digest` 时会将校验摘要并入 Gitee 下载命令。
2. **兜底与安全**：两条 API 均不可达时，通过 GitHub Releases 页面跟随 302 跳转读取最新 tag。下载命令中的 URL 始终由固定仓库路径 + 校验过的 tag 拼接，不直接采信接口返回的任意链接；不上传任何画面、音频或本地结果。

## 协作规约

开发约定见 [`AGENTS.md`](../AGENTS.md)，版本变更记录见 [`CHANGELOG.md`](../CHANGELOG.md)。
