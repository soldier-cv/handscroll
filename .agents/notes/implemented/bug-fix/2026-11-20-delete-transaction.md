# Agent Note: 删除结果偶发不生效

Status: implemented

## Problem

用户反馈结果删除后条目仍留在列表里。`src/shared/db.ts` 的 `tx()` 在 `request.onsuccess` 时就 `resolve`，而 IndexedDB 事务此时尚未提交；结果页 `remove()` 拿到 resolve 后立刻 `location.href` 跳转，事务可能被中断，删除被回滚。此外 `deleteItem()` 只删 `items` store，录制分片 `chunks` 成为孤儿数据；弹窗「最近」列表也没有删除入口，只能点进结果页删。

## Decision

`tx()` 现在等 `transaction.oncomplete` 才 `resolve`，`request.onerror` / `transaction.onerror` / `transaction.onabort` 一律 `reject`。新增 `writeStores()` 做跨 store 原子写，`deleteItem(id)` 在同一事务里删 `items`、`chunks`（用 `chunkRange(id)` 覆盖全部分片）、`thumbs`；`pruneItems()` 先用只读游标收集过期 id，再用同一个事务清三张表。结果页 `remove()` 等删除真正完成后再跳转，失败时给出提示而不跳。弹窗最近列表每行加删除按钮，两段式（首次点击变「确认」），删除后就地刷新列表，不重开弹窗。

## Alternatives considered

- **跳转前 `setTimeout(100)` 等待** — 治标不治本，慢机器上事务仍可能来不及提交。
- **用 `chrome.storage.local` 再维护一份元数据镜像** — 双写带来不一致风险，且大对象仍必须留在 IndexedDB。

## Consequences

- **收益**：删除结果稳定生效，不再出现「删了又回来」；录像分片与列表缩略图随结果一起清理，不留孤儿数据。
- **代价与已知上限**：两段式删除多一次点击；确认态只存在当前行，列表重绘会复位。

## Verification

`tests/db.test.ts` 覆盖删除后条目 / 分片 / 缩略图同时消失，以及自动清理同步删缩略图。`npm run check` 全绿。
