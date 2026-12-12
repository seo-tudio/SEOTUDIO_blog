#!/usr/bin/env python3
"""posts/posts.json → sitemap.xml, rss.xml

글을 추가한 뒤 한 번 돌리면 검색엔진·피드용 파일이 맞춰진다.

    python3 scripts/gen-seo.py

외부 라이브러리 없이 표준 라이브러리만 쓴다.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
SITE_BASE = "https://seo-tudio.github.io/SEOTUDIO_blog/"
KST = timezone(timedelta(hours=9))

FEED_TITLE = "SEOTUDIO"
FEED_DESCRIPTION = "SEOTUDIO의 한 컷 취향 자기개발 — 설계, AI, 로봇, 사이드 프로젝트를 기록합니다."


def load_posts() -> list[dict]:
    data = json.loads((ROOT / "posts" / "posts.json").read_text(encoding="utf-8"))
    posts = data if isinstance(data, list) else data.get("posts", [])
    posts = [p for p in posts if p.get("slug") and p.get("title")]
    posts.sort(key=lambda p: str(p.get("date", "")), reverse=True)
    return posts


def post_url(slug: str) -> str:
    return f"{SITE_BASE}post.html?slug={slug}"


def post_datetime(value: str) -> datetime:
    try:
        day = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    except ValueError:
        day = datetime.now(KST)
    return day.replace(tzinfo=KST)


def latest(posts: list[dict]) -> str:
    dates = [str(p.get("date", ""))[:10] for p in posts if p.get("date")]
    return max(dates) if dates else datetime.now(KST).strftime("%Y-%m-%d")


def build_sitemap(posts: list[dict]) -> str:
    stamp = latest(posts)
    rows = [
        ("", stamp, "weekly", "1.0"),
        ("posts.html", stamp, "weekly", "0.8"),
    ]
    for post in posts:
        rows.append((f"post.html?slug={post['slug']}", str(post.get("date", ""))[:10] or stamp, "monthly", "0.7"))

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


def main() -> int:
    posts = load_posts()
    if not posts:
        print("posts.json에 글이 없습니다.", file=sys.stderr)
        return 1

    (ROOT / "sitemap.xml").write_text(build_sitemap(posts), encoding="utf-8")
    (ROOT / "rss.xml").write_text(build_rss(posts), encoding="utf-8")
    print(f"sitemap.xml, rss.xml 갱신 — 글 {len(posts)}개")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
