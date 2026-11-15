import "../../src/ui/app.css";
import { MSG, send } from "../../src/shared/messages";
import { deleteItem, downloadBlob, getItem, listItems } from "../../src/shared/db";
import { loadSettings, presetConfig } from "../../src/shared/settings";
import { formatBytes, formatDuration } from "../../src/capture/geometry";
import { renderLongImage } from "../../src/capture/stitch";
import type { Rect } from "../../src/shared/types";
import type { ItemSummary, StoredItem } from "../../src/shared/types";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

function button(label: string, className = "btn", onClick: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
}

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "长卷";
}

function notice(message: string): void {
  $("note").textContent = message;
}

async function renderList(): Promise<void> {
  $("name").textContent = "全部结果";
  $("meta").textContent = "只存在这台机器上";
  const items: ItemSummary[] = await listItems(50).catch(() => []);
  const viewer = $("viewer");
  viewer.style.height = "auto";
  viewer.style.minHeight = "180px";
  viewer.replaceChildren();
  $("strip").replaceChildren();
  $("actions").replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.style.color = "var(--on-ink)";
    empty.textContent = "还没有记录。截一张或录一段，结果只存在本机。";
    viewer.append(empty);
    return;
  }
  const list = document.createElement("div");
  list.style.width = "100%";
  for (const item of items) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "list-row";
    row.style.color = "var(--on-ink)";
    const thumb = document.createElement("span");
    thumb.className = "thumb";
    thumb.textContent = item.kind === "image" ? "图" : "片";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent =
      item.kind === "image" ? `${item.width}×${item.height}` : formatDuration(item.durationMs ?? 0);
    row.append(thumb, name, meta);
    row.addEventListener("click", () => {
      window.location.href = `result.html?id=${encodeURIComponent(item.id)}`;
    });
    list.append(row);
  }
  viewer.append(list);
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

async function copyToClipboard(blob: Blob): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    notice("已复制到剪贴板");
  } catch (error) {
    notice(`复制失败：${String(error)}`);
  }
}

