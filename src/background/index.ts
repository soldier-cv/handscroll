import { MSG, onMessages } from "../shared/messages";
import type {
  CaptureDonePayload,
  CaptureProgressPayload,
  RecordDonePayload,
  RecordErrorPayload,
  UiCapturePayload,
  UiRecordPayload,
} from "../shared/messages";
import type { FrameMeta } from "../shared/types";
import { deleteItem, listItems, pruneItems } from "../shared/db";
import { loadSettings } from "../shared/settings";
import { startCapture, grabFrame, updateProgress, finishCapture, cancelCapture } from "./capture";
import { checkForUpdate, updateStatus } from "./update";
import {
  startRecord,
  stopRecord,
  pauseRecord,
  resumeRecord,
  discardRecord,
  finishRecord,
  failRecord,
} from "./record";
import { broadcast, session, status, resetSession } from "./session";

export function bootstrapBackground(): void {
  onMessages(["ui:", "bg:"], async (msg) => {
    switch (msg.type) {
      case MSG.UI_CAPTURE: {
        const payload = (msg.payload ?? {}) as UiCapturePayload;
        return startCapture(payload.mode ?? "full");
      }
      case MSG.UI_RECORD: {
        const payload = (msg.payload ?? {}) as UiRecordPayload;
        return startRecord(payload.source ?? "tab");
      }
      case MSG.UI_STOP:
        await stopRecord();
        return { ok: true };
      case MSG.UI_PAUSE:
        await pauseRecord();
        return { ok: true };
      case MSG.UI_RESUME:
        await resumeRecord();
        return { ok: true };
      case MSG.UI_DISCARD:
        if (session.state === "capturing") await cancelCapture();
        else await discardRecord();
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
      case MSG.UI_SHORTCUTS:
        await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
        return { ok: true };
      case MSG.UI_CHECK_UPDATE: {
        const force = Boolean((msg.payload as { force?: boolean } | undefined)?.force);
        return checkForUpdate(force);
      }
      case MSG.UI_UPDATE_STATUS:
        return updateStatus();
      case MSG.BG_GRAB_FRAME:
        return grabFrame(msg.payload as FrameMeta);
      case MSG.BG_CAPTURE_PROGRESS:
        await updateProgress(msg.payload as CaptureProgressPayload);
        return { ok: true };
      case MSG.BG_CAPTURE_DONE:
        return finishCapture(msg.payload as CaptureDonePayload);
      case MSG.BG_RECORD_DONE:
        await finishRecord(msg.payload as RecordDonePayload);
        return { ok: true };
      case MSG.BG_RECORD_ERROR:
        await failRecord((msg.payload as RecordErrorPayload).reason);
        return { ok: true };
      default:
        return null;
    }
  });

  // 快捷键不占全局：commands 只在扩展里注册，冲突时由 UI 引导去改
  chrome.commands.onCommand.addListener((command) => {
    void (async () => {
      if (command === "capture-full") await startCapture("full");
      else if (command === "record-tab") await startRecord("tab");
    })();
  });

  chrome.runtime.onInstalled.addListener(() => {
    void (async () => {
      const settings = await loadSettings();
      await pruneItems(settings.retentionDays);
      await broadcast();
    })();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.settings) return;
    void (async () => {
      const settings = await loadSettings();
      await pruneItems(settings.retentionDays);
    })();
  });

  // 标签页被关掉时别把状态卡在"录制中"
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (session.tabId !== tabId) return;
    void (async () => {
      if (session.state === "recording" || session.state === "paused") await stopRecord();
      else if (session.state === "capturing") await cancelCapture();
      resetSession();
      await broadcast();
    })();
  });
}
