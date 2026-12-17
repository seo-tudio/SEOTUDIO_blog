/* ==========================================================================
   SEOTUDIO — static blog runtime
   - theme toggle with localStorage persistence
   - home: loads posts/posts.json, renders the two latest posts as a preview
   - home: live pulse — count-up stats, vibe switch, leaf clap burst
   - posts: loads posts/posts.json, renders cards + sliding segmented filter
   - post: loads posts/<slug>.md, renders a small, safe Markdown subset
   - motion: scroll progress, scroll reveal, subtle card tilt, toast
   No dependencies, no build step.
   ========================================================================== */

(function () {
  "use strict";

  var THEME_KEY = "seotudio-theme";
  var VIBE_KEY = "seotudio-vibe";
  var CLAP_KEY = "seotudio-claps";
  var CATEGORIES = ["All", "Engineering", "AI", "Projects", "Log"];
  var EMAIL = "seo_tudio_0@naver.com";
  var SITE_URL = "https://seo-tudio.github.io/SEOTUDIO_blog/";
  var SITE_NAME = "SEOTUDIO";

  /* 글마다의 정적 페이지(posts/<slug>.html)는 한 단계 아래 폴더에서 같은
     자산을 쓴다. body의 data-base로 그 차이만 흡수한다. */
  var BASE = (document.body && document.body.getAttribute("data-base")) || "";

  /* pushState 로 주소가 바뀌면 상대 경로는 다른 곳을 가리키게 된다.
     문서 루트는 스크립트를 처음 읽을 때의 주소로 한 번만 고정한다. */
  var ROOT_URL = new URL(BASE || "./", window.location.href).href;

  /* Giscus 근로 설정 — 값은 gh api / GraphQL로 직접 조회한 것만 넣는다.
     categoryId가 비어 있으면 저장소의 Discussions가 꺼져 있다는 뜻이라
     댓글 위젯을 마운트하지 않는다(가짜 ID 금지). */
  var GISCUS = {
    repo: "seo-tudio/SEOTUDIO_blog",
    repoId: "R_kgDOWE-2Tw",
    category: "General",
    categoryId: "DIC_kwDOWE-2T84DNT2F",
    termPrefix: "seotudio/posts/",
    theme: { light: "light", dark: "dark_dimmed" }
  };

  var reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var finePointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ---------------------------------------------------------------- theme */

  function initTheme() {
    var root = document.documentElement;
    var btn = document.getElementById("theme-toggle");

    function current() {
      // The inline <head> script always resolves a theme on load.
      return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
    }

    function paint() {
      var isDark = current() === "dark";
      if (!btn) return;
      btn.setAttribute("aria-pressed", isDark ? "true" : "false");
      btn.setAttribute("aria-label", isDark ? "라이트 모드로 전환" : "다크 모드로 전환");
      btn.setAttribute("title", isDark ? "라이트 모드" : "다크 모드");
    }

    paint();
    syncGiscusTheme();

    if (btn) {
      btn.addEventListener("click", function () {
        var next = current() === "dark" ? "light" : "dark";
        root.setAttribute("data-theme", next);
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch (e) {
          /* private mode: theme still applies for this page */
        }
        paint();
        syncGiscusTheme();
        updateProgress();
      });
    }
  }

  /* ------------------------------------------------------------- helpers */

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // A link or image may only point at http(s), mailto, or a relative path
  // inside the site. Anything else (javascript:, data:, ../) is dropped.
  function safeUrl(href, allowMail) {
    var value = String(href || "").trim();
    if (!value) return null;
    if (/^https?:\/\//i.test(value)) return value;
    if (allowMail && /^mailto:[^\s]+$/i.test(value)) return value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.slice(0, 2) === "//") return null;
    if (value.indexOf("..") !== -1 || value.indexOf("\\") !== -1) return null;
    return value;
  }

  // 상대 경로는 지금 문서 기준이 아니라 사이트 루트 기준으로 만든다.
  // 시트로 글을 열면 주소가 바뀌어 있어서 상대 경로가 어긋나기 때문이다.
  function absoluteUrl(value) {
    if (/^(https?:\/\/|mailto:)/i.test(value)) return value;
    return value.charAt(0) === "/" ? value : ROOT_URL + value;
  }

  /* 마크다운이 만든 HTML을 DOM에 붙이기 전에 한 번 더 거른다.
     렌더러가 뚫려도 스크립트·이벤트 속성·위험한 URL은 여기서 막힌다.
     허용 목록은 렌더러가 실제로 만드는 태그와 속성만 담는다. */
  var SAFE_TAGS = {
    A: 1, P: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
    UL: 1, OL: 1, LI: 1, BLOCKQUOTE: 1, PRE: 1, CODE: 1,
    STRONG: 1, EM: 1, DEL: 1, HR: 1, BR: 1, IMG: 1, SPAN: 1, DIV: 1,
    TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TH: 1, TD: 1,
    FIGURE: 1, FIGCAPTION: 1
  };
  var SAFE_ATTRS = {
    A: ["href", "title", "target", "rel"],
    IMG: ["src", "alt", "width", "height", "loading"],
    CODE: ["class"],
    PRE: ["class"],
    SPAN: ["class"],
    DIV: ["class"],
    H1: ["id"], H2: ["id"], H3: ["id"], H4: ["id"], H5: ["id"], H6: ["id"],
    TH: ["colspan", "rowspan"],
    TD: ["colspan", "rowspan"]
  };

  function sanitizeTree(root) {
    if (!root || !root.querySelectorAll) return root;
    Array.prototype.slice.call(root.querySelectorAll("*")).forEach(function (el) {
      var tag = String(el.tagName || "").toUpperCase();
      if (!SAFE_TAGS[tag]) {
        if (el.parentNode) el.parentNode.removeChild(el);
        return;
      }
      var allowed = SAFE_ATTRS[tag] || [];
      Array.prototype.slice.call(el.attributes).forEach(function (attr) {
        var name = String(attr.name || "").toLowerCase();
        if (allowed.indexOf(name) === -1) {
          el.removeAttribute(attr.name);
          return;
        }
        if (name === "href" || name === "src") {
          var url = safeUrl(attr.value, name === "href");
          if (!url) el.removeAttribute(attr.name);
        }
      });
      if (tag === "A" && el.getAttribute("target") === "_blank") {
        el.setAttribute("rel", "noopener noreferrer");
      }
    });
    return root;
  }

  /* html은 이미 렌더러를 거친 문자열이다. template 안에서 파싱하므로
     스크립트는 실행되지 않고, 걸러낸 뒤에만 화면에 붙는다. */
  function mountMarkup(el, html) {
    if (!el) return;
    var tpl = document.createElement("template");
    tpl.innerHTML = String(html == null ? "" : html);
    sanitizeTree(tpl.content);
    el.textContent = "";
    el.appendChild(tpl.content);
  }

  function formatDate(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ""));
    if (!m) return String(value || "");
    return m[1] + ". " + m[2] + ". " + m[3];
  }

  function readingTime(markdown) {
    var chars = String(markdown)
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#>*_`~\-\[\]()!|]/g, "")
      .replace(/\s/g, "").length;
    return Math.max(1, Math.round(chars / 450));
  }

  function categoryOf(post) {
    var cat = post && post.category ? String(post.category) : "Log";
    return CATEGORIES.indexOf(cat) > -1 && cat !== "All" ? cat : "Log";
  }

  /* ------------------------------------------------------------ meta (SEO) */

  var META_SELECTORS = [
    'meta[name="description"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[property="og:url"]',
    'meta[property="og:type"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]'
  ];
  var CANONICAL_SELECTOR = 'link[rel="canonical"]';
  var pageMeta = null;

  function metaNode(selector) {
    return document.head.querySelector(selector);
  }

  function readMeta(selector) {
    var el = metaNode(selector);
    return el ? el.getAttribute("content") || "" : "";
  }

  function setMeta(selector, value) {
    var el = metaNode(selector);
    if (!el || value == null) return;
    el.setAttribute("content", String(value));
  }

  function setCanonical(href) {
    var el = metaNode(CANONICAL_SELECTOR);
    if (el) el.setAttribute("href", href);
  }

  function capturePageMeta() {
    if (pageMeta) return pageMeta;
    pageMeta = { title: document.title, meta: {}, canonical: "" };
    META_SELECTORS.forEach(function (selector) {
      pageMeta.meta[selector] = readMeta(selector);
    });
    var link = metaNode(CANONICAL_SELECTOR);
    pageMeta.canonical = link ? link.getAttribute("href") || "" : "";
    return pageMeta;
  }

  function postUrl(slug) {
    return SITE_URL + "posts/" + encodeURIComponent(slug) + ".html";
  }

  /* 같은 사이트 안에서 글 하나를 가리키는 주소 */
  function postHref(slug) {
    return ROOT_URL + "posts/" + encodeURIComponent(slug) + ".html";
  }

  /* 글을 화면에 올릴 때 <title>·description·OG·canonical을 그 글 값으로 맞춘다. */
  function applyPostMeta(post) {
    if (!post || !post.slug) return;
    var base = capturePageMeta();
    var heading = post.title + " \u2014 " + SITE_NAME;
    var desc = post.summary || base.meta['meta[name="description"]'] || "";
    var url = postUrl(post.slug);

    document.title = heading;
    setMeta('meta[name="description"]', desc);
    setMeta('meta[property="og:type"]', "article");
    setMeta('meta[property="og:title"]', heading);
    setMeta('meta[property="og:description"]', desc);
    setMeta('meta[property="og:url"]', url);
    setMeta('meta[name="twitter:title"]', heading);
    setMeta('meta[name="twitter:description"]', desc);
    setCanonical(url);
  }

  /* 시트를 닫으면 페이지 원래 메타로 돌린다. */
  function resetPageMeta() {
    var base = capturePageMeta();
    document.title = base.title;
    META_SELECTORS.forEach(function (selector) {
      setMeta(selector, base.meta[selector]);
    });
    if (base.canonical) setCanonical(base.canonical);
  }

  async function loadPosts() {
    var res = await fetch(ROOT_URL + "posts/posts.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("posts.json을 불러오지 못했습니다 (" + res.status + ")");
    var data = await res.json();
    var list = Array.isArray(data) ? data : data && Array.isArray(data.posts) ? data.posts : [];
    return list
      .filter(function (p) {
        return p && p.slug && p.title;
      })
      .sort(function (a, b) {
        return String(b.date || "").localeCompare(String(a.date || ""));
      });
  }

  function errorBox(message, retry) {
    var box = document.createElement("div");
    box.className = "load-error";
    var p = document.createElement("p");
    p.textContent = message;
    p.style.margin = "0 0 12px";
    box.appendChild(p);
    if (retry) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-ghost";
      btn.textContent = "다시 시도";
      btn.addEventListener("click", function () {
        box.remove();
        retry();
      });
      box.appendChild(btn);
    }
    return box;
  }

  /* ---------------------------------------------------------------- toast */

  var toastTimer = null;

  function showToast(message) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      el.classList.remove("show");
    }, 2200);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {
        /* fall through to the legacy path */
      }
    }
    var previousFocus = document.activeElement;
    var ta = document.createElement("textarea");
    try {
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.left = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      return document.execCommand("copy");
    } catch (err) {
      return false;
    } finally {
      ta.remove();
      if (previousFocus && previousFocus.focus) previousFocus.focus({ preventScroll: true });
    }
  }

  function initEmailCopy() {
    var btn = document.getElementById("copy-email");
    if (!btn) return;
    btn.addEventListener("click", async function () {
      var ok = await copyText(EMAIL);
      showToast(ok ? EMAIL + " 복사했습니다" : "복사하지 못했습니다 · " + EMAIL);
    });
  }

  /* ------------------------------------------------------- scroll progress */

  var progressBar = null;
  var progressTicking = false;
  var readingBody = null;
  var tocHeadings = [];
  var tocLinkSets = [];
  var readerTocHeadings = [];
  var readerTocLinks = [];

  function readingOffset() {
    var header = document.querySelector(".site-header");
    return (header ? header.getBoundingClientRect().height : 64) + 28;
  }

  function updateActiveSection() {
    if (!tocHeadings.length || !tocLinkSets.length) return;
    var active = 0;
    var offset = readingOffset();
    tocHeadings.forEach(function (heading, index) {
      if (heading.getBoundingClientRect().top <= offset + 4) active = index;
    });
    marksActive(tocLinkSets, active);
  }

  /* 한 제목에 여러 목차(사이드바·접이식)가 붙을 수 있어 링크 묶음으로 표시한다. */
  function marksActive(linkSets, activeIndex) {
    linkSets.forEach(function (links, index) {
      links.forEach(function (link) {
        if (index === activeIndex) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    });
  }

  function paintProgress() {
    progressTicking = false;
    if (!progressBar) return;
    var doc = document.documentElement;
    var max = Math.max(
      doc.scrollHeight,
      document.body ? document.body.scrollHeight : 0
    ) - window.innerHeight;
    var y = window.pageYOffset || doc.scrollTop || 0;
    var ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
    if (document.body.dataset.page === "post") {
      ratio = 0;
      if (readingBody) {
        var bounds = readingBody.getBoundingClientRect();
        var start = bounds.top + y - readingOffset();
        var end = bounds.bottom + y - window.innerHeight;
        ratio = end > start ? (y - start) / (end - start) : (y >= end ? 1 : 0);
        ratio = Math.min(1, Math.max(0, ratio));
      }
    }
    progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
    updateActiveSection();
  }

  function updateProgress() {
    if (!progressTicking) {
      progressTicking = true;
      window.requestAnimationFrame(paintProgress);
    }
  }

  function initProgress() {
    progressBar = document.getElementById("scroll-progress");
    if (!progressBar) return;
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    window.addEventListener("load", updateProgress);
    updateProgress();
  }

  /* ---------------------------------------------------------- scroll reveal */

  var revealObserver = null;

  function finishReveal(el, delay) {
    window.setTimeout(function () {
      el.classList.remove("reveal", "is-visible");
      el.style.removeProperty("--reveal-delay");
    }, 900 + delay);
  }

  function initReveal() {
    var els = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
    if (!els.length) return;

    if (reduceMotion || !("IntersectionObserver" in window)) {
      els.forEach(function (el) {
        el.classList.add("is-visible");
        el.classList.remove("reveal");
      });
      return;
    }

    revealObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          var delay = window.parseInt(
            window.getComputedStyle(el).getPropertyValue("--reveal-delay") || "0",
            10
          );
          el.classList.add("is-visible");
          revealObserver.unobserve(el);
          finishReveal(el, isNaN(delay) ? 0 : delay);
        });
      },
      { threshold: 0, rootMargin: "0px 0px -40px 0px" }
    );

    els.forEach(function (el) {
      revealObserver.observe(el);
    });
  }

  function watchReveal(el) {
    if (!revealObserver) {
      el.classList.remove("reveal");
      return;
    }
    revealObserver.observe(el);
  }

  /* ------------------------------------------------------------- card tilt */

  var tiltBound = 0;

  function bindTilt(el, opts) {
    if (!finePointer || reduceMotion) return;
    var strength = opts && typeof opts.tilt === "number" ? opts.tilt : 1;
    var lift = opts && typeof opts.lift === "number" ? opts.lift : 3;
    el.dataset.tilt = "on";

    var frame = 0;
    var point = null;

    function paint() {
      frame = 0;
      if (!point) return;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var px = Math.min(1, Math.max(0, (point.clientX - r.left) / r.width));
      var py = Math.min(1, Math.max(0, (point.clientY - r.top) / r.height));
      var rx = (0.5 - py) * 2 * strength;
      var ry = (px - 0.5) * 2.5 * strength;
      el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      el.style.transform =
        "perspective(900px) rotateX(" + rx.toFixed(2) + "deg) rotateY(" +
        ry.toFixed(2) + "deg) translateY(-" + lift + "px)";
    }

    el.addEventListener(
      "pointermove",
      function (e) {
        point = e;
        if (!frame) {
          frame = window.requestAnimationFrame(paint);
          el.classList.add("is-tilting");
        }
      },
      { passive: true }
    );

    el.addEventListener("pointerleave", function () {
      point = null;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      el.classList.remove("is-tilting");
      el.style.transform = "";
      el.style.removeProperty("--mx");
      el.style.removeProperty("--my");
    });

    tiltBound += 1;
  }

  function initTilt() {
    if (!finePointer || reduceMotion) return;
    document.querySelectorAll(".channel-card").forEach(bindTilt);
  }

  /* ----------------------------------------------------------- live pulse */

  function countUp(el, target, duration) {
    if (reduceMotion) {
      el.textContent = String(target);
      return;
    }

    var started = null;

    function frame(now) {
      if (started === null) started = now;
      var progress = Math.min(1, (now - started) / duration);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = String(Math.round(target * eased));
      if (progress < 1) window.requestAnimationFrame(frame);
      else el.textContent = String(target);
    }

    window.requestAnimationFrame(frame);
  }

  function initStats() {
    var countEls = Array.prototype.slice.call(document.querySelectorAll(".pulse-count"));
    if (!countEls.length) return;

    var channelEl = document.getElementById("stat-channels");
    var postEl = document.getElementById("stat-posts");

    async function fill() {
      if (channelEl) {
        var channels = document.querySelectorAll("#channels a.channel-card").length;
        channelEl.setAttribute("data-count-to", String(channels));
      }
      if (postEl) {
        try {
          var posts = await loadPosts();
          postEl.setAttribute("data-count-to", String(posts.length));
        } catch (e) {
          /* keep the markup value when the feed cannot be read */
        }
      }

      countEls.forEach(function (el) {
        var target = window.parseInt(el.getAttribute("data-count-to") || "0", 10);
        if (isNaN(target)) target = 0;
        el.textContent = reduceMotion ? String(target) : "0";
        countUp(el, target, 1000);
      });
    }

    if (reduceMotion || !("IntersectionObserver" in window)) {
      fill();
      return;
    }

    var studio = document.getElementById("studio");
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          observer.disconnect();
          fill();
        });
      },
      { threshold: 0.3 }
    );
    observer.observe(studio || countEls[0]);
  }

  function initVibe() {
    var group = document.getElementById("vibe");
    if (!group) return;

    var thumb = group.querySelector(".segmented-thumb");
    var btns = Array.prototype.slice.call(group.querySelectorAll(".seg-btn"));
    var note = document.getElementById("vibe-note");
    var card = document.getElementById("vibe-card");
    var activeBtn = null;

    var NOTES = {
      focus: "한 가지에만 집중하는 모드 · 오늘은 설계 한 장을 끝냅니다.",
      explore: "넓게 둘러보는 모드 · 새로운 재료와 아이디어를 모읍니다."
    };

    function move(btn, animate) {
      if (!thumb || !btn) return;
      if (animate === false) group.classList.remove("is-ready");
      thumb.style.width = btn.offsetWidth + "px";
      thumb.style.transform = "translateX(" + btn.offsetLeft + "px)";
      if (animate === false) {
        void thumb.offsetWidth;
        group.classList.add("is-ready");
      }
    }

    function pick(mode, animate, persist) {
      if (!NOTES[mode]) mode = "focus";
      var active = null;

      btns.forEach(function (btn) {
        var on = btn.getAttribute("data-vibe") === mode;
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        if (on) active = btn;
      });

      activeBtn = active;
      move(active, animate);
      if (note) note.textContent = NOTES[mode];
      if (card) card.setAttribute("data-vibe", mode);

      if (persist) {
        try {
          localStorage.setItem(VIBE_KEY, mode);
        } catch (e) {
          /* the choice still applies for this page */
        }
      }
    }

    btns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        pick(btn.getAttribute("data-vibe") || "focus", true, true);
      });
    });

    var saved = "focus";
    try {
      saved = localStorage.getItem(VIBE_KEY) || "focus";
    } catch (e) {
      /* fall through to the default */
    }
    pick(saved === "explore" ? "explore" : "focus", false, false);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        move(activeBtn, false);
      });
    }

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        move(activeBtn, false);
      }, 120);
    });
  }

  var confettiFrame = 0;

  function burst(canvas, x, y, amount) {
    var ctx = canvas.getContext ? canvas.getContext("2d") : null;
    if (!ctx) return;

    var width = canvas.clientWidth;
    var height = canvas.clientHeight;
    if (!width || !height) return;

    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    var colors = ["#2ecc71", "#4ade80", "#27ae60", "#a7f3c9", "#1e8449"];
    var parts = [];
    var born = performance.now();

    for (var i = 0; i < amount; i += 1) {
      var angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      var speed = 90 + Math.random() * 220;
      parts.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2 + Math.random() * 4,
        rot: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 9,
        color: colors[i % colors.length],
        life: 620 + Math.random() * 520
      });
    }

    var last = born;
    window.cancelAnimationFrame(confettiFrame);

    function frame(now) {
      var dt = Math.min(40, now - last) / 1000;
      last = now;
      ctx.clearRect(0, 0, width, height);
      var alive = 0;

      parts.forEach(function (p) {
        var age = now - born;
        if (age > p.life) return;
        alive += 1;

        p.vy += 420 * dt;
        p.vx *= 0.985;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;

        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - age / p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.6);
        ctx.restore();
      });

      if (alive) confettiFrame = window.requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, width, height);
    }

    confettiFrame = window.requestAnimationFrame(frame);
  }

  function initClap() {
    var btn = document.getElementById("clap-btn");
    var out = document.getElementById("clap-count");
    var canvas = document.getElementById("confetti");
    if (!btn || !out) return;

    var count = 0;
    try {
      count = window.parseInt(localStorage.getItem(CLAP_KEY) || "0", 10) || 0;
    } catch (e) {
      count = 0;
    }
    if (count < 0) count = 0;
    out.textContent = String(count);

    btn.addEventListener("click", function () {
      count += 1;
      out.textContent = String(count);
      try {
        localStorage.setItem(CLAP_KEY, String(count));
      } catch (e) {
        /* the count still runs for this page */
      }

      btn.classList.remove("is-clapped");
      void btn.offsetWidth;
      btn.classList.add("is-clapped");

      if (canvas && !reduceMotion) {
        var c = canvas.getBoundingClientRect();
        var b = btn.getBoundingClientRect();
        burst(canvas, b.left - c.left + b.width / 2, b.top - c.top + b.height / 2, 26);
      }
    });
  }

  function initStudio() {
    initStats();
    initVibe();
    initClap();
  }

  /* ---------------------------------------------------- tags & related posts */

  function postTags(post) {
    if (!post || !Array.isArray(post.tags)) return [];
    return post.tags
      .filter(function (tag) {
        return typeof tag === "string" && tag.trim();
      })
      .map(function (tag) {
        return tag.trim();
      });
  }

  // "|엔지니어링|방수|" — dataset.tags에서 태그 경계를 구분해 검색한다.
  function tagKey(post) {
    var list = postTags(post);
    return list.length ? "|" + list.join("|") + "|" : "";
  }

  /* 태그가 겹치는 글을 앞세우고, 비면 최신 글로 채운다. */
  function relatedPosts(post, posts, limit) {
    var mine = Object.create(null);
    postTags(post).forEach(function (tag) {
      mine[tag] = true;
    });

    var scored = [];
    posts.forEach(function (other) {
      if (!other || other.slug === post.slug) return;
      var shared = 0;
      postTags(other).forEach(function (tag) {
        if (mine[tag]) shared += 1;
      });
      scored.push({ post: other, shared: shared });
    });

    scored.sort(function (a, b) {
      if (b.shared !== a.shared) return b.shared - a.shared;
      return String(b.post.date || "").localeCompare(String(a.post.date || ""));
    });

    return scored.slice(0, limit || 3).map(function (entry) {
      return entry.post;
    });
  }

  function buildRelatedCard(post) {
    var card = document.createElement("a");
    card.className = "related-card";
    card.href = postHref(post.slug);
    card.dataset.postSlug = post.slug;

    var top = document.createElement("div");
    top.className = "related-top";

    var pill = document.createElement("span");
    pill.className = "cat";
    pill.dataset.cat = categoryOf(post);
    pill.textContent = categoryOf(post);

    var date = document.createElement("time");
    date.className = "related-date";
    date.dateTime = post.date || "";
    date.textContent = formatDate(post.date);

    top.appendChild(pill);
    top.appendChild(date);

    var title = document.createElement("h3");
    title.className = "related-title";
    title.textContent = post.title;

    card.appendChild(top);
    card.appendChild(title);

    var tags = postTags(post).slice(0, 3);
    if (tags.length) {
      var row = document.createElement("div");
      row.className = "related-tags";
      tags.forEach(function (tag) {
        var chip = document.createElement("span");
        chip.className = "related-tag";
        chip.textContent = "#" + tag;
        row.appendChild(chip);
      });
      card.appendChild(row);
    }

    return card;
  }

  function paintRelated(section, grid, post, posts) {
    if (!section || !grid) return;
    grid.textContent = "";
    var list = relatedPosts(post, posts, 3);
    section.hidden = list.length === 0;
    list.forEach(function (entry) {
      grid.appendChild(buildRelatedCard(entry));
    });
  }

  /* --------------------------------------------------------- shared pieces */

