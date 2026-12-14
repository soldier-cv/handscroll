import "../../src/ui/app.css";
import { bindChoices } from "../../src/ui/choices";
import { MSG, send } from "../../src/shared/messages";
import { deleteItem, downloadBlob, getItem, listItems, renameItem } from "../../src/shared/db";
import { captureConfig, loadSettings } from "../../src/shared/settings";
import { formatBytes, formatDuration } from "../../src/capture/geometry";
import { cropPixels, type PreviewCrop } from "../../src/capture/crop-rect";
import { renderLongImage } from "../../src/capture/stitch";
import { ResultAnnotator } from "../../src/capture/annotate-result";
import { canExportGif, encodeGif } from "../../src/capture/gif";
import { fillThumb, loadThumbUrls, releaseThumbUrls } from "../../src/ui/thumbs";
import type { StoredItem, ItemSummary } from "../../src/shared/types";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const annotator = new ResultAnnotator(() => {
  if (annotator.isActive() && $("toolbar").contains(annotator.getToolbarElement())) return;
  const wasEditing = $("toolbar").contains(annotator.getToolbarElement());
  buildToolbar();
  if (wasEditing) {
    $("toolbar").querySelector<HTMLElement>('[title="标注"]')?.focus();
    if (annotator.hasAnnotations()) notice("标注已保留在预览中，下载可保存副本");
  }
});
let currentDpr = 1;
let snackTimer: number | null = null;
let dialogAction: (() => void) | null = null;

const MIN_SCALE = 0.05;
const MAX_SCALE = 6;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const ICONS = {
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  fit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  one: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16M4 15h16"/></svg>',
  annotate:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-1L19 8l-3-3L5 16zM14 6l3 3"/></svg>',
  crop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3v15h15M3 6h15v15"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  download:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 7"/></svg>',
  cancel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  gif: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10 10h4v4h-2.5a1.5 1.5 0 0 1 0-3"/></svg>',
  settings:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
} as const;

type IconName = keyof typeof ICONS;

/** 统一 32px 基线的底栏/顶栏按钮：Outlined、Tonal 或唯一实心主按钮。 */
function toolButton(
  label: string,
  icon: IconName,
  onClick: () => void,
  options: {
    solid?: boolean;
    outlined?: boolean;
    danger?: boolean;
    on?: boolean;
    disabled?: boolean;
    title?: string;
  } = {},
): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  if (options.solid) element.className = "btn btn--sm solid";
  else if (options.danger) element.className = "btn btn--sm danger";
  else if (options.outlined) element.className = "btn btn--sm";
  else element.className = "tool-btn";
  if (options.on) element.classList.add("on");
  if (options.disabled) element.disabled = true;
  element.title = options.title ?? label;
  element.innerHTML = `${ICONS[icon]}<span>${label}</span>`;
  element.addEventListener("click", onClick);
  return element;
}

function iconButton(icon: IconName, title: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "tool-btn";
  element.title = title;
  element.setAttribute("aria-label", title);
  element.innerHTML = ICONS[icon];
  element.addEventListener("click", onClick);
  return element;
}

function separator(): HTMLElement {
  const element = document.createElement("span");
  element.className = "tool-sep";
  return element;
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "长卷";
}

function notice(message: string): void {
  const bar = $("snackbar");
  bar.textContent = message;
  bar.classList.add("show");
  if (snackTimer !== null) window.clearTimeout(snackTimer);
  snackTimer = window.setTimeout(() => bar.classList.remove("show"), 3000);
}

function resultNote(text: string): void {
  const note = $("resultNote");
  note.textContent = text;
  note.hidden = !text;
}

function showProblem(message: string, retry = false): void {
  const host = viewer();
  host.className = "viewer list-mode";
  const panel = document.createElement("section");
  panel.className = "gallery-empty";
  panel.setAttribute("role", "alert");
  const p = document.createElement("p");
  p.textContent = message;
  panel.append(p);
  const link = document.createElement("button");
  link.className = "btn solid";
  link.textContent = retry ? "重新加载" : "查看全部结果";
  link.addEventListener("click", () => {
    if (retry) location.reload();
    else location.href = "result.html?list=1";
  });
  panel.append(link);
  host.replaceChildren(panel);
  $("toolbar").replaceChildren();
}

function confirmDelete(itemName: string, onConfirm: () => void): void {
  const dialog = $<HTMLDialogElement>("confirmDialog");
  $("dialogTitle").textContent = "删除这条记录？";
  $("dialogBody").textContent = `「${itemName}」将从本机永久移除，无法恢复。`;
  dialogAction = onConfirm;
  dialog.showModal();
}

