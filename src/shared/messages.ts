/**
 * 扩展各上下文之间的消息协议。
 *
 * 前缀就是路由：
 *   ui:  弹窗 / 设置 / 结果页 → background
 *   bg:  injected / offscreen → background
 *   page: background → 指定标签页的 injected 脚本
 *   rec: background → offscreen document
 *   state: background → 所有扩展页面（弹窗、设置、结果）
 *
 * chrome.runtime.sendMessage 会广播给除发送者外的所有扩展上下文，
 * 所以每个监听器只处理自己前缀的消息，其余直接返回 false。
 */

import type {
  AudioMode,
  CaptureMode,
  FrameRate,
  Rect,
  RecordSource,
  StickyMode,
  FrameMeta,
  Gap,
} from "./types";

export const MSG = {
  UI_CAPTURE: "ui:capture",
  UI_RECORD: "ui:record",
  UI_SELECT_REGION: "ui:selectRegion",
  UI_STOP: "ui:stop",
  UI_PAUSE: "ui:pause",
  UI_RESUME: "ui:resume",
  UI_STOP_CAPTURE: "ui:stopCapture",
  UI_DISCARD: "ui:discard",
  UI_LIST: "ui:list",
  UI_STATUS: "ui:status",
  UI_OPEN_OPTIONS: "ui:openOptions",
  UI_OPEN_RESULT: "ui:openResult",
  UI_DELETE: "ui:delete",
  UI_CHECK_UPDATE: "ui:checkUpdate",
  UI_UPDATE_STATUS: "ui:updateStatus",
  UI_RELOAD_EXTENSION: "ui:reloadExtension",

  BG_GRAB_FRAME: "bg:grabFrame",
  BG_CAPTURE_PROGRESS: "bg:captureProgress",
  BG_CAPTURE_DONE: "bg:captureDone",
  BG_REGION_RESULT: "bg:regionResult",
  BG_RECORD_DONE: "bg:recordDone",
  BG_RECORD_ERROR: "bg:recordError",
  BG_COUNTDOWN: "bg:countdown",

  PAGE_PING: "page:ping",
  PAGE_SELECT_REGION: "page:selectRegion",
  PAGE_START_CAPTURE: "page:startCapture",
  PAGE_CANCEL: "page:cancel",
  PAGE_HUD: "page:hud",
  PAGE_COUNTDOWN: "page:countdown",

  REC_START: "rec:start",
  REC_STOP: "rec:stop",
  REC_PAUSE: "rec:pause",
  REC_RESUME: "rec:resume",
  REC_DISCARD: "rec:discard",

  STATE_CHANGED: "state:changed",
  UPDATE_CHANGED: "update:changed",
} as const;

export type MsgType = (typeof MSG)[keyof typeof MSG];

export interface Envelope<P = unknown> {
  type: MsgType | string;
  payload?: P;
}

export interface UiCapturePayload {
  mode: CaptureMode;
}
export interface UiRecordPayload {
  source: RecordSource;
}
export interface PageSelectRegionPayload {
  requestId: string;
  mode: "capture" | "record";
}
/**
 * 框选结果由页内脚本主动回传给 background。
 * 长截图的 rect 已是文档坐标（框选时页面未滚动）；框选录制保持视口坐标。
 */
