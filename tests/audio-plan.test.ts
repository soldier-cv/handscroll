import { describe, expect, it } from "vitest";
import { frameRateNote, qualityNote, resolveAudioPlan } from "../src/recorder/audio-plan";

/**
 * 场景 × 音频矩阵。每一行对应 docs/scenarios.md 里的一类使用情形，
 * 断言的是「用户选了什么 → 实际会去要哪几路音轨」，防止屏幕源把麦克风
 * 和共享音频搞混（旧实现里选『麦克』却去请求系统音频）。
 */
describe("resolveAudioPlan", () => {
  it("关 = 一路都不要（默认，隐私优先）", () => {
    for (const source of ["tab", "screen", "region"] as const) {
      expect(resolveAudioPlan(source, "off")).toEqual({
        systemAudio: false,
        microphone: false,
        label: "无声",
      });
    }
  });

  it("标签页源：页面声音 / 只录麦克风旁白 / 混音", () => {
    expect(resolveAudioPlan("tab", "tab")).toMatchObject({
      systemAudio: true,
      microphone: false,
      label: "页面声音",
    });
    expect(resolveAudioPlan("tab", "mic")).toMatchObject({
      systemAudio: false,
      microphone: true,
      label: "麦克风",
    });
    expect(resolveAudioPlan("tab", "mix")).toMatchObject({
      systemAudio: true,
      microphone: true,
      label: "页面声音 + 麦克风",
    });
  });

  it("屏幕源：同一档位改叫系统音频，语义不再错位", () => {
    expect(resolveAudioPlan("screen", "tab")).toMatchObject({
      systemAudio: true,
      microphone: false,
      label: "系统音频",
    });
    expect(resolveAudioPlan("screen", "mic")).toMatchObject({
      systemAudio: false,
      microphone: true,
      label: "麦克风",
    });
    expect(resolveAudioPlan("screen", "mix")).toMatchObject({
      systemAudio: true,
      microphone: true,
      label: "系统音频 + 麦克风",
    });
  });

  it("框选源与标签页源同构", () => {
    expect(resolveAudioPlan("region", "mix")).toEqual(resolveAudioPlan("tab", "mix"));
  });
});

describe("HUD 文案", () => {
  it("帧率：标签页源明确说明跟随页面，不假装能强制 60fps", () => {
    expect(frameRateNote("tab", 60)).toContain("跟随页面");
    expect(frameRateNote("region", 60)).toBe("60fps");
    expect(frameRateNote("screen", 30)).toBe("30fps");
  });

  it("清晰度档位名", () => {
    expect(qualityNote("compact")).toBe("省空间");
    expect(qualityNote("balanced")).toBe("均衡");
    expect(qualityNote("sharp")).toBe("清晰");
  });
});