function setHeader(name: string, meta: string, editable: boolean): void {
  $("name").textContent = name;
  $("meta").textContent = meta;
  $("nameTrigger").dataset.editable = String(editable);
  $<HTMLButtonElement>("nameTrigger").disabled = !editable;
  $("nameTrigger").setAttribute("aria-label", editable ? `重命名 ${name}` : name);
  $("nameTrigger").title = editable ? "点击重命名" : "";
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `今天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

async function beginRename(): Promise<void> {
  if (!currentItem) return;
  const trigger = $("nameTrigger");
  const original = $("name").textContent || "";
  const input = document.createElement("input");
  input.className = "name-input";
  input.value = original;
  input.maxLength = 60;
  input.setAttribute("aria-label", "结果名称");
  trigger.replaceWith(input);
  input.focus();
  input.select();
  let settled = false;
  const commit = async (save: boolean) => {
    if (settled) return;
    settled = true;
    const value = input.value.trim();
    const focus = document.activeElement === input;
    input.replaceWith(trigger);
    if (focus) trigger.focus();
    if (!save || !value || value === original) return;
    try {
      await renameItem(currentItem!.id, value);
    } catch {
      notice("重命名失败，请重试");
      return;
    }
    currentItem!.name = value;
    setHeader(value, $("meta").textContent || "", true);
    notice("已重命名");
  };
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void commit(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      void commit(false);
    }
  });
  input.addEventListener("blur", () => void commit(true));
}

/* ------------------------------ 全部结果 ------------------------------ */
let listFilter: "all" | "image" | "video" = "all";
let listView: "grid" | "list" = "grid";
let listLimit = 50;
let moreAvailable = false;
let search = "";
let cachedItems: ItemSummary[] = [];
let cachedThumbs: Record<string, string> = {};

function makeArmedDeleteButton(item: ItemSummary, onDeleted: () => void): HTMLButtonElement {
  const del = document.createElement("button");
  del.type = "button";
  del.className = "row-del";
  del.innerHTML = ICONS.trash;
  del.title = "删除";
  del.setAttribute("aria-label", `删除 ${item.name}`);
  let armed = false;
  let timer: number | null = null;
  const disarm = () => {
    armed = false;
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    del.innerHTML = ICONS.trash;
    del.classList.remove("armed");
    del.setAttribute("aria-label", `删除 ${item.name}`);
  };
  del.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!armed) {
      armed = true;
      del.textContent = "确认";
      del.setAttribute("aria-label", `确认删除 ${item.name}`);
      del.classList.add("armed");
      timer = window.setTimeout(disarm, 3000);
      return;
    }
    disarm();
    del.disabled = true;
    void deleteItem(item.id)
      .then(() => {
        notice("已删除");
        onDeleted();
      })
      .catch(() => {
        del.disabled = false;
        notice("删除失败，请重试");
      });
  });
  return del;
}

function paintGallery(): void {
  const host = viewer();
  host.replaceChildren();

  const wrap = document.createElement("div");
  wrap.className = "gallery-wrap";

  const matching = cachedItems.filter((item) =>
    item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const imageCount = matching.filter((item) => item.kind === "image").length;
  const videoCount = matching.length - imageCount;
  const filtered =
    listFilter === "all" ? matching : matching.filter((item) => item.kind === listFilter);

  const bar = document.createElement("div");
  bar.className = "gallery-bar";

  const chips = document.createElement("div");
  chips.className = "filter-chips";
  chips.setAttribute("role", "radiogroup");
  bindChoices(chips);
  chips.setAttribute("aria-label", "按类型筛选");
  const filterDefs: Array<{ id: "all" | "image" | "video"; label: string; count: number }> = [
    { id: "all", label: "全部", count: matching.length },
    { id: "image", label: "长截图", count: imageCount },
    { id: "video", label: "录制", count: videoCount },
  ];
  for (const def of filterDefs) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip${listFilter === def.id ? " on" : ""}`;
    chip.setAttribute("role", "radio");
    chip.tabIndex = listFilter === def.id ? 0 : -1;
    chip.setAttribute("aria-checked", String(listFilter === def.id));
    chip.innerHTML = `<span>${def.label}</span><span class="chip-count">${def.count}</span>`;
    chip.addEventListener("click", () => {
      listFilter = def.id;
      paintGallery();
      host.querySelector<HTMLElement>(".filter-chips .on")?.focus();
    });
    chips.append(chip);
  }

  const toggle = document.createElement("div");
  toggle.className = "view-toggle";
  toggle.setAttribute("role", "radiogroup");
  bindChoices(toggle);
  toggle.setAttribute("aria-label", "视图切换");
  for (const mode of [
    { id: "grid" as const, icon: "grid" as const, title: "网格视图" },
    { id: "list" as const, icon: "list" as const, title: "列表视图" },
  ]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "radio";
    btn.tabIndex = listView === mode.id ? 0 : -1;
    btn.className = listView === mode.id ? "on" : "";
    btn.setAttribute("aria-checked", String(listView === mode.id));
    btn.title = mode.title;
    btn.setAttribute("aria-label", mode.title);
    btn.innerHTML = ICONS[mode.icon];
    btn.addEventListener("click", () => {
      listView = mode.id;
      paintGallery();
      host.querySelector<HTMLElement>(".view-toggle .on")?.focus();
    });
    toggle.append(btn);
  }

  bar.append(chips, toggle);
  const appendMore = () => {
    if (!moreAvailable) return;
    const more = document.createElement("button");
    more.className = "btn gallery-more";
    more.textContent = "加载更多结果";
    more.addEventListener("click", async () => {
      more.disabled = true;
      const scroll = host.scrollTop;
      listLimit += 50;
      await renderList();
      host.scrollTop = scroll;
      (host.querySelector<HTMLElement>(".gallery-more") ?? $("search")).focus({
        preventScroll: true,
      });
    });
    wrap.append(more);
  };
  wrap.append(bar);

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "gallery-empty";
    empty.textContent =
      cachedItems.length === 0
        ? "还没有记录。点浏览器工具栏里的长卷图标，截一张或录一段吧。"
        : search
          ? "已加载的结果中没有匹配项。"
          : "已加载的结果中没有此类型。";
    wrap.append(empty);
    appendMore();
    host.append(wrap);
    return;
  }

  const reload = () => {
    const scroll = host.scrollTop;
    void renderList().then(() => {
      host.scrollTop = scroll;
      host.querySelector<HTMLElement>(".filter-chips .on")?.focus({ preventScroll: true });
    });
  };

  if (listView === "grid") {
    const grid = document.createElement("div");
    grid.className = "gallery-grid";
    for (const item of filtered) {
      const card = document.createElement("article");
      card.className = "item-card";

      const open = document.createElement("button");
      open.type = "button";
      open.className = "item-card-open";
      open.setAttribute(
        "aria-label",
        `打开${item.kind === "image" ? "长截图" : "录制"} ${item.name}`,
      );
      open.title = item.name;
      const preview = document.createElement("div");
      preview.className = "item-card-preview thumb";
      fillThumb(preview, cachedThumbs[item.id], item.kind);
      const badge = document.createElement("span");
      badge.className = "item-card-badge";
      badge.textContent =
        item.kind === "image"
          ? `${item.width}×${item.height}`
          : formatDuration(item.durationMs ?? 0);
      preview.append(badge);
      open.append(preview);
      open.addEventListener("click", () => {
        window.location.href = `result.html?id=${encodeURIComponent(item.id)}`;
      });

      const foot = document.createElement("div");
      foot.className = "item-card-foot";
      const info = document.createElement("div");
      info.className = "item-card-info";
      const title = document.createElement("span");
      title.className = "item-card-name";
      title.textContent = item.name;
      const meta = document.createElement("span");
      meta.className = "item-card-meta";
      meta.textContent =
        item.kind === "image"
          ? `${item.partial ? "部分截图" : "长截图"} · ${formatDate(item.createdAt)}`
          : `录制 · ${formatBytes(item.size)} · ${formatDate(item.createdAt)}`;
      info.append(title, meta);
      foot.append(info, makeArmedDeleteButton(item, reload));

      card.append(open, foot);
      grid.append(card);
    }
    wrap.append(grid);
  } else {
    const card = document.createElement("div");
    card.className = "listcard";
    for (const item of filtered) {
      const row = document.createElement("div");
      row.className = "list-row";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "row-open";
      const thumb = document.createElement("span");
      thumb.className = "thumb";
      fillThumb(thumb, cachedThumbs[item.id], item.kind);
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = item.name;
      const meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent =
        item.kind === "image"
          ? `${item.partial ? "部分截图 · " : ""}${item.width}×${item.height} · ${formatDate(item.createdAt)}`
          : `${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)} · ${formatDate(item.createdAt)}`;
      open.append(thumb, name, meta);
      open.addEventListener("click", () => {
        window.location.href = `result.html?id=${encodeURIComponent(item.id)}`;
      });
      row.append(open, makeArmedDeleteButton(item, reload));
      card.append(row);
    }
    wrap.append(card);
  }

  appendMore();
  host.append(wrap);
}

