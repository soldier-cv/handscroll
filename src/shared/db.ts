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
const DB_VERSION = 3;
const STORE = "items";
const INDEX_CREATED = "by_created";
const CHUNKS = "chunks";
const THUMBS = "thumbs";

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
      // 列表缩略图：与结果同批落库，列表只读小图不碰原图 / 录像 Blob
      if (!db.objectStoreNames.contains(THUMBS)) {
        db.createObjectStore(THUMBS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * 等事务真正提交才 resolve。只等 request.onsuccess 会在调用方立刻导航 /
 * 关页时把事务中断，表现为「删了又回来」。
 */
function tx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        let result: T | undefined;
        const request = run(transaction.objectStore(storeName));
        request.onsuccess = () => {
          result = request.result;
        };
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => {
          db.close();
          resolve(result as T);
        };
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("事务被中断"));
      }),
  );
}

/** 跨 store 的原子写：删结果时 items / chunks / thumbs 必须一起提交。 */
function writeStores(
  storeNames: string[],
  run: (transaction: IDBTransaction) => void,
): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        run(transaction);
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("事务被中断"));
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
  await writeStores([STORE, CHUNKS, THUMBS], (transaction) => {
    transaction.objectStore(STORE).delete(id);
    transaction.objectStore(CHUNKS).delete(chunkRange(id));
    transaction.objectStore(THUMBS).delete(id);
  });
}

export async function putThumb(id: string, blob: Blob): Promise<void> {
  await tx(THUMBS, "readwrite", (store) => store.put({ id, blob }) as IDBRequest<IDBValidKey>);
}

export async function listThumbs(ids: string[]): Promise<Record<string, Blob>> {
  if (ids.length === 0) return {};
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(THUMBS, "readonly");
    const store = transaction.objectStore(THUMBS);
    const found: Record<string, Blob> = {};
    for (const id of ids) {
      const request = store.get(id) as IDBRequest<{ id: string; blob: Blob } | undefined>;
      request.onsuccess = () => {
        if (request.result?.blob) found[id] = request.result.blob;
      };
    }
    transaction.oncomplete = () => {
      db.close();
      resolve(found);
    };
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("事务被中断"));
  });
}

/**
 * 录制分片：每攒够约 2 MB 就写一次 IndexedDB，内存里只留这一小段缓冲。
 * key 用零填充的序号，cursor 按 key 顺序读出来就是时间顺序。
 */
const chunkKey = (itemId: string, index: number) => `${itemId}:${String(index).padStart(6, "0")}`;
const chunkRange = (itemId: string) =>
  IDBKeyRange.bound(chunkKey(itemId, 0), chunkKey(itemId, 999_999));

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
    const range = chunkRange(itemId);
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
    const range = chunkRange(itemId);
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

/** 自动清理：只删过期条目及其分片 / 缩略图，0 表示关闭。 */
export async function pruneItems(retentionDays: number): Promise<number> {
  if (retentionDays <= 0) return 0;
  const cutoff = Date.now() - retentionDays * 86_400_000;
  const db = await openDb();
  const ids = await new Promise<string[]>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readonly");
    const index = transaction.objectStore(STORE).index(INDEX_CREATED);
    const request = index.openKeyCursor(IDBKeyRange.upperBound(cutoff));
    const found: string[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(found);
        return;
      }
      found.push(String(cursor.primaryKey));
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => db.close();
  });
  if (ids.length === 0) return 0;
  await writeStores([STORE, CHUNKS, THUMBS], (transaction) => {
    for (const id of ids) {
      transaction.objectStore(STORE).delete(id);
      transaction.objectStore(CHUNKS).delete(chunkRange(id));
      transaction.objectStore(THUMBS).delete(id);
    }
  });
  return ids.length;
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
