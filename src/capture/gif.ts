/**
 * 把录好的视频转成 GIF。只在结果页按需执行，不进采集链路。
 * GIF 只适合几秒的短片段（客服动态列表那种），所以限 30 秒、最大宽度 480。
 */

import { GIFEncoder, applyPalette, quantize } from "gifenc";

export const GIF_MAX_SECONDS = 30;
const DEFAULT_FPS = 10;
const DEFAULT_MAX_WIDTH = 480;

export function gifFrameCount(durationMs: number, fps = DEFAULT_FPS): number {
  if (durationMs <= 0) return 0;
  return Math.max(1, Math.min(Math.ceil((durationMs / 1000) * fps), GIF_MAX_SECONDS * fps));
}

export function canExportGif(durationMs: number): boolean {
  return durationMs > 0 && durationMs <= GIF_MAX_SECONDS * 1000;
}

function waitFor(video: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onDone = () => {
      video.removeEventListener(event, onDone);
      video.removeEventListener("error", onError);
      resolve();
    };
    const onError = () => {
      video.removeEventListener(event, onDone);
      video.removeEventListener("error", onError);
      reject(new Error("视频解码失败"));
    };
    video.addEventListener(event, onDone, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

export async function encodeGif(
  blob: Blob,
  options: { fps?: number; maxWidth?: number } = {},
): Promise<Blob> {
  const fps = Math.max(1, Math.min(20, options.fps ?? DEFAULT_FPS));
  const maxWidth = Math.max(80, options.maxWidth ?? DEFAULT_MAX_WIDTH);
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    const metadata = waitFor(video, "loadedmetadata");
    video.load();
    await metadata;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("视频没有可读时长");

    const scale = Math.min(1, maxWidth / Math.max(1, video.videoWidth));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("无法创建 GIF 画布");

    const gif = GIFEncoder();
    const frames = gifFrameCount(duration * 1000, fps);
    const delay = Math.round(1000 / fps);
    for (let index = 0; index < frames; index += 1) {
      const target = Math.max(0, Math.min(duration - 0.02, index / fps));
      if (Math.abs(video.currentTime - target) > 0.001) {
        const seeked = waitFor(video, "seeked");
        video.currentTime = target;
        await seeked;
      }
      ctx.drawImage(video, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      const palette = quantize(data, 256);
      const indexed = applyPalette(data, palette);
      gif.writeFrame(indexed, width, height, { palette, delay });
    }
    gif.finish();
    const bytes = gif.bytesView();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Blob([copy.buffer], { type: "image/gif" });
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