async function renderList(): Promise<void> {
  currentMode = "list";
  currentItem = null;
  $("back").hidden = true;
  setHeader("全部结果", "", false);
  const host = viewer();
  host.className = "viewer list-mode";
  $("strip").replaceChildren();
  $("toolbar").replaceChildren();

  const headActions = $("headActions");
  headActions.replaceChildren();
  const optBtn = document.createElement("button");
  optBtn.type = "button";
  optBtn.className = "icon-btn";
  optBtn.title = "设置";
  optBtn.setAttribute("aria-label", "设置");
  optBtn.innerHTML = ICONS.settings;
  optBtn.addEventListener("click", () => void send(MSG.UI_OPEN_OPTIONS));
  const field = document.createElement("input");
  field.type = "search";
  field.id = "search";
  field.value = search;
  field.placeholder = "搜索已加载的结果";
  field.setAttribute("aria-label", "按名称搜索已加载的结果");
  field.addEventListener("input", () => {
    search = field.value;
    paintGallery();
    host.scrollTop = 0;
  });
  headActions.append(field, optBtn);

  releaseThumbUrls();
  try {
    const page = await listItems(listLimit + 1);
    moreAvailable = page.length > listLimit;
    cachedItems = page.slice(0, listLimit);
  } catch {
    field.disabled = true;
    showProblem("无法读取本地结果，请重新加载。", true);
    return;
  }
  cachedThumbs = await loadThumbUrls(cachedItems).catch((): Record<string, string> => ({}));
  setHeader(
    "全部结果",
    `${moreAvailable ? "已加载 " : ""}${cachedItems.length} 项 · 仅存在本机`,
    false,
  );
  paintGallery();
}

