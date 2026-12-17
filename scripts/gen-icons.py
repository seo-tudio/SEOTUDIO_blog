#!/usr/bin/env python3
"""홈 화면 아이콘 생성 — assets/apple-touch-icon.png · assets/icon-192.png · assets/icon-512.png

    python3 scripts/gen-icons.py

배경은 브랜드 그린 그라데이션, 가운데는 brand-mark 와 같은 S.
아이콘은 4배로 그린 뒤 줄여서 가장자리를 매끈하게 만든다.
Pillow 가 필요하다:  python3 -m pip install pillow
"""

from __future__ import annotations

from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # pragma: no cover
    print("Pillow 가 필요합니다: python3 -m pip install pillow")
    raise SystemExit(1)

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "scripts" / ".font-cache"
FONT_URL = (
    "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/"
    "packages/pretendard/dist/public/static/Pretendard-{weight}.otf"
)
FALLBACKS = ["/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"]

TOP = (89, 227, 145)      # #59e391
MID = (46, 204, 113)      # #2ecc71
BOTTOM = (30, 158, 85)    # #1e9e55
INK = (5, 35, 15)         # --ink-on-brand

SIZES = {
    "apple-touch-icon.png": 180,
    "icon-192.png": 192,
    "icon-512.png": 512,
}
SCALE = 4


def font_path(weight: str = "Bold") -> str:
    target = CACHE / f"Pretendard-{weight}.otf"
    if target.exists():
        return str(target)
    try:
        import urllib.request

        CACHE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(FONT_URL.format(weight=weight), timeout=30) as res:
            target.write_bytes(res.read())
        return str(target)
    except Exception as err:  # 네트워크가 막혀도 아이콘은 만들어야 한다
        print(f"글꼴을 받지 못했습니다({weight}): {err}")
        for fallback in FALLBACKS:
            if Path(fallback).exists():
                return fallback
        raise


def gradient(size: int) -> Image.Image:
    image = Image.new("RGB", (size, size))
    draw = ImageDraw.Draw(image)
    for y in range(size):
        t = y / max(size - 1, 1)
        if t < 0.46:
            k = t / 0.46
            color = tuple(round(TOP[i] + (MID[i] - TOP[i]) * k) for i in range(3))
        else:
            k = (t - 0.46) / 0.54
            color = tuple(round(MID[i] + (BOTTOM[i] - MID[i]) * k) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return image


def build(size: int) -> Image.Image:
    big = size * SCALE
    image = gradient(big)
    draw = ImageDraw.Draw(image, "RGBA")

    font = ImageFont.truetype(font_path("Bold"), int(big * 0.52))
    box = draw.textbbox((0, 0), "S", font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    # 마스커블 안전 영역(가운데 80%) 안에 들어오도록 살짝 위로 올린다
    x = (big - w) / 2 - box[0]
    y = (big - h) / 2 - box[1] - big * 0.02
    draw.text((x, y), "S", font=font, fill=INK + (255,))

    return image.resize((size, size), Image.LANCZOS)


def main() -> int:
    out = ROOT / "assets"
    out.mkdir(parents=True, exist_ok=True)
    for name, size in SIZES.items():
        build(size).save(out / name, optimize=True)
        print(f"assets/{name} ({size}×{size})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
