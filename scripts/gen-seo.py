#!/usr/bin/env python3
"""posts/posts.json → 정적 글 페이지 · sitemap.xml · rss.xml

글을 추가한 뒤 한 번 돌리면 검색엔진·공유 크롤러가 읽는 파일이 맞춰진다.

    python3 scripts/gen-seo.py            # 생성
    python3 scripts/gen-seo.py --check    # 커밋된 결과와 다른지 확인 (CI 용)

만드는 것
- posts/<slug>.html   글마다의 정적 페이지 (제목·요약·OG·canonical 을 head 에 그대로)
- sitemap.xml         홈 · 글 목록 · 글별 정적 페이지
- rss.xml             같은 주소로 피드

외부 라이브러리 없이 표준 라이브러리만 쓴다.
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
SITE_BASE = "https://seo-tudio.github.io/SEOTUDIO_blog/"
KST = timezone(timedelta(hours=9))
TEMPLATE = ROOT / "scripts" / "static-post.template.html"

FEED_TITLE = "SEOTUDIO"
FEED_DESCRIPTION = "SEOTUDIO의 한 컷 취향 자기개발 — 설계, AI, 로봇, 사이드 프로젝트를 기록합니다."
OG_DEFAULT = "assets/og-seotudio.png"

FORBIDDEN_URL_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*:", re.I)


# --------------------------------------------------------------------- posts


def load_posts() -> list[dict]:
    data = json.loads((ROOT / "posts" / "posts.json").read_text(encoding="utf-8"))
    posts = data if isinstance(data, list) else data.get("posts", [])
    posts = [p for p in posts if p.get("slug") and p.get("title")]
    posts.sort(key=lambda p: str(p.get("date", "")), reverse=True)
    return posts


def post_page(slug: str) -> str:
    return f"posts/{slug}.html"


def post_url(slug: str) -> str:
    return SITE_BASE + post_page(slug)


def post_datetime(value: str) -> datetime:
    try:
        day = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    except ValueError:
        day = datetime.now(KST)
    return day.replace(tzinfo=KST)


def latest(posts: list[dict]) -> str:
    dates = [str(p.get("date", ""))[:10] for p in posts if p.get("date")]
    return max(dates) if dates else datetime.now(KST).strftime("%Y-%m-%d")


def og_image_for(slug: str) -> str:
    per_post = ROOT / "assets" / "og" / f"{slug}.png"
    path = f"assets/og/{slug}.png" if per_post.exists() else OG_DEFAULT
    return SITE_BASE + path


# ------------------------------------------------------------------ markdown
# 화면의 assets/app.js 렌더러와 같은 규칙으로 만든다. 두 결과가 달라지면
# 정적 페이지와 post.html?slug= 화면의 글이 달라 보이므로 규칙을 같이 고친다.


def esc(value: str) -> str:
    return html.escape(str(value), quote=True)


def safe_url(href: str, base: str, allow_mail: bool = False) -> str | None:
    value = str(href or "").strip()
    if not value:
        return None
    if re.match(r"^https?://", value, re.I):
        return value
    if allow_mail and re.match(r"^mailto:[^\s]+$", value, re.I):
        return value
    if FORBIDDEN_URL_SCHEME.match(value) or value[:2] == "//":
        return None
    if ".." in value or "\\" in value:
        return None
    return base + value


def inline(text: str, base: str) -> str:
    s = esc(text)
    codes: list[str] = []

    def keep_code(match: re.Match) -> str:
        codes.append("<code>" + match.group(1) + "</code>")
        return f"\x00{len(codes) - 1}\x00"

    s = re.sub(r"`([^`]+)`", keep_code, s)

    def image(match: re.Match) -> str:
        alt, src = match.group(1), match.group(2)
        url = safe_url(src, base)
        if not url:
            return alt
        return f'<img src="{url}" alt="{alt}" loading="lazy">'

    s = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", image, s)

    def link(match: re.Match) -> str:
        label, href = match.group(1), match.group(2)
        url = safe_url(href, base, allow_mail=True)
        if not url:
            return label
        external = re.match(r"^(https?://|mailto:)", url, re.I)
        extra = ' target="_blank" rel="noopener noreferrer"' if external else ""
        return f'<a href="{url}"{extra}>{label}</a>'

    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", link, s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(^|[^*])\*([^*\n]+)\*", r"\1<em>\2</em>", s)
    s = re.sub(r"~~([^~]+)~~", r"<del>\1</del>", s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: codes[int(m.group(1))] if int(m.group(1)) < len(codes) else "", s)
    return s


def heading_id(text: str) -> str:
    value = re.sub(r"<[^>]+>", "", str(text))
    value = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", value)
    value = value.strip().lower()
    value = re.sub(r"[^\w\s-]", "", value)
    value = re.sub(r"\s+", "-", value)
    return value or "section"


def is_block_start(line: str) -> bool:
    return bool(
        re.match(r"^\s*$", line)
        or re.match(r"^\s*```", line)
        or re.match(r"^#{1,6}\s+", line)
        or re.match(r"^\s*>\s?", line)
        or re.match(r"^\s*([-*+])\s+", line)
        or re.match(r"^\s*\d+[.)]\s+", line)
        or re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", line)
    )


def render_markdown(markdown: str, base: str = "") -> tuple[str, list[dict]]:
    """(html, headings) — headings 는 h2 · h3 만 담는다."""
    lines = str(markdown).replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out: list[str] = []
    headings: list[dict] = []
    used: dict[str, int] = {}
    i = 0

    def take_id(text: str) -> str:
        base_id = heading_id(text)
        candidate = base_id
        n = 2
        while candidate in used:
            candidate = f"{base_id}-{n}"
            n += 1
        used[candidate] = 1
        return candidate

    while i < len(lines):
        line = lines[i]

        if re.match(r"^\s*$", line):
            i += 1
            continue

        fence = re.match(r"^```([\w+-]*)\s*$", line)
        if fence:
            lang = fence.group(1)
            buf = []
            i += 1
            while i < len(lines) and not re.match(r"^```\s*$", lines[i]):
                buf.append(lines[i])
                i += 1
            i += 1
            cls = f' class="language-{esc(lang)}"' if lang else ""
            out.append(f"<pre><code{cls}>{esc(chr(10).join(buf))}</code></pre>")
            continue

        head = re.match(r"^(#{1,6})\s+(.*)$", line)
        if head:
            level = len(head.group(1))
            raw = head.group(2).strip()
            hid = take_id(re.sub(r"[*`~]", "", raw))
            if level in (2, 3):
                headings.append({"level": level, "id": hid, "text": re.sub(r"[*`~]", "", raw)})
            out.append(f'<h{level} id="{esc(hid)}">{inline(raw, base)}</h{level}>')
            i += 1
            continue

        if re.match(r"^\s*([-*_])(\s*\1){2,}\s*$", line):
            out.append("<hr>")
            i += 1
            continue

        if re.match(r"^\s*>\s?", line):
            quote = []
            while i < len(lines) and re.match(r"^\s*>\s?", lines[i]):
                quote.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            inner, _ = render_markdown("\n".join(quote), base)
            out.append(f"<blockquote>{inner}</blockquote>")
            continue

        if re.match(r"^\s*[-*+]\s+", line):
            items = []
            while i < len(lines) and re.match(r"^\s*[-*+]\s+", lines[i]):
                items.append(re.sub(r"^\s*[-*+]\s+", "", lines[i]))
                i += 1
            body = "".join(f"<li>{inline(item, base)}</li>" for item in items)
            out.append(f"<ul>{body}</ul>")
            continue

        if re.match(r"^\s*\d+[.)]\s+", line):
            items = []
            while i < len(lines) and re.match(r"^\s*\d+[.)]\s+", lines[i]):
                items.append(re.sub(r"^\s*\d+[.)]\s+", "", lines[i]))
                i += 1
            body = "".join(f"<li>{inline(item, base)}</li>" for item in items)
            out.append(f"<ol>{body}</ol>")
            continue

        para = []
        while i < len(lines) and not is_block_start(lines[i]):
            para.append(lines[i].strip())
            i += 1
        if para:
            out.append(f"<p>{inline(' '.join(para), base)}</p>")

    return "\n".join(out), headings


def reading_time(markdown: str) -> int:
    text = re.sub(r"```[\s\S]*?```", " ", str(markdown))
    text = re.sub(r"[#>*_`~\-\[\]()!|]", "", text)
    text = re.sub(r"\s", "", text)
    return max(1, round(len(text) / 450))


def format_date(value: str) -> str:
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(value or ""))
    if not m:
        return str(value or "")
    return f"{m.group(1)}. {m.group(2)}. {m.group(3)}."


def category_of(post: dict) -> str:
    cat = str(post.get("category") or "Log")
    return cat if cat in ("Engineering", "AI", "Projects", "Log") else "Log"


def tags_of(post: dict) -> list[str]:
    raw = post.get("tags")
    if not isinstance(raw, list):
        return []
    return [t.strip() for t in raw if isinstance(t, str) and t.strip()]


def files_of(post: dict) -> list[dict]:
    out = []
    for item in post.get("files") or []:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or "").strip()
        if not re.match(r"^posts/files/[A-Za-z0-9][A-Za-z0-9._/-]*$", path) or ".." in path:
            continue
        out.append(
            {
                "label": str(item.get("label") or path.rsplit("/", 1)[-1]),
                "path": path,
                "note": str(item.get("note") or "").strip()[:90],
            }
        )
    return out


def related_posts(post: dict, posts: list[dict], limit: int = 3) -> list[dict]:
    mine = set(tags_of(post))
    scored = []
    for other in posts:
        if other is post or other.get("slug") == post.get("slug"):
            continue
        shared = len(mine & set(tags_of(other)))
        scored.append((shared, str(other.get("date", "")), other))
    scored.sort(key=lambda row: (row[0], row[1]), reverse=True)
    return [row[2] for row in scored[:limit]]


# ------------------------------------------------------------------- markup


def meta_markup(post: dict, minutes: int) -> str:
    cat = category_of(post)
    return (
        f'<span class="cat" data-cat="{esc(cat)}">{esc(cat)}</span>'
        '<span class="dot"></span>'
        f'<time class="card-date" datetime="{esc(str(post.get("date", ""))[:10])}">{esc(format_date(post.get("date", "")))}</time>'
        '<span class="dot"></span>'
        f'<span class="read-time">약 {minutes}분</span>'
    )


def toc_markup(headings: list[dict], inline_mode: bool) -> str:
    items = []
    for heading in headings:
        cls = ' class="toc-item--sub"' if heading["level"] == 3 else ""
        items.append(
            f'<li{cls}><a class="toc-link" href="#{esc(heading["id"])}">{esc(heading["text"])}</a></li>'
        )
    return "".join(items) if inline_mode else "\n              ".join(items)


def related_markup(related: list[dict]) -> str:
    cards = []
    for other in related:
        cat = category_of(other)
        tags = "".join(
            f'<span class="related-tag">#{esc(tag)}</span>' for tag in tags_of(other)[:3]
        )
        cards.append(
            '<a class="related-card" href="'
            + esc(post_page(other["slug"]).split("/", 1)[1])
            + '" data-post-slug="'
            + esc(other["slug"])
            + '">'
            '<div class="related-top">'
            f'<span class="cat" data-cat="{esc(cat)}">{esc(cat)}</span>'
            f'<time class="related-date" datetime="{esc(str(other.get("date", ""))[:10])}">{esc(format_date(other.get("date", "")))}</time>'
            "</div>"
            f'<h3 class="related-title">{esc(other.get("title", ""))}</h3>'
            + (f'<div class="related-tags">{tags}</div>' if tags else "")
            + "</a>"
        )
    return "".join(cards)


def nav_markup(post: dict, posts: list[dict]) -> str:
    index = next((n for n, p in enumerate(posts) if p.get("slug") == post.get("slug")), -1)
    older = posts[index + 1] if 0 <= index < len(posts) - 1 else None
    newer = posts[index - 1] if index > 0 else None

    def entry(target: dict | None, label: str, cls: str) -> str:
        if not target:
            return '<span class="spacer"></span>'
        return (
            f'<a class="{cls}" href="{esc(target["slug"])}.html" data-post-slug="{esc(target["slug"])}">'
            f'<span class="dir">{esc(label)}</span>'
            f'<span class="name">{esc(target.get("title", ""))}</span>'
            "</a>"
        )

    return entry(older, "← 이전 글", "prev") + entry(newer, "다음 글 →", "next")


def files_plain_markup(post: dict) -> str:
    files = files_of(post)
    if not files:
        return ""
    rows = "".join(
        '<li><a href="../'
        + esc(item["path"])
        + '" download>'
        + esc(item["label"])
        + "</a>"
        + (f'<span>{esc(item["note"])}</span>' if item["note"] else "")
        + "</li>"
        for item in files
    )
    title = str(post.get("filesTitle") or "이 글에 쓴 파일")
    return (
        '\n          <section class="files-plain" id="files-plain" aria-label="'
        + esc(title)
        + '">\n            <p class="files-plain-kicker">SOURCE FILES</p>\n'
        + f"            <p class=\"files-plain-title\">{esc(title)}</p>\n"
        + f"            <ul>{rows}</ul>\n          </section>"
    )


def canonical_json(payload: dict) -> str:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return text.replace("<", " ").replace(">", " ")


def jsonld(post: dict, description: str, image: str, minutes: int) -> str:
    day = str(post.get("date", ""))[:10] or latest([post])
    payload = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": str(post.get("title", ""))[:110],
        "description": description,
        "image": image,
        "url": post_url(post["slug"]),
        "mainEntityOfPage": {"@type": "WebPage", "@id": post_url(post["slug"])},
        "datePublished": f"{day}T09:00:00+09:00",
        "dateModified": f"{day}T09:00:00+09:00",
        "inLanguage": "ko",
        "articleSection": category_of(post),
        "keywords": ", ".join(tags_of(post)),
        "timeRequired": f"PT{minutes}M",
        "author": {"@type": "Organization", "name": "SEOTUDIO", "url": SITE_BASE},
        "publisher": {
            "@type": "Organization",
            "name": "SEOTUDIO",
            "logo": {
                "@type": "ImageObject",
                "url": SITE_BASE + "assets/og-seotudio.png",
                "width": 1200,
                "height": 630,
            },
        },
        "isPartOf": {"@type": "Blog", "name": "SEOTUDIO", "url": SITE_BASE},
    }
    return canonical_json(payload)


def build_post_page(post: dict, posts: list[dict], template: str) -> str:
    markdown = (ROOT / "posts" / f"{post['slug']}.md").read_text(encoding="utf-8")
    article, headings = render_markdown(markdown, base="../")
    minutes = reading_time(markdown)
    description = str(post.get("summary") or "").strip()
    if not description:
        plain = re.sub(r"[#>*_`~\-\[\]()!|]", "", re.sub(r"```[\s\S]*?```", " ", markdown))
        description = re.sub(r"\s+", " ", plain).strip()[:180]
    image = og_image_for(post["slug"])
    ld = jsonld(post, description, image, minutes)
    digest = hashlib.sha256(ld.encode("utf-8")).digest()
    title = f"{post['title']} — SEOTUDIO"

    body = article + files_plain_markup(post)
    page = template
    for token, value in {
        "{{CSP_SCRIPT_HASH}}": f"'sha256-{base64.b64encode(digest).decode('ascii')}'",
        "{{TITLE}}": esc(title),
        "{{OG_TITLE}}": esc(post["title"]),
        "{{DESCRIPTION}}": esc(description),
        "{{CANONICAL}}": esc(post_url(post["slug"])),
        "{{OG_IMAGE}}": esc(image),
        "{{PUBLISHED}}": esc(f"{str(post.get('date', ''))[:10]}T09:00:00+09:00"),
        "{{SECTION}}": esc(category_of(post)),
        "{{SLUG}}": esc(post["slug"]),
        "{{H1}}": esc(post["title"]),
        "{{META}}": meta_markup(post, minutes),
        "{{LEAD}}": esc(description),
        "{{TOC_COUNT}}": str(len(headings)),
        "{{TOC_INLINE}}": toc_markup(headings, True),
        "{{TOC_ASIDE}}": toc_markup(headings, False),
        "{{ARTICLE}}": body,
        "{{RELATED}}": related_markup(related_posts(post, posts)),
        "{{NAV}}": nav_markup(post, posts),
        "{{JSONLD}}": ld,
    }.items():
        page = page.replace(token, value)
    return page


def post_pages(posts: list[dict]) -> dict[str, str]:
    template = TEMPLATE.read_text(encoding="utf-8")
    pages = {}
    for post in posts:
        md_path = ROOT / "posts" / f"{post['slug']}.md"
        if not md_path.exists():
            print(f"본문이 없는 글: {post['slug']} ({md_path.name})", file=sys.stderr)
            continue
        pages[post_page(post["slug"])] = build_post_page(post, posts, template)
    return pages


# ------------------------------------------------------------- feed · sitemap


def build_sitemap(posts: list[dict]) -> str:
    stamp = latest(posts)
    rows = [
        ("", stamp, "weekly", "1.0"),
        ("posts.html", stamp, "weekly", "0.8"),
    ]
    for post in posts:
        rows.append((post_page(post["slug"]), str(post.get("date", ""))[:10] or stamp, "monthly", "0.7"))

    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for path, lastmod, changefreq, priority in rows:
        lines.append("  <url>")
        lines.append(f"    <loc>{escape(SITE_BASE + path)}</loc>")
        lines.append(f"    <lastmod>{escape(lastmod)}</lastmod>")
        lines.append(f"    <changefreq>{changefreq}</changefreq>")
        lines.append(f"    <priority>{priority}</priority>")
        lines.append("  </url>")
    lines.append("</urlset>")
    return "\n".join(lines) + "\n"


def build_rss(posts: list[dict]) -> str:
    newest = post_datetime(latest(posts))
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        "  <channel>",
        f"    <title>{escape(FEED_TITLE)}</title>",
        f"    <link>{escape(SITE_BASE)}</link>",
        f"    <description>{escape(FEED_DESCRIPTION)}</description>",
        "    <language>ko</language>",
        f'    <atom:link href="{escape(SITE_BASE + "rss.xml")}" rel="self" type="application/rss+xml"/>',
        f"    <lastBuildDate>{format_datetime(newest)}</lastBuildDate>",
    ]

    for post in posts:
        url = post_url(post["slug"])
        lines.append("    <item>")
        lines.append(f"      <title>{escape(str(post.get('title', '')))}</title>")
        lines.append(f"      <link>{escape(url)}</link>")
        lines.append(f'      <guid isPermaLink="true">{escape(url)}</guid>')
        lines.append(f"      <pubDate>{format_datetime(post_datetime(post.get('date', '')))}</pubDate>")
        if post.get("category"):
            lines.append(f"      <category>{escape(str(post['category']))}</category>")
        if post.get("summary"):
            lines.append(f"      <description>{escape(str(post['summary']))}</description>")
        lines.append("    </item>")

    lines += ["  </channel>", "</rss>"]
    return "\n".join(lines) + "\n"


def main(argv: list[str]) -> int:
    posts = load_posts()
    if not posts:
        print("posts.json에 글이 없습니다.", file=sys.stderr)
        return 1

    outputs: dict[str, str] = {
        "sitemap.xml": build_sitemap(posts),
        "rss.xml": build_rss(posts),
    }
    outputs.update(post_pages(posts))

    if "--check" in argv:
        stale = []
        for relative, expected in outputs.items():
            target = ROOT / relative
            if not target.exists() or target.read_text(encoding="utf-8") != expected:
                stale.append(relative)
        if stale:
            print("gen-seo.py 결과와 커밋된 파일이 다릅니다:", file=sys.stderr)
            for relative in stale:
                print(f"  - {relative}", file=sys.stderr)
            print("python3 scripts/gen-seo.py 로 다시 만들고 함께 커밋하세요.", file=sys.stderr)
            return 1
        print(f"정적 페이지·피드 {len(outputs)}개 모두 최신 — 글 {len(posts)}개")
        return 0

    for relative, content in outputs.items():
        target = ROOT / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists() or target.read_text(encoding="utf-8") != content:
            target.write_text(content, encoding="utf-8")
    print(f"정적 글 페이지 {len(outputs) - 2}개 · sitemap.xml · rss.xml 갱신 — 글 {len(posts)}개")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