/* ------------------------------ 长图查看器 ------------------------------ */
interface StageImage {
  wrap: HTMLDivElement;
  img: HTMLImageElement;
  nw: number;
  nh: number;
}

let currentMode: "image" | "video" | "list" = "list";
let currentItem: StoredItem | null = null;
let output: Blob[] = [];
let images: StageImage[] = [];
let scale = 1;
let cropMode = false;
let cropCleanup: (() => void) | null = null;
let cropRectReader: () => PreviewCrop | null = () => null;

function viewer(): HTMLDivElement {
  return $("viewer");
}

function fitScale(): number {
  const maxWidth = Math.max(1, ...images.map((image) => image.nw));
  const avail = Math.max(120, viewer().clientWidth - 40);
  return clamp(avail / maxWidth, MIN_SCALE, 2);
}

function updateZoomLabel(): void {
  const label = document.getElementById("zoomLabel");
  if (label) label.textContent = `${Math.round(scale * 100)}%`;
  viewer().classList.toggle(
    "pannable",
    !annotator.isActive() && !cropMode && scale > fitScale() + 0.001,
  );
}

function applyScale(): void {
  for (const entry of images) {
    const width = Math.max(40, Math.round((entry.nw || 800) * scale));
    entry.wrap.style.width = `${width}px`;
  }
  updateZoomLabel();
}

function setScale(next: number): void {
  if (cropMode) return;
  scale = clamp(next, MIN_SCALE, MAX_SCALE);
  applyScale();
}

function fit(): void {
  scale = fitScale();
  applyScale();
}

function retryInstructions(item: StoredItem): string {
  const open = "回到原网页，点击工具栏中的长卷图标";
  if (item.region || item.source === "region") {
    const action = item.kind === "image" ? "截到页底" : "录制框内";
    return `${open}，选择「框选」→「开始框选」。拖出选区后点「${action}」。`;
  }
  if (item.kind === "image") return `${open}，选择「整页」→「长截图」。`;
  if (item.source === "screen")
    return `先确认长卷「设置」→「录制」中的「默认来源」为「屏幕」。${open}，选择「整页」→「录制」，再从系统弹窗中选择要录制的画面。`;
  if (item.source === "tab")
    return `${open}，选择「整页」，确认显示「本标签页」再点「录制」。若显示「系统选择画面」，请先在「设置」→「录制」中把「默认来源」改为「标签页」。`;
  return `${open}，选择「整页」，确认录制来源后点「录制」。`;
}

