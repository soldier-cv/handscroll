import { MSG, isErrorReply, send } from "../shared/messages";
import type {
  CaptureDonePayload,
  CaptureProgressPayload,
  PageStartCapturePayload,
} from "../shared/messages";
import type { FrameMeta, Rect } from "../shared/types";
import { buildScrollPlan, captureRegion, clamp } from "../capture/geometry";
import { Overlay } from "./overlay";

export interface PageMeasure {
  docHeight: number;
  viewportHeight: number;
  viewportWidth: number;
  dpr: number;
}

export function measure(): PageMeasure {
  const doc = document.documentElement;
  const body = document.body;
  return {
    docHeight: Math.max(doc?.scrollHeight ?? 0, body?.scrollHeight ?? 0, window.innerHeight),
    viewportHeight: window.innerHeight,
    viewportWidth: window.innerWidth,
    dpr: window.devicePixelRatio || 1,
  };
}

/**
 * 有些页面写了 `html { scroll-behavior: smooth }`，`window.scrollTo` 会变成慢动画。
 * 而 waitForStable 只看图片与布局高度，动画期间这两样都「稳定」，于是每帧都在
 * 几乎同一个位置抓 —— 用户看到的就是「框完之后页面不滚，结果只有一屏」。
 * 采集期间临时把 scroll-behavior 压成 auto（含 !important 的页面样式也能压住），
 * 结束时按原值原优先级还原。
 */
export function forceInstantScroll(): () => void {
  const targets = Array.from(
    new Set([document.documentElement, document.body].filter(Boolean)),
  ) as HTMLElement[];
  const saved = targets.map((el) => ({
    el,
    value: el.style.getPropertyValue("scroll-behavior"),
    priority: el.style.getPropertyPriority("scroll-behavior"),
  }));
  for (const { el } of saved) el.style.setProperty("scroll-behavior", "auto", "important");
  return () => {
    for (const { el, value, priority } of saved) {
      if (value) el.style.setProperty("scroll-behavior", value, priority);
      else el.style.removeProperty("scroll-behavior");
    }
  };
}

