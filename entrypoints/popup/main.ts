import "../../src/ui/app.css";
import { MSG, onMessages, send } from "../../src/shared/messages";
import type { StatusPayload } from "../../src/shared/messages";
import type { ItemSummary, Settings } from "../../src/shared/types";
import { DEFAULT_SETTINGS } from "../../src/shared/types";
import { bindChoices } from "../../src/ui/choices";
import { progressPercent, formatBytes, formatDuration } from "../../src/capture/geometry";
import { resolveAudioPlan } from "../../src/recorder/audio-plan";
import { loadSettings } from "../../src/shared/settings";
import { fillThumb, loadThumbUrls, releaseThumbUrls } from "../../src/ui/thumbs";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const TRASH_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

let mode: "full" | "region" = "full";
let settings: Settings = DEFAULT_SETTINGS;
let status: StatusPayload | null = null;
let timer: number | null = null;
let starting = false;
let discardArmed = false;
let discardTimer: number | null = null;

function describeRecord(): string {
  const source = mode === "region" ? "region" : settings.recordSource;
  const audioLabel = resolveAudioPlan(source, settings.audio).label;
  if (source === "region") return `框选后确认，只录框内 · ${audioLabel}`;
  if (source === "screen") return `系统选择画面，悬浮条会入镜 · ${audioLabel}`;
  const sourceLabel = "本标签页";
  return `${sourceLabel} · ${audioLabel}`;
}

function setScope(next: "full" | "region"): void {
  mode = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#scope button")) {
    const on = button.dataset.mode === mode;
    button.tabIndex = on ? 0 : -1;
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", String(on));
  }
  $("captureTitle").textContent = mode === "full" ? "长截图" : "框选长截图";
  $("captureDesc").textContent =
    mode === "full" ? "自动滚到底，拼成一张" : "从框顶截到页底，框好后可改录制";
  $("recordTitle").textContent = mode === "full" ? "录制" : "框选录制";
  $("recordDesc").textContent = describeRecord();
}

async function refreshRecent(): Promise<void> {
  const reply = await send<{ limit: number }, { items: ItemSummary[] }>(MSG.UI_LIST, { limit: 3 });
  const items = reply?.items;
  const host = $("recent");
  host.replaceChildren();
  releaseThumbUrls();
  if (!items) {
    const retry = document.createElement("button");
    retry.className = "link-btn";
    retry.textContent = "读取失败，重新加载最近结果";
    retry.addEventListener("click", () => void refreshRecent());
    host.append(retry);
    return;
  }
  $("recentLabel").textContent = items.length > 0 ? `最近 ${items.length}` : "最近";
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "截图和录制完成后，会显示在这里。";
    host.append(empty);
    return;
  }
  const urls = await loadThumbUrls(items).catch((): Record<string, string> => ({}));
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "list-row";

    const open = document.createElement("button");
    open.type = "button";
    open.className = "row-open";
    const thumb = document.createElement("span");
    thumb.className = "thumb";
    fillThumb(thumb, urls[item.id], item.kind === "image" ? "image" : "video");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;
    name.title = item.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent =
      item.kind === "image"
        ? `${item.partial ? "部分截图" : "长截图"} · ${item.width} × ${item.height}`
        : `录制 · ${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)}`;
    open.append(thumb, name, meta);
    open.addEventListener("click", () => void send(MSG.UI_OPEN_RESULT, { id: item.id }));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "row-del";
    del.innerHTML = TRASH_ICON;
    del.title = "删除";
    del.setAttribute("aria-label", `删除 ${item.name}`);
    let armed = false;
    let disarmTimer: number | null = null;
    const disarm = () => {
      armed = false;
      if (disarmTimer !== null) window.clearTimeout(disarmTimer);
      disarmTimer = null;
      del.innerHTML = TRASH_ICON;
      del.classList.remove("armed");
      del.setAttribute("aria-label", `删除 ${item.name}`);
    };
    del.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        del.textContent = "确认";
        del.setAttribute("aria-label", `确认删除 ${item.name}`);
        del.classList.add("armed");
        disarmTimer = window.setTimeout(disarm, 3000);
        return;
      }
      disarm();
      del.disabled = true;
      const index = Array.from(host.children).indexOf(row);
      void send<{ id: string }, { ok: boolean }>(MSG.UI_DELETE, { id: item.id }).then(
        async (response) => {
          if (!response?.ok) {
            del.disabled = false;
            showNotice("删除失败，请重试");
            return;
          }
          await refreshRecent();
          const rows = host.querySelectorAll<HTMLElement>(".row-open");
          (rows[Math.min(index, rows.length - 1)] ?? $("seeAll")).focus();
        },
      );
    });

    row.append(open, del);
    host.append(row);
  }
}

function resetDiscardConfirm(): void {
  discardArmed = false;
  if (discardTimer !== null) window.clearTimeout(discardTimer);
  discardTimer = null;
  const button = $("discardBtn");
  button.textContent = "丢弃这段录制";
  button.classList.remove("armed");
}