function buildDetailHeadActions(item: StoredItem): void {
  $("back").hidden = false;
  const headActions = $("headActions");
  headActions.replaceChildren();
  const help = document.createElement("button");
  help.type = "button";
  help.className = "link-btn";
  help.textContent = item.kind === "image" ? "如何重截" : "如何重录";
  help.addEventListener("click", () => {
    const dialog = $<HTMLDialogElement>("confirmDialog");
    $("dialogTitle").textContent = help.textContent!;
    $("dialogBody").textContent = retryInstructions(item);
    $("dialogCancel").textContent = "知道了";
    $("dialogConfirm").hidden = true;
    dialog.addEventListener(
      "close",
      () => {
        $("dialogCancel").textContent = "取消";
        $("dialogConfirm").hidden = false;
      },
      { once: true },
    );
    dialog.showModal();
  });
  headActions.append(
    help,
    toolButton(
      "删除",
      "trash",
      () => confirmDelete($("name").textContent || item.name, () => void remove(item.id)),
      { danger: true },
    ),
  );
}

async function buildStage(): Promise<void> {
  currentMode = "image";
  const host = viewer();
  host.className = "viewer";
  host.replaceChildren();
  for (const entry of images) URL.revokeObjectURL(entry.img.src);
  images = [];

  output.forEach((blob, index) => {
    const wrap = document.createElement("div");
    wrap.className = "img-wrap";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(blob);
    img.draggable = false;
    img.alt = output.length > 1 ? `长截图第 ${index + 1} 段` : "长截图预览";
    wrap.append(img);
    host.append(wrap);
    images.push({ wrap, img, nw: 0, nh: 0 });
  });

  await Promise.all(
    images.map((entry) =>
      typeof entry.img.decode === "function" ? entry.img.decode() : Promise.resolve(),
    ),
  );
  for (const entry of images) {
    entry.nw = entry.img.naturalWidth || 800;
    entry.nh = entry.img.naturalHeight || 600;
  }
  annotator.setImages(
    images.map((entry) => entry.img),
    currentDpr,
  );
  buildToolbar();
  fit();
  host.scrollTo(0, 0);
}

function paintCrop(
  box: HTMLElement,
  label: HTMLElement,
  rect: PreviewCrop,
  layer: HTMLElement,
  image: StageImage,
): void {
  box.style.left = `${rect.x}px`;
  box.style.top = `${rect.y}px`;
  box.style.width = `${rect.w}px`;
  box.style.height = `${rect.h}px`;
  const pixels = cropPixels(rect, layer.getBoundingClientRect(), image.nw, image.nh);
  label.textContent = pixels ? `${pixels.width} × ${pixels.height}` : "";
}

function beginAnnotation(): void {
  if (cropMode) endCrop();
  annotator.activate();
  $("toolbar").querySelector<HTMLElement>("button")?.focus();
  notice("已进入标注模式，按 1–5 切工具，Esc 完成");
}

async function copyComposed(): Promise<void> {
  const [blob] = await annotator.composite(output.slice(0, 1));
  if (blob) await copyToClipboard(blob);
}

function endCrop(): void {
  cropCleanup?.();
  cropCleanup = null;
  cropMode = false;
  buildToolbar();
}

function beginCrop(): void {
  if (images.length === 0) return;
  if (annotator.hasAnnotations()) {
    notice("这张图已有标注，请先下载或清除标注再裁剪");
    return;
  }
  if (output.length > 1) return;
  cropMode = true;
  const first = images[0]!;
  const layer = document.createElement("div");
  layer.className = "crop-layer";
  const box = document.createElement("div");
  box.className = "crop-box";
  const label = document.createElement("span");
  label.className = "crop-size";
  box.append(label);
  layer.append(box);
  first.wrap.append(layer);

  let start: { x: number; y: number } | null = null;
  let rect: PreviewCrop | null = null;

  const local = (event: PointerEvent) => {
    const bounds = layer.getBoundingClientRect();
    return {
      x: clamp(event.clientX - bounds.left, 0, bounds.width),
      y: clamp(event.clientY - bounds.top, 0, bounds.height),
    };
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    start = local(event);
    rect = { x: start.x, y: start.y, w: 0, h: 0 };
    box.classList.add("on");
    paintCrop(box, label, rect, layer, first);
  };
  const onMove = (event: PointerEvent) => {
    if (!start) return;
    event.preventDefault();
    const point = local(event);
    rect = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    };
    paintCrop(box, label, rect, layer, first);
  };
  const onUp = () => {
    start = null;
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      endCrop();
    }
  };
  layer.addEventListener("pointerdown", onDown);
  layer.addEventListener("pointermove", onMove);
  layer.addEventListener("pointerup", onUp);
  layer.addEventListener("pointercancel", onUp);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("keydown", onKey, true);

  cropCleanup = () => {
    layer.removeEventListener("pointerdown", onDown);
    layer.removeEventListener("pointermove", onMove);
    layer.removeEventListener("pointerup", onUp);
    layer.removeEventListener("pointercancel", onUp);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("keydown", onKey, true);
    layer.remove();
    rect = null;
  };
  cropRectReader = () => rect;
  buildToolbar();
}