async function renderImage(item: StoredItem): Promise<void> {
  const settings = await loadSettings();
  const { overlapPx } = presetConfig(settings);
  $("name").textContent = item.name;
  $("meta").textContent = `${item.width} × ${item.height} · ${item.frames?.length ?? 0} 屏`;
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

  let output = rendered.blobs;
  const viewer = $("viewer");
  const actions = $("actions");
  viewer.replaceChildren();
  actions.replaceChildren();

  const paint = () => {
    viewer.replaceChildren();
    for (const blob of output) {
      const wrap = document.createElement("div");
      wrap.className = "viewer-wrap";
      const image = document.createElement("img");
      image.src = URL.createObjectURL(blob);
      wrap.append(image);
      viewer.append(wrap);
    }
    return viewer.querySelector<HTMLImageElement>("img");
  };
  let firstImage = paint();

  let cropRect: Rect | null = null;
  let cropBox: HTMLDivElement | null = null;
  let cropCleanup: (() => void) | null = null;

  const beginCrop = () => {
    if (!firstImage || cropBox) return;
    cropBox = document.createElement("div");
    cropBox.className = "crop-box on";
    firstImage.parentElement!.append(cropBox);
    let start = { x: 0, y: 0 };
    const onDown = (event: PointerEvent) => {
      event.preventDefault();
      const rect = firstImage!.getBoundingClientRect();
      start = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      cropBox!.style.left = `${start.x}px`;
      cropBox!.style.top = `${start.y}px`;
      cropBox!.style.width = "0px";
      cropBox!.style.height = "0px";
    };
    const onMove = (event: PointerEvent) => {
      if (event.buttons !== 1 || !firstImage) return;
      const rect = firstImage.getBoundingClientRect();
      const x = Math.max(0, Math.min(event.clientX - rect.left, rect.width));
      const y = Math.max(0, Math.min(event.clientY - rect.top, rect.height));
      cropRect = {
        x: Math.min(start.x, x),
        y: Math.min(start.y, y),
        width: Math.abs(x - start.x),
        height: Math.abs(y - start.y),
      };
      cropBox!.style.left = `${cropRect.x}px`;
      cropBox!.style.top = `${cropRect.y}px`;
      cropBox!.style.width = `${cropRect.width}px`;
      cropBox!.style.height = `${cropRect.height}px`;
    };
    firstImage.parentElement!.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    notice("在预览上拖一个框，然后点「应用裁剪」");
    cropCleanup = () => {
      window.removeEventListener("pointermove", onMove);
      cropBox?.remove();
      cropBox = null;
    };
  };

  const applyCrop = async () => {
    if (!cropRect || cropRect.width < 8 || cropRect.height < 8 || !firstImage) {
      notice("先拖一个框再应用");
      return;
    }
    const bitmap = await createImageBitmap(output[0]!);
    const scale = bitmap.width / firstImage.getBoundingClientRect().width;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cropRect.width * scale));
    canvas.height = Math.max(1, Math.round(cropRect.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(
      bitmap,
      cropRect.x * scale,
      cropRect.y * scale,
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error("裁剪失败"))),
        "image/png",
      ),
    );
    output = [blob];
    cropCleanup?.();
    cropCleanup = null;
    cropRect = null;
    firstImage = paint();
    notice("已裁剪。下载和复制都会用裁剪后的图。");
  };

  actions.append(
    button("裁剪", "btn", beginCrop),
    button("应用裁剪", "btn", () => void applyCrop()),
    button("复制", "btn", () => void copyToClipboard(output[0]!)),
    button("重截", "btn", () => void send(MSG.UI_CAPTURE, { mode: "full" })),
  );
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  actions.append(spacer);
  actions.append(
    button("下载", "btn solid", () => {
      output.forEach((blob, index) =>
        downloadBlob(blob, `${safeName(item.name)}${output.length > 1 ? `-${index + 1}` : ""}.png`),
      );
      notice(output.length > 1 ? `已导出 ${output.length} 段（超高页面自动分段）` : "已下载到本地");
    }),
  );
  actions.append(
    button("删除", "text-btn", async () => {
      await deleteItem(item.id);
      window.location.href = "result.html?list=1";
    }),
  );
  notice(
    rendered.segmentCount > 1
      ? `这张图超过单张上限，自动分成 ${rendered.segmentCount} 段下载。全部在本地处理，不上传`
      : "全部在本地处理，不上传",
  );
}

async function renderVideo(item: StoredItem): Promise<void> {
  $("name").textContent = item.name;
  $("meta").textContent = `${formatDuration(item.durationMs ?? 0)} · ${formatBytes(item.size)}`;
  const viewer = $("viewer");
  viewer.replaceChildren();
  const video = document.createElement("video");
  video.controls = true;
  video.src = URL.createObjectURL(item.blobs[0]!);
  viewer.append(video);

  const actions = $("actions");
  actions.replaceChildren();
  actions.append(
    button("重录", "btn", () => void send(MSG.UI_RECORD, { source: "tab" })),
    button("删除", "text-btn", async () => {
      await deleteItem(item.id);
      window.location.href = "result.html?list=1";
    }),
  );
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  actions.append(spacer);
  actions.append(
    button("下载", "btn solid", () => {
      downloadBlob(item.blobs[0]!, `${safeName(item.name)}.webm`);
      notice("已下载到本地");
    }),
  );
  notice(`${item.width} × ${item.height} · WebM · 保存在本地，到期自动清理`);
}

async function init(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  if (params.has("list")) {
    await renderList();
    return;
  }
  const id = params.get("id");
  if (!id) {
    $("name").textContent = "没有指定结果";
    $("viewer").replaceChildren();
    return;
  }
  const item = await getItem(id);
  if (!item) {
    $("name").textContent = "结果已经不在了";
    $("viewer").replaceChildren();
    notice("可能被自动清理删除了。回弹窗重新截一张就好。");
    return;
  }
  if (item.kind === "image") await renderImage(item);
  else await renderVideo(item);
}

void init().catch((error) => notice(`结果没能打开：${String(error)}`));
