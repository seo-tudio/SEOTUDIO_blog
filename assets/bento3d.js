/* ==========================================================================
   SEOTUDIO — home bento showcase, the two 3D panels (Three.js / WebGL)
   --------------------------------------------------------------------------
   01 enclosure  IPX7 housing, 96 × 64 × 34 mm
                 translucent PETG shell + lid, O-ring seam on the split line,
                 8 × M3 heads, USB-C plug, gauge window, and the boards inside.
   02 gripper    two grippers, one wrist — side by side
                 left:  a plain two-finger gripper, parallel fingers with a bent
                        two-stage jaw, closing straight onto a round part.
                 right: the asymmetric X-link (scissor) finger, wire-driven, that
                        bows inward and curls under a block to hold it.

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

/** Rounded rectangle in the XY plane, centred — the outline of every machined bar. */
function slabGeometry(w, h, depth, radius = 1.4) {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw, hh);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: Math.min(0.3, depth / 4),
    bevelSize: 0.26,
    bevelSegments: 2,
    curveSegments: 6
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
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
    this.topInset = opts.topInset || 0;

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

    // 머리말 아래부터 글자가 시작하는 높이까지를 무대(모델이 설 자리)로 쓴다
    if (this.band) {
      const card = this.canvas.closest(".bento-card");
      if (card) {
        const cardBox = card.getBoundingClientRect();
        const bandBox = this.band.getBoundingClientRect();
        const headBox = card.querySelector(".bento-card-head");
        const headBottom = headBox ? headBox.getBoundingClientRect().bottom : cardBox.top;
        if (cardBox.height > 80) {
          this.topInset = clamp((headBottom - cardBox.top - 2) / cardBox.height, 0, 0.35);
          this.focus = clamp((bandBox.top - headBottom - 6) / cardBox.height, 0.3, 0.78);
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
    // 모델은 드래그로 돌아가므로, 지금 각도에서의 상자를 카메라에 맞춘다
    const spin = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(this.pitch || 0, this.yaw || 0, 0, "YXZ")
    );
    this.center.copy(box.getCenter(new THREE.Vector3())).applyMatrix4(spin);
    const corners = [];
    for (let i = 0; i < 8; i += 1) {
      corners.push(
        new THREE.Vector3(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z
        ).applyMatrix4(spin)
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
    const slack = (1 - clamp(this.focus, 0.2, 1)) * 0.92 - 2 * (this.topInset || 0);
    return Math.tan(vHalf) * dist * slack;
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
  bodyH: 24,
  radius: 8
};

class EnclosurePanel extends Panel {
  constructor(canvas) {
    super(canvas, {
      fov: 28,
      focus: 0.62,
      pad: 0.95,
      band: document.querySelector(".bento-card--enclosure .bento-card-body")
    });
    this.host = canvas.closest(".bento-card") || canvas.parentNode;
    this.yaw = 0.46;
    this.pitch = 0.1;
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
    const HW = M.w / 2;
    const HD = M.d / 2;
    const F = HD;
    this.parts = { edges: [], labels: [] };
    this.leds = [];

    /* ---------- materials */
    this.mats = {
      shell: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.44, metalness: 0.06, roughness: 0.42, depthWrite: false }),
      lid: new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.6, metalness: 0.12, roughness: 0.34, depthWrite: false }),
      edge: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }),
      seam: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.5 }),
      dim: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 }),
      metal: new THREE.MeshStandardMaterial({ metalness: 0.86, roughness: 0.26 }),
      dark: new THREE.MeshStandardMaterial({ metalness: 0.32, roughness: 0.6 }),
      rubber: new THREE.MeshStandardMaterial({ metalness: 0.04, roughness: 0.84 }),
      board: new THREE.MeshStandardMaterial({ metalness: 0.16, roughness: 0.7 }),
      seal: new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.55 }),
      glass: new THREE.MeshStandardMaterial({ metalness: 0.34, roughness: 0.14 }),
      led: new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.36 }),
      cable: new THREE.MeshStandardMaterial({ metalness: 0.2, roughness: 0.62 })
    };

    const mesh = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
    const outline = (w, h, d, mat, x, y, z, threshold = 28) => {
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d), threshold), mat);
      line.position.set(x, y, z);
      g.add(line);
      return line;
    };
    const cyl = (r, h, seg, mat, x, y, z, axis) => {
      const m = mesh(new THREE.CylinderGeometry(r, r, h, seg), mat, x, y, z);
      if (axis === "x") m.rotation.z = Math.PI / 2;
      else if (axis === "z") m.rotation.x = Math.PI / 2;
      return m;
    };

    /* ---------- body + lid: 두 장으로 나눠 분할면이 보이게 */
    const plan = planShape(M.w, M.d, M.radius);
    const bodyGeo = extrudeUp(plan, M.bodyH);
    const body = new THREE.Mesh(bodyGeo, this.mats.shell);
    body.renderOrder = 20;
    g.add(body);
    const bodyEdges = edgesOf(bodyGeo, this.mats.edge);
    bodyEdges.renderOrder = 21;
    g.add(bodyEdges);

    const lidGeo = extrudeUp(planShape(M.w, M.d, M.radius), M.h - M.bodyH);
    const lid = new THREE.Mesh(lidGeo, this.mats.lid);
    lid.position.y = M.bodyH;
    lid.renderOrder = 22;
    g.add(lid);
    const lidEdges = edgesOf(lidGeo, this.mats.edge);
    lidEdges.position.y = M.bodyH;
    lidEdges.renderOrder = 23;
    g.add(lidEdges);

    /* ---------- 분할면 O-링 (NBR 70A, CS 1.2) */
    const oringPts = ringPoints(86, 54, 9, M.bodyH + 0.7, 8);
    const oringCurve = new THREE.CatmullRomCurve3(oringPts, true, "catmullrom", 0.05);
    this.oring = new THREE.Mesh(new THREE.TubeGeometry(oringCurve, 220, 1.15, 7, true), this.mats.seal);
    this.oring.renderOrder = 18;
    g.add(this.oring);

    /* ---------- 네 모서리 보스 + 체결 볼트 */
    const bosses = [[-38, -24], [38, -24], [-38, 24], [38, 24]];
    for (const [x, z] of bosses) {
      cyl(3.6, M.bodyH - 1.5, 14, this.mats.dark, x, (M.bodyH - 1.5) / 2, z);
      cyl(3.1, 1.8, 16, this.mats.metal, x, M.h + 0.9, z);
      const slot = box(3.6, 0.6, 0.9, this.mats.dark, x, M.h + 1.85, z);
      slot.rotation.y = 0.5;
    }

    /* ---------- 내부: 배터리 팩 */
    const pack = box(58, 9, 38, this.mats.rubber, 0, 1.2 + 4.5, -2);
    outline(58, 9, 38, this.mats.edge, 0, 1.2 + 4.5, -2, 30);
    box(46, 0.6, 26, this.mats.dark, 0, 10.35, -2);
    box(36, 0.4, 18, this.mats.metal, 0, 10.75, -2);

    /* ---------- 내부: 메인보드 + 부품 */
    const BOARD_Y = 12;
    box(78, 1.6, 44, this.mats.board, 0, BOARD_Y, 0);
    outline(78, 1.6, 44, this.mats.edge, 0, BOARD_Y, 0, 30);
    for (const bx of [-35, 35]) {
      for (const bz of [-19, 19]) cyl(1.9, 3.2, 10, this.mats.metal, bx, 10.4, bz);
    }

    // 핀헤더 2열
    const header = box(20, 2.8, 5, this.mats.dark, -26, BOARD_Y + 2.2, -14);
    outline(20, 2.8, 5, this.mats.edge, -26, BOARD_Y + 2.2, -14, 30);
    const pinGeo = new THREE.BoxGeometry(1, 2.4, 1);
    const pins = new THREE.InstancedMesh(pinGeo, this.mats.metal, 20);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 20; i += 1) {
      const row = i % 2;
      dummy.position.set(-34 + (i >> 1) * 1.8, BOARD_Y + 4.8, -15.1 + row * 2.2);
      dummy.updateMatrix();
      pins.setMatrixAt(i, dummy.matrix);
    }
    g.add(pins);

    // 이더넷 · USB 포트 블록
    const rj = box(17, 9, 18, this.mats.metal, 24, BOARD_Y + 5.4, 10);
    outline(17, 9, 18, this.mats.edge, 24, BOARD_Y + 5.4, 10, 30);
    box(13, 6.4, 1.2, this.mats.dark, 24, BOARD_Y + 5.4, 19.2);
    const usb = box(11, 7, 10, this.mats.metal, 6, BOARD_Y + 4.4, 16);
    outline(11, 7, 10, this.mats.edge, 6, BOARD_Y + 4.4, 16, 30);

    // 실드 캔 · 칩
    box(20, 4.6, 16, this.mats.metal, -6, BOARD_Y + 3.2, 0);
    box(8, 1.6, 7, this.mats.dark, 12, BOARD_Y + 1.7, -18);
    box(5, 1.2, 5, this.mats.dark, 20, BOARD_Y + 1.5, -6);
    box(6, 1.4, 5, this.mats.dark, -8, BOARD_Y + 1.6, -16);

    // 서브 보드 (스탠드오프 위, 살짝 비틀어)
    const sub = new THREE.Group();
    sub.position.set(27, 18.6, -13);
    sub.rotation.y = 0.16;
    g.add(sub);
    const subBoard = new THREE.Mesh(new THREE.BoxGeometry(23, 1.4, 16), this.mats.board);
    sub.add(subBoard);
    sub.add(edgesOf(new THREE.BoxGeometry(23, 1.4, 16), this.mats.edge, 30));
    const subCan = new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, 8), this.mats.metal);
    subCan.position.set(-1, 2, 0);
    sub.add(subCan);
    for (const [sx, sz] of [[-9, -6], [9, -6], [-9, 6], [9, 6]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 6.2, 10), this.mats.metal);
      post.position.set(sx, -3.8, sz);
      sub.add(post);
    }

    // 보드 → 전면부 배선
    const cablePts = [
      new THREE.Vector3(-15, BOARD_Y + 1.2, -6),
      new THREE.Vector3(-22, 15.4, 8),
      new THREE.Vector3(-26, 15.4, 22),
      new THREE.Vector3(-26, 15.2, 30)
    ];
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cablePts), 40, 0.85, 6, false), this.mats.cable);
    g.add(cable);

    /* ---------- 정면: 배터리 게이지 창 (4칸 LED) */
    this.ledLevel = 3;
    const gaugeX = -26;
    const gaugeY = 15.4;
    const bezel = box(24, 14, 2, this.mats.dark, gaugeX, gaugeY, F - 0.7);
    outline(24, 14, 2, this.mats.metal, gaugeX, gaugeY, F - 0.7, 30);
    box(19.4, 10, 0.8, this.mats.glass, gaugeX, gaugeY, F + 0.5);
    const barGeo = new THREE.BoxGeometry(3, 6.6, 0.7);
    for (let i = 0; i < 4; i += 1) {
      const mat = this.mats.led.clone();
      const bar = mesh(barGeo, mat, gaugeX - 6.3 + i * 4.2, gaugeY, F + 1.1);
      bar.renderOrder = 4;
      this.leds.push(mat);
    }

    /* ---------- 정면: 원형 방수 푸시버튼 */
    const btnX = -6;
    cyl(6.6, 2.2, 28, this.mats.metal, btnX, 15, F - 0.6, "z");
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.85, 8, 30), this.mats.metal);
    ring.position.set(btnX, 15, F + 1.2);
    g.add(ring);
    cyl(4.4, 2.6, 26, this.mats.rubber, btnX, 15, F + 1.3, "z");
    this.btnLed = cyl(1.7, 0.8, 20, this.mats.led.clone(), btnX, 15, F + 3, "z");
    this.btnLedMat = this.btnLed.material;
    this.leds.push(this.btnLedMat);

    /* ---------- 정면: 방수캡 커넥터 포트 2구 */
    for (const px of [4, 14]) {
      cyl(4.6, 2, 22, this.mats.metal, px, 12.6, F - 0.7, "z");
      cyl(3.7, 3.2, 20, this.mats.dark, px, 12.6, F + 1.2, "z");
      for (const pz of [F + 1.4, F + 2.3]) {
        const rib = new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.42, 6, 22), this.mats.metal);
        rib.position.set(px, 12.6, pz);
        g.add(rib);
      }
    }

    // 정면 우측의 작은 각인판
    box(16, 5, 0.9, this.mats.dark, 29, 12.6, F - 0.5);
    box(11, 1.6, 0.4, this.mats.metal, 29, 13.2, F + 0.1);

    /* ---------- 상단: 공압·방수 테스트 피팅 (육각 너트 + 원터치 칼라) */
    const fitX = 26;
    const fitZ = -15;
    box(14, 2, 14, this.mats.dark, fitX, M.h + 1, fitZ);
    const nut = cyl(6.6, 4.8, 6, this.mats.metal, fitX, M.h + 4.8, fitZ);
    nut.rotation.y = Math.PI / 6;
    cyl(4.7, 4.6, 24, this.mats.dark, fitX, M.h + 9.4, fitZ);
    const collar = cyl(5.5, 4.2, 22, this.mats.seal, fitX, M.h + 13.6, fitZ);
    collar.material = this.mats.seal;
    cyl(2.5, 4.4, 16, this.mats.metal, fitX, M.h + 17.6, fitZ);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.5, 6, 18), this.mats.metal);
    mouth.position.set(fitX, M.h + 19.8, fitZ);
    mouth.rotation.x = Math.PI / 2;
    g.add(mouth);

    // 작은 배기 플러그 + 안테나 스터브
    cyl(3.3, 2.8, 16, this.mats.dark, 14, M.h + 1.4, -17);
    cyl(1.6, 1.4, 12, this.mats.metal, 14, M.h + 3.4, -17);
    cyl(4.4, 3.4, 20, this.mats.rubber, -32, M.h + 1.7, -22);

    /* ---------- 치수선 96.0 / 64.0 / 34.0 */
    const dim = [];
    const addDim = (a, b, normal, label, labelOffset) => {
      const n = normal.clone().normalize();
      const na = a.clone().add(normal);
      const nb = b.clone().add(normal);
      dim.push(a.x, a.y, a.z, na.x, na.y, na.z);
      dim.push(b.x, b.y, b.z, nb.x, nb.y, nb.z);
      dim.push(na.x, na.y, na.z, nb.x, nb.y, nb.z);
      const dir = nb.clone().sub(na).normalize();
      for (const p of [na, nb]) {
        const u = dir.clone().multiplyScalar(1.9).addScaledVector(n, 1.9);
        dim.push(p.x - u.x, p.y - u.y, p.z - u.z, p.x + u.x, p.y + u.y, p.z + u.z);
      }
      const sprite = textSprite(label, 5.2);
      sprite.position.copy(na.clone().add(nb).multiplyScalar(0.5)).add(labelOffset);
      sprite.material.color.copy(readPalette().text3);
      this.parts.labels.push(sprite);
      g.add(sprite);
    };

    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const BACK = -HD;
    addDim(V(-HW, -1.5, F), V(HW, -1.5, F), V(0, 0, 11), "96.0", V(0, -4.6, 0));
    addDim(V(HW, -7, BACK), V(HW, -7, F), V(11, 0, 0), "64.0", V(0, -4.4, 0));
    addDim(V(HW, 0, BACK), V(HW, M.h, BACK), V(13, 0, 0), "34.0", V(2.2, 0, 0));

    const dimGeo = new THREE.BufferGeometry();
    dimGeo.setAttribute("position", new THREE.Float32BufferAttribute(dim, 3));
    this.dimLines = new THREE.LineSegments(dimGeo, this.mats.dim);
    g.add(this.dimLines);

    /* ---------- 바닥: 도면 그리드 + 접지 그림자 */
    this.grid = floorGrid(430, 10, 0.48);
    this.grid.position.y = -1.8;
    g.add(this.grid);

    this.shadow = contactShadow(180, 140, 0.5);
    this.shadow.position.y = -1;
    g.add(this.shadow);

    /* ---------- 카메라가 담을 범위 (치수 콜아웃 포함) */
    this.bounds.set(
      new THREE.Vector3(-52, -11, -34),
      new THREE.Vector3(68, 54, 46)
    );
  }

  applyTheme() {
    const pal = readPalette();
    const flip = pal.dark;
    const tone = (dark, light) => new THREE.Color(flip ? dark : light);
    const mat = this.mats;

    // 반투명 PETG: 밝은 테마에서는 서리 낀 회녹색, 어두운 테마에서는 유리
    mat.shell.color.copy(tone(0x8fa2a7, 0xc7d2c9));
    mat.shell.opacity = flip ? 0.34 : 0.4;
    mat.lid.color.copy(tone(0x74888f, 0xd6e0d6));
    mat.lid.opacity = flip ? 0.46 : 0.48;
    mat.edge.color.copy(tone(0xa9b8bc, 0x5f6d68));
    mat.edge.opacity = flip ? 0.6 : 0.58;
    mat.seam.color.copy(pal.text3);
    mat.seam.opacity = flip ? 0.6 : 0.55;
    mat.dim.color.copy(pal.text3);
    mat.dim.opacity = flip ? 0.55 : 0.5;
    mat.metal.color.copy(tone(0x98a7ac, 0xc4cec8));
    mat.dark.color.copy(tone(0x14191b, 0x2e3438));
    mat.rubber.color.copy(tone(0x0f1314, 0x333a3f));
    mat.board.color.copy(tone(0x235a3d, 0x2a7449));
    mat.glass.color.copy(tone(0x0c1112, 0x1b2124));
    mat.cable.color.copy(tone(0x1a1f21, 0x2a3134));
    mat.seal.color.copy(pal.accent).lerp(tone(0x0f1a14, 0x1d5c3a), flip ? 0.14 : 0.44);
    mat.seal.emissive.copy(pal.accent).multiplyScalar(flip ? 0.24 : 0.05);
    for (const led of this.leds) {
      led.color.copy(pal.accent);
      led.emissive.copy(pal.accent);
    }
    this.shadow.material.color.copy(pal.text);
    this.shadow.material.opacity = flip ? 0.55 : 0.24;
    this.grid.material.color.copy(pal.text3);
    this.grid.material.opacity = flip ? 0.38 : 0.4;

    for (const label of this.parts.labels) label.material.color.copy(pal.text3);

    this.ambient.intensity = flip ? 0.5 : 0.7;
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
      targetYaw += Math.sin(now * 0.00032) * 0.24;
      targetPitch += Math.sin(now * 0.00025 + 1.2) * 0.045;
    }
    const k = REDUCE.matches ? 1 : damp(dt, this.dragging ? 90 : 220);
    this.yaw += (targetYaw - this.yaw) * k;
    this.pitch += (targetPitch - this.pitch) * k;
    this.model.rotation.set(this.pitch, this.yaw, 0, "YXZ");

    // 배터리 게이지가 천천히 차오르고, 버튼 LED가 숨쉬듯 깜빡인다
    const t = now * 0.001;
    const lit = REDUCE.matches ? 4 : 3 + Math.round((Math.sin(t * 0.55) + 1) * 0.5);
    for (let i = 0; i < this.leds.length - 1; i += 1) {
      const on = i < lit;
      const wave = REDUCE.matches ? 1 : 0.72 + 0.28 * Math.sin(t * 1.1 - i * 0.7);
      this.leds[i].emissiveIntensity = on ? 1.15 * wave : 0.1;
    }
    this.btnLedMat.emissiveIntensity = REDUCE.matches ? 0.8 : 0.55 + 0.4 * (Math.sin(t * 1.6) + 1) * 0.5;

    this.render();
  }
}

