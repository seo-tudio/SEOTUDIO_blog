/* ==========================================================================
   SEOTUDIO — home bento showcase
   Four panels, each with its own motion:
     01 enclosure — an isometric wireframe shell with seal line and callouts
     02 gripper   — a two-finger linkage driven by a lead screw
     03 archive   — live counts and tags read from posts.json
     04 pipeline  — sensor → filter → model → judge packet flow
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

  /* ------------------------------------------------- 01 enclosure scene --- */

  var BOX = { hw: 0.9, hh: 0.31, hd: 0.6 }; // 96 × 34 × 64 mm, to scale
  var VERTS = [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]
  ];
  var FACES = [
    { v: [4, 5, 6, 7], n: [0, 0, 1], tone: 0.09 },
    { v: [1, 0, 3, 2], n: [0, 0, -1], tone: 0.03 },
    { v: [0, 4, 7, 3], n: [-1, 0, 0], tone: 0.12 },
    { v: [5, 1, 2, 6], n: [1, 0, 0], tone: 0.1 },
    { v: [3, 7, 6, 2], n: [0, 1, 0], tone: 0.2 },
    { v: [0, 1, 5, 4], n: [0, -1, 0], tone: 0.04 }
  ];
  // vertex, vertex, neighbouring face, neighbouring face
  var EDGES = [
    [4, 5, 0, 5], [5, 6, 0, 3], [6, 7, 0, 4], [7, 4, 0, 2],
    [1, 0, 1, 5], [0, 3, 1, 2], [3, 2, 1, 4], [2, 1, 1, 3],
    [0, 4, 2, 5], [3, 7, 2, 4], [1, 5, 3, 5], [2, 6, 3, 4]
  ];

  function EnclosureScene(canvas) {
    Surface.call(this, canvas);
    this.yaw = -0.58;
    this.pitch = 0.33;
    this.born = window.performance.now();
    this.drops = [];
    for (var i = 0; i < 9; i += 1) {
      this.drops.push({
        x: 0.1 + Math.random() * 0.8,
        y: Math.random(),
        r: 0.8 + Math.random() * 1.8,
        v: 0.014 + Math.random() * 0.026,
        sway: Math.random() * Math.PI * 2
      });
    }
    this.trackPointer(function () {
      if (reduceMotion) paintOnce();
    });
  }
  EnclosureScene.prototype = Object.create(Surface.prototype);

  EnclosureScene.prototype.draw = function (t, dt) {
    if (!this.w || !this.h) return;
    var ctx = this.ctx;
    var pal = this.pal;
    var w = this.w;
    var h = this.h;
    var time = (t - this.born) / 1000;
    var compact = w < 350;

    this.clear();

    // idle breathing, replaced by the pointer while it is over the card
    var targetYaw = -0.62 + Math.sin(time * 0.32) * 0.52;
    var targetPitch = 0.36 + Math.sin(time * 0.26) * 0.06;
    if (this.pointer) {
      targetYaw = (this.pointer.x - 0.5) * 1.2 - 0.18;
      targetPitch = 0.12 + (0.5 - Math.min(this.pointer.y, 0.66)) * 0.62;
    }
    var ease = reduceMotion ? 1 : 1 - Math.exp(-Math.max(dt, 1) / 130);
    this.yaw += (targetYaw - this.yaw) * ease;
    this.pitch += (targetPitch - this.pitch) * ease;

    var cx = w * 0.5;
    var cy = h * (compact ? 0.34 : 0.37);
    var unit = Math.min(w * 0.34, h * 0.235);
    var cosY = Math.cos(this.yaw);
    var sinY = Math.sin(this.yaw);
    var cosX = Math.cos(this.pitch);
    var sinX = Math.sin(this.pitch);
    var cam = 3.2;

    function project(x, y, z) {
      var rx = x * cosY + z * sinY;
      var rz = -x * sinY + z * cosY;
      var ry = y * cosX - rz * sinX;
      var rzz = y * sinX + rz * cosX;
      var s = cam / (cam - rzz);
      return { x: cx + rx * unit * s, y: cy - ry * unit * s, z: rzz };
    }

    function normal(n) {
      var rx = n[0] * cosY + n[2] * sinY;
      var rz = -n[0] * sinY + n[2] * cosY;
      var ry = n[1] * cosX - rz * sinX;
      var rzz = n[1] * sinX + rz * cosX;
      return [rx, ry, rzz];
    }

    var pts = [];
    for (var i = 0; i < 8; i += 1) {
      pts.push(project(VERTS[i][0] * BOX.hw, VERTS[i][1] * BOX.hh, VERTS[i][2] * BOX.hd));
    }

    var faceOn = [];
    for (var f = 0; f < FACES.length; f += 1) {
      faceOn[f] = normal(FACES[f].n)[2] > 0.001;
    }

    // soft light behind the frame
    var glow = ctx.createRadialGradient(cx, cy - unit * 0.1, unit * 0.2, cx, cy - unit * 0.1, unit * 2.5);
    glow.addColorStop(0, rgba(pal.accent, pal.dark ? 0.12 : 0.08));
    glow.addColorStop(1, rgba(pal.accent, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // shadow on the floor
    ctx.save();
    ctx.filter = "blur(7px)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + unit * 0.74, unit * 1.0, unit * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = rgba(pal.text, pal.dark ? 0.22 : 0.08);
    ctx.fill();
    ctx.restore();

    // faces, far to near
    var order = [];
    for (f = 0; f < FACES.length; f += 1) {
      var depth = 0;
      for (var k = 0; k < 4; k += 1) depth += pts[FACES[f].v[k]].z;
      order.push({ f: f, z: depth / 4 });
    }
    order.sort(function (a, b) {
      return a.z - b.z;
    });

    for (i = 0; i < order.length; i += 1) {
      var face = FACES[order[i].f];
      var shown = faceOn[order[i].f];
      ctx.beginPath();
      for (k = 0; k < 4; k += 1) {
        var p = pts[face.v[k]];
        if (k === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fillStyle = rgba(pal.accent, face.tone * (shown ? 1 : 0.4) * (pal.dark ? 1.2 : 1));
      ctx.fill();
    }

    // edges — solid where a face is visible, dashed behind
    for (i = 0; i < EDGES.length; i += 1) {
      var edge = EDGES[i];
      var a = pts[edge[0]];
      var b = pts[edge[1]];
      var front = faceOn[edge[2]] || faceOn[edge[3]];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (front) {
        ctx.setLineDash([]);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = rgba(pal.accent, pal.dark ? 0.8 : 0.66);
      } else {
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = rgba(pal.text3, 0.34);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // O-ring groove: a dashed seam on the visible side walls
    var sealY = BOX.hh * 0.62;
    var ss = 0.965;
    var w6 = BOX.hw * ss;
    var d6 = BOX.hd * ss;
    var seam = [
      { face: 0, a: [-w6, sealY, d6], b: [w6, sealY, d6] },
      { face: 3, a: [w6, sealY, d6], b: [w6, sealY, -d6] },
      { face: 1, a: [w6, sealY, -d6], b: [-w6, sealY, -d6] },
      { face: 2, a: [-w6, sealY, -d6], b: [-w6, sealY, d6] }
    ];
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = reduceMotion ? 0 : -time * 11;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = rgba(pal.accent, 0.95);
    ctx.shadowColor = rgba(pal.accent, 0.45);
    ctx.shadowBlur = 7;
    for (i = 0; i < seam.length; i += 1) {
      if (!faceOn[seam[i].face]) continue;
      var s0 = project(seam[i].a[0], seam[i].a[1], seam[i].a[2]);
      var s1 = project(seam[i].b[0], seam[i].b[1], seam[i].b[2]);
      ctx.beginPath();
      ctx.moveTo(s0.x, s0.y);
      ctx.lineTo(s1.x, s1.y);
      ctx.stroke();
    }
    ctx.restore();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    // 8 M3 screws around the lid edge
    var screws = [
      [-0.6, -0.8], [0, -0.83], [0.6, -0.8],
      [-0.6, 0.8], [0, 0.83], [0.6, 0.8],
      [-0.84, 0], [0.84, 0]
    ];
    for (i = 0; i < screws.length; i += 1) {
      var sc = project(screws[i][0] * BOX.hw, BOX.hh, screws[i][1] * BOX.hd);
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, 2.1, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.elev, 0.92);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.text3, 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sc.x - 1, sc.y);
      ctx.lineTo(sc.x + 1, sc.y);
      ctx.strokeStyle = rgba(pal.text3, 0.5);
      ctx.stroke();
    }

    // dimension callouts, placed on the edges facing the viewer
    ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = rgba(pal.text3, 0.95);
    ctx.strokeStyle = rgba(pal.text3, 0.4);
    ctx.lineWidth = 1;

    function drawDim(ia, ib, label, offset) {
      var pa = pts[ia];
      var pb = pts[ib];
      var dx = pb.x - pa.x;
      var dy = pb.y - pa.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 8) return;
      var nx = -dy / len;
      var ny = dx / len;
      var mx = (pa.x + pb.x) / 2 - cx;
      var my = (pa.y + pb.y) / 2 - cy;
      if (nx * mx + ny * my < 0) {
        nx = -nx;
        ny = -ny;
      }
      var ax = pa.x + nx * offset;
      var ay = pa.y + ny * offset;
      var bx = pb.x + nx * offset;
      var by = pb.y + ny * offset;

      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(pa.x + nx * 3, pa.y + ny * 3);
      ctx.lineTo(ax, ay);
      ctx.moveTo(pb.x + nx * 3, pb.y + ny * 3);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      var tx = (bx - ax) / len;
      var ty = (by - ay) / len;
      ctx.beginPath();
      ctx.moveTo(ax - (tx + nx) * 2.4, ay - (ty + ny) * 2.4);
      ctx.lineTo(ax + (tx + nx) * 2.4, ay + (ty + ny) * 2.4);
      ctx.moveTo(bx - (tx + nx) * 2.4, by - (ty + ny) * 2.4);
      ctx.lineTo(bx + (tx + nx) * 2.4, by + (ty + ny) * 2.4);
      ctx.stroke();

      var angle = Math.atan2(by - ay, bx - ax);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      ctx.save();
      ctx.translate((ax + bx) / 2, (ay + by) / 2);
      ctx.rotate(angle);
      ctx.textAlign = "center";
      ctx.fillText(label, 0, -5);
      ctx.restore();
    }

    function nearer(pairA, pairB) {
      var za = (pts[pairA[0]].z + pts[pairA[1]].z) / 2;
      var zb = (pts[pairB[0]].z + pts[pairB[1]].z) / 2;
      return za >= zb ? pairA : pairB;
    }

    var widthEdge = nearer([4, 5], [1, 0]);
    drawDim(widthEdge[0], widthEdge[1], "96.0", compact ? 15 : 19);

    var heightEdges = [[4, 7], [5, 6], [1, 2], [0, 3]];
    var tallest = null;
    for (i = 0; i < heightEdges.length; i += 1) {
      var e0 = pts[heightEdges[i][0]];
      var e1 = pts[heightEdges[i][1]];
      var l = Math.sqrt((e0.x - e1.x) * (e0.x - e1.x) + (e0.y - e1.y) * (e0.y - e1.y));
      if (!tallest || l > tallest.l) tallest = { e: heightEdges[i], l: l };
    }
    drawDim(tallest.e[0], tallest.e[1], "34.0", compact ? 13 : 17);

    // droplets, a hint of the immersion test
    for (i = 0; i < this.drops.length; i += 1) {
      var drop = this.drops[i];
      var dy = 1 - (((drop.y + time * drop.v * 0.6) % 1) + 1) % 1;
      var dx = drop.x * w + Math.sin(time * 0.55 + drop.sway) * 7;
      var py = cy + unit * 0.2 - dy * unit * 1.5;
      if (py < 6) continue;
      ctx.beginPath();
      ctx.arc(dx, py, drop.r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.accent, 0.16);
      ctx.fill();
    }
  };

  /* --------------------------------------------------- 02 gripper scene --- */

  function GripperScene(canvas) {
    Surface.call(this, canvas);
    this.open = 1;
    this.force = 0;
    this.mode = "auto";
    this.holdUntil = -1;
    this.born = window.performance.now();
    this.stage = document.getElementById("gripper-stage");
    this.stateEl = document.getElementById("gripper-state");
    this.readoutEl = document.getElementById("grip-readout");
    this.lastReadout = "";

    var self = this;
    this.trackPointer(function (p) {
      if (p) {
        if (self.holdUntil < 0) self.mode = "manual";
      } else if (self.holdUntil < 0) {
        self.mode = "auto";
      }
      self.paintState();
      if (reduceMotion) paintOnce();
    });

    if (this.stage) {
      this.stage.addEventListener("click", function () {
        self.holdUntil = window.performance.now() + 2600;
        self.mode = "grip";
        self.paintState();
        if (reduceMotion) {
          self.open = 0.02;
          self.force = 12.6;
          paintOnce();
        }
      });
    }
  }
  GripperScene.prototype = Object.create(Surface.prototype);

  GripperScene.prototype.autoOpen = function (time) {
    var p = (time % 7.4) / 7.4;
    if (p < 0.14) return 1 - smoothstep(p / 0.14);
    if (p < 0.48) return 0;
    if (p < 0.64) return smoothstep((p - 0.48) / 0.16);
    return 1;
  };

  GripperScene.prototype.paintState = function () {
    if (!this.stateEl) return;
    var label = this.mode === "grip" ? "GRIP" : this.mode === "manual" ? "MANUAL" : "AUTO";
    if (this.stateEl.textContent !== label) this.stateEl.textContent = label;
    this.stateEl.classList.toggle("is-hot", this.mode === "grip");
  };

  GripperScene.prototype.draw = function (t, dt) {
    if (!this.w || !this.h) return;
    var ctx = this.ctx;
    var pal = this.pal;

    if (this.holdUntil > 0 && t > this.holdUntil) {
      this.holdUntil = -1;
      this.mode = this.pointer ? "manual" : "auto";
      this.paintState();
    }

    var time = (t - this.born) / 1000;
    var target;
    if (this.holdUntil > 0) target = 0.02;
    else if (this.pointer) target = 0.03 + this.pointer.x * 0.95;
    else target = this.autoOpen(time);

    var ease = reduceMotion ? 1 : 1 - Math.exp(-Math.max(dt, 1) / 160);
    this.open += (target - this.open) * ease;

    var contact = Math.max(0, Math.min(1, (0.18 - this.open) / 0.18));
    var targetForce = 12.6 * contact * contact;
    this.force += (targetForce - this.force) * (reduceMotion ? 1 : 1 - Math.exp(-Math.max(dt, 1) / 130));

    this.clear();

    // 300 × 140 stage, letterboxed into the canvas
    var VW = 300;
    var VH = 140;
    var scale = Math.min(this.w / VW, this.h / VH);
    ctx.save();
    ctx.translate((this.w - VW * scale) / 2, (this.h - VH * scale) / 2);
    ctx.scale(scale, scale);

    var cx = 150;
    var railY = 118;
    var jawTop = 66;
    var jawBottom = 120;
    var hx = 22 + this.open * 32; // half the jaw spread
    var linkLen = 60;
    var nutY = 72 - Math.sqrt(Math.max(16, linkLen * linkLen - hx * hx));
    var lift = contact * 4;

    var line = rgba(pal.line, 0.95);

    // base plate the jaws pivot on
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - 62, railY, 124, 7, 3.5);
    else ctx.rect(cx - 62, railY, 124, 7);
    ctx.fillStyle = rgba(pal.sunken, 1);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(pal.text3, 0.35);
    ctx.stroke();

    // lead screw
    ctx.beginPath();
    ctx.moveTo(cx, 10);
    ctx.lineTo(cx, 58);
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.strokeStyle = rgba(pal.sunken, 1);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(pal.text3, 0.35);
    ctx.stroke();

    var phase = reduceMotion ? 0 : (this.open * 30) % 6;
    for (var ty = 16 + phase; ty < 58; ty += 6) {
      ctx.beginPath();
      ctx.moveTo(cx - 8, ty + 2.4);
      ctx.lineTo(cx + 8, ty);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.text3, 0.28);
      ctx.stroke();
    }

    // knob at the top of the screw
    ctx.beginPath();
    ctx.arc(cx, 8, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = rgba(pal.sunken, 1);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = line;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 3.4, 8);
    ctx.lineTo(cx + 3.4, 8);
    ctx.strokeStyle = rgba(pal.text3, 0.55);
    ctx.stroke();

    // nut
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - 17, nutY - 6, 34, 12, 3);
    else ctx.rect(cx - 17, nutY - 6, 34, 12);
    ctx.fillStyle = rgba(pal.sunken, 1);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = line;
    ctx.stroke();

    // links from the nut down to the jaw tops, above the part
    [-1, 1].forEach(function (side) {
      ctx.beginPath();
      ctx.moveTo(cx, nutY);
      ctx.lineTo(cx + side * hx, jawTop + 6);
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      ctx.strokeStyle = rgba(pal.accent, 0.8);
      ctx.stroke();
    });

    // the part being picked up, resting on a small stand
    var partTop = 76 - lift;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - 17, partTop, 34, 28, 4);
    else ctx.rect(cx - 17, partTop, 34, 28);
    ctx.fillStyle = rgba(pal.accent, pal.dark ? 0.2 : 0.14);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = rgba(pal.accent, 0.55);
    ctx.stroke();
    if (contact > 0.25) {
      ctx.beginPath();
      ctx.moveTo(cx - 9, partTop + 8);
      ctx.lineTo(cx + 9, partTop + 8);
      ctx.moveTo(cx - 9, partTop + 14);
      ctx.lineTo(cx + 5, partTop + 14);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.accent, 0.45);
      ctx.stroke();
    }

    // stand under the part
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - 25, 108, 50, 5, 2.5);
    else ctx.rect(cx - 25, 108, 50, 5);
    ctx.fillStyle = rgba(pal.sunken, 1);
    ctx.fill();

    // jaws
    [-1, 1].forEach(function (side) {
      var x = cx + side * hx;

      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x - 5, jawTop, 10, jawBottom - jawTop, 5);
      else ctx.rect(x - 5, jawTop, 10, jawBottom - jawTop);
      ctx.fillStyle = rgba(pal.sunken, 1);
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(pal.text3, 0.55);
      ctx.stroke();

      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x + side * 4 - 1.8, 78 - lift, 3.6, 22, 1.8);
      else ctx.rect(x + side * 4 - 1.8, 78 - lift, 3.6, 22);
      ctx.fillStyle = rgba(pal.accent, 0.85);
      ctx.fill();

      // link joint at the jaw top
      ctx.beginPath();
      ctx.arc(x, jawTop + 6, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.elev, 1);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = rgba(pal.accent, 0.9);
      ctx.stroke();

      // pivot on the base plate
      ctx.beginPath();
      ctx.arc(x, jawBottom - 2, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = rgba(pal.elev, 1);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = rgba(pal.text3, 0.6);
      ctx.stroke();
    });

    // force gauge
    var gx = 24;
    var gw = 252;
    var gy = 131;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(gx, gy, gw, 3, 1.5);
    else ctx.rect(gx, gy, gw, 3);
    ctx.fillStyle = rgba(pal.sunken, 1);
    ctx.fill();
    var fillW = gw * Math.min(1, this.force / 16);
    if (fillW > 2) {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(gx, gy, fillW, 3, 1.5);
      else ctx.rect(gx, gy, fillW, 3);
      ctx.fillStyle = rgba(pal.accent, 0.9);
      ctx.fill();
    }
    for (var gt = 0; gt <= 4; gt += 1) {
      var tx2 = gx + (gw * gt) / 4;
      ctx.beginPath();
      ctx.moveTo(tx2, gy + 5);
      ctx.lineTo(tx2, gy + 8);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(pal.text3, 0.35);
      ctx.stroke();
    }

    ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = rgba(pal.text3, 0.95);
    ctx.textAlign = "left";
    ctx.fillText("GRIP", gx, gy - 5);
    ctx.textAlign = "right";
    ctx.fillText(this.force.toFixed(1) + " N", gx + gw, gy - 5);

    var mm = Math.round((hx * 2 - 10) * 0.88);
    ctx.textAlign = "left";
    ctx.fillText("OPEN " + mm + " mm", gx, 14);
    if (this.pointer || this.holdUntil > 0) {
      ctx.textAlign = "right";
      ctx.fillText(this.mode === "grip" ? "GRIP" : "MANUAL", gx + gw, 14);
    }

    ctx.restore();

    var readout = "OPEN " + mm + " mm · GRIP " + this.force.toFixed(1) + " N";
    if (this.readoutEl && readout !== this.lastReadout) {
      this.readoutEl.textContent = readout;
      this.lastReadout = readout;
    }
  };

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
    var enclosure = document.getElementById("bento-enclosure");
    var gripper = document.getElementById("bento-gripper");
    var pipeline = document.getElementById("bento-pipeline");

    if (enclosure) scenes.push(new EnclosureScene(enclosure));
    if (gripper) scenes.push(new GripperScene(gripper));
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
  }

  try {
    boot();
  } catch (err) {
    section.setAttribute("data-bento", "error");
    if (window.console && window.console.error) window.console.error(err);
  }
})();
