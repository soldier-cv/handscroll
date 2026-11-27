/**
 * 录制时的页内标注层。
 *
 * 覆盖层平时是 pointer-events:none，保证录制时页面仍可点击 / 滚动；
 * 只有用户主动开标注，这一层才收走指针事件，按 Esc / 「完成」立刻放行。
 * 画布在 Shadow DOM 里，tabCapture 抓的是页面最终合成结果，所以标注会进视频。
 */

import {
  ANNOTATION_COLORS,
  ANNOTATION_TOOLS,
  createAnnotationToolbar,
  defaultWidth,
  drawAnnotations,
  type Annotation,
  type AnnotationTool,
  type Point,
} from "../shared/annotation";

export class AnnotationLayer {
  private wrap: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private clicks: HTMLDivElement | null = null;
  private countdown: HTMLDivElement | null = null;
  private toolbarHandle: ReturnType<typeof createAnnotationToolbar> | null = null;
  private annotations: Annotation[] = [];
  private draft: Annotation | null = null;
  private tool: AnnotationTool = "pen";
  private color = ANNOTATION_COLORS[0]!.value;
  private active = false;
  private drawing = false;
  private textInput: HTMLInputElement | null = null;
  private onStateChange: (active: boolean) => void;

  constructor(root: ShadowRoot, onStateChange: (active: boolean) => void) {
    this.onStateChange = onStateChange;
    this.mount(root);
  }

  private mount(root: ShadowRoot): void {
    const wrap = document.createElement("div");
    wrap.className = "hs-annotate-wrap hs-hidden";
    wrap.dataset.part = "annotate";
    const canvas = document.createElement("canvas");
    canvas.className = "hs-annotate";
    canvas.dataset.part = "annotateCanvas";
    wrap.append(canvas);

    this.toolbarHandle = createAnnotationToolbar({
      className: "hs-annot-toolbar",
      doneLabel: "完成",
      onTool: (tool) => this.setTool(tool),
      onColor: (color) => this.setColor(color),
      onUndo: () => this.undo(),
      onClear: () => this.clear(),
      onDone: () => this.setActive(false),
    });
    wrap.append(this.toolbarHandle.element);
    this.toolbarHandle.setTool(this.tool);
    this.toolbarHandle.setColor(this.color);

    const clicks = document.createElement("div");
    clicks.className = "hs-clicks";
    clicks.dataset.part = "clicks";

    const countdown = document.createElement("div");
    countdown.className = "hs-countdown hs-hidden";
    countdown.dataset.part = "countdown";

    root.append(wrap, clicks, countdown);
    this.wrap = wrap;
    this.canvas = canvas;
    this.clicks = clicks;
    this.countdown = countdown;

    canvas.addEventListener("pointerdown", (event) => this.onDown(event));
    canvas.addEventListener("pointermove", (event) => this.onMove(event));
    window.addEventListener("pointerup", () => this.onUp());
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (event) => this.onKey(event), true);
    this.resize();
  }

  private resize(): void {
    if (!this.canvas) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.render();
  }

  private point(event: PointerEvent): Point {
    return { x: event.clientX, y: event.clientY };
  }

  private onDown(event: PointerEvent): void {
    if (!this.active || event.button !== 0) return;
    event.preventDefault();
    this.commitText();
    const point = this.point(event);
    const width = defaultWidth(this.tool);
    if (this.tool === "text") {
      this.beginText(point, width);
      return;
    }
    this.drawing = true;
    this.canvas?.setPointerCapture(event.pointerId);
    this.draft =
      this.tool === "pen" || this.tool === "highlight"
        ? { tool: this.tool, color: this.color, width, points: [point] }
        : { tool: this.tool, color: this.color, width, from: point, to: point };
    this.render();
  }

  private onMove(event: PointerEvent): void {
    if (!this.drawing || !this.draft) return;
    event.preventDefault();
    const point = this.point(event);
    const draft = this.draft;
    if (draft.tool === "pen" || draft.tool === "highlight") draft.points.push(point);
    else if (draft.tool === "arrow" || draft.tool === "rect") draft.to = point;
    this.render();
  }

  private onUp(): void {
    if (!this.drawing) return;
    this.drawing = false;
    if (this.draft) this.annotations.push(this.draft);
    this.draft = null;
    this.render();
  }

  private beginText(at: Point, width: number): void {
    if (!this.wrap) return;
    const input = document.createElement("input");
    input.className = "hs-annot-input";
    input.type = "text";
    input.placeholder = "输入文字，回车确认";
    input.style.left = `${at.x}px`;
    input.style.top = `${at.y}px`;
    input.style.fontSize = `${width}px`;
    this.wrap.append(input);
    this.textInput = input;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.commitText();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.cancelText();
      }
    });
    input.addEventListener("blur", () => this.commitText());
    input.focus();
  }

  private commitText(): void {
    const input = this.textInput;
    if (!input) return;
    const text = input.value.trim();
    const left = parseFloat(input.style.left) || 0;
    const top = parseFloat(input.style.top) || 0;
    const width = parseFloat(input.style.fontSize) || defaultWidth("text");
    input.remove();
    this.textInput = null;
    if (text) {
      this.annotations.push({
        tool: "text",
        color: this.color,
        width,
        at: { x: left, y: top },
        text,
      });
      this.render();
    }
  }

  private cancelText(): void {
    this.textInput?.remove();
    this.textInput = null;
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.active) return;
    if (this.textInput) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
    ) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.setActive(false);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      event.stopPropagation();
      this.undo();
      return;
    }
    const tool = ANNOTATION_TOOLS.find((entry) => entry.key === event.key);
    if (tool) {
      event.preventDefault();
      event.stopPropagation();
      this.setTool(tool.id);
    }
  }

  private render(): void {
    if (!this.canvas) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawAnnotations(ctx, this.draft ? [...this.annotations, this.draft] : this.annotations);
  }

  private setTool(tool: AnnotationTool): void {
    this.tool = tool;
    this.toolbarHandle?.setTool(tool);
  }

  private setColor(color: string): void {
    this.color = color;
    this.toolbarHandle?.setColor(color);
  }

  undo(): void {
    this.annotations.pop();
    this.render();
  }

  clear(): void {
    this.cancelText();
    this.draft = null;
    this.annotations = [];
    this.render();
  }

  isActive(): boolean {
    return this.active;
  }

  setActive(next: boolean): void {
    if (this.active === next) return;
    if (!next) {
      this.commitText();
      this.drawing = false;
      this.draft = null;
    }
    this.active = next;
    this.wrap?.classList.toggle("hs-hidden", !next);
    if (next) this.resize();
    this.onStateChange(next);
  }

  /** 结束录制：收起工具条并清掉页面上的笔迹，别让下一场录制看到上一场的字。 */
  reset(): void {
    this.setActive(false);
    this.clear();
  }

  /** 点击涟漪。只画在覆盖层里，pointer-events 始终为 none。 */
  flashClick(x: number, y: number): void {
    if (!this.clicks) return;
    const dot = document.createElement("span");
    dot.className = "hs-click";
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
    dot.addEventListener("animationend", () => dot.remove());
    this.clicks.append(dot);
  }

  /** 倒计时数字；null 表示收起。 */
  showCountdown(secondsLeft: number | null): void {
    if (!this.countdown) return;
    if (secondsLeft === null) {
      this.countdown.classList.add("hs-hidden");
      return;
    }
    this.countdown.textContent = secondsLeft > 0 ? String(secondsLeft) : "开始";
    this.countdown.classList.remove("hs-hidden");
  }
}
