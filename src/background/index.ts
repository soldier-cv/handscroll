import { MSG, onMessages, sendToTab } from "../shared/messages";
import type {
  CaptureDonePayload,
  CaptureProgressPayload,
  CountdownPayload,
  PageSelectRegionPayload,
  RecordDonePayload,
  RecordErrorPayload,
  RegionResultPayload,
  UiCapturePayload,
  UiRecordPayload,
} from "../shared/messages";
import type { FrameMeta, RecordSource } from "../shared/types";
import { makeId, deleteItem, listItems, pruneItems } from "../shared/db";
import { loadSettings } from "../shared/settings";
import {
  activeTab,
  ensureInjected,
  beginCapture,
  grabFrame,
  updateProgress,
  finishCapture,
  cancelCapture,
} from "./capture";
import { checkForUpdate, consumeReopenOptionsFlag, reloadExtension, updateStatus } from "./update";
import {
  countdown,
  beginRecord,
  stopRecord,
  pauseRecord,
  resumeRecord,
  discardRecord,
  finishRecord,
  failRecord,
} from "./record";
import { fail, broadcast, session, status, resetSession } from "./session";

export function bootstrapBackground(): void {
  onMessages(["ui:", "bg:"], async (msg, sender) => {
    switch (msg.type) {
      case MSG.UI_CAPTURE: {
        const payload = (msg.payload ?? {}) as UiCapturePayload;
        return startTask("capture", payload.mode === "region" ? "region" : "tab");
      }
      case MSG.UI_RECORD: {
        const payload = (msg.payload ?? {}) as UiRecordPayload;
        return startTask("record", payload.source ?? "tab");
      }
      case MSG.UI_SELECT_REGION:
        return startTask("select", "region");
      case MSG.UI_STOP:
        await stopRecord();
        return { ok: true };
      case MSG.UI_PAUSE:
        await pauseRecord();
        return { ok: true };
      case MSG.UI_RESUME:
        await resumeRecord();
        return { ok: true };
      case MSG.UI_STOP_CAPTURE:
        if (
          session.state !== "capturing" ||
          session.itemId !== (msg.payload as { itemId?: string })?.itemId
        )
          return { ok: false };
        await cancelCapture();
        return { ok: true };
      case MSG.UI_DISCARD:
        if (
          session.state !== "paused" &&
          session.state !== "recording" &&
          session.state !== "countdown"
        )
          return { ok: false };
        await discardRecord();
        return { ok: true };
      case MSG.UI_LIST: {
        const limit = Number((msg.payload as { limit?: number } | undefined)?.limit ?? 10);
        return { items: await listItems(Math.max(1, Math.min(limit, 50))) };
      }
      case MSG.UI_STATUS:
        return status();
      case MSG.UI_OPEN_OPTIONS:
        await chrome.runtime.openOptionsPage();
        return { ok: true };
      case MSG.UI_OPEN_RESULT: {
        const id = (msg.payload as { id?: string } | undefined)?.id;
        if (id) {
          await chrome.tabs.create({
            url: chrome.runtime.getURL(`result.html?id=${encodeURIComponent(id)}`),
          });
        }
        return { ok: true };
      }
      case MSG.UI_DELETE: {
        const id = (msg.payload as { id?: string } | undefined)?.id;
        if (id) await deleteItem(id);
        return { ok: true };
      }
      case MSG.UI_CHECK_UPDATE: {
        const force = Boolean((msg.payload as { force?: boolean } | undefined)?.force);
        return checkForUpdate(force);
      }
      case MSG.UI_UPDATE_STATUS:
        return updateStatus();
      case MSG.UI_RELOAD_EXTENSION:
        return reloadExtension(session.state);
      case MSG.BG_GRAB_FRAME:
      case MSG.BG_CAPTURE_PROGRESS:
      case MSG.BG_CAPTURE_DONE: {
        if (
          session.state !== "capturing" ||
          sender.tab?.id !== session.tabId ||
          (msg.payload as { itemId: string }).itemId !== session.itemId
        )
          return { ok: false };
        if (msg.type === MSG.BG_GRAB_FRAME) return grabFrame(msg.payload as FrameMeta);
        if (msg.type === MSG.BG_CAPTURE_DONE)
          return finishCapture(msg.payload as CaptureDonePayload);
        await updateProgress(msg.payload as CaptureProgressPayload);
        return { ok: true };
      }
      case MSG.BG_REGION_RESULT:
        return continueAfterRegion(msg.payload as RegionResultPayload, sender.tab?.id);
      case MSG.BG_RECORD_DONE:
        await finishRecord(msg.payload as RecordDonePayload);
        return { ok: true };
      case MSG.BG_RECORD_ERROR:
        if (session.itemId === (msg.payload as RecordErrorPayload).itemId)
          await failRecord((msg.payload as RecordErrorPayload).reason);
        return { ok: true };
      case MSG.BG_COUNTDOWN: {
        await countdown(msg.payload as CountdownPayload);
        return { ok: true };
      }
      default:
        return null;
    }
  });

  chrome.runtime.onInstalled.addListener(() => {
    void (async () => {
      const settings = await loadSettings();
      await pruneItems(settings.retentionDays);
      await broadcast();
    })();
  });

  void consumeReopenOptionsFlag()
    .then((shouldOpen) => {
      if (shouldOpen) return chrome.runtime.openOptionsPage();
    })
    .catch(() => {});

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    void (async () => {
      const settings = await loadSettings();
      await pruneItems(settings.retentionDays);
    })();
  });

  // 页面刷新后旧脚本不能再完成框选或采集，释放任务锁。
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (tabId !== session.tabId || change.status !== "loading") return;
    if (session.state === "selecting" || session.state === "capturing") {
      resetSession();
      void fail("原网页已刷新，请重新开始");
    }
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (session.tabId !== tabId) return;
    if (session.state === "recording" || session.state === "paused") {
      void stopRecord();
      return;
    }
    if (session.state === "countdown") {
      void discardRecord();
      return;
    }
    if (session.state === "saving") return;
    resetSession();
    void broadcast();
  });
}

