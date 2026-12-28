"""Generate minimal flat monochrome icons for the QingYi Chrome extension."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def draw_icon(target_size: int) -> Image.Image:
    scale = 8
    size = target_size * scale
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(size * 0.06)
    radius = int(size * 0.22)
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=(20, 20, 20, 255),
        outline=(58, 58, 58, 255),
        width=max(1, int(size * 0.025)),
    )

    # Two simple horizontal white bars representing original + translated lines
    left = int(size * 0.24)
    bar_h = max(scale, int(size * 0.11))

    y1 = int(size * 0.34)
    draw.rounded_rectangle(
        [left, y1, int(size * 0.76), y1 + bar_h],
        radius=bar_h // 2,
        fill=(245, 245, 245, 255),
    )

    y2 = int(size * 0.56)
    draw.rounded_rectangle(
        [left, y2, int(size * 0.60), y2 + bar_h],
        radius=bar_h // 2,
        fill=(180, 180, 180, 255),
    )

    return img.resize((target_size, target_size), Image.Resampling.LANCZOS)


for s in (16, 32, 48, 128):
    icon = draw_icon(s)
    icon.save(OUT_DIR / f"icon-{s}.png", "PNG")
    print(f"Generated icon-{s}.png")
