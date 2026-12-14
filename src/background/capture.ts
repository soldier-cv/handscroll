import { MSG, sendToTab } from "../shared/messages";
import type {
  CaptureDonePayload,
  CaptureProgressPayload,
  PageStartCapturePayload,
} from "../shared/messages";
import { MIN_FRAME_INTERVAL_MS, type FrameMeta, type Rect, type StoredItem } from "../shared/types";
import { dataUrlToBlob, makeId, putItem, putThumb } from "../shared/db";
import { captureConfig, loadSettings } from "../shared/settings";
import { computeStitchLayout, outputBounds, thumbnailBounds } from "../capture/geometry";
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
  session.selectionId = null;
  await broadcast();

  const payload: PageStartCapturePayload = {
    itemId: session.itemId,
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
  const itemId = session.itemId;
  const wait = MIN_FRAME_INTERVAL_MS - (Date.now() - session.lastGrabAt);
  if (wait > 0) await delay(wait);
  try {
    if (session.itemId !== itemId) return { ok: false };
    const tab = await chrome.tabs.get(session.tabId);
    if (!tab.active) {
      // captureVisibleTab 只能拍当前可见的标签页；切走时明确留缺口，不静默拍错页面
      return { ok: false, reason: "标签页已切到后台，请保持它在前台" };
    }
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const blob = await dataUrlToBlob(dataUrl);
    if (session.itemId !== itemId) return { ok: false };
    session.frameBlobs.push(blob);
    session.framesMeta.push(meta);
    session.lastGrabAt = Date.now();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}

export async function cancelCapture(): Promise<void> {
  if (session.state !== "capturing" || session.tabId === null) return;
  const id = session.itemId;
  const reply = await sendToTab<undefined, { ok: boolean }>(session.tabId, MSG.PAGE_CANCEL);
  if (!reply?.ok && session.itemId === id) {
    resetSession();
    await fail("原网页已关闭或刷新，采集已中断");
  }
}

export async function finishCapture(done: CaptureDonePayload): Promise<{ id: string | null }> {
  if (session.state !== "capturing" || done.itemId !== session.itemId) return { id: null };
  session.state = "saving";
  await broadcast();
  const frames = session.framesMeta;
  const blobs = session.frameBlobs.slice(0, frames.length);
  if (frames.length === 0) {
    resetSession();
    if (done.cancelled) await broadcast();
    else await fail("没有截到画面，请保持原网页在前台再试");
    return { id: null };
  }

  const layout = computeStitchLayout(frames, session.overlapPx);
  const region = done.region;
  const dpr = frames[0]!.dpr || 1;
  const { width, height } = outputBounds(layout, region, dpr);
  if (!width || !height) {
    resetSession();
    await fail("没有截到框内内容，请回原网页重新框选");
    return { id: null };
  }
  const size = blobs.reduce((total, blob) => total + blob.size, 0);
  const item: StoredItem = {
    id: session.itemId ?? makeId(),
    kind: "image",
    name: done.title,
    createdAt: Date.now(),
    width,
    height,
    regionThumbCropped: Boolean(region),
    overlapPx: session.overlapPx,
    overflow: done.overflow,
    interrupted: done.cancelled,
    failedFrames: done.failedFrames,
    blobs,
    frames,
    gaps: layout.gaps,
    region,
    size,
    mime: "image/png",
  };
  try {
    await putItem(item);
  } catch {
    resetSession();
    await fail("保存失败，请检查本地空间后回原网页重试");
    return { id: null };
  }
  const crop = region ? thumbnailBounds(region, frames[0]!) : null;
  if (blobs[0] && (!region || crop)) {
    const thumb = await imageThumb(blobs[0], crop ?? undefined);
    if (thumb) await putThumb(item.id, thumb).catch(() => {});
  }

  const id = item.id;
  resetSession();
  await broadcast();
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`result.html?id=${encodeURIComponent(id)}`),
  });
  return { id };
}
