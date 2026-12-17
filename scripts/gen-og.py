#!/usr/bin/env python3
"""OG 이미지(1200×630 PNG) 생성 — 대표 카드 1장 + 글마다 1장

    python3 scripts/gen-og.py

- assets/og-seotudio.png      사이트 대표 카드 (홈·글 목록·기본값)
- assets/og/<slug>.png        글마다의 카드 (제목·분류·날짜)

글꼴은 Pretendard 를 scripts/.font-cache 에 내려받아 쓴다(없으면 시스템의
한글 글꼴로 대체). Pillow 가 필요하다:  python3 -m pip install pillow

카드를 다시 만들지 않아도 사이트는 그대로 돌아간다 — gen-seo.py 가 글별
카드가 없으면 대표 카드를 쓴다.
"""

from __future__ import annotations

import io
import json
import sys
import urllib.request
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # pragma: no cover
    print("Pillow 가 필요합니다: python3 -m pip install pillow", file=sys.stderr)
    raise SystemExit(1)

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "scripts" / ".font-cache"
W, H = 1200, 630
S = 2  # 2배로 그린 뒤 줄여서 가장자리를 매끈하게

PAPER = (250, 250, 248)
INK = (14, 16, 17)
INK_2 = (107, 113, 103)
INK_3 = (163, 168, 159)
GREEN = (39, 174, 96)
GREEN_DARK = (27, 127, 69)
GRID = (243, 245, 241)
LINE = (215, 219, 211)

FONT_URL = (
    "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/"
    "packages/pretendard/dist/public/static/Pretendard-{weight}.otf"
)
FALLBACKS = {
    "Bold": ["/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"],
    "SemiBold": ["/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"],
    "Regular": ["/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"],
}


def font_path(weight: str) -> str:
    target = CACHE / f"Pretendard-{weight}.otf"
    if not target.exists():
        try:
            CACHE.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(FONT_URL.format(weight=weight), timeout=30) as res:
                target.write_bytes(res.read())
        except Exception as err:  # 네트워크가 막혀도 카드는 만들어야 한다
            print(f"글꼴을 받지 못했습니다({weight}): {err}", file=sys.stderr)
            for fallback in FALLBACKS[weight]:
                if Path(fallback).exists():
                    return fallback
            raise
    return str(target)


def load_fonts() -> dict[str, ImageFont.FreeTypeFont]:
    return {
        "bold": ImageFont.truetype(font_path("Bold"), 76 * S),
        "bold_xl": ImageFont.truetype(font_path("Bold"), 92 * S),
        "semi": ImageFont.truetype(font_path("SemiBold"), 34 * S),
        "mono": ImageFont.truetype(font_path("SemiBold"), 26 * S),
        "small": ImageFont.truetype(font_path("Regular"), 24 * S),
    }


def tracked(draw, xy, text, font, fill, tracking):
    """자간을 직접 넣어 그린다 (모노 라벨용)."""
    x, y = xy
    for char in text:
        draw.text((x, y), char, font=font, fill=fill)
        x += draw.textlength(char, font=font) + tracking


def wrap(draw, text, font, width):
    lines: list[str] = []
    for paragraph in str(text).split("\n"):
        words = paragraph.split(" ")
        line = ""
        for word in words:
            candidate = (line + " " + word).strip()
            if draw.textlength(candidate, font=font) <= width:
                line = candidate
                continue
            if line:
                lines.append(line)
            # 한 단어가 폭을 넘으면 글자 단위로 자른다
            while draw.textlength(word, font=font) > width:
                cut = len(word)
                while cut > 1 and draw.textlength(word[:cut], font=font) > width:
                    cut -= 1
                lines.append(word[:cut])
                word = word[cut:]
            line = word
        lines.append(line)
    return [line for line in lines if line]


def canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", (W * S, H * S), PAPER)
    draw = ImageDraw.Draw(image)
    step = 40 * S
    for x in range(0, W * S, step):
        draw.line([(x, 0), (x, H * S)], fill=GRID, width=1)
    for y in range(0, H * S, step):
        draw.line([(0, y), (W * S, y)], fill=GRID, width=1)
    return image, draw


def scaffold(draw, fonts, label: str, right: str) -> None:
    # 브랜드
    draw.ellipse([80 * S, 66 * S, 104 * S, 90 * S], fill=GREEN)
    tracked(draw, (120 * S, 62 * S), "SEOTUDIO", fonts["semi"], INK, 3 * S)
    right_font = fonts["mono"]
    right_width = draw.textlength(right, font=right_font)
    draw.text((1120 * S - right_width, 68 * S), right, font=right_font, fill=INK_3)
    draw.rectangle([80 * S, 118 * S, 168 * S, 123 * S], fill=GREEN)
    draw.text((80 * S, 140 * S), label, font=fonts["mono"], fill=INK_3)


