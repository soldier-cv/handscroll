import type { CaptureProgressPayload, HudPayload } from "../shared/messages";
import type { Rect } from "../shared/types";
import { AnnotationLayer } from "./annotate";
import { OVERLAY_CSS } from "./styles";

export interface OverlayHandlers {
  onCancel: () => void;
  onStop: () => void;
  onPause: () => void;
  onResume: () => void;
  onDiscard: () => void;
}

type ActiveLayer = "layer" | "capture" | "hud" | "none";

const HUD_ICONS = {
  grip: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.5" cy="4" r="1.1"/><circle cx="10.5" cy="4" r="1.1"/><circle cx="5.5" cy="8" r="1.1"/><circle cx="10.5" cy="8" r="1.1"/><circle cx="5.5" cy="12" r="1.1"/><circle cx="10.5" cy="12" r="1.1"/></svg>',
  annotate:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-1L19 8l-3-3L5 16zM14 6l3 3"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 6 10 6-10 6Z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="fill-sq" x="6" y="6" width="12" height="12" rx="2"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>',
} as const;

/** 页内覆盖层。Shadow DOM 隔离，常驻复用（不销毁），结束时只隐藏。 */
export class Overlay {
  private host: HTMLDivElement | null = null;
  private root: ShadowRoot | null = null;
  private handlers: OverlayHandlers | null = null;
  private hiddenForCapture = false;
  private active: ActiveLayer = "none";
  private annotate: AnnotationLayer | null = null;
  private discardArmed = false;
  private discardTimer: number | null = null;

