import { describe, expect, it } from "vitest";
import { GIF_MAX_SECONDS, canExportGif, gifFrameCount } from "../src/capture/gif";

describe("GIF 导出范围", () => {
  it("只放行 30 秒以内的片段", () => {
    expect(canExportGif(0)).toBe(false);
    expect(canExportGif(29_000)).toBe(true);
    expect(canExportGif(GIF_MAX_SECONDS * 1000)).toBe(true);
    expect(canExportGif(GIF_MAX_SECONDS * 1000 + 1)).toBe(false);
  });

  it("帧数按帧率算且不超过上限", () => {
    expect(gifFrameCount(1000, 10)).toBe(10);
    expect(gifFrameCount(2500, 10)).toBe(25);
    expect(gifFrameCount(GIF_MAX_SECONDS * 1000 + 5000, 10)).toBe(GIF_MAX_SECONDS * 10);
  });
});
