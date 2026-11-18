import { MSG, send } from "../shared/messages";
import type { CaptureProgressPayload, SessionState, StatusPayload } from "../shared/messages";
import type { FrameMeta, RecordSource } from "../shared/types";
import { setRecordingBadge } from "./badge";

/** 框选阶段记住「框完之后要做什么」，供 bg:regionResult 回来时接续。 */
export interface PendingAction {
  kind: "capture" | "record";
  source?: RecordSource;
}

/** 一个浏览器同时只有一次采集 / 录制；这是全扩展唯一的会话状态。 */
export interface BackgroundSession {
  state: SessionState;
  itemId: string | null;
  tabId: number | null;
  startedAt: number;
  elapsedMs: number;
  progress: CaptureProgressPayload | null;
  /** 图像：逐帧 Blob，落库前只在内存里。 */
  frameBlobs: Blob[];
  framesMeta: FrameMeta[];
  overlapPx: number;
  lastGrabAt: number;
  lastError: string | null;
  /** 框选进行中时的待办动作；框选结束（成功或取消）后清空。 */
  pending: PendingAction | null;
}

export const session: BackgroundSession = {
  state: "idle",
  itemId: null,
  tabId: null,
  startedAt: 0,
  elapsedMs: 0,
  progress: null,
  frameBlobs: [],
  framesMeta: [],
  overlapPx: 80,
  lastGrabAt: 0,
  lastError: null,
  pending: null,
};

export function resetSession(): void {
  session.state = "idle";
  session.itemId = null;
  session.tabId = null;
  session.startedAt = 0;
  session.elapsedMs = 0;
  session.progress = null;
  session.frameBlobs = [];
  session.framesMeta = [];
  session.lastGrabAt = 0;
  session.lastError = null;
  session.pending = null;
  // 所有结束路径（完成 / 丢弃 / 失败 / 标签页关闭）都走这里，角标单点清除。
  setRecordingBadge(false);
}

export async function status(): Promise<StatusPayload> {
  const elapsed =
    session.state === "recording" || session.state === "paused"
      ? session.elapsedMs + (session.state === "recording" ? Date.now() - session.startedAt : 0)
      : session.elapsedMs;
  return {
    state: session.state,
    elapsedMs: elapsed,
    progress: session.progress,
    itemId: session.itemId,
  };
}

/** 状态常驻：任何变化都推给所有扩展页面，弹窗打开时也能立刻显示正确的屏。 */
export async function broadcast(): Promise<void> {
  const payload = await status();
  void send(MSG.STATE_CHANGED, payload);
}

export async function fail(message: string): Promise<void> {
  session.lastError = message;
  await broadcast();
}
