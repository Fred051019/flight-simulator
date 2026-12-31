/** cockpit/kit.js — 座艙組裝工具：面板、按鍵、顯示器圖集。座標以飛行員眼睛為原點，單位公尺，前方為 -Z */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ATLAS_W = 2048, ATLAS_H = 1024;

/** 皮紋塑料的細顆粒與磨損 */
function grainTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), d = g.createImageData(256, 256);
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.data.length; i += 4) { const v = 232 + r() * 20; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.12})`; g.lineWidth = 0.6 + r(); g.beginPath(); const x = r() * 256, y = r() * 256; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

export class CockpitKit {
  constructor() {
    this.group = new THREE.Group();
    this.canvas = document.createElement('canvas');
    this.canvas.width = ATLAS_W; this.canvas.height = ATLAS_H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.screenMaterial = new THREE.MeshBasicMaterial({ map: this.texture });
    this.overlayMaterial = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false });
    this.owned = [];
    this.grain = grainTexture();
  }

  /** 清空並準備下一個機型 */
  begin(shadow) {
    for (const o of this.owned) o.dispose();
    this.owned = [];
    this.group.clear();
    this.screens = [];
    this.moving = [];
    this.grips = {};                             // 飛行員雙手的位置：{ right, left }，見 render/crew/PilotFigure.js
    this.shadow = shadow;
    this.cursor = { x: 0, y: 0, row: 0 };
    this.ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
    this.mats = {};
  }

  /** 面板座標系：在 fn 內建立的零件都以此面板的中心與傾角為基準（x 向右、y 沿面板向上、z 朝飛行員） */
  frame([x, y, z], { rx = 0, ry = 0, rz = 0 } = {}, fn) {
    const node = new THREE.Group(), up = this.group;
    node.position.set(x, y, z); node.rotation.set(rx, ry, rz, 'YXZ'); up.add(node);
    this.group = node;
    try { fn?.(node); } finally { this.group = up; }
    return node;
  }

  /** 建立完成後，把不會動的零件依材質合併，減少繪製次數 */
  finish() {
    this.group.updateMatrixWorld(true);
    const inv = this.group.matrixWorld.clone().invert(), sets = new Map(), M = new THREE.Matrix4();
    const walk = (o) => {
      if (o.userData.live || o.userData.moving) return;
      if (o.isMesh && !o.material.transparent && !Array.isArray(o.material)) { if (!sets.has(o.material)) sets.set(o.material, []); sets.get(o.material).push(o); }
      for (const c of o.children) walk(c);
    };
    walk(this.group);
    for (const [material, list] of sets) {
      if (list.length < 2) continue;
      const parts = list.map((m) => {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
        return g.applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld));
      });
      const g = mergeGeometries(parts);
      for (const q of parts) q.dispose();
      if (!g) continue;
      for (const m of list) { m.removeFromParent(); m.geometry.dispose(); }
      this.add(g, material);
    }
  }

  /** 亮度下限 glow 模擬艙內泛光，避免背光時全黑 */
  mat(color, roughness = 0.85, metalness = 0.05, glow = 0.3) {
    const key = `${color}|${roughness}|${metalness}|${glow}`;
    if (!this.mats[key]) {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive: color, emissiveIntensity: glow, map: this.grain, emissiveMap: this.grain });
      this.mats[key] = m; this.owned.push(m);
    }
    return this.mats[key];
  }

  add(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = this.group) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.receiveShadow = this.shadow;
    parent.add(m); this.owned.push(geometry);
    return m;
  }

  box(w, h, d, material, ...at) { return this.add(new THREE.BoxGeometry(w, h, d), material, ...at); }
  cyl(r, len, material, ...at) { return this.add(new THREE.CylinderGeometry(r, r, len, 18), material, ...at); }

  /** 四邊形面片（雙面），四點依序環繞 */
  quad(a, b, c, d, material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
    const L = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) * 4, u = L(a, b), v = L(b, c);
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, u, 0, u, v, 0, 0, u, v, 0, v], 2));
    g.computeVertexNormals();
    const m = material.clone(); m.side = THREE.DoubleSide; this.owned.push(m);
    return this.add(g, m);
  }

  /**
   * 封閉艙體：地板、後壁、左右側壁（含上緣護欄），低頭與回頭都不會看穿到機外。
   * o: { w 前後半寬 [前, 後], front, back, floor, sill }
   */
  tub(o, wall, floorMat) {
    const [wf, wb] = o.w, { front: f, back: b, floor: y0, sill: y1 } = o;
    this.quad([-wf, y0, f], [wf, y0, f], [wb, y0, b], [-wb, y0, b], floorMat);
    this.quad([-wf, y0, f], [wf, y0, f], [wf, y1, f], [-wf, y1, f], wall);
    this.quad([-wb, y0, b], [wb, y0, b], [wb, o.rear ?? y1, b], [-wb, o.rear ?? y1, b], wall);
    for (const s of [-1, 1]) {
      this.quad([s * wf, y0, f], [s * wb, y0, b], [s * wb, y1, b], [s * wf, y1, f], wall);
      if (o.rail) this.quad([s * wf, y1, f], [s * wb, y1, b], [s * (wb + o.rail), y1 - 0.02, b], [s * (wf + o.rail), y1 - 0.02, f], wall);
    }
  }

  /**
   * 顯示器：w×h 公尺，px 為每公尺像素；draw(c, w, h, telemetry, state)
   * o: { rx, ry, bezel, buttons 每邊按鍵數, overlay 透明疊層, fast 每批都更新（姿態等變化快的頁面）, color 邊框顏色 }
   */
  screen(w, h, px, draw, [x, y, z], o = {}) {
    const W = Math.round(w * px), H = Math.round(h * px), k = this.cursor;
    if (k.x + W + 4 > ATLAS_W) { k.x = 0; k.y += k.row + 4; k.row = 0; }
    if (k.y + H > ATLAS_H) throw new Error('座艙顯示器圖集不足');
    const rect = { x: k.x, y: k.y, w: W, h: H };
    k.x += W + 4; k.row = Math.max(k.row, H);
    const node = new THREE.Group();
    node.position.set(x, y, z); node.rotation.set(o.rx ?? 0, o.ry ?? 0, 0, 'YXZ');
    this.group.add(node);
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (rect.x + 0.5 + uv.getX(i) * (W - 1)) / ATLAS_W, 1 - (rect.y + 0.5 + (1 - uv.getY(i)) * (H - 1)) / ATLAS_H);
    this.add(g, o.overlay ? this.overlayMaterial : this.screenMaterial, 0, 0, 0.003, 0, 0, 0, node);
    const b = o.bezel ?? 0.016;
    if (b) {
      const m = this.mat(o.color ?? 0x24282c, 0.6);
      for (const s of [-1, 1]) {
        this.add(new THREE.BoxGeometry(w + b * 2, b, 0.016), m, 0, s * (h + b) / 2, 0, 0, 0, 0, node);
        this.add(new THREE.BoxGeometry(b, h, 0.016), m, s * (w + b) / 2, 0, 0, 0, 0, 0, node);
      }
      const n = o.buttons ?? 0, key = this.mat(0x4a5157, 0.7);
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) / n - 0.5);
        for (const s of [-1, 1]) {
          this.add(new THREE.BoxGeometry(w / n * 0.5, b * 0.55, 0.022), key, u * w, s * (h + b) / 2, 0.002, 0, 0, 0, node);
          this.add(new THREE.BoxGeometry(b * 0.55, h / n * 0.5, 0.022), key, s * (w + b) / 2, u * h, 0.002, 0, 0, 0, node);
        }
      }
    }
    this.screens.push({ rect, draw, fast: !!o.fast });
    return node;
  }

  /** 靜態按鍵面板：以貼圖畫出按鍵與標示；rows 為二維字串陣列，'○' 開頭畫旋鈕、'●' 為亮燈鍵 */
  keys(w, h, rows, [x, y, z], o = {}) {
    const S = Math.min(1500, 520 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * S); c.height = Math.round(h * S);
    const g = c.getContext('2d'), W = c.width, H = c.height, rh = H / rows.length;
    g.fillStyle = o.face ?? '#2c3135'; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
    rows.forEach((row, j) => {
      const cw = W / row.length;
      row.forEach((s, i) => {
        if (!s) return;
        const X = i * cw, Y = j * rh, q = Math.min(cw, rh), knob = s[0] === '○', lit = s[0] === '●', t = knob || lit ? s.slice(1) : s;
        if (s[0] === '#') { g.fillStyle = '#c9d2d6'; g.font = `600 ${rh * 0.36}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.slice(1), X + cw / 2, Y + rh / 2, cw * 0.96); return; }
        if (s[0] === '=') { g.fillStyle = '#050607'; g.fillRect(X + cw * 0.08, Y + rh * 0.18, cw * 0.84, rh * 0.64); g.fillStyle = '#ffd9a0'; g.font = `700 ${rh * 0.48}px monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.slice(1), X + cw / 2, Y + rh * 0.52, cw * 0.8); return; }
        if (knob) {
          g.fillStyle = '#0d0f10'; g.beginPath(); g.arc(X + cw / 2, Y + rh * 0.42, q * 0.27, 0, 7); g.fill(); g.strokeStyle = '#7d868b'; g.stroke();
          g.strokeStyle = '#f0f3f4'; g.beginPath(); g.moveTo(X + cw / 2, Y + rh * 0.42); g.lineTo(X + cw / 2 + q * 0.13, Y + rh * 0.42 - q * 0.21); g.stroke();
          g.fillStyle = '#c9d2d6'; g.font = `600 ${q * 0.17}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X + cw / 2, Y + rh * 0.86, cw * 0.95);
        } else {
          g.fillStyle = '#14171a'; g.beginPath(); g.roundRect(X + cw * 0.09, Y + rh * 0.13, cw * 0.82, rh * 0.74, q * 0.08); g.fill(); g.strokeStyle = '#596268'; g.stroke();
          g.fillStyle = lit ? '#7dffb0' : '#dfe6e8'; g.font = `700 ${Math.min(rh * 0.34, cw * 0.3)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X + cw / 2, Y + rh * 0.52, cw * 0.74);
        }
      });
    });
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.32, side: THREE.DoubleSide });
    this.owned.push(tex, m);
    const p = this.add(new THREE.PlaneGeometry(w, h), m, x, y, z);
    p.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ');
    return p;
  }

  /** 可動件：pivot 位置與每幀回呼 */
  mover([x, y, z], update) {
    const n = new THREE.Group(); n.position.set(x, y, z); n.userData.moving = true; this.group.add(n);
    this.moving.push((t, s) => update(n, t, s));
    return n;
  }

  /** 側桿或中央桿：隨桿量傾斜 */
  stick(at, height, material, gain = 0.22) {
    const n = this.mover(at, (o, t, s) => { o.rotation.set(s.input.pitch * gain, 0, -s.input.roll * gain); });
    this.cyl(0.012, height * 0.5, this.mat(0x15181a), 0, height * 0.25, 0, 0, 0, 0, n);
    this.add(new THREE.CapsuleGeometry(0.021, height * 0.42, 4, 14), material, 0, height * 0.7, 0, -0.12, 0, 0, n);
    this.box(0.03, 0.026, 0.036, material, 0, height * 0.98, 0.004, -0.3, 0, 0, n);
    this.cyl(0.006, 0.012, this.mat(0xb23a2c, 0.5), 0.006, height * 1.05, 0.004, 0, 0, 0, n);
    const boot = new THREE.CylinderGeometry(0.022, 0.05, height * 0.22, 18); this.add(boot, this.mat(0x0f1112, 0.95), at[0], at[1] + height * 0.1, at[2]);
    this.grips.right = { node: n, root: this.group, offset: [0, height * 0.5 - 0.04, 0], kind: 'stick', radius: 0.022 };
    return n;
  }

  /** 油門桿 count 支，前推為加油門 */
  throttles([x, y, z], count, gap, height, material, travel = 0.62) {
    this.box(gap * count + 0.05, 0.03, 0.26, this.mat(0x1a1d20), x, y + 0.005, z);
    const levers = [];
    for (let i = 0; i < count; i++) {
      const X = x + (i - (count - 1) / 2) * gap;
      const n = this.mover([X, y - 0.03, z], (o, t, s) => { o.rotation.x = travel * 0.5 - s.input.throttle * travel - t.afterburner * 0.12; });
      this.box(0.014, height, 0.022, this.mat(0x777f85, 0.4, 0.6), 0, height / 2, 0, 0, 0, 0, n);
      this.add(new THREE.CapsuleGeometry(0.019, gap * 0.62, 4, 12), material, 0, height, 0, 0, 0, Math.PI / 2, n);
      levers.push(n);
    }
    this.grips.left = { node: levers, root: this.group, offset: [0, height + 0.004, 0.012], kind: 'rest' };
  }

  /** 手柄：value(t, s) 0~1 對應角度 from~to */
  lever([x, y, z], len, color, from, to, value, knob = 'ball') {
    const n = this.mover([x, y, z], (o, t, s) => { const v = value(t, s); o.rotation.x += (from + (to - from) * v - o.rotation.x) * 0.2; });
    this.cyl(0.006, len, this.mat(0x9aa1a6, 0.35, 0.7), 0, len / 2, 0, 0, 0, 0, n);
    const m = this.mat(color, 0.5);
    if (knob === 'wheel') this.cyl(0.024, 0.018, m, 0, len, 0, 0, 0, Math.PI / 2, n); else if (knob === 'flat') this.box(0.05, 0.016, 0.028, m, 0, len, 0, 0, 0, 0, n); else this.add(new THREE.SphereGeometry(0.018, 14, 10), m, 0, len, 0, 0, 0, 0, n);
  }

  /** 起落架手柄：在直槽內上下移動 */
  gearHandle([x, y, z], travel = 0.06) {
    this.box(0.03, travel + 0.05, 0.012, this.mat(0x0c0e0f), x, y, z);
    const n = this.mover([x, y, z], (o, t, s) => { o.position.y += (y + (s.input.gearDown ? -0.5 : 0.5) * travel - o.position.y) * 0.2; });
    this.box(0.01, 0.01, 0.035, this.mat(0x9aa1a6, 0.35, 0.7), 0, 0, 0.018, 0, 0, 0, n);
    this.cyl(0.017, 0.014, this.mat(0xe4e6e6, 0.5), 0, 0, 0.038, 0, 0, Math.PI / 2, n);
  }

  /** 側壁細節：上緣扶手、分隔條與線束 */
  wallTrim(half, front, back, y, material) {
    for (const s of [-1, 1]) {
      this.box(0.02, 0.03, back - front, material, s * (half - 0.012), y, (front + back) / 2);
      for (let i = 0; i < 5; i++) this.box(0.012, 0.2, 0.014, material, s * (half - 0.006), y - 0.12, front + ((i + 0.6) / 5) * (back - front));
      const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, -0.03, 0.1], [0.015, -0.12, 0.2], [-0.01, -0.2, 0.32], [-0.06, -0.26, 0.36]].map(([a, b, c]) => new THREE.Vector3(s * (half - 0.03 + a), y + b, c))), 20, 0.012, 8);
      this.add(hose, this.mat(0x2b3a33, 0.8));
    }
  }

  /**
   * 抬頭顯示器玻璃；回傳的四角供 HUD 裁切
   * o: { round 上緣圓角半徑, frame 框色, tint 玻璃色, posts 'side' 兩側立柱 | 'rim' 細框 | 'low' 只有下緣座, twin 第二片玻璃的前後間距 }
   */
  combiner(w, h, [x, y, z], rx, o = {}) {
    if (typeof o === 'number') o = { frame: o };
    const node = new THREE.Group(); node.position.set(x, y, z); node.rotation.x = rx; node.userData.live = true; this.group.add(node);
    const glass = new THREE.MeshPhysicalMaterial({ color: o.tint ?? 0xbfe8d8, transparent: true, opacity: o.opacity ?? 0.07, roughness: 0.02, depthWrite: false, side: THREE.DoubleSide }); this.owned.push(glass);
    const r = o.round ?? 0, W = w / 2, H = h / 2, outline = [];
    outline.push([-W, -H]);
    if (r) { for (let i = 0; i <= 8; i++) { const a = Math.PI - (i / 8) * Math.PI / 2; outline.push([-W + r + Math.cos(a) * r, H - r + Math.sin(a) * r]); } for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 - (i / 8) * Math.PI / 2; outline.push([W - r + Math.cos(a) * r, H - r + Math.sin(a) * r]); } } else outline.push([-W, H], [W, H]);
    outline.push([W, -H]);
    const pane = () => new THREE.ShapeGeometry(new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b))));
    this.add(pane(), glass, 0, 0, 0, 0, 0, 0, node);
    if (o.twin) this.add(pane(), glass, 0, 0, -o.twin, 0, 0, 0, node);
    const m = this.mat(o.frame ?? 0x1b1e21, 0.6), posts = o.posts ?? 'side';
    if (posts === 'rim') {
      const curve = new THREE.CatmullRomCurve3(outline.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'catmullrom', 0.05);
      this.add(new THREE.TubeGeometry(curve, 90, 0.0032, 6), m, 0, 0, 0, 0, 0, 0, node);
    } else if (posts === 'side') for (const s of [-1, 1]) this.add(new THREE.BoxGeometry(0.007, h - r * 0.9, 0.012 + (o.twin ?? 0)), m, s * W, -r * 0.45, -(o.twin ?? 0) / 2, 0, 0, 0, node);
    this.add(new THREE.BoxGeometry(w, 0.009, 0.014 + (o.twin ?? 0)), m, 0, -H, -(o.twin ?? 0) / 2, 0, 0, 0, node);
    this.hud = { node, corners: [[-W, -H], [W, -H], [W, H], [-W, H]] };
    return node;
  }

  /** 椅背與頭枕（回頭可見） */
  seat(x, z, color = 0x1d2124, w = 0.46) {
    const m = this.mat(color, 0.95);
    this.box(w, 0.78, 0.1, m, x, -0.5, z + 0.3, -0.12); this.box(w * 0.6, 0.24, 0.1, m, x, -0.02, z + 0.36, -0.1);
    this.box(w, 0.1, 0.42, m, x, -0.88, z + 0.04, 0.08);
  }

  draw(index, t, s) {
    const { rect: r, draw } = this.screens[index], c = this.ctx;
    c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.translate(r.x, r.y);
    draw(c, r.w, r.h, t, s);
    c.restore();
  }
}