function renderStatus(next: StatusPayload): void {
  const previous = status?.state;
  status = next;
  const recording = next.state === "recording" || next.state === "paused";
  const idle = next.state === "idle";
  const capturing = next.state === "capturing";
  const counting = next.state === "countdown";
  $("idleView").hidden = !idle;
  $("recordView").hidden = !recording;
  $("taskView").hidden = idle || recording;
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  if (previous !== next.state) resetDiscardConfirm();
  $("notice").hidden = true;
  if (idle) {
    if (next.lastError) showNotice(next.lastError);
    if (previous && previous !== "idle") void refreshRecent();
    if (previous !== "idle" && !starting)
      document.querySelector<HTMLElement>("#scope .on")?.focus();
    return;
  }
  if (!recording) {
    const p = next.progress;
    const selecting = next.state === "selecting";
    $("taskTitle").textContent = selecting
      ? "正在框选"
      : capturing
        ? "正在截长图"
        : counting
          ? "即将开始录制"
          : next.state === "saving"
            ? "正在保存…"
            : "正在准备…";
    $("taskCount").textContent =
      capturing && p ? `${p.done} / ${p.total} 屏` : counting ? `${next.secondsLeft} 秒` : "";
    const progress = $<HTMLProgressElement>("taskProgress");
    progress.hidden = !capturing;
    progress.value = p ? progressPercent(p.done, p.total) : 0;
    const note = selecting
      ? "回到原网页拖动框选，确认长截图或录制。按 Esc 取消。"
      : capturing
        ? "请保持原网页在前台。按 Esc 停止，保留已截部分。"
        : counting
          ? next.recordNote
          : "";
    $("taskNote").hidden = !note;
    $("taskNote").textContent = note;
    const stop = $<HTMLButtonElement>("stopTask");
    stop.hidden = !counting && !capturing;
    stop.textContent = counting ? "取消倒计时" : p?.done ? "停止并保留已截部分" : "停止截图";
    if (previous !== next.state) {
      stop.disabled = false;
      if (!stop.hidden) stop.focus();
    }
    return;
  }
  if (!previous || previous === "countdown") $("pauseBtn").focus();

  $("recordState").textContent = next.state === "paused" ? "已暂停" : "录制中";
  $("recDot").classList.toggle("paused", next.state === "paused");
  $("pauseBtn").textContent = next.state === "paused" ? "继续" : "暂停";
  $("recordNote").textContent = next.recordNote || "录制内容仅保存在本机";
  const base = next.elapsedMs;
  const since = Date.now();
  const tick = () => {
    $("recordTime").textContent = formatDuration(
      base + (next.state === "recording" ? Date.now() - since : 0),
    );
  };
  tick();
  if (next.state === "recording") timer = window.setInterval(tick, 500);
}

function showNotice(message: string): void {
  const notice = $("notice");
  notice.hidden = false;
  notice.textContent = message;
}

async function start(action: "capture" | "record"): Promise<void> {
  if (starting || status?.state !== "idle") return;
  starting = true;
  const controls = document.querySelectorAll<HTMLButtonElement>("#scope button,.action");
  for (const button of controls) button.disabled = true;
  $("notice").hidden = true;
  try {
    const reply =
      action === "capture"
        ? await send<{ mode: "full" | "region" }, { started: boolean; reason?: string }>(
            MSG.UI_CAPTURE,
            { mode },
          )
        : await send<{ source: string }, { started: boolean; reason?: string }>(MSG.UI_RECORD, {
            source: mode === "region" ? "region" : settings.recordSource,
          });
    if (!reply?.started) {
      showNotice(reply?.reason ?? "没有开始，请再试一次");
      return;
    }
    window.close();
  } catch {
    showNotice("后台未响应，请重新打开长卷");
  } finally {
    starting = false;
    for (const button of controls) button.disabled = false;
    if (status?.state === "idle") $(action === "capture" ? "doCapture" : "doRecord").focus();
  }
}

async function init(): Promise<void> {
  $("version").textContent = `v${chrome.runtime.getManifest().version}`;
  settings = await loadSettings().catch(() => DEFAULT_SETTINGS);
  setScope("full");
  bindChoices($("scope"));
  $("stopTask").addEventListener("click", async () => {
    if (status?.state !== "capturing" && status?.state !== "countdown") return;
    const stop = $<HTMLButtonElement>("stopTask");
    stop.disabled = true;
    const reply = await send<{ itemId: string | null }, { ok: boolean }>(
      status.state === "capturing" ? MSG.UI_STOP_CAPTURE : MSG.UI_DISCARD,
      { itemId: status.itemId },
    ).catch(() => null);
    if (!reply?.ok) {
      stop.disabled = false;
      showNotice("未能停止，请检查原网页中的任务");
    }
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>("#scope button")) {
    button.addEventListener("click", () =>
      setScope(button.dataset.mode === "region" ? "region" : "full"),
    );
  }
  $("doCapture").addEventListener("click", () => void start("capture"));
  $("doRecord").addEventListener("click", () => void start("record"));
  $("settings").addEventListener("click", () => void send(MSG.UI_OPEN_OPTIONS));
  $("seeAll").addEventListener("click", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("result.html?list=1") });
  });
  $("pauseBtn").addEventListener(
    "click",
    () => void send(status?.state === "paused" ? MSG.UI_RESUME : MSG.UI_PAUSE),
  );
  $("stopBtn").addEventListener("click", () => void send(MSG.UI_STOP));
  $("discardBtn").addEventListener("click", () => {
    if (!discardArmed) {
      discardArmed = true;
      const button = $("discardBtn");
      button.textContent = "确认丢弃？";
      button.classList.add("armed");
      discardTimer = window.setTimeout(resetDiscardConfirm, 3000);
      return;
    }
    resetDiscardConfirm();
    void send(MSG.UI_DISCARD);
  });

  onMessages(["state:"], (msg) => {
    renderStatus(msg.payload as StatusPayload);
    return null;
  });

  const initial = await send<undefined, StatusPayload>(MSG.UI_STATUS);
  if (!status && initial?.state) renderStatus(initial);
  else if (!status) throw new Error("无法读取任务状态，请重新打开长卷");
  await refreshRecent();
}

void init().catch(() => {
  $("taskTitle").textContent = "无法读取任务状态";
  showNotice("请从浏览器工具栏重新打开长卷");
});
