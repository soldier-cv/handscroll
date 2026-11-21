import "../../src/ui/app.css";
import { MSG, send } from "../../src/shared/messages";
import { deleteItem, downloadBlob, getItem, listItems, renameItem } from "../../src/shared/db";
import { captureConfig, loadSettings } from "../../src/shared/settings";
import { formatBytes, formatDuration } from "../../src/capture/geometry";
import { renderLongImage } from "../../src/capture/stitch";
import { ResultAnnotator } from "../../src/capture/annotate-result";
import { canExportGif, encodeGif } from "../../src/capture/gif";
import { fillThumb, loadThumbUrls, releaseThumbUrls } from "../../src/ui/thumbs";
import type { StoredItem, ItemSummary } from "../../src/shared/types";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const annotator = new ResultAnnotator($("annotBar") as HTMLDivElement, () => buildToolbar());
let currentDpr = 1;

const MIN_SCALE = 0.05;
const MAX_SCALE = 6;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const ICONS = {
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  one: '<svg viewBox="0 0 24 24"><path d="M4 9h16M4 15h16"/></svg>',
  annotate: '<svg viewBox="0 0 24 24"><path d="m4 20 4-1L19 8l-3-3L5 16zM14 6l3 3"/></svg>',
  crop: '<svg viewBox="0 0 24 24"><path d="M6 3v15h15M3 6h15v15"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/></svg>',
  rename: '<svg viewBox="0 0 24 24"><path d="m4 20 1-4L16 5l3 3L8 19zM14 7l3 3"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>',
  exit: '<svg viewBox="0 0 24 24"><path d="M10 5H5v14h5M14 8l4 4-4 4m4-4H9"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 7"/></svg>',
  cancel: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  gif: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10 10h4v4h-2.5a1.5 1.5 0 0 1 0-3"/></svg>',
} as const;

type IconName = keyof typeof ICONS;

/** 安静的工具按钮：图标 + 文案，与唯一的实心主按钮拉开层级。 */
function toolButton(
  label: string,
  icon: IconName,
  onClick: () => void,
  options: { solid?: boolean; on?: boolean; disabled?: boolean; title?: string } = {},
): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = options.solid ? "btn solid" : "tool-btn";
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
  $("note").textContent = message;
}

function setHeader(name: string, meta: string): void {
  $("name").textContent = name;
  $("meta").textContent = meta;
}

