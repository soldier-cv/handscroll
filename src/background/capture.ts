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
import { dataUrlToBlob, makeId, putItem } from "../shared/db";
import { loadSettings, presetConfig } from "../shared/settings";
import { computeStitchLayout } from "../capture/geometry";
import { broadcast, session, resetSession, fail } from "./session";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function activeTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

/** activeTab + scripting 按需注入，安装时不要 <all_urls> 常驻权限。 */
export async function ensureInjected(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["injected.js"] });
    return true;
  } catch (error) {
    await fail(`无法在当前页面注入采集脚本：${String(error)}`);
    return false;
  }
}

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

  const settings = await loadSettings();
  const { settleMs, overlapPx } = presetConfig(settings);
  let rect: Rect | null = null;

  if (mode === "region") {
    const reply = await sendToTab<{ mode: "capture" | "record" }, { rect: Rect | null }>(
      tab.id,
      MSG.PAGE_SELECT_REGION,
      { mode: "capture" },
    );
    if (!reply?.rect) {
      return { started: false, reason: "已取消框选" };
    }
    rect = reply.rect;
  }

  session.state = "capturing";
  session.tabId = tab.id;
  session.itemId = makeId();
  session.startedAt = Date.now();
  session.elapsedMs = 0;
  session.progress = { done: 0, total: 1, width: 0, height: 0 };
  session.frameBlobs = [];
  session.framesMeta = [];
  session.overlapPx = overlapPx;
  session.lastGrabAt = 0;
  session.lastError = null;
  await broadcast();

  const payload: PageStartCapturePayload = {
    rect,
    preset: settings.preset,
    settleMs,
    overlapPx,
    sticky: settings.sticky,
    overflow: settings.overflow,
    title: tab.title?.trim() || "未命名页面",
  };
  await sendToTab(tab.id, MSG.PAGE_START_CAPTURE, payload);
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