async function applyCrop(): Promise<void> {
  const rect = cropRectReader();
  if (!rect || rect.w < 6 || rect.h < 6) {
    notice("先在长图上拖一个框再裁剪");
    return;
  }
  const layer = images[0]?.wrap.querySelector(".crop-layer");
  if (!cropMode || !layer || output.length !== 1) return;
  const bounds = layer.getBoundingClientRect();
  const bitmap = await createImageBitmap(output[0]!);
  const canvas = document.createElement("canvas");
  try {
    const pixels = cropPixels(rect, bounds, bitmap.width, bitmap.height);
    if (!pixels) {
      notice("选区无效，请重新框选");
      return;
    }
    const { x, y, width, height } = pixels;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建裁剪画布");
    context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
  } finally {
    bitmap.close();
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("裁剪失败"))), "image/png"),
  );
  // 编码过程中切换选区或取消时，不让旧结果覆盖新操作。
  if (!cropMode || !layer.isConnected || rect !== cropRectReader()) return;
  output = [blob];
  cropMode = false;
  cropCleanup?.();
  cropCleanup = null;
  await buildStage();
  $("meta").textContent = `${canvas.width} × ${canvas.height} · 已裁剪`;
  notice("预览已裁剪，下载可保存副本");
}

async function copyToClipboard(blob: Blob): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    notice(output.length > 1 ? "已复制首段到剪贴板" : "已复制到剪贴板");
  } catch (error) {
    notice(`复制失败：${String(error)}`);
  }
}

function buildToolbar(): void {
  const toolbar = $("toolbar");
  toolbar.replaceChildren();

  // M3 Contextual Toolbar：进入标注或裁剪态时底栏切换为专注工具条，杜绝双层堆叠与重复退出键
  if (annotator.isActive()) {
    toolbar.append(annotator.getToolbarElement());
    updateZoomLabel();
    return;
  }

  if (cropMode) {
    const hint = document.createElement("span");
    hint.className = "toolbar-hint";
    hint.textContent = "在长图上拖动框选裁剪区域，按 Esc 取消";
    const spacer = document.createElement("span");
    spacer.className = "spacer";
    const actions = document.createElement("div");
    actions.className = "result-actions";
    actions.append(
      toolButton("取消", "cancel", endCrop, { outlined: true }),
      toolButton(
        "应用裁剪",
        "check",
        () => void applyCrop().catch(() => notice("裁剪失败，请重试")),
        { solid: true },
      ),
    );
    toolbar.append(hint, spacer, actions);
    updateZoomLabel();
    return;
  }

  const zoom = document.createElement("div");
  zoom.className = "zoom-group";
  zoom.append(
    iconButton("minus", "缩小", () => setScale(scale / 1.25)),
    (() => {
      const label = document.createElement("span");
      label.className = "zoom-label";
      label.id = "zoomLabel";
      label.textContent = `${Math.round(scale * 100)}%`;
      return label;
    })(),
    iconButton("plus", "放大", () => setScale(scale * 1.25)),
    separator(),
    iconButton("fit", "适应窗口宽度", () => setScale(fitScale())),
    iconButton("one", "原始像素（100%）", () => setScale(1)),
  );

  const spacer = document.createElement("span");
  spacer.className = "spacer";

  const actions = document.createElement("div");
  actions.className = "result-actions";
  actions.append(
    toolButton("标注", "annotate", beginAnnotation),
    toolButton("裁剪", "crop", beginCrop, {
      disabled: output.length > 1,
      title: output.length > 1 ? "分段长图不支持裁剪" : "裁剪",
    }),
    separator(),
    toolButton(
      output.length > 1 ? "复制首段" : "复制",
      "copy",
      () => void copyComposed().catch(() => notice("复制失败，请尝试下载")),
      { outlined: true },
    ),
    toolButton(
      output.length > 1 ? "下载全部 PNG" : "下载 PNG",
      "download",
      () => void download().catch(() => notice("导出失败，请重试")),
      { solid: true },
    ),
  );
  toolbar.append(zoom, spacer, actions);
  updateZoomLabel();
}

