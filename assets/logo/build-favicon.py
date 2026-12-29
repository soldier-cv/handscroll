"""从 assets/icons 的 PNG 生成 favicon.ico（16/32/48），根目录与 public 各一份。"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / "assets" / "icons"

images = [Image.open(ICONS / f"icon{size}.png").convert("RGBA") for size in (16, 32, 48)]

for target in (ROOT / "favicon.ico", ROOT / "public" / "favicon.ico"):
    target.parent.mkdir(parents=True, exist_ok=True)
    images[-1].save(
        target,
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=images[:-1],
    )
    print(f"wrote {target.relative_to(ROOT)}")
