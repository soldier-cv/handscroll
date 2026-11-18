import { describe, expect, it } from "vitest";
import { forceInstantScroll } from "../src/content/session";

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
