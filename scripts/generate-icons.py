"""Generate minimal flat green circle icons for the QingYi Chrome extension."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def draw_icon(target_size: int) -> Image.Image:
    scale = 8
    size = target_size * scale
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = int(size * 0.08)
    draw.ellipse(
        [pad, pad, size - pad, size - pad],
        fill=(34, 197, 94, 255),
        outline=(22, 163, 74, 255),
        width=max(1, int(size * 0.03)),
    )

    return img.resize((target_size, target_size), Image.Resampling.LANCZOS)


for s in (16, 32, 48, 128):
    icon = draw_icon(s)
    icon.save(OUT_DIR / f"icon-{s}.png", "PNG")
    print(f"Generated icon-{s}.png")
