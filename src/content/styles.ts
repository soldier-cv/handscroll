/** 覆盖层样式。全部关进 Shadow DOM，页面自己的 CSS 碰不到它。 */

export const OVERLAY_CSS = `
:host {
  --paper-0: #EDE6D6;
  --paper-1: #E4DCC9;
  --paper-2: #D9CFB8;
  --line: #C9C0AA;
  --ink: #221F18;
  --ink-2: #4E4738;
  --ink-3: #665F4F;
  --ink-0: #17150F;
  --on-ink: #EDE6D6;
  --seal: #B0432E;
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  font: 12px/1.5 -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--on-ink);
}
* { box-sizing: border-box; }
.hs-layer, .hs-capture, .hs-hud-wrap { position: fixed; inset: 0; }
.hs-layer, .hs-capture, .hs-hud-wrap { pointer-events: auto; }
.hs-dim { position: absolute; inset: 0; background: rgba(23, 21, 15, .28); }
.hs-rect {
  position: absolute; display: none;
  border: 1.5px solid var(--ink);
  outline: 1px solid var(--paper-0);
  outline-offset: -2px;
  background: transparent;
}
.hs-rect.on { display: block; }
.hs-size {
  position: absolute; top: -26px; left: -1px;
  background: var(--ink); color: var(--paper-0);
  padding: 3px 7px; border-radius: 4px;
  font: 500 11px/1.4 ui-monospace, "SFMono-Regular", Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.hs-tip {
  position: absolute; top: 16px; left: 50%; transform: translateX(-50%);
  background: var(--ink-0); color: var(--on-ink);
  border: 1px solid rgba(237, 230, 214, .14);
  border-radius: 999px; padding: 6px 14px;
  box-shadow: 0 10px 30px -10px rgba(0, 0, 0, .75);
  white-space: nowrap;
}
.hs-tip b { font-weight: 600; }
.hs-capture-shade { position: absolute; inset: 0; background: rgba(23, 21, 15, .10); }
.hs-scan {
  position: absolute; left: 0; right: 0; height: 1px;
  background: rgba(237, 230, 214, .55);
  animation: hs-scan 2.4s linear infinite;
}
@keyframes hs-scan { from { top: 0; } to { top: 100%; } }
.hs-bar {
  position: absolute; bottom: 28px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 12px;
  background: var(--ink-0); color: var(--on-ink);
  border: 1px solid rgba(237, 230, 214, .14);
  border-radius: 10px; padding: 9px 12px;
  box-shadow: 0 10px 30px -10px rgba(0, 0, 0, .75);
  pointer-events: auto; white-space: nowrap;
}
.hs-text { font-weight: 600; font-variant-numeric: tabular-nums; }
.hs-meta { color: #B9B2A2; font: 500 11px/1.4 ui-monospace, Consolas, monospace; font-variant-numeric: tabular-nums; }
.hs-track { width: 96px; height: 4px; background: rgba(237, 230, 214, .18); border-radius: 999px; overflow: hidden; }
.hs-fill { height: 100%; width: 0; background: var(--paper-0); transition: width 180ms ease-out; }
.hs-btn {
  appearance: none; border: 1px solid rgba(237, 230, 214, .28); background: transparent;
  color: var(--on-ink); border-radius: 6px; padding: 4px 9px; font: inherit; cursor: pointer;
}
.hs-btn:hover { border-color: var(--paper-0); }
.hs-btn.solid { background: var(--ink); border-color: var(--ink); color: var(--paper-0); }
.hs-btn.danger { border-color: var(--seal); color: #E7A99B; }
.hs-hud-wrap { display: flex; align-items: flex-start; justify-content: center; }
.hs-hud {
  margin-top: 20px; display: flex; align-items: center; gap: 12px;
  background: rgba(23, 21, 15, .96); color: var(--on-ink);
  border: 1px solid rgba(237, 230, 214, .14);
  border-radius: 999px; padding: 8px 12px;
  box-shadow: 0 10px 30px -10px rgba(0, 0, 0, .75);
  pointer-events: auto; white-space: nowrap;
}
.hs-dot {
  width: 8px; height: 8px; border-radius: 50%; background: var(--paper-0); flex: none;
}
.hs-dot.rec { background: var(--seal); animation: hs-pulse 1.8s ease-in-out infinite; }
.hs-dot.paused { background: var(--ink-3); animation: none; }
@keyframes hs-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
.hs-time { font: 600 12px/1.4 ui-monospace, Consolas, monospace; font-variant-numeric: tabular-nums; }
.hs-hidden { display: none !important; }
@media (prefers-reduced-motion: reduce) {
  .hs-scan, .hs-dot.rec { animation: none; }
}
`;