function buildStrip(item: StoredItem): void {
  const host = $("strip");
  host.replaceChildren();
  if (item.kind !== "image" || !item.frames || item.frames.length <= 1) return;
  const gaps = new Set((item.gaps ?? []).map((gap) => gap.afterFrame));
  for (let i = 0; i < item.frames.length; i += 1) {
    const cell = document.createElement("span");
    if (gaps.has(i)) cell.classList.add("gap");
    cell.title = gaps.has(i) ? `第 ${i + 1} 屏（有拼接缺口）` : `第 ${i + 1} 屏`;
    host.append(cell);
  }
}

async function renderImage(item: StoredItem): Promise<void> {
  const settings = await loadSettings();
  const { overlapPx } = captureConfig(settings);
  currentDpr = item.frames?.[0]?.dpr || 1;
  currentItem = item;
  setHeader(item.name, `${item.width} × ${item.height} · ${item.frames?.length ?? 0} 屏`, true);
  buildDetailHeadActions(item);
  buildStrip(item);

  const rendered = await renderLongImage({
    frames: item.frames ?? [],
    blobs: item.blobs,
    overlapPx: item.overlapPx ?? overlapPx,
    region: item.region ?? null,
    overflow: item.overflow ?? settings.overflow,
  });
  if (rendered.blobs.length === 0) {
    showProblem("没有可拼接的画面，请回原网页从工具栏重新截图。");
    return;
  }
  output = rendered.blobs;
  await buildStage();

  $("meta").textContent =
    `${item.region ? "框选长截图" : "长截图"} · ${rendered.width} × ${rendered.height} · ${item.frames?.length ?? 0} 屏`;
  const notes: string[] = [];
  if (item.interrupted) notes.push("已提前停止，保留已截部分");
  if (item.failedFrames) notes.push(`${item.failedFrames} 屏未截到`);
  if (rendered.gaps.length) notes.push(`${rendered.gaps.length} 处缺口以斜纹标出`);
  if (rendered.segmentCount > 1)
    notes.push(`长图分为 ${rendered.segmentCount} 段，可复制首段或下载全部。分段图不支持裁剪`);
  if ((item.overflow ?? settings.overflow) === "clip" && rendered.height < item.height)
    notes.push("已按设置截到单张上限，末尾未导出");
  resultNote(notes.join("。"));
}

async function download(): Promise<void> {
  const base = safeName($("name").textContent || "长卷");
  const final = await annotator.composite(output);
  final.forEach((blob, index) =>
    downloadBlob(blob, `${base}${final.length > 1 ? `-${index + 1}` : ""}.png`),
  );
  notice(
    final.length > 1 ? `已请求下载 ${final.length} 段，请允许浏览器下载多个文件` : "已请求下载 PNG",
  );
}

async function remove(id: string): Promise<void> {
  try {
    await deleteItem(id);
  } catch (error) {
    notice(`删除失败：${String(error)}`);
    return;
  }
  window.location.href = "result.html?list=1";
}

/* ------------------------------ 录制结果 ------------------------------ */
async function exportGif(item: StoredItem, control: HTMLButtonElement): Promise<void> {
  if (!canExportGif(item.durationMs ?? 0)) return;
  control.disabled = true;
  notice("正在生成 GIF（最长取前 30 秒）…");
  try {
    const blob = await encodeGif(item.blobs[0]!);
    downloadBlob(blob, `${safeName($("name").textContent || item.name)}.gif`);
    notice("GIF 已下载到本地");
  } catch (error) {
    notice(`GIF 生成失败：${String(error)}`);
  } finally {
    control.disabled = false;
  }
}