async function beginRename(): Promise<void> {
  if (!currentItem) return;
  const label = $("name");
  const original = label.textContent || "";
  const input = document.createElement("input");
  input.className = "name-input";
  input.value = original;
  label.replaceWith(input);
  input.focus();
  input.select();
  let settled = false;
  const commit = async (save: boolean) => {
    if (settled) return;
    settled = true;
    const value = input.value.trim();
    input.replaceWith(label);
    if (!save || !value || value === original) return;
    await renameItem(currentItem!.id, value);
    setHeader(value, $("meta").textContent || "");
    notice("已重命名");
  };
  input.addEventListener("keydown", (event) => {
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
async function renderList(): Promise<void> {
  currentMode = "list";
  const viewer = $("viewer");
  viewer.className = "viewer list-mode";
  viewer.replaceChildren();
  $("strip").replaceChildren();
  $("toolbar").replaceChildren();
  setHeader("全部结果", "");

  releaseThumbUrls();
  const items: ItemSummary[] = await listItems(50).catch(() => []);
  const thumbUrls = await loadThumbUrls(items.map((item) => item.id)).catch(
    (): Record<string, string> => ({}),
  );
  $("meta").textContent = `${items.length} 项 · 只存在这台机器上`;

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint";
    empty.textContent = "还没有记录。截一张或录一段，结果只存在本机。";
    viewer.append(empty);
    return;
  }
  const card = document.createElement("div");
  card.className = "listcard";
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "list-row";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "row-open";
    const thumb = document.createElement("span");
    thumb.className = "thumb";
    fillThumb(thumb, thumbUrls[item.id], item.kind === "image" ? "image" : "video");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent =
      item.kind === "image"
        ? `${item.width}×${item.height}`
        : `${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)}`;
    open.append(thumb, name, meta);
    open.addEventListener("click", () => {
      window.location.href = `result.html?id=${encodeURIComponent(item.id)}`;
    });
    row.append(open);
    card.append(row);
  }
  viewer.append(card);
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
let cropRectReader: () => { x: number; y: number; w: number; h: number } | null = () => null;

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
  viewer().classList.toggle("pannable", scale > fitScale() + 0.001);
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

async function buildStage(): Promise<void> {
  currentMode = "image";
  const host = viewer();
  host.className = "viewer";
  host.replaceChildren();
  images = [];

  output.forEach((blob) => {
    const wrap = document.createElement("div");
    wrap.className = "img-wrap";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(blob);
    img.draggable = false;
    wrap.append(img);
    host.append(wrap);
    images.push({ wrap, img, nw: 0, nh: 0 });
  });

  await Promise.all(
    images.map((entry) =>
      typeof entry.img.decode === "function"
        ? entry.img.decode().catch(() => undefined)
        : Promise.resolve(),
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
  rect: { x: number; y: number; w: number; h: number },
): void {
  box.style.left = `${rect.x}px`;
  box.style.top = `${rect.y}px`;
  box.style.width = `${rect.w}px`;
  box.style.height = `${rect.h}px`;
  label.textContent = `${Math.round(rect.w / scale)} × ${Math.round(rect.h / scale)}`;
}

function beginAnnotation(): void {
  if (cropMode) endCrop();
  annotator.activate();
  notice("在长图上画箭头、方框或文字，导出时会一起合成进图片");
}

async function copyComposed(): Promise<void> {
  const [blob] = await annotator.composite(output);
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
  if (output.length > 1) notice("超高页分段时只裁剪当前第一段，裁剪后可再单独保存");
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
  let rect: { x: number; y: number; w: number; h: number } | null = null;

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
    start = local(event);
    rect = { x: start.x, y: start.y, w: 0, h: 0 };
    box.classList.add("on");
    paintCrop(box, label, rect);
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
    paintCrop(box, label, rect);
  };
  const onUp = () => {
    start = null;
  };
  layer.addEventListener("pointerdown", onDown);
  layer.addEventListener("pointermove", onMove);
  layer.addEventListener("pointerup", onUp);
  window.addEventListener("pointerup", onUp);

  cropCleanup = () => {
    layer.removeEventListener("pointerdown", onDown);
    layer.removeEventListener("pointermove", onMove);
    layer.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointerup", onUp);
    layer.remove();
    rect = null;
  };
  // 记住当前选区，供「应用裁剪」读取
  cropRectReader = () => rect;
  notice("在长图上拖一个框，再点「应用裁剪」");
  buildToolbar();
}

async function applyCrop(): Promise<void> {
  const rect = cropRectReader();
  if (!rect || rect.w < 6 || rect.h < 6) {
    notice("先在长图上拖一个框再裁剪");
    return;
  }
  const bitmap = await createImageBitmap(output[0]!);
  const sx = rect.x / scale;
  const sy = rect.y / scale;
  const sw = Math.max(1, Math.round(rect.w / scale));
  const sh = Math.max(1, Math.round(rect.h / scale));
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(sw, bitmap.width);
  canvas.height = Math.min(sh, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return;
  }
  context.drawImage(
    bitmap,
    clamp(sx, 0, bitmap.width),
    clamp(sy, 0, bitmap.height),
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("裁剪失败"))), "image/png"),
  );
  output = [blob];
  cropMode = false;
  cropCleanup?.();
  cropCleanup = null;
  await buildStage();
  notice(`已裁剪为 ${canvas.width} × ${canvas.height}。下载和复制都会用裁剪后的图。`);
}

async function copyToClipboard(blob: Blob): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    notice("已复制到剪贴板");
  } catch (error) {
    notice(`复制失败：${String(error)}`);
  }
}

function buildToolbar(): void {
  const toolbar = $("toolbar");
  toolbar.replaceChildren();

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
    iconButton("one", "原始像素", () => setScale(1)),
  );
  toolbar.append(zoom, separator());

  const spacer = document.createElement("span");
  spacer.className = "spacer";
  toolbar.append(spacer);

  const actions = document.createElement("div");
  actions.className = "result-actions";
  const busy = annotator.isActive() || cropMode;

  if (annotator.isActive()) {
    actions.append(toolButton("退出标注", "exit", () => annotator.deactivate(), { solid: true }));
  } else {
    actions.append(toolButton("标注", "annotate", beginAnnotation));
  }
  if (cropMode) {
    actions.append(
      toolButton("应用裁剪", "check", () => void applyCrop(), { solid: true }),
      toolButton("取消裁剪", "cancel", endCrop),
    );
  } else {
    actions.append(toolButton("裁剪", "crop", beginCrop));
  }
  actions.append(toolButton("复制", "copy", () => void copyComposed()));
  actions.append(
    toolButton(
      "重截",
      "redo",
      () => void send(MSG.UI_CAPTURE, { mode: currentItem?.region ? "region" : "full" }),
    ),
  );
  actions.append(toolButton("重命名", "rename", () => void beginRename()));
  // 一屏只留一个实心主按钮：标注 / 裁剪态突出退出，否则突出「下载」
  actions.append(toolButton("下载", "download", () => void download(), { solid: !busy }));
  actions.append(
    toolButton("删除", "trash", () => {
      if (currentItem) void remove(currentItem.id);
    }),
  );
  toolbar.append(actions);
  updateZoomLabel();
}

