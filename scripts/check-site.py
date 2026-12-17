#!/usr/bin/env python3
"""사이트 전체 자체 점검 — CI와 로컬에서 같은 규칙으로 돌린다.

    python3 scripts/check-site.py

검사 항목
1. posts.json 형식 (slug·title·date·category, 파일 경로 규칙)
2. 글마다 정적 페이지가 있고 head 메타(제목·요약·OG·canonical·og:image)가 채워졌는지
3. 모든 HTML: CSP 존재 · 'unsafe-inline' 없음 · 인라인 <script> 없음
   · Pretendard CDN 링크에 integrity · 외부 링크에 rel=noopener
4. 내부 링크·이미지·파일 경로가 실제 파일을 가리키는지
5. 익명성: 실명 · 학교 · 학과 · 전화번호 · 개인 메일이 들어가지 않았는지
6. sitemap.xml · rss.xml 이 posts.json 과 맞는지

실패하면 종료 코드 1, 항목마다 이유를 찍는다.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://seo-tudio.github.io/SEOTUDIO_blog/"
CATEGORIES = {"Engineering", "AI", "Projects", "Log"}

# 공개되면 안 되는 값 — 익명성 규칙(README · topics).
PRIVATE_STRINGS = [
    "서민관",
    "경상국립대",
    "기계융합공학과",
    "7411-1636",
    "seo020901@gmail.com",
    "the.seotudio@gmail.com",
]

# HTML 안에서 스캔할 파일
HTML_FILES = ["index.html", "posts.html", "post.html"]

errors: list[str] = []
notes: list[str] = []


def fail(message: str) -> None:
    errors.append(message)


def load_posts() -> list[dict]:
    data = json.loads((ROOT / "posts" / "posts.json").read_text(encoding="utf-8"))
    posts = data.get("posts") if isinstance(data, dict) else data
    if not isinstance(posts, list):
        fail("posts.json: posts 배열이 없습니다")
        return []
    return posts


def check_posts(posts: list[dict]) -> None:
    seen = set()
    for index, post in enumerate(posts):
        where = f"posts.json[{index}]"
        if not isinstance(post, dict):
            fail(f"{where}: 객체가 아닙니다")
            continue
        slug = str(post.get("slug") or "")
        if not re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]*$", slug):
            fail(f"{where}: slug가 규칙에 맞지 않습니다 ({slug!r})")
            continue
        if slug in seen:
            fail(f"{where}: slug가 겹칩니다 ({slug})")
        seen.add(slug)
        if not str(post.get("title") or "").strip():
            fail(f"{where}: title이 비었습니다")
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", str(post.get("date") or "")):
            fail(f"{where}: date가 YYYY-MM-DD가 아닙니다")
        if post.get("category") not in CATEGORIES:
            fail(f"{where}: category는 {sorted(CATEGORIES)} 중 하나여야 합니다")
        if not (ROOT / "posts" / f"{slug}.md").exists():
            fail(f"{where}: 본문 posts/{slug}.md 가 없습니다")
        for item in post.get("files") or []:
            path = str((item or {}).get("path") or "")
            if not re.match(r"^posts/files/[A-Za-z0-9][A-Za-z0-9._/-]*$", path) or ".." in path:
                fail(f"{where}: 파일 경로가 posts/files/ 밖입니다 ({path})")
            elif not (ROOT / path).exists():
                fail(f"{where}: 파일이 없습니다 ({path})")
        summary = str(post.get("summary") or "")
        if len(summary) > 200:
            notes.append(f"{slug}: 요약이 깁니다({len(summary)}자) — 공유 카드에서 잘립니다")


def html_pages(posts: list[dict]) -> list[Path]:
    pages = [ROOT / name for name in HTML_FILES]
    pages += [ROOT / "posts" / f"{post['slug']}.html" for post in posts if post.get("slug")]
    return [page for page in pages if page.exists()]


def check_csp(page: Path, text: str) -> None:
    match = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', text)
    if not match:
        fail(f"{page.name}: CSP 메타가 없습니다")
        return
    csp = match.group(1)
    if "'unsafe-inline'" in csp:
        fail(f"{page.name}: CSP에 'unsafe-inline'이 남아 있습니다")
    for directive in ("default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'"):
        if directive not in csp:
            fail(f"{page.name}: CSP에 {directive} 가 없습니다")
    for source in re.findall(r"(?:script-src|style-src|font-src|frame-src)([^;]*)", csp):
        if "http:" in source:
            fail(f"{page.name}: CSP에 http: 출처가 있습니다")


def check_markup(page: Path, text: str) -> None:
    if re.search(r"<script(?![^>]*\bsrc=)[^>]*>", text) and "application/ld+json" not in text:
        fail(f"{page.name}: 인라인 <script>가 있습니다")
    if re.search(r"<style[\s>]", text):
        fail(f"{page.name}: 인라인 <style>이 있습니다")
    if re.search(r"\sstyle=\"", text):
        fail(f"{page.name}: style 속성이 있습니다 (CSP에서 막힙니다)")

    for link in re.findall(r'<link[^>]+rel="stylesheet"[^>]*>', text):
        if "cdn.jsdelivr.net" in link and "integrity=" not in link:
            fail(f"{page.name}: Pretendard CDN 링크에 integrity(SRI)가 없습니다")
        if "integrity=" in link and 'crossorigin="anonymous"' not in link:
            fail(f"{page.name}: SRI 링크에 crossorigin이 없습니다")

    for anchor in re.findall(r"<a\b[^>]*target=\"_blank\"[^>]*>", text):
        if "noopener" not in anchor:
            fail(f"{page.name}: target=_blank 링크에 rel=noopener가 없습니다")
    if "http://" in text.replace("http://www.w3.org", ""):
        fail(f"{page.name}: http:// 링크가 있습니다")


def check_legacy_page(text: str) -> None:
    """옛 주소(post.html)는 색인되지 않아야 한다 — 정본은 posts/<slug>.html."""
    if 'name="robots" content="noindex' not in text:
        fail("post.html: 옛 주소가 noindex 가 아닙니다 (정적 페이지와 중복 색인)")
    if 'rel="canonical"' in text:
        fail("post.html: canonical 이 남아 있습니다 — 글 값을 모르는 주소입니다")


def check_links(page: Path, text: str) -> None:
    base = page.parent
    for raw in re.findall(r'(?:href|src)="([^"]+)"', text):
        value = raw.strip()
        if not value or value.startswith(("#", "mailto:", "data:")):
            continue
        if value.startswith(SITE):
            value = value[len(SITE):]
            target = ROOT / value
        elif re.match(r"^[a-z][a-z0-9+.-]*:", value, re.I) or value.startswith("//"):
            continue
        else:
            target = (base / value.split("#")[0].split("?")[0]).resolve()
        if not str(target).startswith(str(ROOT)):
            fail(f"{page.relative_to(ROOT)}: 사이트 밖을 가리키는 상대 경로 ({raw})")
            continue
        if not target.exists():
            fail(f"{page.relative_to(ROOT)}: 없는 파일을 가리킵니다 ({raw})")


def check_static_page(post: dict, text: str) -> None:
    slug = post["slug"]
    name = f"posts/{slug}.html"
    required = {
        "og:title": f'content="{post["title"]}"',
        "og:image": "og-",
        "og:url": slug,
        "canonical": slug,
    }
    for label, needle in required.items():
        if needle not in text:
            fail(f"{name}: {label} 메타가 글 값을 담지 않았습니다")
    if f'<meta name="description" content="{post.get("summary", "")[:20]}' not in text:
        fail(f"{name}: description 메타가 글 요약과 다릅니다")
    if "<h1" not in text:
        fail(f"{name}: h1이 없습니다")
    if len(text) < 4000:
        fail(f"{name}: 본문이 비어 있습니다")
    if "application/ld+json" in text and "'sha256-" not in text:
        fail(f"{name}: JSON-LD 인라인 스크립트에 CSP 해시가 없습니다")


def check_privacy(page: Path, text: str) -> None:
    for value in PRIVATE_STRINGS:
        if value in text:
            fail(f"{page.relative_to(ROOT)}: 공개하면 안 되는 값이 들어 있습니다 ({value})")


def check_feeds(posts: list[dict]) -> None:
    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    rss = (ROOT / "rss.xml").read_text(encoding="utf-8")
    for post in posts:
        slug = post.get("slug")
        if f"{SITE}posts/{slug}.html" not in sitemap or f"{SITE}posts/{slug}.html" not in rss:
            fail(f"sitemap/rss 에 posts/{slug}.html 이 없습니다")
        if f"post.html?slug={slug}" in sitemap:
            fail("sitemap 에 옛 주소(post.html?slug=)가 남아 있습니다")
    if "<lastBuildDate>" not in rss:
        fail("rss.xml: lastBuildDate 가 없습니다")


def main() -> int:
    posts = load_posts()
    if not posts:
        print("posts.json 에 글이 없습니다", file=sys.stderr)
        return 1

    check_posts(posts)

    for page in html_pages(posts):
        text = page.read_text(encoding="utf-8")
        check_markup(page, text)
        check_csp(page, text)
        check_links(page, text)
        check_privacy(page, text)
        if page.name == "post.html":
            check_legacy_page(text)

    for post in posts:
        target = ROOT / "posts" / f"{post.get('slug')}.html"
        if not target.exists():
            fail(f"posts/{post.get('slug')}.html 이 없습니다 — gen-seo.py 를 돌리세요")
            continue
        check_static_page(post, target.read_text(encoding="utf-8"))

    for md in sorted((ROOT / "posts").glob("*.md")):
        text = md.read_text(encoding="utf-8")
        if re.search(r"^\s*\|.*\|\s*$", text, re.M):
            fail(f"posts/{md.name}: 표(|) 문법은 렌더러가 지원하지 않습니다")
        check_privacy(md, text)

    check_feeds(posts)

    for note in notes:
        print(f"참고: {note}")
    if errors:
        print(f"\n문제 {len(errors)}건", file=sys.stderr)
        for message in errors:
            print(f"  - {message}", file=sys.stderr)
        return 1

    print(f"사이트 점검 통과 — 페이지 {len(html_pages(posts))}개 · 글 {len(posts)}개")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
