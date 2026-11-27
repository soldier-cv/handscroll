/**
 * 标注的数据模型与纯渲染。
 *
 * 两个地方共用：录制时压在页面上的实时标注、结果页给长图加的标注。
 * 标注是「内容」不是「界面颜色」，色板取自高对比度实用墨色；
 * 工具栏本身的选中态仍然只用靛蓝（tokens.css 的 --primary）。
 */

export interface Point {
  x: number;
  y: number;
}

export type AnnotationTool = "pen" | "highlight" | "arrow" | "rect" | "text";

interface BaseAnnotation {
  color: string;
  /** 线宽 / 字号，单位由调用方的坐标系决定（CSS px 或图像自然像素）。 */
  width: number;
}

export interface StrokeAnnotation extends BaseAnnotation {
  tool: "pen" | "highlight";
  points: Point[];
}

export interface ShapeAnnotation extends BaseAnnotation {
  tool: "arrow" | "rect";
  from: Point;
  to: Point;
}

export interface TextAnnotation extends BaseAnnotation {
  tool: "text";
  at: Point;
  text: string;
}

export type Annotation = StrokeAnnotation | ShapeAnnotation | TextAnnotation;

export const ANNOTATION_TOOLS: ReadonlyArray<{
  id: AnnotationTool;
  label: string;
  key: string;
  icon: string;
}> = [
  {
    id: "pen",
    label: "画笔",
    key: "1",
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-1L19 8l-3-3L5 16zM14 6l3 3"/></svg>',
  },
  {
    id: "highlight",
    label: "荧光",
    key: "2",
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 11 6-6 4 4-6 6-5 1 1-5ZM4 20h16"/></svg>',
  },
  {
    id: "arrow",
    label: "箭头",
    key: "3",
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M10 5h9v9"/></svg>',
  },
  {
    id: "rect",
    label: "方框",
    key: "4",
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2"/></svg>',
  },
  {
    id: "text",
    label: "文字",
    key: "5",
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M12 6v13M9 19h6"/></svg>',
  },
];

/** 实用高对比度标注色：靛蓝 / 朱红 / 墨黑 / 纯白，在浅色与深色页面上都能清晰压住内容。 */
export const ANNOTATION_COLORS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "#3A54A6", label: "靛蓝" },
  { value: "#C44536", label: "朱红" },
  { value: "#1B1D24", label: "墨黑" },
  { value: "#FFFFFF", label: "纯白" },
];

export function defaultWidth(tool: AnnotationTool): number {
  return tool === "highlight" ? 16 : tool === "text" ? 24 : 4;
}

/** 两个点确定的矩形，宽高恒为非负。 */
export function normalizeRect(
  from: Point,
  to: Point,
): { x: number; y: number; width: number; height: number } {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
}

/** 箭头尖端的两条边，纯函数，便于单测。 */
export function arrowHead(from: Point, to: Point, size: number): [Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const spread = 0.48;
  return [
    {
      x: to.x - size * Math.cos(angle + spread),
      y: to.y - size * Math.sin(angle + spread),
    },
    {
      x: to.x - size * Math.cos(angle - spread),
      y: to.y - size * Math.sin(angle - spread),
    },
  ];
}

export type AnnotationContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * 把一组标注画到 2D 上下文。坐标不缩放（由调用方设 transform），
 * scale 只放大线宽和字号：结果页的自然像素通常是 CSS 像素的 2 倍。
 */
