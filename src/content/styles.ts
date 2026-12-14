/** 覆盖层样式。全部关进 Shadow DOM，页面自己的 CSS 碰不到它。
 *  与扩展面板严格同族：统一深墨面（#181b22），深色适配靛蓝（primary），
 *  朱砂（tertiary）仅给录制红点，错误色（error）仅给丢弃确认，互不混用。 */

export const OVERLAY_CSS = `
:host {
  --hs-surface: rgb(24 27 34 / 92%);
  --hs-surface-elev: rgb(34 37 46 / 94%);
  --hs-on-surface: #f4f5f9;
  --hs-on-surface-muted: rgb(244 245 249 / 64%);
  --hs-outline: rgb(255 255 255 / 14%);
  --hs-hover: rgb(255 255 255 / 12%);
  --hs-pressed: rgb(255 255 255 / 18%);
  --hs-primary: #6b84d6;
  --hs-primary-hover: #7c93de;
  --hs-tertiary: #d45b60;
  --hs-error: #f28b82;
  --hs-error-bg: rgb(242 139 130 / 16%);
  --hs-sh-xs: 4px;
  --hs-sh-sm: 8px;
  --hs-sh-md: 12px;
  --hs-ease: cubic-bezier(0.2, 0, 0, 1);

  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  /* 关键：默认不拦截页面点击，录制时用户仍能正常操作页面；只有活动层会命中 */
  pointer-events: none;
  font: 400 13px/20px -apple-system, "Segoe UI Variable", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--hs-on-surface);
  -webkit-font-smoothing: antialiased;
}
* { box-sizing: border-box; }
.hs-layer, .hs-capture, .hs-hud-wrap { position: fixed; inset: 0; }

/* 框选需要拦截拖拽，采集需要盖住整页；HUD 只在悬浮条本身可点 */
.hs-layer { pointer-events: auto; cursor: crosshair; user-select: none; }
.hs-capture { pointer-events: auto; }
.hs-hud-wrap { pointer-events: none; z-index: 4; }

.hs-dim { position: absolute; inset: 0; background: rgb(16 18 24 / 30%); transition: opacity 140ms var(--hs-ease); }
.hs-layer.hs-selecting .hs-dim { opacity: 0; }

.hs-rect {
  position: absolute;
  display: none;
  border: 1.5px solid var(--hs-primary);
  /* 框外压暗、框内原色；双层内外描边保证白底/深底/花底均清晰 */
  box-shadow: 0 0 0 9999px rgb(16 18 24 / 45%), inset 0 0 0 1px rgb(255 255 255 / 85%);
  background: transparent;
  border-radius: 2px;
}
.hs-rect.on { display: block; }
.hs-size {
  position: absolute; top: -32px; left: -2px;
  background: var(--hs-primary); color: #ffffff;
  padding: 3px 8px; border-radius: var(--hs-sh-xs);
  font: 500 11px/16px ui-monospace, "SF Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgb(0 0 0 / 35%);
}
.hs-size.hs-size-inside {
  top: 8px;
  left: 8px;
}

.hs-tip {
  position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
  background: var(--hs-surface);
  -webkit-backdrop-filter: saturate(140%) blur(16px);
  backdrop-filter: saturate(140%) blur(16px);
  color: var(--hs-on-surface);
  border: 1px solid var(--hs-outline);
  border-radius: var(--hs-sh-md); padding: 8px 16px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 38%);
  white-space: nowrap; z-index: 2;
}
.hs-tip b { font-weight: 600; }

/* 采集扫描线：纯色 + 轻光晕，无渐变 */
.hs-scan {
  position: absolute; left: 0; right: 0; height: 2px;
  background: var(--hs-primary);
  box-shadow: 0 0 10px rgb(107 132 214 / 55%);
  animation: hs-scan 2.4s linear infinite;
}
@keyframes hs-scan { from { top: 0; } to { top: 100%; } }

.hs-bar {
  position: absolute; bottom: 28px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 12px;
  background: var(--hs-surface);
  -webkit-backdrop-filter: saturate(140%) blur(16px);
  backdrop-filter: saturate(140%) blur(16px);
  color: var(--hs-on-surface);
  border: 1px solid var(--hs-outline);
  border-radius: var(--hs-sh-md); padding: 8px 12px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 40%);
  pointer-events: auto; white-space: nowrap;
}
.hs-text { font-weight: 600; font-variant-numeric: tabular-nums; font-size: 13px; }
.hs-meta {
  color: var(--hs-on-surface-muted);
  font: 500 11px/16px ui-monospace, "SF Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.hs-track { width: 104px; height: 4px; background: rgb(255 255 255 / 18%); border-radius: 999px; overflow: hidden; }
.hs-fill { display:block; height: 100%; width: 0; background: var(--hs-primary); border-radius: 999px; transition: width 180ms var(--hs-ease); }

.hs-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  border: 1px solid var(--hs-outline);
  background: rgb(255 255 255 / 7%);
  color: var(--hs-on-surface);
  border-radius: var(--hs-sh-sm);
  padding: 0 10px;
  font: 500 12px/16px inherit;
  cursor: pointer;
  transition: background 120ms var(--hs-ease), border-color 120ms var(--hs-ease), color 120ms var(--hs-ease);
}
.hs-btn svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}
.hs-btn svg .fill-sq { fill: currentColor; stroke: none; }
.hs-btn:hover { background: var(--hs-hover); }
.hs-btn:active { background: var(--hs-pressed); }
.hs-btn.solid {
  background: var(--hs-primary);
  border-color: var(--hs-primary);
  color: #ffffff;
}
.hs-btn.solid:hover { background: var(--hs-primary-hover); border-color: var(--hs-primary-hover); }
.hs-btn.stop {
  background: #f4f5f9;
  border-color: #f4f5f9;
  color: #181b22;
  font-weight: 600;
}
.hs-btn.stop:hover { background: #ffffff; border-color: #ffffff; }
.hs-btn.danger {
  background: transparent;
  border-color: transparent;
  color: var(--hs-on-surface-muted);
}
.hs-btn.danger:hover,
.hs-btn.danger.armed {
  background: var(--hs-error-bg);
  border-color: rgb(242 139 130 / 35%);
  color: var(--hs-error);
}
.hs-btn.danger.armed { font-weight: 600; }

/* 可拖拽录制悬浮条（默认顶部居中，拖后按坐标定位） */
.hs-hud {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--hs-surface);
  -webkit-backdrop-filter: saturate(140%) blur(16px);
  backdrop-filter: saturate(140%) blur(16px);
  color: var(--hs-on-surface);
  border: 1px solid var(--hs-outline);
  border-radius: var(--hs-sh-md);
  padding: 6px 10px 6px 6px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 42%);
  pointer-events: auto;
  white-space: nowrap;
  user-select: none;
}
.hs-hud.hs-dragged {
  transform: none;
}
.hs-hud-drag {
  width: 22px;
  height: 28px;
  display: grid;
  place-items: center;
  color: var(--hs-on-surface-muted);
  border-radius: var(--hs-sh-xs);
  cursor: grab;
  touch-action: none;
}
.hs-hud-drag:hover { background: var(--hs-hover); color: var(--hs-on-surface); }
.hs-hud-drag:active { cursor: grabbing; }
.hs-hud-drag svg { width: 14px; height: 14px; fill: currentColor; }

.hs-hud-sep {
  width: 1px;
  height: 18px;
  background: var(--hs-outline);
  flex: none;
}

.hs-dot {
  width: 9px; height: 9px; border-radius: 50%; background: var(--hs-on-surface-muted); flex: none;
}
/* 朱砂仅给录制进行中圆点 */
.hs-dot.rec { background: var(--hs-tertiary); animation: hs-pulse 1.8s ease-in-out infinite; }
.hs-dot.paused { background: var(--hs-on-surface-muted); animation: none; }
@keyframes hs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
.hs-time {
  font: 500 13px/16px ui-monospace, "SF Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
}

/* 录制标注：默认整层不命中，开标注后才收走指针事件 */
.hs-annotate-wrap { position: fixed; inset: 0; pointer-events: auto; z-index: 3; }
/* HUD 在标注层之上，画到一半也能暂停 / 退出标注 */
.hs-annotate { position: absolute; inset: 0; display: block; cursor: crosshair; touch-action: none; }
.hs-annot-toolbar {
  position: absolute; top: 68px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 8px;
  background: var(--hs-surface);
  -webkit-backdrop-filter: saturate(140%) blur(16px);
  backdrop-filter: saturate(140%) blur(16px);
  border: 1px solid var(--hs-outline);
  border-radius: var(--hs-sh-md); padding: 6px 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 42%);
  white-space: nowrap;
}
.hs-annot-toolbar .annot-group {
  display: inline-flex; align-items: center; gap: 2px;
  padding: 2px; background: rgb(255 255 255 / 6%);
  border-radius: var(--hs-sh-sm);
}
.hs-annot-toolbar button[data-tool] {
  appearance: none; border: 0; background: transparent; color: var(--hs-on-surface-muted);
  border-radius: 6px; height: 28px; padding: 0 9px; font: 500 12px/16px inherit;
  display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
}
.hs-annot-toolbar button[data-tool] svg {
  width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.7;
  stroke-linecap: round; stroke-linejoin: round;
}
.hs-annot-toolbar button[data-tool]:hover { background: var(--hs-hover); color: var(--hs-on-surface); }
.hs-annot-toolbar button[data-tool].on { background: var(--hs-primary); color: #ffffff; }

.hs-annot-toolbar .annot-colors {
  display: inline-flex; align-items: center; gap: 6px; padding: 0 4px;
}
.hs-annot-toolbar button[data-color] {
  appearance: none; width: 22px; height: 22px; padding: 2px;
  border: 1.5px solid transparent; border-radius: 50%; background: transparent; cursor: pointer;
}
.hs-annot-toolbar button[data-color] span {
  display: block; width: 100%; height: 100%; border-radius: 50%;
  border: 1px solid rgb(255 255 255 / 45%);
}
.hs-annot-toolbar button[data-color].on { border-color: var(--hs-primary); }

.hs-annot-toolbar .annot-ops { display: inline-flex; align-items: center; gap: 4px; }
.hs-annot-toolbar button[data-op] {
  appearance: none; border: 0; height: 28px; padding: 0 9px; border-radius: 6px;
  background: transparent; color: var(--hs-on-surface-muted); font: 500 12px/16px inherit; cursor: pointer;
}
.hs-annot-toolbar button[data-op]:hover { background: var(--hs-hover); color: var(--hs-on-surface); }
.hs-annot-toolbar button[data-op="done"] {
  background: var(--hs-primary); color: #ffffff; padding: 0 12px;
}
.hs-annot-toolbar button[data-op="done"]:hover { background: var(--hs-primary-hover); }

.hs-annot-input {
  position: fixed; border: 1.5px solid var(--hs-primary); border-radius: var(--hs-sh-xs);
  background: rgb(255 255 255 / 96%); color: #1b1d24;
  padding: 3px 7px; min-width: 140px; outline: none;
  box-shadow: 0 6px 20px rgb(0 0 0 / 32%);
}

/* 点击涟漪与倒计时都不拦截页面操作 */
.hs-clicks { position: fixed; inset: 0; pointer-events: none; z-index: 4; }
.hs-click {
  position: fixed; width: 18px; height: 18px; margin: -9px 0 0 -9px;
  border: 2px solid var(--hs-primary); border-radius: 50%;
  animation: hs-click 620ms ease-out forwards;
}
@keyframes hs-click {
  from { transform: scale(0.5); opacity: 1; }
  to { transform: scale(2.6); opacity: 0; }
}

/* 倒计时：居中圆形墨面徽章，避免整屏黑闪 */
.hs-countdown {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 112px;
  height: 112px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--hs-surface);
  -webkit-backdrop-filter: saturate(140%) blur(16px);
  backdrop-filter: saturate(140%) blur(16px);
  border: 1px solid var(--hs-outline);
  box-shadow: 0 12px 36px rgb(0 0 0 / 45%);
  pointer-events: none;
  z-index: 5;
  color: var(--hs-on-surface);
  font: 600 44px/1 -apple-system, "Segoe UI Variable", "Segoe UI", "PingFang SC", sans-serif;
  font-variant-numeric: tabular-nums;
  animation: hs-count 700ms var(--hs-ease);
}
@keyframes hs-count {
  from { transform: translate(-50%, -50%) scale(1.22); opacity: 0; }
  to { transform: translate(-50%, -50%) scale(1); opacity: 1; }
}

[hidden], .hs-hidden { display: none !important; }
.hs-layer:focus { outline: none; }
button:focus-visible { outline: 2px solid var(--hs-on-surface); outline-offset: 2px; }
.hs-tip, .hs-choices, .hs-hud, .hs-bar, .hs-annot-toolbar {
  width: max-content; max-width: calc(100vw - 16px); white-space: normal;
  flex-wrap: wrap; max-height: calc(100vh - 32px); overflow: auto;
}
.hs-tip { text-align: center; overflow-wrap: anywhere; }
.hs-tip button { display: flex; margin: 8px auto 0; }
.hs-hud-sep { margin: 0; }
.hs-meta { overflow-wrap:anywhere; }
.hs-btn { height:32px; font:inherit; white-space:nowrap; flex:none; }
.hs-choices {
  position: fixed; z-index:3; cursor:default; background:var(--hs-surface-elev);
  color:var(--hs-on-surface); border:1px solid var(--hs-outline);
  box-shadow:0 8px 24px rgb(0 0 0 / 38%); padding:10px 12px; text-align:center;
  border-radius:var(--hs-sh-md); font-size:12px;
}
.hs-options {display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-bottom:8px}
.hs-options .solid {background:var(--hs-primary-hover); color:var(--hs-surface); font-weight:600}
.hs-rect .hs-size {background:var(--hs-surface);pointer-events:none}
.hs-confirm .hs-rect {cursor:move;}
.hs-confirm [data-corner] {
  position:absolute; width:12px; height:12px; background:var(--hs-primary);
  border:2px solid var(--hs-on-surface); border-radius:var(--hs-sh-xs); cursor:nwse-resize;
}
[data-corner^="n"] {top:-6px}
[data-corner^="s"] {bottom:-6px}
[data-corner$="e"] {right:-6px}
[data-corner$="w"] {left:-6px}
.hs-confirm [data-corner="ne"],.hs-confirm [data-corner="sw"] {cursor:nesw-resize;}
@media(max-width:720px){
  .hs-hud,.hs-bar,.hs-annot-toolbar { gap:6px;justify-content:center }
  .hs-hud-sep {display:none}
  .hs-hud .hs-meta {flex:1; min-width:110px}
  .hs-hud .hs-btn {padding:0 7px}
  .hs-annot-toolbar {top:auto;bottom:12px}
  .hs-annot-toolbar .annot-group {flex-wrap:wrap}
}
@media (prefers-reduced-motion: reduce) {
  .hs-scan, .hs-dot.rec, .hs-countdown { animation: none; }
}
`;
