import type { Rect } from "../shared/types";
import { clamp } from "./geometry";

export interface PreviewCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 预览有最小显示宽度和布局取整，不能把缩放档位当成实际倍率。 */
export function cropPixels(
  rect: PreviewCrop,
  bounds: { width: number; height: number },
  width: number,
  height: number,
): Rect | null {
  if (
    ![rect.x, rect.y, rect.w, rect.h, bounds.width, bounds.height, width, height].every(
      Number.isFinite,
    ) ||
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    width < 1 ||
    height < 1 ||
    rect.w <= 0 ||
    rect.h <= 0 ||
    rect.x >= bounds.width ||
    rect.y >= bounds.height ||
    rect.x + rect.w <= 0 ||
    rect.y + rect.h <= 0
  )
    return null;
  const scaleX = width / bounds.width;
  const scaleY = height / bounds.height;
  const x = clamp(Math.round(rect.x * scaleX), 0, width - 1);
  const y = clamp(Math.round(rect.y * scaleY), 0, height - 1);
  const right = clamp(Math.round((rect.x + rect.w) * scaleX), x + 1, width);
  const bottom = clamp(Math.round((rect.y + rect.h) * scaleY), y + 1, height);
  return { x, y, width: right - x, height: bottom - y };
}
