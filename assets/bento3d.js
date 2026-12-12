/* ==========================================================================
   SEOTUDIO — home bento showcase, the two 3D panels (Three.js / WebGL)
   --------------------------------------------------------------------------
   01 enclosure  IPX7 housing, 96 × 64 × 34 mm
                 translucent PETG shell + lid, O-ring seam on the split line,
                 8 × M3 heads, USB-C plug, gauge window, and the boards inside.
   02 gripper    asymmetric scissor-lift hybrid gripper
                 four X links driven by a pulley wire lift the upper jaw down to
                 a 3 mm paper gap; two 13° side pads carry the 5 kg head.
                 The two loads take turns, so one small stage shows both.

   Drag to turn (pointer + touch), press to work the gripper once. Both panels
   share one frame loop, stop off-screen and in a hidden tab, and paint a
   single still frame when the reader asks for reduced motion.
   Loaded as an ES module: if it never runs, index.html falls back to the
   drawn schematic in the markup.
   ========================================================================== */

import * as THREE from "./vendor/three.module.min.js";

const section = document.getElementById("bento");
const REDUCE = window.matchMedia("(prefers-reduced-motion: reduce)");

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
const smooth = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (dt, k) => 1 - Math.exp(-Math.max(dt, 0.5) / k);

/* --------------------------------------------------------------- palette --- */

let paletteCache = { key: "", value: null };

function readPalette() {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const varOf = (name) => cs.getPropertyValue(name).trim();
  const key = [varOf("--bg-elev"), varOf("--text"), varOf("--accent"), root.getAttribute("data-theme")].join("|");
  if (paletteCache.key === key) return paletteCache.value;

  const color = (name, fallback) => {
    const raw = (varOf(name) || fallback)
      .replace(/^rgba\(/i, "rgb(")
      .replace(/,\s*[\d.]+\s*\)$/, ")");
    return new THREE.Color().setStyle(raw);
  };
  const value = {
    accent: color("--accent", "#27ae60"),
    text: color("--text", "#16181b"),
    text2: color("--text-2", "#4e5359"),
    text3: color("--text-3", "#656c73"),
    elev: color("--bg-elev", "#ffffff"),
    sunken: color("--bg-sunken", "#f2f2ee"),
    line: color("--line-strong", "rgba(18,20,23,0.16)"),
    dark: root.getAttribute("data-theme") === "dark"
  };
  paletteCache = { key, value };
  return value;
}

/* -------------------------------------------------------------- geometry --- */

/** Rounded rectangle in the XZ plane, drawn as an XY shape for extrusion. */
function planShape(w, d, r) {
  const hw = w / 2;
  const hd = d / 2;
  const rad = Math.min(r, hw, hd);
  const s = new THREE.Shape();
  s.moveTo(-hw + rad, -hd);
  s.lineTo(hw - rad, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + rad);
  s.lineTo(hw, hd - rad);
  s.quadraticCurveTo(hw, hd, hw - rad, hd);
  s.lineTo(-hw + rad, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - rad);
  s.lineTo(-hw, -hd + rad);
  s.quadraticCurveTo(-hw, -hd, -hw + rad, -hd);
  return s;
}

/** Extrudes a plan shape upward: the solid stands on y = 0, height h. */
function extrudeUp(shape, height) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 10
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function edgesOf(geo, material, threshold = 22) {
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(geo, threshold), material);
  return line;
}

/** Closed loop of points around a rounded rectangle, for the O-ring. */
function ringPoints(w, d, r, y, perCorner = 7) {
  const hw = w / 2 - r;
  const hd = d / 2 - r;
  const pts = [];
  const corners = [
    [hw, hd, 0],
    [-hw, hd, Math.PI / 2],
    [-hw, -hd, Math.PI],
    [hw, -hd, Math.PI * 1.5]
  ];
  for (const [cx, cz, start] of corners) {
    for (let i = 0; i <= perCorner; i += 1) {
      const a = start + (i / perCorner) * (Math.PI / 2);
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r));
    }
  }
  return pts;
}

/** Helix along +Y, used for the return spring. */
function helixGeometry(radius, height, turns, tube, y0 = 0) {
  const pts = [];
  const steps = Math.round(turns * 22);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, y0 + t * height, Math.sin(a) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, steps, tube, 5, false);
}