function buildStrip(item: StoredItem): void {
  const host = $("strip");
  host.replaceChildren();
  if (item.kind !== "image" || !item.frames) return;
  const gaps = new Set((item.gaps ?? []).map((gap) => gap.afterFrame));
  for (let i = 0; i < item.frames.length; i += 1) {
    const cell = document.createElement("span");
    if (gaps.has(i)) cell.classList.add("gap");
    cell.title = `第 ${i + 1} 屏`;
    host.append(cell);
  }
}

async function renderImage(item: StoredItem): Promise<void> {
  const settings = await loadSettings();
  const { overlapPx } = captureConfig(settings);
  currentDpr = item.frames?.[0]?.dpr || 1;
  setHeader(item.name, `${item.width} × ${item.height} · ${item.frames?.length ?? 0} 屏`);
  buildStrip(item);

  const rendered = await renderLongImage({
    frames: item.frames ?? [],
    blobs: item.blobs,
    overlapPx,
    region: item.region ?? null,
    overflow: settings.overflow,
  });
  if (rendered.blobs.length === 0) {
    notice("这些帧没能拼成图，请重截一次");
    return;
  }
  currentItem = item;
  output = rendered.blobs;
  await buildStage();

  notice(
    rendered.segmentCount > 1
      ? `这张图超过单张上限，自动分成 ${rendered.segmentCount} 段，可分别下载；预览支持缩放与拖拽`
      : "可缩放、可拖拽、可裁剪。全部在本地处理，不上传",
  );
}

async function download(): Promise<void> {
  const base = safeName($("name").textContent || "长卷");
  const final = await annotator.composite(output);
  final.forEach((blob, index) =>
    downloadBlob(blob, `${base}${final.length > 1 ? `-${index + 1}` : ""}.png`),
  );
  notice(
    final.length > 1 ? `已导出 ${final.length} 段（超高页面自动分段）` : "已下载到本地（含标注）",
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
  notice("正在生成 GIF，只取前 30 秒…");
  try {
    const blob = await encodeGif(item.blobs[0]!);
    downloadBlob(blob, `${safeName($("name").textContent || item.name)}.gif`);
    notice("GIF 已下载（10fps，最长 30 秒）");
  } catch (error) {
    notice(`GIF 生成失败：${String(error)}`);
  } finally {
    control.disabled = false;
  }
}

function renderVideo(item: StoredItem): void {
  currentMode = "video";
  setHeader(item.name, `${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)}`);
  $("strip").replaceChildren();
  const host = viewer();
  host.className = "viewer";
  host.replaceChildren();
  const video = document.createElement("video");
  video.controls = true;
  video.src = URL.createObjectURL(item.blobs[0]!);
  host.append(video);

  const toolbar = $("toolbar");
  toolbar.replaceChildren();
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  const actions = document.createElement("div");
  actions.className = "result-actions";
  const extension = item.mime.includes("mp4") ? "mp4" : "webm";
  actions.append(
    toolButton("重录", "redo", () => void send(MSG.UI_RECORD, { source: item.source ?? "tab" })),
    toolButton("重命名", "rename", () => void beginRename()),
    toolButton("删除", "trash", () => void remove(item.id)),
  );
  const gifButton = toolButton("导出 GIF", "gif", () => void exportGif(item, gifButton));
  if (!canExportGif(item.durationMs ?? 0)) {
    gifButton.disabled = true;
    gifButton.title = "GIF 仅支持 30 秒以内的片段";
  }
  actions.append(gifButton);
  actions.append(
    toolButton(
      "下载",
      "download",
      () => {
        downloadBlob(
          item.blobs[0]!,
          `${safeName($("name").textContent || item.name)}.${extension}`,
        );
        notice("已下载到本地");
      },
      { solid: true },
    ),
  );
  toolbar.append(spacer, actions);
  notice(`${item.width} × ${item.height} · ${extension.toUpperCase()} · 保存在本地，到期自动清理`);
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
    if (currentMode !== "image" || cropMode || event.button !== 0) return;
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
  const params = new URLSearchParams(window.location.search);
  if (params.has("list")) {
    await renderList();
    return;
  }
  const id = params.get("id");
  if (!id) {
    setHeader("没有指定结果", "");
    $("viewer").replaceChildren();
    return;
  }
  const item = await getItem(id);
  if (!item) {
    setHeader("结果已经不在了", "");
    $("viewer").replaceChildren();
    notice("可能被自动清理删除了。回弹窗重新截一张就好。");
    return;
  }
  if (item.kind === "image") await renderImage(item);
  else renderVideo(item);
}

void init().catch((error) => notice(`结果没能打开：${String(error)}`));
