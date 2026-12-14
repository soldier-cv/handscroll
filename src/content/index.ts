import { MSG, onMessages, send } from "../shared/messages";
import type {
  CountdownPayload,
  HudPayload,
  PageSelectRegionPayload,
  PageStartCapturePayload,
  RegionResultPayload,
} from "../shared/messages";
import { Overlay } from "./overlay";
import { startCapture, toDocumentRect, type CaptureSession } from "./session";

declare global {
  interface Window {
    __handscrollReady?: boolean;
  }
}

/**
 * 由 background 按需注入。
 *
 * 重复注入直接复用现有实例，不叠加监听器。覆盖层常驻复用（不 destroy），
 * 否则一次采集结束后它就被销毁，下一次框选 / 采集会拿到空引用而失败。
 */
export function bootstrapInjected(): void {
  if (window.__handscrollReady) return;
  window.__handscrollReady = true;

  const overlay = new Overlay();
  let session: CaptureSession | null = null;
  let hudInterval: number | null = null;
  let accumulatedMs = 0;
  let runningSince = 0;
  let hudState: HudPayload["state"] = "running";
  let hudNote = "";
  let showClicks = false;
  let countdownHideTimer: number | null = null;

  const elapsed = (): number =>
    accumulatedMs +
    (hudState === "running" && runningSince > 0 ? performance.now() - runningSince : 0);

  const renderHud = () => {
    overlay.showHud({
      kind: "record",
      state: hudState,
      elapsedMs: Math.floor(elapsed()),
      note: hudNote,
    });
  };

  const clearHud = () => {
    if (hudInterval !== null) window.clearInterval(hudInterval);
    hudInterval = null;
    overlay.hideAll();
  };

  overlay.mount({
    onCancel: () => {
      session?.cancel();
    },
    onStop: () => void send(MSG.UI_STOP),
    onPause: () => void send(MSG.UI_PAUSE),
    onResume: () => void send(MSG.UI_RESUME),
    onDiscard: () => void send(MSG.UI_DISCARD),
  });

  // 点击高亮：只在录制期间生效，涟漪画在覆盖层里，不碰页面本身的事件
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!showClicks || overlay.isAnnotating()) return;
      if (event.button !== 0) return;
      overlay.flashClick(event.clientX, event.clientY);
    },
    true,
  );

  onMessages(["page:"], async (msg) => {
    switch (msg.type) {
      case MSG.PAGE_PING:
        return { ok: true };
      case MSG.PAGE_SELECT_REGION: {
        const payload = msg.payload as PageSelectRegionPayload;
        // 立即应答开启框选，用户确认的动作才决定坐标系。
        const keepAlive = window.setInterval(() => void send(MSG.UI_STATUS), 20000);
        void overlay.selectRegion(payload.mode).then(async (selected) => {
          window.clearInterval(keepAlive);
          const mode = selected?.mode ?? payload.mode;
          const result: RegionResultPayload = {
            requestId: payload.requestId,
            mode,
            rect: selected
              ? mode === "capture"
                ? toDocumentRect(selected.rect)
                : selected.rect
              : null,
            dpr: window.devicePixelRatio || 1,
          };
          const response = await send<RegionResultPayload, { ok: boolean; reason?: string }>(
            MSG.BG_REGION_RESULT,
            result,
          );
          if (selected && !response?.ok)
            overlay.showMessage(response?.reason ?? "框选已失效，请从工具栏重新开始");
        });
        return { ok: true };
      }
      case MSG.PAGE_START_CAPTURE: {
        const payload = msg.payload as PageStartCapturePayload;
        session = startCapture(payload, overlay);
        void session.promise.finally(() => {
          session = null;
        });
        return { started: true };
      }
      case MSG.PAGE_CANCEL: {
        session?.cancel();
        showClicks = false;
        overlay.resetAnnotations();
        overlay.showCountdown(null);
        clearHud();
        return { ok: true };
      }
      case MSG.PAGE_COUNTDOWN: {
        const payload = msg.payload as CountdownPayload;
        if (countdownHideTimer !== null) window.clearTimeout(countdownHideTimer);
        overlay.showCountdown(payload.secondsLeft);
        if (payload.secondsLeft <= 0) {
          countdownHideTimer = window.setTimeout(() => overlay.showCountdown(null), 650);
        }
        return { ok: true };
      }
      case MSG.PAGE_HUD: {
        const payload = msg.payload as HudPayload;
        hudNote = payload.note ?? hudNote;
        if (payload.state === "done" || payload.state === "error") {
          accumulatedMs = payload.elapsedMs ?? elapsed();
          hudState = payload.state;
          showClicks = false;
          overlay.resetAnnotations();
          overlay.showCountdown(null);
          clearHud();
          if (payload.state === "error" && payload.note) overlay.showMessage(payload.note);
          return { ok: true };
        }
        if (typeof payload.showClicks === "boolean") showClicks = payload.showClicks;
        if (payload.state === "paused") {
          accumulatedMs = payload.elapsedMs ?? elapsed();
          runningSince = 0;
          hudState = "paused";
        } else {
          accumulatedMs = payload.elapsedMs ?? 0;
          runningSince = performance.now();
          hudState = "running";
        }
        renderHud();
        if (hudInterval !== null) window.clearInterval(hudInterval);
        hudInterval = window.setInterval(renderHud, 500);
        return { ok: true };
      }
      default:
        return null;
    }
  });
}
