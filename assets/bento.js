/* ==========================================================================
   SEOTUDIO — home bento showcase, the flat panels
   Two panels here; the two 3D panels live in bento3d.js (Three.js/WebGL):
     03 archive   — live counts and tags read from posts.json, depth in CSS
     04 pipeline  — sensor → filter → model → judge packet flow, 2.5D slabs
   Plain canvas/DOM, no dependencies. The loop pauses off-screen and in a
   hidden tab, and settles on a still frame under prefers-reduced-motion.
   ========================================================================== */

(function () {
  "use strict";

  var section = document.getElementById("bento");
  if (!section) return;

  var reduceMotion = !!(
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  /* ---------------------------------------------------------------- colour */

  function parseColor(value) {
    var text = String(value || "").trim();
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
    if (hex) {
      var h = hex[1];
      if (h.length === 3) {
        h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
      }
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1
      };
    }
    var fn = /^rgba?\(([^)]+)\)$/i.exec(text);
    if (fn) {
      var parts = fn[1].split(/[\s,\/]+/);
      if (parts.length >= 3) {
        return {
          r: parseFloat(parts[0]),
          g: parseFloat(parts[1]),
          b: parseFloat(parts[2]),
          a: parts.length > 3 ? parseFloat(parts[3]) : 1
        };
      }
    }
    return { r: 39, g: 174, b: 96, a: 1 };
  }

  function rgba(color, alpha) {
    var a = alpha === undefined ? color.a : alpha;
    return "rgba(" + Math.round(color.r) + "," + Math.round(color.g) + "," + Math.round(color.b) + "," + a + ")";
  }

  function palette(el) {
    var style = window.getComputedStyle(el);
    return {
      accent: parseColor(style.getPropertyValue("--accent")),
      accentText: parseColor(style.getPropertyValue("--accent-text")),
      text: parseColor(style.getPropertyValue("--text")),
      text2: parseColor(style.getPropertyValue("--text-2")),
      text3: parseColor(style.getPropertyValue("--text-3")),
      line: parseColor(style.getPropertyValue("--line-strong")),
      elev: parseColor(style.getPropertyValue("--bg-elev")),
      sunken: parseColor(style.getPropertyValue("--bg-sunken")),
      dark: document.documentElement.getAttribute("data-theme") === "dark"
    };
  }

  /* --------------------------------------------------------------- surface */

  function Surface(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.host = canvas.parentNode;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.pal = palette(canvas);
    this.pointer = null;
  }

  Surface.prototype.measure = function () {
    var rect = this.canvas.getBoundingClientRect();
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.round(rect.width);
    var h = Math.round(rect.height);
    if (w < 2 || h < 2) return false;
    if (w === this.w && h === this.h && dpr === this.dpr) return false;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    try {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    } catch (e) {
      /* the next clear() re-applies the scale */
    }
    return true;
  };

  Surface.prototype.clear = function () {
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.w, this.h);
  };

  Surface.prototype.trackPointer = function (onMove) {
    var self = this;
    function move(e) {
      var rect = self.host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      self.pointer = {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      };
      if (onMove) onMove(self.pointer);
    }
    function leave() {
      self.pointer = null;
      if (onMove) onMove(null);
    }
    self.host.addEventListener("pointermove", move, { passive: true });
    self.host.addEventListener("pointerleave", leave);
    self.host.addEventListener("pointercancel", leave);
  };

  /* ------------------------------------------------------------ scene loop */

  var scenes = [];
  var rafId = 0;
  var lastTime = 0;
  var visible = true;

  function drawAll(t, dt) {
    for (var i = 0; i < scenes.length; i += 1) {
      scenes[i].measure();
      scenes[i].draw(t, dt);
    }
  }

  function frame(t) {
    rafId = 0;
    if (!visible) return;
    var dt = lastTime ? Math.min(48, t - lastTime) : 16;
    lastTime = t;
    drawAll(t, dt);
    rafId = window.requestAnimationFrame(frame);
  }

  function start() {
    if (reduceMotion || rafId || !visible) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (!rafId) return;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function paintOnce() {
    if (rafId) return;
    drawAll(window.performance.now(), 16);
  }

  function smoothstep(v) {
    var x = Math.max(0, Math.min(1, v));
    return x * x * (3 - 2 * x);
  }

  /* -------------------------------------------------- 04 pipeline scene --- */

  var PIPELINE_NODES = [
    { name: "SENSOR", sub: "8 ch" },
    { name: "FILTER", sub: "py" },
    { name: "MODEL", sub: "cnn" },
    { name: "JUDGE", sub: "ok / ng" }
  ];

  function PipelineScene(canvas) {
    Surface.call(this, canvas);
    this.nodes = [];
    this.packets = [];
    this.count = 0;
    this.ng = 0;
    this.visibleCount = -1;
    this.visibleNg = -1;
    this.nextSpawn = 0;
    this.born = window.performance.now();
    this.burstUntil = 0;
    this.stage = document.getElementById("pipeline-stage");
    this.modeEl = document.getElementById("pipeline-mode");
    this.countEl = document.getElementById("pipeline-count");
    this.ngEl = document.getElementById("pipeline-ng");

    var self = this;
    this.trackPointer(function (p) {
      if (p && reduceMotion) paintOnce();
    });
    if (this.stage) {
      this.stage.addEventListener("click", function () {
        self.burst();
      });
    }
  }
  PipelineScene.prototype = Object.create(Surface.prototype);

  PipelineScene.prototype.burst = function () {
    var now = window.performance.now();
    for (var i = 0; i < 6; i += 1) {
      this.packets.push({ p: -i * 0.055, passed: 1, hot: true });
    }
    this.burstUntil = now + 1600;
    if (this.modeEl) {
      this.modeEl.textContent = "BURST +6";
      this.modeEl.classList.add("is-hot");
    }
    if (this.nextSpawn < now) this.nextSpawn = now + 700;
    if (reduceMotion) {
      this.count += 6;
      this.paintCounters();
      paintOnce();
    }
  };

  PipelineScene.prototype.paintCounters = function () {
    if (this.countEl && this.count !== this.visibleCount) {
      this.countEl.textContent = String(this.count);
      this.visibleCount = this.count;
    }
    if (this.ngEl && this.ng !== this.visibleNg) {
      this.ngEl.textContent = String(this.ng);
      this.visibleNg = this.ng;
    }
  };

  PipelineScene.prototype.layout = function () {
    var w = this.w;
    this.layoutKey = w + "x" + this.h;
    var pad = Math.max(26, w * 0.06);
    var boxW = Math.max(52, Math.min(80, (w - pad * 2) / 4 - 10));
    var boxH = 38;
    var y = this.h * 0.44;
    this.nodes = [];
    var span = w - pad * 2 - boxW;
    for (var i = 0; i < PIPELINE_NODES.length; i += 1) {
      this.nodes.push({
        name: PIPELINE_NODES[i].name,
        sub: PIPELINE_NODES[i].sub,
        x: pad + (span * i) / (PIPELINE_NODES.length - 1),
        y: y - boxH / 2,
        w: boxW,
        h: boxH,
        pulse: 0
      });
    }
  };

  PipelineScene.prototype.draw = function (t, dt) {
    if (!this.w || !this.h) return;
    if (!this.nodes.length || this.layoutKey !== this.w + "x" + this.h) this.layout();
    var ctx = this.ctx;
    var pal = this.pal;
    var w = this.w;
    var h = this.h;
    var time = (t - this.born) / 1000;

    this.clear();

    // faint dot grid
    ctx.fillStyle = rgba(pal.text3, 0.1);
    for (var gx = 10; gx < w; gx += 22) {
      for (var gy = 10; gy < h; gy += 22) {
        ctx.fillRect(gx, gy, 1.3, 1.3);
      }
    }

    var nodes = this.nodes;

    // base edges
    for (var i = 0; i < nodes.length - 1; i += 1) {
      var from = nodes[i];
      var to = nodes[i + 1];
      ctx.beginPath();
      ctx.moveTo(from.x + from.w, from.y + from.h / 2);
      ctx.lineTo(to.x, to.y + to.h / 2);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(pal.line, 0.55);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(from.x + from.w, from.y + from.h / 2);
      ctx.lineTo(to.x, to.y + to.h / 2);
      ctx.setLineDash([4, 10]);
      ctx.lineDashOffset = reduceMotion ? 0 : -time * 26;
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = rgba(pal.accent, 0.45);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // packet spawn
    if (!reduceMotion) {
      if (!this.nextSpawn) this.nextSpawn = t + 400;
      if (t > this.nextSpawn) {
        this.packets.push({ p: 0, passed: 0, hot: false });
        this.nextSpawn = t + 640 + Math.random() * 520;
      }
    }

    // advance packets
    var here = this;
    if (!reduceMotion) {
      var step = dt / 2400;
      this.packets.forEach(function (packet) {
        var before = packet.p;
        packet.p += step;
        for (var n = packet.passed + 1; n < nodes.length; n += 1) {
          var at = n / (nodes.length - 1);
          if (before < at && packet.p >= at) {
            nodes[n].pulse = 1;
            packet.passed = n;
          }
        }
        if (packet.p >= 1 && !packet.done) {
          packet.done = true;
          here.count += 1;
          if (Math.random() < 0.04) here.ng += 1;
          nodes[nodes.length - 1].pulse = 1;
        }
      });
      this.packets = this.packets.filter(function (packet) {
        return packet.p < 1.12;
      });
      this.paintCounters();
    }

    // node boxes
    for (i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (!reduceMotion && node.pulse) node.pulse *= Math.pow(0.02, dt / 1000);
      var pulse = reduceMotion ? 0 : node.pulse;
      var grow = 1 + pulse * 0.05;

      ctx.save();
      ctx.translate(node.x + node.w / 2, node.y + node.h / 2);
      ctx.scale(grow, grow);

      // 2.5D: a plate behind the face gives the node a little thickness
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-node.w / 2 + 2.6, -node.h / 2 + 3.4, node.w, node.h, 9);
      else ctx.rect(-node.w / 2 + 2.6, -node.h / 2 + 3.4, node.w, node.h);
      ctx.fillStyle = rgba(pal.text, (pal.dark ? 0.14 : 0.07) + pulse * 0.04);
      ctx.fill();

      if (pulse > 0.02) {
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-node.w / 2 - 5, -node.h / 2 - 5, node.w + 10, node.h + 10, 12);
        else ctx.rect(-node.w / 2 - 5, -node.h / 2 - 5, node.w + 10, node.h + 10);
        ctx.fillStyle = rgba(pal.accent, 0.13 * pulse);
        ctx.fill();
      }

      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-node.w / 2, -node.h / 2, node.w, node.h, 9);
      else ctx.rect(-node.w / 2, -node.h / 2, node.w, node.h);
      ctx.fillStyle = rgba(pal.elev, 0.94);
      ctx.fill();
      ctx.lineWidth = pulse > 0.15 ? 1.5 : 1.1;
      ctx.strokeStyle = pulse > 0.15 ? rgba(pal.accent, 0.75) : rgba(pal.line, 1);
      ctx.stroke();

      // a lit top edge and a shaded bottom edge, so the face reads as a slab
      ctx.beginPath();
      ctx.moveTo(-node.w / 2 + 3, -node.h / 2 + 0.6);
      ctx.lineTo(node.w / 2 - 3, -node.h / 2 + 0.6);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.elev, pal.dark ? 0.28 : 0.9);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(-node.w / 2 + 8, -node.h / 2 + 8, 1.9, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.accent, 0.9);
      ctx.fill();

      ctx.textAlign = "center";
      var narrow = node.w < 70;
      ctx.font = (narrow ? '600 7.5px ' : '600 8.5px ') + 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = rgba(pal.text, 0.92);
      ctx.fillText(node.name, 0, narrow ? 3 : 2);
      if (!narrow) {
        ctx.font = '500 6.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = rgba(pal.text3, 0.9);
        ctx.fillText(node.sub, 0, 12);
      }
      ctx.restore();
    }

    // packets on top
    var startX = nodes[0].x + nodes[0].w;
    var endX = nodes[nodes.length - 1].x;
    for (i = 0; i < this.packets.length; i += 1) {
      var packet = this.packets[i];
      if (packet.p < 0) continue;
      var px = startX + (endX - startX) * Math.min(1, packet.p);
      var py = nodes[0].y + nodes[0].h / 2;
      var alpha = packet.p > 0.94 ? Math.max(0, (1 - packet.p) / 0.06) : 1;

      var trail = ctx.createRadialGradient(px, py, 0, px, py, 9);
      trail.addColorStop(0, rgba(pal.accent, 0.55 * alpha));
      trail.addColorStop(1, rgba(pal.accent, 0));
      ctx.beginPath();
      ctx.fillStyle = trail;
      ctx.fillRect(px - 9, py - 9, 18, 18);

      ctx.beginPath();
      ctx.arc(px, py, packet.hot ? 2.9 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.accent, 0.95 * alpha);
      ctx.fill();
    }

    if (this.burstUntil && t > this.burstUntil) {
      this.burstUntil = 0;
      if (this.modeEl) {
        this.modeEl.textContent = "LIVE";
        this.modeEl.classList.remove("is-hot");
      }
    }
  };

  /* -------------------------------------------------- 03 archive panel --- */

  function initArchive() {
    var card = document.querySelector(".bento-card--archive");
    if (!card) return;

    var postEl = document.getElementById("archive-posts");
    var tagEl = document.getElementById("archive-tags");
    var fileEl = document.getElementById("archive-files");
    var tagRow = document.getElementById("archive-tagrow");

    card.addEventListener("pointermove", function (e) {
      var rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      card.style.setProperty("--mx", ((e.clientX - rect.left) / rect.width - 0.5).toFixed(3));
      card.style.setProperty("--my", ((e.clientY - rect.top) / rect.height - 0.5).toFixed(3));
    });
    card.addEventListener("pointerleave", function () {
      card.style.removeProperty("--mx");
      card.style.removeProperty("--my");
    });

    fetch("posts/posts.json", { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("posts.json " + res.status);
        return res.json();
      })
      .then(function (data) {
        var list = Array.isArray(data) ? data : data && Array.isArray(data.posts) ? data.posts : [];
        var posts = list.filter(function (post) {
          return post && post.slug && post.title;
        });
        var tags = [];
        var files = 0;
        posts.forEach(function (post) {
          if (Array.isArray(post.files)) files += post.files.length;
          if (!Array.isArray(post.tags)) return;
          post.tags.forEach(function (tag) {
            if (typeof tag !== "string") return;
            var name = tag.trim();
            if (name && tags.indexOf(name) === -1) tags.push(name);
          });
        });

        if (postEl) postEl.textContent = String(posts.length);
        if (tagEl) tagEl.textContent = String(tags.length);
        if (fileEl) fileEl.textContent = String(files);

        if (tagRow) {
          tagRow.textContent = "";
          tags.slice(0, 3).forEach(function (name) {
            var chip = document.createElement("span");
            chip.className = "bento-tag";
            chip.textContent = "#" + name;
            tagRow.appendChild(chip);
          });
        }
      })
      .catch(function () {
        /* keep the static counts already in the markup */
      });
  }

  /* -------------------------------------------------------------- boot --- */

  function boot() {
    var pipeline = document.getElementById("bento-pipeline");
    if (pipeline) scenes.push(new PipelineScene(pipeline));

    initArchive();

    if (window.MutationObserver) {
      new MutationObserver(function () {
        scenes.forEach(function (scene) {
          scene.pal = palette(scene.canvas);
        });
        paintOnce();
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }

    var resizeTimer = 0;
    window.addEventListener("resize", function () {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(function () {
        scenes.forEach(function (scene) {
          scene.measure();
        });
        paintOnce();
      }, 140);
    });

    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        scenes.forEach(function (scene) {
          scene.measure();
        });
        paintOnce();
      }).observe(section);
    }

    if (!("IntersectionObserver" in window)) {
      visible = true;
      start();
    } else {
      new IntersectionObserver(
        function (entries) {
          visible = entries[0].isIntersecting;
          if (visible) start();
          else stop();
        },
        { rootMargin: "120px" }
      ).observe(section);
    }

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop();
      else if (visible) start();
    });

    if (reduceMotion) {
      // a single still frame, drawn after the fonts and layout settle
      window.setTimeout(paintOnce, 60);
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(paintOnce).catch(function () {});
      }
    }

    section.setAttribute("data-bento", "ready");

    // Three.js가 붙었는데 그리는 데 실패한 경우까지: 8초 안에 ready가 아니면 도면으로 대체
    window.setTimeout(function () {
      if (document.documentElement.getAttribute("data-bento3d") !== "ready") {
        document.documentElement.setAttribute("data-bento3d", "fallback");
      }
    }, 8000);
  }

  try {
    boot();
  } catch (err) {
    section.setAttribute("data-bento", "error");
    if (window.console && window.console.error) window.console.error(err);
  }
})();