/** 等滚动真的落到目标位置；到不了（页面到底/到顶）时连续两帧不动就放行。 */
export async function waitForScroll(target: number, maxMs = 600): Promise<void> {
  const start = performance.now();
  let last = Number.NaN;
  let still = 0;
  while (performance.now() - start < maxMs) {
    const y = window.scrollY;
    if (Math.abs(y - target) <= 1) return;
    still = Math.abs(y - last) < 0.5 ? still + 1 : 0;
    if (still >= 2) return;
    last = y;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** 缓动参数抽成纯函数，便于单测；时长按距离线性增长并夹在 180–360ms。 */
export function scrollDuration(distance: number): number {
  return clamp(Math.abs(distance) * 0.35, 180, 360);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * 用 rAF 把页面平滑滚到目标位置。采集本身靠 captureVisibleTab 抓视口，
 * 滚动只是给用户看的视觉效果，所以动画期间不抓帧，结束后再走原有稳定等待。
 */
export function animateScroll(target: number, isCancelled?: () => boolean, x = 0): Promise<void> {
  const from = window.scrollY;
  if (Math.abs(target - from) < 1) {
    if (window.scrollX !== x) window.scrollTo(x, from);
    return Promise.resolve();
  }
  const duration = scrollDuration(target - from);
  const started = performance.now();
  return new Promise((resolve) => {
    const step = (now: number) => {
      if (isCancelled?.()) {
        resolve();
        return;
      }
      const t = clamp((now - started) / duration, 0, 1);
      window.scrollTo(x, from + (target - from) * easeInOutCubic(t));
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

/** 自适应等待：没有待加载图片 + 连续两帧布局高度不变，最多等 maxMs。 */
export async function waitForStable(maxMs: number): Promise<void> {
  const start = performance.now();
  let lastHeight = -1;
  let stable = 0;
  while (performance.now() - start < maxMs) {
    const pending = Array.from(document.images ?? []).some((image) => !image.complete);
    const height = Math.max(
      document.documentElement?.scrollHeight ?? 0,
      document.body?.scrollHeight ?? 0,
    );
    if (!pending && height === lastHeight) stable += 1;
    else stable = 0;
    lastHeight = height;
    if (stable >= 2) return;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** 采集期间隐藏吸顶 / 固定元素，返回还原函数。只改 visibility，不动布局。 */
export function hideSticky(): () => void {
  const changed: Array<{ el: HTMLElement; value: string }> = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
    if (el.closest("#handscroll-overlay-host")) continue;
    const style = window.getComputedStyle(el);
    if (style.position === "fixed" || style.position === "sticky") {
      changed.push({ el, value: el.style.visibility });
      el.style.visibility = "hidden";
    }
  }
  return () => {
    for (const { el, value } of changed) el.style.visibility = value;
  };
}

/** 视口矩形 → 文档矩形（框选时页面没有被滚动）。 */
export function toDocumentRect(rect: Rect): Rect {
  return {
    ...rect,
    y: Math.round(rect.y + window.scrollY),
    x: Math.round(rect.x + window.scrollX),
  };
}

export interface CaptureSession {
  cancel: () => void;
  promise: Promise<void>;
}

/**
 * 长截图主循环：程序自己滚，用户只看到进度。
 * 每帧先藏掉覆盖层、等两帧绘制，再让 background 调 captureVisibleTab。
 */
export function startCapture(payload: PageStartCapturePayload, overlay: Overlay): CaptureSession {
  let cancelled = false;
  const session: CaptureSession = {
    cancel: () => {
      cancelled = true;
    },
    promise: Promise.resolve(),
  };

  session.promise = (async () => {
    const initialScrollX = window.scrollX;
    const initialScrollY = window.scrollY;
    const m = measure();
    // 保持框选时的横向滚动位置，帧内裁切把文档 x 换回视口 x。
    const scrollX = payload.rect ? initialScrollX : 0;
    const crop = payload.rect
      ? captureRegion(payload.rect, m.docHeight, m.viewportWidth, scrollX)
      : null;
    const startY = crop?.y ?? 0;
    let failedFrames = 0;
    const plan = buildScrollPlan({
      docHeight: m.docHeight,
      viewportHeight: m.viewportHeight,
      overlapPx: payload.overlapPx,
      startY,
    });
    const frames: FrameMeta[] = [];
    const restoreSticky = payload.sticky === "hide" ? hideSticky() : () => {};
    const restoreScroll = forceInstantScroll();
    const blockKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelled = true;
        return;
      }
      // 采集期间不让键盘滚页面或触发网页快捷键
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", blockKeys, true);

    const progress: CaptureProgressPayload = {
      done: 0,
      total: plan.positions.length,
      width: Math.round((crop?.width ?? m.viewportWidth) * m.dpr),
      height: Math.round((crop?.height ?? m.docHeight) * m.dpr),
    };
    const report = async () => {
      overlay.showCapture(progress);
      await send(MSG.BG_CAPTURE_PROGRESS, { ...progress, itemId: payload.itemId });
    };
    try {
      await report();
      for (let i = 0; i < plan.positions.length; i += 1) {
        if (cancelled) break;
        const target = plan.positions[i]!;
        await animateScroll(target, () => cancelled, scrollX);
        if (cancelled) break;
        await waitForScroll(target);
        await waitForStable(payload.settleMs);
        if (cancelled) break;

        const docY = window.scrollY;
        const meta: FrameMeta = {
          docY,
          viewportHeight: m.viewportHeight,
          width: Math.round(m.viewportWidth * m.dpr),
          height: Math.round(m.viewportHeight * m.dpr),
          dpr: m.dpr,
        };
        overlay.hideForCapture();
        await overlay.nextPaint(2);
        if (cancelled) break;
        const reply = await send<FrameMeta & { itemId: string }, { ok: boolean }>(
          MSG.BG_GRAB_FRAME,
          { ...meta, itemId: payload.itemId },
        );
        overlay.restoreVisibility();
        progress.done = i + 1;
        if (!cancelled) await report();
        if (isErrorReply(reply) || !reply || !reply.ok) {
          failedFrames++;
          continue;
        }
        frames.push(meta);
      }

      const done: CaptureDonePayload = {
        itemId: payload.itemId,
        frames,
        gaps: [],
        cancelled,
        failedFrames,
        overflow: payload.overflow,
        title: payload.title,
        region: crop,
      };
      await send(MSG.BG_CAPTURE_DONE, done);
    } finally {
      window.removeEventListener("keydown", blockKeys, true);
      restoreSticky();
      window.scrollTo(initialScrollX, initialScrollY);
      // 先滚回原位再还原 scroll-behavior，避免还原时触发一次平滑滚动
      restoreScroll();
      // 覆盖层常驻复用：只隐藏，不销毁，否则下一次框选 / 采集会拿到失效实例
      overlay.restoreVisibility();
      overlay.hideAll();
    }
  })();

  return session;
}