/* ---------------------------------------------------------- 02 gripper --- */

/*
   02 카드는 "같은 손목, 다른 두 손가락"의 비교다.
   왼쪽  — 누구나 아는 2핑거 그리퍼. 평행하게 내려온 두 손가락 끝이 안쪽으로 꺾여
            원통 부품을 곧게 물고, 물면 부품이 살짝 들린다.
   오른쪽 — 비대칭 X자 링크가 이어진 가위형 손가락. 와이어를 당기면 마디가 한쪽으로
            활처럼 굽어 내려와, 고정 죠와 함께 얇은 판을 눌러 쥔다.
*/

const GRIP = {
  std: {
    fingerX: 11.4,   // 닫혔을 때 손가락 중심
    openX: 5.0,      // 열릴 때 바깥으로 미는 거리
    knuckleY: 21.5,
    distal: 7.4,
    distalDeg: 32
  },
  link: {
    rootX: 10,
    rootY: 35.5,
    segLen: 7.2,
    segs: 4,
    bend: [0, 5, 12, 20]  // 관절마다 더해지는 굽힘(도)
  }
};

class GripperPanel extends Panel {
  constructor(canvas) {
    super(canvas, { fov: 25, focus: 0.95, pad: 1 });
    this.host = canvas.closest(".bento-stage") || canvas;
    this.view.set(0.14, 0.22, 0.96).normalize();

    this.yaw = -0.04;
    this.pitch = 0.02;
    this.aimYaw = this.yaw;
    this.aimPitch = this.pitch;
    this.dragging = false;
    this.lastTouch = -1e9;

    this.grip = REDUCE.matches ? 1 : 0;
    this.manualUntil = 0;
    this.startedAt = -1;

    this.build();
    this.applyTheme();
    this.bindPointer();
  }