function buildCard(post) {
  var cat = categoryOf(post);

  var card = document.createElement("a");
  card.className = "card reveal";
  card.href = postHref(post.slug);
  card.dataset.cat = cat;
  card.dataset.postSlug = post.slug;
  card.dataset.tags = tagKey(post);

  var top = document.createElement("div");
  top.className = "card-top";

  var pill = document.createElement("span");
  pill.className = "cat";
  pill.dataset.cat = cat;
  pill.textContent = cat;

  var date = document.createElement("time");
  date.className = "card-date";
  date.dateTime = post.date || "";
  date.textContent = formatDate(post.date);

  top.appendChild(pill);
  top.appendChild(date);

  var title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = post.title;

  var more = document.createElement("span");
  more.className = "card-more";
  more.textContent = "읽기";

  card.appendChild(top);
  card.appendChild(title);
  if (post.summary) {
    var summary = document.createElement("p");
    summary.className = "card-summary";
    summary.textContent = post.summary;
    card.appendChild(summary);
  }
  card.appendChild(more);

  return card;
}

function buildRecentItem(post) {
  var entry = document.createElement("li");
  entry.className = "recent-entry reveal";
  var item = document.createElement("a");
  item.className = "recent-item";
  item.href = postHref(post.slug);
  item.dataset.postSlug = post.slug;

  var meta = document.createElement("div");
  meta.className = "recent-meta";
  var pill = document.createElement("span");
  pill.className = "cat recent-cat";
  pill.dataset.cat = categoryOf(post);
  pill.textContent = categoryOf(post);
  var date = document.createElement("time");
  date.className = "recent-date";
  date.dateTime = post.date || "";
  date.textContent = formatDate(post.date);
  meta.appendChild(pill);
  meta.appendChild(date);

  var title = document.createElement("h3");
  title.className = "recent-title";
  title.textContent = post.title;
  var summary = document.createElement("p");
  summary.className = "recent-summary";
  summary.textContent = post.summary || "";
  var arrow = document.createElement("span");
  arrow.className = "recent-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "읽기 \u2197";

  item.appendChild(meta);
  item.appendChild(title);
  if (post.summary) item.appendChild(summary);
  item.appendChild(arrow);
  entry.appendChild(item);
  return entry;
}

