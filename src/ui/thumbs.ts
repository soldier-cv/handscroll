/** 列表缩略图的展示胶水：只读 thumbs 表的小图，不碰原图 / 录像 Blob。 */

import type { ItemSummary } from "../shared/types";
import { listThumbs } from "../shared/db";

let objectUrls: string[] = [];

export function releaseThumbUrls(): void {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
}

export async function loadThumbUrls(items: ItemSummary[]): Promise<Record<string, string>> {
  const ids = items.filter((item) => !item.hideThumb).map((item) => item.id);
  const blobs = await listThumbs(ids);
  const urls: Record<string, string> = {};
  for (const [id, blob] of Object.entries(blobs)) {
    const url = URL.createObjectURL(blob);
    objectUrls.push(url);
    urls[id] = url;
  }
  return urls;
}

/** 没图（老数据 / 生成失败）时用线性图标占位，不用「图 / 片」字形。 */
const FALLBACK: Record<"image" | "video", string> = {
  image:
    '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg>',
  video:
    '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 11 5-3v8l-5-3"/></svg>',
};

export function fillThumb(
  host: HTMLElement,
  url: string | undefined,
  kind: "image" | "video",
): void {
  host.replaceChildren();
  if (!url) {
    host.innerHTML = FALLBACK[kind];
    return;
  }
  const img = document.createElement("img");
  img.src = url;
  img.alt = "";
  img.className = "thumb-img";
  host.append(img);
}
