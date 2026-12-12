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
      const sprite = textSprite(label, 4.2);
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
      new THREE.Vector3(-54, -16, -36),
      new THREE.Vector3(70, 55, 48)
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

const G = {
  // 왼쪽 — 가위승강기
  baseY: 10.4,      // 하부 핀 높이
  link: 58,         // 링크 길이
  plane: 5.5,       // 두 링크 평면의 간격 절반
  riseMin: 28,      // 접혔을 때 (용지 3 mm 위)
  riseMax: 44,      // 펴졌을 때
  hang: 28.1,       // 상부 핀 → 누름판 밑면
  paperTop: 7.3,
  // 오른쪽 — 2핑거·13° 사이드 그리퍼
  travel: 4.6       // 죠 개폐 거리
};

class GripperPanel extends Panel {
  constructor(canvas) {
    super(canvas, { fov: 25, focus: 0.94, pad: 1 });
    this.host = canvas.closest(".bento-stage") || canvas;
    this.view.set(0.18, 0.24, 0.95).normalize();
    this.stateEl = document.getElementById("gripper-state");
    this.gapEl = document.getElementById("lift-gap");
    this.forceEl = document.getElementById("grip-force");

    this.yaw = -0.05;
    this.pitch = 0.02;
    this.aimYaw = this.yaw;
    this.aimPitch = this.pitch;
    this.dragging = false;
    this.lastTouch = -1e9;

    this.lift = REDUCE.matches ? 0 : 1;  // 0 → 용지 3 mm 위로 눌림, 1 → 들림
    this.grip = REDUCE.matches ? 1 : 0;  // 0 → 열림, 1 → 13° 패드로 물림
    this.manualUntil = 0;
    this.startedAt = -1;
    this.lastText = "";

    this.build();
    this.applyTheme();
    this.bindPointer();
  }

