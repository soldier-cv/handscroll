import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { startTask, continueAfterRegion } from "../src/background/index";
import { finishCapture } from "../src/background/capture";
import { countdown, pauseRecord, resumeRecord, stopRecord } from "../src/background/record";
import { resetSession, session, status } from "../src/background/session";
import {
  buildScrollPlan,
  captureRegion,
  outputBounds,
  thumbnailBounds,
  progressPercent,
  computeStitchLayout,
} from "../src/capture/geometry";
import { toDocumentRect } from "../src/content/session";
import { nudge } from "../src/content/selection";
import { getItem, makeId } from "../src/shared/db";
import { MSG } from "../src/shared/messages";
import type { Envelope } from "../src/shared/messages";
import { summarize } from "../src/shared/types";
import { choiceIndex } from "../src/ui/choices";
import { shortensRetention } from "../src/shared/settings";

const frame = { width: 1200, height: 800, docY: 800, viewportHeight: 800, dpr: 1 };
const rect = { x: 260, y: 500, width: 420, height: 200 };
const region = { ...rect, y: 1300, height: 300 };
const tab = { id: 5, url: "http://localhost/", title: "样本" };
const send = vi.fn(async (_msg: Envelope) => ({ ok: true, started: true }));
const toTab = vi.fn(async (_id: number, _msg: Envelope) => ({ ok: true, started: true }));
const create = vi.fn();
beforeEach(() => {
  vi.stubGlobal("chrome", {
    runtime: { getURL: (p: string) => p, getContexts: async () => [{}], sendMessage: send },
    tabs: { get: async () => tab, query: async () => [tab], sendMessage: toTab, create },
    scripting: { executeScript: vi.fn() },
    tabCapture: { getMediaStreamId: async () => "id" },
    action: { setBadgeText: vi.fn(), setBadgeBackgroundColor: vi.fn() },
    storage: { local: { get: async () => ({}) } },
  });
  resetSession();
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("框选确认与任务互斥", () => {
  it("两个启动请求到达同一轮事件循环，只有一个能发起框选", async () => {
    const [a, b] = await Promise.all([
      startTask("capture", "region"),
      startTask("record", "region"),
    ]);
    expect(a.started).toBe(true);
    expect(b.started).toBe(false);
    expect(toTab.mock.calls.filter(([, m]) => m.type === MSG.PAGE_SELECT_REGION)).toHaveLength(1);
  });
  it("单一入口只启动框选，确认前既不截图也不录制", async () => {
    expect((await startTask("select", "region")).started).toBe(true);
    expect(session.state).toBe("selecting");
    expect(toTab).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        type: MSG.PAGE_SELECT_REGION,
        payload: { mode: "capture", requestId: session.selectionId },
      }),
    );
    expect(toTab.mock.calls.some(([, msg]) => msg.type === MSG.PAGE_START_CAPTURE)).toBe(false);
    expect(send.mock.calls.some(([msg]) => msg.type === MSG.REC_START)).toBe(false);
    const result = await continueAfterRegion(
      { requestId: session.selectionId!, mode: "record", rect, dpr: 1 },
      5,
    );
    expect(result.ok).toBe(true);
    expect(send.mock.calls.filter(([msg]) => msg.type === MSG.REC_START)).toHaveLength(1);
  });
  it("取消后拒绝上次的回调，也拒绝其他标签页的回调", async () => {
    await startTask("record", "region");
    const old = { mode: "record" as const, requestId: session.selectionId!, rect: null, dpr: 1 };
    expect(await continueAfterRegion(old, 5)).toEqual({ ok: true });
    expect(session.state).toBe("idle");
    await startTask("capture", "region");
    expect((await continueAfterRegion({ ...old, rect }, 5)).ok).toBe(false);
    expect(
      (await continueAfterRegion({ ...old, requestId: session.selectionId!, rect }, 7)).ok,
    ).toBe(false);
    expect(session.state).toBe("selecting");
  });
  it("预选长截图后可改录制，保留视口坐标和 DPR，倒计时不计入时长", async () => {
    await startTask("capture", "region");
    const selection = { mode: "record" as const, requestId: session.selectionId!, rect, dpr: 2 };
    await continueAfterRegion(selection, 5);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: MSG.REC_START,
        payload: expect.objectContaining({ source: "region", rect, dpr: 2 }),
      }),
    );
    expect(await status()).toMatchObject({ state: "countdown", elapsedMs: 0 });
    await countdown({ itemId: "old", secondsLeft: 0 });
    expect(session.state).toBe("countdown");
    vi.useFakeTimers();
    await countdown({ itemId: session.itemId!, secondsLeft: 0 });
    expect(session.state).toBe("recording");
    vi.advanceTimersByTime(1100);
    await pauseRecord();
    vi.advanceTimersByTime(2000);
    expect(await status()).toMatchObject({ state: "paused", elapsedMs: 1100 });
    await resumeRecord();
    vi.advanceTimersByTime(1200);
    await stopRecord();
    expect(await status()).toMatchObject({ state: "saving", elapsedMs: 2300 });
    expect((await continueAfterRegion(selection, 5)).ok).toBe(false);
  });
  it("预选录制后可改长截图，文档坐标含横纵偏移", async () => {
    vi.stubGlobal("window", { scrollX: 200, scrollY: 800 });
    const doc = toDocumentRect(rect);
    expect(doc).toStrictEqual({ ...rect, x: 460, y: 1300 });
    await startTask("record", "region");
    await continueAfterRegion(
      { mode: "capture", requestId: session.selectionId!, rect: doc, dpr: 1 },
      5,
    );
    expect(session.state).toBe("capturing");
    expect(toTab).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        type: MSG.PAGE_START_CAPTURE,
        payload: expect.objectContaining({ rect: doc }),
      }),
    );
    expect(captureRegion(doc, 1600, 1200, 200)).toEqual(region);
  });
  it.each([true, false])("旧录制请求返回 started=%s 不会重置新任务", async (started) => {
    let resolve!: (reply: { ok: boolean; started: boolean }) => void;
    const delayed = new Promise<{ ok: boolean; started: boolean }>((done) => {
      resolve = done;
    });
    send.mockImplementation(async (msg) =>
      msg.type === MSG.REC_START ? delayed : { ok: true, started: true },
    );
    const initial = startTask("record", "screen");
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: MSG.REC_START })),
    );
    const oldId = session.itemId;
    resetSession();
    await startTask("capture", "region");
    const newId = session.selectionId;
    resolve({ ok: started, started });
    expect(await initial).toEqual({ started: false, reason: "录制已取消" });
    expect(session.state).toBe("selecting");
    expect(session.selectionId).toBe(newId);
    const discards = send.mock.calls.filter(([msg]) => msg.type === MSG.REC_DISCARD);
    expect(discards).toEqual(
      started ? [[{ type: MSG.REC_DISCARD, payload: { itemId: oldId } }]] : [],
    );
    send.mockImplementation(async () => ({ ok: true, started: true }));
  });

  it("框选消息未送达后释放互斥锁", async () => {
    toTab
      .mockResolvedValueOnce({ ok: true, started: true })
      .mockResolvedValueOnce({ ok: false, started: false });
    expect((await startTask("capture", "region")).started).toBe(false);
    expect(session.state).toBe("idle");
    expect(session.lastError).toContain("框选");
  });
});