export interface RegionResultPayload {
  requestId: string;
  mode: "capture" | "record";
  rect: Rect | null;
  dpr: number;
}
export interface PageStartCapturePayload {
  itemId: string;
  rect: Rect | null;
  settleMs: number;
  overlapPx: number;
  sticky: StickyMode;
  overflow: "split" | "clip";
  title: string;
}
export interface GrabFramePayload {
  docY: number;
  viewportHeight: number;
  width: number;
  height: number;
  dpr: number;
}
export interface CaptureDonePayload {
  itemId: string;
  frames: FrameMeta[];
  gaps: Gap[];
  cancelled: boolean;
  failedFrames: number;
  overflow: "split" | "clip";
  title: string;
  region: Rect | null;
}
export interface RecStartPayload {
  itemId: string;
  source: RecordSource;
  streamId: string | null;
  rect: Rect | null;
  audio: AudioMode;
  bitrate: number;
  frameRate: FrameRate;
  title: string;
  /** 框选裁切用的设备像素比，来自被录页面，不再写死 1。 */
  dpr: number;
  /** 开始前的倒计时秒数，0 表示直接开录。 */
  countdownSec: number;
  /** 自动停止秒数，0 表示不自动停止。计时放在 offscreen，避免 service worker 休眠丢定时器。 */
  autoStopSec: number;
  /** 视频格式；不受支持时 offscreen 自动回退 WebM。 */
  format: "webm" | "mp4";
  /** 停止后直接下载，不打开结果页。 */
  quickMode: boolean;
}
/** offscreen 回给 background 的实际录制参数；用户要求了声音却没拿到音轨时要说明。 */
export interface RecStartedReply {
  started: boolean;
  reason?: string;
  audioTracks?: number;
  warnings?: string[];
}
export interface RecordDonePayload {
  itemId: string;
  /** 快速模式：offscreen 已经触发下载，后台不再打开结果页。 */
  quickMode: boolean;
  durationMs: number;
  size: number;
  mime: string;
  width: number;
  height: number;
}
export interface RecordErrorPayload {
  itemId: string;
  reason: string;
}
export interface CaptureProgressPayload {
  done: number;
  total: number;
  width: number;
  height: number;
}
export interface HudPayload {
  kind: "capture" | "record";
  state: "running" | "paused" | "done" | "error";
  elapsedMs?: number;
  progress?: CaptureProgressPayload;
  note?: string;
  /** 录制时是否画点击涟漪，来自设置。 */
  showClicks?: boolean;
}

/** 倒计时的一次跳动；secondsLeft <= 0 表示「开始」。 */
export interface CountdownPayload {
  itemId: string;
  secondsLeft: number;
}

export interface ReloadReply {
  ok: boolean;
  reason?: string;
}

export type SessionState =
  "idle" | "starting" | "countdown" | "saving" | "selecting" | "capturing" | "recording" | "paused";

export interface StatusPayload {
  lastError: string | null;
  recordNote: string;
  secondsLeft: number;
  state: SessionState;
  elapsedMs: number;
  progress: CaptureProgressPayload | null;
  itemId: string | null;
}

export function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === "object" && value !== null && typeof (value as Envelope).type === "string"
  );
}

/** 发送一条消息；没有接收者时返回 null 而不是抛错。 */
export async function send<P, R = void>(type: MsgType | string, payload?: P): Promise<R | null> {
  try {
    return (await chrome.runtime.sendMessage({ type, payload } as Envelope<P>)) as R | null;
  } catch (error) {
    const text = String(error);
    if (text.includes("Could not establish connection") || text.includes("No receiving end")) {
      return null;
    }
    throw error;
  }
}

/** 发给某个标签页的 injected 脚本。 */
export async function sendToTab<P, R = void>(
  tabId: number,
  type: MsgType | string,
  payload?: P,
): Promise<R | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, { type, payload } as Envelope<P>)) as R | null;
  } catch {
    return null;
  }
}

/** 注册只处理指定前缀的监听器。未命中的消息返回 false，不占用响应通道。 */
export function onMessages(
  prefixes: readonly string[],
  handler: (
    msg: Envelope<unknown>,
    sender: chrome.runtime.MessageSender,
  ) => unknown | Promise<unknown>,
): void {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isEnvelope(message)) return false;
    if (!prefixes.some((prefix) => message.type.startsWith(prefix))) return false;
    Promise.resolve()
      .then(() => handler(message, sender))
      .then((result) => sendResponse(result ?? null))
      .catch((error) => sendResponse({ error: String(error) }));
    return true;
  });
}

export function isErrorReply(value: unknown): value is { error: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { error?: unknown }).error === "string"
  );
}