/* --------------------------------------------------------------- filters */

function initFilters(posts, grid, emptyEl, countEl) {
  var bar = document.getElementById("filters");
  if (!bar) return;

  var thumb = bar.querySelector(".segmented-thumb");
  var available = {};
  posts.forEach(function (p) {
    available[categoryOf(p)] = true;
  });

  var params = new URLSearchParams(window.location.search);
  var initial = params.get("cat");
  if (CATEGORIES.indexOf(initial) === -1) initial = "All";

  var activeBtn = null;
  var activeCategory = initial;
  var activeTag = "";
  var search = document.getElementById("post-search");
  var clear = document.getElementById("search-clear");
  if (search) search.value = params.get("q") || "";
  var searchText = posts.map(function (post) {
    return [post.title || "", post.summary || ""]
      .concat(Array.isArray(post.tags) ? post.tags : [])
      .join(" ").normalize("NFKC").toLocaleLowerCase();
  });

  /* posts.json의 태그를 중복 없이 모아, 많이 쓰인 태그를 먼저 놓는다. */
  var tagBar = document.getElementById("tag-bar");
  var tagCounts = Object.create(null);
  var tagOrder = [];
  posts.forEach(function (post) {
    postTags(post).forEach(function (tag) {
      if (!(tag in tagCounts)) {
        tagCounts[tag] = 0;
        tagOrder.push(tag);
      }
      tagCounts[tag] += 1;
    });
  });
  var allTags = tagOrder.slice().sort(function (a, b) {
    if (tagCounts[b] !== tagCounts[a]) return tagCounts[b] - tagCounts[a];
    return tagOrder.indexOf(a) - tagOrder.indexOf(b);
  });
  var wanted = params.get("tag");
  if (wanted && allTags.indexOf(wanted) > -1) activeTag = wanted;

  function moveThumb(btn, animate) {
    if (!thumb || !btn) return;
    if (animate === false) bar.classList.remove("is-ready");
    thumb.style.width = btn.offsetWidth + "px";
    thumb.style.height = btn.offsetHeight + "px";
    // 좁은 화면에서 탭이 두 줄로 접히면 썸도 둘째 줄로 내려간다.
    thumb.style.transform =
      "translate(" + btn.offsetLeft + "px," + (btn.offsetTop - 4) + "px)";
    if (animate === false) {
      // force layout so the first paint does not slide in from the left edge
      void thumb.offsetWidth;
      bar.classList.add("is-ready");
    }
  }

  function apply(cat, updateUrl, animate) {
    activeCategory = cat;
    var visible = 0;
    var active = null;
    var query = search ? search.value.trim() : "";
    var terms = query.normalize("NFKC").toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (clear) clear.hidden = !query;

    Array.prototype.forEach.call(grid.querySelectorAll(".card"), function (card, index) {
      var tagOk = !activeTag || String(card.dataset.tags || "").indexOf("|" + activeTag + "|") !== -1;
      var show = tagOk && (cat === "All" || card.dataset.cat === cat) && terms.every(function (term) {
        return searchText[index].indexOf(term) !== -1;
      });
      card.hidden = !show;
      if (show) visible += 1;
    });
    grid.dataset.filtered = "true";

    if (emptyEl) {
      emptyEl.hidden = visible !== 0;
      emptyEl.textContent = query
        ? "검색 결과가 없습니다. 검색어를 바꾸거나 다른 카테고리를 선택해 보세요."
        : activeTag
          ? "#" + activeTag + " 태그의 글을 이 조합에서는 찾지 못했습니다."
          : cat === "All"
            ? "아직 등록된 글이 없습니다."
            : cat + " 카테고리에는 아직 글이 없습니다. 다음 글로 채워 둘게요.";
    }

    if (countEl) {
      countEl.textContent =
        (cat === "All" ? "전체 " : cat + " \u00b7 ") + visible + "개의 글" +
        (activeTag ? " · #" + activeTag : "") +
        (query ? " · 검색 결과" : "");
    }

    Array.prototype.forEach.call(bar.querySelectorAll(".seg-btn"), function (btn) {
      var on = btn.dataset.filter === cat;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      if (on) active = btn;
    });

    activeBtn = active;
    moveThumb(active, animate);

    if (tagBar) {
      Array.prototype.forEach.call(tagBar.querySelectorAll(".tag-chip"), function (chip) {
        chip.setAttribute("aria-pressed", chip.dataset.tag === activeTag ? "true" : "false");
      });
    }

    if (updateUrl && window.history && history.replaceState) {
      var url = new URL(window.location.href);
      if (cat === "All") url.searchParams.delete("cat");
      else url.searchParams.set("cat", cat);
      if (activeTag) url.searchParams.set("tag", activeTag);
      else url.searchParams.delete("tag");
      if (query) url.searchParams.set("q", query);
      else url.searchParams.delete("q");
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    updateProgress();
  }

  // keep the sliding thumb, rebuild only the buttons
  Array.prototype.forEach.call(bar.querySelectorAll(".seg-btn"), function (btn) {
    btn.remove();
  });

  // All five tabs stay visible so the shape of the blog reads at a glance;
  // tabs without posts show a calm empty state instead of a hole in the row.
  CATEGORIES.forEach(function (cat) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-btn";
    btn.dataset.filter = cat;
    btn.setAttribute("aria-pressed", "false");
    btn.textContent = cat === "All" ? "전체" : cat;
    if (cat !== "All" && !available[cat]) btn.classList.add("is-empty");
    btn.addEventListener("click", function () {
      apply(cat, true, true);
    });
    bar.appendChild(btn);
  });

  if (tagBar) {
    tagBar.textContent = "";
    if (!allTags.length) {
      tagBar.hidden = true;
    } else {
      tagBar.hidden = false;
      var addChip = function (label, value) {
        var chip = document.createElement("button");
        chip.type = "button";
        chip.className = "tag-chip";
        chip.dataset.tag = value;
        chip.setAttribute("aria-pressed", value === activeTag ? "true" : "false");
        chip.textContent = label;
        chip.addEventListener("click", function () {
          activeTag = value;
          apply(activeCategory, true, false);
        });
        tagBar.appendChild(chip);
      };
      addChip("전체 태그", "");
      allTags.forEach(function (tag) {
        addChip("#" + tag, tag);
      });
    }
  }

  if (search) {
    search.addEventListener("input", function () { apply(activeCategory, true, false); });
    search.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && search.value) {
        event.preventDefault();
        search.value = "";
        apply(activeCategory, true, false);
      }
    });
  }
  if (clear) clear.addEventListener("click", function () {
    search.value = "";
    apply(activeCategory, true, false);
    search.focus();
  });

  apply(initial, false, false);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      moveThumb(activeBtn, false);
    });
  }

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      moveThumb(activeBtn, false);
    }, 120);
  });
}

/* --------------------------------------------------------------- home page */

async function initRecent() {
  var listEl = document.getElementById("recent-list");
  if (!listEl) return;

  for (var i = 0; i < 2; i += 1) {
    var sk = document.createElement("li");
    sk.className = "skeleton-row";
    sk.setAttribute("aria-hidden", "true");
    listEl.appendChild(sk);
  }

  async function render() {
    listEl.textContent = "";
    try {
      var posts = await loadPosts();
      if (!posts.length) {
        var emptyLi = document.createElement("li");
        emptyLi.className = "recent-empty";
        var p = document.createElement("p");
        p.textContent = "아직 등록된 글이 없습니다. 첫 글을 기다리는 중입니다.";
        emptyLi.appendChild(p);
        listEl.appendChild(emptyLi);
        return;
      }
      posts.slice(0, 2).forEach(function (post) {
        var item = buildRecentItem(post);
        listEl.appendChild(item);
        watchReveal(item);
      });
    } catch (err) {
      var errLi = document.createElement("li");
      errLi.className = "recent-empty";
      errLi.appendChild(errorBox(err.message || "최근 글을 불러오지 못했습니다.", render));
      listEl.appendChild(errLi);
    }
  }

  await render();
}

