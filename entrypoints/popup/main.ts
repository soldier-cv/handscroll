import "../../src/ui/app.css";
import { MSG, onMessages, send } from "../../src/shared/messages";
import type { StatusPayload } from "../../src/shared/messages";
import type { ItemSummary } from "../../src/shared/types";
import { formatBytes, formatDuration } from "../../src/capture/geometry";
import { loadSettings } from "../../src/shared/settings";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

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
  $("recentLabel").textContent = `${mode === "full" ? "最近" : "最近用的框"} ${items.length}`;
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "还没有记录。截一张或录一段，结果只存在这台机器上。";
    host.append(empty);
    return;
  }
  for (const item of items) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "list-row";
    const thumb = document.createElement("span");
    thumb.className = "thumb";
    thumb.textContent = item.kind === "image" ? "图" : "片";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent =
      item.kind === "image"
        ? `${item.width}×${item.height}`
        : `${formatDuration(item.durationMs ?? 0)}  ${formatBytes(item.size)}`;
    row.append(thumb, name, meta);
    row.addEventListener("click", () => void send(MSG.UI_OPEN_RESULT, { id: item.id }));
    host.append(row);
  }
}

function renderStatus(next: StatusPayload): void {
  status = next;
  const recording = next.state === "recording" || next.state === "paused";
  $("idleView").hidden = recording;
  $("recordView").hidden = !recording;
  $("shortcutWarn").hidden = !next.shortcuts.conflict;
  if (next.shortcuts.conflict) {
    $("shortcutWarn").textContent = "快捷键被系统占用了。点这里去修改，或者直接用下面的按钮。";
    $("shortcutWarn").style.cursor = "pointer";
    $("shortcutWarn").onclick = () => void send(MSG.UI_SHORTCUTS);
  }
  $("captureKey").textContent = next.shortcuts.capture || "Alt+Shift+S";
  $("recordKey").textContent = next.shortcuts.record || "Alt+Shift+R";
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

async function start(action: "capture" | "record"): Promise<void> {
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
    $("shortcutWarn").hidden = false;
    $("shortcutWarn").textContent = reply?.reason ?? "没有开始，请再试一次";
    $("shortcutWarn").onclick = null;
    $("shortcutWarn").style.cursor = "default";
    return;
  }
  window.close();
}

async function init(): Promise<void> {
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

void init().catch((error) => {
  const warn = $("shortcutWarn");
  warn.hidden = false;
  warn.textContent = `初始化没完成：${String(error)}`;
});
