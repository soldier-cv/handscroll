/** 全局共享的类型与常量。浏览器扩展的每一侧都只依赖这一层，不互相 import。 */

export type CaptureMode = "full" | "region";
export type RecordSource = "tab" | "screen" | "region";
export type AudioMode = "off" | "tab" | "mic" | "mix";
export type RecordQuality = "compact" | "balanced" | "sharp";
export type FrameRate = 30 | 60;
export type StickyMode = "hide" | "keep";

/** CSS 像素矩形，坐标相对文档。 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Settings {
  /** 采集速度百分比 30–100：100 = 原均衡，越小每屏等得越久、重叠越大。 */
  captureSpeed: number;
  /** 吸顶栏：采集时是否临时隐藏。 */
  sticky: StickyMode;
  /** 超高页面：超过 canvas 上限时自动分段，还是截到上限为止。 */
  overflow: "split" | "clip";
  /** 录制默认来源。 */
  recordSource: RecordSource;
  /** off = 不录声音；tab = 页面/系统音频；mic = 只录麦克风旁白；mix = 两者混音。 */
  audio: AudioMode;
  quality: RecordQuality;
  /** 帧率：标签页源跟随页面，屏幕源与框选 canvas 按此值。 */
  frameRate: FrameRate;
  /** 结果保留天数，0 表示不自动清理。 */
  retentionDays: number;
  /** 开始前倒计时秒数，0 表示不倒计时。 */
  countdownSec: 0 | 3;
  /** 自动停止分钟数，0 表示不自动停止。 */
  autoStopMin: 0 | 5 | 10 | 30;
  /** 录制时是否画点击涟漪。 */
  showClicks: boolean;
  /** 视频格式；mp4 只在浏览器支持时真正生效，否则回退 WebM。 */
  videoFormat: "webm" | "mp4";
  /** 快速模式：录制停止后直接下载，不打开结果页。 */
  quickMode: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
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
};

export const CAPTURE_SPEED_MIN = 30;
export const CAPTURE_SPEED_MAX = 100;

/**
 * 速度百分比 → 每屏等待上限 + 重叠带。分段线性，保证：
 *   100% = 原均衡（1500ms / 80px），60% = 原稳定优先（2500ms / 120px），
 *   30% 更慢（4000ms / 150px）。等待仍是上限，实际由自适应等待提前结束。
 */
export function speedConfig(percent: number): { settleMs: number; overlapPx: number } {
  const pct = Math.max(CAPTURE_SPEED_MIN, Math.min(CAPTURE_SPEED_MAX, Math.round(percent)));
  if (pct >= 60) {
    const t = (100 - pct) / 40;
    return { settleMs: Math.round(1500 + t * 1000), overlapPx: Math.round(80 + t * 40) };
  }
  const t = (60 - pct) / 30;
  return { settleMs: Math.round(2500 + t * 1500), overlapPx: Math.round(120 + t * 30) };
}

/** Chrome 的 canvas 硬上限。 */
export const CANVAS_MAX_SIDE = 65535;
export const CANVAS_MAX_AREA = 268_435_456;

/** captureVisibleTab 大约 2 次/秒；预设的最短等待已高于它，这里只作为兜底节流。 */
export const MIN_FRAME_INTERVAL_MS = 500;

/** 一帧采集结果。dataUrl 只在中途流转，落库前转成 Blob。 */
export interface Frame {
  /** 该帧左上角在文档中的 CSS 纵坐标。 */
  docY: number;
  /** 采集时视口的 CSS 高度。 */
  viewportHeight: number;
  /** 图像宽高与设备像素比。 */
  width: number;
  height: number;
  dpr: number;
  dataUrl: string;
}

/** 帧的元信息（不含像素），供纯函数计算拼接位置。 */
export interface FrameMeta {
  docY: number;
  viewportHeight: number;
  width: number;
  height: number;
  dpr: number;
}

export interface Gap {
  /** 缺失发生在第几帧之后。 */
  afterFrame: number;
  /** 文档纵坐标范围。 */
  from: number;
  to: number;
}

export type ItemKind = "image" | "video";

export interface StoredItem {
  id: string;
  kind: ItemKind;
  name: string;
  createdAt: number;
  width: number;
  height: number;
  /** 图像：逐帧 Blob；视频：单个 WebM Blob。 */
  blobs: Blob[];
  /** 图像逐帧元信息。 */
  frames?: FrameMeta[];
  gaps?: Gap[];
  /** 框选长图的裁切范围（设备像素换算前的 CSS px）。 */
  region?: Rect | null;
  /** 老版本直接存了未裁的首屏，列表必须跳过。 */
  regionThumbCropped?: boolean;
  overlapPx?: number;
  overflow?: Settings["overflow"];
  interrupted?: boolean;
  failedFrames?: number;
  durationMs?: number;
  size: number;
  mime: string;
  /** 实际录制来源。 */
  source?: RecordSource;
}

/** 弹窗里"最近"列表用的轻量元数据，不读 Blob。 */
export interface ItemSummary {
  hideThumb?: boolean;
  partial?: boolean;
  id: string;
  kind: ItemKind;
  name: string;
  createdAt: number;
  width: number;
  height: number;
  durationMs?: number;
  size: number;
}

export function summarize(item: StoredItem): ItemSummary {
  return {
    id: item.id,
    hideThumb: Boolean(item.region && !item.regionThumbCropped),
    partial: Boolean(item.interrupted || item.failedFrames || item.gaps?.length),
    kind: item.kind,
    name: item.name,
    createdAt: item.createdAt,
    width: item.width,
    height: item.height,
    durationMs: item.durationMs,
    size: item.size,
  };
}