  build() {
    const g = this.model;
    const M = (this.mats = {
      body: new THREE.MeshStandardMaterial({ metalness: 0.18, roughness: 0.56 }),
      metal: new THREE.MeshStandardMaterial({ metalness: 0.84, roughness: 0.26 }),
      dark: new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.6 }),
      link: new THREE.MeshStandardMaterial({ metalness: 0.5, roughness: 0.34 }),
      jaw: new THREE.MeshStandardMaterial({ metalness: 0.36, roughness: 0.42 }),
      part: new THREE.MeshStandardMaterial({ metalness: 0.72, roughness: 0.3 }),
      accent: new THREE.MeshStandardMaterial({ metalness: 0.24, roughness: 0.5 }),
      pad: new THREE.MeshStandardMaterial({ metalness: 0.04, roughness: 0.76 }),
      sheet: new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.66 }),
      rubber: new THREE.MeshStandardMaterial({ metalness: 0.06, roughness: 0.82 }),
      edge: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 }),
      wire: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.85 })
    });

    const at = (mesh, x, y, z) => {
      mesh.position.set(x, y, z);
      return mesh;
    };

    /* ================= 공통: 손목 플랜지 + 손바닥 ================= */
    const wrist = (parent) => {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.2, 2.6, 44), M.metal);
      parent.add(at(flange, 0, 53, 0));
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + 0.26;
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.9, 12), M.dark);
        parent.add(at(bolt, Math.cos(a) * 9.1, 54.6, Math.sin(a) * 9.1));
      }
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.4, 7, 40), M.body);
      parent.add(at(neck, 0, 48.2, 0));
      const palmGeo = slabGeometry(30, 9, 21, 3.2);
      const palm = new THREE.Mesh(palmGeo, M.body);
      parent.add(at(palm, 0, 40.5, 0));
      parent.add(at(edgesOf(palmGeo, M.edge, 40), 0, 40.5, 0));
    };

    /* ================= 왼쪽: 표준 2핑거 그리퍼 ================= */
    const L = new THREE.Group();
    L.position.x = -32;
    g.add(L);

    const plinthGeo = extrudeUp(planShape(50, 38, 5), 4);
    L.add(new THREE.Mesh(plinthGeo, M.rubber));
    L.add(edgesOf(plinthGeo, M.edge, 26));

    // 집히는 부품: 원통 + 초록 링 + 캡
    this.part = new THREE.Group();
    this.part.position.set(0, 4, 0);
    L.add(this.part);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(6.1, 6.1, 21, 44), M.part);
    this.part.add(at(barrel, 0, 10.5, 0));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(6.65, 6.65, 2.4, 44), M.accent);
    this.part.add(at(ring, 0, 17.3, 0));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 2.2, 36), M.dark);
    this.part.add(at(cap, 0, 22.1, 0));
    const capRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.32, 8, 34), M.metal);
    capRing.rotation.x = Math.PI / 2;
    this.part.add(at(capRing, 0, 23.2, 0));

    wrist(L);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(26, 2.4, 15), M.dark);
    L.add(at(rail, 0, 34, 0));

    this.std = [];
    for (const k of [-1, 1]) {
      const finger = new THREE.Group();
      L.add(finger);

      const carriage = new THREE.Mesh(new THREE.BoxGeometry(9.4, 4.6, 14.4), M.dark);
      finger.add(at(carriage, 0, 31.4, 0));

      const proxGeo = slabGeometry(6.2, GRIP.std.knuckleY - 12, 13, 2.6);
      const proxY = GRIP.std.knuckleY + (GRIP.std.knuckleY - 12) / 2;
      const prox = new THREE.Mesh(proxGeo, M.jaw);
      finger.add(at(prox, 0, proxY, 0));
      finger.add(at(edgesOf(proxGeo, M.edge, 42), 0, proxY, 0));

      const proxPad = new THREE.Mesh(new THREE.BoxGeometry(2, 6.4, 9.6), M.pad);
      finger.add(at(proxPad, -k * 4.1, proxY, 0));

      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 14.8, 18), M.dark);
      knuckle.rotation.x = Math.PI / 2;
      finger.add(at(knuckle, 0, GRIP.std.knuckleY, 0));
      for (const z of [-7.6, 7.6]) {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.8, 14), M.metal);
        hub.rotation.x = Math.PI / 2;
        finger.add(at(hub, 0, GRIP.std.knuckleY, z));
      }

      const distal = new THREE.Group();
      distal.position.y = GRIP.std.knuckleY;
      distal.rotation.z = -k * THREE.MathUtils.degToRad(GRIP.std.distalDeg);
      finger.add(distal);

      const dGeo = slabGeometry(5.4, GRIP.std.distal, 10.6, 2.4);
      distal.add(at(new THREE.Mesh(dGeo, M.jaw), 0, -GRIP.std.distal / 2, 0));
      distal.add(at(edgesOf(dGeo, M.edge, 42), 0, -GRIP.std.distal / 2, 0));

      const tip = new THREE.Mesh(new THREE.BoxGeometry(5, 2.8, 9.2), M.pad);
      distal.add(at(tip, 0, -GRIP.std.distal + 0.5, 0));

      this.std.push({ k, group: finger });
    }

    /* ================= 오른쪽: 비대칭 X자 링크 그리퍼 ================= */
    const R = new THREE.Group();
    R.position.x = 32;
    g.add(R);

    R.add(new THREE.Mesh(extrudeUp(planShape(50, 38, 5), 3.2), M.rubber));

    // 판을 받쳐 둔 지그
    const jig = new THREE.Mesh(new THREE.BoxGeometry(16, 4, 14), M.dark);
    R.add(at(jig, -8, 6, 0));

    // 눌려 쥐이는 얇은 판
    this.sheet = new THREE.Mesh(new THREE.BoxGeometry(30, 0.8, 20), M.sheet);
    this.sheet.position.set(-9, 8.4, 0);
    R.add(this.sheet);
    const sheetEdge = edgesOf(new THREE.BoxGeometry(30, 0.8, 20), M.edge, 40);
    sheetEdge.position.copy(this.sheet.position);
    R.add(sheetEdge);

    wrist(R);

    const root = new THREE.Mesh(new THREE.BoxGeometry(26, 4, 12), M.dark);
    R.add(at(root, 0, 35, 0));

    // 고정 죠 — 링크 손가락과 마주 보는 짧은 쪽
    this.anvil = new THREE.Group();
    this.anvil.position.set(-10, 35.5, 0);
    this.anvil.rotation.z = 0.1;   // 판 쪽으로 살짝 모이는 고정 죠
    R.add(this.anvil);
    const anvilGeo = slabGeometry(4.8, 26.4, 12, 2.4);
    this.anvil.add(at(new THREE.Mesh(anvilGeo, M.jaw), 0, -13.2, 0));
    this.anvil.add(at(edgesOf(anvilGeo, M.edge, 42), 0, -13.2, 0));
    const anvilPad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2, 9.4), M.pad);
    this.anvil.add(at(anvilPad, 0, -25.4, 0));

    // 와이어를 감는 드럼
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 5.4, 24), M.metal);
    drum.rotation.x = Math.PI / 2;
    R.add(at(drum, 0, 43, 8.4));
    const drumHub = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 6, 14), M.dark);
    drumHub.rotation.x = Math.PI / 2;
    R.add(at(drumHub, 0, 43, 8.4));

    this.chain = this.buildChain(R, 1);

    /* ---------- 그림자 ---------- */
    this.shadow = contactShadow(118, 92, 0.4);
    this.shadow.position.y = -0.6;
    g.add(this.shadow);

    this.bounds.set(
      new THREE.Vector3(-60, -2, -20),
      new THREE.Vector3(60, 57, 22)
    );
  }

  /** 비대칭 X자 링크 여섯 마디가 이어진 손가락 하나. */
  buildChain(parent, sign) {
    const C = GRIP.link;
    const M = this.mats;
    const chain = { sign, mods: [] };

    for (let i = 0; i < C.segs; i += 1) {
      const spine = new THREE.Mesh(slabGeometry(C.segLen + 3.4, 5, 5.6, 2.2), M.link);
      parent.add(spine);

      // 교차하는 짧은 링크는 길이가 마디마다 달라 x로 늘려 쓴다
      const cross = new THREE.Mesh(slabGeometry(1, 4.2, 4, 1.8), M.jaw);
      parent.add(cross);

      const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 9.4, 18), M.metal);
      pin.rotation.x = Math.PI / 2;
      parent.add(pin);

      const mod = { spine, cross, pin };
      if (i === C.segs - 1) {
        const pad = new THREE.Mesh(slabGeometry(6.4, 1.8, 8.8, 0.9), M.pad);
        parent.add(pad);
        mod.pad = pad;
      }
      if (i === C.segs - 1) {
        const tip = new THREE.Mesh(slabGeometry(6.2, 3, 8, 1.5), M.pad);
        parent.add(tip);
        mod.tip = tip;
      }
      chain.mods.push(mod);
    }

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(36), 3));
    const wire = new THREE.Line(wireGeo, this.mats.wire);
    parent.add(wire);
    chain.wire = wire;

    return chain;
  }

  /** 이번 프레임의 굽힘(grip 0~1)만큼 마디를 접어 다시 세운다. */
  updateChain(chain, bend) {
    const C = GRIP.link;
    const sign = chain.sign;
    let x = sign * C.rootX;
    let y = C.rootY;
    let acc = 0;
    const joints = [{ x, y }];
    const normals = [null];

    for (let i = 0; i < C.segs; i += 1) {
      acc += C.bend[i] * bend;
      const a = -Math.PI / 2 - sign * THREE.MathUtils.degToRad(acc);
      const nx = x + Math.cos(a) * C.segLen;
      const ny = y + Math.sin(a) * C.segLen;
      const mod = chain.mods[i];

      mod.spine.position.set((x + nx) / 2, (y + ny) / 2, -1.8);
      mod.spine.rotation.z = a;

      // 마디마다 짧은 링크가 반대쪽으로 비껴 걸려 X자로 교차한다
      const dx = nx - x;
      const dy = ny - y;
      const len = Math.hypot(dx, dy) || 1;
      const px = -dy / len;
      const py = dx / len;
      const side = i % 2 === 0 ? 1 : -1;
      const ax = x + px * 2.8 * side;
      const ay = y + py * 2.8 * side;
      const bx = nx - px * 2.8 * side;
      const by = ny - py * 2.8 * side;
      mod.cross.position.set((ax + bx) / 2, (ay + by) / 2, 2.1);
      mod.cross.rotation.z = Math.atan2(by - ay, bx - ax);
      mod.cross.scale.x = Math.hypot(bx - ax, by - ay) || 1;

      mod.pin.position.set(x, y, 0);

      // 판 쪽(안쪽)으로만 패드를 붙인다
      const inw = px * sign < 0 ? 1 : -1;
      if (mod.pad) {
        mod.pad.position.set((x + nx) / 2 + px * inw * 2.2, (y + ny) / 2 + py * inw * 2.2, 0);
        mod.pad.rotation.z = a;
      }
      if (mod.tip) {
        mod.tip.position.set(nx + Math.cos(a) * 1.4, ny + Math.sin(a) * 1.4, 0);
        mod.tip.rotation.z = a;
      }

      x = nx;
      y = ny;
      joints.push({ x, y });
      normals.push({ x: -px * inw, y: -py * inw });
    }

    // 와이어: 드럼에서 마디 바깥 모서리를 타고 손끝까지
    const pos = chain.wire.geometry.attributes.position;
    let n = 0;
    const put = (px, py, pz) => {
      pos.setXYZ(n, px, py, pz);
      n += 1;
    };
    put(sign * 1.4, 43, 8.8);
    put(sign * 5.6, 38, 5.2);
    for (let i = 1; i < joints.length; i += 1) {
      const nrm = normals[i] || normals[i - 1];
      put(joints[i].x + nrm.x * 2.9, joints[i].y + nrm.y * 2.9, 4.8);
    }
    put(joints[joints.length - 1].x, joints[joints.length - 1].y, 4.8);
    pos.needsUpdate = true;
    chain.wire.geometry.setDrawRange(0, n);
  }

  applyTheme() {
    const pal = readPalette();
    const flip = pal.dark;
    const tone = (dark, light) => new THREE.Color(flip ? dark : light);
    const mat = this.mats;

    mat.body.color.copy(tone(0x3a444a, 0xdfe6df));
    mat.metal.color.copy(tone(0x9dabaf, 0xaebbb6));
    mat.dark.color.copy(tone(0x1b2124, 0x8d9b94));
    mat.link.color.copy(tone(0x4ade80, 0x2f9e63));
    mat.link.emissive.copy(pal.accent).multiplyScalar(flip ? 0.22 : 0.05);
    mat.jaw.color.copy(tone(0x8d9c9f, 0xc3cfc9));
    mat.part.color.copy(tone(0x8ea6a6, 0xd7e0da));
    mat.accent.color.copy(pal.accent).lerp(tone(0x2a3236, 0xffffff), flip ? 0.1 : 0.24);
    mat.accent.emissive.copy(pal.accent).multiplyScalar(flip ? 0.16 : 0.03);
    mat.pad.color.copy(pal.accent).lerp(tone(0x2a3236, 0xffffff), flip ? 0.14 : 0.26);
    mat.sheet.color.copy(tone(0xb8c4bd, 0xf1f4ef));
    mat.rubber.color.copy(tone(0x232a2d, 0x39424a));
    mat.wire.color.copy(pal.text3);
    mat.edge.color.copy(pal.text3);
    mat.edge.opacity = flip ? 0.5 : 0.4;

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
      this.aimYaw = clamp(this.aimYaw + dx * 0.006, -0.5, 0.45);
      this.aimPitch = clamp(this.aimPitch + dy * 0.0045, -0.12, 0.3);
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
      this.manualUntil = performance.now() + 2600;
      wake();
    });
  }

  /** 열고 → 물고 → 잠시 쥐고 → 놓는 한 호흡. */
  target(now) {
    if (now < this.manualUntil) return 1;
    if (this.startedAt < 0) this.startedAt = now;

    const phases = [
      { dur: 1200, grip: 0 },
      { dur: 1100, grip: 1 },
      { dur: 2400, grip: 1 },
      { dur: 1100, grip: 0 }
    ];
    const total = phases.reduce((sum, p) => sum + p.dur, 0);
    let t = (now - this.startedAt) % total;
    for (let i = 0; i < phases.length; i += 1) {
      const phase = phases[i];
      if (t < phase.dur) {
        const prev = phases[(i - 1 + phases.length) % phases.length];
        const k = smooth(t / Math.min(phase.dur, 900));
        return prev.grip + (phase.grip - prev.grip) * k;
      }
      t -= phase.dur;
    }
    return 0;
  }

  frame(now, dt) {
    if (this.startedAt < 0) this.startedAt = now;
    const goal = REDUCE.matches ? 1 : this.target(now);
    this.grip += (goal - this.grip) * (REDUCE.matches ? 1 : damp(dt, 120));

    const g = this.grip;
    const lift = smooth((g - 0.55) / 0.45);

    /* ---- 왼쪽: 두 죠가 나란히 여닫힌다 ---- */
    for (const f of this.std) {
      f.group.position.x = f.k * (GRIP.std.fingerX + GRIP.std.openX * (1 - g));
    }
    this.part.position.y = 4 + lift * 1.2;

    /* ---- 오른쪽: 링크 마디가 굽어 판을 눌러 쥔다 ---- */
    // 쉬는 자세에서도 살짝 굽어 있어, 링크 그리퍼로 바로 읽힌다
    this.updateChain(this.chain, 0.3 + 0.7 * g);
    this.anvil.position.y = 35.5 - lift * 0.8;

    /* ---- 회전 ---- */
    const idle = !this.dragging && now - this.lastTouch > 2400;
    let targetYaw = this.aimYaw;
    let targetPitch = this.aimPitch;
    if (idle && !REDUCE.matches) {
      targetYaw += Math.sin(now * 0.00028) * 0.1;
      targetPitch += Math.sin(now * 0.00022 + 0.6) * 0.016;
    }
    const rot = REDUCE.matches ? 1 : damp(dt, this.dragging ? 90 : 240);
    this.yaw += (targetYaw - this.yaw) * rot;
    this.pitch += (targetPitch - this.pitch) * rot;
    this.model.rotation.set(this.pitch, this.yaw, 0, "YXZ");

    this.render();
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
