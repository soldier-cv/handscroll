import { describe, expect, it } from "vitest";
import { cropPixels } from "../src/capture/crop-rect";

describe("按预览实际尺寸裁剪", () => {
  it("窄图显示宽度被抬到 40 px 后，二次裁剪仍落在 10 px 的原图内", () => {
    expect(cropPixels({ x: 20, y: 4, w: 16, h: 20 }, { width: 40, height: 96 }, 10, 24)).toEqual({
      x: 5,
      y: 1,
      width: 4,
      height: 5,
    });
  });
  it("正常两倍显示时保留原有像素尺寸", () => {
    expect(
      cropPixels({ x: 30, y: 30, w: 20, h: 48 }, { width: 840, height: 600 }, 420, 300),
    ).toEqual({ x: 15, y: 15, width: 10, height: 24 });
  });
  it("分别映射两个轴，端点不越过原图", () => {
    expect(cropPixels({ x: 20, y: 30, w: 100, h: 100 }, { width: 40, height: 60 }, 10, 12)).toEqual(
      { x: 5, y: 6, width: 5, height: 6 },
    );
  });
  it("视图最右下角不足一个像素时，仍读取最后一个真实像素", () => {
    expect(
      cropPixels({ x: 39.7, y: 15.6, w: 0.3, h: 0.4 }, { width: 40, height: 16 }, 5, 2),
    ).toEqual({ x: 4, y: 1, width: 1, height: 1 });
  });
  it("无效布局或完全越界时拒绝输出", () => {
    const rect = { x: 12, y: 1, w: 4, h: 6 };
    expect(cropPixels(rect, { width: 0, height: 10 }, 20, 20)).toBeNull();
    expect(cropPixels(rect, { width: 10, height: 10 }, 20, 20)).toBeNull();
    expect(cropPixels({ ...rect, x: NaN }, { width: 40, height: 10 }, 20, 20)).toBeNull();
  });
});
