#!/usr/bin/env python3
"""长卷 · 标志总览（自查用）

把印、横排、竖排、字标排在一张纸上，浅底与深墨底各一遍，并附 16 / 32 / 48 px 的实体尺寸。
配合 logo-design 的 render_png.py 出 PNG：

  python assets/logo/build-preview.py
  python <skill>/scripts/render_png.py assets/logo/kit.html -o assets/logo/kit.png --width 900 --height 1010

PNG 图标（data URI）比 <object> 稳，headless Chrome 不会因为 file:// 拿不到内容。
"""

from __future__ import annotations

import base64
from pathlib import Path

HERE = Path(__file__).resolve().parent
ICONS = HERE.parent / "icons"


def svg_data_uri(name: str) -> str:
    raw = (HERE / name).read_bytes()
    return "data:image/svg+xml;base64," + base64.b64encode(raw).decode("ascii")


def png_data_uri(name: str) -> str:
    raw = (ICONS / name).read_bytes()
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def item(src: str, width: str, label: str) -> str:
    return (
        f'<figure><img src="{src}" style="width:{width};display:block">'
        f'<figcaption>{label}</figcaption></figure>'
    )


def row(inner: str, tone: str = "light") -> str:
    return f'<div class="row {tone}">{inner}</div>'


rows = "".join(
    [
        row(
            item(svg_data_uri("handscroll-lockup-h.svg"), "300px", "横排 300px")
            + item(svg_data_uri("handscroll-lockup-h.svg"), "180px", "180px")
            + item(svg_data_uri("handscroll-lockup-h.svg"), "118px", "118px")
            + item(svg_data_uri("handscroll-lockup-h.svg"), "84px", "84px · 下限")
        ),
        row(
            item(svg_data_uri("handscroll-lockup-v.svg"), "150px", "竖排 150px")
            + item(svg_data_uri("handscroll-lockup-v.svg"), "96px", "96px")
            + item(svg_data_uri("handscroll-wordmark.svg"), "240px", "字标 240px")
            + item(svg_data_uri("handscroll-wordmark.svg"), "112px", "112px")
            + '<figure class="sealmin">'
            + "".join(
                f'<img src="{png_data_uri(f"icon{s}.png")}" style="height:{s}px;width:{s}px">'
                for s in (16, 32, 48)
            )
            + "<figcaption>图标 16 / 32 / 48 px</figcaption></figure>"
        ),
        row(
            item(svg_data_uri("handscroll-lockup-h-paper.svg"), "280px", "反白 · 横排")
            + item(svg_data_uri("handscroll-lockup-v-paper.svg"), "112px", "反白 · 竖排")
            + item(svg_data_uri("handscroll-wordmark-paper.svg"), "196px", "反白 · 字标"),
            "dark",
        ),
    ]
)

html = f"""<html><head><meta charset="utf-8"><style>
  body{{margin:0;padding:26px 30px;background:#EDE6D6;color:#221F18;
        font:12px/1.6 "Microsoft YaHei",system-ui,sans-serif}}
  h1{{font-size:14px;font-weight:600;margin:0 0 4px}}
  .sub{{color:#6E6757;margin-bottom:18px;font-size:11.5px}}
  .row{{display:flex;align-items:flex-end;gap:26px;flex-wrap:nowrap;
        padding:20px 24px;border-radius:12px;margin-bottom:12px}}
  .row.light{{background:#E4DCC9;border:1px solid #C9C0AA}}
  .row.dark{{background:#17150F}}
  .row.dark figcaption{{color:#9B9484}}
  figure{{margin:0}}
  figcaption{{font-size:10.5px;color:#6E6757;margin-top:8px;letter-spacing:.01em}}
  .sealmin{{display:flex;flex-direction:column;gap:0}}
  .sealmin img{{display:block;margin-bottom:8px}}
</style></head><body>
<h1>长卷 · 标志总览</h1>
<div class="sub">墨印 1 色 · 字标思源宋体 SemiBold 转曲 · 留白 = 印边长 22%</div>
{rows}
</body></html>
"""

(HERE / "kit.html").write_text(html, encoding="utf-8")
print("wrote kit.html")