describe("页底裁切与隐私", () => {
  it("滚动最多到 800，裁剪从 1300 开始，输出 300 高", () => {
    const crop = captureRegion({ ...rect, y: 1300 }, 1600, 1200, 0);
    expect(
      buildScrollPlan({ startY: crop.y, viewportHeight: 800, docHeight: 1600, overlapPx: 80 })
        .positions,
    ).toEqual([800]);
    expect(outputBounds(computeStitchLayout([frame], 80), crop, 1)).toStrictEqual(region);
    expect(thumbnailBounds(crop, frame)).toStrictEqual({ ...rect, height: 300 });
  });
  it("高分屏首帧先扣实际滚动偏移，不缩放框外像素", () => {
    expect(thumbnailBounds(region, { ...frame, dpr: 2, width: 2400, height: 1600 })).toEqual({
      x: 520,
      y: 1000,
      width: 840,
      height: 600,
    });
    expect(thumbnailBounds(region, { ...frame, docY: 0 })).toBeNull();
  });
  it("提前停止时按实际图像尺寸保存，旧版未裁缩略图不展示", async () => {
    session.state = "capturing";
    session.itemId = makeId();
    session.frameBlobs = [new Blob(["png"])];
    session.framesMeta = [frame];
    const { id } = await finishCapture({
      itemId: session.itemId,
      frames: [frame],
      gaps: [],
      title: "样本",
      region: { ...region, height: 4000 },
      cancelled: true,
      failedFrames: 0,
      overflow: "split",
    });
    const saved = (await getItem(id!))!;
    expect(saved.height).toBe(300);
    expect(summarize(saved)).toMatchObject({ partial: true, hideThumb: false });
    expect(summarize({ ...saved, regionThumbCropped: undefined }).hideThumb).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("取消且未截到任何像素，不生成空结果", async () => {
    session.state = "capturing";
    session.itemId = makeId();
    await finishCapture({
      itemId: session.itemId,
      frames: [],
      gaps: [],
      title: "样本",
      region,
      cancelled: true,
      failedFrames: 0,
      overflow: "split",
    });
    expect(session.state).toBe("idle");
    expect(create).not.toHaveBeenCalled();
  });
});

describe("键盘、进度与设置", () => {
  it("方向键微调不越界，缩小不低于 24", () => {
    expect(nudge(rect, "ArrowRight", 10, false, { width: 680, height: 800 })).toEqual(rect);
    expect(nudge(rect, "ArrowUp", 10, false, { width: 800, height: 800 }).y).toBe(490);
    expect(
      nudge({ ...rect, height: 30 }, "ArrowUp", 10, true, { width: 800, height: 800 }).height,
    ).toBe(24);
  });
  it("单选组方向键循环，Home 和 End 跳转，Tab 离组", () => {
    expect(choiceIndex(0, 3, "ArrowLeft")).toBe(2);
    expect(choiceIndex(2, 3, "ArrowDown")).toBe(0);
    expect(choiceIndex(1, 3, "Home")).toBe(0);
    expect(choiceIndex(1, 3, "End")).toBe(2);
    expect(choiceIndex(1, 3, "Tab")).toBeNull();
  });
  it.each([
    [1, 4, 25],
    [-2, 1, 0],
    [2, 1, 100],
    [1, 0, 0],
    [Infinity, 1, 0],
  ])("进度 %s / %s 不越界", (d, t, p) => expect(progressPercent(d!, t!)).toBe(p));
  it("取消自动清理不弹警告，缩短或重新启用才确认", () => {
    expect(shortensRetention(0, 7)).toBe(true);
    expect(shortensRetention(30, 7)).toBe(true);
    expect(shortensRetention(7, 30)).toBe(false);
    expect(shortensRetention(7, 0)).toBe(false);
  });
});
