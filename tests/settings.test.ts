import { describe, expect, it } from "vitest";
import { mergeSettings, presetConfig, recordBitrate } from "../src/shared/settings";
import { DEFAULT_SETTINGS, PRESETS } from "../src/shared/types";

describe("mergeSettings", () => {
  it("默认值就是答案", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      preset: "balanced",
      sticky: "hide",
      overflow: "split",
      recordSource: "tab",
      audio: "off",
      quality: "balanced",
      frameRate: 30,
      retentionDays: 7,
    });
  });

  it("合法值覆盖，非法值忽略", () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      preset: "fast",
      sticky: "nope",
      recordSource: "screen",
      unknownKey: 1,
    });
    expect(next.preset).toBe("fast");
    expect(next.sticky).toBe("hide");
    expect(next.recordSource).toBe("screen");
    expect(next).not.toHaveProperty("unknownKey");
  });

  it("自动清理天数只能是 0..365 的整数", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { retentionDays: -1 }).retentionDays).toBe(7);
    expect(mergeSettings(DEFAULT_SETTINGS, { retentionDays: 9999 }).retentionDays).toBe(7);
    expect(mergeSettings(DEFAULT_SETTINGS, { retentionDays: 30.7 }).retentionDays).toBe(30);
    expect(mergeSettings(DEFAULT_SETTINGS, { retentionDays: 0 }).retentionDays).toBe(0);
  });

  it("音频四档、帧率两档，非法值忽略", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { audio: "mix" }).audio).toBe("mix");
    expect(mergeSettings(DEFAULT_SETTINGS, { audio: "mono" }).audio).toBe("off");
    expect(mergeSettings(DEFAULT_SETTINGS, { frameRate: 60 }).frameRate).toBe(60);
    expect(mergeSettings(DEFAULT_SETTINGS, { frameRate: 120 }).frameRate).toBe(30);
    expect(mergeSettings(DEFAULT_SETTINGS, { frameRate: "60" }).frameRate).toBe(30);
  });

  it("不修改入参", () => {
    const base = { ...DEFAULT_SETTINGS };
    mergeSettings(base, { preset: "stable" });
    expect(base.preset).toBe("balanced");
  });
});

describe("预设", () => {
  it("三档只改等待上限与重叠带，默认均衡", () => {
    expect(PRESETS.stable).toMatchObject({ settleMs: 2500, overlapPx: 120 });
    expect(PRESETS.balanced).toMatchObject({ settleMs: 1500, overlapPx: 80 });
    expect(PRESETS.fast).toMatchObject({ settleMs: 800, overlapPx: 60 });
    expect(presetConfig(DEFAULT_SETTINGS)).toEqual({ settleMs: 1500, overlapPx: 80 });
  });

  it("清晰度只改码率，均衡对齐 1080p30 ≈ 4 Mbps", () => {
    expect(recordBitrate("compact")).toBeLessThan(recordBitrate("balanced"));
    expect(recordBitrate("sharp")).toBeGreaterThan(recordBitrate("balanced"));
    expect(recordBitrate("balanced")).toBe(4_000_000);
  });
});
