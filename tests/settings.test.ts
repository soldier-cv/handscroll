import { describe, expect, it } from "vitest";
import { captureConfig, mergeSettings, recordBitrate } from "../src/shared/settings";
import { DEFAULT_SETTINGS, speedConfig } from "../src/shared/types";

describe("mergeSettings", () => {
  it("默认值就是答案", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      captureSpeed: 100,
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
      captureSpeed: 55,
      sticky: "nope",
      recordSource: "screen",
      unknownKey: 1,
    });
    expect(next.captureSpeed).toBe(55);
    expect(next.sticky).toBe("hide");
    expect(next.recordSource).toBe("screen");
    expect(next).not.toHaveProperty("unknownKey");
  });

  it("速度百分比只在 30..100 内生效", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { captureSpeed: 10 }).captureSpeed).toBe(100);
    expect(mergeSettings(DEFAULT_SETTINGS, { captureSpeed: 120 }).captureSpeed).toBe(100);
    expect(mergeSettings(DEFAULT_SETTINGS, { captureSpeed: 62.7 }).captureSpeed).toBe(63);
    expect(mergeSettings(DEFAULT_SETTINGS, { captureSpeed: "50" }).captureSpeed).toBe(100);
  });

  it("老版本的 preset 迁移到滑杆：稳定→60，均衡/快速→100", () => {
    expect(mergeSettings(DEFAULT_SETTINGS, { preset: "stable" }).captureSpeed).toBe(60);
    expect(mergeSettings(DEFAULT_SETTINGS, { preset: "balanced" }).captureSpeed).toBe(100);
    expect(mergeSettings(DEFAULT_SETTINGS, { preset: "fast" }).captureSpeed).toBe(100);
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
    mergeSettings(base, { captureSpeed: 50 });
    expect(base.captureSpeed).toBe(100);
  });
});

describe("采集速度", () => {
  it("100% = 均衡，60% = 原稳定优先，30% 更慢", () => {
    expect(speedConfig(100)).toEqual({ settleMs: 1500, overlapPx: 80 });
    expect(speedConfig(60)).toEqual({ settleMs: 2500, overlapPx: 120 });
    expect(speedConfig(30)).toEqual({ settleMs: 4000, overlapPx: 150 });
    expect(captureConfig(DEFAULT_SETTINGS)).toEqual({ settleMs: 1500, overlapPx: 80 });
  });

  it("越慢等待越久、重叠越大，且两端夹住", () => {
    const fast = speedConfig(100);
    const mid = speedConfig(60);
    const slow = speedConfig(30);
    expect(mid.settleMs).toBeGreaterThan(fast.settleMs);
    expect(slow.settleMs).toBeGreaterThan(mid.settleMs);
    expect(mid.overlapPx).toBeGreaterThan(fast.overlapPx);
    expect(slow.overlapPx).toBeGreaterThan(mid.overlapPx);
    expect(speedConfig(0)).toEqual(slow);
    expect(speedConfig(1000)).toEqual(fast);
  });

  it("清晰度只改码率，均衡对齐 1080p30 ≈ 4 Mbps", () => {
    expect(recordBitrate("compact")).toBeLessThan(recordBitrate("balanced"));
    expect(recordBitrate("sharp")).toBeGreaterThan(recordBitrate("balanced"));
    expect(recordBitrate("balanced")).toBe(4_000_000);
  });
});
