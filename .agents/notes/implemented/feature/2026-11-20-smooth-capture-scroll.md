# Agent Note: 采集滚动改为 rAF 缓动动画

Status: implemented

## Problem

长截图采集时每帧直接 `window.scrollTo(0, target)` 跳约一个视口（默认 1000px），且 `forceInstantScroll()` 强制关闭页面自带平滑滚动。用户看到的是「跳一格、抓一帧」的幻灯片效果。采集本身靠 `captureVisibleTab` 抓当前视口，滚动只是给用户看的视觉效果，因此可以在不改动采集正确性的前提下改善观感。

## Decision

`src/content/session.ts` 新增 `scrollDuration` / `easeInOutCubic` 两个纯函数和 `animateScroll(target, isCancelled?)`。主循环用 `animateScroll` 替代瞬时 `scrollTo`：按滚动距离计算时长，夹在 180–360ms，用 `requestAnimationFrame` 配 easeInOutCubic 逐帧推进；动画结束后再走原有的 `waitForScroll` 兜底、`waitForStable(settleMs)`、抓帧流程。取消采集时动画立即停止，最后由 `finally` 滚回原位再还原 `scroll-behavior`。`forceInstantScroll()` 保留，用于压住页面自身 `scroll-behavior: smooth` 与动画抢控制权。

## Alternatives considered

- **CDP `Page.captureScreenshot({captureBeyondViewport:true, clip})` 直接截文档区域** — 可以完全没有可见滚动，但要引入 `debugger` 权限、改动整个采集架构，且懒加载内容和吸顶元素的问题依然存在。
- **页面瞬移，只在覆盖层画一个假滚动进度条** — 实现最简单，但用户能看出是假动画，观感反而更差。

## Consequences

- **收益**：采集过程连续可读，不再像幻灯片；滚动与抓帧的先后关系不变，拼接正确性不受影响。
- **代价与已知上限**：每帧多约 0.3 秒，超长页面累计耗时明显增加。若用户反馈太慢，先下调 360ms 上限，不要退回瞬时跳转。

## Verification

`tests/capture-scroll.test.ts` 覆盖时长的夹取与缓动曲线的两端 / 中点。`npm run check` 全绿。
