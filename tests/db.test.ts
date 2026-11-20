import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  appendChunk,
  clearChunks,
  deleteItem,
  getItem,
  listItems,
  listThumbs,
  makeId,
  pruneItems,
  putItem,
  putThumb,
  readChunks,
} from "../src/shared/db";
import type { StoredItem } from "../src/shared/types";

const item = (id: string, createdAt: number): StoredItem => ({
  id,
  kind: "image",
  name: `结果 ${id}`,
  createdAt,
  width: 1200,
  height: 800,
  blobs: [new Blob(["x"], { type: "image/png" })],
  frames: [],
  gaps: [],
  size: 1,
  mime: "image/png",
});

describe("IndexedDB 结果存储", () => {
  beforeEach(async () => {
    for (const summary of await listItems(50)) await deleteItem(summary.id);
  });

  it("存取与最近列表按时间倒序", async () => {
    await putItem(item("a", 1000));
    await putItem(item("b", 3000));
    await putItem(item("c", 2000));
    expect((await getItem("a"))?.name).toBe("结果 a");
    expect(await getItem("missing")).toBeUndefined();
    expect((await listItems(2)).map((entry) => entry.id)).toEqual(["b", "c"]);
  });

  it("自动清理只删过期条目", async () => {
    const now = Date.now();
    await putItem(item("old", now - 10 * 86_400_000));
    await putItem(item("fresh", now));
    expect(await pruneItems(7)).toBe(1);
    expect(await getItem("old")).toBeUndefined();
    expect(await getItem("fresh")).toBeDefined();
    expect(await pruneItems(0)).toBe(0);
  });

  it("makeId 每次都不同", () => {
    expect(makeId()).not.toBe(makeId());
  });

  it("删除结果时分片与缩略图一并清掉", async () => {
    const id = makeId();
    await putItem(item(id, Date.now()));
    await appendChunk(id, 0, new Blob(["x"]));
    await putThumb(id, new Blob(["t"]));
    expect((await listThumbs([id]))[id]).toBeDefined();
    expect(await readChunks(id)).toHaveLength(1);

    await deleteItem(id);

    expect(await getItem(id)).toBeUndefined();
    expect((await listThumbs([id]))[id]).toBeUndefined();
    expect(await readChunks(id)).toEqual([]);
  });

  it("自动清理也会删掉过期条目的缩略图", async () => {
    const now = Date.now();
    const oldId = makeId();
    const freshId = makeId();
    await putItem(item(oldId, now - 10 * 86_400_000));
    await putItem(item(freshId, now));
    await putThumb(oldId, new Blob(["old"]));
    await putThumb(freshId, new Blob(["fresh"]));

    expect(await pruneItems(7)).toBe(1);
    expect((await listThumbs([oldId, freshId]))[oldId]).toBeUndefined();
    expect((await listThumbs([oldId, freshId]))[freshId]).toBeDefined();
  });
});

describe("录制分片边录边落库", () => {
  it("按序号读回，顺序不依赖写入时间", async () => {
    const id = makeId();
    await appendChunk(id, 2, new Blob(["ccc"]));
    await appendChunk(id, 0, new Blob(["a"]));
    await appendChunk(id, 1, new Blob(["bb"]));
    const chunks = await readChunks(id);
    expect(chunks.map((blob) => blob.size)).toEqual([1, 2, 3]);
    expect(await new Blob(chunks).text()).toBe("abbccc");
    await clearChunks(id);
    expect(await readChunks(id)).toEqual([]);
  });

  it("不同录制之间的分片互不串台", async () => {
    const a = makeId();
    const b = makeId();
    await appendChunk(a, 0, new Blob(["A"]));
    await appendChunk(b, 0, new Blob(["B"]));
    expect(await (await readChunks(a))[0]!.text()).toBe("A");
    expect(await (await readChunks(b))[0]!.text()).toBe("B");
    await clearChunks(a);
    expect(await readChunks(a)).toEqual([]);
    expect(await readChunks(b)).toHaveLength(1);
    await clearChunks(b);
  });
});
