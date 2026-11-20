import { MSG, sendToTab } from "../shared/messages";
import type {
  CaptureDonePayload,
  CaptureProgressPayload,
  PageStartCapturePayload,
} from "../shared/messages";
import {
  CANVAS_MAX_AREA,
  MIN_FRAME_INTERVAL_MS,
  type FrameMeta,
  type Rect,
  type StoredItem,
} from "../shared/types";
import { dataUrlToBlob, makeId, putItem, putThumb } from "../shared/db";
import { captureConfig, loadSettings } from "../shared/settings";
import { computeStitchLayout } from "../capture/geometry";
import { imageThumb } from "../capture/thumbnail";
import { broadcast, session, resetSession, fail } from "./session";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function activeTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

/**
 * activeTab + scripting 按需注入，安装时不要 <all_urls> 常驻权限。
 *
 * executeScript 返回后，页内脚本的消息监听器不一定已经就绪；紧接着 sendMessage
 * 可能因为「接收端不存在」直接丢消息（框选点了没反应的根因之一）。这里用 ping/ack
 * 做一次握手，确认监听器真的活了再往下走。
 */
export async function ensureInjected(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["injected.js"] });
  } catch (error) {
    await fail(`无法在当前页面注入采集脚本：${String(error)}`);
    return false;
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const reply = await sendToTab<undefined, { ok: boolean }>(tabId, MSG.PAGE_PING);
    if (reply?.ok) return true;
    await delay(60);
  }
  await fail("采集脚本没有响应，请再点一次");
  return false;
}

/**
 * 发起一次采集。框选模式下只负责进入选择态并把「接下来要截长图」记下来，
 * 真正的采集等 bg:regionResult 回来再走 beginCapture —— 这样弹窗可以立刻关闭，
 * 用户能马上在页面上拖框，不会被弹窗的生命周期卡住。
 */
export async function startCapture(
  mode: "full" | "region",
): Promise<{ started: boolean; reason?: string }> {
  if (session.state !== "idle") {
    return { started: false, reason: "已有进行中的任务" };
  }
  const tab = await activeTab();
  if (!tab?.id || !tab.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url)) {
    await fail("这个页面不能采集（浏览器内部页面）");
    return { started: false, reason: "这个页面不能采集" };
  }
  if (!(await ensureInjected(tab.id))) return { started: false, reason: "注入失败" };

  if (mode === "region") {
    session.state = "selecting";
    session.tabId = tab.id;
    session.itemId = null;
    session.progress = null;
    session.lastError = null;
    session.pending = { kind: "capture" };
    await broadcast();
    void sendToTab(tab.id, MSG.PAGE_SELECT_REGION, { mode: "capture" });
    return { started: true };
  }
  return beginCapture(tab.id, null);
}

/** 真正开始滚动采集；rect 为文档坐标（框选时由页内脚本换算），整页时为 null。 */
export async function beginCapture(
  tabId: number,
  rect: Rect | null,
): Promise<{ started: boolean; reason?: string }> {
  const settings = await loadSettings();
  const { settleMs, overlapPx } = captureConfig(settings);
  const tab = await chrome.tabs.get(tabId).catch(() => null);

  session.state = "capturing";
  session.tabId = tabId;
  session.itemId = makeId();
  session.startedAt = Date.now();
  session.elapsedMs = 0;
  session.progress = { done: 0, total: 1, width: 0, height: 0 };
  session.frameBlobs = [];
  session.framesMeta = [];
  session.overlapPx = overlapPx;
  session.lastGrabAt = 0;
  session.lastError = null;
  session.pending = null;
  await broadcast();

  const payload: PageStartCapturePayload = {
    rect,
    settleMs,
    overlapPx,
    sticky: settings.sticky,
    overflow: settings.overflow,
    title: tab?.title?.trim() || "未命名页面",
  };
  const reply = await sendToTab<PageStartCapturePayload, { started: boolean }>(
    tabId,
    MSG.PAGE_START_CAPTURE,
    payload,
  );
  if (!reply?.started) {
    await fail("采集没能开始，请再试一次");
    resetSession();
    await broadcast();
    return { started: false, reason: "采集没能开始" };
  }
  return { started: true };
}

export async function updateProgress(payload: CaptureProgressPayload): Promise<void> {
  session.progress = payload;
  await broadcast();
}

/** content 藏好覆盖层后才会请求抓帧；这里只负责截图与落库前的累积。 */
export async function grabFrame(meta: FrameMeta): Promise<{ ok: boolean; reason?: string }> {
  if (session.state !== "capturing" || session.tabId === null) {
    return { ok: false, reason: "没有进行中的采集" };
  }
  const wait = MIN_FRAME_INTERVAL_MS - (Date.now() - session.lastGrabAt);
  if (wait > 0) await delay(wait);
  try {
    const tab = await chrome.tabs.get(session.tabId);
    if (!tab.active) {
      // captureVisibleTab 只能拍当前可见的标签页；切走时明确留缺口，不静默拍错页面
      return { ok: false, reason: "标签页已切到后台，请保持它在前台" };
    }
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const blob = await dataUrlToBlob(dataUrl);
    session.frameBlobs.push(blob);
    session.framesMeta.push(meta);
    session.lastGrabAt = Date.now();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}

export async function cancelCapture(): Promise<void> {
  if (session.tabId !== null) await sendToTab(session.tabId, MSG.PAGE_CANCEL);
}

export async function finishCapture(done: CaptureDonePayload): Promise<{ id: string | null }> {
  const frames = session.framesMeta.length > 0 ? session.framesMeta : done.frames;
  const blobs = session.frameBlobs.slice(0, frames.length);
  if (frames.length === 0) {
    await fail("一帧都没抓到，可能是页面禁止截图");
    resetSession();
    await broadcast();
    return { id: null };
  }

  const layout = computeStitchLayout(frames, session.overlapPx);
  const region = done.region;
  const dpr = frames[0]!.dpr || 1;
  const width = region ? Math.min(layout.width, Math.round(region.width * dpr)) : layout.width;
  const height = region ? Math.min(layout.height, Math.round(region.height * dpr)) : layout.height;
  const size = blobs.reduce((total, blob) => total + blob.size, 0);
  const name = done.cancelled ? `${done.title} · 已取消` : done.title;

  const item: StoredItem = {
    id: session.itemId ?? makeId(),
    kind: "image",
    name,
    createdAt: Date.now(),
    width: Math.max(1, width),
    height: Math.max(1, Math.min(height, Math.floor(CANVAS_MAX_AREA / Math.max(1, width)))),
    blobs,
    frames,
    gaps: layout.gaps,
    region,
    size,
    mime: "image/png",
  };
  try {
    await putItem(item);
    if (blobs[0]) {
      const thumb = await imageThumb(blobs[0]);
      if (thumb) await putThumb(item.id, thumb);
    }
  } catch (error) {
    await fail(`结果没能保存到本地：${String(error)}`);
  }

  const id = item.id;
  resetSession();
  await broadcast();
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`result.html?id=${encodeURIComponent(id)}`),
  });
  return { id };
}
