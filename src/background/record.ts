import { MSG, send, sendToTab } from "../shared/messages";
import type {
  CountdownPayload,
  RecStartPayload,
  RecStartedReply,
  RecordDonePayload,
} from "../shared/messages";
import type { Rect, RecordSource } from "../shared/types";
import { makeId } from "../shared/db";
import { frameRateNote, qualityNote, resolveAudioPlan } from "../recorder/audio-plan";
import { loadSettings, recordBitrate } from "../shared/settings";
import { setRecordingBadge } from "./badge";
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
  } catch {
    return false;
  }
}

/** 真正开始录制。rect 为视口坐标（框选裁切用），标签页 / 屏幕来源时为 null。 */
export async function beginRecord(
  tabId: number,
  source: RecordSource,
  rect: Rect | null,
  dpr: number,
): Promise<{ started: boolean; reason?: string }> {
  const itemId = makeId();
  session.tabId = tabId;
  session.itemId = itemId;
  const current = () => session.itemId === itemId;
  const cancelled = { started: false, reason: "录制已取消" };
  const rejectStart = async (reason: string) => {
    if (!current()) return cancelled;
    resetSession();
    await fail(reason);
    return { started: false, reason };
  };
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return rejectStart("标签页已经关闭，请重新开始");
  if (!current()) return cancelled;
  const settings = await loadSettings().catch(() => null);
  if (!settings) return rejectStart("无法读取录制设置，请重试");
  if (!current()) return cancelled;
  if (!(await ensureOffscreen())) return rejectStart("录制后台不可用，请重新加载扩展");
  if (!current()) return cancelled;

  let streamId: string | null = null;
  if (source === "tab" || source === "region") {
    try {
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    } catch (error) {
      return rejectStart(`拿不到标签页画面：${String(error)}`);
    }
  }
  if (!current()) return cancelled;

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

  session.state = "starting";
  session.tabId = tabId;
  session.itemId = itemId;
  session.startedAt = Date.now();
  session.elapsedMs = 0;
  session.progress = null;
  session.lastError = null;
  session.selectionId = null;
  await broadcast();

  if (!current()) return cancelled;
  const reply = await send<RecStartPayload, RecStartedReply>(MSG.REC_START, payload).catch(
    () => null,
  );
  if (!current()) {
    // 原页已关闭。旧回复不能覆写下一次任务，只能清理自己的资源。
    if (reply?.started) await send(MSG.REC_DISCARD, { itemId }).catch(() => {});
    return cancelled;
  }
  if (!reply?.started) return rejectStart(reply?.reason ?? "录制没能开始");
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
  session.recordNote = warning ? `${note} · ${warning}` : note;
  session.showClicks = settings.showClicks;
  if (settings.countdownSec > 0) {
    session.state = "countdown";
    session.secondsLeft = settings.countdownSec;
    await broadcast();
  } else {
    await showRecording();
  }
  return { started: true };
}

async function showRecording(): Promise<void> {
  session.state = "recording";
  session.startedAt = Date.now();
  session.secondsLeft = 0;
  setRecordingBadge(true);
  await broadcast();
  if (session.tabId !== null)
    await sendToTab(session.tabId, MSG.PAGE_HUD, {
      kind: "record",
      state: "running",
      elapsedMs: 0,
      note: session.recordNote,
      showClicks: session.showClicks,
    });
}

export async function countdown(payload: CountdownPayload): Promise<void> {
  if (
    session.itemId !== payload.itemId ||
    session.tabId === null ||
    (session.state !== "starting" && session.state !== "countdown")
  )
    return;
  session.secondsLeft = payload.secondsLeft;
  if (payload.secondsLeft === 0) await showRecording();
  else await broadcast();
  if (session.tabId !== null) await sendToTab(session.tabId, MSG.PAGE_COUNTDOWN, payload);
}

export async function stopRecord(): Promise<void> {
  if (session.state !== "recording" && session.state !== "paused") return;
  if (session.state === "recording") session.elapsedMs += Date.now() - session.startedAt;
  session.state = "saving";
  setRecordingBadge(false);
  if (session.tabId !== null)
    await sendToTab(session.tabId, MSG.PAGE_HUD, { kind: "record", state: "done" });
  const reply = await send<undefined, { ok: boolean }>(MSG.REC_STOP);
  if (!reply?.ok) {
    await failRecord("录制后台已断开，请检查全部结果");
    return;
  }
  await broadcast();
}

export async function pauseRecord(): Promise<void> {
  if (session.state !== "recording") return;
  session.elapsedMs += Date.now() - session.startedAt;
  session.startedAt = Date.now();
  session.state = "paused";
  setRecordingBadge(false);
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
  setRecordingBadge(true);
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
  session.state = "saving";
  await send(MSG.REC_DISCARD, { itemId: session.itemId });
  if (session.tabId !== null) {
    await sendToTab(session.tabId, MSG.PAGE_HUD, { kind: "record", state: "done", elapsedMs: 0 });
  }
  resetSession();
  await broadcast();
}

export async function finishRecord(payload: RecordDonePayload): Promise<void> {
  if (session.itemId !== payload.itemId) return;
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
  resetSession();
  await fail(reason);
}
