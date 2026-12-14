/**
 * 长截图的纯几何计算。不碰 DOM、不碰 chrome API，可以直接单测。
 * 所有输入输出都用 CSS px 描述位置，用设备 px 描述像素。
 */

import {
  CANVAS_MAX_AREA,
  CANVAS_MAX_SIDE,
  type FrameMeta,
  type Gap,
  type Rect,
} from "../shared/types";

export interface ScrollPlan {
  /** 每次滚动的步长（CSS px）。 */
  step: number;
  /** 逐帧的 scrollTop。 */
  positions: number[];
  /** 文档总高度（CSS px）。 */
  docHeight: number;
  /** 视口高度（CSS px）。 */
  viewportHeight: number;
}

export function buildScrollPlan(input: {
  docHeight: number;
  viewportHeight: number;
  overlapPx: number;
  /** 框选长图从框顶开始滚，而不是从 0 开始。 */
  startY?: number;
  maxFrames?: number;
}): ScrollPlan {
  const docHeight = Math.max(1, Math.floor(input.docHeight));
  const viewportHeight = Math.max(1, Math.min(Math.floor(input.viewportHeight), docHeight));
  const overlap = clamp(Math.floor(input.overlapPx), 0, viewportHeight - 1);
  const step = Math.max(1, viewportHeight - overlap);
  const last = Math.max(0, docHeight - viewportHeight);
  const startY = clamp(Math.floor(input.startY ?? 0), 0, last);
  const positions: number[] = [];

  for (let y = startY; y < last; y += step) {
    positions.push(y);
    if (input.maxFrames !== undefined && positions.length >= input.maxFrames) {
      return { step, positions, docHeight, viewportHeight };
    }
  }
  if (positions.length === 0 || positions[positions.length - 1] !== last) positions.push(last);
  return { step, positions, docHeight, viewportHeight };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 把拖出来的框限制在文档内，并给一个最小尺寸，避免 0×0 的框。 */
export function normalizeRect(
  start: { x: number; y: number },
  end: { x: number; y: number },
  bounds: { width: number; height: number },
  minSize = 24,
): Rect | null {
  const x0 = clamp(Math.min(start.x, end.x), 0, bounds.width);
  const y0 = clamp(Math.min(start.y, end.y), 0, bounds.height);
  const x1 = clamp(Math.max(start.x, end.x), 0, bounds.width);
  const y1 = clamp(Math.max(start.y, end.y), 0, bounds.height);
  let width = Math.round(x1 - x0);
  let height = Math.round(y1 - y0);
  if (width < minSize || height < minSize) return null;
  width = Math.min(width, Math.round(bounds.width - x0));
  height = Math.min(height, Math.round(bounds.height - y0));
  return { x: Math.round(x0), y: Math.round(y0), width, height };
}

export interface Placement {
  index: number;
  /** 从这一帧图像里取的起始行（设备 px）。 */
  sourceY: number;
  /** 取多少行（设备 px）。 */
  sourceHeight: number;
  /** 贴到成品画布的哪一行（设备 px）。 */
  destY: number;
}

export interface StitchLayout {
  width: number;
  height: number;
  placements: Placement[];
  gaps: Gap[];
  /** 是否触发了 canvas 上限，需要分段。 */
  exceedsCanvas: boolean;
  /** 单次能画的最大高度（设备 px）。 */
  maxSegmentHeight: number;
}

/**
 * 计算每帧在成品里的位置。
 *
 * 相邻帧有 overlapPx 的重叠带，各自让出一半：上一帧砍掉尾部一半，
 * 下一帧砍掉头部一半。这样既消掉接缝，也避免吸顶栏在每一帧重复出现。
 * 首尾不裁，保证不丢内容。
 */
export function computeStitchLayout(frames: FrameMeta[], overlapPx: number): StitchLayout {
  if (frames.length === 0) {
    return {
      width: 0,
      height: 0,
      placements: [],
      gaps: [],
      exceedsCanvas: false,
      maxSegmentHeight: 0,
    };
  }

  const dpr = frames[0]!.dpr || 1;
  const width = Math.max(...frames.map((frame) => frame.width));
  const last = frames[frames.length - 1]!;
  const docBottomCss = last.docY + last.viewportHeight;
  const height = Math.max(1, Math.round(docBottomCss * dpr));
  const half = Math.max(0, Math.floor(overlapPx / 2));
  const placements: Placement[] = [];
  const gaps: Gap[] = [];

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i]!;
    const cropTopCss = i === 0 ? 0 : half;
    const cropBottomCss = i === frames.length - 1 ? 0 : half;
    const sourceY = Math.max(0, Math.round(cropTopCss * frame.dpr));
    const wanted = Math.round((frame.viewportHeight - cropTopCss - cropBottomCss) * frame.dpr);
    const sourceHeight = Math.max(0, Math.min(wanted, frame.height - sourceY));
    placements.push({
      index: i,
      sourceY,
      sourceHeight,
      destY: Math.round((frame.docY + cropTopCss) * frame.dpr),
    });

    if (i > 0) {
      const previous = frames[i - 1]!;
      const previousEnd = previous.docY + previous.viewportHeight;
      if (frame.docY > previousEnd + 1) {
        gaps.push({ afterFrame: i - 1, from: previousEnd, to: frame.docY });
      }
    }
  }

  const maxSegmentHeight = Math.max(
    1,
    Math.min(CANVAS_MAX_SIDE, Math.floor(CANVAS_MAX_AREA / Math.max(1, width))),
  );
  const exceedsCanvas =
    height > CANVAS_MAX_SIDE || width * height > CANVAS_MAX_AREA || width > CANVAS_MAX_SIDE;

  return { width, height, placements, gaps, exceedsCanvas, maxSegmentHeight };
}