function renderVideo(item: StoredItem): void {
  currentMode = "video";
  currentItem = item;
  const extension = item.mime.includes("mp4") ? "mp4" : "webm";
  setHeader(
    item.name,
    `${item.source === "region" ? "框选录制" : item.source === "screen" ? "屏幕录制" : item.source === "tab" ? "标签页录制" : "录制"} · ${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)} · ${extension.toUpperCase()}`,
    true,
  );
  buildDetailHeadActions(item);
  $("strip").replaceChildren();

  const host = viewer();
  host.className = "viewer";
  host.replaceChildren();
  const video = document.createElement("video");
  if (!item.blobs[0]?.size) {
    showProblem("录像没有可播放的内容，请回原网页从工具栏重新录制。");
    return;
  }
  video.controls = true;
  video.setAttribute("aria-label", "录制预览");
  video.addEventListener("error", () => {
    resultNote("浏览器无法播放这段录像，可下载原文件后尝试本地播放。");
    gifButton.disabled = true;
  });
  video.src = URL.createObjectURL(item.blobs[0]!);
  host.append(video);

  const toolbar = $("toolbar");
  toolbar.replaceChildren();
  const hint = document.createElement("span");
  hint.className = "toolbar-hint";
  hint.textContent = `${item.width} × ${item.height} · 仅存在本机`;
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  const actions = document.createElement("div");
  actions.className = "result-actions";

  const gifButton = toolButton("导出 GIF", "gif", () => void exportGif(item, gifButton), {
    outlined: true,
  });
  if (!canExportGif(item.durationMs ?? 0)) {
    gifButton.disabled = true;
    gifButton.title = "GIF 仅支持 30 秒以内的片段";
    hint.textContent += " · 仅 30 秒内可导出 GIF";
  }
  actions.append(
    gifButton,
    toolButton(
      `下载 ${extension.toUpperCase()}`,
      "download",
      () => {
        downloadBlob(
          item.blobs[0]!,
          `${safeName($("name").textContent || item.name)}.${extension}`,
        );
        notice("已请求下载录像");
      },
      { solid: true },
    ),
  );
  toolbar.append(hint, spacer, actions);
}

/* ------------------------------ 交互：缩放 / 平移 ------------------------------ */
function bindViewerInteractions(): void {
  const host = viewer();

  host.addEventListener(
    "wheel",
    (event) => {
      if (currentMode !== "image" || cropMode) return;
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const bounds = host.getBoundingClientRect();
      const px = event.clientX - bounds.left;
      const py = event.clientY - bounds.top;
      const contentX = host.scrollLeft + px;
      const contentY = host.scrollTop + py;
      const previous = scale;
      setScale(scale * (event.deltaY < 0 ? 1.12 : 1 / 1.12));
      const ratio = scale / previous;
      host.scrollLeft = contentX * ratio - px;
      host.scrollTop = contentY * ratio - py;
    },
    { passive: false },
  );

  let panning = false;
  let start = { x: 0, y: 0, left: 0, top: 0 };
  host.addEventListener("pointerdown", (event) => {
    if (currentMode !== "image" || cropMode || annotator.isActive() || event.button !== 0) return;
    if (scale <= fitScale() + 0.001) return;
    panning = true;
    host.classList.add("panning");
    start = {
      x: event.clientX,
      y: event.clientY,
      left: host.scrollLeft,
      top: host.scrollTop,
    };
    host.setPointerCapture(event.pointerId);
  });
  host.addEventListener("pointermove", (event) => {
    if (!panning) return;
    host.scrollLeft = start.left - (event.clientX - start.x);
    host.scrollTop = start.top - (event.clientY - start.y);
  });
  const stopPan = (event: PointerEvent) => {
    if (!panning) return;
    panning = false;
    host.classList.remove("panning");
    try {
      host.releasePointerCapture(event.pointerId);
    } catch {
      // 指针可能已经释放
    }
  };
  host.addEventListener("pointerup", stopPan);
  host.addEventListener("pointercancel", stopPan);
  window.addEventListener("resize", () => {
    if (currentMode === "image" && !cropMode) updateZoomLabel();
  });
}

/* ------------------------------ 入口 ------------------------------ */
async function init(): Promise<void> {
  bindViewerInteractions();
  $("back").addEventListener("click", () => {
    window.location.href = "result.html?list=1";
  });
  $("nameTrigger").addEventListener("click", () => {
    if ($("nameTrigger").dataset.editable === "true") void beginRename();
  });

  const dialog = $<HTMLDialogElement>("confirmDialog");
  $("dialogCancel").addEventListener("click", () => {
    dialogAction = null;
    dialog.close();
  });
  $("dialogConfirm").addEventListener("click", () => {
    const fn = dialogAction;
    dialogAction = null;
    dialog.close();
    fn?.();
  });

  const params = new URLSearchParams(window.location.search);
  if (params.has("list")) {
    await renderList();
    return;
  }
  const id = params.get("id");
  if (!id) {
    setHeader("没有指定结果", "", false);
    showProblem("请从全部结果中选择截图或录制。");
    return;
  }
  const item = await getItem(id);
  if (!item) {
    setHeader("结果已经不在了", "", false);
    showProblem("此结果可能已被清理或删除。要重新采集，请回到原网页点击工具栏中的长卷图标。");
    return;
  }
  if (item.kind === "image") await renderImage(item);
  else renderVideo(item);
}

void init().catch(() =>
  showProblem("结果没能打开，请重新加载。若仍失败，请回原网页从工具栏重新采集。", true),
);