/** Text sprite: white glyphs tinted by material colour, so a theme flip is one line. */
function textSprite(text, size = 5.4) {
  const px = 72;
  const canvas = document.createElement("canvas");
  const measure = canvas.getContext("2d");
  const font = `500 ${px}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  measure.font = font;
  const width = Math.ceil(measure.measureText(text).width) + 10;
  canvas.width = width;
  canvas.height = Math.round(px * 1.5);
  const ctx = canvas.getContext("2d");
  ctx.font = font;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set((size * canvas.width) / canvas.height, size, 1);
  return sprite;
}

/** Blueprint grid on the floor: fills the empty part of the card with depth. */
function floorGrid(size, cells, opacity) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1;
  const step = 256 / cells;
  for (let i = 0; i <= cells; i += 1) {
    const p = Math.round(i * step) + 0.5;
    ctx.globalAlpha = i % 4 === 0 ? 0.55 : 0.22;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "destination-in";
  const fade = ctx.createRadialGradient(128, 128, 20, 128, 128, 126);
  fade.addColorStop(0, "rgba(255,255,255,0.8)");
  fade.addColorStop(0.55, "rgba(255,255,255,0.32)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 256, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** A soft contact shadow, cheaper and calmer than a shadow map. */
function contactShadow(w, d, opacity) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

/** Studio-ish environment from a tiny gradient: plastic and metal need something to reflect. */
function buildEnvironment(renderer, pal) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  if (pal.dark) {
    grad.addColorStop(0, "#66757c");
    grad.addColorStop(0.46, "#232a2d");
    grad.addColorStop(0.54, "#0c0f10");
    grad.addColorStop(1, "#05070a");
  } else {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.46, "#eaeeec");
    grad.addColorStop(0.54, "#ccd3ce");
    grad.addColorStop(1, "#b2bab4");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);

  const key = ctx.createRadialGradient(38, 12, 2, 38, 12, 48);
  key.addColorStop(0, pal.dark ? "rgba(255,255,255,0.5)" : "rgba(255,255,255,0.95)");
  key.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, 128, 64);

  const bounce = ctx.createRadialGradient(98, 52, 2, 98, 52, 42);
  bounce.addColorStop(0, pal.dark ? "rgba(74,222,128,0.42)" : "rgba(39,174,96,0.38)");
  bounce.addColorStop(1, "rgba(39,174,96,0)");
  ctx.fillStyle = bounce;
  ctx.fillRect(0, 0, 128, 64);

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromEquirectangular(texture);
  texture.dispose();
  pmrem.dispose();
  return target.texture;
}

/* ------------------------------------------------------------------ panel --- */

class Panel {
  constructor(canvas, options) {
    const opts = options || {};
    this.canvas = canvas;
    this.visible = true;
    this.w = 0;
    this.h = 0;
    this.focus = opts.focus === undefined ? 1 : opts.focus;
    this.pad = opts.pad === undefined ? 1.04 : opts.pad;
    this.band = opts.band || null;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "low-power"
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping || THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setClearAlpha(0);
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(opts.fov || 30, 1, 1, 6000);
    this.view = new THREE.Vector3(0.5, 0.24, 0.84).normalize();

    this.ambient = new THREE.AmbientLight(0xffffff, 0.6);
    this.key = new THREE.DirectionalLight(0xffffff, 2.5);
    this.key.position.set(120, 210, 150);
    this.rim = new THREE.DirectionalLight(0xffffff, 1.1);
    this.rim.position.set(-180, 90, -140);
    this.scene.add(this.ambient, this.key, this.rim);

    this.model = new THREE.Group();
    this.scene.add(this.model);
    this.bounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    this.center = new THREE.Vector3();
  }

  attachEnvironment() {
    const pal = readPalette();
    if (this.env) this.env.dispose();
    this.env = buildEnvironment(this.renderer, pal);
    this.scene.environment = this.env;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 2 || h < 2) return false;
    if (w === this.w && h === this.h) return false;
    this.w = w;
    this.h = h;

    // 카드 안에서 글자가 시작하는 높이까지를 무대(모델이 설 자리)로 쓴다
    if (this.band) {
      const card = this.canvas.closest(".bento-card");
      if (card) {
        const cardBox = card.getBoundingClientRect();
        const bandBox = this.band.getBoundingClientRect();
        if (cardBox.height > 80) {
          this.focus = clamp((bandBox.top - cardBox.top - 10) / cardBox.height, 0.34, 0.8);
        }
      }
    }
    if (this.env) {
      this.env.dispose();
      this.env = null;
    }
    this.attachEnvironment();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fit();
    return true;
  }

  /** Distance that keeps the bounding box inside the band the layout gives it. */
  fit() {
    if (!this.w || !this.h) return;
    const box = this.bounds;
    this.center.copy(box.getCenter(new THREE.Vector3()));
    const corners = [];
    for (let i = 0; i < 8; i += 1) {
      corners.push(
        new THREE.Vector3(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z
        )
      );
    }
    const vHalf = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    let dist = radius / Math.tan(vHalf) + radius;

    const probe = new THREE.Vector3();
    const camera = this.camera;
    for (let pass = 0; pass < 8; pass += 1) {
      this.placeCamera(dist, 0);
      camera.updateMatrixWorld();
      let ex = 0;
      let ey = 0;
      for (const corner of corners) {
        probe.copy(corner).project(camera);
        ex = Math.max(ex, Math.abs(probe.x));
        ey = Math.max(ey, Math.abs(probe.y));
      }
      const wantX = 0.9;
      const wantY = 0.9 * clamp(this.focus, 0.25, 1);
      const k = clamp(Math.max(ex / wantX, ey / wantY), 0.55, 1.8);
      if (Math.abs(k - 1) < 0.004) break;
      dist *= k;
    }
    this.dist = dist * this.pad;
    this.placeCamera(this.dist, -this.shiftWorld(this.dist));
  }

  shiftWorld(dist) {
    const vHalf = THREE.MathUtils.degToRad(this.camera.fov / 2);
    return Math.tan(vHalf) * dist * (1 - clamp(this.focus, 0.2, 1)) * 0.92;
  }

  placeCamera(dist, lookY) {
    const c = this.center;
    this.camera.position.set(c.x, c.y, c.z).addScaledVector(this.view, dist);
    this.camera.lookAt(c.x, c.y + lookY, c.z);
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.env) this.env.dispose();
    this.renderer.dispose();
  }
}

/* -------------------------------------------------------- 01 enclosure --- */

const ENCLOSURE = {
  w: 96,
  d: 64,
  h: 34,
  bodyH: 21,
  radius: 9
};

class EnclosurePanel extends Panel {
  constructor(canvas) {
    super(canvas, {
      fov: 30,
      focus: 0.64,
      pad: 0.86,
      band: document.querySelector(".bento-card--enclosure .bento-card-body")
    });
    this.host = canvas.closest(".bento-card") || canvas.parentNode;
    this.yaw = -0.42;
    this.pitch = 0.08;
    this.aimYaw = this.yaw;
    this.aimPitch = this.pitch;
    this.dragging = false;
    this.lastTouch = -1e9;
    this.build();
    this.applyTheme();
    this.bindPointer();
  }

  build() {
    const M = ENCLOSURE;
    const g = this.model;
    this.parts = { edges: [], labels: [] };

    /* ---------- materials */
    this.mats = {
      shell: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.34, metalness: 0.08, roughness: 0.4, depthWrite: false }),
      lid: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.9, metalness: 0.1, roughness: 0.42, depthWrite: false }),
      edge: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.5 }),
      dim: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.42 }),
      metal: new THREE.MeshStandardMaterial({ metalness: 0.72, roughness: 0.34 }),
      dark: new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.55 }),
      board: new THREE.MeshStandardMaterial({ metalness: 0.12, roughness: 0.72 }),
      seal: new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.62 }),
      glow: new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.5 }),
      shadow: null
    };

    /* ---------- body + lid */
    const plan = planShape(M.w, M.d, M.radius);
    const bodyGeo = extrudeUp(plan, M.bodyH);
    const body = new THREE.Mesh(bodyGeo, this.mats.shell);
    body.renderOrder = 6;
    g.add(body);
    g.add(edgesOf(bodyGeo, this.mats.edge));

    const lidGeo = extrudeUp(planShape(M.w, M.d, M.radius), M.h - M.bodyH);
    const lid = new THREE.Mesh(lidGeo, this.mats.lid);
    lid.position.y = M.bodyH;
    lid.renderOrder = 7;
    g.add(lid);
    const lidEdges = edgesOf(lidGeo, this.mats.edge);
    lidEdges.position.y = M.bodyH;
    g.add(lidEdges);

    /* ---------- O-ring on the split line (74 × 42 centreline, CS 2.0) */
    const ringCurve = new THREE.CatmullRomCurve3(ringPoints(78, 46, 8, M.bodyH + 0.4), true, "catmullrom", 0.05);
    const ringGeo = new THREE.TubeGeometry(ringCurve, 200, 0.9, 7, true);
    this.oring = new THREE.Mesh(ringGeo, this.mats.seal);
    this.oring.renderOrder = 8;
    g.add(this.oring);

    /* ---------- what sits inside: battery, board, modules */
    const battery = new THREE.Mesh(new THREE.BoxGeometry(46, 8, 32), this.mats.dark);
    battery.position.set(0, 1.5 + 4, 0);
    g.add(battery);

    const boardGeo = new THREE.BoxGeometry(70, 1.6, 38);
    const board = new THREE.Mesh(boardGeo, this.mats.board);
    board.position.set(0, 10.5, 0);
    g.add(board);
    const boardEdges = edgesOf(boardGeo, this.mats.edge, 30);
    boardEdges.position.set(0, 10.5, 0);
    g.add(boardEdges);

    const modules = [
      { w: 16, h: 3.2, d: 12, x: -20, z: -7 },
      { w: 20, h: 2.8, d: 14, x: 14, z: -6 },
      { w: 6, h: 1.6, d: 6, x: 6, z: 7 },
      { w: 8, h: 4.2, d: 6, x: 28, z: 8 }
    ];
    for (const m of modules) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h, m.d), this.mats.metal);
      box.position.set(m.x, 11.3 + m.h / 2, m.z);
      g.add(box);
    }

    /* ---------- 8 × M3 around the lid edge */
    const screws = [
      [-40, -25], [0, -27], [40, -25],
      [-43, 0], [43, 0],
      [-40, 25], [0, 27], [40, 25]
    ];
    const headGeo = new THREE.CylinderGeometry(2.9, 2.9, 2, 18);
    const slotGeo = new THREE.BoxGeometry(3.2, 0.5, 0.9);
    for (const [x, z] of screws) {
      const head = new THREE.Mesh(headGeo, this.mats.metal);
      head.position.set(x, M.h + 1, z);
      g.add(head);
      const slot = new THREE.Mesh(slotGeo, this.mats.dark);
      slot.position.set(x, M.h + 1.95, z);
      slot.rotation.y = 0.4;
      g.add(slot);
    }

    /* ---------- ports on the front wall */
    const usbc = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.6, 3), this.mats.dark);
    usbc.position.set(26, 12.4, M.d / 2 - 0.6);
    g.add(usbc);

    const plug = new THREE.Mesh(new THREE.BoxGeometry(10.6, 4.4, 1.2), this.mats.dark);
    plug.position.set(26, 12.4, M.d / 2 + 0.4);
    g.add(plug);
    this.parts.plug = plug;

    const gaugeBack = new THREE.Mesh(new THREE.BoxGeometry(13, 6, 1), this.mats.dark);
    gaugeBack.position.set(-26, 14.5, M.d / 2 - 0.4);
    g.add(gaugeBack);

    const gauge = new THREE.Mesh(new THREE.BoxGeometry(9, 3.4, 0.6), this.mats.glow);
    gauge.position.set(-26, 14.5, M.d / 2 + 0.15);
    g.add(gauge);
    this.parts.gauge = gauge;

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 3.2, 20), this.mats.dark);
    antenna.position.set(-30, M.h + 0.6, -16);
    g.add(antenna);

    /* ---------- dimension callouts */
    const dim = [];
    const tick = (p, n) => {
      dim.push(p.x - n.x * 2.2, p.y - n.y * 2.2, p.z - n.z * 2.2, p.x + n.x * 2.2, p.y + n.y * 2.2, p.z + n.z * 2.2);
    };
    const extension = (from, to) => dim.push(from.x, from.y, from.z, to.x, to.y, to.z);

    const addDim = (a, b, normal, label, labelOffset) => {
      const na = a.clone().add(normal);
      const nb = b.clone().add(normal);
      extension(a, na);
      extension(b, nb);
      dim.push(na.x, na.y, na.z, nb.x, nb.y, nb.z);
      tick(na, normal.clone().normalize());
      tick(nb, normal.clone().normalize());
      const sprite = textSprite(label, 4.9);
      sprite.position.copy(na.clone().add(nb).multiplyScalar(0.5)).add(labelOffset);
      sprite.material.color.copy(readPalette().text3);
      this.parts.labels.push(sprite);
      g.add(sprite);
    };

    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const BACK = -M.d / 2;
    addDim(V(-M.w / 2, -1.5, M.d / 2), V(M.w / 2, -1.5, M.d / 2), V(0, 0, 11), "96.0", V(0, -5.6, 0));
    addDim(V(M.w / 2, 0, BACK), V(M.w / 2, M.h, BACK), V(10, 0, 0), "34.0", V(2.5, 0, 0));
    addDim(V(M.w / 2, -6, BACK), V(M.w / 2, -6, M.d / 2), V(15, 0, 0), "64.0", V(0, -5, 0));

    const dimGeo = new THREE.BufferGeometry();
    dimGeo.setAttribute("position", new THREE.Float32BufferAttribute(dim, 3));
    this.dimLines = new THREE.LineSegments(dimGeo, this.mats.dim);
    g.add(this.dimLines);

    /* ---------- floor: a drawing grid, then the contact shadow */
    this.grid = floorGrid(440, 10, 0.5);
    this.grid.position.y = -1.6;
    g.add(this.grid);

    this.shadow = contactShadow(190, 150, 0.5);
    this.shadow.position.y = -0.9;
    g.add(this.shadow);

    /* ---------- bounds for the camera fit: the part plus its callouts */
    this.bounds.set(
      new THREE.Vector3(-50, -14, -36),
      new THREE.Vector3(68, 40, 46)
    );
  }

  applyTheme() {
    const pal = readPalette();
    const flip = pal.dark;
    const tone = (dark, light) => new THREE.Color(flip ? dark : light);
    const mat = this.mats;

    // frosted PETG: darker than the page in light mode, glassy in dark
    mat.shell.color.copy(tone(0x8ea1a6, 0xc9d4cb));
    mat.shell.opacity = flip ? 0.36 : 0.52;
    mat.lid.color.copy(tone(0x74888f, 0xd7e1d7));
    mat.lid.opacity = flip ? 0.6 : 0.8;
    mat.edge.color.copy(tone(0xa9b8bc, 0x5f6d68));
    mat.edge.opacity = flip ? 0.62 : 0.6;
    mat.dim.color.copy(pal.text3);
    mat.dim.opacity = flip ? 0.55 : 0.5;
    mat.metal.color.copy(tone(0x93a2a7, 0xc6cfca));
    mat.dark.color.copy(tone(0x14181a, 0x2f353a));
    mat.board.color.copy(tone(0x24503a, 0x2f6b45));
    mat.seal.color.copy(pal.accent).lerp(tone(0x0f1a14, 0x1d5c3a), flip ? 0.12 : 0.42);
    mat.seal.emissive.copy(pal.accent).multiplyScalar(flip ? 0.22 : 0.04);
    mat.glow.color.copy(pal.accent);
    mat.glow.emissive.copy(pal.accent).multiplyScalar(flip ? 0.55 : 0.3);
    this.shadow.material.color.copy(pal.text);
    this.shadow.material.opacity = flip ? 0.55 : 0.26;
    this.grid.material.color.copy(pal.text3);
    this.grid.material.opacity = flip ? 0.4 : 0.42;

    for (const label of this.parts.labels) label.material.color.copy(pal.text3);

    this.ambient.intensity = flip ? 0.5 : 0.72;
    this.key.intensity = flip ? 3 : 2.5;
    this.rim.intensity = flip ? 1.7 : 0.95;
    this.rim.color.copy(pal.accent);
  }

  bindPointer() {
    const host = this.host;
    if (!host) return;
    host.style.touchAction = "pan-y";
    host.draggable = false;

    let id = null;
    let lastX = 0;
    let lastY = 0;
    let travel = 0;

    const down = (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      id = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      travel = 0;
      this.dragging = true;
      this.lastTouch = performance.now();
      if (host.setPointerCapture) host.setPointerCapture(event.pointerId);
    };

    const move = (event) => {
      if (id === null || event.pointerId !== id) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      travel += Math.abs(dx) + Math.abs(dy);
      this.aimYaw += dx * 0.0075;
      this.aimPitch = clamp(this.aimPitch + dy * 0.005, -0.34, 0.5);
      this.lastTouch = performance.now();
      wake();
    };

    const up = (event) => {
      if (id === null) return;
      id = null;
      this.dragging = false;
      this.lastTouch = performance.now();
      if (travel > 8) {
        const swallow = (click) => {
          click.preventDefault();
          click.stopPropagation();
          host.removeEventListener("click", swallow, true);
        };
        host.addEventListener("click", swallow, true);
        window.setTimeout(() => host.removeEventListener("click", swallow, true), 350);
      }
      if (host.releasePointerCapture && event.pointerId !== undefined) {
        try {
          host.releasePointerCapture(event.pointerId);
        } catch (err) {
          /* pointer already gone */
        }
      }
    };

    host.addEventListener("pointerdown", down);
    host.addEventListener("pointermove", move, { passive: true });
    host.addEventListener("pointerup", up);
    host.addEventListener("pointercancel", up);
  }

  frame(now, dt) {
    const idle = !this.dragging && now - this.lastTouch > 2600;
    let targetYaw = this.aimYaw;
    let targetPitch = this.aimPitch;
    if (idle && !REDUCE.matches) {
      targetYaw += Math.sin(now * 0.00032) * 0.26;
      targetPitch += Math.sin(now * 0.00025 + 1.2) * 0.05;
    }
    const k = REDUCE.matches ? 1 : damp(dt, this.dragging ? 90 : 220);
    this.yaw += (targetYaw - this.yaw) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.model.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    this.render();
  }
}

/* ---------------------------------------------------------- 02 gripper --- */

const G = {
  baseTop: 26,        // 몸통 상면 = 가위 받침
  stageTop: 29.5,     // 스테이지 = 하면 파지면
  sheetTop: 29.75,    // 0.1 mm 용지가 놓인 높이
  link: 58,           // 링크 길이
  riseMin: 28.75,     // 다물었을 때 핀 높이 (상판 밑면 = 용지 + 3 mm)
  riseMax: 54,        // 활짝 열었을 때
  hang: 22,           // 핀 라인 → 상판 밑면
  z: 12,              // 스테이지·용지 중심
  postX: 54,          // 측면 그리퍼 위치
  scissorZ: -8        // 링크 두 평면의 중심
};

class GripperPanel extends Panel {
  constructor(canvas) {
    super(canvas, { fov: 25, focus: 1, pad: 0.94 });
    this.host = canvas.closest(".bento-stage") || canvas;
    this.view.set(0.247, 0.292, 0.923).normalize();
    this.stateEl = document.getElementById("gripper-state");
    this.readoutEl = document.getElementById("grip-readout");

    this.yaw = -0.18;
    this.pitch = 0.03;
    this.aimYaw = this.yaw;
    this.aimPitch = this.pitch;
    this.dragging = false;
    this.lastTouch = -1e9;

    this.open = REDUCE.matches ? 0 : 1;   // 0 → 상판이 용지 3 mm 위, 1 → 최대 개방
    this.grip = REDUCE.matches ? 1 : 0; // 13° 측면 패드 물림
    this.mode = "sheet";
    this.manualUntil = 0;
    this.startedAt = -1;
    this.lastReadout = "";

    this.build();
    this.applyTheme();
    this.bindPointer();
  }

  build() {
    const g = this.model;
    const Z = G;

    this.mats = {
      body: new THREE.MeshStandardMaterial({ metalness: 0.16, roughness: 0.6 }),
      metal: new THREE.MeshStandardMaterial({ metalness: 0.8, roughness: 0.3 }),
      dark: new THREE.MeshStandardMaterial({ metalness: 0.28, roughness: 0.62 }),
      link: new THREE.MeshStandardMaterial({ metalness: 0.5, roughness: 0.34 }),
      jaw: new THREE.MeshStandardMaterial({ metalness: 0.32, roughness: 0.46 }),
      jawPlate: new THREE.MeshStandardMaterial({ metalness: 0.55, roughness: 0.34 }),
      pad: new THREE.MeshStandardMaterial({ metalness: 0.04, roughness: 0.72 }),
      paper: new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.92 }),
      rubber: new THREE.MeshStandardMaterial({ metalness: 0.08, roughness: 0.76 }),
      wire: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.8 })
    };

    /* ---------- 몸통 */
    const bodyGeo = extrudeUp(planShape(122, 60, 6), Z.baseTop);
    const body = new THREE.Mesh(bodyGeo, this.mats.body);
    g.add(body);
    g.add(edgesOf(bodyGeo, this.mats.metal, 26));

    /* ---------- 스테이지 = 하면 파지면 */
    for (let i = 0; i < 2; i += 1) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(112, 0.8, 0.8), this.mats.metal);
      line.position.set(0, 8 + i * 4, 30.2);
      g.add(line);
    }

    const stageGeo = extrudeUp(planShape(110, 50, 4), 3.5);
    const stage = new THREE.Mesh(stageGeo, this.mats.dark);
    stage.position.set(0, Z.baseTop, Z.z - 10);
    g.add(stage);
    const stageEdges = edgesOf(stageGeo, this.mats.metal, 30);
    stageEdges.position.set(0, Z.baseTop, Z.z - 10);
    g.add(stageEdges);

    for (const x of [-15, 15]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(24, 1.1, 24), this.mats.pad);
      pad.position.set(x, Z.stageTop + 0.45, Z.z - 6);
      g.add(pad);
    }

    /* ---------- 뒤쪽 구동: 도르래·와이어·기어 */
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 5.5, 24), this.mats.dark);
    pulley.rotation.x = Math.PI / 2;
    pulley.position.set(-34, Z.baseTop + 7, -22);
    g.add(pulley);

    const gear = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 4.4, 30), this.mats.metal);
    gear.rotation.x = Math.PI / 2;
    gear.position.set(30, Z.baseTop + 6, -22);
    g.add(gear);

    const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 4, 2.4), this.mats.metal, 18);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * Math.PI * 2;
      dummy.position.set(30 + Math.cos(a) * 11, Z.baseTop + 6 + Math.sin(a) * 11, -22);
      dummy.rotation.set(0, 0, a + 0.26);
      dummy.updateMatrix();
      teeth.setMatrixAt(i, dummy.matrix);
    }
    g.add(teeth);

    const wireGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.wire = new THREE.Line(wireGeo, this.mats.wire);
    g.add(this.wire);

    const springGeo = helixGeometry(3, 12, 5, 0.65);
    this.spring = new THREE.Mesh(springGeo, this.mats.metal);
    this.spring.position.set(6, Z.baseTop + 2, -25);
    g.add(this.spring);

    /* ---------- 가위 링크: 두 평면 × 교차 링크 2개 = 네 개 */
    this.planes = [Z.scissorZ + 3.5, Z.scissorZ - 3.5];
    this.linkGeo = new THREE.BoxGeometry(Z.link, 9, 3);
    this.pinGeo = new THREE.CylinderGeometry(3.1, 3.1, 7, 14);
    this.links = [];
    this.pins = [];
    for (const z of this.planes) {
      for (let s = 0; s < 2; s += 1) {
        const link = new THREE.Mesh(this.linkGeo, this.mats.link);
        link.position.z = z;
        g.add(link);
        this.links.push({ mesh: link, z, sign: s ? 1 : -1 });
        for (let p = 0; p < 2; p += 1) {
          const pin = new THREE.Mesh(this.pinGeo, this.mats.metal);
          pin.rotation.x = Math.PI / 2;
          pin.position.z = z;
          g.add(pin);
          this.pins.push({ mesh: pin, z });
        }
      }
    }

    const joint = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 14, 16), this.mats.metal);
    joint.rotation.x = Math.PI / 2;
    joint.position.z = Z.scissorZ;
    g.add(joint);
    this.joint = joint;

    const railGeo = new THREE.BoxGeometry(64, 4, 13);
    const rail = new THREE.Mesh(railGeo, this.mats.dark);
    rail.position.set(0, Z.baseTop + 1.5, Z.scissorZ);
    g.add(rail);

    /* ---------- 상판 + 캔틸레버 상부 조 (비대칭) */
    this.jaw = new THREE.Group();
    this.jaw.position.set(0, Z.baseTop + Z.riseMin, 0);
    g.add(this.jaw);

    const platformGeo = new THREE.BoxGeometry(70, 5, 15);
    const platform = new THREE.Mesh(platformGeo, this.mats.jaw);
    platform.position.set(0, 2.5, Z.scissorZ - 1);
    this.jaw.add(platform);
    const platformEdges = edgesOf(platformGeo, this.mats.metal, 30);
    platformEdges.position.copy(platform.position);
    this.jaw.add(platformEdges);

    // 상부 조: 가위가 상판을 내려 용지를 물 때만 내려온다
    this.jawHead = new THREE.Group();
    this.jaw.add(this.jawHead);

    for (const x of [-30, 30]) {
      const riser = new THREE.Mesh(new THREE.BoxGeometry(9, 15, 11), this.mats.jaw);
      riser.position.set(x, -7.5, Z.scissorZ - 1);
      this.jawHead.add(riser);

      const forearm = new THREE.Mesh(new THREE.BoxGeometry(9, 8, 30), this.mats.jaw);
      forearm.position.set(x, -18, Z.z - 8);
      this.jawHead.add(forearm);
    }

    const plateGeo = new THREE.BoxGeometry(56, 3.4, 22);
    const plate = new THREE.Mesh(plateGeo, this.mats.jawPlate);
    plate.position.set(0, -20.3, Z.z);
    this.jawHead.add(plate);
    const plateEdges = edgesOf(plateGeo, this.mats.metal, 30);
    plateEdges.position.copy(plate.position);
    this.jawHead.add(plateEdges);

    for (const x of [-16, 16]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(20, 1, 18), this.mats.pad);
      pad.position.set(x, -21.5, Z.z);
      this.jawHead.add(pad);
    }

    /* ---------- 측면 그리퍼: 13° 패드가 아래에서 받친다 */
    this.arms = [];
    for (const k of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(k * Z.postX, Z.stageTop, Z.z);
      g.add(arm);

      const post = new THREE.Mesh(new THREE.BoxGeometry(12, 24, 17), this.mats.jaw);
      post.position.set(0, 12, 0);
      arm.add(post);
      const postEdges = edgesOf(new THREE.BoxGeometry(12, 24, 17), this.mats.metal, 30);
      postEdges.position.copy(post.position);
      arm.add(postEdges);

      const finger = new THREE.Mesh(new THREE.BoxGeometry(17, 4, 15), this.mats.jaw);
      finger.position.set(-k * 8.5, 4.5, 0);
      finger.rotation.z = k * THREE.MathUtils.degToRad(13);
      arm.add(finger);

      const pad = new THREE.Mesh(new THREE.BoxGeometry(12, 1.3, 12), this.mats.pad);
      pad.position.set(-k * 8.5, 6.6, 0);
      pad.rotation.z = k * THREE.MathUtils.degToRad(13);
      arm.add(pad);

      this.arms.push({ group: arm, k });
    }

    /* ---------- 용지 */
    this.sheet = new THREE.Group();
    g.add(this.sheet);
    const paperGeo = new THREE.BoxGeometry(74, 0.25, 40);
    const paper = new THREE.Mesh(paperGeo, this.mats.paper);
    paper.position.set(0, Z.sheetTop + 0.12, Z.z);
    this.sheet.add(paper);
    const paperEdges = edgesOf(paperGeo, this.mats.metal, 30);
    paperEdges.position.copy(paper.position);
    this.sheet.add(paperEdges);
    for (let i = 0; i < 3; i += 1) {
      const rule = new THREE.Mesh(new THREE.BoxGeometry(50, 0.05, 0.45), this.mats.dark);
      rule.position.set(0, Z.sheetTop + 0.27, Z.z - 7 + i * 4.5);
      this.sheet.add(rule);
    }

    /* ---------- 아령 (5 kg) */
    this.dumbbell = new THREE.Group();
    g.add(this.dumbbell);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 52, 18), this.mats.metal);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, Z.stageTop + 13, Z.z);
    this.dumbbell.add(bar);
    for (const x of [-34, 34]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 16, 28), this.mats.rubber);
      head.rotation.z = Math.PI / 2;
      head.position.set(x, Z.stageTop + 13, Z.z);
      this.dumbbell.add(head);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(12.6, 1.3, 8, 28), this.mats.dark);
      rim.position.set(x + (x > 0 ? 8 : -8), Z.stageTop + 13, Z.z);
      rim.rotation.y = Math.PI / 2;
      this.dumbbell.add(rim);
    }
    this.dumbbell.visible = false;

    /* ---------- 바닥 그림자 */
    this.shadow = contactShadow(190, 130, 0.5);
    this.shadow.position.y = -0.6;
    g.add(this.shadow);

    this.bounds.set(
      new THREE.Vector3(-64, -3, -28),
      new THREE.Vector3(64, 88, 34)
    );
  }

  applyTheme() {
    const pal = readPalette();
    const flip = pal.dark;
    const tone = (dark, light) => new THREE.Color(flip ? dark : light);
    const mat = this.mats;

    mat.body.color.copy(tone(0x333b40, 0xdde4dd));
    mat.metal.color.copy(tone(0x9dabaf, 0xb6c1bd));
    mat.dark.color.copy(tone(0x1c2225, 0x9faea6));
    mat.link.color.copy(tone(0x4ade80, 0x2f9e63));
    mat.link.emissive.copy(pal.accent).multiplyScalar(flip ? 0.22 : 0.05);
    mat.jaw.color.copy(tone(0x8b9a9e, 0xcfd8d2));
    mat.jawPlate.color.copy(tone(0x6f7d82, 0xa8b4af));
    mat.pad.color.copy(pal.accent).lerp(tone(0x2a3236, 0xffffff), flip ? 0.25 : 0.45);
    mat.paper.color.copy(tone(0xd8e0dc, 0xffffff));
    mat.rubber.color.copy(tone(0x232a2d, 0x39424a));
    mat.wire.color.copy(pal.text3);

    this.shadow.material.color.copy(pal.text);
    this.shadow.material.opacity = flip ? 0.5 : 0.22;

    this.ambient.intensity = flip ? 0.5 : 0.72;
    this.key.intensity = flip ? 3 : 2.5;
    this.rim.intensity = flip ? 1.6 : 0.9;
    this.rim.color.copy(pal.accent);
  }

  bindPointer() {
    const host = this.host;
    if (!host) return;
    host.style.touchAction = "pan-y";

    let id = null;
    let lastX = 0;
    let lastY = 0;
    let travel = 0;

    host.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      id = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      travel = 0;
      this.dragging = true;
      this.lastTouch = performance.now();
      if (host.setPointerCapture) host.setPointerCapture(event.pointerId);
    });

    host.addEventListener("pointermove", (event) => {
      if (id === null || event.pointerId !== id) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      travel += Math.abs(dx) + Math.abs(dy);
      this.aimYaw = clamp(this.aimYaw + dx * 0.006, -0.8, 0.5);
      this.aimPitch = clamp(this.aimPitch + dy * 0.0045, -0.14, 0.38);
      this.lastTouch = performance.now();
      wake();
    }, { passive: true });

    const end = () => {
      id = null;
      this.dragging = false;
      this.lastTouch = performance.now();
    };
    host.addEventListener("pointerup", end);
    host.addEventListener("pointercancel", end);

    host.addEventListener("click", () => {
      if (travel > 8) return;
      this.manualUntil = performance.now() + 1800;
      wake();
    });
  }

  /** Target opening and pad grip for the current phase of the demo loop. */
  targets(now) {
    if (now < this.manualUntil) {
      return this.mode === "sheet" ? { open: 0, g: 1 } : { open: 1, g: 1 };
    }
    if (this.startedAt < 0) this.startedAt = now;

    const phases = [
      { mode: "sheet", dur: 1200, open: 1, g: 0 },
      { mode: "sheet", dur: 1300, open: 0, g: 1 },
      { mode: "sheet", dur: 2000, open: 0, g: 1 },
      { mode: "sheet", dur: 1000, open: 0.6, g: 0 },
      { mode: "load", dur: 1000, open: 1, g: 0 },
      { mode: "load", dur: 1300, open: 1, g: 1 },
      { mode: "load", dur: 2100, open: 1, g: 1 },
      { mode: "load", dur: 1000, open: 1, g: 0 }
    ];
    const total = phases.reduce((sum, p) => sum + p.dur, 0);
    let t = (now - this.startedAt) % total;
    for (let i = 0; i < phases.length; i += 1) {
      const phase = phases[i];
      if (t < phase.dur) {
        const prev = phases[(i - 1 + phases.length) % phases.length];
        const k = smooth(t / Math.min(phase.dur, 900));
        return {
          mode: phase.mode,
          open: prev.open + (phase.open - prev.open) * k,
          g: prev.g + (phase.g - prev.g) * k
        };
      }
      t -= phase.dur;
    }
    return { mode: "sheet", open: 1, g: 0 };
  }

  frame(now, dt) {
    if (this.startedAt < 0) this.startedAt = now;
    const target = REDUCE.matches
      ? { mode: this.mode, open: this.open, g: this.grip }
      : this.targets(now);
    if (target.mode !== this.mode && now >= this.manualUntil) {
      this.mode = target.mode;
      this.paintMode();
    }

    const ease = REDUCE.matches ? 1 : damp(dt, 150);
    this.open += (target.open - this.open) * ease;
    this.grip += (target.g - this.grip) * (REDUCE.matches ? 1 : damp(dt, 120));

    const rise = G.riseMin + (G.riseMax - G.riseMin) * this.open;
    const pinY = G.baseTop + rise;
    const halfSpan = Math.sqrt(Math.max(36, G.link * G.link - rise * rise)) / 2;
    const angle = Math.atan2(rise, halfSpan * 2);

    for (const link of this.links) {
      link.mesh.position.set(0, G.baseTop + rise / 2, link.z);
      link.mesh.rotation.z = link.sign * angle;
    }
    let index = 0;
    for (let plane = 0; plane < this.planes.length; plane += 1) {
      for (let end = 0; end < 2; end += 1) {
        for (const side of [-1, 1]) {
          const pin = this.pins[index];
          index += 1;
          pin.mesh.position.set(side * halfSpan, end === 0 ? G.baseTop : pinY, pin.z);
        }
      }
    }
    this.joint.position.set(0, G.baseTop + rise / 2, G.scissorZ);

    this.jaw.position.y = pinY;

    for (const arm of this.arms) {
      arm.group.position.x = arm.k * (G.postX - this.grip * 3);
      arm.group.position.y = G.stageTop + this.grip * 1.5;
    }

    const sheetMode = this.mode === "sheet";
    this.sheet.visible = sheetMode;
    this.jawHead.visible = sheetMode;
    this.dumbbell.visible = !sheetMode;
    for (const arm of this.arms) arm.group.visible = !sheetMode;
    this.dumbbell.position.y = this.mode === "load" ? this.grip * 1.4 : 0;

    const wire = this.wire.geometry.attributes.position;
    wire.setXYZ(0, -34, G.baseTop + 7, -22);
    wire.setXYZ(1, -4, G.baseTop + rise / 2, -16);
    wire.needsUpdate = true;
    this.spring.scale.y = clamp(1.15 - this.open * 0.4, 0.65, 1.15);

    const idle = !this.dragging && now - this.lastTouch > 2400;
    let targetYaw = this.aimYaw;
    let targetPitch = this.aimPitch;
    if (idle && !REDUCE.matches) {
      targetYaw += Math.sin(now * 0.00028) * 0.16;
      targetPitch += Math.sin(now * 0.00022 + 0.6) * 0.03;
    }
    const rot = REDUCE.matches ? 1 : damp(dt, this.dragging ? 90 : 240);
    this.yaw += (targetYaw - this.yaw) * rot;
    this.pitch += (targetPitch - this.pitch) * rot;
    this.model.rotation.set(this.pitch, this.yaw, 0, "YXZ");

    this.paintReadout(pinY);
    this.render();
  }

  paintMode() {
    if (!this.stateEl) return;
    const label = this.mode === "sheet" ? "A4 · 3 mm" : "5 kg · 13°";
    if (this.stateEl.textContent !== label) this.stateEl.textContent = label;
  }

  paintReadout(pinY) {
    if (this.readoutEl) {
      const gap = Math.max(0, pinY - G.hang - G.sheetTop);
      const force = this.grip * (this.mode === "load" ? 19.6 : 4.8);
      const text = this.mode === "load"
        ? "LOAD 5 kg · PAD 13° · " + force.toFixed(1) + " N"
        : "SHEET 0.1 mm · GAP " + gap.toFixed(1) + " mm · " + force.toFixed(1) + " N";
      if (text !== this.lastReadout) {
        this.readoutEl.textContent = text;
        this.lastReadout = text;
      }
    }
    if (this.stateEl) this.stateEl.classList.toggle("is-hot", this.grip > 0.55);
  }
}

/* ------------------------------------------------------------- the loop --- */

const panels = [];
let rafId = 0;
let lastT = 0;

function tick(now) {
  rafId = 0;
  const dt = lastT ? Math.min(70, now - lastT) : 16;
  lastT = now;
  let live = false;
  for (const panel of panels) {
    if (!panel.visible) continue;
    panel.frame(now, dt);
    live = true;
  }
  if (live && !document.hidden) {
    rafId = window.requestAnimationFrame(tick);
  } else {
    lastT = 0;
  }
}

function wake() {
  if (rafId || document.hidden || REDUCE.matches) return;
  lastT = 0;
  rafId = window.requestAnimationFrame(tick);
}

function paintOnce() {
  for (const panel of panels) {
    if (!panel.visible) continue;
    panel.resize();
    panel.frame(window.performance.now(), 16);
  }
}

/* ----------------------------------------------------------------- boot --- */

function boot() {
  const enclosureCanvas = document.getElementById("bento-enclosure");
  const gripperCanvas = document.getElementById("bento-gripper");
  if (!enclosureCanvas || !gripperCanvas) {
    document.documentElement.dataset.bento3d = "fallback";
    return;
  }

  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2") || probe.getContext("webgl");
  if (!gl) {
    document.documentElement.dataset.bento3d = "fallback";
    return;
  }

  try {
    const enclosure = new EnclosurePanel(enclosureCanvas);
    const gripper = new GripperPanel(gripperCanvas);
    panels.push(enclosure, gripper);

    for (const canvas of [enclosureCanvas, gripperCanvas]) {
      canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        document.documentElement.dataset.bento3d = "fallback";
      });
    }

    const applyTheme = () => {
      paletteCache.key = "";
      for (const panel of panels) {
        panel.applyTheme();
        if (panel.env) {
          panel.env.dispose();
          panel.env = null;
        }
        panel.attachEnvironment();
      }
      paintOnce();
      wake();
    };

    if (window.MutationObserver) {
      new MutationObserver(applyTheme).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });
    }

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        for (const panel of panels) panel.resize();
        paintOnce();
      }, 140);
    });

    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => {
        for (const panel of panels) panel.resize();
        paintOnce();
      });
      for (const canvas of [enclosureCanvas, gripperCanvas]) observer.observe(canvas);
    }

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            for (const panel of panels) {
              if (entry.target === panel.canvas) panel.visible = entry.isIntersecting;
            }
          }
          if (entries.some((entry) => entry.isIntersecting)) wake();
        },
        { rootMargin: "140px" }
      );
      for (const canvas of [enclosureCanvas, gripperCanvas]) io.observe(canvas);
    }

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) wake();
    });

    REDUCE.addEventListener?.("change", () => {
      if (REDUCE.matches) paintOnce();
      else wake();
    });

    paintOnce();
    if (!REDUCE.matches) wake();
    document.documentElement.dataset.bento3d = "ready";

    if (section) section.setAttribute("data-bento3d", "ready");
    window.__bento3d = { panels, enclosure, gripper, wake, paintOnce };
  } catch (error) {
    document.documentElement.dataset.bento3d = "fallback";
    if (window.console && window.console.error) window.console.error(error);
  }
}

boot();
