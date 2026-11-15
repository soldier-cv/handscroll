import { describe, expect, it } from "vitest";
import {
  buildScrollPlan,
  clamp,
  computeStitchLayout,
  formatBytes,
  formatDuration,
  normalizeRect,
  splitIntoSegments,
} from "../src/capture/geometry";
import type { FrameMeta } from "../src/shared/types";

const frame = (docY: number, viewportHeight = 800, dpr = 1): FrameMeta => ({
  docY,
  viewportHeight,
  width: 1200 * dpr,
  height: viewportHeight * dpr,
  dpr,
});

describe("buildScrollPlan", () => {
  it("一屏就只抓一帧", () => {
    const plan = buildScrollPlan({ docHeight: 800, viewportHeight: 800, overlapPx: 80 });
    expect(plan.positions).toEqual([0]);
    expect(plan.step).toBe(720);
  });

  it("步长 = 视口 − 重叠带，最后一帧贴到文档底部", () => {
    const plan = buildScrollPlan({ docHeight: 2000, viewportHeight: 800, overlapPx: 80 });
    expect(plan.step).toBe(720);
    expect(plan.positions[0]).toBe(0);
    expect(plan.positions.at(-1)).toBe(1200);
    for (let i = 1; i < plan.positions.length; i += 1) {
      expect(plan.positions[i]! - plan.positions[i - 1]!).toBeLessThanOrEqual(720);
    }
  });

  it("重叠带不能把步长压成 0", () => {
    const plan = buildScrollPlan({ docHeight: 2000, viewportHeight: 800, overlapPx: 5000 });
    expect(plan.step).toBe(1);
    expect(plan.positions.at(-1)).toBe(1200);
  });

  it("框选长图从框顶开始滚", () => {
    const plan = buildScrollPlan({
      docHeight: 3000,
      viewportHeight: 800,
      overlapPx: 80,
      startY: 500,
    });
    expect(plan.positions[0]).toBe(500);
    expect(plan.positions.at(-1)).toBe(2200);
  });

  it("maxFrames 能截住超高页面", () => {
    const plan = buildScrollPlan({
      docHeight: 100_000,
      viewportHeight: 800,
      overlapPx: 80,
      maxFrames: 3,
    });
    expect(plan.positions).toHaveLength(3);
  });
});

describe("normalizeRect", () => {
  it("反向拖动也能得到正的矩形", () => {
    const rect = normalizeRect({ x: 200, y: 300 }, { x: 50, y: 100 }, { width: 800, height: 600 });
    expect(rect).toEqual({ x: 50, y: 100, width: 150, height: 200 });
  });

  it("太小的框直接丢弃", () => {
    expect(
      normalizeRect({ x: 10, y: 10 }, { x: 12, y: 12 }, { width: 800, height: 600 }),
    ).toBeNull();
  });

  it("框不会超出文档", () => {
    const rect = normalizeRect({ x: 700, y: 500 }, { x: 900, y: 700 }, { width: 800, height: 600 });
    expect(rect).toEqual({ x: 700, y: 500, width: 100, height: 100 });
  });
});

describe("computeStitchLayout", () => {
  it("首帧不裁头，末帧不裁尾，中间各让出半条重叠带", () => {
    const frames = [frame(0), frame(720), frame(1200)];
    const layout = computeStitchLayout(frames, 80);
    expect(layout.width).toBe(1200);
    expect(layout.height).toBe(2000);
    expect(layout.placements[0]).toMatchObject({ sourceY: 0, sourceHeight: 760, destY: 0 });
    expect(layout.placements[1]).toMatchObject({ sourceY: 40, sourceHeight: 720, destY: 760 });
    expect(layout.placements[2]).toMatchObject({ sourceY: 40, sourceHeight: 760, destY: 1240 });
  });

  it("缺帧会用 Gap 标出来，不靠颜色", () => {
    const frames = [frame(0), frame(1600)];
    const layout = computeStitchLayout(frames, 80);
    expect(layout.gaps).toEqual([{ afterFrame: 0, from: 800, to: 1600 }]);
  });

  it("设备像素比 2 时源与目的都按设备像素算", () => {
    const layout = computeStitchLayout([frame(0, 800, 2), frame(720, 800, 2)], 80);
    expect(layout.width).toBe(2400);
    expect(layout.placements[1]).toMatchObject({ sourceY: 80, sourceHeight: 1520, destY: 1520 });
  });

  it("超高页面标出需要分段", () => {
    const tall = Array.from({ length: 200 }, (_, i) => frame(i * 720, 800));
    const layout = computeStitchLayout(tall, 80);
    expect(layout.exceedsCanvas).toBe(true);
    expect(layout.maxSegmentHeight).toBeGreaterThan(0);
    expect(splitIntoSegments(layout.height, layout.maxSegmentHeight).length).toBeGreaterThan(1);
  });

  it("空数组返回全 0，不抛错", () => {
    expect(computeStitchLayout([], 80)).toMatchObject({
      width: 0,
      height: 0,
      placements: [],
      gaps: [],
    });
  });
});

describe("小工具", () => {
  it("clamp", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });

  it("时间与时长的显示", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(42_000)).toBe("00:42");
    expect(formatDuration(125_000)).toBe("02:05");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(12_400_000)).toMatch(/MB$/);
  });

  it("分段覆盖整个高度且不越界", () => {
    const segments = splitIntoSegments(1000, 300);
    expect(segments).toHaveLength(4);
    expect(segments.reduce((total, segment) => total + segment.height, 0)).toBe(1000);
    expect(segments.at(-1)?.height).toBe(100);
  });
});
