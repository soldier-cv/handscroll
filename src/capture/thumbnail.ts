/**
 * 结果列表缩略图。只产出小图，不改动原图 / 录像 Blob。
 *
 * 长图在 background 的 Service Worker 里生成（createImageBitmap + OffscreenCanvas）；
 * 录像在 offscreen document 里生成（它有 DOM video 元素可以取帧）。
 * 任何一步失败都返回 null，由调用方回退到文字占位，不阻塞结果落库。
 */

import type { Rect } from "../shared/types";

export const THUMB_MAX_EDGE = 320;

function scaledSize(width: number, height: number): { w: number; h: number } {
  const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(1, width, height));
  return {
    w: Math.max(1, Math.round(width * scale)),
    h: Math.max(1, Math.round(height * scale)),
  };
}

/** 优先 WebP（体积小），不支持时回退 PNG。 */
async function encode(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob | null> {
  if ("convertToBlob" in canvas) {
    const webp = await canvas.convertToBlob({ type: "image/webp", quality: 0.7 }).catch(() => null);
    if (webp) return webp;
    return canvas.convertToBlob({ type: "image/png" }).catch(() => null);
  }
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.type === "image/webp") {
          resolve(blob);
          return;
        }
        canvas.toBlob((fallback) => resolve(fallback), "image/png");
      },
      "image/webp",
      0.7,
    );
  });
}

/** 从长图首帧生成缩略图。Service Worker 可直接调用。 */
export async function imageThumb(blob: Blob, crop?: Rect): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined")
    return null;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = crop
      ? await createImageBitmap(blob, crop.x, crop.y, crop.width, crop.height)
      : await createImageBitmap(blob);
    const { w, h } = scaledSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(w, h);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, w, h);
    return await encode(canvas);
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

function waitFor(video: HTMLVideoElement, event: string, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("取帧超时"));
    }, timeoutMs);
    const onDone = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("录像取帧失败"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, onDone);
      video.removeEventListener("error", onError);
    };
    video.addEventListener(event, onDone, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

/** 从录像取一帧生成海报。只能在有 DOM 的 offscreen document 里调用。 */
export async function videoThumb(blob: Blob, durationMs: number): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.src = url;
  try {
    await waitFor(video, "loadedmetadata");
    const at = Math.max(
      0.05,
      Math.min((durationMs / 1000) * 0.1, Math.max(0.05, video.duration - 0.05)),
    );
    video.currentTime = Number.isFinite(at) ? at : 0.05;
    await waitFor(video, "seeked");
    if (!video.videoWidth || !video.videoHeight) return null;
    const { w, h } = scaledSize(video.videoWidth, video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(video, 0, 0, w, h);
    return await encode(canvas);
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
