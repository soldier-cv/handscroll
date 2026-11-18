import { MSG, send, sendToTab } from "../shared/messages";
import type { RecStartPayload, RecStartedReply, RecordDonePayload } from "../shared/messages";
import type { Rect, RecordSource } from "../shared/types";
import { makeId } from "../shared/db";
import { frameRateNote, qualityNote, resolveAudioPlan } from "../recorder/audio-plan";
import { loadSettings, recordBitrate } from "../shared/settings";
import { setRecordingBadge } from "./badge";
import { activeTab, ensureInjected } from "./capture";
import { broadcast, fail, resetSession, session } from "./session";

/** offscreen document 是唯一能长期持有 MediaStream 的地方（service worker 不行）。 */
export async function ensureOffscreen(): Promise<boolean> {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
    });
    if (contexts.length > 0) return true;
  } catch {
    // 老版本没有 getContexts，直接尝试创建，重复时忽略错误
  }
  try {
    await chrome.offscreen.createDocument({
      url: chrome.runtime.getURL("offscreen.html"),
      reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.DISPLAY_MEDIA],
      justification: "在本机持有标签页 / 屏幕的 MediaStream 并录制成本地文件，不上传任何内容",
    });
    return true;
  } catch (error) {
    await fail(`无法创建录制后台：${String(error)}`);
    return false;
  }
}

/**
 * 发起一次录制。框选来源只进入选择态，真正的录制等 bg:regionResult 回来再走
 * beginRecord，让弹窗先关掉、用户直接在页面上拖框。
 */
export async function startRecord(
  source: RecordSource,
): Promise<{ started: boolean; reason?: string }> {
  if (session.state !== "idle") return { started: false, reason: "已有进行中的任务" };
  const tab = await activeTab();
  if (!tab?.id || !tab.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url)) {
    await fail("这个页面不能录制（浏览器内部页面）");
    return { started: false, reason: "这个页面不能录制" };
  }
  if (!(await ensureInjected(tab.id))) return { started: false, reason: "注入失败" };

  if (source === "region") {
    session.state = "selecting";
    session.tabId = tab.id;
    session.itemId = null;
    session.progress = null;
    session.lastError = null;
    session.pending = { kind: "record", source };
    await broadcast();
    void sendToTab(tab.id, MSG.PAGE_SELECT_REGION, { mode: "record" });
    return { started: true };
  }
  return beginRecord(tab.id, source, null, 1);
}

/** 真正开始录制。rect 为视口坐标（框选裁切用），标签页 / 屏幕来源时为 null。 */
export async function beginRecord(
  tabId: number,
  source: RecordSource,
  rect: Rect | null,
  dpr: number,
): Promise<{ started: boolean; reason?: string }> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) {
    await fail("标签页已经关闭，请重新开始");
    resetSession();
    await broadcast();
    return { started: false, reason: "标签页已经关闭" };
  }

  const settings = await loadSettings();
  if (!(await ensureOffscreen())) return { started: false, reason: "录制后台不可用" };

  let streamId: string | null = null;
  if (source === "tab" || source === "region") {
    try {
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    } catch (error) {
      await fail(`拿不到标签页画面：${String(error)}`);
      resetSession();
      await broadcast();
      return { started: false, reason: "拿不到标签页画面" };
    }
  }

  const itemId = makeId();
  const payload: RecStartPayload = {
    itemId,
    source,
    streamId,
    rect,
    audio: settings.audio,
    bitrate: recordBitrate(settings.quality),
    frameRate: settings.frameRate,
    title: tab.title?.trim() || "未命名页面",
    dpr: dpr || 1,
    countdownSec: settings.countdownSec,
    autoStopSec: settings.autoStopMin * 60,
    format: settings.videoFormat,
    quickMode: settings.quickMode,
  };

  session.state = "recording";
  session.tabId = tabId;
  session.itemId = itemId;
  session.startedAt = Date.now();
  session.elapsedMs = 0;
  session.progress = null;
  session.lastError = null;
  session.pending = null;
  await broadcast();

  const reply = await send<RecStartPayload, RecStartedReply>(MSG.REC_START, payload);
  if (!reply?.started) {
    session.elapsedMs = 0;
    resetSession();
    await fail(reply?.reason ?? "录制没能开始");
    return { started: false, reason: reply?.reason ?? "录制没能开始" };
  }
  // 确认真的录上了才亮角标，避免选择器取消 / 系统选择器失败时闪一下。
  setRecordingBadge(true);

  const plan = resolveAudioPlan(source, settings.audio);
  const sourceLabel = source === "screen" ? "整屏" : source === "region" ? "框选" : "标签页";
  const note = [
    sourceLabel,
    frameRateNote(source, settings.frameRate),
    qualityNote(settings.quality),
    plan.label,
  ].join(" · ");
  // FR-R12 / P9：没录到声音要当场说明，不静默产出无声视频
  const warning = reply.warnings?.join("；") ?? "";
  await sendToTab(tabId, MSG.PAGE_HUD, {
    kind: "record",
    state: "running",
    elapsedMs: 0,
    note: warning ? `${note} · ${warning}` : note,
    showClicks: settings.showClicks,
  });
  return { started: true };
}

export async function stopRecord(): Promise<void> {
  if (session.state !== "recording" && session.state !== "paused") return;
  session.elapsedMs += Date.now() - session.startedAt;
  session.startedAt = Date.now();
  void send(MSG.REC_STOP);
  await broadcast();
}

export async function pauseRecord(): Promise<void> {
  if (session.state !== "recording") return;
  session.elapsedMs += Date.now() - session.startedAt;
  session.startedAt = Date.now();
  session.state = "paused";
  void send(MSG.REC_PAUSE);
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, {
      kind: "record",
      state: "paused",
      elapsedMs: session.elapsedMs,
    });
  }
  await broadcast();
}

export async function resumeRecord(): Promise<void> {
  if (session.state !== "paused") return;
  session.startedAt = Date.now();
  session.state = "recording";
  void send(MSG.REC_RESUME);
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, {
      kind: "record",
      state: "running",
      elapsedMs: session.elapsedMs,
    });
  }
  await broadcast();
}

export async function discardRecord(): Promise<void> {
  void send(MSG.REC_DISCARD);
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, { kind: "record", state: "done", elapsedMs: 0 });
  }
  resetSession();
  await broadcast();
}

export async function finishRecord(payload: RecordDonePayload): Promise<void> {
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, {
      kind: "record",
      state: "done",
      elapsedMs: session.elapsedMs,
    });
  }
  const id = payload.itemId;
  resetSession();
  await broadcast();
  if (payload.quickMode) {
    // 快速模式：offscreen 已经把文件下载到本地，结果仍留在 IndexedDB 里可在「全部结果」打开。
    return;
  }
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`result.html?id=${encodeURIComponent(id)}`),
  });
}

export async function failRecord(reason: string): Promise<void> {
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, {
      kind: "record",
      state: "error",
      elapsedMs: session.elapsedMs,
      note: reason,
    });
  }
  await fail(reason);
  resetSession();
  await broadcast();
}
