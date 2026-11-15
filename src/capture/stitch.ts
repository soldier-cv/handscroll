/** 把逐帧 PNG 拼成一张长图。只在扩展页面里跑（需要 canvas / createImageBitmap）。 */

import type { FrameMeta, Gap, Rect } from "../shared/types";
import { computeStitchLayout, splitIntoSegments, type StitchLayout } from "./geometry";

export interface RenderedImage {
  blobs: Blob[];
  width: number;
  height: number;
  gaps: Gap[];
  layout: StitchLayout;
  /** 分段数 > 1 表示超高页面被自动拆成多张。 */
  segmentCount: number;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("画布导出失败"))),
      "image/png",
    );
  });
}

/** 缺口不换色：用 45° 斜纹标出没抓到的屏（design.md §5 S08）。 */
function drawHatch(
  context: CanvasRenderingContext2D,
  width: number,
  top: number,
  height: number,
): void {
  if (height <= 0) return;
  context.save();
  context.beginPath();
  context.rect(0, top, width, height);
  context.clip();
  context.fillStyle = "#D9CFB8";
  context.fillRect(0, top, width, height);
  context.strokeStyle = "rgba(34, 31, 24, .22)";
  context.lineWidth = 1;
  for (let x = -height; x < width + height; x += 12) {
    context.beginPath();
    context.moveTo(x, top + height);
    context.lineTo(x + height, top);
    context.stroke();
  }
  context.restore();
}

export async function renderLongImage(input: {
  frames: FrameMeta[];
  blobs: Blob[];
  overlapPx: number;
  region: Rect | null;
  overflow: "split" | "clip";
}): Promise<RenderedImage> {
  const layout = computeStitchLayout(input.frames, input.overlapPx);
  if (input.frames.length === 0 || input.blobs.length === 0) {
    return { blobs: [], width: 0, height: 0, gaps: [], layout, segmentCount: 0 };
  }

  const dpr = input.frames[0]!.dpr || 1;
  const crop = input.region
    ? {
        x: Math.max(0, Math.round(input.region.x * dpr)),
        y: Math.max(0, Math.round(input.region.y * dpr)),
        width: Math.min(layout.width, Math.max(1, Math.round(input.region.width * dpr))),
        height: Math.min(layout.height, Math.max(1, Math.round(input.region.height * dpr))),
      }
    : { x: 0, y: 0, width: layout.width, height: layout.height };
  const width = Math.max(1, Math.min(layout.width - crop.x, crop.width));
  const height = Math.max(1, Math.min(layout.height - crop.y, crop.height));

  const bitmaps = await Promise.all(
    input.blobs.slice(0, input.frames.length).map((blob) => createImageBitmap(blob)),
  );
  const segments = splitIntoSegments(height, layout.maxSegmentHeight);
  const useSegments = input.overflow === "clip" ? segments.slice(0, 1) : segments;

  const blobs: Blob[] = [];
  try {
    for (const segment of useSegments) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = Math.max(1, segment.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("无法创建画布");
      context.fillStyle = "#EDE6D6";
      context.fillRect(0, 0, width, canvas.height);

      for (const gap of layout.gaps) {
        drawHatch(
          context,
          width,
          Math.round(gap.from * dpr) - crop.y - segment.top,
          Math.round((gap.to - gap.from) * dpr),
        );
      }

      for (const placement of layout.placements) {
        const bitmap = bitmaps[placement.index];
        if (!bitmap) continue;
        const sourceY = Math.min(placement.sourceY, bitmap.height);
        const sourceHeight = Math.min(placement.sourceHeight, bitmap.height - sourceY);
        if (sourceHeight <= 0) continue;
        const destY = placement.destY - crop.y - segment.top;
        if (destY + sourceHeight < 0 || destY > canvas.height) continue;
        context.drawImage(
          bitmap,
          0,
          sourceY,
          bitmap.width,
          sourceHeight,
          -crop.x,
          destY,
          bitmap.width,
          sourceHeight,
        );
      }
      blobs.push(await canvasToBlob(canvas));
    }
  } finally {
    for (const bitmap of bitmaps) bitmap.close();
  }

  return {
    blobs,
    width,
    height: useSegments.reduce((total, segment) => total + segment.height, 0),
    gaps: layout.gaps,
    layout,
    segmentCount: useSegments.length,
  };
}