/* -------------------------------------------------------------- posts page */

async function initPosts() {
  var grid = document.getElementById("post-grid");
  if (!grid) return;

  var emptyEl = document.getElementById("post-empty");
  var countEl = document.getElementById("feed-count");

  for (var i = 0; i < 3; i += 1) {
    var sk = document.createElement("div");
    sk.className = "skeleton-card";
    sk.setAttribute("aria-hidden", "true");
    grid.appendChild(sk);
  }

  async function render() {
    grid.textContent = "";
    try {
      var posts = await loadPosts();
      posts.forEach(function (post) {
        var card = buildCard(post);
        grid.appendChild(card);
        watchReveal(card);
        bindTilt(card);
        updateProgress();
      });
      initFilters(posts, grid, emptyEl, countEl);
    } catch (err) {
      grid.appendChild(
        errorBox(err.message || "글 목록을 불러오지 못했습니다.", render)
      );
      if (countEl) countEl.textContent = "";
    }
  }

  await render();
}

/* ---------------------------------------------------- markdown renderer */

  var inlineCodes = [];

  function inline(text) {
    var s = escapeHtml(text);

    inlineCodes = [];
    s = s.replace(/`([^`]+)`/g, function (m, code) {
      inlineCodes.push("<code>" + code + "</code>");
      return "\u0000" + (inlineCodes.length - 1) + "\u0000";
    });

    // images: ![alt](src)
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (m, alt, src) {
      var url = safeUrl(src, false);
      if (!url) return alt;
      return '<img src="' + absoluteUrl(url) + '" alt="' + alt + '" loading="lazy">';
    });

    // links: [text](href)
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
      var url = safeUrl(href, true);
      if (!url) return label;
      var external = /^(https?:\/\/|mailto:)/i.test(url);
      return (
        '<a href="' + absoluteUrl(url) + '"' +
        (external ? ' target="_blank" rel="noopener noreferrer"' : "") +
        ">" + label + "</a>"
      );
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    s = s.replace(/\u0000(\d+)\u0000/g, function (m, idx) {
      return inlineCodes[Number(idx)] || "";
    });

    return s;
  }

  function headingId(text) {
    return String(text)
      .replace(/<[^>]+>/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s+/g, "-");
  }

  function isBlockStart(line) {
    return (
      /^\s*$/.test(line) ||
      /^\s*```/.test(line) ||
      /^#{1,6}\s+/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*([-*+])\s+/.test(line) ||
      /^\s*\d+[.)]\s+/.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)
    );
  }

  function renderMarkdown(markdown) {
    var lines = String(markdown).replace(/\r\n?/g, "\n").split("\n");
    var out = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];

      if (/^\s*$/.test(line)) {
        i += 1;
        continue;
      }

      var fence = /^```([\w+-]*)\s*$/.exec(line);
      if (fence) {
        var lang = fence[1];
        var buf = [];
        i += 1;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i += 1;
        }
        i += 1;
        out.push(
          "<pre><code" +
            (lang ? ' class="language-' + escapeHtml(lang) + '"' : "") +
            ">" + escapeHtml(buf.join("\n")) + "</code></pre>"
        );
        continue;
      }

      var head = /^(#{1,6})\s+(.*)$/.exec(line);
      if (head) {
        var level = head[1].length;
        var raw = head[2].trim();
        out.push(
          "<h" + level + ' id="' + escapeHtml(headingId(raw)) + '">' + inline(raw) + "</h" + level + ">"
        );
        i += 1;
        continue;
      }

      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        out.push("<hr>");
        i += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ""));
          i += 1;
        }
        out.push("<blockquote>" + renderMarkdown(quote.join("\n")) + "</blockquote>");
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        var items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
          i += 1;
        }
        out.push(
          "<ul>" +
            items
              .map(function (item) {
                return "<li>" + inline(item) + "</li>";
              })
              .join("") +
            "</ul>"
        );
        continue;
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        var oitems = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          oitems.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
          i += 1;
        }
        out.push(
          "<ol>" +
            oitems
              .map(function (item) {
                return "<li>" + inline(item) + "</li>";
              })
              .join("") +
            "</ol>"
        );
        continue;
      }

      var para = [];
      while (i < lines.length && !isBlockStart(lines[i])) {
        para.push(lines[i].trim());
        i += 1;
      }
      if (para.length) out.push("<p>" + inline(para.join(" ")) + "</p>");
    }

    return out.join("\n");
  }

  /* ------------------------------------------------------- reading tools */

  function initCodeCopy(body) {
    Array.prototype.forEach.call(body.querySelectorAll("pre"), function (pre, index) {
      var code = pre.querySelector("code");
      if (!code) return;
      var block = document.createElement("div");
      block.className = "code-block";
      var toolbar = document.createElement("div");
      toolbar.className = "code-toolbar";
      var language = document.createElement("span");
      language.className = "code-language";
      var match = /(?:^|\s)language-([\w+-]+)/.exec(code.className);
      language.textContent = match ? match[1] : "CODE";
      var button = document.createElement("button");
      button.className = "code-copy";
      button.type = "button";
      button.textContent = "복사";
      button.setAttribute("aria-label", "코드 블록 " + (index + 1) + " 복사");
      var timer;
      button.addEventListener("click", async function () {
        var ok = await copyText(code.textContent);
        window.clearTimeout(timer);
        button.textContent = ok ? "복사됨" : "다시 시도";
        showToast(ok ? "코드를 복사했습니다" : "복사하지 못했습니다. 코드를 선택해 복사해 주세요.");
        timer = window.setTimeout(function () { button.textContent = "복사"; }, 1800);
      });
      toolbar.appendChild(language);
      toolbar.appendChild(button);
      pre.parentNode.insertBefore(block, pre);
      block.appendChild(toolbar);
      block.appendChild(pre);
    });
  }

  function initReadingTools(body) {
    readingBody = body;
    initCodeCopy(body);

    tocHeadings = assignHeadingIds(body);
    tocLinkSets = tocHeadings.map(function () {
      return [];
    });

    // 1) 사이드바 목차 — 1100px 이상에서만 보인다
    var aside = document.getElementById("post-toc");
    var list = document.getElementById("toc-list");
    if (aside && list) {
      list.textContent = "";
      aside.hidden = tocHeadings.length === 0;
      tocHeadings.forEach(function (heading, index) {
        var built = buildTocItem(heading, pageJumpToHeading);
        list.appendChild(built.item);
        tocLinkSets[index].push(built.link);
      });
    }

    // 2) 접이식 목차 — 그 아래 화면(모바일·태블릿)과 글 시트가 같이 쓴다
    fillTocSheet(
      {
        box: document.getElementById("toc-inline"),
        list: document.getElementById("toc-inline-list"),
        toggle: document.getElementById("toc-inline-toggle"),
        count: document.getElementById("toc-inline-count")
      },
      tocHeadings,
      pageJumpToHeading,
      tocLinkSets
    );

    function followHash() {
      var id;
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch (e) { return; }
      var target = id && document.getElementById(id);
      if (target && body.contains(target)) target.scrollIntoView({ behavior: "instant", block: "start" });
      updateProgress();
    }
    // Markdown is fetched after the browser's initial fragment navigation.
    window.requestAnimationFrame(followHash);
    window.addEventListener("hashchange", followHash);
    Array.prototype.forEach.call(body.querySelectorAll("img"), function (img) {
      img.addEventListener("load", updateProgress);
    });
    if ("ResizeObserver" in window) new ResizeObserver(updateProgress).observe(body);
    updateProgress();
  }

  /* h1–h6에 페이지 안에서 겹치지 않는 id를 붙이고 h2·h3를 돌려준다. */
  function assignHeadingIds(body) {
    var used = Object.create(null);
    Array.prototype.forEach.call(document.querySelectorAll("[id]"), function (element) {
      if (element === body || !body.contains(element)) used[element.id] = true;
    });
    Array.prototype.forEach.call(body.querySelectorAll("h1, h2, h3, h4, h5, h6"), function (heading) {
      var base = headingId(heading.textContent) || "section";
      var id = base;
      var suffix = 2;
      while (used[id]) id = base + "-" + suffix++;
      used[id] = true;
      heading.id = id;
      heading.tabIndex = -1;
    });
    return Array.prototype.slice.call(body.querySelectorAll("h2, h3"));
  }

  function buildTocItem(heading, onJump) {
    var item = document.createElement("li");
    if (heading.tagName === "H3") item.className = "toc-item--sub";
    var link = document.createElement("a");
    link.className = "toc-link";
    link.href = "#" + encodeURIComponent(heading.id);
    link.textContent = heading.textContent;
    link.addEventListener("click", function (event) {
      // 수정 키 클릭(새 탭·새 창)은 브라우저 기본 동작을 그대로 둔다.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onJump(heading, link);
    });
    item.appendChild(link);
    return { item: item, link: link };
  }

  function pageJumpToHeading(heading, link) {
    if (link) history.pushState(null, "", link.getAttribute("href"));
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    updateProgress();
  }

  /* 접이식 목차 한 벌을 채운다. 같은 상자를 여러 번 채워도 리스너는 한 번만 붙는다. */
  function fillTocSheet(parts, headings, onJump, linkSink) {
    var box = parts.box;
    var list = parts.list;
    var toggle = parts.toggle;
    var count = parts.count;
    if (!box || !list || !toggle) return false;

    list.textContent = "";
    box.hidden = headings.length === 0;
    box.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    list.hidden = true;
    if (count) count.textContent = headings.length ? String(headings.length) : "";

    headings.forEach(function (heading, index) {
      var built = buildTocItem(heading, onJump);
      list.appendChild(built.item);
      if (linkSink && linkSink[index]) linkSink[index].push(built.link);
    });

    if (box.dataset.tocBound !== "1") {
      box.dataset.tocBound = "1";
      toggle.addEventListener("click", function () {
        var open = !box.classList.contains("is-open");
        box.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        list.hidden = !open;
      });
    }
    return true;
  }

  /* --------------------------------------------------------------- lightbox */

  var lightbox = null;

  function isLightboxOpen() {
    return !!(lightbox && lightbox.open);
  }

  function ensureLightbox() {
    if (lightbox) return lightbox;

    var root = document.createElement("div");
    root.className = "lightbox";
    root.id = "lightbox";
    root.hidden = true;
    root.innerHTML =
      '<div class="lightbox-scrim" data-lightbox-close></div>' +
      '<figure class="lightbox-figure" role="dialog" aria-modal="true" aria-label="이미지 크게 보기">' +
      '<img class="lightbox-img" id="lightbox-img" alt="">' +
      '<figcaption class="lightbox-cap" id="lightbox-cap" hidden></figcaption>' +
      '</figure>' +
      '<button type="button" class="lightbox-close" data-lightbox-close aria-label="닫기 (Esc)" title="닫기 (Esc)">' +
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>' +
      '</button>';

    document.body.appendChild(root);

    lightbox = {
      root: root,
      img: root.querySelector("#lightbox-img"),
      cap: root.querySelector("#lightbox-cap"),
      open: false,
      lastFocus: null,
      closeTimer: 0
    };

    root.addEventListener("click", function (e) {
      var closer = e.target && e.target.closest ? e.target.closest("[data-lightbox-close]") : null;
      if (!closer) return;
      e.preventDefault();
      closeLightbox();
    });

    document.addEventListener("keydown", function (e) {
      if (!lightbox || !lightbox.open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeLightbox();
      }
    });

    return lightbox;
  }

  function openLightbox(source) {
    var src = source && (source.currentSrc || source.src);
    if (!src) return;

    var view = ensureLightbox();
    var alt = source.getAttribute("alt") || "";

    view.img.src = src;
    view.img.alt = alt;
    view.cap.textContent = alt;
    view.cap.hidden = !alt;
    view.lastFocus = document.activeElement;
    view.open = true;

    window.clearTimeout(view.closeTimer);
    view.root.hidden = false;
    void view.root.offsetWidth;
    view.root.classList.add("is-open");
    document.documentElement.classList.add("lightbox-open");

    window.setTimeout(function () {
      if (!lightbox || !lightbox.open) return;
      var btn = lightbox.root.querySelector(".lightbox-close");
      if (btn) btn.focus({ preventScroll: true });
    }, 40);
  }

  function closeLightbox() {
    var view = lightbox;
    if (!view || !view.open) return;

    view.open = false;
    view.root.classList.remove("is-open");
    document.documentElement.classList.remove("lightbox-open");

    window.clearTimeout(view.closeTimer);
    view.closeTimer = window.setTimeout(function () {
      if (lightbox && !lightbox.open) {
        lightbox.root.hidden = true;
        lightbox.img.removeAttribute("src");
      }
    }, 260);

    var back = view.lastFocus;
    view.lastFocus = null;
    if (back && back.focus) {
      try {
        back.focus({ preventScroll: true });
      } catch (e) {
        /* focus target may be gone */
      }
    }
  }

  /* 본문(글 화면·시트 가리지 않고) 안의 이미지를 누르면 크게 본다. */
  function initLightbox() {
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented) return;
      if (e.button !== undefined && e.button !== 0) return;
      var target = e.target;
      if (!target || target.tagName !== "IMG") return;
      if (!target.closest) return;
      if (!target.closest(".article")) return;
      if (target.closest(".lightbox")) return;
      e.preventDefault();
      openLightbox(target);
    });
  }

  /* ---------------------------------------------------------------- giscus */

  function giscusTheme() {
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    return dark ? GISCUS.theme.dark : GISCUS.theme.light;
  }

  /* 라이트/다크를 바꾸면 이미 뜬 댓글 iframe에도 같은 테마를 보낸다. */
  function syncGiscusTheme() {
    var frames = document.querySelectorAll("iframe.giscus-frame");
    Array.prototype.forEach.call(frames, function (frame) {
      try {
        frame.contentWindow.postMessage(
          { giscus: { setConfig: { theme: giscusTheme() } } },
          "https://giscus.app"
        );
      } catch (e) {
        /* iframe이 아직 자기 창을 갖기 전 */
      }
    });
  }

  function mountGiscus(host, slug) {
    if (!host) return;
    host.textContent = "";

    // 저장소 Discussions가 꺼져 있으면 카테고리 ID가 없다 —
    // 그때는 위젯도, 가짜 ID도 없는 깔끔한 상태로 둔다.
    if (!GISCUS.repoId || !GISCUS.categoryId || !slug) {
      host.hidden = true;
      return;
    }

    host.hidden = false;

    var script = document.createElement("script");
    script.src = "https://giscus.app/client.js";
    script.async = true;
    script.crossOrigin = "anonymous";
    script.setAttribute("data-repo", GISCUS.repo);
    script.setAttribute("data-repo-id", GISCUS.repoId);
    script.setAttribute("data-category", GISCUS.category);
    script.setAttribute("data-category-id", GISCUS.categoryId);
    script.setAttribute("data-mapping", "specific");
    script.setAttribute("data-term", GISCUS.termPrefix + slug);
    script.setAttribute("data-strict", "0");
    script.setAttribute("data-reactions-enabled", "1");
    script.setAttribute("data-emit-metadata", "0");
    script.setAttribute("data-input-position", "top");
    script.setAttribute("data-theme", giscusTheme());
    script.setAttribute("data-lang", "ko");
    script.setAttribute("data-loading", "lazy");
    host.appendChild(script);

    // iframe이 붙은 뒤 현재 테마를 한 번 더 밀어 준다.
    window.setTimeout(syncGiscusTheme, 1600);
  }

  /* --------------------------------------------------------- post screen */

  function initPost() {
    var titleEl = document.getElementById("post-title");
    var metaEl = document.getElementById("post-meta");
    var leadEl = document.getElementById("post-lead");
    var bodyEl = document.getElementById("post-body");
    var navEl = document.getElementById("post-nav");
    var backEl = document.getElementById("post-back");
    if (!bodyEl) return;

    var params = new URLSearchParams(window.location.search);
    var slug = params.get("slug");

    if (!slug || !SLUG_RE.test(slug)) {
      bodyEl.innerHTML =
        '<p class="load-error">글 주소에 <code>slug</code>가 없습니다. <a href="posts.html">글 목록으로 돌아가기</a></p>';
      titleEl.textContent = "글을 찾을 수 없습니다";
      return;
    }

    async function load() {
      bodyEl.innerHTML = '<div class="skeleton-card skeleton-card--tall"></div>';
      try {
        var posts = await loadPosts();
        var index = -1;
        for (var n = 0; n < posts.length; n += 1) {
          if (posts[n].slug === slug) {
            index = n;
            break;
          }
        }
        if (index === -1) throw new Error("posts.json에 없는 글입니다: " + slug);

        var post = posts[index];
        var cat = categoryOf(post);

        var res = await fetch(ROOT_URL + "posts/" + encodeURIComponent(slug) + ".md", { cache: "no-cache" });
        if (!res.ok) throw new Error("글 본문을 불러오지 못했습니다 (" + res.status + ")");
        var markdown = await res.text();

        applyPostMeta(post);

        titleEl.textContent = post.title;

        metaEl.textContent = "";
        var pill = document.createElement("span");
        pill.className = "cat";
        pill.dataset.cat = cat;
        pill.textContent = cat;
        metaEl.appendChild(pill);

        var dot = document.createElement("span");
        dot.className = "dot";
        metaEl.appendChild(dot);

        var time = document.createElement("time");
        time.className = "card-date";
        time.dateTime = post.date || "";
        time.textContent = formatDate(post.date);
        metaEl.appendChild(time);

        var dot2 = document.createElement("span");
        dot2.className = "dot";
        metaEl.appendChild(dot2);

        var rt = document.createElement("span");
        rt.className = "read-time";
        rt.textContent = "약 " + readingTime(markdown) + "분";
        metaEl.appendChild(rt);

        if (post.summary) {
          leadEl.textContent = post.summary;
          leadEl.hidden = false;
        }

        mountMarkup(bodyEl, renderMarkdown(markdown));
        initReadingTools(bodyEl);

        var fileBlock = buildFileViewer(post);
        if (fileBlock) bodyEl.appendChild(fileBlock);

        mountGiscus(document.getElementById("post-comments"), slug);
        paintRelated(
          document.getElementById("post-related"),
          document.getElementById("related-grid"),
          post,
          posts
        );

        navEl.textContent = "";
        function addNav(target, dirLabel, cls) {
          if (!target) {
            var spacer = document.createElement("span");
            spacer.className = "spacer";
            navEl.appendChild(spacer);
            return;
          }
          var a = document.createElement("a");
          a.href = postHref(target.slug);
          a.dataset.postSlug = target.slug;
          a.className = cls;
          a.rel = cls;
          var d = document.createElement("span");
          d.className = "dir";
          d.textContent = dirLabel;
          var name = document.createElement("span");
          name.className = "name";
          name.textContent = target.title;
          a.appendChild(d);
          a.appendChild(name);
          navEl.appendChild(a);
        }
        addNav(posts[index + 1], "← 이전 글", "prev");
        addNav(posts[index - 1], "다음 글 →", "next");

        if (backEl) backEl.href = "posts.html";

        var copyBtn = document.getElementById("copy-link");
        if (copyBtn) {
          copyBtn.addEventListener("click", async function () {
            var ok = await copyText(window.location.href);
            copyBtn.textContent = ok ? "복사됨" : "복사 실패";
            showToast(ok ? "링크가 복사되었습니다" : "링크를 복사하지 못했습니다");
            window.setTimeout(function () {
              copyBtn.textContent = "링크 복사";
            }, 1800);
          });
        }
      } catch (err) {
        titleEl.textContent = "글을 불러오지 못했습니다";
        metaEl.textContent = "";
        leadEl.hidden = true;
        bodyEl.innerHTML =
          '<p class="load-error">' +
          escapeHtml(err.message || "알 수 없는 오류") +
          ' <a href="posts.html">글 목록으로 돌아가기</a></p>';
      }
    }

    load();
  }

  /* ------------------------------------------------------ reader & files */

  var pageTitle = document.title;
  var postsPromise = null;
  var postBundles = Object.create(null);
  var fileCache = Object.create(null);
  var FILE_PATH_RE = /^posts\/files\/[A-Za-z0-9][A-Za-z0-9._/-]*$/;
  var SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
  var CODE_LIMIT = 200 * 1024;
  var vtBusy = false;
  var fileViewers = [];
  var fileResizeTimer = 0;

  function refreshFileViewers() {
    fileViewers = fileViewers.filter(function (v) {
      return document.body.contains(v.win);
    });
    fileViewers.forEach(function (v) {
      v.fit();
    });
  }

  function loadPostsShared() {
    if (!postsPromise) {
      postsPromise = loadPosts().catch(function (err) {
        postsPromise = null;
        throw err;
      });
    }
    return postsPromise;
  }

  function getBundle(slug) {
    if (postBundles[slug]) return Promise.resolve(postBundles[slug]);
    return loadPostsShared().then(function (posts) {
      var post = null;
      for (var i = 0; i < posts.length; i += 1) {
        if (posts[i].slug === slug) {
          post = posts[i];
          break;
        }
      }
      if (!post) throw new Error("posts.json에 없는 글입니다: " + slug);

      return fetch(ROOT_URL + "posts/" + encodeURIComponent(slug) + ".md", { cache: "no-cache" })
        .then(function (res) {
          if (!res.ok) throw new Error("글 본문을 불러오지 못했습니다 (" + res.status + ")");
          return res.text();
        })
        .then(function (markdown) {
          var bundle = { post: post, markdown: markdown };
          postBundles[slug] = bundle;
          return bundle;
        });
    });
  }

  function loadFile(path) {
    if (fileCache[path] !== undefined) return Promise.resolve(fileCache[path]);
    return fetch(ROOT_URL + path, { cache: "no-cache" }).then(function (res) {
      if (!res.ok) throw new Error("파일을 불러오지 못했습니다 (" + res.status + ")");
      return res.text();
    }).then(function (text) {
      var value = text.length > CODE_LIMIT ? text.slice(0, CODE_LIMIT) + "\n… 앞부분만 표시" : text;
      fileCache[path] = value;
      return value;
    });
  }

  /* A file may only live under posts/files/ — no scheme, no '..', no absolute path. */
  function safeFiles(post) {
    var list = post && Array.isArray(post.files) ? post.files : [];
    var out = [];
    list.forEach(function (f) {
      if (!f || typeof f.path !== "string") return;
      var path = f.path.trim();
      if (!path || path.indexOf("..") !== -1 || !FILE_PATH_RE.test(path)) return;
      var label = typeof f.label === "string" && f.label ? f.label : path.split("/").pop();
      var lang = typeof f.lang === "string" ? f.lang.toLowerCase().replace(/[^a-z0-9+#]/g, "") : "";
      var note = typeof f.note === "string" && f.note.trim() ? f.note.trim().slice(0, 90) : "";
      out.push({ label: label, path: path, lang: lang, note: note });
    });
    return out;
  }

  function paintTokens(el, line, lang) {
    var tinted = /^(python|py|json|js|javascript|bash|sh|yaml|yml|toml)$/.test(lang);
    if (!tinted || !line) {
      el.textContent = line;
      return;
    }
    var re = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[^\n]*|\/\/[^\n]*|\b\d+(?:\.\d+)?\b)/g;
    var last = 0;
    var m;
    while ((m = re.exec(line))) {
      if (m.index > last) el.appendChild(document.createTextNode(line.slice(last, m.index)));
      var token = m[0];
      var span = document.createElement("span");
      if (token.charAt(0) === "#" || (token.charAt(0) === "/" && token.charAt(1) === "/")) {
        span.className = "tok-com";
      } else if (token.charAt(0) === '"' || token.charAt(0) === "'") {
        span.className = "tok-str";
      } else {
        span.className = "tok-num";
      }
      span.textContent = token;
      el.appendChild(span);
      last = m.index + token.length;
    }
    if (last < line.length) el.appendChild(document.createTextNode(line.slice(last)));
  }

  function renderCode(panel, text, lang) {
    var value = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    var lines = value ? value.split("\n") : [""];
    var frag = document.createDocumentFragment();

    lines.forEach(function (line, i) {
      var row = document.createElement("div");
      row.className = "file-row";

      var num = document.createElement("span");
      num.className = "file-ln";
      num.setAttribute("aria-hidden", "true");
      num.textContent = String(i + 1);

      var src = document.createElement("span");
      src.className = "file-src";
      paintTokens(src, line, lang);

      row.appendChild(num);
      row.appendChild(src);
      frag.appendChild(row);
    });

    panel.textContent = "";
    panel.appendChild(frag);
  }

  /* read state — a small local record of cards already opened */

  var READ_KEY = "seotudio-read-files";
  var readFiles = (function () {
    var map = Object.create(null);
    try {
      var saved = JSON.parse(localStorage.getItem(READ_KEY) || "[]");
      if (Array.isArray(saved)) {
        saved.forEach(function (path) {
          if (typeof path === "string" && path) map[path] = true;
        });
      }
    } catch (e) {
      /* no saved record: start fresh */
    }
    return map;
  })();

  function rememberRead(path) {
    if (readFiles[path]) return false;
    readFiles[path] = true;
    try {
      var paths = Object.keys(readFiles);
      if (paths.length > 120) {
        paths.slice(0, paths.length - 120).forEach(function (old) {
          delete readFiles[old];
        });
        paths = Object.keys(readFiles);
      }
      localStorage.setItem(READ_KEY, JSON.stringify(paths));
    } catch (e) {
      /* the badge still shows for this page */
    }
    return true;
  }

  /* file card icons — drawn inline, never loaded from a file or an URL */

  var FILE_ICONS = {
    code:
      '<path d="M9.5 8 5 12l4.5 4"></path><path d="M14.5 8 19 12l-4.5 4"></path>',
    json:
      '<path d="M9.5 4.5c-2 0-2.9.9-2.9 2.7v2.2c0 1.1-.7 1.8-2.1 1.9 1.4.1 2.1.8 2.1 1.9v2.2c0 1.8.9 2.7 2.9 2.7"></path><path d="M14.5 4.5c2 0 2.9.9 2.9 2.7v2.2c0 1.1.7 1.8 2.1 1.9-1.4.1-2.1.8-2.1 1.9v2.2c0 1.8-.9 2.7-2.9 2.7"></path>',
    doc:
      '<path d="M7 3.5h6.6L18 7.9v12.6H7z"></path><path d="M13.4 3.5v4.4H18"></path><path d="M9.6 12.2h5.8"></path><path d="M9.6 15.6h4"></path>',
    data:
      '<path d="M4.6 6.6c0-1.3 3.3-2.4 7.4-2.4s7.4 1.1 7.4 2.4-3.3 2.4-7.4 2.4-7.4-1.1-7.4-2.4Z"></path><path d="M4.6 6.6v10.8c0 1.3 3.3 2.4 7.4 2.4s7.4-1.1 7.4-2.4V6.6"></path><path d="M4.6 12c0 1.3 3.3 2.4 7.4 2.4s7.4-1.1 7.4-2.4"></path>'
  };

  function fileKind(path) {
    var ext = String(path || "").split(".").pop().toLowerCase();
    if (/^(py|js|mjs|ts|tsx|jsx|sh|bash|c|cc|cpp|h|hpp|java|go|rs|rb|lua)$/.test(ext)) return "code";
    if (/^(json|yaml|yml|toml|ini|xml)$/.test(ext)) return "json";
    if (/^(csv|tsv|xlsx|dat)$/.test(ext)) return "data";
    return "doc";
  }

  function fileIcon(kind) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = FILE_ICONS[kind] || FILE_ICONS.doc;
    return svg;
  }

  function buildFileViewer(post) {
    var files = safeFiles(post);
    if (!files.length) return null;

    var block = document.createElement("section");
    block.className = "files-block";
    block.setAttribute("aria-label", post.filesTitle || "이 글에 쓴 파일");

    var head = document.createElement("div");
    head.className = "files-head";

    var left = document.createElement("div");
    var eyebrow = document.createElement("p");
    eyebrow.className = "files-eyebrow";
    eyebrow.textContent = "SOURCE FILES · WORKBENCH";
    var title = document.createElement("p");
    title.className = "files-title";
    title.textContent = post.filesTitle || "이 글에 쓴 파일";
    left.appendChild(eyebrow);
    left.appendChild(title);

    var hint = document.createElement("p");
    hint.className = "files-hint";

    head.appendChild(left);
    head.appendChild(hint);

    var stage = document.createElement("div");
    stage.className = "file-stage";

    var deck = document.createElement("div");
    deck.className = "file-deck";
    deck.setAttribute("role", "tablist");
    deck.setAttribute("aria-label", "파일 카드");

    var rail = document.createElement("span");
    rail.className = "file-rail";
    rail.setAttribute("aria-hidden", "true");

    var win = document.createElement("div");
    win.className = "file-window";

    var bar = document.createElement("div");
    bar.className = "file-bar";

    var lights = document.createElement("span");
    lights.className = "file-lights";
    lights.setAttribute("aria-hidden", "true");
    for (var d = 0; d < 3; d += 1) lights.appendChild(document.createElement("i"));

    var barTitle = document.createElement("span");
    barTitle.className = "file-bar-title";
    var barDot = document.createElement("i");
    barDot.className = "file-bar-dot";
    barDot.setAttribute("aria-hidden", "true");
    var barName = document.createElement("span");
    barName.className = "file-bar-name";
    barTitle.appendChild(barDot);
    barTitle.appendChild(barName);

    var actions = document.createElement("div");
    actions.className = "file-actions";
    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "file-copy";
    copyBtn.textContent = "복사";
    actions.appendChild(copyBtn);

    bar.appendChild(lights);
    bar.appendChild(barTitle);
    bar.appendChild(actions);

    var body = document.createElement("div");
    body.className = "file-body";

    var scroll = document.createElement("div");
    scroll.className = "file-scroll";

    var panel = document.createElement("div");
    panel.className = "file-panel";
    panel.id = "file-panel-" + Math.random().toString(36).slice(2, 8);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("tabindex", "0");

    scroll.appendChild(panel);
    body.appendChild(scroll);

    var status = document.createElement("div");
    status.className = "file-status";
    var statusPath = document.createElement("span");
    statusPath.className = "file-status-path";
    var statusMeta = document.createElement("span");
    statusMeta.className = "file-status-meta";
    status.appendChild(statusPath);
    status.appendChild(statusMeta);

    win.appendChild(bar);
    win.appendChild(body);
    win.appendChild(status);

    stage.appendChild(deck);
    stage.appendChild(rail);
    stage.appendChild(win);
    block.appendChild(head);
    block.appendChild(stage);

    var cards = [];
    var activeIndex = -1;
    var currentText = "";
    var fitTimer = 0;

    function setStatus(path, meta) {
      statusPath.textContent = path;
      statusPath.title = path;
      statusMeta.textContent = meta;
    }

    function readCount() {
      var n = 0;
      files.forEach(function (file) {
        if (readFiles[file.path]) n += 1;
      });
      return n;
    }

    function updateHint() {
      hint.textContent = "카드를 눌러 꺼내기 · " + readCount() + "/" + files.length + " 확인";
    }

    // The rail ties the selected card to the window under it, like a short
    // cable on the mat. Its x follows the card, its height the gap to the window.
    function placeRail() {
      if (activeIndex < 0 || !document.body.contains(stage)) {
        rail.style.opacity = "0";
        return;
      }
      var stageRect = stage.getBoundingClientRect();
      var deckRect = deck.getBoundingClientRect();
      var cardRect = cards[activeIndex].getBoundingClientRect();
      var winRect = win.getBoundingClientRect();
      var center = cardRect.left + cardRect.width / 2;
      var minX = deckRect.left + 12;
      var maxX = deckRect.right - 12;
      if (center < minX) center = minX;
      if (center > maxX) center = maxX;
      var top = deckRect.bottom - stageRect.top - 8;
      var height = winRect.top - stageRect.top - top - 2;
      if (height < 4) {
        rail.style.opacity = "0";
        return;
      }
      rail.style.left = center - stageRect.left + "px";
      rail.style.top = top + "px";
      rail.style.height = height + "px";
      rail.style.opacity = "1";
    }

    function flow() {
      if (reduceMotion) return;
      rail.classList.remove("is-flow");
      void rail.offsetWidth;
      rail.classList.add("is-flow");
    }

    function feed() {
      if (reduceMotion) return;
      win.classList.remove("is-fed");
      void win.offsetWidth;
      win.classList.add("is-fed");
    }

    function fit(animate, tries) {
      if (!document.body.contains(win)) {
        if ((tries || 0) < 10) {
          window.requestAnimationFrame(function () {
            fit(animate, (tries || 0) + 1);
          });
        }
        return;
      }
      var cap = Math.max(180, Math.round(window.innerHeight * 0.5));
      var target = Math.max(120, Math.min(panel.scrollHeight, cap));
      scroll.style.maxHeight = cap + "px";
      if (animate && body.offsetHeight) {
        body.style.height = body.offsetHeight + "px";
        void body.offsetHeight;
      }
      body.style.height = target + "px";
      placeRail();
      window.clearTimeout(fitTimer);
      fitTimer = window.setTimeout(placeRail, 340);
    }

    function slideIn() {
      panel.classList.remove("is-in");
      if (reduceMotion) return;
      void panel.offsetWidth;
      panel.classList.add("is-in");
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          panel.classList.remove("is-in");
        });
      });
    }

    function paint(text, file) {
      currentText = text;
      renderCode(panel, text, file.lang);
      var count = text ? text.replace(/\n+$/, "").split("\n").length : 0;
      setStatus(file.path, count + "줄" + (file.lang ? " · " + file.lang : ""));
      slideIn();
      feed();
      fit(true);
    }

    function fail(message, file) {
      currentText = "";
      panel.textContent = "";
      var p = document.createElement("p");
      p.className = "file-error";
      p.textContent = message;
      panel.appendChild(p);
      setStatus(file.path, "오류");
      fit(true);
    }

    function select(index, animate) {
      if (index < 0 || index >= files.length) return;
      var file = files[index];
      var changed = index !== activeIndex;
      activeIndex = index;

      cards.forEach(function (card, i) {
        var on = i === index;
        card.setAttribute("aria-selected", on ? "true" : "false");
        card.tabIndex = on ? 0 : -1;
      });
      panel.setAttribute("aria-labelledby", cards[index].id);
      barName.textContent = file.label;
      barName.title = file.path;

      if (rememberRead(file.path)) {
        cards[index].dataset.read = "true";
        cards[index].setAttribute("aria-label", file.label + " · 확인한 파일 · 다시 보기");
      }

      updateHint();
      placeRail();

      if (animate !== false && changed) {
        var card = cards[index];
        card.classList.remove("is-picked");
        void card.offsetWidth;
        card.classList.add("is-picked");
        window.setTimeout(function () {
          card.classList.remove("is-picked");
        }, 660);
        flow();
      }

      var cached = fileCache[file.path];
      if (cached !== undefined) {
        body.classList.remove("is-loading");
        paint(cached, file);
        return;
      }

      body.classList.add("is-loading");
      panel.textContent = "";
      setStatus(file.path, "불러오는 중…");
      fit(true);

      loadFile(file.path)
        .then(function (text) {
          if (activeIndex !== index) return;
          body.classList.remove("is-loading");
          paint(text, file);
        })
        .catch(function (err) {
          if (activeIndex !== index) return;
          body.classList.remove("is-loading");
          fail(err.message || "파일을 불러오지 못했습니다", file);
        });
    }

    files.forEach(function (file, index) {
      var kind = fileKind(file.path);
      var ext = (file.path.split(".").pop() || "FILE").toUpperCase();
      var remembered = !!readFiles[file.path];

      var card = document.createElement("button");
      card.type = "button";
      card.className = "file-card is-enter";
      card.id = panel.id + "-card-" + index;
      card.setAttribute("role", "tab");
      card.setAttribute("aria-selected", "false");
      card.setAttribute("aria-controls", panel.id);
      card.setAttribute(
        "aria-label",
        file.label + (remembered ? " · 확인한 파일 · 다시 보기" : " 파일 열기")
      );
      card.tabIndex = -1;
      card.style.setProperty("--i", String(index));
      card.dataset.kind = kind;
      if (remembered) card.dataset.read = "true";

      var top = document.createElement("span");
      top.className = "file-card-top";

      var icon = document.createElement("span");
      icon.className = "file-card-icon";
      icon.appendChild(fileIcon(kind));

      var tags = document.createElement("span");
      tags.className = "file-card-tags";

      var badge = document.createElement("span");
      badge.className = "file-card-ext";
      badge.textContent = ext;

      var state = document.createElement("span");
      state.className = "file-card-state";
      state.setAttribute("aria-hidden", "true");
      state.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 12.5 4 4 9-9.4"></path></svg>';

      tags.appendChild(badge);
      tags.appendChild(state);
      top.appendChild(icon);
      top.appendChild(tags);

      var name = document.createElement("span");
      name.className = "file-card-name";
      name.textContent = file.label;
      name.title = file.label;

      var note = document.createElement("span");
      note.className = "file-card-note";
      note.textContent = file.note || (file.lang ? file.lang + " 파일" : "파일");

      card.appendChild(top);
      card.appendChild(name);
      card.appendChild(note);

      card.addEventListener("click", function () {
        select(index, true);
      });
      card.addEventListener("keydown", function (e) {
        var next = -1;
        if (e.key === "ArrowRight") next = (index + 1) % files.length;
        else if (e.key === "ArrowLeft") next = (index - 1 + files.length) % files.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = files.length - 1;
        if (next < 0) return;
        e.preventDefault();
        select(next, true);
        cards[next].focus();
        if (cards[next].scrollIntoView) {
          cards[next].scrollIntoView({
            block: "nearest",
            inline: "nearest",
            behavior: reduceMotion ? "auto" : "smooth"
          });
        }
      });
      bindTilt(card, { tilt: 1.7, lift: 7 });

      card.addEventListener("animationend", function (e) {
        if (e.animationName === "file-card-in") card.classList.remove("is-enter");
      });
      window.setTimeout(function () {
        card.classList.remove("is-enter");
      }, 900 + index * 70);

      deck.appendChild(card);
      cards.push(card);
    });

    copyBtn.addEventListener("click", function () {
      if (!currentText) {
        showToast("아직 불러온 파일이 없습니다");
        return;
      }
      copyText(currentText).then(function (ok) {
        copyBtn.textContent = ok ? "복사됨" : "복사 실패";
        copyBtn.classList.toggle("is-done", ok);
        showToast(ok ? files[activeIndex].label + " 복사했습니다" : "복사하지 못했습니다");
        window.setTimeout(function () {
          copyBtn.textContent = "복사";
          copyBtn.classList.remove("is-done");
        }, 1600);
      });
    });

    deck.addEventListener("scroll", placeRail, { passive: true });

    rail.addEventListener("animationend", function (e) {
      if (e.target === rail) rail.classList.remove("is-flow");
    });
    win.addEventListener("animationend", function (e) {
      if (e.target === win) win.classList.remove("is-fed");
    });

    fileViewers.push({
      win: win,
      fit: function () {
        fit(false);
        placeRail();
      }
    });

    updateHint();
    body.style.height = "200px";
    select(0, false);

    return block;
  }

  /* ------------------------------------------------------------ reader */

  function urlForSlug(slug) {
    return postHref(slug);
  }

  /* 주소에서 글 주소를 읽는다 — posts/<slug>.html과 옛 post.html?slug= 둘 다. */
  function slugFromPath(pathname, search) {
    var page = /\/posts\/([A-Za-z0-9][A-Za-z0-9._-]*)\.html$/.exec(pathname);
    if (page && SLUG_RE.test(page[1])) return page[1];
    if (!/\/post\.html$/.test(pathname)) return null;
    var slug = new URLSearchParams(search || "").get("slug");
    return slug && SLUG_RE.test(slug) ? slug : null;
  }

  function slugFromHref(href) {
    if (!href) return null;
    try {
      var url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return null;
      return slugFromPath(url.pathname, url.search);
    } catch (e) {
      return null;
    }
  }

  function slugFromLocation() {
    return slugFromPath(window.location.pathname, window.location.search);
  }

  function lockScroll(on) {
    var root = document.documentElement;
    if (on) {
      var gap = window.innerWidth - root.clientWidth;
      if (gap > 0) root.style.paddingRight = gap + "px";
      root.classList.add("reader-open");
    } else {
      root.classList.remove("reader-open");
      root.style.removeProperty("padding-right");
    }
  }

  function addReaderNav(nav, target, dirLabel, cls) {
    if (!target) {
      var spacer = document.createElement("span");
      spacer.className = "spacer";
      nav.appendChild(spacer);
      return;
    }
    var a = document.createElement("a");
    a.href = postHref(target.slug);
    a.className = cls;
    a.dataset.postSlug = target.slug;
    var dir = document.createElement("span");
    dir.className = "dir";
    dir.textContent = dirLabel;
    var name = document.createElement("span");
    name.className = "name";
    name.textContent = target.title;
    a.appendChild(dir);
    a.appendChild(name);
    nav.appendChild(a);
  }

  function paintReader(bundle) {
    var view = reader;
    if (!view) return;
    var post = bundle.post;
    var cat = categoryOf(post);

    if (isLightboxOpen()) closeLightbox();

    applyPostMeta(post);
    view.crumb.textContent = "posts / " + post.slug;
    view.title.textContent = post.title;

    view.meta.textContent = "";
    var pill = document.createElement("span");
    pill.className = "cat";
    pill.dataset.cat = cat;
    pill.textContent = cat;
    view.meta.appendChild(pill);

    var dot = document.createElement("span");
    dot.className = "dot";
    view.meta.appendChild(dot);

    var time = document.createElement("time");
    time.className = "card-date";
    time.dateTime = post.date || "";
    time.textContent = formatDate(post.date);
    view.meta.appendChild(time);

    var dot2 = document.createElement("span");
    dot2.className = "dot";
    view.meta.appendChild(dot2);

    var rt = document.createElement("span");
    rt.className = "read-time";
    rt.textContent = "약 " + readingTime(bundle.markdown) + "분";
    view.meta.appendChild(rt);

    if (post.summary) {
      view.lead.textContent = post.summary;
      view.lead.hidden = false;
    } else {
      view.lead.textContent = "";
      view.lead.hidden = true;
    }

    mountMarkup(view.body, renderMarkdown(bundle.markdown));
    if (typeof initCodeCopy === "function") initCodeCopy(view.body);
    paintReaderToc(assignHeadingIds(view.body));

    var viewer = buildFileViewer(post);
    if (viewer) view.body.appendChild(viewer);

    mountGiscus(view.comments, post.slug);

    view.nav.textContent = "";
    loadPostsShared().then(function (posts) {
      var index = -1;
      for (var i = 0; i < posts.length; i += 1) {
        if (posts[i].slug === post.slug) {
          index = i;
          break;
        }
      }
      if (index === -1 || !reader || reader.slug !== post.slug) return;
      paintRelated(view.related, view.relatedGrid, post, posts);
      reader.nav.textContent = "";
      addReaderNav(reader.nav, posts[index + 1], "← 이전 글", "prev");
      addReaderNav(reader.nav, posts[index - 1], "다음 글 →", "next");
    });

    view.scroll.scrollTop = 0;
  }

  function swapReaderContent(paint) {
    var view = reader;
    if (!view) {
      paint();
      return;
    }

    if (reduceMotion || typeof document.startViewTransition !== "function" || vtBusy) {
      view.inner.classList.add("is-swapping");
      window.setTimeout(function () {
        paint();
        window.requestAnimationFrame(function () {
          window.setTimeout(function () {
            view.inner.classList.remove("is-swapping");
          }, 20);
        });
      }, 140);
      return;
    }

    // View Transitions when the browser has it: the old post fades up,
    // the new one rises in, both inside the same sheet.
    vtBusy = true;
    document.documentElement.classList.add("vt-reader");
    view.inner.style.viewTransitionName = "reader-content";

    var transition;
    try {
      transition = document.startViewTransition(paint);
    } catch (e) {
      document.documentElement.classList.remove("vt-reader");
      view.inner.style.removeProperty("view-transition-name");
      vtBusy = false;
      paint();
      return;
    }

    var finish = function () {
      document.documentElement.classList.remove("vt-reader");
      view.inner.style.removeProperty("view-transition-name");
      vtBusy = false;
    };
    transition.finished.then(finish, finish);
  }

  function hideReader(skipFocus) {
    var view = reader;
    if (!view || !view.open) return;
    view.open = false;
    view.slug = null;
    view.root.classList.remove("is-open");
    lockScroll(false);
    resetPageMeta();

    window.clearTimeout(view.closeTimer);
    view.closeTimer = window.setTimeout(function () {
      if (reader && !reader.open) reader.root.hidden = true;
    }, 380);

    if (!skipFocus && view.lastFocus && view.lastFocus.focus) {
      try {
        view.lastFocus.focus({ preventScroll: true });
      } catch (e) {
        /* the trigger may be gone */
      }
    }
    view.lastFocus = null;
  }

  function requestClose() {
    var view = reader;
    if (!view || !view.open) return;
    var slug = view.slug;
    hideReader();

    if (slug && window.history.state && window.history.state.reader) {
      view.closing = true;
      window.history.back();
    } else {
      try {
        window.history.replaceState(window.history.state, "", view.base || "posts.html");
      } catch (e) {
        /* leave the URL as it is */
      }
    }
  }

  function copyReaderLink(btn) {
    var view = reader;
    if (!view || !view.slug) return;
    var url = new URL(urlForSlug(view.slug), window.location.href).href;
    copyText(url).then(function (ok) {
      showToast(ok ? "링크가 복사되었습니다" : "링크를 복사하지 못했습니다");
      if (btn && btn.classList.contains("copy-btn")) {
        var label = btn.textContent;
        btn.textContent = ok ? "복사됨" : "복사 실패";
        window.setTimeout(function () {
          btn.textContent = label;
        }, 1600);
      }
    });
  }

  var reader = null;

  function ensureReader() {
    if (reader) return reader;

    var root = document.createElement("div");
    root.className = "reader";
    root.id = "reader";
    root.hidden = true;
    root.innerHTML =
      '<div class="reader-scrim" data-reader-close></div>' +
      '<section class="reader-sheet" role="dialog" aria-modal="true" aria-labelledby="reader-title" tabindex="-1">' +
      '<div class="reader-chrome">' +
      '<span class="reader-live" aria-hidden="true"></span>' +
      '<span class="reader-crumb" id="reader-crumb"></span>' +
      '<span class="reader-tools">' +
      '<button type="button" class="reader-tool" id="reader-copy" aria-label="이 글 링크 복사" title="링크 복사">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1L11 4.9"></path><path d="M14 11a5 5 0 0 0-7.1 0L4.5 13.4a5 5 0 0 0 7.1 7.1L13 19.1"></path></svg>' +
      '</button>' +
      '<button type="button" class="reader-tool reader-close" id="reader-close" data-reader-close aria-label="닫기" title="닫기 (Esc)">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>' +
      '</button>' +
      '</span>' +
      '</div>' +
      '<div class="reader-loading" aria-hidden="true"><span></span></div>' +
      '<div class="reader-scroll" id="reader-scroll">' +
      '<div class="reader-inner" id="reader-inner">' +
      '<header class="reader-head">' +
      '<div class="post-meta" id="reader-meta"></div>' +
      '<h1 class="reader-title" id="reader-title"></h1>' +
      '<p class="reader-lead" id="reader-lead" hidden></p>' +
      '<div class="toc-sheet toc-sheet--reader" id="reader-toc" hidden>' +
      '<button type="button" class="toc-toggle" id="reader-toc-toggle" aria-expanded="false" aria-controls="reader-toc-list">' +
      '<svg class="toc-toggle-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 6.5h16M4 12h11M4 17.5h14"></path></svg>' +
      '<span class="toc-toggle-text">목차</span>' +
      '<span class="toc-toggle-count" id="reader-toc-count"></span>' +
      '<svg class="toc-toggle-chevron" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.5 6 6 6-6"></path></svg>' +
      '</button>' +
      '<ol class="toc-sheet-list" id="reader-toc-list" hidden></ol>' +
      '</div>' +
      '</header>' +
      '<article class="article reader-body" id="reader-body"></article>' +
      '<footer class="reader-foot">' +
      '<div class="share-row"><span>이 글 공유하기</span><button class="copy-btn" id="reader-copy-bottom" type="button">링크 복사</button></div>' +
      '<div class="giscus-host" id="reader-comments" hidden></div>' +
      '<section class="related related--reader" id="reader-related" hidden>' +
      '<h2 class="related-heading">이어서 읽기</h2>' +
      '<div class="related-grid" id="reader-grid"></div>' +
      '</section>' +
      '<nav class="post-nav" id="reader-nav" aria-label="다른 글"></nav>' +
      '</footer>' +
      '</div>' +
      '</div>' +
      '</section>';

    document.body.appendChild(root);

    reader = {
      root: root,
      sheet: root.querySelector(".reader-sheet"),
      chrome: root.querySelector(".reader-chrome"),
      scroll: root.querySelector("#reader-scroll"),
      inner: root.querySelector("#reader-inner"),
      crumb: root.querySelector("#reader-crumb"),
      title: root.querySelector("#reader-title"),
      meta: root.querySelector("#reader-meta"),
      lead: root.querySelector("#reader-lead"),
      toc: root.querySelector("#reader-toc"),
      tocList: root.querySelector("#reader-toc-list"),
      tocToggle: root.querySelector("#reader-toc-toggle"),
      tocCount: root.querySelector("#reader-toc-count"),
      body: root.querySelector("#reader-body"),
      nav: root.querySelector("#reader-nav"),
      related: root.querySelector("#reader-related"),
      relatedGrid: root.querySelector("#reader-grid"),
      comments: root.querySelector("#reader-comments"),
      loading: root.querySelector(".reader-loading"),
      open: false,
      slug: null,
      seq: 0,
      base: "",
      lastFocus: null,
      closing: false,
      closeTimer: 0
    };

    root.addEventListener("click", function (e) {
      var target = e.target && e.target.closest ? e.target.closest("[data-reader-close]") : null;
      if (!target) return;
      e.preventDefault();
      requestClose();
    });

    root.querySelector("#reader-copy").addEventListener("click", function () {
      copyReaderLink(null);
    });
    root.querySelector("#reader-copy-bottom").addEventListener("click", function () {
      copyReaderLink(this);
    });

    reader.sheet.addEventListener("keydown", function (e) {
      if (e.key !== "Tab") return;
      var nodes = reader.sheet.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]');
      var list = Array.prototype.filter.call(nodes, function (el) {
        return el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement;
      });
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === reader.sheet)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    // 시트 안에서만 움직이는 스크롤이라 진행률·목차 표시를 따로 잡는다.
    reader.scroll.addEventListener("scroll", updateReaderSection, { passive: true });

    return reader;
  }

  /* 시트 목차 채우기 — 글을 바꿔도 접힌 상태로 돌아간다. */
  function paintReaderToc(headings) {
    var view = reader;
    if (!view) return;
    readerTocHeadings = headings;
    readerTocLinks = [];
    var linkSets = headings.map(function () {
      return [];
    });
    fillTocSheet(
      {
        box: view.toc,
        list: view.tocList,
        toggle: view.tocToggle,
        count: view.tocCount
      },
      headings,
      readerJumpToHeading,
      linkSets
    );
    readerTocLinks = linkSets.map(function (links) {
      return links[0];
    });
    updateReaderSection();
  }

  function readerJumpToHeading(heading) {
    var view = reader;
    if (!view) return;
    var chrome = view.chrome ? view.chrome.offsetHeight : 52;
    var top =
      heading.getBoundingClientRect().top -
      view.scroll.getBoundingClientRect().top +
      view.scroll.scrollTop -
      chrome -
      16;
    view.scroll.scrollTo({
      top: Math.max(0, top),
      behavior: reduceMotion ? "auto" : "smooth"
    });
    heading.focus({ preventScroll: true });
  }

  function updateReaderSection() {
    var view = reader;
    if (!view || !readerTocHeadings.length) return;
    var offset = (view.chrome ? view.chrome.offsetHeight : 52) + 20;
    var scrollTop = view.scroll.getBoundingClientRect().top;
    var active = 0;
    readerTocHeadings.forEach(function (heading, index) {
      if (heading.getBoundingClientRect().top - scrollTop <= offset) active = index;
    });
    readerTocLinks.forEach(function (link, index) {
      if (!link) return;
      if (index === active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }

  async function openReader(slug, opts) {
    opts = opts || {};
    if (!SLUG_RE.test(slug)) return;

    var view = ensureReader();
    var wasOpen = view.open;
    var seq = view.seq + 1;
    view.seq = seq;

    if (!wasOpen) {
      view.base = window.location.pathname + window.location.search + window.location.hash;
      view.lastFocus = document.activeElement;
      view.open = true;
      lockScroll(true);
      window.clearTimeout(view.closeTimer);
      view.root.hidden = false;
      void view.root.offsetWidth;
      view.root.classList.add("is-open");

      view.crumb.textContent = "posts / " + slug;
      view.title.textContent = "불러오는 중…";
      view.meta.textContent = "";
      view.lead.textContent = "";
      view.lead.hidden = true;
      view.body.innerHTML = '<div class="skeleton-card skeleton-card--tall"></div>';
      view.nav.textContent = "";
      view.scroll.scrollTop = 0;
    }

    view.slug = slug;

    if (opts.push) {
      try {
        window.history.pushState({ reader: slug }, "", urlForSlug(slug));
      } catch (e) {
        /* the sheet still opens for this visit */
      }
    }

    window.setTimeout(function () {
      if (!view.open) return;
      try {
        view.sheet.focus({ preventScroll: true });
      } catch (e) {
        view.sheet.focus();
      }
    }, 40);

    view.loading.classList.add("is-loading");
    if (view.toc) view.toc.hidden = true;

    var bundle;
    try {
      bundle = await getBundle(slug);
    } catch (err) {
      if (view.seq !== seq) return;
      view.loading.classList.remove("is-loading");
      view.crumb.textContent = "posts / " + slug;
      view.title.textContent = "글을 불러오지 못했습니다";
      view.meta.textContent = "";
      view.lead.hidden = true;
      view.body.innerHTML =
        '<p class="load-error">' + escapeHtml(err.message || "알 수 없는 오류") + "</p>";
      view.nav.textContent = "";
      return;
    }
    if (view.seq !== seq) return;

    view.loading.classList.remove("is-loading");
    if (wasOpen) swapReaderContent(function () {
      paintReader(bundle);
    });
    else paintReader(bundle);
  }

  function initReader() {
    ensureReader();

    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var target = e.target;
      var link = target && target.closest ? target.closest("a[href]") : null;
      if (!link) return;
      if (link.target && link.target !== "_self") return;

      var slug = link.dataset.postSlug || slugFromHref(link.getAttribute("href"));
      if (!slug) return;

      e.preventDefault();
      openReader(slug, { push: true });
    });

    document.addEventListener("keydown", function (e) {
      if (!reader || !reader.open) return;
      if (isLightboxOpen()) return;
      if (e.key === "Escape") {
        e.preventDefault();
        requestClose();
      }
    });

    window.addEventListener("popstate", function () {
      var view = reader;
      if (view && view.closing) {
        view.closing = false;
        try {
          window.history.replaceState(null, "", view.base || window.location.pathname);
        } catch (e) {
          /* the URL can stay */
        }
        return;
      }

      var slug = slugFromLocation();
      if (slug) {
        if (!view || !view.open || view.slug !== slug) openReader(slug, { fromPop: true });
      } else if (view && view.open) {
        hideReader();
      }
    });
  }

  /* -------------------------------------------------- prerendered post page */

  /* posts/<slug>.html — 본문·목차·이전 글 링크가 이미 HTML로 구워져 있다.
     크롤러가 JS 없이도 글을 읽는 페이지라, 여기서는 손대는 것만 붙인다:
     코드 복사 · 목차 표시 · 파일 스테이지 · 댓글. */
  async function initStaticPost() {
    var bodyEl = document.getElementById("post-body");
    var slug = String(document.body.getAttribute("data-post-slug") || "").trim();
    if (!bodyEl || !SLUG_RE.test(slug)) return;

    initReadingTools(bodyEl);

    var copyBtn = document.getElementById("copy-link");
    if (copyBtn) {
      copyBtn.addEventListener("click", async function () {
        var ok = await copyText(window.location.href);
        copyBtn.textContent = ok ? "복사됨" : "복사 실패";
        showToast(ok ? "링크가 복사되었습니다" : "링크를 복사하지 못했습니다");
        window.setTimeout(function () {
          copyBtn.textContent = "링크 복사";
        }, 1800);
      });
    }

    var post = null;
    var plain = document.getElementById("files-plain");
    try {
      var posts = await loadPosts();
      for (var i = 0; i < posts.length; i += 1) {
        if (posts[i].slug === slug) {
          post = posts[i];
          break;
        }
      }
    } catch (err) {
      post = null;
    }
    if (!post) {
      /* posts.json을 못 읽어도 본문과 파일 링크는 그대로 둔다 */
      updateProgress();
      return;
    }

    var viewer = buildFileViewer(post);
    if (viewer) {
      if (plain && plain.parentNode) plain.parentNode.removeChild(plain);
      bodyEl.appendChild(viewer);
    }

    mountGiscus(document.getElementById("post-comments"), slug);
    updateProgress();
  }

  /* ----------------------------------------------------------------- boot */

  document.addEventListener("DOMContentLoaded", function () {
    capturePageMeta();
    initTheme();
    initProgress();
    initReveal();
    initTilt();
    initEmailCopy();
    initStudio();
    initLightbox();

    var page = document.body.getAttribute("data-page");
    window.addEventListener("resize", function () {
      window.clearTimeout(fileResizeTimer);
      fileResizeTimer = window.setTimeout(refreshFileViewers, 120);
    });
    if (page === "home") {
      initRecent();
      initReader();
    }
    if (page === "posts") {
      initPosts();
      initReader();
    }
    if (page === "post") {
      if (document.body.hasAttribute("data-prerendered")) initStaticPost();
      else initPost();
    }
  });
})();
