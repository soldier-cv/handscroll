#!/usr/bin/env python3
"""长卷 · 组合标志生成器（印 + 字标）

字标「长卷」取思源宋体（Noto Serif SC，SIL OFL）SemiBold 的字形轮廓，
直接转成 path 写进 SVG，不依赖打开文件的人装了什么字体。

产出：
  handscroll-lockup-h.svg        横排：印在左，字标在右
  handscroll-lockup-v.svg        竖排：印在上，字标在下
  handscroll-wordmark.svg        只有字标
  以上各一份 -paper.svg          反白版（纸色填充，用于深墨底）

用法：
  python assets/logo/build-lockup.py
  python assets/logo/build-lockup.py --font "C:/Windows/Fonts/NotoSerifSC-VF.ttf"

依赖：pip install fonttools
"""

from __future__ import annotations

import argparse
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent

WORD = "长卷"
WEIGHT = 600
TRACKING = 40  # 字间空隙，1/25 em；汉字本来就密，再开大会散

SEAL_SIZE = 880  # 印的边长，与 1000 号字标的视觉高（≈940）大致等高
GAP_H = 240  # 横排：印与字标之间
GAP_V = 300  # 竖排：印与字标之间
CLEAR = 0.22  # 留白，印边长的倍数；随图形一起进 viewBox

INK = "#221F18"
PAPER = "#EDE6D6"


def fmt(v: float) -> str:
    s = f"{v:.2f}"
    return s.rstrip("0").rstrip(".")


def glyph_runs(font: TTFont, text: str, tracking: int):
    """返回 [(x 起点, path d, 墨迹框)] 与整段墨迹框。"""
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()
    runs = []
    x = 0.0
    for ch in text:
        name = cmap[ord(ch)]
        glyph = glyph_set[name]

        pen = SVGPathPen(glyph_set, ntos=fmt)
        glyph.draw(pen)

        bounds_pen = BoundsPen(glyph_set)
        glyph.draw(bounds_pen)

        runs.append((x, pen.getCommands(), bounds_pen.bounds))
        x += glyph.width + tracking

    return runs


def union(boxes):
    xs0 = min(b[0] for b in boxes)
    ys0 = min(b[1] for b in boxes)
    xs1 = max(b[2] for b in boxes)
    ys1 = max(b[3] for b in boxes)
    return (xs0, ys0, xs1, ys1)


def seal_markup(icon_body: str, left: float, bottom: float, size: float, color: str) -> str:
    """把 256 栅格里的印（40..216）摆到 left/bottom、边长 size 的位置。

    新版图标是「mask + 空心印框 + 实心 R」，不是单条 path；整段嵌进来，
    只把靛蓝替换成当前组合需要的颜色（mask 的黑白不参与换色）。
    """
    # 当前母版是 1024 画布上的展开长卷，可见方块大约在 100..924。
    scale = size / 824.0
    sx = left - 100 * scale
    sy = bottom + 919 * scale
    if color == PAPER:
        body = icon_body.replace("#353F90", PAPER).replace("#FFFFFF", INK).replace("#ffffff", INK)
    else:
        body = icon_body
    indented = "\n".join(f"      {line}" for line in body.splitlines())
    return (
        f'    <g transform="translate({fmt(sx)} {fmt(sy)}) scale({fmt(scale)} {fmt(-scale)})">\n'
        f"{indented}\n"
        "    </g>"
    )


def build(font: TTFont, icon_body: str, layout: str, color: str, title: str) -> str:
    """layout: h / v / word."""
    runs = glyph_runs(font, WORD, TRACKING)

    # 字标整体（含每个字的偏移）落在同一个 y 向上坐标系里
    boxes = [(x + b[0], b[1], x + b[2], b[3]) for (x, _, b) in runs]
    tx0, ty0, tx1, ty1 = union(boxes)

    if layout == "h":
        seal_bottom = (ty0 + ty1) / 2 - SEAL_SIZE / 2
        seal_left = tx0 - GAP_H - SEAL_SIZE
        seal = seal_markup(icon_body, seal_left, seal_bottom, SEAL_SIZE, color)
        boxes.append((seal_left, seal_bottom, seal_left + SEAL_SIZE, seal_bottom + SEAL_SIZE))
    elif layout == "v":
        seal_bottom = ty1 + GAP_V
        seal_left = (tx0 + tx1) / 2 - SEAL_SIZE / 2
        seal = seal_markup(icon_body, seal_left, seal_bottom, SEAL_SIZE, color)
        boxes.append((seal_left, seal_bottom, seal_left + SEAL_SIZE, seal_bottom + SEAL_SIZE))
    else:
        seal = ""

    x0, y0, x1, y1 = union(boxes)
    pad = CLEAR * SEAL_SIZE
    width = x1 - x0 + 2 * pad
    height = y1 - y0 + 2 * pad

    # y 向上的字形坐标 → y 向下的 viewBox：translate 到左上角，再沿 y 翻转
    shift_x = -x0 + pad
    shift_y = y1 + pad

    glyphs = "\n".join(
        f'    <path fill="{color}" transform="translate({fmt(x)} 0)" d="{d}"/>'
        for (x, d, _) in runs
    )

    body = "\n".join(part for part in (seal, glyphs) if part)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {fmt(width)} {fmt(height)}" '
        f'width="{fmt(width)}" height="{fmt(height)}" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>\n"
        f'  <g transform="translate({fmt(shift_x)} {fmt(shift_y)}) scale(1 -1)">\n'
        f"{body}\n"
        "  </g>\n"
        "</svg>\n"
    )


CURRENT = INK  # 占位：主流程使用


def main() -> None:
    parser = argparse.ArgumentParser(description="生成长卷的组合标志")
    parser.add_argument(
        "--font",
        default=r"C:\Windows\Fonts\NotoSerifSC-VF.ttf",
        help="思源宋体 / Noto Serif SC 的字体文件",
    )
    args = parser.parse_args()

    font = TTFont(args.font)
    font = instantiateVariableFont(font, {"wght": WEIGHT})

    icon = (HERE / "handscroll-icon.svg").read_text(encoding="utf-8")
    # 取 <title> 之后、</svg> 之前的整段（mask + 印框 + 字母）
    icon_body = icon.split("</title>", 1)[1].rsplit("</svg>", 1)[0].strip()

    outputs = {}
    for layout, base, title in (
        ("h", "handscroll-lockup-h", "长卷 handscroll · 横排组合标志"),
        ("v", "handscroll-lockup-v", "长卷 handscroll · 竖排组合标志"),
        ("word", "handscroll-wordmark", "长卷 · 字标"),
    ):
        for suffix, color in (("", INK), ("-paper", PAPER)):
            outputs[f"{base}{suffix}.svg"] = build(font, icon_body, layout, color, title)

    for name, content in outputs.items():
        (HERE / name).write_text(content, encoding="utf-8")

    print("wrote " + ", ".join(outputs))


if __name__ == "__main__":
    main()