export function drawAnnotations(
  ctx: AnnotationContext,
  annotations: Annotation[],
  scale = 1,
): void {
  for (const item of annotations) {
    ctx.save();
    ctx.strokeStyle = item.color;
    ctx.fillStyle = item.color;
    ctx.lineWidth = Math.max(1, item.width * scale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (item.tool === "pen" || item.tool === "highlight") {
      if (item.points.length < 2) {
        ctx.restore();
        continue;
      }
      ctx.globalAlpha = item.tool === "highlight" ? 0.42 : 1;
      ctx.beginPath();
      ctx.moveTo(item.points[0]!.x, item.points[0]!.y);
      for (const point of item.points.slice(1)) ctx.lineTo(point.x, point.y);
      ctx.stroke();
    } else if (item.tool === "rect") {
      const rect = normalizeRect(item.from, item.to);
      ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
    } else if (item.tool === "arrow") {
      const [left, right] = arrowHead(item.from, item.to, Math.max(12, item.width * 4 * scale));
      ctx.beginPath();
      ctx.moveTo(item.from.x, item.from.y);
      ctx.lineTo(item.to.x, item.to.y);
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(item.to.x, item.to.y);
      ctx.lineTo(right.x, right.y);
      ctx.stroke();
    } else if (item.tool === "text" && item.text.trim()) {
      ctx.font = `600 ${Math.round(item.width * scale)}px -apple-system, "Segoe UI", "PingFang SC", sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(item.text, item.at.x, item.at.y);
    }
    ctx.restore();
  }
}

export interface AnnotationToolbarOptions {
  /** 包装层与按钮共用的基类，分别由覆盖层 CSS 与结果页 CSS 定义外观。 */
  className: string;
  doneLabel?: string;
  onTool: (tool: AnnotationTool) => void;
  onColor: (color: string) => void;
  onUndo: () => void;
  onClear: () => void;
  onDone: () => void;
}

export interface AnnotationToolbarHandle {
  element: HTMLDivElement;
  setTool(tool: AnnotationTool): void;
  setColor(color: string): void;
}

/** 生成两处标注共用的分组工具条：[工具组] | [色板组] | [撤销 / 清除 / 完成]。 */
export function createAnnotationToolbar(
  options: AnnotationToolbarOptions,
): AnnotationToolbarHandle {
  const element = document.createElement("div");
  element.className = options.className;

  const toolGroup = document.createElement("div");
  toolGroup.className = "annot-group";
  toolGroup.setAttribute("role", "radiogroup");
  toolGroup.setAttribute("aria-label", "标注工具");

  const toolButtons = new Map<AnnotationTool, HTMLButtonElement>();
  for (const tool of ANNOTATION_TOOLS) {
    const button = document.createElement("button");
    button.type = "button";
    button.role = "radio";
    button.dataset.tool = tool.id;
    button.innerHTML = `${tool.icon}<span>${tool.label}</span>`;
    button.title = `${tool.label}（快捷键 ${tool.key}）`;
    button.setAttribute("aria-checked", "false");
    button.addEventListener("click", () => options.onTool(tool.id));
    toolButtons.set(tool.id, button);
    toolGroup.append(button);
  }
  element.append(toolGroup);

  const colorGroup = document.createElement("div");
  colorGroup.className = "annot-colors";
  colorGroup.setAttribute("role", "radiogroup");
  colorGroup.setAttribute("aria-label", "标注颜色");

  const colorButtons: { button: HTMLButtonElement; value: string }[] = [];
  for (const color of ANNOTATION_COLORS) {
    const button = document.createElement("button");
    button.type = "button";
    button.role = "radio";
    button.dataset.color = color.value;
    button.title = color.label;
    button.setAttribute("aria-label", color.label);
    button.setAttribute("aria-checked", "false");
    const swatch = document.createElement("span");
    swatch.style.background = color.value;
    button.append(swatch);
    button.addEventListener("click", () => options.onColor(color.value));
    colorButtons.push({ button, value: color.value });
    colorGroup.append(button);
  }
  element.append(colorGroup);

  const ops = document.createElement("div");
  ops.className = "annot-ops";

  const undo = document.createElement("button");
  undo.type = "button";
  undo.dataset.op = "undo";
  undo.textContent = "撤销";
  undo.title = "撤销（Ctrl+Z）";
  undo.addEventListener("click", options.onUndo);

  const clear = document.createElement("button");
  clear.type = "button";
  clear.dataset.op = "clear";
  clear.textContent = "清除";
  clear.addEventListener("click", options.onClear);

  ops.append(undo, clear);
  element.append(ops);

  const done = document.createElement("button");
  done.type = "button";
  done.dataset.op = "done";
  done.textContent = options.doneLabel ?? "完成";
  done.title = "完成标注（Esc）";
  done.addEventListener("click", options.onDone);
  element.append(done);

  return {
    element,
    setTool(tool) {
      for (const [id, button] of toolButtons) {
        const on = id === tool;
        button.classList.toggle("on", on);
        button.setAttribute("aria-checked", String(on));
      }
    },
    setColor(color) {
      for (const entry of colorButtons) {
        const on = entry.value === color;
        entry.button.classList.toggle("on", on);
        entry.button.setAttribute("aria-checked", String(on));
      }
    },
  };
}
