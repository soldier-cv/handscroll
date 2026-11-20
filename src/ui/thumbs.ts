/** 列表缩略图的展示胶水：只读 thumbs 表的小图，不碰原图 / 录像 Blob。 */

import { listThumbs } from "../shared/db";

let objectUrls: string[] = [];

export function releaseThumbUrls(): void {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
}

export async function loadThumbUrls(ids: string[]): Promise<Record<string, string>> {
  const blobs = await listThumbs(ids);
  const urls: Record<string, string> = {};
  for (const [id, blob] of Object.entries(blobs)) {
    const url = URL.createObjectURL(blob);
    objectUrls.push(url);
    urls[id] = url;
  }
  return urls;
}

/** 有图填图，没图（老数据 / 生成失败）回退到文字占位。 */
export function fillThumb(host: HTMLElement, url: string | undefined, fallback: string): void {
  host.replaceChildren();
  if (!url) {
    host.textContent = fallback;
    return;
  }
  const img = document.createElement("img");
  img.src = url;
  img.alt = "";
  img.className = "thumb-img";
  host.append(img);
}