/** 超高页面按高度切成若干段，保证每段都不撞 canvas 上限。 */
export function splitIntoSegments(
  height: number,
  maxSegmentHeight: number,
): Array<{ top: number; height: number }> {
  if (height <= 0 || maxSegmentHeight <= 0) return [];
  const segments: Array<{ top: number; height: number }> = [];
  for (let top = 0; top < height; top += maxSegmentHeight) {
    segments.push({ top, height: Math.min(maxSegmentHeight, height - top) });
  }
  return segments;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 文档中的框顶与能滚到的最远位置是两个量，后者只限制滚动计划。 */
export function captureRegion(
  rect: Rect,
  docHeight: number,
  viewportWidth: number,
  scrollX: number,
): Rect {
  const x = clamp(Math.round(rect.x - scrollX), 0, viewportWidth - 1);
  const y = clamp(rect.y, 0, docHeight - 1);
  return { x, y, width: Math.min(rect.width, viewportWidth - x), height: docHeight - y };
}

/** 拼图和结果元数据共用同一设备像素范围，提前停止时只算已抓到的高度。 */
export function outputBounds(
  layout: Pick<StitchLayout, "width" | "height">,
  region: Rect | null,
  dpr: number,
): Rect {
  if (!region) return { x: 0, y: 0, width: layout.width, height: layout.height };
  const x = Math.max(0, Math.round(region.x * dpr));
  const y = Math.max(0, Math.round(region.y * dpr));
  return {
    x,
    y,
    width: Math.max(0, Math.min(layout.width - x, Math.round(region.width * dpr))),
    height: Math.max(0, Math.min(layout.height - y, Math.round(region.height * dpr))),
  };
}

/** 只从框内取缩略图，首帧与选区没有交集时回退到图标。 */
export function thumbnailBounds(region: Rect, frame: FrameMeta): Rect | null {
  const { dpr } = frame;
  const x = Math.max(0, Math.ceil(region.x * dpr));
  const y = Math.max(0, Math.ceil((region.y - frame.docY) * dpr));
  const width = Math.min(frame.width, Math.floor((region.x + region.width) * dpr)) - x;
  const height =
    Math.min(frame.height, Math.floor((region.y + region.height - frame.docY) * dpr)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function progressPercent(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return clamp(Math.round((done / total) * 100), 0, 100);
}
