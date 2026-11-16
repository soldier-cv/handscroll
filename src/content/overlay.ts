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

/** 页内覆盖层。Shadow DOM 隔离，常驻复用（不销毁），结束时只隐藏。 */
export class Overlay {
  private host: HTMLDivElement | null = null;
  private root: ShadowRoot | null = null;
  private handlers: OverlayHandlers | null = null;
  private hiddenForCapture = false;
  private active: ActiveLayer = "none";
  private annotate: AnnotationLayer | null = null;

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
        <div class="hs-tip">拖动框选要截 / 录的区域，<b>Esc</b> 取消</div>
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
        <div class="hs-hud">
          <span class="hs-dot" data-part="hudDot"></span>
          <span class="hs-time" data-part="hudTime">00:00</span>
          <span class="hs-meta" data-part="hudMeta"></span>
          <button class="hs-btn" data-act="annotate">标注</button>
          <button class="hs-btn" data-act="pause">暂停</button>
          <button class="hs-btn" data-act="stop">停止</button>
          <button class="hs-btn danger" data-act="discard">丢弃</button>
        </div>
      </div>`;
    this.host = host;
    this.root = root;
    (document.documentElement ?? document.body).append(host);

    this.annotate = new AnnotationLayer(root, (on) => {
      const button = root.querySelector<HTMLButtonElement>('[data-act="annotate"]');
      if (!button) return;
      button.textContent = on ? "退出标注" : "标注";
      button.classList.toggle("solid", on);
    });

    root.addEventListener("click", (event) => {
      const action = (event.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
      if (!action || !this.handlers) return;
      event.stopPropagation();
      switch (action) {
        case "cancel":
        case "discard":
          this.handlers.onCancel();
          break;
        case "stop":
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

  private part<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.root!.querySelector<T>(`[data-part="${name}"]`)!;
  }

  private showOnly(which: ActiveLayer): void {
    this.active = which;
    for (const name of ["layer", "capture", "hud"] as const) {
      this.part(name).classList.toggle("hs-hidden", name !== which);
    }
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
    const pause = this.root!.querySelector<HTMLButtonElement>('[data-act="pause"]')!;
    pause.textContent = payload.state === "paused" ? "继续" : "暂停";
    pause.dataset.act = payload.state === "paused" ? "resume" : "pause";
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
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.handlers = null;
    this.hiddenForCapture = false;
    this.active = "none";
  }
}
