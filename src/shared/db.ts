/**
 * 结果存储：IndexedDB。
 *
 * 为什么不用 chrome.storage.local：单条上限约 10 MB，长图逐帧和录像都会超。
 * MV3 service worker、offscreen document、扩展页面都能访问同一个扩展源的 IndexedDB，
 * 所以大 Blob 由 background / offscreen 直接落库，消息里只传元数据。
 */

import type { ItemSummary, StoredItem } from "./types";
import { summarize } from "./types";

const DB_NAME = "handscroll";
const DB_VERSION = 2;
const STORE = "items";
const INDEX_CREATED = "by_created";
const CHUNKS = "chunks";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex(INDEX_CREATED, "createdAt");
      }
      // 录制分片：边录边落库，避免长录制把内存撑爆
      if (!db.objectStoreNames.contains(CHUNKS)) {
        db.createObjectStore(CHUNKS, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const request = run(transaction.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => reject(transaction.error);
      }),
  );
}

export function makeId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `hs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function putItem(item: StoredItem): Promise<void> {
  await tx(STORE, "readwrite", (store) => store.put(item) as IDBRequest<IDBValidKey>);
}

export async function getItem(id: string): Promise<StoredItem | undefined> {
  return tx<StoredItem | undefined>(
    STORE,
    "readonly",
    (store) => store.get(id) as IDBRequest<StoredItem | undefined>,
  );
}

export async function renameItem(id: string, name: string): Promise<void> {
  const item = await getItem(id);
  if (!item) return;
  const next = name.trim().slice(0, 60);
  if (!next || next === item.name) return;
  await putItem({ ...item, name: next });
}

export async function deleteItem(id: string): Promise<void> {
  await tx(STORE, "readwrite", (store) => store.delete(id) as IDBRequest<undefined>);
}

/**
 * 录制分片：每攒够约 2 MB 就写一次 IndexedDB，内存里只留这一小段缓冲。
 * key 用零填充的序号，cursor 按 key 顺序读出来就是时间顺序。
 */
const chunkKey = (itemId: string, index: number) => `${itemId}:${String(index).padStart(6, "0")}`;

export async function appendChunk(itemId: string, index: number, blob: Blob): Promise<void> {
  await tx(
    CHUNKS,
    "readwrite",
    (store) =>
      store.put({ key: chunkKey(itemId, index), itemId, index, blob }) as IDBRequest<IDBValidKey>,
  );
}

export async function readChunks(itemId: string): Promise<Blob[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(CHUNKS, "readonly");
    const range = IDBKeyRange.bound(chunkKey(itemId, 0), chunkKey(itemId, 999_999));
    const request = transaction.objectStore(CHUNKS).openCursor(range);
    const blobs: Blob[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        db.close();
        resolve(blobs);
        return;
      }
      blobs.push((cursor.value as { blob: Blob }).blob);
      cursor.continue();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

export async function clearChunks(itemId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(CHUNKS, "readwrite");
    const range = IDBKeyRange.bound(chunkKey(itemId, 0), chunkKey(itemId, 999_999));
    const request = transaction.objectStore(CHUNKS).openCursor(range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        db.close();
        resolve();
        return;
      }
      cursor.delete();
      cursor.continue();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

/** 最近列表：只读元数据，不把 Blob 拉进内存。 */
export async function listItems(limit = 20): Promise<ItemSummary[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const index = transaction.objectStore(STORE).index(INDEX_CREATED);
    const request = index.openCursor(null, "prev");
    const items: ItemSummary[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || items.length >= limit) {
        db.close();
        resolve(items);
        return;
      }
      items.push(summarize(cursor.value as StoredItem));
      cursor.continue();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

/** 自动清理：只删过期条目，0 表示关闭。 */
export async function pruneItems(retentionDays: number): Promise<number> {
  if (retentionDays <= 0) return 0;
  const cutoff = Date.now() - retentionDays * 86_400_000;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    const index = transaction.objectStore(STORE).index(INDEX_CREATED);
    const request = index.openCursor(IDBKeyRange.upperBound(cutoff));
    let removed = 0;
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        db.close();
        resolve(removed);
        return;
      }
      cursor.delete();
      removed += 1;
      cursor.continue();
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

/** dataUrl → Blob，避免把上兆的 base64 字符串长期留在内存。 */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const response = await fetch(dataUrl);
  return response.blob();
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
