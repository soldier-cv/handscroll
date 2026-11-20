# Agent Note: 结果列表显示真实缩略图

Status: implemented

## Problem

`docs/design.md` 规格要求最近列表每条显示缩略图，但实现只放了「图 / 片」文字占位。`ItemSummary` 刻意不携带 Blob，列表页也读不到图像数据，所以「全部结果」和弹窗「最近」都无法预览内容，用户必须逐条点进去。

## Decision

IndexedDB `DB_VERSION` 升到 3，新增 `thumbs` object store（keyPath `id`），存小尺寸 WebP Blob。`src/capture/thumbnail.ts` 提供两个生成器：长图在 background Service Worker 里用 `createImageBitmap(首帧)` + `OffscreenCanvas` 缩到最长边 320、`convertToBlob` 导出；录像在 offscreen document 里用 `<video>` 取约 10% 时长的一帧画到 canvas 导出。两者任何一步失败都返回 `null`，不阻塞结果落库。`listItems()` 仍只读元数据；新增 `listThumbs(ids)`，`src/ui/thumbs.ts` 把小图 Blob 转成 objectURL 填进 `.thumb`，结果页「全部结果」与弹窗「最近」共用这套胶水，行重绘时 revoke。老数据没有缩略图时回退文字占位，不做批量回填。缩略图随 `deleteItem` / `pruneItems` 一起清理。

## Alternatives considered

- **打开列表时从原 Blob 现算缩略图** — 无需改 DB 版本，但每次开列表都要把几十 MB 的大图或视频读进内存解码，明显更慢更吃内存。
- **把 dataURL 塞进 `ItemSummary`** — 实现简单，但 base64 走消息通道，违背「消息只传元数据」的既有设计。

## Consequences

- **收益**：列表直接看到内容，不必逐条点开；列表只读小图，不碰原图 / 录像 Blob。
- **代价与已知上限**：DB 版本升级一次；老结果仍显示文字占位，直到重新截图 / 录像。个别浏览器不支持 WebP 时回退 PNG，体积略大。录像取帧依赖元数据可读，失败时回退占位。

## Verification

`tests/db.test.ts` 覆盖 `putThumb` / `listThumbs` 存取及随删除清理。无头浏览器用注入的两条假结果 + 假缩略图渲染「全部结果」页，确认显示真实小图而非文字占位。`npm run check` 全绿。
