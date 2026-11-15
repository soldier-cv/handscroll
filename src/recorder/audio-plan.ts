/**
 * 录制的音频决策：把「用户选的档位」翻译成「要向画面源要什么 + 要不要额外开麦克风」。
 *
 * 屏幕源和标签页源的"页面声音"不是一回事：
 *   - 标签页源：标签页自己的音频（chromeMediaSource: "tab"）
 *   - 屏幕源：getDisplayMedia 的 audio，即系统 / 被共享标签页的音频
 * 两者都不等于麦克风。混音 = 页面声音 + 麦克风，只录旁白 = 只要麦克风。
 *
 * 纯函数，可单测；offscreen 与设置页共用同一套语义。
 */

import type { AudioMode, RecordSource } from "../shared/types";

export interface AudioPlan {
  /** 是否向画面源请求页面 / 系统音频。 */
  systemAudio: boolean;
  /** 是否额外打开麦克风（旁白）。 */
  microphone: boolean;
  /** 给 HUD 的一句话说明，写的是实际会发生什么。 */
  label: string;
}

export function resolveAudioPlan(source: RecordSource, audio: AudioMode): AudioPlan {
  if (audio === "off") return { systemAudio: false, microphone: false, label: "无声" };

  const systemAudio = audio === "tab" || audio === "mix";
  const microphone = audio === "mic" || audio === "mix";

  const systemLabel = source === "screen" ? "系统音频" : "页面声音";
  const parts: string[] = [];
  if (systemAudio) parts.push(systemLabel);
  if (microphone) parts.push("麦克风");

  return { systemAudio, microphone, label: parts.join(" + ") };
}

/** 帧率：标签页源由浏览器决定，只有屏幕源与框选 canvas 能真正按设定帧率走。 */
export function frameRateNote(source: RecordSource, frameRate: 30 | 60): string {
  if (source === "tab") return `${frameRate}fps（标签页源跟随页面）`;
  return `${frameRate}fps`;
}

/** 清晰度档位只改码率，不改分辨率；分辨率由画面源决定，不撒谎。 */
export function qualityNote(quality: "compact" | "balanced" | "sharp"): string {
  switch (quality) {
    case "compact":
      return "省空间";
    case "sharp":
      return "清晰";
    default:
      return "均衡";
  }
}