  build() {
    const g = this.model;
    const Z = G;

    this.mats = {
      body: new THREE.MeshStandardMaterial({ metalness: 0.18, roughness: 0.58 }),
      metal: new THREE.MeshStandardMaterial({ metalness: 0.82, roughness: 0.28 }),
      dark: new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.6 }),
      link: new THREE.MeshStandardMaterial({ metalness: 0.52, roughness: 0.32 }),
      jaw: new THREE.MeshStandardMaterial({ metalness: 0.34, roughness: 0.44 }),
      pad: new THREE.MeshStandardMaterial({ metalness: 0.04, roughness: 0.74 }),
      paper: new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.92 }),
      rubber: new THREE.MeshStandardMaterial({ metalness: 0.08, roughness: 0.78 }),
      edge: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.5 }),
      wire: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.8 })
    };

    /* ================= 왼쪽: 가위승강기 ================= */
    const L = new THREE.Group();
    L.position.x = -31;
    g.add(L);

    // 검은 스테이지 위 흰 용지 — 눌림 동작이 대비로 읽히게
    const plinthGeo = extrudeUp(planShape(54, 38, 3), 7);
    const plinth = new THREE.Mesh(plinthGeo, this.mats.rubber);
    L.add(plinth);
    L.add(edgesOf(plinthGeo, this.mats.edge, 26));

    const paperGeo = new THREE.BoxGeometry(44, 0.3, 24);
    const paper = new THREE.Mesh(paperGeo, this.mats.paper);
    paper.position.set(0, 7.15, 6);
    L.add(paper);
    const paperEdges = edgesOf(paperGeo, this.mats.edge, 30);
    paperEdges.position.copy(paper.position);
    L.add(paperEdges);
    for (let i = 0; i < 3; i += 1) {
      const rule = new THREE.Mesh(new THREE.BoxGeometry(30, 0.08, 0.5), this.mats.dark);
      rule.position.set(0, 7.33, 0 + i * 5);
      L.add(rule);
    }

    // 하부 레일 (핀이 미끄러지는 홈)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(50, 3.4, 14), this.mats.body);
    rail.position.set(0, 8.7, -11);
    L.add(rail);
    for (const s of [-1, 1]) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(44, 0.6, 2.2), this.mats.metal);
      slot.position.set(0, 10.45, -11 + s * 4.6);
      L.add(slot);
    }

    // X자 링크 4개 + 핀
    this.links = [];
    this.pins = [];
    const linkGeo = new THREE.BoxGeometry(Z.link, 7, 3.4);
    const pinGeo = new THREE.CylinderGeometry(2.9, 2.9, 6.4, 14);
    for (const pz of [-Z.plane, Z.plane]) {
      for (const sign of [-1, 1]) {
        const link = new THREE.Mesh(linkGeo, this.mats.link);
        link.position.z = -11 + pz;
        L.add(link);
        this.links.push({ mesh: link, sign, z: -11 + pz });
      }
      for (const side of [-1, 1]) {
        for (const end of [0, 1]) {
          const pin = new THREE.Mesh(pinGeo, this.mats.metal);
          pin.rotation.x = Math.PI / 2;
          pin.position.z = -11 + pz;
          L.add(pin);
          this.pins.push({ mesh: pin, z: -11 + pz, side, end });
        }
      }
    }

    // 중앙 조인트 축
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 14, 16), this.mats.metal);
    joint.rotation.x = Math.PI / 2;
    joint.position.z = -11;
    L.add(joint);
    this.joint = joint;

    // 도르래 · 와이어 · 복귀 스프링
    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 4.4, 22), this.mats.dark);
    pulley.rotation.x = Math.PI / 2;
    pulley.position.set(-18, 15, -16);
    L.add(pulley);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 5.2, 14), this.mats.metal);
    hub.rotation.x = Math.PI / 2;
    hub.position.copy(pulley.position);
    L.add(hub);

    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    this.wire = new THREE.Line(wireGeo, this.mats.wire);
    L.add(this.wire);

    const springGeo = helixGeometry(2.6, 12, 6, 0.55);
    this.spring = new THREE.Mesh(springGeo, this.mats.metal);
    this.spring.position.set(16, Z.baseY, -16);
    L.add(this.spring);

    // 상판 + 캔틸레버 누름 헤드
    this.carriage = new THREE.Group();
    L.add(this.carriage);
    const beamGeo = new THREE.BoxGeometry(48, 4.4, 12);
    const beam = new THREE.Mesh(beamGeo, this.mats.jaw);
    beam.position.set(0, 2.2, -9);
    this.carriage.add(beam);
    const beamEdges = edgesOf(beamGeo, this.mats.edge, 30);
    beamEdges.position.copy(beam.position);
    this.carriage.add(beamEdges);
    for (const s of [-1, 1]) {
      const gusset = new THREE.Mesh(new THREE.BoxGeometry(4, 7, 11), this.mats.jaw);
      gusset.position.set(s * 20, -2.8, -7);
      this.carriage.add(gusset);
    }

    this.head = new THREE.Group();
    this.carriage.add(this.head);
    this.bracket = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 8), this.mats.jaw);
    this.head.add(this.bracket);
    const rib = new THREE.Mesh(new THREE.BoxGeometry(5, 1, 12), this.mats.metal);
    rib.rotation.x = -0.62;
    this.rib = rib;
    this.head.add(rib);

    const plateGeo = new THREE.BoxGeometry(28, 3, 16);
    const plate = new THREE.Mesh(plateGeo, this.mats.jaw);
    plate.position.set(0, -1.5, 0);
    this.head.add(plate);
    const plateEdges = edgesOf(plateGeo, this.mats.edge, 30);
    plateEdges.position.copy(plate.position);
    this.head.add(plateEdges);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(24, 1.2, 13), this.mats.pad);
    pad.position.set(0, -3.6, 0);
    this.head.add(pad);

    // 헤드가 내려올 때 용지에 드리우는 그림자
    this.headShadow = contactShadow(30, 22, 0.3);
    this.headShadow.position.set(0, 7.36, 6);
    L.add(this.headShadow);

    /* ================= 오른쪽: 2핑거 사이드 그리퍼 ================= */
    const R = new THREE.Group();
    R.position.x = 31;
    R.rotation.y = -0.22;
    g.add(R);

    // 얇은 받침판
    const baseGeo = extrudeUp(planShape(60, 26, 3), 2.4);
    const base = new THREE.Mesh(baseGeo, this.mats.rubber);
    R.add(base);
    R.add(edgesOf(baseGeo, this.mats.edge, 26));

    // 5 kg 아령은 눕혀 두고, 두 죠가 가운데 봉을 위에서 집는다
    this.dumbbell = new THREE.Group();
    R.add(this.dumbbell);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 40, 20), this.mats.metal);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 11.4;
    this.dumbbell.add(bar);
    for (const x of [-17, 17]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 7, 28), this.mats.rubber);
      disc.rotation.z = Math.PI / 2;
      disc.position.set(x, 11.4, 0);
      this.dumbbell.add(disc);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 7.8, 22), this.mats.metal);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(x, 11.4, 0);
      this.dumbbell.add(hub);
    }

    // 손바닥 판 — 두 죠가 여기서 내려온다
    const palmGeo = new THREE.BoxGeometry(26, 4, 16);
    const palm = new THREE.Mesh(palmGeo, this.mats.metal);
    palm.position.set(0, 34, 0);
    R.add(palm);
    const palmEdges = edgesOf(palmGeo, this.mats.edge, 30);
    palmEdges.position.copy(palm.position);
    R.add(palmEdges);

    // 손목 몸체 (얇게 — 두꺼운 박스로 보이지 않게)
    const bodyGeo = new THREE.BoxGeometry(18, 12, 18);
    const body = new THREE.Mesh(bodyGeo, this.mats.rubber);
    body.position.set(0, 42, -1);
    R.add(body);
    const bodyEdges = edgesOf(bodyGeo, this.mats.edge, 30);
    bodyEdges.position.copy(body.position);
    R.add(bodyEdges);
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(22, 4, 20), this.mats.jaw);
    shoulder.position.set(0, 48, -1);
    R.add(shoulder);
    const flange = new THREE.Mesh(new THREE.BoxGeometry(28, 3, 22), this.mats.metal);
    flange.position.set(0, 51.5, -1);
    R.add(flange);

    // 웜 · 헬리컬 기어
    const gear = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 4.4, 26), this.mats.metal);
    gear.rotation.x = Math.PI / 2;
    gear.position.set(0, 42, -12);
    R.add(gear);
    const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 3.4, 2), this.mats.metal, 14);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 5.6, 42 + Math.sin(a) * 5.6, -12);
      dummy.rotation.set(0, 0, a + 0.22);
      dummy.updateMatrix();
      teeth.setMatrixAt(i, dummy.matrix);
    }
    R.add(teeth);
    const worm = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 11, 14), this.mats.metal);
    worm.rotation.z = Math.PI / 2;
    worm.position.set(0, 46, -9.5);
    R.add(worm);
    const wormThread = new THREE.Mesh(helixGeometry(2.8, 9, 5, 0.45), this.mats.dark);
    wormThread.rotation.z = Math.PI / 2;
    wormThread.position.set(-4.5, 46, -9.5);
    R.add(wormThread);

    // 배선
    const loomPts = [
      new THREE.Vector3(8, 49, -8),
      new THREE.Vector3(13, 54, -12),
      new THREE.Vector3(10, 58, -15)
    ];
    R.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loomPts), 24, 0.8, 6, false), this.mats.dark));

    // 두 죠가 달린 캐리지
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(21, 3.4, 14), this.mats.dark);
    carriage.position.set(0, 32.3, 0);
    R.add(carriage);

    // 두 죠: 세로 핑거 + 13° 패드가 봉을 양쪽에서 문다
    this.jaws = [];
    for (const k of [-1, 1]) {
      const jaw = new THREE.Group();
      R.add(jaw);

      const finger = new THREE.Mesh(new THREE.BoxGeometry(6, 28, 13), this.mats.jaw);
      finger.position.set(k * 8, 20, 0);
      jaw.add(finger);
      const fingerEdges = edgesOf(new THREE.BoxGeometry(6, 28, 13), this.mats.edge, 30);
      fingerEdges.position.copy(finger.position);
      jaw.add(fingerEdges);

      const pad = new THREE.Mesh(new THREE.BoxGeometry(5, 15, 11), this.mats.pad);
      pad.position.set(k * 5.6, 19, 0);
      pad.rotation.z = k * THREE.MathUtils.degToRad(-13);
      jaw.add(pad);

      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 14, 12), this.mats.metal);
      knuckle.rotation.x = Math.PI / 2;
      knuckle.position.set(k * 8, 33, 0);
      jaw.add(knuckle);

      this.jaws.push({ group: jaw, k });
    }

    /* ---------- 바닥 그림자 */
    this.shadow = contactShadow(180, 120, 0.46);
    this.shadow.position.y = -0.8;
    g.add(this.shadow);

    this.bounds.set(
      new THREE.Vector3(-60, -3, -22),
      new THREE.Vector3(54, 62, 20)
    );
  }

  applyTheme() {
    const pal = readPalette();
    const flip = pal.dark;
    const tone = (dark, light) => new THREE.Color(flip ? dark : light);
    const mat = this.mats;

    mat.body.color.copy(tone(0x3a444a, 0xdfe6df));
    mat.metal.color.copy(tone(0x9dabaf, 0xaebbb6));
    mat.dark.color.copy(tone(0x1b2124, 0x9dada5));
    mat.link.color.copy(tone(0x4ade80, 0x2f9e63));
    mat.link.emissive.copy(pal.accent).multiplyScalar(flip ? 0.22 : 0.05);
    mat.jaw.color.copy(tone(0x8d9c9f, 0xc3cfc9));
    mat.pad.color.copy(pal.accent).lerp(tone(0x2a3236, 0xffffff), flip ? 0.12 : 0.22);
    mat.paper.color.copy(tone(0xd8e0dc, 0xffffff));
    mat.rubber.color.copy(tone(0x232a2d, 0x39424a));
    mat.wire.color.copy(pal.text3);
    mat.edge.color.copy(pal.text3);
    mat.edge.opacity = flip ? 0.55 : 0.42;

    this.shadow.material.color.copy(pal.text);
    this.shadow.material.opacity = flip ? 0.5 : 0.2;
    this.headShadow.material.color.copy(pal.text);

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
      this.manualUntil = performance.now() + 2400;
      wake();
    });
  }

  /** 두 메커니즘을 한 호흡으로: 눌렀다 물고, 놓고, 다시 든다. */
  targets(now) {
    if (now < this.manualUntil) return { lift: 0, grip: 1 };
    if (this.startedAt < 0) this.startedAt = now;

    const phases = [
      { dur: 1500, lift: 1, grip: 0 },
      { dur: 1400, lift: 0, grip: 0 },
      { dur: 900, lift: 0, grip: 1 },
      { dur: 1900, lift: 0, grip: 1 },
      { dur: 900, lift: 0, grip: 0 },
      { dur: 1200, lift: 1, grip: 0 },
      { dur: 1200, lift: 1, grip: 0 }
    ];
    let t = (now - this.startedAt) % phases.reduce((sum, p) => sum + p.dur, 0);
    for (let i = 0; i < phases.length; i += 1) {
      const phase = phases[i];
      if (t < phase.dur) {
        const prev = phases[(i - 1 + phases.length) % phases.length];
        const k = smooth(t / Math.min(phase.dur, 900));
        return {
          lift: prev.lift + (phase.lift - prev.lift) * k,
          grip: prev.grip + (phase.grip - prev.grip) * k
        };
      }
      t -= phase.dur;
    }
    return { lift: 1, grip: 0 };
  }

  frame(now, dt) {
    if (this.startedAt < 0) this.startedAt = now;
    const target = REDUCE.matches
      ? { lift: this.lift, grip: this.grip }
      : this.targets(now);

    const ease = REDUCE.matches ? 1 : damp(dt, 150);
    this.lift += (target.lift - this.lift) * ease;
    this.grip += (target.grip - this.grip) * (REDUCE.matches ? 1 : damp(dt, 110));

    /* ---- 왼쪽: 가위 링크 */
    const rise = G.riseMin + (G.riseMax - G.riseMin) * this.lift;
    const pinY = G.baseY + rise;
    const halfSpan = Math.sqrt(Math.max(36, G.link * G.link - rise * rise)) / 2;
    const angle = Math.atan2(rise, halfSpan * 2);

    for (const link of this.links) {
      link.mesh.position.set(0, G.baseY + rise / 2, link.z);
      link.mesh.rotation.z = link.sign * angle;
    }
    for (const pin of this.pins) {
      pin.mesh.position.set(pin.side * halfSpan, pin.end === 0 ? G.baseY : pinY, pin.z);
    }
    this.joint.position.y = G.baseY + rise / 2;

    this.carriage.position.y = pinY;
    const headBottom = pinY - G.hang;
    this.head.position.set(0, headBottom + 3, 4);
    const bracketTop = pinY - 2;
    const bracketH = Math.max(2, bracketTop - (headBottom + 3));
    this.bracket.scale.y = bracketH;
    this.bracket.position.set(0, -bracketH / 2, -2.6);
    this.rib.scale.y = Math.max(0.4, bracketH / 7);
    this.rib.position.set(0, -bracketH * 0.62, -2.4);

    const wire = this.wire.geometry.attributes.position;
    wire.setXYZ(0, -18, 15, -16);
    wire.setXYZ(1, -11, G.baseY + rise * 0.55, -14);
    wire.setXYZ(2, halfSpan, G.baseY + 0.4, -14);
    wire.needsUpdate = true;
    this.spring.scale.y = clamp(1.1 - this.lift * 0.35, 0.6, 1.1);

    const gap = Math.max(0, headBottom - 7.3);
    const closeness = clamp(1 - gap / 20, 0, 1);
    this.headShadow.material.opacity = 0.3 * closeness;

    /* ---- 오른쪽: 두 죠 */
    for (const jaw of this.jaws) {
      jaw.group.position.x = jaw.k * (1 - this.grip) * G.travel;
    }
    this.dumbbell.position.y = this.grip * 3.2;

    /* ---- 회전 */
    const idle = !this.dragging && now - this.lastTouch > 2400;
    let targetYaw = this.aimYaw;
    let targetPitch = this.aimPitch;
    if (idle && !REDUCE.matches) {
      targetYaw += Math.sin(now * 0.00028) * 0.12;
      targetPitch += Math.sin(now * 0.00022 + 0.6) * 0.02;
    }
    const rot = REDUCE.matches ? 1 : damp(dt, this.dragging ? 90 : 240);
    this.yaw += (targetYaw - this.yaw) * rot;
    this.pitch += (targetPitch - this.pitch) * rot;
    this.model.rotation.set(this.pitch, this.yaw, 0, "YXZ");

    /* ---- 수치 */
    const force = this.grip * 19.6;
    const text = gap.toFixed(1) + " mm|" + force.toFixed(1) + " N";
    if (text !== this.lastText) {
      this.lastText = text;
      if (this.gapEl) this.gapEl.textContent = gap.toFixed(1) + " mm";
      if (this.forceEl) this.forceEl.textContent = force.toFixed(1) + " N";
    }
    if (this.stateEl) this.stateEl.classList.toggle("is-hot", this.grip > 0.55 && this.lift < 0.3);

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
