import { describe, expect, it } from "vitest";
import { easeInOutCubic, forceInstantScroll, scrollDuration } from "../src/content/session";

describe("缓动滚动参数", () => {
  it("时长随距离增长并夹在 180–360ms", () => {
    expect(scrollDuration(0)).toBe(180);
    expect(scrollDuration(100)).toBe(180);
    expect(scrollDuration(1000)).toBe(350);
    expect(scrollDuration(10000)).toBe(360);
  });

  it("缓动曲线两端平滑、中点恰好走一半", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(1)).toBe(1);
  });
});

/** 只模拟 style 上被用到的几个方法，够验证 !important 覆盖与还原。 */
function fakeElement(initial: string, priority = "") {
  const state = { value: initial, priority };
  const style = {
    getPropertyValue: () => state.value,
    getPropertyPriority: () => state.priority,
    setProperty: (name: string, value: string, nextPriority: string) => {
      expect(name).toBe("scroll-behavior");
      state.value = value;
      state.priority = nextPriority;
    },
    removeProperty: (name: string) => {
      expect(name).toBe("scroll-behavior");
      state.value = "";
      state.priority = "";
    },
  };
  return { element: { style } as unknown as HTMLElement, state };
}

describe("forceInstantScroll", () => {
  it("采集期间压掉页面的 smooth 滚动，结束后按原值原优先级还原", () => {
    const html = fakeElement("smooth");
    const body = fakeElement("");
    const original = globalThis.document;
    // @ts-expect-error 测试里只需要这两个根元素
    globalThis.document = { documentElement: html.element, body: body.element };

    try {
      const restore = forceInstantScroll();
      expect(html.state).toEqual({ value: "auto", priority: "important" });
      expect(body.state).toEqual({ value: "auto", priority: "important" });

      restore();
      expect(html.state).toEqual({ value: "smooth", priority: "" });
      expect(body.state).toEqual({ value: "", priority: "" });
    } finally {
      globalThis.document = original;
    }
  });

  it("页面用 !important 写 smooth 时也能压住并还原优先级", () => {
    const html = fakeElement("smooth", "important");
    const body = fakeElement("");
    const original = globalThis.document;
    // @ts-expect-error 测试里只需要这两个根元素
    globalThis.document = { documentElement: html.element, body: body.element };

    try {
      const restore = forceInstantScroll();
      expect(html.state).toEqual({ value: "auto", priority: "important" });
      restore();
      expect(html.state).toEqual({ value: "smooth", priority: "important" });
    } finally {
      globalThis.document = original;
    }
  });
});
