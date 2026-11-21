/** 覆盖层样式。全部关进 Shadow DOM，页面自己的 CSS 碰不到它。
 *  视觉与扩展面板同族：深墨底 + 一个克制的靛蓝强调，朱砂只给录制中。 */

export const OVERLAY_CSS = `
:host {
  --hs-tint: #6d86d6;
  --hs-tint-press: #5a72c0;
  --hs-red: #c4565b;
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  /* 关键：默认不拦截页面点击，录制时用户仍能正常操作页面；只有活动层会命中 */
  pointer-events: none;
  font: 13px/1.5 -apple-system, "Segoe UI Variable", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: #f4f5f9;
}
* { box-sizing: border-box; }
.hs-layer, .hs-capture, .hs-hud-wrap { position: fixed; inset: 0; }

/* 框选需要拦截拖拽，采集需要盖住整页；HUD 只在胶囊本身可点 */
.hs-layer { pointer-events: auto; cursor: crosshair; user-select: none; }
.hs-capture { pointer-events: auto; }
.hs-hud-wrap { pointer-events: none; display: flex; align-items: flex-start; justify-content: center; z-index: 4; }

.hs-dim { position: absolute; inset: 0; background: rgb(0 0 0 / 30%); transition: opacity 140ms ease; }
.hs-layer.hs-selecting .hs-dim { opacity: 0; }

.hs-rect {
  position: absolute;
  display: none;
  border: 1.5px solid var(--hs-tint);
  /* 框外压暗、框内原色：用超大 box-shadow 实现，一眼看得出框住了哪块 */
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 45%), inset 0 0 0 1px rgb(255 255 255 / 85%);
  background: transparent;
  border-radius: 2px;
}
.hs-rect.on { display: block; }
.hs-size {
  position: absolute; top: -30px; left: -2px;
  background: var(--hs-tint); color: #fff;
  padding: 4px 8px; border-radius: var(--hs-sh-xs, 4px);
  font: 500 11px/1.3 ui-monospace, "SF Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgb(0 0 0 / 35%);
}
.hs-tip {
  position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
  background: rgb(30 33 41 / 86%);
  -webkit-backdrop-filter: saturate(150%) blur(18px);
  backdrop-filter: saturate(150%) blur(18px);
  color: #f4f5f9;
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 9px; padding: 8px 14px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 38%);
  white-space: nowrap; z-index: 2;
}
.hs-tip b { font-weight: 600; }

.hs-scan {
  position: absolute; left: 0; right: 0; height: 2px;
  background: linear-gradient(90deg, transparent, var(--hs-tint), transparent);
  animation: hs-scan 2.4s linear infinite;
}
@keyframes hs-scan { from { top: 0; } to { top: 100%; } }

.hs-bar {
  position: absolute; bottom: 28px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px;
  background: rgb(30 33 41 / 88%);
  -webkit-backdrop-filter: saturate(150%) blur(18px);
  backdrop-filter: saturate(150%) blur(18px);
  color: #f4f5f9;
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 10px; padding: 9px 12px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 38%);
  pointer-events: auto; white-space: nowrap;
}
.hs-text { font-weight: 600; font-variant-numeric: tabular-nums; font-size: 12.5px; }
.hs-meta { color: rgb(244 245 249 / 60%); font: 500 11px/1.4 ui-monospace, "SF Mono", Consolas, monospace; font-variant-numeric: tabular-nums; }
.hs-track { width: 104px; height: 4px; background: rgb(255 255 255 / 18%); border-radius: 999px; overflow: hidden; }
.hs-fill { height: 100%; width: 0; background: var(--hs-tint); border-radius: 999px; transition: width 180ms ease-out; }

.hs-btn {
  appearance: none; border: 1px solid rgb(255 255 255 / 12%); background: rgb(255 255 255 / 8%);
  color: #f4f5f9; border-radius: 6px; padding: 5px 11px;
  font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease;
}
.hs-btn:hover { background: rgb(255 255 255 / 16%); }
.hs-btn.solid { background: var(--hs-tint); border-color: var(--hs-tint); color: #fff; }
.hs-btn.solid:hover { background: var(--hs-tint-press); }
.hs-btn.danger { background: transparent; color: var(--hs-red); }
.hs-btn.danger:hover { background: rgb(196 86 91 / 14%); border-color: rgb(196 86 91 / 30%); }

.hs-hud {
  margin-top: 18px; display: flex; align-items: center; gap: 10px;
  background: rgb(30 33 41 / 88%);
  -webkit-backdrop-filter: saturate(150%) blur(18px);
  backdrop-filter: saturate(150%) blur(18px);
  color: #f4f5f9;
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 10px; padding: 8px 12px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 38%);
  pointer-events: auto; white-space: nowrap;
}
.hs-dot {
  width: 9px; height: 9px; border-radius: 50%; background: rgb(244 245 249 / 45%); flex: none;
}
.hs-dot.rec { background: var(--hs-red); animation: hs-pulse 1.8s ease-in-out infinite; }
.hs-dot.paused { background: rgb(244 245 249 / 35%); animation: none; }
@keyframes hs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
.hs-time { font: 500 12.5px/1.4 ui-monospace, "SF Mono", Consolas, monospace; font-variant-numeric: tabular-nums; }

/* 录制标注：默认整层不命中，开标注后才收走指针事件 */
.hs-annotate-wrap { position: fixed; inset: 0; pointer-events: auto; z-index: 3; }
/* HUD 在标注层之上，画到一半也能暂停 / 退出标注 */
.hs-annotate { position: absolute; inset: 0; display: block; cursor: crosshair; touch-action: none; }
.hs-annot-toolbar {
  position: absolute; top: 70px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 3px;
  background: rgb(30 33 41 / 90%);
  -webkit-backdrop-filter: saturate(150%) blur(18px);
  backdrop-filter: saturate(150%) blur(18px);
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 10px; padding: 5px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 38%);
  white-space: nowrap;
}
.hs-annot-toolbar button {
  appearance: none; border: 0; background: transparent; color: #f4f5f9;
  border-radius: 6px; padding: 6px 10px; font: 500 12px/1.2 inherit;
  cursor: pointer;
}
.hs-annot-toolbar button:hover { background: rgb(255 255 255 / 12%); }
.hs-annot-toolbar button.on { background: var(--hs-tint); color: #fff; }
.hs-annot-toolbar button[data-color] {
  width: 22px; height: 22px; padding: 3px; border-radius: 50%;
}
.hs-annot-toolbar button[data-color] span {
  display: block; width: 100%; height: 100%; border-radius: 50%;
  border: 1px solid rgb(255 255 255 / 55%);
}
.hs-annot-toolbar button[data-color].on { box-shadow: 0 0 0 2px var(--hs-tint); }
.hs-annot-toolbar button:last-child { background: rgb(255 255 255 / 10%); }
.hs-annot-input {
  position: fixed; border: 1px solid var(--hs-tint); border-radius: 6px;
  background: rgb(255 255 255 / 96%); color: #1c1e26;
  padding: 2px 6px; min-width: 140px; outline: none;
}

/* 点击涟漪与倒计时都不拦截页面操作 */
.hs-clicks { position: fixed; inset: 0; pointer-events: none; z-index: 4; }
.hs-click {
  position: fixed; width: 18px; height: 18px; margin: -9px 0 0 -9px;
  border: 2px solid var(--hs-tint); border-radius: 50%;
  animation: hs-click 620ms ease-out forwards;
}
@keyframes hs-click {
  from { transform: scale(0.5); opacity: 1; }
  to { transform: scale(2.6); opacity: 0; }
}
.hs-countdown {
  position: fixed; inset: 0; display: grid; place-items: center;
  pointer-events: none; z-index: 5;
}
.hs-countdown::before {
  content: ""; position: absolute; inset: 0;
  background: rgb(0 0 0 / 24%);
}
.hs-countdown {
  color: #fff; font: 600 96px/1 var(--font, inherit);
  font-variant-numeric: tabular-nums;
  text-shadow: 0 6px 24px rgb(0 0 0 / 50%);
  animation: hs-count 900ms ease-out;
}
@keyframes hs-count {
  from { transform: scale(1.5); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
.hs-hidden { display: none !important; }
@media (prefers-reduced-motion: reduce) {
  .hs-scan, .hs-dot.rec { animation: none; }
}
`;
