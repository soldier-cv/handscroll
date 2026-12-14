/**
 * 结果页长图标注：截图完成后在成图上画箭头 / 方框 / 文字，导出时合成进 PNG。
 * 与录制时的实时标注共用 src/shared/annotation.ts 的数据模型和渲染函数；
 * 工具条作为 M3 Contextual Toolbar 直接挂载在结果页底栏。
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

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("标注导出失败"))),
      "image/png",
    );
  });
}

export class ResultAnnotator {
  private toolbar: ReturnType<typeof createAnnotationToolbar>;
  private images: HTMLImageElement[] = [];
  private canvases: HTMLCanvasElement[] = [];
  private states: Annotation[][] = [];
  private cleanups: Array<() => void> = [];
  private active = false;
  private tool: AnnotationTool = "pen";
  private color = ANNOTATION_COLORS[0]!.value;
  private scale = 1;
  private activeIndex = 0;
  private draft: Annotation | null = null;
  private textInput: HTMLInputElement | null = null;
  private version = 0;

  constructor(private onChange: () => void) {
    this.toolbar = createAnnotationToolbar({
      className: "annot-toolbar",
      doneLabel: "完成标注",
      onTool: (tool) => this.setTool(tool),
      onColor: (color) => this.setColor(color),
      onUndo: () => this.undo(),
      onClear: () => this.clear(),
      onDone: () => this.deactivate(),
    });
    this.toolbar.setTool(this.tool);
    this.toolbar.setColor(this.color);
  }

  getToolbarElement(): HTMLDivElement {
    return this.toolbar.element;
  }

  setImages(images: HTMLImageElement[], scale: number): void {
    this.deactivate();
    for (const canvas of this.canvases) canvas.remove();
    this.canvases = [];
    this.images = images;
    this.scale = scale;
    this.states = images.map(() => []);
    this.activeIndex = 0;
    this.version += 1;
  }

  isActive(): boolean {
    return this.active;
  }

  hasAnnotations(): boolean {
    return this.states.some((items) => items.length > 0);
  }

  getVersion(): number {
    return this.version;
  }

  activate(): void {
    if (this.images.length === 0 || this.active) return;
    this.active = true;
    for (const canvas of this.canvases) canvas.remove();
    this.canvases = [];
    const onKey = (event: KeyboardEvent) => this.onKey(event);
    window.addEventListener("keydown", onKey, true);
    this.cleanups.push(() => window.removeEventListener("keydown", onKey, true));
    for (let index = 0; index < this.images.length; index += 1) {
      this.attachCanvas(index);
    }
    this.onChange();
  }

  deactivate(): void {
    this.commitText();
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    this.draft = null;
    // 完成后保留只读画布，预览与最终合成结果一致。
    this.canvases.forEach((canvas, index) => {
      this.drawCanvas(index);
      canvas.style.pointerEvents = "none";
    });
    this.active = false;
    this.onChange();
  }

  private attachCanvas(index: number): void {
    const image = this.images[index]!;
    const wrap = image.parentElement;
    if (!wrap) return;
    const canvas = document.createElement("canvas");
    canvas.className = "result-annot";
    canvas.width = image.naturalWidth || image.clientWidth || 800;
    canvas.height = image.naturalHeight || image.clientHeight || 600;
    canvas.style.width = "100%";
    canvas.style.height = "auto";
    wrap.append(canvas);
    this.canvases[index] = canvas;
    this.drawCanvas(index);

    let drawing = false;
    const point = (event: PointerEvent): Point => {
      const bounds = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * canvas.width,
        y: ((event.clientY - bounds.top) / Math.max(1, bounds.height)) * canvas.height,
      };
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      this.activeIndex = index;
      this.commitText();
      const at = point(event);
      const width = defaultWidth(this.tool);
      if (this.tool === "text") {
        this.beginText(event.clientX, event.clientY, at, width);
        return;
      }
      drawing = true;
      canvas.setPointerCapture(event.pointerId);
      this.draft =
        this.tool === "pen" || this.tool === "highlight"
          ? { tool: this.tool, color: this.color, width, points: [at] }
          : { tool: this.tool, color: this.color, width, from: at, to: at };
      this.drawCanvas(index);
    };
    const onMove = (event: PointerEvent) => {
      if (!drawing || !this.draft) return;
      event.preventDefault();
      const at = point(event);
      const draft = this.draft;
      if (draft.tool === "pen" || draft.tool === "highlight") draft.points.push(at);
      else if (draft.tool === "arrow" || draft.tool === "rect") draft.to = at;
      this.drawCanvas(index);
    };
    const onUp = () => {
      if (!drawing) return;
      drawing = false;
      if (this.draft) this.states[index]!.push(this.draft);
      this.draft = null;
      this.version += 1;
      this.drawCanvas(index);
      this.onChange();
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    this.cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
    });
  }

  private drawCanvas(index: number): void {
    const canvas = this.canvases[index];
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const items = this.states[index] ?? [];
    drawAnnotations(
      ctx,
      this.draft && index === this.activeIndex ? [...items, this.draft] : items,
      this.scale,
    );
  }

  private beginText(clientX: number, clientY: number, at: Point, width: number): void {
    const input = document.createElement("input");
    input.className = "result-annot-input";
    input.type = "text";
    input.placeholder = "输入文字，回车确认";
    input.style.left = `${clientX}px`;
    input.style.top = `${clientY}px`;
    input.style.fontSize = `${Math.max(12, width / Math.max(1, this.scale))}px`;
    document.body.append(input);
    this.textInput = input;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.commitText(at);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.cancelText();
      }
    });
    input.addEventListener("blur", () => this.commitText(at));
    input.focus();
  }

  private commitText(at?: Point): void {
    const input = this.textInput;
    if (!input) return;
    const text = input.value.trim();
    input.remove();
    this.textInput = null;
    const point = at ?? {
      x: parseFloat(input.style.left) || 0,
      y: parseFloat(input.style.top) || 0,
    };
    if (!text) return;
    const items = this.states[this.activeIndex];
    if (!items) return;
    items.push({
      tool: "text",
      color: this.color,
      width: defaultWidth("text"),
      at: point,
      text,
    });
    this.version += 1;
    this.drawCanvas(this.activeIndex);
    this.onChange();
  }

  private cancelText(): void {
    this.textInput?.remove();
    this.textInput = null;
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.active || this.textInput) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
    ) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.deactivate();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      this.undo();
      return;
    }
    const tool = ANNOTATION_TOOLS.find((entry) => entry.key === event.key);
    if (tool) {
      event.preventDefault();
      this.setTool(tool.id);
    }
  }

  private setTool(tool: AnnotationTool): void {
    this.tool = tool;
    this.toolbar.setTool(tool);
  }

  private setColor(color: string): void {
    this.color = color;
    this.toolbar.setColor(color);
  }

  undo(): void {
    this.states[this.activeIndex]?.pop();
    this.version += 1;
    this.drawCanvas(this.activeIndex);
    this.onChange();
  }

  clear(): void {
    const items = this.states[this.activeIndex];
    if (items) this.states[this.activeIndex] = [];
    this.version += 1;
    this.drawCanvas(this.activeIndex);
    this.onChange();
  }

  /** 下载 / 复制前调用：把标注合成进原图，导出的是一张干净的 PNG。 */
  async composite(blobs: Blob[]): Promise<Blob[]> {
    if (!this.hasAnnotations()) return blobs;
    const result: Blob[] = [];
    for (let index = 0; index < blobs.length; index += 1) {
      const blob = blobs[index]!;
      const annotations = this.states[index] ?? [];
      if (!annotations.length) {
        result.push(blob);
        continue;
      }
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("无法创建标注导出画布");
        ctx.drawImage(bitmap, 0, 0);
        drawAnnotations(ctx, annotations, this.scale);
        result.push(await canvasToBlob(canvas));
      } finally {
        bitmap.close();
      }
    }
    return result;
  }
}
