import { describe, expect, it } from "vitest";
import {
  arrowHead,
  defaultWidth,
  drawAnnotations,
  normalizeRect,
  type Annotation,
  type AnnotationContext,
} from "../src/shared/annotation";

function fakeContext(): { ctx: AnnotationContext; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({} as AnnotationContext, {
    get(_target, property) {
      if (property === "then") return undefined;
      return (..._args: unknown[]) => {
        calls.push(String(property));
      };
    },
    set() {
      return true;
    },
  });
  return { ctx, calls };
}

describe("标注几何", () => {
  it("矩形两个角反着给也得到正宽高", () => {
    expect(normalizeRect({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });
  });

  it("箭头尖端落在终点的两侧", () => {
    const [left, right] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
    expect(left.x).toBeLessThan(100);
    expect(right.x).toBeLessThan(100);
    expect(left.y).toBeLessThan(0);
    expect(right.y).toBeGreaterThan(0);
  });

  it("荧光笔比画笔粗，文字用字号", () => {
    expect(defaultWidth("highlight")).toBeGreaterThan(defaultWidth("pen"));
    expect(defaultWidth("text")).toBeGreaterThan(defaultWidth("arrow"));
  });
});

describe("drawAnnotations", () => {
  const base = { color: "#3A54A6", width: 4 };

  it("画笔、方框、箭头、文字各自走对应的绘制路径", () => {
    const items: Annotation[] = [
      {
        ...base,
        tool: "pen",
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
        ],
      },
      { ...base, tool: "rect", from: { x: 0, y: 0 }, to: { x: 20, y: 20 } },
      { ...base, tool: "arrow", from: { x: 0, y: 0 }, to: { x: 30, y: 0 } },
      { ...base, tool: "text", at: { x: 0, y: 0 }, text: "看这里" },
    ];
    const { ctx, calls } = fakeContext();
    drawAnnotations(ctx, items);
    expect(calls).toContain("stroke");
    expect(calls).toContain("strokeRect");
    expect(calls).toContain("fillText");
  });

  it("单点画笔不画线，空白文字不落字", () => {
    const items: Annotation[] = [
      { ...base, tool: "pen", points: [{ x: 5, y: 5 }] },
      { ...base, tool: "text", at: { x: 0, y: 0 }, text: "  " },
    ];
    const { ctx, calls } = fakeContext();
    drawAnnotations(ctx, items);
    expect(calls).not.toContain("stroke");
    expect(calls).not.toContain("fillText");
  });
});