def footer(draw, fonts, page_url: str, tags: str) -> None:
    draw.line([(80 * S, 520 * S), (1120 * S, 520 * S)], fill=LINE, width=S)
    tracked(draw, (80 * S, 548 * S), page_url, fonts["small"], INK_3, 0)
    if tags:
        width = draw.textlength(tags, font=fonts["small"])
        draw.text((1120 * S - width, 548 * S), tags, font=fonts["small"], fill=INK_3)


def motif(draw, cy: int = 350) -> None:
    """오른쪽에 옅게 두는 그리퍼 도해 — 마주 보는 죠 두 개와 그 사이 물체."""
    faint = (226, 235, 229)
    cx, cy = 1000 * S, cy * S
    half, arm, thick = 66 * S, 30 * S, 6 * S

    # 마주 보는 죠 (ㄷ 자 두 개)
    draw.line(
        [(cx - half - arm, cy - 62 * S), (cx - half, cy - 62 * S), (cx - half, cy + 62 * S), (cx - half - arm, cy + 62 * S)],
        fill=faint, width=thick, joint="curve",
    )
    draw.line(
        [(cx + half + arm, cy - 62 * S), (cx + half, cy - 62 * S), (cx + half, cy + 62 * S), (cx + half + arm, cy + 62 * S)],
        fill=faint, width=thick, joint="curve",
    )

    # 잡히는 물체
    draw.ellipse([cx - 24 * S, cy - 24 * S, cx + 24 * S, cy + 24 * S], outline=(200, 224, 209), width=5 * S)

    # 접근 방향을 알려 주는 가는 선
    for offset in (-30, 30):
        draw.line([(cx - half + 8 * S, cy + offset * S), (cx - 30 * S, cy + offset * S)], fill=faint, width=3 * S)
        draw.line([(cx + 30 * S, cy + offset * S), (cx + half - 8 * S, cy + offset * S)], fill=faint, width=3 * S)


def build_card(title: str, label: str, meta: str, tags: str, fonts, big: bool = False) -> Image.Image:
    image, draw = canvas()
    scaffold(draw, fonts, label, "FIELD NOTE / 2026")

    sizes = [92 * S, 84 * S, 76 * S] if big else [74 * S, 66 * S, 58 * S, 50 * S]
    max_lines = 2 if big else 3
    width = (980 if big else 800) * S

    font, lines = None, []
    for size in sizes:
        candidate = ImageFont.truetype(font_path("Bold"), size)
        wrapped = wrap(draw, title, candidate, width)
        if len(wrapped) <= max_lines:
            font, lines = candidate, wrapped
            break
    if font is None:
        font = ImageFont.truetype(font_path("Bold"), sizes[-1])
        lines = wrap(draw, title, font, width)[:max_lines]

    y = 196 * S
    for line in lines:
        draw.text((80 * S, y), line, font=font, fill=INK)
        y += int(font.size * 1.24)

    if meta:
        draw.text((80 * S, min(y + 26 * S, 470 * S)), meta, font=fonts["mono"], fill=GREEN_DARK)
        motif(draw, cy=430)
    else:
        motif(draw, cy=330)

    footer(draw, fonts, "seo-tudio.github.io/SEOTUDIO_blog", tags)
    return image.resize((W, H), Image.LANCZOS)


def main() -> int:
    fonts = load_fonts()
    posts = json.loads((ROOT / "posts" / "posts.json").read_text(encoding="utf-8"))["posts"]

    brand = build_card(
        "한 컷의 취향,\n한 걸음의 성장.",
        "PLAIN HTML · CSS · JS",
        "하드웨어 설계 · AI · 사이드 프로젝트",
        "",
        fonts,
        big=True,
    )
    (ROOT / "assets").mkdir(parents=True, exist_ok=True)
    brand.save(ROOT / "assets" / "og-seotudio.png", optimize=True)

    out_dir = ROOT / "assets" / "og"
    out_dir.mkdir(parents=True, exist_ok=True)
    made = 0
    for post in posts:
        day = str(post.get("date", ""))[:10]
        meta = f"{post.get('category', 'Log')} · {day}"
        tags = " · ".join(f"#{tag}" for tag in (post.get("tags") or [])[:3])
        card = build_card(post["title"], str(post.get("category", "Log")).upper(), meta, tags, fonts)
        card.save(out_dir / f"{post['slug']}.png", optimize=True)
        made += 1

    print(f"assets/og-seotudio.png · assets/og/*.png {made}장 생성")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
