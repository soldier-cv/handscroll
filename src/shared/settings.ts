import {
  CAPTURE_SPEED_MAX,
  CAPTURE_SPEED_MIN,
  DEFAULT_SETTINGS,
  speedConfig,
  type Settings,
} from "./types";

const STORAGE_KEY = "settings";

/** MP4 支持随 Chrome 版本变化，运行时探测，不写死在界面上（FR-R9）。 */
export const MP4_MIME = "video/mp4;codecs=avc1.42E01E,mp4a.40.2";

export function supportsMp4(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof MediaRecorder.isTypeSupported === "function" &&
    MediaRecorder.isTypeSupported(MP4_MIME)
  );
}

/** 纯函数：合并设置，丢弃未知键与非法值。测试与运行时共用同一套校验。 */
export function mergeSettings(base: Settings, patch: unknown): Settings {
  if (typeof patch !== "object" || patch === null) return { ...base };
  const input = patch as Record<string, unknown>;
  const next: Settings = { ...base };

  // 老版本存的是三档 preset，升级后映射到滑杆；新值优先。
  if (
    typeof input.captureSpeed === "number" &&
    Number.isFinite(input.captureSpeed) &&
    input.captureSpeed >= CAPTURE_SPEED_MIN &&
    input.captureSpeed <= CAPTURE_SPEED_MAX
  ) {
    next.captureSpeed = Math.round(input.captureSpeed);
  } else if (input.preset === "stable") {
    next.captureSpeed = 60;
  } else if (input.preset === "balanced" || input.preset === "fast") {
    next.captureSpeed = 100;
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
  if (input.countdownSec === 0 || input.countdownSec === 3) next.countdownSec = input.countdownSec;
  if (
    input.autoStopMin === 0 ||
    input.autoStopMin === 5 ||
    input.autoStopMin === 10 ||
    input.autoStopMin === 30
  ) {
    next.autoStopMin = input.autoStopMin;
  }
  if (typeof input.showClicks === "boolean") next.showClicks = input.showClicks;
  if (input.videoFormat === "webm" || input.videoFormat === "mp4") {
    next.videoFormat = input.videoFormat;
  }
  if (typeof input.quickMode === "boolean") next.quickMode = input.quickMode;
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
export function shortensRetention(current: number, next: number): boolean {
  return next > 0 && (current === 0 || next < current);
}

/** Web Locks 同时覆盖滑杆连写和多个设置标签页，确认基于锁内最新值。 */
export async function saveSettings(
  patch: Partial<Settings>,
  confirmCleanup?: (days: number) => boolean,
): Promise<Settings> {
  return navigator.locks.request("handscroll-settings", async () => {
    const current = await loadSettings();
    const next = mergeSettings(current, patch);
    if (
      shortensRetention(current.retentionDays, next.retentionDays) &&
      !confirmCleanup?.(next.retentionDays)
    )
      return current;
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    return next;
  });
}

export function captureConfig(settings: Settings): { settleMs: number; overlapPx: number } {
  return speedConfig(settings.captureSpeed);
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
