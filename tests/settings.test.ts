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
      countdownSec: 3,
      autoStopMin: 0,
      showClicks: true,
      videoFormat: "webm",
      quickMode: false,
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

  it("倒计时、自动停止、点击高亮、格式、快速模式都做白名单校验", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { countdownSec: 0 }).countdownSec).toBe(0);
    expect(mergeSettings(DEFAULT_SETTINGS, { countdownSec: 5 }).countdownSec).toBe(3);
    expect(mergeSettings(DEFAULT_SETTINGS, { autoStopMin: 30 }).autoStopMin).toBe(30);
    expect(mergeSettings(DEFAULT_SETTINGS, { autoStopMin: 7 }).autoStopMin).toBe(0);
    expect(mergeSettings(DEFAULT_SETTINGS, { showClicks: false }).showClicks).toBe(false);
    expect(mergeSettings(DEFAULT_SETTINGS, { videoFormat: "mp4" }).videoFormat).toBe("mp4");
    expect(mergeSettings(DEFAULT_SETTINGS, { videoFormat: "avi" }).videoFormat).toBe("webm");
    expect(mergeSettings(DEFAULT_SETTINGS, { quickMode: true }).quickMode).toBe(true);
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
