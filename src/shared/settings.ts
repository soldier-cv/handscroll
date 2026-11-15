import { DEFAULT_SETTINGS, PRESETS, type Settings } from "./types";

const STORAGE_KEY = "settings";

/** 纯函数：合并设置，丢弃未知键与非法值。测试与运行时共用同一套校验。 */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  if (typeof patch !== "object" || patch === null) return { ...base };
  const input = patch as Record<string, unknown>;
  const next: Settings = { ...base };

  if (input.preset === "stable" || input.preset === "balanced" || input.preset === "fast") {
    next.preset = input.preset;
  }
  if (input.sticky === "hide" || input.sticky === "keep") next.sticky = input.sticky;
  if (input.overflow === "split" || input.overflow === "clip") next.overflow = input.overflow;
  if (
    input.recordSource === "tab" ||
    input.recordSource === "screen" ||
    input.recordSource === "region"
  ) {
    next.recordSource = input.recordSource;
  }
  if (
    input.audio === "off" ||
    input.audio === "tab" ||
    input.audio === "mic" ||
    input.audio === "mix"
  ) {
    next.audio = input.audio;
  }
  if (input.quality === "compact" || input.quality === "balanced" || input.quality === "sharp") {
    next.quality = input.quality;
  }
  if (input.frameRate === 30 || input.frameRate === 60) next.frameRate = input.frameRate;
  if (
    typeof input.retentionDays === "number" &&
    Number.isFinite(input.retentionDays) &&
    input.retentionDays >= 0 &&
    input.retentionDays <= 365
  ) {
    next.retentionDays = Math.floor(input.retentionDays);
  }
  return next;
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return mergeSettings(DEFAULT_SETTINGS, stored[STORAGE_KEY]);
}

/** 点选即生效：没有保存按钮，写进去就广播。 */
export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await loadSettings();
  const next = mergeSettings(current, patch);
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export function presetConfig(settings: Settings): { settleMs: number; overlapPx: number } {
  const { settleMs, overlapPx } = PRESETS[settings.preset];
  return { settleMs, overlapPx };
}

/** 录制码率（bps）。清晰度只影响码率，不改变分辨率与帧率。 */
export function recordBitrate(quality: Settings["quality"]): number {
  switch (quality) {
    case "compact":
      return 2_000_000;
    case "sharp":
      return 8_000_000;
    default:
      // FR-R10：1080p30 ≈ 4 Mbps
      return 4_000_000;
  }
}