  mount(handlers: OverlayHandlers): void {
    if (this.host) return;
    this.handlers = handlers;
    const host = document.createElement("div");
    host.id = "handscroll-overlay-host";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${OVERLAY_CSS}</style>
      <div class="hs-layer hs-hidden" data-part="layer">
        <div class="hs-dim"></div>
        <div class="hs-rect" data-part="rect"><span class="hs-size" data-part="size"></span></div>
        <div class="hs-tip">拖动框选要截 / 录的区域，按 <b>Esc</b> 取消</div>
      </div>
      <div class="hs-capture hs-hidden" data-part="capture">
        <div class="hs-scan"></div>
        <div class="hs-bar">
          <span class="hs-text" data-part="captureText">采集 0 / 0</span>
          <span class="hs-track"><span class="hs-fill" data-part="captureFill"></span></span>
          <span class="hs-meta" data-part="captureMeta"></span>
          <span class="hs-meta" data-part="captureNote"></span>
          <button class="hs-btn" data-act="cancel">取消</button>
        </div>
      </div>
      <div class="hs-hud-wrap hs-hidden" data-part="hud">
        <div class="hs-hud" data-part="hudBar">
          <span class="hs-hud-drag" data-part="hudDrag" title="拖动调整位置">${HUD_ICONS.grip}</span>
          <span class="hs-dot" data-part="hudDot"></span>
          <span class="hs-time" data-part="hudTime">00:00</span>
          <span class="hs-meta" data-part="hudMeta"></span>
          <span class="hs-hud-sep"></span>
          <button class="hs-btn" data-part="hudAnnotate" data-act="annotate">${HUD_ICONS.annotate}<span>标注</span></button>
          <button class="hs-btn" data-part="hudPause" data-act="pause">${HUD_ICONS.pause}<span>暂停</span></button>
          <button class="hs-btn stop" data-act="stop">${HUD_ICONS.stop}<span>停止</span></button>
          <span class="hs-hud-sep"></span>
          <button class="hs-btn danger" data-part="hudDiscard" data-act="discard" title="丢弃录制">${HUD_ICONS.trash}<span>丢弃</span></button>
        </div>
      </div>`;
    this.host = host;
    this.root = root;
    (document.documentElement ?? document.body).append(host);

    this.bindHudDrag();

    this.annotate = new AnnotationLayer(root, (on) => {
      const button = this.part<HTMLButtonElement>("hudAnnotate");
      button.innerHTML = `${HUD_ICONS.annotate}<span>${on ? "退出标注" : "标注"}</span>`;
      button.classList.toggle("solid", on);
    });

    root.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>("[data-act]");
      const action = target?.dataset.act;
      if (!action || !this.handlers) return;
      event.stopPropagation();
      switch (action) {
        case "cancel":
          this.handlers.onCancel();
          break;
        case "discard":
          this.handleDiscardClick();
          break;
        case "stop":
          this.disarmDiscard();
          this.handlers.onStop();
          break;
        case "pause":
          this.handlers.onPause();
          break;
        case "resume":
          this.handlers.onResume();
          break;
        case "annotate":
          this.annotate?.setActive(!this.annotate.isActive());
          break;
        default:
          break;
      }
    });
    // 采集 / 框选期间拦下滚轮，别把页面滚走；录制（HUD）期间必须放行，
    // 用户要能正常滚动页面。host 默认 pointer-events:none，只有活动层会命中。
    root.addEventListener(
      "wheel",
      (event) => {
        if (this.active === "capture" || this.active === "layer") event.preventDefault();
      },
      { passive: false },
    );
  }

  private bindHudDrag(): void {
    const bar = this.part("hudBar");
    const grip = this.part("hudDrag");
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const rect = bar.getBoundingClientRect();
      bar.classList.add("hs-dragged");
      bar.style.left = `${rect.left}px`;
      bar.style.top = `${rect.top}px`;
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;
      dragging = true;
      grip.setPointerCapture(event.pointerId);
    });

    grip.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      const rect = bar.getBoundingClientRect();
      const maxX = Math.max(8, window.innerWidth - rect.width - 8);
      const maxY = Math.max(8, window.innerHeight - rect.height - 8);
      const x = Math.max(8, Math.min(maxX, event.clientX - offsetX));
      const y = Math.max(8, Math.min(maxY, event.clientY - offsetY));
      bar.style.left = `${Math.round(x)}px`;
      bar.style.top = `${Math.round(y)}px`;
    });

    const endDrag = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        grip.releasePointerCapture(event.pointerId);
      } catch {
        // 指针可能已经释放
      }
    };
    grip.addEventListener("pointerup", endDrag);
    grip.addEventListener("pointercancel", endDrag);
  }

  private disarmDiscard(): void {
    this.discardArmed = false;
    if (this.discardTimer !== null) window.clearTimeout(this.discardTimer);
    this.discardTimer = null;
    if (!this.root) return;
    const button = this.part<HTMLButtonElement>("hudDiscard");
    button.innerHTML = `${HUD_ICONS.trash}<span>丢弃</span>`;
    button.classList.remove("armed");
  }

  private handleDiscardClick(): void {
    if (!this.discardArmed) {
      this.discardArmed = true;
      const button = this.part<HTMLButtonElement>("hudDiscard");
      button.textContent = "确认丢弃";
      button.classList.add("armed");
      this.discardTimer = window.setTimeout(() => this.disarmDiscard(), 3000);
      return;
    }
    this.disarmDiscard();
    this.handlers?.onDiscard();
  }

  private part<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.root!.querySelector<T>(`[data-part="${name}"]`)!;
  }

  private showOnly(which: ActiveLayer): void {
    this.active = which;
    for (const name of ["layer", "capture", "hud"] as const) {
      this.part(name).classList.toggle("hs-hidden", name !== which);
    }
    if (which !== "hud") this.disarmDiscard();
  }

  hideAll(): void {
    this.showOnly("none");
  }

  /** captureVisibleTab 会把屏幕上的一切拍进去，抓帧前必须先藏起来。 */
  hideForCapture(): void {
    if (!this.host) return;
    this.hiddenForCapture = true;
    this.host.style.visibility = "hidden";
  }

  restoreVisibility(): void {
    if (!this.host) return;
    this.hiddenForCapture = false;
    this.host.style.visibility = "";
  }

  get isHiddenForCapture(): boolean {
    return this.hiddenForCapture;
  }

  /** 等待浏览器真的把覆盖层藏掉（两帧），再让 background 抓屏。 */
  async nextPaint(frames = 2): Promise<void> {
    for (let i = 0; i < frames; i += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }

  /** 框选：返回视口坐标的矩形；Esc / 右键取消返回 null。 */
  selectRegion(): Promise<Rect | null> {
    this.restoreVisibility();
    this.showOnly("layer");
    const layer = this.part("layer");
    const box = this.part("rect");
    const label = this.part("size");

    return new Promise((resolve) => {
      let start: { x: number; y: number } | null = null;
      let current: Rect | null = null;

      const cleanup = () => {
        layer.removeEventListener("pointerdown", onDown);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("keydown", onKey, true);
        layer.removeEventListener("contextmenu", onContext);
        layer.classList.remove("hs-selecting");
        box.classList.remove("on");
        label.classList.remove("hs-size-inside");
        this.hideAll();
      };
      const finish = (value: Rect | null) => {
        cleanup();
        resolve(value);
      };
      const onDown = (event: PointerEvent) => {
        if (event.button !== 0) return;
        event.preventDefault();
        start = { x: event.clientX, y: event.clientY };
        current = null;
        layer.classList.add("hs-selecting");
        box.classList.add("on");
        box.style.left = `${start.x}px`;
        box.style.top = `${start.y}px`;
        box.style.width = "0px";
        box.style.height = "0px";
        label.classList.toggle("hs-size-inside", start.y < 36);
        label.textContent = `0 × 0 · DPR${window.devicePixelRatio || 1}`;
      };
      const onMove = (event: PointerEvent) => {
        if (!start) return;
        event.preventDefault();
        const x = Math.max(0, Math.min(event.clientX, window.innerWidth));
        const y = Math.max(0, Math.min(event.clientY, window.innerHeight));
        current = {
          x: Math.round(Math.min(start.x, x)),
          y: Math.round(Math.min(start.y, y)),
          width: Math.round(Math.abs(x - start.x)),
          height: Math.round(Math.abs(y - start.y)),
        };
        box.style.left = `${current.x}px`;
        box.style.top = `${current.y}px`;
        box.style.width = `${current.width}px`;
        box.style.height = `${current.height}px`;
        label.classList.toggle("hs-size-inside", current.y < 36);
        label.textContent = `${current.width} × ${current.height} · DPR${window.devicePixelRatio || 1}`;
      };
      const onUp = () => {
        if (!start || !current) {
          finish(null);
          return;
        }
        finish(current.width >= 24 && current.height >= 24 ? current : null);
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          finish(null);
        }
      };
      const onContext = (event: Event) => {
        event.preventDefault();
        finish(null);
      };

      layer.addEventListener("pointerdown", onDown);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("keydown", onKey, true);
      layer.addEventListener("contextmenu", onContext);
    });
  }

  showCapture(progress: CaptureProgressPayload, note = "请保持这个标签页在前台"): void {
    this.restoreVisibility();
    this.showOnly("capture");
    this.part("captureText").textContent = `采集 ${progress.done} / ${progress.total}`;
    this.part("captureFill").style.width =
      `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`;
    this.part("captureMeta").textContent = `${progress.width} × ${progress.height}`;
    this.part("captureNote").textContent = note;
  }

  showHud(payload: HudPayload): void {
    this.restoreVisibility();
    this.showOnly("hud");
    const dot = this.part("hudDot");
    dot.classList.toggle("rec", payload.kind === "record" && payload.state === "running");
    dot.classList.toggle("paused", payload.state === "paused");
    const time = this.part("hudTime");
    const minutes = Math.floor((payload.elapsedMs ?? 0) / 60_000);
    const seconds = Math.floor(((payload.elapsedMs ?? 0) % 60_000) / 1000);
    time.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    this.part("hudMeta").textContent =
      payload.note ?? (payload.kind === "record" ? "标签页 · 30fps" : "采集中");

    // 使用稳定的 data-part 定位，避免暂停后 data-act 变为 resume 导致查询为空
    const pause = this.part<HTMLButtonElement>("hudPause");
    const paused = payload.state === "paused";
    pause.innerHTML = paused
      ? `${HUD_ICONS.play}<span>继续</span>`
      : `${HUD_ICONS.pause}<span>暂停</span>`;
    pause.dataset.act = paused ? "resume" : "pause";
  }

  toggleAnnotation(): void {
    this.annotate?.setActive(!this.annotate.isActive());
  }

  isAnnotating(): boolean {
    return this.annotate?.isActive() ?? false;
  }

  resetAnnotations(): void {
    this.annotate?.reset();
  }

  flashClick(x: number, y: number): void {
    this.annotate?.flashClick(x, y);
  }

  showCountdown(secondsLeft: number | null): void {
    this.annotate?.showCountdown(secondsLeft);
  }

  destroy(): void {
    this.disarmDiscard();
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.handlers = null;
    this.hiddenForCapture = false;
    this.active = "none";
  }
}
