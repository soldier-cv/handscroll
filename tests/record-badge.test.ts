import { beforeEach, describe, expect, it, vi } from "vitest";
import { setRecordingBadge } from "../src/background/badge";

const calls: Array<{ fn: string; value: unknown }> = [];

vi.stubGlobal("chrome", {
  action: {
    setBadgeText: async (value: unknown) => {
      calls.push({ fn: "text", value });
    },
    setBadgeBackgroundColor: async (value: unknown) => {
      calls.push({ fn: "color", value });
    },
  },
});

beforeEach(() => {
  calls.length = 0;
});

describe("录制角标", () => {
  it("开始录制时写 REC 和朱砂底色", () => {
    setRecordingBadge(true);
    expect(calls).toEqual([
      { fn: "text", value: { text: "REC" } },
      { fn: "color", value: { color: "#a93f44" } },
    ]);
  });

  it("结束时只清空文字，不动底色", () => {
    setRecordingBadge(false);
    expect(calls).toEqual([{ fn: "text", value: { text: "" } }]);
  });
});
