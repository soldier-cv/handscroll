import "../../src/ui/app.css";
import { MSG, onMessages, send } from "../../src/shared/messages";
import type { StatusPayload } from "../../src/shared/messages";
import type { ItemSummary } from "../../src/shared/types";
import { formatBytes, formatDuration } from "../../src/capture/geometry";
import { loadSettings } from "../../src/shared/settings";
import { fillThumb, loadThumbUrls, releaseThumbUrls } from "../../src/ui/thumbs";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const TRASH_ICON =
  '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

let mode: "full" | "region" = "full";
let status: StatusPayload | null = null;
let timer: number | null = null;

function setScope(next: "full" | "region"): void {
  mode = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#scope button")) {
    const on = button.dataset.mode === mode;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
  $("scopeHint").hidden = mode === "full";
  $("captureTitle").textContent = mode === "full" ? "长截图" : "框选长截图";
  $("captureDesc").textContent = mode === "full" ? "自动滚到底，拼成一张" : "从框顶滚到页面底部";
  $("recordTitle").textContent = mode === "full" ? "录制" : "框选录制";
  $("recordDesc").textContent = mode === "full" ? "本标签页 · 含声音" : "只录框内这一块";
  $("recentLabel").textContent = mode === "full" ? "最近 0" : "最近用的框 0";
}

async function refreshRecent(): Promise<void> {
  const reply = await send<{ limit: number }, { items: ItemSummary[] }>(MSG.UI_LIST, { limit: 3 });
  const items = reply?.items ?? [];
  const host = $("recent");
  host.replaceChildren();
  releaseThumbUrls();
  $("recentLabel").textContent = `${mode === "full" ? "最近" : "最近用的框"} ${items.length}`;
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "还没有记录。截一张或录一段，结果只存在这台机器上。";
    host.append(empty);
    return;
  }
  const urls = await loadThumbUrls(items.map((item) => item.id));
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
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent =
      item.kind === "image"
        ? `${item.width}×${item.height}`
        : `${formatDuration(item.durationMs ?? 0)}  ${formatBytes(item.size)}`;
    open.append(thumb, name, meta);
    open.addEventListener("click", () => void send(MSG.UI_OPEN_RESULT, { id: item.id }));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "row-del";
    del.innerHTML = TRASH_ICON;
    del.title = "删除";
    let armed = false;
    del.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        del.textContent = "确认";
        del.classList.add("armed");
        return;
      }
      armed = false;
      del.disabled = true;
      void send(MSG.UI_DELETE, { id: item.id }).then(() => void refreshRecent());
    });

    row.append(open, del);
    host.append(row);
  }
}

function renderStatus(next: StatusPayload): void {
  status = next;
  const recording = next.state === "recording" || next.state === "paused";
  $("idleView").hidden = recording;
  $("recordView").hidden = !recording;
  if (!recording) return;

  $("recordState").textContent = next.state === "paused" ? "已暂停" : "录制中";
  $("recDot").classList.toggle("paused", next.state === "paused");
  $("pauseBtn").textContent = next.state === "paused" ? "继续" : "暂停";
  $("recordNote").textContent =
    next.state === "paused" ? "暂停期间不写入文件" : "切到别的标签或最小化窗口都不会中断";

  if (timer !== null) window.clearInterval(timer);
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
  // 框选时后台只负责进入选择态并立刻返回，弹窗马上关闭，用户直接在页面上拖框。
  const reply =
    action === "capture"
      ? await send<{ mode: "full" | "region" }, { started: boolean; reason?: string }>(
          MSG.UI_CAPTURE,
          {
            mode,
          },
        )
      : await send<{ source: string }, { started: boolean; reason?: string }>(MSG.UI_RECORD, {
          source: mode === "region" ? "region" : (await loadSettings()).recordSource,
        });
  if (!reply?.started) {
    showNotice(reply?.reason ?? "没有开始，请再试一次");
    return;
  }
  window.close();
}

async function init(): Promise<void> {
  $("version").textContent = chrome.runtime.getManifest().version;
  setScope("full");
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
  $("discardBtn").addEventListener("click", () => void send(MSG.UI_DISCARD));

  onMessages(["state:"], (msg) => {
    renderStatus(msg.payload as StatusPayload);
    return null;
  });

  const initial = await send<undefined, StatusPayload>(MSG.UI_STATUS);
  if (initial) renderStatus(initial);
  await refreshRecent();
}

void init().catch((error) => showNotice(`初始化没完成：${String(error)}`));