type Started = { started: boolean; reason?: string };

async function abortStart(reason: string): Promise<Started> {
  resetSession();
  await fail(reason);
  return { started: false, reason };
}

/** 在第一次 await 前占用任务，避免两个弹窗同时通过空闲判断。 */
export async function startTask(
  mode: "capture" | "record" | "select",
  source: RecordSource,
): Promise<Started> {
  if (session.state !== "idle") return { started: false, reason: "已有进行中的任务" };
  session.state = "starting";
  session.lastError = null;
  try {
    const tab = await activeTab();
    if (!tab?.id || !tab.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url))
      return abortStart("此页无法采集，请到普通网页点击长卷图标");
    if (!(await ensureInjected(tab.id)))
      return abortStart("此页不允许采集，请刷新或换到普通网页重试");
    if (mode === "select" || source === "region") {
      const requestId = makeId();
      session.selectionId = requestId;
      session.state = "selecting";
      session.tabId = tab.id;
      await broadcast();
      const reply = await sendToTab<PageSelectRegionPayload, { ok: boolean }>(
        tab.id,
        MSG.PAGE_SELECT_REGION,
        { mode: mode === "record" ? "record" : "capture", requestId },
      );
      if (!reply?.ok && session.selectionId === requestId)
        return abortStart("无法进入框选，请刷新网页后重试");
      return { started: true };
    }
    return mode === "capture"
      ? await beginCapture(tab.id, null)
      : await beginRecord(tab.id, source, null, 1);
  } catch {
    return abortStart("启动失败，请刷新网页后重试");
  }
}

/** 只接收当前标签页的本次框选，松手后的最终选择优先于弹窗预选。 */
export async function continueAfterRegion(
  payload: RegionResultPayload,
  senderTabId?: number,
): Promise<{ ok: boolean; reason?: string }> {
  const tabId = session.tabId;
  if (
    session.state !== "selecting" ||
    tabId === null ||
    senderTabId !== tabId ||
    !session.selectionId ||
    payload.requestId !== session.selectionId
  )
    return { ok: false };
  session.selectionId = null;
  if (!payload.rect) {
    resetSession();
    await broadcast();
    return { ok: true };
  }
  session.state = "starting";
  await broadcast();
  try {
    const started =
      payload.mode === "capture"
        ? await beginCapture(tabId, payload.rect)
        : await beginRecord(tabId, "region", payload.rect, payload.dpr || 1);
    return { ok: started.started, reason: started.reason };
  } catch {
    const failed = await abortStart("启动失败，请从工具栏重新开始");
    return { ok: false, reason: failed.reason };
  }
}
