import { clamp, normalizeRect } from "../capture/geometry";
import type { Rect } from "../shared/types";
import type { PageSelectRegionPayload } from "../shared/messages";

type Action = PageSelectRegionPayload["mode"];
export interface Selection {
  mode: Action;
  rect: Rect;
}
type Point = { x: number; y: number };
const minSize = 24;
const bounds = () => ({ width: window.innerWidth, height: window.innerHeight });

export function nudge(
  rect: Rect,
  key: string,
  step: number,
  resize: boolean,
  limit: { width: number; height: number },
): Rect {
  const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
  const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
  if (resize)
    return {
      ...rect,
      width: clamp(rect.width + dx, minSize, limit.width - rect.x),
      height: clamp(rect.height + dy, minSize, limit.height - rect.y),
    };
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, limit.width - rect.width),
    y: clamp(rect.y + dy, 0, limit.height - rect.height),
  };
}

/** 一次框选只有一个完成出口。取消、重入、页面离开都会释放同一批监听。 */
export class RegionPicker {
  private cancelCurrent: (() => void) | null = null;
  private last?: { rect: Rect; view: string };
  cancel(): void {
    this.cancelCurrent?.();
  }

  select(layer: HTMLElement, mode: Action, onClose: () => void): Promise<Selection | null> {
    const part = (name: string) => layer.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    const box = part("rect"),
      size = part("size"),
      actions = part("choices"),
      tip = part("tip"),
      hint = part("hint"),
      reuse = part("reuse");
    const previous = document.activeElement;
    const view = () =>
      JSON.stringify([location.href, scrollX, scrollY, innerWidth, innerHeight, devicePixelRatio]);
    const controller = new AbortController();
    const { signal } = controller;
    const defaultButton = part(mode);
    for (const action of ["capture", "record"])
      part(action).classList.toggle("solid", action === mode);
    const buttons = Array.from(actions.querySelectorAll("button"));
    const focus = (element: HTMLElement) => element.focus({ preventScroll: true });
    let current: Rect | null = null;
    let drag: { pointerId: number; origin: Point; move: Rect | null } | null = null;
    const reset = (message = "拖动框选，或按 Enter 创建选区。Esc 取消") => {
      current = null;
      drag = null;
      actions.hidden = true;
      tip.hidden = false;
      hint.textContent = message;
      reuse.hidden = !this.last || this.last.view !== view();
      layer.classList.remove("hs-selecting", "hs-confirm");
      box.classList.remove("on");
      focus(layer);
    };
    const paint = (rect: Rect, ready: boolean) => {
      const { x, y, width, height } = rect;
      current = rect;
      layer.classList.add("hs-selecting");
      layer.classList.toggle("hs-confirm", ready);
      box.classList.add("on");
      actions.hidden = !ready;
      tip.hidden = true;
      Object.assign(box.style, {
        left: x + "px",
        top: y + "px",
        width: width + "px",
        height: height + "px",
      });
      size.textContent = `${width} × ${height} · DPR ${devicePixelRatio || 1}`;
      size.classList.toggle("hs-size-inside", y < 36);
      size.style.left = clamp(x, 4, Math.max(4, innerWidth - size.offsetWidth - 6)) - x + "px";
      if (!ready) return;
      const h = actions.offsetHeight;
      const below = y + height + 12;
      const top =
        below + h + 8 <= innerHeight ? below : y - h - 42 >= 8 ? y - h - 42 : innerHeight - h - 8;
      actions.style.left =
        clamp(
          x + (width - actions.offsetWidth) / 2,
          8,
          Math.max(8, innerWidth - actions.offsetWidth - 8),
        ) + "px";
      actions.style.top = Math.max(8, top) + "px";
    };
    const confirm = (rect: Rect) => {
      paint(rect, true);
      focus(defaultButton);
    };
    const point = (e: PointerEvent) => ({ x: Math.round(e.clientX), y: Math.round(e.clientY) });
    const update = (e: PointerEvent, done: boolean) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const { origin, move } = drag;
      if (done) drag = null;
      const p = point(e);
      const rect = move
        ? {
            ...move,
            x: clamp(move.x + p.x - origin.x, 0, innerWidth - move.width),
            y: clamp(move.y + p.y - origin.y, 0, innerHeight - move.height),
          }
        : normalizeRect(origin, p, bounds(), done ? minSize : 0);
      if (!rect) {
        reset("选区至少 24 × 24 像素，请重新拖动。Esc 取消");
        return;
      }
      if (done) confirm(rect);
      else paint(rect, false);
    };
    return new Promise((resolve) => {
      const finish = (selected: Selection | null) => {
        if (signal.aborted) return;
        controller.abort();
        this.cancelCurrent = null;
        if (selected) this.last = { rect: selected.rect, view: view() };
        onClose();
        if (previous instanceof HTMLElement && previous.isConnected) focus(previous);
        resolve(selected);
      };
      const cancel = () => finish(null);
      this.cancelCurrent = cancel;
      layer.addEventListener(
        "pointerdown",
        (e) => {
          if (e.button !== 0 || drag) return;
          const target = e.target as HTMLElement;
          if (target.closest(".hs-choices,button")) return;
          e.preventDefault();
          const corner = target.dataset.corner;
          const origin =
            current && corner
              ? {
                  x: current.x + (corner.includes("w") ? current.width : 0),
                  y: current.y + (corner.includes("n") ? current.height : 0),
                }
              : point(e);
          drag = {
            origin,
            pointerId: e.pointerId,
            move: !corner && box.contains(target) ? current : null,
          };
          layer.setPointerCapture(e.pointerId);
          update(e, false);
        },
        { signal },
      );
      layer.addEventListener("pointermove", (e) => update(e, false), { signal });
      layer.addEventListener("pointerup", (e) => update(e, true), { signal });
      layer.addEventListener("pointercancel", () => reset(), { signal });
      layer.addEventListener(
        "click",
        (e) => {
          const button = (e.target as HTMLElement).closest("button");
          if (!button) return;
          e.stopPropagation();
          if (button === reuse && this.last && this.last.view === view()) confirm(this.last.rect);
          else if (button === part("reselect")) reset();
          else if (button === part("exit")) cancel();
          else if (current && !drag && (button === part("capture") || button === part("record")))
            finish({ rect: current, mode: button === part("record") ? "record" : "capture" });
        },
        { signal },
      );
      layer.addEventListener(
        "contextmenu",
        (e) => {
          e.preventDefault();
          cancel();
        },
        { signal },
      );
      window.addEventListener("pagehide", cancel, { signal });
      window.addEventListener("resize", () => reset("视口已变化，请重新框选。Esc 取消"), {
        signal,
      });
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.ctrlKey || e.metaKey) return;
          e.stopImmediatePropagation();
          const target = e.composedPath()[0];
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
            return;
          }
          if (drag) {
            e.preventDefault();
            return;
          }
          if (e.key === "Tab") {
            e.preventDefault();
            const group = current ? buttons : reuse.hidden ? [layer] : [layer, reuse];
            const index = group.indexOf(target as HTMLElement);
            focus(group[(index + (e.shiftKey ? -1 : 1) + group.length) % group.length]!);
            return;
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (e.repeat) return;
            if (target instanceof HTMLButtonElement && layer.contains(target)) target.click();
            else if (!current && innerWidth >= minSize && innerHeight >= minSize) {
              const width = Math.max(minSize, Math.round(innerWidth / 2)),
                height = Math.max(minSize, Math.round(innerHeight / 2));
              confirm({
                x: Math.floor((innerWidth - width) / 2),
                y: Math.floor((innerHeight - height) / 2),
                width,
                height,
              });
            }
            return;
          }
          if (e.key.startsWith("Arrow") || ["PageDown", "PageUp", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            if (current && e.key.startsWith("Arrow"))
              paint(nudge(current, e.key, e.shiftKey ? 10 : 1, e.altKey, bounds()), true);
          }
        },
        { capture: true, signal },
      );
      reset();
    });
  }
}
