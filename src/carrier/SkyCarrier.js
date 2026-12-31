/**
 * SkyCarrier.js — 飛天航母「雲脊號」（CLOUDRIDGE，舷號 27）的外觀：原創雙層設計，全部由程式建模
 *
 * 動線：上層降落甲板 → 升降機 → 貫通式機庫 → 艦艏閘門 → 下層起飛甲板
 * 艦體座標與物理表面見 carrierDeck.js；升降機、閘門的位置由物理端決定，這裡只負責畫出來。
 *
 * 模擬器專用的處理：
 *   不使用額外光源（地形也會被每盞燈拖慢）。機庫內部由著色器依燈列位置計算照明。
 *   發光與半透明零件放在 FX_LAYER：體積雲合成後才畫，並讀取主畫面深度判斷遮擋。
 */
import * as THREE from 'three';
import { FX_LAYER, SOFT_DEPTH_GLSL, softDepthUniforms } from '../render/shaderPatches.js';
import { DECK_SPOTS, HANGAR_SPOTS, LANDING_OUTLINE, LAUNCH_OUTLINE, PARKED } from './carrierDeck.js';

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** 依面法線主軸做世界座標貼圖投影，size = 一張貼圖涵蓋幾公尺 */
function boxUV(geo, size) {
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  const a = V3(), b = V3(), c = V3(), n = V3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    [a, b, c].forEach((v, k) => {
      const o = (i + k) * 2;
      if (y >= x && y >= z) { uv[o] = v.z / size; uv[o + 1] = v.x / size; }
      else if (x >= z) { uv[o] = v.z / size; uv[o + 1] = v.y / size; }
      else { uv[o] = v.x / size; uv[o + 1] = v.y / size; }
    });
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** 由多個截面（點數相同的封閉多邊形）放樣成封閉實體；自動修正面朝向，硬邊著色 */
function loft(stations) {
  const pos = [], n = stations[0].length;
  const tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let s = 0; s < stations.length - 1; s++) {
    const A = stations[s], B = stations[s + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(A[i], B[i], B[j]); tri(A[i], B[j], A[j]);
    }
  }
  const cap = (ring, flip) => {
    const m = ring.reduce((v, p) => v.add(p), V3()).multiplyScalar(1 / n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      flip ? tri(m, ring[j], ring[i]) : tri(m, ring[i], ring[j]);
    }
  };
  cap(stations[0], false); cap(stations[stations.length - 1], true);
  // 以有號體積判斷內外
  let vol = 0;
  for (let i = 0; i < pos.length; i += 9) {
    vol += pos[i] * (pos[i + 4] * pos[i + 8] - pos[i + 5] * pos[i + 7])
         - pos[i + 1] * (pos[i + 3] * pos[i + 8] - pos[i + 5] * pos[i + 6])
         + pos[i + 2] * (pos[i + 3] * pos[i + 7] - pos[i + 4] * pos[i + 6]);
  }
  if (vol < 0) {
    for (let i = 0; i < pos.length; i += 9) {
      for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** 斜面方塊：底面矩形 b、頂面矩形 t，皆為 [x0, x1, z0, z1] */
function taper(b, y0, t, y1) {
  const ring = (r, y) => [V3(r[0], y, r[2]), V3(r[1], y, r[2]), V3(r[1], y, r[3]), V3(r[0], y, r[3])];
  return loft([ring(b, y0), ring(t, y1)]);
}

/** 依材質收集靜態幾何，最後合併成少量 draw call */
class GeometryBatch {
  /** k：放大倍率。結構以藍圖尺寸輸入再放大；人員尺度的細節用 k = 1 直接輸入實際公尺 */
  constructor(uvSize = 16, k = 1) { this.uvSize = uvSize; this.k = k; this.buckets = new Map(); }

  add(material, geometry, matrix, keepUV = false) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (this.k !== 1) g.scale(this.k, this.k, this.k);
    if (!keepUV || !g.attributes.uv) boxUV(g, material.userData.uvSize || this.uvSize);
    if (!this.buckets.has(material)) this.buckets.set(material, []);
    this.buckets.get(material).push(g);
    return this;
  }
  /** 暫時改用實際公尺輸入 */
  real(fn) { const k = this.k; this.k = 1; fn(); this.k = k; return this; }
  box(m, w, h, d, x, y, z, rot) {
    const mt = new THREE.Matrix4();
    if (rot) mt.makeRotationFromEuler(rot);
    mt.setPosition(x, y, z);
    return this.add(m, new THREE.BoxGeometry(w, h, d), mt);
  }
  /** 兩點之間的方形桿件 */
  beam(m, p, q, w = 0.3, h = w) {
    const len = p.distanceTo(q), mt = new THREE.Matrix4().lookAt(p, q, V3(0, 1, 0));
    mt.setPosition(p.clone().add(q).multiplyScalar(0.5));
    return this.add(m, new THREE.BoxGeometry(w, h, len), mt);
  }
  /** 兩點之間的圓管 */
  pipe(m, p, q, r = 0.2, seg = 8) {
    const g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), seg).rotateX(Math.PI / 2);
    const mt = new THREE.Matrix4().lookAt(p, q, V3(0, 1, 0));
    mt.setPosition(p.clone().add(q).multiplyScalar(0.5));
    return this.add(m, g, mt);
  }
  /** 平面桁架：上弦 p→q，向 down 方向深 depth */
  truss(m, p, q, down, bays, w = 0.28) {
    const at = (t, d) => p.clone().lerp(q, t).addScaledVector(down, d);
    this.beam(m, p, q, w * 1.3); this.beam(m, at(0, 1), at(1, 1), w * 1.3);
    for (let i = 0; i <= bays; i++) {
      this.beam(m, at(i / bays, 0), at(i / bays, 1), w * 0.8);
      if (i < bays) this.beam(m, at(i / bays, i % 2), at((i + 1) / bays, (i + 1) % 2), w * 0.8);
    }
    return this;
  }
  /** 沿外殼四邊形隨機鋪設倒角裝甲板，打破大平面 */
  armor(m, stations, rnd, { cellU = 11, cellV = 4.5, density = 0.55, thick = 0.4, skip } = {}) {
    const n = stations[0].length, out = V3(), bil = (a, b, c, d, u, v) =>
      a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v);
    for (let s = 0; s < stations.length - 1; s++) {
      const A = stations[s], B = stations[s + 1];
      const mid = [...A, ...B].reduce((v, p) => v.add(p), V3()).multiplyScalar(1 / (2 * n));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = A[i], b = B[i], c = B[j], d = A[j];
        const lu = a.distanceTo(b), lv = Math.max(a.distanceTo(d), b.distanceTo(c));
        if (lv < 1.6 || lu < 3) continue;
        out.copy(b).sub(a).cross(d.clone().sub(a)).normalize();
        const centre = bil(a, b, c, d, 0.5, 0.5);
        if (out.dot(centre.clone().sub(mid)) < 0) out.negate();
        if (skip && skip(out, centre)) continue;
        const nu = Math.max(1, Math.round(lu / cellU)), nv = Math.max(1, Math.round(lv / cellV));
        for (let x = 0; x < nu; x++) for (let y = 0; y < nv; y++) {
          if (rnd() > density) continue;
          const wide = rnd() > 0.7 && x < nu - 1 ? 2 : 1;
          const u0 = (x + 0.05) / nu, u1 = (x + wide - 0.05) / nu, v0 = (y + 0.08) / nv, v1 = (y + 0.92) / nv;
          const base = [bil(a, b, c, d, u0, v0), bil(a, b, c, d, u1, v0), bil(a, b, c, d, u1, v1), bil(a, b, c, d, u0, v1)];
          const ctr = base.reduce((v, p) => v.add(p), V3()).multiplyScalar(0.25);
          const h = thick * (0.5 + rnd());
          this.add(m, loft([base.map(p => p.clone().addScaledVector(out, -0.2)),
            base.map(p => p.clone().lerp(ctr, 0.1).addScaledVector(out, h))]));
          if (wide === 2) x++;
        }
      }
    }
    return this;
  }
  /** 合併並加入 parent */
  flush(parent, { cast = true, receive = true } = {}) {
    for (const [material, list] of this.buckets) {
      const count = list.reduce((c, g) => c + g.attributes.position.count, 0);
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
      let o = 0;
      for (const g of list) {
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count; g.dispose();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = cast && !material.transparent; mesh.receiveShadow = receive;
      parent.add(mesh);
    }
    this.buckets.clear();
  }
}

/* ---------- Canvas 動態貼圖 ---------- */

const CarrierTextures = {
  canvas(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d')];
  },
  texture(canvas, { srgb = false, repeat = null } = {}) {
    const t = new THREE.CanvasTexture(canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    t.anisotropy = 8;
    return t;
  },
  /** 逐像素雜訊，amount = 亮度擺幅 */
  grain(ctx, w, h, amount, rnd) {
    const n = 256, [c, g] = this.canvas(n, n), d = g.createImageData(n, n);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = rnd() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255 * amount;
    }
    g.putImageData(d, 0, 0);
    ctx.save(); ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, w, h); ctx.restore();
  },
  blotch(ctx, x, y, r, rgb, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(0.6, `rgba(${rgb},${alpha * 0.5})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  },

  /** 防滑甲板（24 公尺一循環）：顏色、粗糙度、凹凸；標線另以幾何繪製，近看不會糊 */
  deckTile() {
    const S = 1024, rnd = seededRandom(27), [mc, m] = this.canvas(S, S), [rc, r] = this.canvas(S, S), [bc, b] = this.canvas(S, S), d = b.createImageData(S, S);
    m.fillStyle = '#4b5055'; m.fillRect(0, 0, S, S); r.fillStyle = 'rgb(0,222,0)'; r.fillRect(0, 0, S, S);
    for (let i = 0; i < d.data.length; i += 4) { const v = 118 + rnd() * 64 + (rnd() > 0.94 ? 60 : 0); d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    b.putImageData(d, 0, 0);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { // 錯縫六角感的大型鋼板
      const k = rnd(), px = ((x + (y % 2) * 0.5) * S / 4) % S, py = y * S / 4;
      for (const ox of [0, -S]) { m.fillStyle = k > 0.5 ? `rgba(10,13,16,${(k - 0.5) * 0.36})` : `rgba(170,178,184,${(0.5 - k) * 0.16})`; m.fillRect(px + ox, py, S / 4, S / 4);
        m.fillStyle = 'rgba(8,10,12,.7)'; m.fillRect(px + ox, py, 3, S / 4); m.fillRect(px + ox, py, S / 4, 3); b.fillStyle = '#050505'; b.fillRect(px + ox, py, 5, S / 4); b.fillRect(px + ox, py, S / 4, 5); }
      const cx = (px + S / 8) % S, cy = py + S / 8; m.fillStyle = 'rgba(6,8,10,.8)'; m.beginPath(); m.arc(cx, cy, 7, 0, 7); m.fill(); b.fillStyle = '#ddd'; b.beginPath(); b.arc(cx, cy, 12, 0, 7); b.fill(); b.fillStyle = '#000'; b.beginPath(); b.arc(cx, cy, 7, 0, 7); b.fill();
    }
    for (let i = 0; i < 26; i++) { const x = 120 + rnd() * 780, y = 120 + rnd() * 780, q = 20 + rnd() * 95; this.blotch(m, x, y, q, '9,10,11', 0.1 + rnd() * 0.22); this.blotch(r, x, y, q, '0,170,0', 0.5); }
    this.grain(m, S, S, 0.3, rnd); const o = { repeat: [1, 1] };
    return { map: this.texture(mc, { srgb: true, ...o }), roughnessMap: this.texture(rc, o), bumpMap: this.texture(bc, o) };
  },
  /** 著艦區輪胎黑印（透明貼花） */
  skidMarks() {
    const W = 512, H = 2048, q = seededRandom(5), [cv, c] = this.canvas(W, H);
    for (let i = 0; i < 320; i++) { const x = W / 2 + [-34, 34, 0][i % 3] + (q() + q() + q() - 1.5) * 70, y = 300 + q() * 1500, l = 90 + q() * 700, a = 0.16 + q() * 0.4, g = c.createLinearGradient(0, y, 0, y - l); g.addColorStop(0, 'rgba(8,8,9,0)'); g.addColorStop(0.12, `rgba(8,8,9,${a})`); g.addColorStop(1, 'rgba(8,8,9,0)'); c.fillStyle = g; c.save(); c.translate(x, 0); c.rotate((q() - 0.5) * 0.012); c.fillRect(0, y - l, 3 + q() * 5, l); c.restore(); }
    return this.texture(cv, { srgb: true });
  },
  /** 標線漆：磨損的淺色噪點 */
  paint() {
    const S = 256, r = seededRandom(61), [cv, c] = this.canvas(S, S); c.fillStyle = '#e8e8e8'; c.fillRect(0, 0, S, S);
    for (let i = 0; i < 700; i++) { c.fillStyle = `rgba(60,64,68,${0.15 + r() * 0.5})`; c.fillRect(r() * S, r() * S, 1 + r() * 3, 2 + r() * 9); }
    this.grain(c, S, S, 0.35, r); return this.texture(cv, { srgb: true, repeat: [1, 1] });
  },

  /** 裝甲鋼板：接縫、鉚釘、刮痕、流鏽；四邊可無縫重複 */
  armor(seed, base, contrast = 1) {
    const S = 1024, rnd = seededRandom(seed), [mc, m] = this.canvas(S, S), [rc, r] = this.canvas(S, S), [bc, b] = this.canvas(S, S);
    m.fillStyle = base; m.fillRect(0, 0, S, S);
    r.fillStyle = 'rgb(0,122,0)'; r.fillRect(0, 0, S, S); b.fillStyle = '#909090'; b.fillRect(0, 0, S, S);
    // 遞迴切割出大小不一的鋼板
    const panels = [];
    const split = (x, y, w, h, n) => {
      if (n === 0 || (w < 170 && h < 170) || (n < 3 && rnd() < 0.18)) { panels.push([x, y, w, h]); return; }
      const k = 0.3 + Math.round(rnd() * 4) * 0.1;
      if (w > h) { split(x, y, w * k, h, n - 1); split(x + w * k, y, w * (1 - k), h, n - 1); }
      else { split(x, y, w, h * k, n - 1); split(x, y + h * k, w, h * (1 - k), n - 1); }
    };
    split(0, 0, S, S, 5);
    for (const [x, y, w, h] of panels) {
      const k = rnd();
      m.fillStyle = k > 0.5 ? `rgba(200,215,230,${(k - 0.5) * 0.26 * contrast})` : `rgba(4,8,14,${(0.5 - k) * 0.5 * contrast})`; m.fillRect(x, y, w, h);
      r.fillStyle = `rgba(0,${70 + rnd() * 130 | 0},0,.65)`; r.fillRect(x, y, w, h);
      const lift = 130 + rnd() * 40 | 0; b.fillStyle = `rgb(${lift},${lift},${lift})`; b.fillRect(x, y, w, h);
      m.strokeStyle = 'rgba(6,9,13,.85)'; m.lineWidth = 3; m.strokeRect(x, y, w, h);
      m.strokeStyle = 'rgba(190,205,220,.2)'; m.lineWidth = 1; m.strokeRect(x + 3, y + 3, w - 6, h - 6);
      b.strokeStyle = '#000'; b.lineWidth = 5; b.strokeRect(x, y, w, h);
      r.strokeStyle = 'rgb(0,215,0)'; r.lineWidth = 4; r.strokeRect(x, y, w, h);
      const rivet = (px, py) => {
        m.fillStyle = 'rgba(8,12,16,.6)'; m.beginPath(); m.arc(px + 0.8, py + 0.8, 2.3, 0, 7); m.fill();
        m.fillStyle = 'rgba(180,195,208,.38)'; m.beginPath(); m.arc(px, py, 1.4, 0, 7); m.fill();
        b.fillStyle = '#fff'; b.beginPath(); b.arc(px, py, 2.6, 0, 7); b.fill();
      };
      for (let px = x + 11; px < x + w - 8; px += 22) { rivet(px, y + 11); rivet(px, y + h - 11); }
      for (let py = y + 33; py < y + h - 20; py += 22) { rivet(x + 11, py); rivet(x + w - 11, py); }
      // 小型維修蓋
      if (w > 200 && h > 130 && rnd() > 0.45) {
        const px = x + w * 0.3, py = y + h * 0.35, pw = 40 + rnd() * 50, ph = 26 + rnd() * 30;
        m.strokeStyle = 'rgba(6,9,13,.8)'; m.lineWidth = 2; m.strokeRect(px, py, pw, ph); b.fillStyle = '#c8c8c8'; b.fillRect(px, py, pw, ph);
      }
      // 自接縫往下流的風化痕
      for (let i = 0; i < w / 45; i++) {
        const px = x + rnd() * w, len = h * (0.2 + rnd() * 0.6), g = m.createLinearGradient(0, y, 0, y + len);
        const col = rnd() > 0.72 ? '96,62,38' : '12,15,18';
        g.addColorStop(0, `rgba(${col},${0.3 * contrast})`); g.addColorStop(1, `rgba(${col},0)`); m.fillStyle = g; m.fillRect(px, y, 2 + rnd() * 8, len);
      }
    }
    m.lineCap = 'round';
    for (let i = 0; i < 230; i++) {
      const x = rnd() * S, y = rnd() * S, l = 6 + rnd() * 50, a = (rnd() - 0.5) * 0.9;
      m.strokeStyle = `rgba(190,202,214,${0.06 + rnd() * 0.2})`; m.lineWidth = 0.6 + rnd(); m.beginPath(); m.moveTo(x, y); m.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); m.stroke();
      r.strokeStyle = 'rgba(0,60,0,.5)'; r.lineWidth = 1; r.beginPath(); r.moveTo(x, y); r.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); r.stroke();
    }
    this.grain(m, S, S, 0.18, rnd); this.grain(r, S, S, 0.25, rnd);
    const o = { repeat: [1, 1] };
    return { map: this.texture(mc, { srgb: true, ...o }), roughnessMap: this.texture(rc, o), bumpMap: this.texture(bc, o) };
  },

  /** 升降機平台：防滑漆＋黃黑邊條 */
  elevator(D, label) {
    const W = 1024, H = Math.round(W * D.ELEVATOR_LENGTH / D.ELEVATOR_WIDTH), rnd = seededRandom(77), [cv, c] = this.canvas(W, H), b = 54;
    c.fillStyle = '#d6a21c'; c.fillRect(0, 0, W, H); c.fillStyle = '#17181a';
    for (let k = -H; k < W + H; k += 76) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k + 38, 0); c.lineTo(k + 38 - H, H); c.lineTo(k - H, H); c.fill(); }
    c.fillStyle = '#3c4044'; c.fillRect(b, b, W - 2 * b, H - 2 * b);
    c.strokeStyle = 'rgba(8,10,12,.7)'; c.lineWidth = 3; for (let i = 1; i < 4; i++) { c.strokeRect(b, b + (H - 2 * b) * i / 4, W - 2 * b, 0.1); c.strokeRect(b + (W - 2 * b) * i / 4, b, 0.1, H - 2 * b); }
    c.fillStyle = '#d9dcda'; c.fillRect(W / 2 - 5, b + 20, 10, H - 2 * b - 40);
    c.font = '800 170px "Arial Narrow", Arial'; c.textAlign = 'center'; c.fillText(label, W * 0.78, H * 0.9);
    for (let i = 0; i < 60; i++) this.blotch(c, rnd() * W, rnd() * H, 20 + rnd() * 90, '10,10,10', 0.22);
    this.grain(c, W, H, 0.35, rnd);
    return this.texture(cv, { srgb: true });
  },

  hazard() {
    const [cv, c] = this.canvas(128, 128); c.fillStyle = '#d6a21c'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#17181a';
    for (const o of [-128, 0, 128]) { c.beginPath(); c.moveTo(o, 0); c.lineTo(o + 64, 0); c.lineTo(o + 192, 128); c.lineTo(o + 128, 128); c.fill(); }
    return this.texture(cv, { srgb: true, repeat: [1, 1] });
  },
  mesh() {
    const [cv, c] = this.canvas(64, 64); c.strokeStyle = '#fff'; c.lineWidth = 5; c.strokeRect(0, 0, 64, 64);
    c.beginPath(); c.moveTo(32, 0); c.lineTo(32, 64); c.moveTo(0, 32); c.lineTo(64, 32); c.stroke();
    return this.texture(cv, { srgb: true, repeat: [1, 1] });
  },
  glow() {
    const [cv, c] = this.canvas(64, 64), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.75)'); g.addColorStop(0.45, 'rgba(255,255,255,.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64); return this.texture(cv, { srgb: true });
  },
  /** 風扇動態模糊圓盤 */
  fanBlur() {
    const S = 512, rnd = seededRandom(3), [cv, c] = this.canvas(S, S); c.translate(S / 2, S / 2);
    for (let i = 0; i < 150; i++) {
      const r = 60 + rnd() * 190, a = rnd() * 7;
      c.strokeStyle = `rgba(${rnd() > 0.5 ? '205,220,232' : '30,38,46'},${0.08 + rnd() * 0.2})`; c.lineWidth = 2 + rnd() * 9;
      c.beginPath(); c.arc(0, 0, r, a, a + 0.5 + rnd() * 1.9); c.stroke();
    }
    c.strokeStyle = 'rgba(240,170,60,.5)'; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 250, 0, 7); c.stroke();
    return this.texture(cv, { srgb: true });
  },
  label(text, { color = '#dfe5e8', w = 1024, h = 256, font = '800 190px "Arial Narrow", Arial, "Noto Sans TC", "Microsoft JhengHei", sans-serif' } = {}) {
    const [cv, c] = this.canvas(w, h); c.fillStyle = color; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2, w * 0.96);
    return this.texture(cv, { srgb: true });
  },
};

/** 把一個 Group 內的網格做成大量複本（每種材質一個 draw call） */
function instanceGroup(source, placements, parent) {
  const m = new THREE.Matrix4();
  source.children.forEach(c => {
    const im = new THREE.InstancedMesh(c.geometry, c.material, placements.length);
    placements.forEach((p, i) => im.setMatrixAt(i, m.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z)));
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; parent.add(im);
  });
}

export class SkyCarrier extends THREE.Group {
  static DIMENSIONS = Object.freeze({
    HULL_NUMBER: '27', NAME: 'CLOUDRIDGE', OVERALL_LENGTH: 962, OVERALL_BEAM: 488,
    // 上層：降落甲板
    DECK_Y: 0, DECK_THICKNESS: 5, LANDING_DECK_LENGTH: 620, LANDING_DECK_WIDTH: 112,
    LANDING: { THRESHOLD_Z: 440, END_Z: -165, WIDTH: 44, GLIDE_SLOPE: THREE.MathUtils.degToRad(3.5) },
    WIRE_Z: [366, 352, 338, 324],
    // 下層：起飛甲板與機庫同一平面
    LAUNCH_Y: -44, LAUNCH_DECK_LENGTH: 357,
    CATAPULTS: [{ X: -34, Z0: -168, Z1: -398 }, { X: 0, Z0: -168, Z1: -472 }, { X: 34, Z0: -168, Z1: -398 }],
    HANGAR_WIDTH: 120, HANGAR_LENGTH: 420, HANGAR_Z0: -120, HANGAR_Z1: 300, HANGAR_FLOOR_Y: -44, HANGAR_CLEAR_HEIGHT: 27,
    HANGAR_DOOR_WIDTH: 112, HANGAR_DOOR_HEIGHT: 24,
    ELEVATOR_WIDTH: 28, ELEVATOR_LENGTH: 36, ELEVATOR_SPEED: 5.5,
    ELEVATORS: [{ X: 40, Z: 20 }, { X: -40, Z: 20 }, { X: 40, Z: 170 }, { X: -40, Z: 170 }],
    RINGS: [{ X: 164, Z: -62, R: 43 }, { X: 182, Z: 98, R: 51 }, { X: 160, Z: 252, R: 40 }], RING_Y: -40,
    NOZZLES: [[-66, -31, 25, 9], [-34, -42, 27, 12], [0, -53, 29, 15], [34, -42, 27, 12], [66, -31, 25, 9]],
  });

  static LANDING_OUTLINE = LANDING_OUTLINE;
  static LAUNCH_OUTLINE = LAUNCH_OUTLINE;

  /** jets：選用，戰機原型 Group 陣列（輪胎觸地點 y = 0、機鼻 -Z），依序停放在甲板與機庫 */
  constructor({ jets = [] } = {}) {
    super();
    this.name = 'SkyCarrier'; this.dimensions = SkyCarrier.DIMENSIONS; this.time = 0; this.timeOfDay = 'day';
    this._rnd = seededRandom(2027); this._spinners = []; this._shadowDirty = true; this._jets = jets;
    this._createMaterials();
    this._outer = new GeometryBatch(24); this._inner = new GeometryBatch(18);
    this._defineInterfaces();
    this._buildLandingDeck();
    this._buildLaunchDeck();
    this._buildHull();
    this._buildHangar();
    this._buildGate();
    this._buildElevators();
    this._buildCatapults();
    this._buildLandingAid();
    this._buildLiftRings();
    this._buildCommandArch();
    this._buildEngines();
    this._buildLights();
    this.detail = new THREE.Group(); this.add(this.detail);           // 遠處看不到：機庫內部、停放的戰機、艦員
    this._outer.flush(this); this._inner.flush(this.detail);
    this._placeJets(); this._placeCrew();
    this._finish();
    this.setTimeOfDay('day');
  }

  /* ───────────── 材質 ───────────── */
  _createMaterials() {
    const T = CarrierTextures, std = o => new THREE.MeshStandardMaterial(o), wear = T.paint();
    const armor = T.armor(11, '#59626b'), pale = T.armor(23, '#9aa3a6', 0.6), bone = T.armor(31, '#d3d0c8', 0.5), deck = T.deckTile();
    const paint = (color, e = 0) => std({ color, map: wear, roughness: 0.75, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, emissive: color, emissiveIntensity: e });
    this.materials = {
      deck: std({ ...deck, bumpScale: 1.3, metalness: 0.08, roughness: 1 }),
      hull: std({ ...armor, bumpScale: 2.4, metalness: 0.7, roughness: 1 }),
      hullDark: std({ ...armor, color: 0x565e68, bumpScale: 2.4, metalness: 0.7, roughness: 1 }),
      ceramic: std({ ...bone, bumpScale: 1.8, metalness: 0.28, roughness: 1 }),
      steel: std({ color: 0x4a525a, metalness: 0.75, roughness: 0.48 }),
      black: std({ color: 0x14181c, metalness: 0.55, roughness: 0.5 }),
      copper: std({ color: 0xb06a2c, metalness: 0.55, roughness: 0.42 }),
      hazard: std({ map: T.hazard(), metalness: 0.2, roughness: 0.7 }),
      white: paint(0xdfe3e2, 0.05), amber: paint(0xe0a223, 0.08), tealPaint: paint(0x35b8ab, 0.15),
      window: std({ color: 0x0c1a20, metalness: 0.9, roughness: 0.12, emissive: 0x9fe6e0, emissiveIntensity: 0.6 }),
      room: std({ color: 0x2b2620, emissive: 0xffd9a0, emissiveIntensity: 0.9, roughness: 0.4 }),
      teal: std({ color: 0x0a2e2c, emissive: 0x35e0cf, emissiveIntensity: 1.8 }),
      thrust: std({ color: 0x10202c, emissive: 0xffc890, emissiveIntensity: 4 }),
      wire: std({ color: 0x9da3a6, metalness: 0.9, roughness: 0.35 }),
      blade: std({ color: 0xaab4bb, metalness: 0.65, roughness: 0.36 }),
      // 機庫內部
      hangarFloor: std({ ...deck, color: 0xffffff, bumpScale: 0.5, metalness: 0.15, roughness: 0.8 }),
      hangarWall: std({ ...pale, bumpScale: 1.6, metalness: 0.3, roughness: 1 }),
      hangarSteel: std({ color: 0x8b9396, metalness: 0.5, roughness: 0.55 }),
      hangarDark: std({ color: 0x33393d, metalness: 0.55, roughness: 0.6 }),
      red: std({ color: 0xb3261c, metalness: 0.25, roughness: 0.45 }), yellow: std({ color: 0xd19c1a, metalness: 0.25, roughness: 0.5 }),
      green: std({ color: 0x3f6b53, metalness: 0.35, roughness: 0.55 }), blue: std({ color: 0x2f5b86, metalness: 0.35, roughness: 0.5 }), offWhite: std({ color: 0xd4d7d6, metalness: 0.15, roughness: 0.5 }),
      lamp: std({ color: 0xffffff, emissive: 0xdcecff, emissiveIntensity: 3 }),
    };
    this.materials.hazard.userData.uvSize = 4; for (const k of ['white', 'amber', 'tealPaint']) this.materials[k].userData.uvSize = 6;
    this._light = { uLamp: { value: 1 }, uGate: { value: 0 }, uDay: { value: 1 }, uShip: { value: new THREE.Vector3() }, uJet: { value: new THREE.Vector4(0, 0, 0, 0) } };
    this._interior = ['hangarFloor', 'hangarWall', 'hangarSteel', 'hangarDark', 'red', 'yellow', 'green', 'blue', 'offWhite', 'room'];
    // 流動光帶：起飛軌道與降落引導線共用，光脈衝往艦艏方向奔跑
    this._flow = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uGain: { value: 1 } }, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      vertexShader: 'attribute vec3 aCol; varying vec3 vC; varying float vZ; void main(){ vC=aCol; vZ=position.z; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uTime,uGain; varying vec3 vC; varying float vZ; void main(){ float p=fract(vZ/90.+uTime*.9); float g=.35+2.4*smoothstep(.72,1.,p); gl_FragColor=vec4(vC*g*uGain,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this._flowQuads = { pos: [], col: [] };
  }
  /** 水平光帶：中心 x、z0→z1、寬 w */
  _flowStrip(x, z0, z1, w, y, color) {
    const c = new THREE.Color(color), F = this._flowQuads, [a, b] = [Math.min(z0, z1), Math.max(z0, z1)];
    for (const [px, pz] of [[-1, a], [-1, b], [1, b], [-1, a], [1, b], [1, a]]) { F.pos.push(x + px * w / 2, y, pz); F.col.push(c.r, c.g, c.b); }
  }
  /** 甲板標線：矩形薄片 */
  _mark(m, x, z, w, l, y, yaw = 0) { this._outer.add(m, new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(yaw), new THREE.Matrix4().makeTranslation(x, y + 0.03, z)); }

  /* ───────────── 對外介面資料 ───────────── */
  _defineInterfaces() {
    const D = this.dimensions, L = D.LANDING, f = D.HANGAR_FLOOR_Y, hw = D.HANGAR_WIDTH / 2, dir = V3(0, 0, -1), fwd = D.LAUNCH_Y;
    this.landingZone = { threshold: V3(0, 0, L.THRESHOLD_Z), end: V3(0, 0, L.END_Z), direction: dir, width: L.WIDTH, glideSlope: L.GLIDE_SLOPE, touchdown: V3(0, 0, (D.WIRE_Z[1] + D.WIRE_Z[2]) / 2) };
    this.arrestorWires = D.WIRE_Z.map((z, i) => ({ index: i + 1, a: V3(-L.WIDTH / 2 - 1, 0.14, z), b: V3(L.WIDTH / 2 + 1, 0.14, z), center: V3(0, 0.14, z), engaged: false }));
    this.catapults = D.CATAPULTS.map((c, i) => ({ index: i + 1, start: V3(c.X, fwd, c.Z0), end: V3(c.X, fwd, c.Z1), direction: dir.clone(), length: c.Z0 - c.Z1, shuttle: null, deflector: null }));
    this.hangarBounds = new THREE.Box3(V3(-hw, f, D.HANGAR_Z0), V3(hw, f + D.HANGAR_CLEAR_HEIGHT, D.HANGAR_Z1));
    this.hangarDoor = { openness: 0, target: 0, isOpen: false, panels: [], bounds: new THREE.Box3(V3(-D.HANGAR_DOOR_WIDTH / 2, f, D.HANGAR_Z0 - 3), V3(D.HANGAR_DOOR_WIDTH / 2, f + D.HANGAR_DOOR_HEIGHT, D.HANGAR_Z0)) };
    this.elevators = D.ELEVATORS.map((e, i) => { const up = i !== 3; return {
      index: i, name: `EL-${i + 1}`, width: D.ELEVATOR_WIDTH, length: D.ELEVATOR_LENGTH, topY: 0, bottomY: f, height: up ? 0 : f, target: up ? 0 : f, velocity: 0, state: up ? 'deck' : 'hangar', platform: null,
      bounds: new THREE.Box3(V3(e.X - D.ELEVATOR_WIDTH / 2, f, e.Z - D.ELEVATOR_LENGTH / 2), V3(e.X + D.ELEVATOR_WIDTH / 2, 0, e.Z + D.ELEVATOR_LENGTH / 2)) }; });
    this.blastDeflectors = { angle: 0, target: 0, maxAngle: THREE.MathUtils.degToRad(30), raised: false, pivots: [] };
    this.fans = []; this.colliders = [];
    this.hangarSpots = HANGAR_SPOTS; this.deckSpots = DECK_SPOTS;
  }
  _collider(name, x0, y0, z0, x1, y1, z1) { this.colliders.push({ name, box: new THREE.Box3(V3(x0, y0, z0), V3(x1, y1, z1)) }); }

  _shape(o, holes = []) {
    const s = new THREE.Shape(o.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    return s;
  }
  _plate(o, y, thick, holes) { // 上表面用甲板材質，其餘用艦體鋼板
    const M = this.materials, s = this._shape(o, holes);
    this._outer.add(M.deck, new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, y, 0));
    this._outer.add(M.hullDark, new THREE.ExtrudeGeometry(s, { depth: thick - 0.02, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y - thick, 0));
  }
  _number(text, x, y, z, size, rot = 0) {
    const m = new THREE.MeshStandardMaterial({ map: CarrierTextures.label(text, { w: 512, h: 512, font: '800 400px "Arial Narrow", Arial, sans-serif' }), transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const n = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).rotateY(rot), m); n.position.set(x, y + 0.04, z); n.receiveShadow = true; this.add(n); return n;
  }

  /* ───────────── 上層：降落甲板 ───────────── */
  _buildLandingDeck() {
    const D = this.dimensions, M = this.materials, B = this._outer, L = D.LANDING, w2 = D.ELEVATOR_WIDTH / 2, l2 = D.ELEVATOR_LENGTH / 2;
    const holes = D.ELEVATORS.map(e => [[e.X - w2, e.Z - l2], [e.X + w2, e.Z - l2], [e.X + w2, e.Z + l2], [e.X - w2, e.Z + l2]]);
    this._plate(SkyCarrier.LANDING_OUTLINE, 0, D.DECK_THICKNESS, holes);
    // 跑道：兩側導引光帶、中線、入口帶、著陸區 V 形標
    for (const s of [-1, 1]) {
      this._mark(M.white, s * 21.6, 138, 0.8, 600, 0); this._flowStrip(s * 22.8, L.END_Z, L.THRESHOLD_Z, 0.7, 0.05, 0x35e0cf);
      for (let i = 0; i < 6; i++) this._mark(M.white, s * (3 + i * 3), 428, 1.7, 16, 0);
      for (let z = 60; z < 300; z += 24) { this._mark(M.tealPaint, s * 3.4, z, 1.1, 9, 0, s * 0.72); }
      for (const z of D.WIRE_Z) this._mark(M.amber, s * 19.5, z, 3, 2.2, 0);
      for (const z of [400, 386]) this._mark(M.white, s * 9, z, 5.5, 9, 0);
    }
    for (let z = 410; z > -150; z -= 22) this._mark(M.amber, 0, z, 1, 12, 0);
    this._mark(M.amber, 0, L.THRESHOLD_Z - 1, 44, 1.2, 0); this._mark(M.amber, 0, L.END_Z + 1, 60, 1.2, 0);
    this._number(D.HULL_NUMBER, 0, 0, 262, 30); this._number(D.HULL_NUMBER, 0, 0, -118, 30);
    const skid = new THREE.Mesh(new THREE.PlaneGeometry(36, 210).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: CarrierTextures.skidMarks(), transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    skid.position.set(0, 0.06, 290); skid.receiveShadow = true; skid.renderOrder = 1; this.add(skid);
    for (const p of this.deckSpots) { const c = V3(Math.sin(-p.yaw), 0, -Math.cos(p.yaw)); this._mark(M.white, p.x + c.x * 2, p.z + c.z * 2, 0.3, 15, 0, p.yaw); this._mark(M.white, p.x + c.x * 9.6, p.z + c.z * 9.6, 5, 0.3, 0, p.yaw); }
    for (const e of D.ELEVATORS) { for (const s of [-1, 1]) { B.box(M.hazard, D.ELEVATOR_WIDTH + 3, 0.06, 1.5, e.X, 0.02, e.Z + s * (l2 + 0.76)); B.box(M.hazard, 1.5, 0.06, D.ELEVATOR_LENGTH, e.X + s * (w2 + 0.76), 0.02, e.Z); } }
    // 攔截索
    for (const w of this.arrestorWires) { B.pipe(M.wire, w.a, w.b, 0.07, 6); for (const e of [w.a, w.b]) { B.add(M.steel, new THREE.CylinderGeometry(0.8, 1, 0.35, 14), new THREE.Matrix4().makeTranslation(e.x, 0.15, e.z)); B.box(M.teal, 0.3, 0.12, 2.6, e.x + Math.sign(e.x) * 1.6, 0.06, e.z); } }
    // 前緣遮簷：蓋住下層起飛口的上方，像掀起的面甲
    const v = (z, x, y0, y1) => [V3(-x, y1, z), V3(x, y1, z), V3(x * 1.08, (y0 + y1) / 2, z), V3(x * 0.94, y0, z), V3(-x * 0.94, y0, z), V3(-x * 1.08, (y0 + y1) / 2, z)];
    B.add(M.ceramic, loft([v(-181, 26, -5.5, -3.2), v(-168, 38, -10, -0.8), v(-140, 47, -14, -4.9), v(-119, 60, -15.5, -4.9)]));
    B.add(M.copper, loft([v(-182.2, 25, -5.2, -3.7), v(-179.8, 28, -5.9, -2.8)]));
    B.box(M.teal, 60, 0.35, 0.5, 0, -7.4, -174.6);
    // 尾緣導流斜坡與欄杆、邊緣燈
    B.add(M.ceramic, loft([-50, 50].map(x => [V3(x, -0.05, 449.5), V3(x, -1.2, 454), V3(x, -5, 456), V3(x, -5, 449.5)])));
    this._edgeLights = [];
    for (const o of [SkyCarrier.LANDING_OUTLINE, SkyCarrier.LAUNCH_OUTLINE]) o.forEach((a, i) => {
      const b = o[(i + 1) % o.length], y = o === SkyCarrier.LAUNCH_OUTLINE ? D.LAUNCH_Y : 0, P = V3(a[0], y, a[1]), Q = V3(b[0], y, b[1]), n = Math.floor(P.distanceTo(Q) / 10);
      if (y && a[1] === -118) return; for (let k = 0; k < n; k++) this._edgeLights.push(P.clone().lerp(Q, (k + 0.5) / n).setY(y + 0.25));
      if (!y && Math.abs(a[0]) === 56 && Math.abs(b[0]) === 56) for (let k = 0; k <= n * 3; k++) { const c = P.clone().lerp(Q, k / (n * 3)), s = Math.sign(c.x); B.beam(M.steel, V3(s * 56.6, -0.3, c.z), V3(s * 56.6, 1.1, c.z), 0.07); if (!k) for (const h of [0.55, 1.1]) B.beam(M.steel, V3(s * 56.6, h, a[1]), V3(s * 56.6, h, b[1]), 0.06); }
    });
  }

  /* ───────────── 下層：三叉起飛甲板 ───────────── */
  _buildLaunchDeck() {
    const D = this.dimensions, M = this.materials, B = this._outer, y = D.LAUNCH_Y, rnd = this._rnd;
    this._plate(SkyCarrier.LAUNCH_OUTLINE, y, 3);
    for (const c of D.CATAPULTS) {
      const len = c.Z0 - c.Z1, mid = (c.Z0 + c.Z1) / 2;
      B.box(M.black, 2.4, 0.06, len, c.X, y + 0.02, mid); this._flowStrip(c.X - 0.75, c.Z1, c.Z0 + 60, 0.35, y + 0.08, 0x46f0ff); this._flowStrip(c.X + 0.75, c.Z1, c.Z0 + 60, 0.35, y + 0.08, 0x46f0ff);
      for (const s of [-1, 1]) this._mark(M.white, c.X + s * 9, mid, 0.5, len, y);
      for (let z = c.Z0 - 20; z > c.Z1 + 10; z -= 30) for (const s of [-1, 1]) this._mark(M.amber, c.X + s * 4.6, z, 0.8, 7, y, s * 0.8);
      // 磁軌加速肋：每 30 公尺一對，外傾、頂端發光；內側淨寬 20 公尺
      for (let z = c.Z0 - 22; z > c.Z1 + 4; z -= 30) for (const s of [-1, 1]) {
        if (Math.abs(c.X + s * 11) > 47 - Math.max(0, -z - 300) * 0.05 && z < -360) continue;
        const P = (x, h, dz) => V3(c.X + s * x, y + h, z + dz);
        B.add(M.hull, loft([[P(10.6, 0, -4.5), P(12.6, 0, -4.5), P(12.6, 0, 4.5), P(10.6, 0, 4.5)], [P(10.9, 1.5, -2.6), P(12.2, 1.5, -2.6), P(12.2, 1.5, 3.6), P(10.9, 1.5, 3.6)], [P(11.9, 2.7, 0.6), P(12.4, 2.7, 0.6), P(12.4, 2.7, 3), P(11.9, 2.7, 3)]]));
        B.beam(M.teal, P(10.68, 0.75, -3), P(10.68, 0.75, 3.4), 0.28);
      }
    }
    this._number(D.HULL_NUMBER, 0, y, -146, 17);
    // 甲板下方的三支艦艏：中叉最長
    const sec = (z, x0, x1, y1, y0, k) => [V3(x0, y1, z), V3(x1, y1, z), V3(x1 + k, y1 - 5, z), V3(x1 - (x1 - x0) * 0.22, y0, z), V3(x0 + (x1 - x0) * 0.22, y0, z), V3(x0 - k, y1 - 5, z)];
    const mid = [sec(-476, -6, 6, y - 2.5, y - 5.5, 0.5), sec(-440, -12, 12, y - 2.5, y - 14, 2), sec(-330, -17, 17, y - 2.5, y - 28, 4), sec(-180, -28, 28, y - 2.5, y - 48, 4)];
    B.add(M.ceramic, loft(mid)); B.armor(M.ceramic, mid, rnd, { cellU: 16, cellV: 8, density: 0.55, thick: 0.7, skip: n => n.y > 0.8 });
    for (const s of [-1, 1]) {
      const m = a => a.map(p => V3(s * p.x, p.y, p.z)), side = [m(sec(-404, 23, 46, y - 2.5, y - 5, 0.8)), m(sec(-370, 20, 50, y - 2.5, y - 13, 2.5)), m(sec(-280, 18, 61, y - 2.5, y - 24, 4)), m(sec(-126, 18, 64, y - 2.5, y - 34, 5))];
      B.add(M.hull, loft(side)); B.armor(M.hull, side, rnd, { cellU: 16, cellV: 8, density: 0.6, thick: 0.7, skip: n => n.y > 0.8 });
      B.add(M.copper, loft([m(sec(-405.4, 24, 45, y - 2.8, y - 4.8, 0.6)), m(sec(-401.5, 22.6, 46.4, y - 2.8, y - 6, 1.2))]));
      B.beam(M.teal, V3(s * 53.6, y - 7.5, -366), V3(s * 65.6, y - 7.5, -280), 0.5); B.beam(M.teal, V3(s * 65.6, y - 7.5, -280), V3(s * 69.6, y - 7.5, -128), 0.5);
      for (let z = -290; z < -124; z += 3) { B.beam(M.steel, V3(s * 62.2, y - 0.2, z), V3(s * 62.2, y + 1.1, z), 0.07); } for (const h of [0.55, 1.1]) B.beam(M.steel, V3(s * 62.2, y + h, -290), V3(s * 62.2, y + h, -124), 0.06);
    }
    // 中叉腹部的長廊觀景艙
    for (const s of [-1, 1]) for (const [dy, k] of [[-12, 0], [-16, 1]]) for (let z = -330; z < -190; z += 5) { const t = (z + 330) / 150, x = THREE.MathUtils.lerp(19, 30.6, t) - k * THREE.MathUtils.lerp(1.6, 1.2, t); B.box(M.window, 0.9, 1, 3.4, s * x, y + dy - 0.5, z); }
  }

  /* ───────────── 主艦體 ───────────── */
  _buildHull() {
    const M = this.materials, B = this._outer, rnd = this._rnd, K = seededRandom(909);
    const mir = (h, z) => [...h.map(([x, y]) => V3(x, y, z)), ...h.slice().reverse().map(([x, y]) => V3(-x, y, z))];
    // 兩舷肩甲：白色陶瓷殼從甲板邊緣一路斜下，甲板像嵌在艦身裡
    const shoulder = (s, z, w, top) => [[57, top], [70, top - 3.5], [w, -20], [w - 5, -35], [70, -48], [61, -48], [61, -6]].map(([x, y]) => V3(s * x, y, z));
    for (const s of [-1, 1]) {
      const st = [[-124, 74, -5], [-80, 86, -1.5], [40, 97, -0.8], [180, 100, -0.8], [301, 95, -0.8]].map(([z, w, t]) => shoulder(s, z, w, t));
      B.add(M.ceramic, loft(st)); B.armor(M.ceramic, st, rnd, { cellU: 19, cellV: 8, density: 0.55, thick: 0.8, skip: n => n.x * s < 0.05 || n.y < -0.85 });
      // 深色飾帶與沿艦長延伸的光線
      for (let i = 1; i < st.length; i++) { const a = st[i - 1], b = st[i]; const at = (p, q, t) => p.clone().lerp(q, t), off = v => v.add(V3(s * 0.95, 0.1, 0));
        B.add(M.black, loft([a, b].map(r => [off(at(r[2], r[3], 0.1)), off(at(r[2], r[3], 0.62)), at(r[2], r[3], 0.62).add(V3(-s * 2, 0, 0)), at(r[2], r[3], 0.1).add(V3(-s * 2, 0, 0))])));
        const p = at(a[2], a[3], 0.2).add(V3(s * 1.4, 0, 0)), q = at(b[2], b[3], 0.2).add(V3(s * 1.4, 0, 0)); B.beam(M.teal, p, q, 0.45);
        for (const t of [0.34, 0.5]) { const u = at(a[2], a[3], t).add(V3(s * 1.15, 0, 0)), v = at(b[2], b[3], t).add(V3(s * 1.15, 0, 0)), n = Math.floor(u.distanceTo(v) / 4.4); for (let k = 0; k < n; k++) if (K() > 0.2) { const c = u.clone().lerp(v, (k + 0.5) / n); B.box(K() > 0.4 ? M.window : M.room, 0.3, 1.1, 2.6, c.x, c.y, c.z); } }
      }
      this._collider(s < 0 ? 'hull-port' : 'hull-stbd', s < 0 ? -100 : 61, -48, -124, s < 0 ? -61 : 100, -1, 301);
    }
    // 艦尾艦體（機庫之後）與推進艙
    const stern = [mir([[57, -5.05], [70, -5.2], [95, -20], [90, -35], [58, -60], [16, -90]], 300.5), mir([[55, -5.05], [68, -5.2], [92, -19], [88, -34], [52, -58], [15, -82]], 400), mir([[50, -5.1], [60, -8], [84, -22], [80, -36], [44, -54], [12, -66]], 462)];
    B.add(M.hull, loft(stern)); B.armor(M.hull, stern, rnd, { cellU: 17, cellV: 9, density: 0.62, thick: 0.9, skip: n => n.y > 0.97 || Math.abs(n.z) > 0.9 });
    for (const s of [-1, 1]) { // 甲板尾段兩側的陶瓷頰板
      const ck = (z, w, h) => [V3(s * 57, -0.9, z), V3(s * w, -4, z), V3(s * (w + 24), -19 + h, z), V3(s * (w + 20), -22, z), V3(s * 57, -9, z)], c = [ck(300, 70.6, 0), ck(380, 69, 1), ck(440, 61, 1)];
      B.add(M.ceramic, loft(c)); B.armor(M.ceramic, c, rnd, { cellU: 16, cellV: 8, density: 0.5, thick: 0.6, skip: n => n.y < 0.1 });
    }
    // 龍骨：多折面、向下收成刀鋒，帶成排舷窗的居住層
    const keel = [mir([[66, -47.2], [58, -62], [34, -84], [8, -94]], -128), mir([[70, -47.2], [64, -66], [40, -92], [9, -106]], 40), mir([[70, -47.2], [64, -66], [40, -92], [9, -106]], 180), mir([[66, -47.2], [58, -62], [32, -84], [8, -94]], 300.5)];
    B.add(M.hullDark, loft(keel)); B.armor(M.hullDark, keel, rnd, { cellU: 18, cellV: 8, density: 0.5, thick: 0.9, skip: n => n.y > 0.8 });
    for (const s of [-1, 1]) for (const [j, t] of [[0, 0.3], [0, 0.55], [0, 0.8], [1, 0.12], [1, 0.3], [1, 0.48], [1, 0.66]]) for (let i = 1; i < keel.length; i++) {
      const pt = (r, u) => { const a = r[j], b = r[j + 1]; return V3(s * THREE.MathUtils.lerp(a.x, b.x, u), THREE.MathUtils.lerp(a.y, b.y, u), a.z); }, A = keel[i - 1], C = keel[i], nrm = j ? V3(s * 0.72, -0.69, 0) : V3(s * 0.94, -0.33, 0), ang = -s * (j ? 0.76 : 0.34);
      const ring = r => [pt(r, t - 0.05).addScaledVector(nrm, -0.4), pt(r, t - 0.03).addScaledVector(nrm, 1.7), pt(r, t + 0.05).addScaledVector(nrm, 1.7), pt(r, t + 0.08).addScaledVector(nrm, -0.4)];
      B.add(M.hull, loft([ring(A), ring(C)]));
      const p = pt(A, t + 0.01).addScaledVector(nrm, 1.72), q = pt(C, t + 0.01).addScaledVector(nrm, 1.72), n = Math.floor(p.distanceTo(q) / 3.6);
      for (let k = 0; k < n; k++) { if (K() < 0.22) continue; const c = p.clone().lerp(q, (k + 0.5) / n); B.box(K() > 0.35 ? M.window : M.room, 0.2, 0.85, 1.9, c.x, c.y, c.z, new THREE.Euler(0, 0, ang)); }
    }
    // 龍骨下緣脊鰭、腹部吊艙、外露管束
    const blade = (z, h, w) => [V3(-w, -92, z), V3(w, -92, z), V3(w * 0.3, -92 - h, z), V3(-w * 0.3, -92 - h, z)];
    B.add(M.ceramic, loft([blade(-60, 4, 2), blade(20, 26, 6), blade(110, 34, 7), blade(210, 30, 5), blade(262, 12, 2)]));
    B.box(M.teal, 0.8, 0.8, 150, 0, -124, 120);
    for (const s of [-1, 1]) for (const [x, y, r] of [[52, -76, 1.1], [49.5, -78.6, 0.7], [55, -73, 0.7]]) B.pipe(M.copper, V3(s * (x + 2), y, -40), V3(s * (x + 2), y, 230), r, 10);
    for (const s of [-1, 1]) for (let z = -36; z < 230; z += 19) B.box(M.steel, 9, 1, 2, s * 53.4, -75, z, new THREE.Euler(0, 0, s * 0.76));
    // 上揚尾翼與下反腹翼：避開降落航道，左右各一
    const fin = (z0, z1, x, y, t) => [V3(x - t, y, z0), V3(x, y, z0 - 5), V3(x + t, y, z0), V3(x + t, y, z1), V3(x - t, y, z1)], flip = r => r.map(p => V3(-p.x, p.y, p.z));
    for (const f of [r => r, flip]) {
      const up = [fin(300, 420, 88, -20, 4), fin(372, 446, 112, 22, 2.2), fin(414, 462, 126, 50, 0.9)], dn = [fin(300, 410, 62, -58, 4), fin(360, 440, 92, -98, 2), fin(392, 452, 104, -118, 0.8)];
      for (const q of [up, dn]) { const st = q.map(f); B.add(M.ceramic, loft(st)); B.armor(M.ceramic, st, rnd, { cellU: 16, cellV: 9, density: 0.45, thick: 0.5 }); }
      B.add(M.copper, loft([fin(406, 459, 123, 44, 1.35), fin(414.6, 462.6, 126.2, 50.4, 1.1)].map(f))); B.add(M.copper, loft([fin(385, 449.6, 101.6, -114, 1.2), fin(392.6, 452.6, 104.2, -118.4, 1)].map(f)));
    }
    // 推進艙噴口外框
    for (const [x, y, w, h] of this.dimensions.NOZZLES) {
      const r = (z, a, b, k) => [V3(x - a + k, y + b, z), V3(x + a - k, y + b, z), V3(x + a, y, z), V3(x + a - k, y - b, z), V3(x - a + k, y - b, z), V3(x - a, y, z)];
      B.add(M.hullDark, loft([r(440, w * 0.62, h * 0.8, 3), r(462, w * 0.64, h * 0.82, 3), r(475, w * 0.56, h * 0.66, 2.5)])); B.add(M.copper, loft([r(474, w * 0.575, h * 0.69, 2.5), r(476.4, w * 0.55, h * 0.64, 2.5)]));
      B.add(M.thrust, loft([r(476.3, w * 0.49, h * 0.52, 2), r(476.7, w * 0.48, h * 0.5, 2)])); for (let k = -3; k <= 3; k++) B.box(M.black, 0.35, h * 1.05, 1.2, x + k * w / 7.5, y, 477);
    }
    const label = CarrierTextures.label(`${this.dimensions.NAME}  ${this.dimensions.HULL_NUMBER}`, { h: 128, font: '700 96px "Arial Narrow", Arial, sans-serif' });
    const name = new THREE.Mesh(new THREE.PlaneGeometry(64, 8), new THREE.MeshStandardMaterial({ map: label, emissive: 0xffffff, emissiveMap: label, emissiveIntensity: 0.6, transparent: true, polygonOffset: true, polygonOffsetFactor: -4 })); name.position.set(0, -13.5, 462.4); this.add(name);
  }

  /* ───────────── 貫通式機庫 ───────────── */
  _buildHangar() {
    const D = this.dimensions, M = this.materials, B = this._inner, f = D.HANGAR_FLOOR_Y, z0 = D.HANGAR_Z0, z1 = D.HANGAR_Z1, hw = D.HANGAR_WIDTH / 2, L = z1 - z0, zc = (z0 + z1) / 2, clear = f + D.HANGAR_CLEAR_HEIGHT, ceil = -D.DECK_THICKNESS - 0.1, rnd = seededRandom(64);
    const inLift = (z, m) => D.ELEVATORS.some(e => Math.abs(z - e.Z) < D.ELEVATOR_LENGTH / 2 + m);
    B.box(M.hangarFloor, D.HANGAR_WIDTH + 2, 3, L + 6, 0, f - 1.5, zc);
    for (const s of [-1, 1]) B.box(M.hangarWall, 1, ceil - f, L + 1, s * (hw + 0.5), (ceil + f) / 2, zc);
    B.box(M.hangarWall, D.HANGAR_WIDTH + 2, ceil - f, 1, 0, (ceil + f) / 2, z1 + 0.5);
    this._collider('hangar-aft', -61, f, z1, 61, -5, z1 + 1);
    const mark = (m, x, z, w, l, yaw = 0) => B.add(m, new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(yaw), new THREE.Matrix4().makeTranslation(x, f + 0.03, z));
    for (const s of [-1, 1]) mark(M.amber, s * 12.5, zc, 0.4, L);
    for (const p of this.hangarSpots) { for (const s of [-1, 1]) mark(M.white, p.x, p.z + s * 8.2, 20, 0.22); mark(M.white, p.x, p.z, 17, 0.14); mark(M.white, p.x + Math.sign(p.x) * 10, p.z, 0.22, 16.4); }
    for (const e of D.ELEVATORS) for (const s of [-1, 1]) { B.box(M.hazard, D.ELEVATOR_WIDTH + 2.4, 0.06, 1.2, e.X, f + 0.03, e.Z + s * (D.ELEVATOR_LENGTH / 2 + 0.6)); B.box(M.hazard, 1.2, 0.06, D.ELEVATOR_LENGTH, e.X + s * (D.ELEVATOR_WIDTH / 2 + 0.6), f + 0.03, e.Z); }
    // 肋拱：每 20 公尺一道，兩側柱向內斜撐，取代平直鋼柱；升降井處中斷
    this._lamps = [];
    for (let z = z0 + 10; z < z1; z += 20) {
      const lift = inLift(z, 1.5);
      for (const s of [-1, 1]) {
        const P = (x, y, dz) => V3(s * x, y, z + dz);
        B.add(M.hangarSteel, loft([[P(59.9, f, -1.1), P(57.9, f, -1.1), P(57.9, f, 1.1), P(59.9, f, 1.1)], [P(59.9, clear - 6, -0.8), P(58.2, clear - 6, -0.8), P(58.2, clear - 6, 0.8), P(59.9, clear - 6, 0.8)], [P(59.9, clear + 5, -0.8), P(lift ? 57.4 : 51, clear + 4, -0.8), P(lift ? 57.4 : 51, clear + 4, 0.8), P(59.9, clear + 5, 0.8)]]));
        B.box(M.hazard, 2.4, 2, 2.5, s * 58.7, f + 1, z); B.beam(M.teal, P(57.8, f + 3, 0), P(58.1, clear - 7, 0), 0.22);
      }
      if (!lift) B.truss(M.hangarSteel, V3(-hw, ceil - 0.6, z), V3(hw, ceil - 0.6, z), V3(0, clear - ceil + 1.3, 0), 20, 0.42);
      else B.truss(M.hangarSteel, V3(-24.5, ceil - 0.6, z), V3(24.5, ceil - 0.6, z), V3(0, clear - ceil + 1.3, 0), 8, 0.42);
      if (z + 10 < z1) for (const x of [-46, -16, 16, 46]) { if (Math.abs(x) > 40 && inLift(z + 10, 3)) continue;
        B.beam(M.hangarDark, V3(x, ceil, z + 10), V3(x, clear + 2, z + 10), 0.12); B.box(M.hangarDark, 1.6, 0.8, 9, x, clear + 1.5, z + 10); B.box(M.lamp, 1.2, 0.08, 8.4, x, clear + 1.06, z + 10); this._lamps.push(V3(x, clear + 0.9, z + 10)); }
    }
    for (const x of [-25, 25]) B.beam(M.hangarSteel, V3(x, ceil - 1.6, z0), V3(x, ceil - 1.6, z1), 0.8, 2.6);
    for (const x of [-9, 9]) B.beam(M.yellow, V3(x, clear + 0.9, z0 + 4), V3(x, clear + 0.9, z1), 0.5, 0.7);
    // 兩側四層艦員區：待命室、住艙、工坊；走廊有欄杆
    for (const s of [-1, 1]) for (let lv = 0; lv < 4; lv++) {
      const y = f + 8.5 + lv * 3.9, a = z0 + 14, b = z1 - 14, gx = s * (hw - 2.6), rx = s * (hw - 4.6);
      B.box(M.hangarDark, 4.8, 0.3, b - a, s * (hw - 2.4), y, (a + b) / 2);
      for (const [dy, h] of [[0.55, 0.9], [3.3, 0.7]]) B.box(M.hangarWall, 0.3, h, b - a, gx, y + dy, (a + b) / 2);
      for (let z = a; z < b; z += 7) { B.box(M.hangarWall, 0.4, 3.6, 0.7, gx, y + 1.9, z); B.box(rnd() > 0.22 ? M.room : M.hangarDark, 0.14, 2, 4.4, gx, y + 2, z + 2.7); B.box(M.hangarDark, 0.2, 2.2, 1.1, gx - s * 0.12, y + 1.25, z + 5.8); }
      for (const h of [0.6, 1.15]) B.beam(M.yellow, V3(rx, y + h, a), V3(rx, y + h, b), 0.07); for (let z = a; z <= b; z += 3) B.beam(M.yellow, V3(rx, y, z), V3(rx, y + 1.15, z), 0.07);
    }
    // 後牆：巨幅舷號與戰情窗
    const sm = new THREE.MeshStandardMaterial({ map: CarrierTextures.label(`HANGAR ${D.HULL_NUMBER}`, { color: '#27313a' }), transparent: true, roughness: 0.7 }); this.materials.sign = sm; this._interior.push('sign');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(56, 14), sm); sign.position.set(0, f + 11, z1 - 0.1); sign.rotation.y = Math.PI; this.add(sign);
    B.box(M.room, 44, 3, 0.4, 0, f + 21.5, z1 - 0.1); for (let x = -22; x <= 22; x += 4) B.box(M.hangarDark, 0.4, 3.4, 0.7, x, f + 21.5, z1 - 0.2);
    // 管線、消防箱、配電箱、艙門
    for (const s of [-1, 1]) { for (const [y, r, m] of [[clear + 0.8, 0.4, M.red], [clear + 1.9, 0.28, M.blue], [clear + 2.9, 0.5, M.hangarSteel]]) B.pipe(m, V3(s * (hw - 1), y, z0 + 1), V3(s * (hw - 1), y, z1), r);
      for (let z = z0 + 15, i = 0; z < z1 - 4; z += 10, i++) { const x = s * (hw - 0.3); if (i % 2) { B.box(M.red, 0.6, 1.6, 1.2, x, f + 1.6, z); B.box(M.offWhite, 0.06, 0.5, 0.7, x - s * 0.32, f + 1.8, z); for (const k of [-1, 1.1]) B.add(M.red, new THREE.CylinderGeometry(0.15, 0.15, 0.8, 10), new THREE.Matrix4().makeTranslation(x - s * 0.1, f + 1.1, z + k)); B.pipe(M.red, V3(x, f + 2.4, z), V3(x, f + 8.4, z), 0.1); } else { B.box(M.hangarDark, 0.7, 2.6, 2, x, f + 2, z); B.box(M.teal, 0.08, 0.12, 1.2, x - s * 0.36, f + 2.8, z); B.box(M.hangarDark, 0.4, 2.3, 1.3, x, f + 1.15, z + 3); } } }
    // 地面物件：油桶、工具車、訓練用掛載架、貨箱、牽引車
    const cyl = (m, r, h, x, y, z) => B.add(m, new THREE.CylinderGeometry(r, r, h, 12), new THREE.Matrix4().makeTranslation(x, y, z));
    for (const [cx, cz] of [[-54, z1 - 6], [51, z1 - 6], [-54, z0 + 22], [51, z0 + 22]]) for (let i = 0; i < 20; i++) { const x = cx + (i % 5) * 0.72, z = cz + (i / 5 | 0) * 0.74, y = f + (i % 4 === 1 ? 0.92 : 0); cyl([M.blue, M.green, M.red][rnd() * 3 | 0], 0.3, 0.9, x, y + 0.45, z); for (const h of [0.02, 0.45, 0.9]) cyl(M.hangarDark, 0.32, 0.035, x, y + h, z); }
    this.hangarSpots.forEach((p, i) => { if (i % 3) return; const x = p.x + Math.sign(p.x) * 6, z = p.z + 6.6; B.box([M.red, M.blue, M.yellow][i % 9 / 3], 0.75, 0.85, 1.3, x, f + 0.68, z); B.box(M.hangarSteel, 0.85, 0.06, 1.4, x, f + 1.13, z); });
    for (let k = 0; k < 6; k++) { const x = -30 + k * 4, z = z1 - 8; for (const y of [0.7, 1.5, 2.3]) for (const dx of [-0.75, 0, 0.75]) { B.add(M.offWhite, new THREE.CylinderGeometry(0.13, 0.13, 3, 8).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(x + dx, f + y, z)); B.add(M.hangarDark, new THREE.ConeGeometry(0.13, 0.42, 8).rotateX(-Math.PI / 2), new THREE.Matrix4().makeTranslation(x + dx, f + y, z - 1.71)); } for (const dz of [-0.9, 0.9]) for (const dx of [-1.15, 1.15]) B.beam(M.yellow, V3(x + dx, f, z + dz), V3(x + dx, f + 2.7, z + dz), 0.1); }
    for (let i = 0; i < 30; i++) B.box([M.green, M.hangarSteel, M.blue][i % 3], 2.4, 1.5, 2.4, 6 + (i % 10) * 2.7, f + 0.75 + (i / 20 | 0) * 1.52, z1 - 5 - ((i / 10 | 0) % 2) * 2.8);
    for (const [x, z] of [[-40, 290], [-45, 290], [40, 288], [45, 288]]) { B.box(M.yellow, 2.2, 0.9, 3.8, x, f + 0.85, z); B.box(M.hangarDark, 1.7, 0.4, 1.2, x, f + 1.45, z + 0.6); B.beam(M.hangarDark, V3(x, f + 0.6, z - 1.8), V3(x, f + 0.4, z - 4.6), 0.14); for (const a of [-1, 1]) for (const b of [-1.2, 1.2]) B.add(M.hangarDark, new THREE.CylinderGeometry(0.42, 0.42, 0.36, 12).rotateZ(Math.PI / 2), new THREE.Matrix4().makeTranslation(x + a, f + 0.42, z + b)); }
    // 起飛口門框
    const o = this._outer, dh = D.HANGAR_DOOR_HEIGHT;
    o.box(M.hullDark, 124, ceil - f - dh, 5, 0, (ceil + f + dh) / 2, z0 - 1.6); for (const s of [-1, 1]) { o.box(M.hullDark, 5, dh, 5, s * 58.6, f + dh / 2, z0 - 1.6); o.box(M.hazard, 0.6, dh, 5.2, s * 56, f + dh / 2, z0 - 1.6); }
    o.box(M.teal, 108, 0.5, 0.3, 0, f + dh + 1.2, z0 - 4.2);
    this._collider('gate-lintel', -61, f + dh, z0 - 4, 61, -5, z0);
  }

  /* 艦艏閘門：四片裝甲板向兩側套疊收入艦身 */
  _buildGate() {
    const D = this.dimensions, M = this.materials, h = D.HANGAR_DOOR_HEIGHT;
    for (const s of [-1, 1]) for (const k of [0, 1]) {
      const g = new THREE.Group(), b = new GeometryBatch(18), w = 28.1;
      b.box(M.hull, w, h - 0.1, 0.7, 0, 0, 0); for (let x = -w / 2 + 3.5; x < w / 2; x += 7) b.box(M.steel, 0.8, h - 1, 1, x, 0, 0);
      for (const y of [-6, 0, 6]) b.box(M.hullDark, w - 1, 1.6, 0.95, 0, y, 0); b.box(M.hazard, w, 1.6, 0.92, 0, -h / 2 + 0.9, 0); if (!k) b.box(M.copper, 0.8, h, 1.05, -s * (w / 2 - 0.5), 0, 0); b.box(M.window, w - 6, 0.8, 1, 0, 8.6, 0);
      b.flush(g); this.add(g); this.hangarDoor.panels.push({ group: g, side: s, index: k });
    }
    this._poseGate();
  }
  _poseGate() {
    const D = this.dimensions, d = this.hangarDoor, y = D.HANGAR_FLOOR_Y + D.HANGAR_DOOR_HEIGHT / 2;
    for (const p of d.panels) { const shut = 14 + p.index * 28, open = 72; p.group.position.set(p.side * Math.max(shut, Math.min(open, 14 + p.index * 0 + d.openness * (open - 14))), y, D.HANGAR_Z0 - 1 - p.index * 1.3); }
  }

  /* ───────────── 升降機 ───────────── */
  _buildElevators() {
    const D = this.dimensions, M = this.materials;
    this.elevators.forEach((e, i) => {
      const { X, Z } = D.ELEVATORS[i], g = new THREE.Group(), b = new GeometryBatch(12), w = D.ELEVATOR_WIDTH - 0.2, l = D.ELEVATOR_LENGTH - 0.2;
      const top = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: CarrierTextures.elevator(D, e.name), roughness: 0.85, metalness: 0.1 }));
      this.materials['elevator' + i] = top.material; top.receiveShadow = true; g.add(top);
      b.box(M.steel, w, 1.1, l, 0, -0.57, 0); b.box(M.hazard, w + 0.1, 0.7, l + 0.1, 0, -0.5, 0); for (const s of [-1, 1]) b.box(M.teal, w - 3, 0.2, 0.25, 0, -0.95, s * l / 2);
      b.flush(g);
      const fence = (parent, gap, y0) => { const r = new GeometryBatch(4), a = w / 2 + gap, c = l / 2 + gap, P = [V3(-a, 0, -c), V3(a, 0, -c), V3(a, 0, c), V3(-a, 0, c)]; P.forEach((p, k) => { const q = P[(k + 1) % 4], n = Math.round(p.distanceTo(q) / 2.4); for (const y of [0.6, 1.15]) r.beam(M.yellow, p.clone().setY(y), q.clone().setY(y), 0.08); for (let j = 0; j < n; j++) { const v = p.clone().lerp(q, j / n); r.beam(M.yellow, v.clone().setY(-0.1), v.clone().setY(1.15), 0.09); } }); r.flush(parent); };
      const rail = new THREE.Group(); fence(rail, -0.3); g.add(rail); e.rail = rail;
      g.position.set(X, e.height, Z); g.name = e.name; this.add(g); e.platform = g;
      const gate = new THREE.Group(); fence(gate, 1.7); gate.position.set(X, 0, Z); this.add(gate); e.gate = gate;
      // 四角磁浮導軌
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x = X + sx * (w / 2 + 0.75), z = Z + sz * (l / 2 - 2.4), H = -D.HANGAR_FLOOR_Y - 0.3; this._inner.box(M.hangarSteel, 0.9, H, 1.6, x, -H / 2 - 0.2, z); this._inner.box(M.teal, 0.12, H - 4, 0.3, x - sx * 0.46, -H / 2, z); }
      this._poseElevator(e);
    });
  }
  _poseElevator(e) {
    e.platform.position.y = e.height;
    const down = THREE.MathUtils.clamp(-e.height / 2, 0, 1);
    const mid = Math.min(down, THREE.MathUtils.clamp((e.height - e.bottomY) / 2, 0, 1)); // 兩端到位後護欄縮回，讓戰機進出
    e.rail.position.y = -1.35 * (1 - mid); e.rail.visible = mid > 0.02;
    e.gate.position.y = -1.35 * (1 - down); e.gate.visible = down > 0.02;
  }


  /* ───────────── 磁軌彈射器、偏流板 ───────────── */
  _buildCatapults() {
    const D = this.dimensions, M = this.materials, y = D.LAUNCH_Y;
    this.catapults.forEach((c, i) => {
      const { X, Z0 } = D.CATAPULTS[i], shuttle = new THREE.Group(), sb = new GeometryBatch(4); sb.box(M.steel, 1.2, 0.3, 3, 0, 0.18, 0); sb.box(M.teal, 0.5, 0.12, 2.6, 0, 0.36, 0); sb.flush(shuttle); shuttle.position.set(X, y, Z0 - 5); this.add(shuttle); c.shuttle = shuttle; c.shuttleHome = Z0 - 5;
      const pivot = new THREE.Group(), b = new GeometryBatch(6), L = 7;
      for (let k = -1; k <= 1; k++) { b.box(M.hullDark, 5.4, 0.3, L, k * 5.5, -0.1, L / 2); b.box(M.black, 4.6, 0.08, L - 1, k * 5.5, 0.06, L / 2); for (let z = 1; z < L - 0.4; z += 1) b.box(M.steel, 4.6, 0.08, 0.16, k * 5.5, 0.1, z); }
      b.box(M.hazard, 16.4, 0.32, 0.5, 0, -0.08, L); b.flush(pivot); pivot.position.set(X, y + 0.1, Z0 + 12); this.add(pivot);
      const struts = [-5.4, 0, 5.4].map(x => { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1, 8).rotateX(Math.PI / 2), M.wire); s.userData.x = X + x; this.add(s); return s; });
      this.blastDeflectors.pivots.push({ pivot, struts, z: Z0 + 12 }); c.deflector = pivot;
    });
    this._poseDeflectors();
  }
  _poseDeflectors() {
    const a = this.blastDeflectors.angle, L = 4.6, p = V3(), q = V3(), y0 = this.dimensions.LAUNCH_Y;
    for (const { pivot, struts, z } of this.blastDeflectors.pivots) {
      pivot.rotation.x = -a;
      for (const s of struts) {
        p.set(s.userData.x, y0 + Math.sin(a) * L - 0.1, z + Math.cos(a) * L); q.set(s.userData.x, y0, z + 7);
        s.visible = a > 0.05; s.position.copy(p).add(q).multiplyScalar(0.5); s.scale.set(1, 1, p.distanceTo(q)); s.quaternion.setFromUnitVectors(V3(0, 0, 1), q.clone().sub(p).normalize());
      }
    }
  }


  /* ───────────── 光學助降 ───────────── */
  _buildLandingAid() {
    const M = this.materials, g = new THREE.Group(), b = new GeometryBatch(4), z = 372;
    const lit = (c, i = 3) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i });
    const P = V3(-27, 1.6, z);
    b.box(M.steel, 4.4, 0.25, 4, 0, -0.9, 0);
    b.box(M.black, 1.1, 3.4, 0.5, 0, 1.3, 0); b.box(M.black, 7.4, 0.55, 0.3, 0, 1.3, -0.05);
    const gm = lit(0x2dff7a, 3.5), rm = lit(0xff2a1c, 0.25), disc = new THREE.CylinderGeometry(0.17, 0.17, 0.1, 12).rotateX(Math.PI / 2);
    const at = (x, y) => new THREE.Matrix4().makeTranslation(x, y, 0.3);
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) b.add(gm, disc, at(s * (1.05 + k * 0.6), 1.3));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) b.add(rm, disc, at(s * 0.78, 2 + k * 0.45));
    b.flush(g);
    const ball = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.12, 16).rotateX(Math.PI / 2), lit(0xffa51f, 5)); ball.position.set(0, 1.3, 0.3); g.add(ball);
    g.scale.setScalar(1.6); g.position.copy(P); g.rotation.y = 0; this.add(g);
    /** deviation：觀看者相對 3.5° 下滑道的角度偏差（度），正值＝偏高 */
    this.landingAid = { group: g, ball, waveOff: rm, position: P, deviation: 0 };
  }
  _updateLandingAid(camera) {
    const L = this.landingAid, p = V3().copy(camera.position).sub(this.position).sub(this.landingZone.touchdown);
    const back = -p.dot(this.landingZone.direction); if (back < 5) return;
    L.deviation = THREE.MathUtils.radToDeg(Math.atan2(p.y, back) - this.dimensions.LANDING.GLIDE_SLOPE);
    L.ball.position.y = 1.3 + THREE.MathUtils.clamp(L.deviation / 1.5, -1, 1) * 1.35;
    L.waveOff.emissiveIntensity = L.deviation < -1.2 && Math.sin(this.time * 10) > 0 ? 6 : 0.25;
  }


  /* ───────────── 無軸升力環：葉片由環緣驅動、中心鏤空 ───────────── */
  _buildLiftRings() {
    const D = this.dimensions, M = this.materials, B = this._outer, SEG = 48, blurMap = CarrierTextures.fanBlur();
    this._blurMat = new THREE.MeshBasicMaterial({ map: blurMap, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }); this._downwash = this._createDownwashMaterial();
    const list = D.RINGS.flatMap(r => [{ ...r, s: 1 }, { ...r, X: -r.X, s: -1 }]);
    list.forEach((o, i) => {
      const C = V3(o.X, D.RING_Y, o.Z), R = o.R, mt = new THREE.Matrix4().makeTranslation(C.x, C.y, C.z);
      // 前薄後厚、外側壓低的刀鋒形環殼
      const prof = [[R, 9], [R + 3, 12], [R + 7, 9], [R + 11, 0], [R + 7, -9], [R + 2, -12], [R, -9]];
      const P = (k, a) => { const t = a / SEG * Math.PI * 2, [r, y] = prof[k % prof.length], back = 0.5 + 0.5 * Math.sin(t), e = r > R + 1 ? (r - R) * (0.8 + 0.75 * back) + R : r; return [Math.cos(t) * e, y * (0.62 + 0.42 * back), Math.sin(t) * e]; };
      const part = ks => { const pos = []; for (const k of ks) for (let a = 0; a < SEG; a++) { const q = [P(k, a), P(k, a + 1), P(k + 1, a + 1), P(k + 1, a)]; pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };
      B.add(M.ceramic, part([1, 2]), mt); B.add(M.hull, part([3, 4]), mt); B.add(M.black, part([0, 5]), mt); B.add(M.steel, part([6]), mt);
      const glow = (r, y, w) => B.add(M.teal, new THREE.TorusGeometry(r, w, 5, 64).rotateX(Math.PI / 2), new THREE.Matrix4().makeTranslation(C.x, C.y + y, C.z)); glow(R - 0.2, 5.4, 0.35); glow(R - 0.2, -5.4, 0.35);
      for (let k = 0; k < 24; k++) { // 環緣線圈艙與裝甲片
        const t = (k + 0.5) / 24 * Math.PI * 2, back = 0.5 + 0.5 * Math.sin(t), e = R + 11 * (0.8 + 0.75 * back), n = V3(Math.cos(t), 0, Math.sin(t)), c = C.clone().addScaledVector(n, e - 0.6);
        B.box(k % 6 === 1 ? M.copper : M.black, 2.4, 3.2, 5.6, c.x, c.y, c.z, new THREE.Euler(0, -t, 0)); if (k % 3 === 0) B.box(M.window, 0.5, 0.8, 3.6, c.x + n.x * 1.2, c.y, c.z + n.z * 1.2, new THREE.Euler(0, -t, 0));
      }
      // 對轉葉片：根部在環緣，向內伸到中央光環
      const N = 22, span = R * 0.68, rotors = [[2.4, 1], [-2.8, -1]].map(([y, dir]) => {
        const geo = new THREE.BoxGeometry(span, 0.4, R * 0.15, 8, 1, 2), q = geo.attributes.position;
        for (let j = 0; j < q.count; j++) { const t = q.getX(j) / span + 0.5, pitch = THREE.MathUtils.lerp(1.0, 0.42, t) * dir, c = q.getZ(j) * (0.45 + 0.65 * t), v = q.getY(j) * (0.6 + t); q.setXYZ(j, q.getX(j) + R - 0.7 - span / 2, v * Math.cos(pitch) - c * Math.sin(pitch), v * Math.sin(pitch) + c * Math.cos(pitch) - (1 - t) * (1 - t) * R * 0.22 * dir); }
        geo.computeVertexNormals(); const g = new THREE.Group(), im = new THREE.InstancedMesh(geo, M.blade, N), m = new THREE.Matrix4(); for (let k = 0; k < N; k++) im.setMatrixAt(k, m.makeRotationY(k / N * Math.PI * 2)); im.receiveShadow = true;
        const inner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.31, R * 0.014, 6, 48).rotateX(Math.PI / 2), M.teal), rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.9, 0.7, 6, 64).rotateX(Math.PI / 2), M.steel), blur = new THREE.Mesh(new THREE.RingGeometry(R * 0.33, R - 1, 48).rotateX(-Math.PI / 2), this._blurMat);
        g.add(im, inner, rim, blur); g.position.set(C.x, C.y + y, C.z); this.add(g); this._spinners.push({ object: g, speed: dir * o.s * 210 / R }); return g;
      });
      // 前掠翼臂：兩支刀形主梁＋管束
      for (const [dz, sw] of [[-R * 0.55, 26], [R * 0.5, -14]]) {
        const edge = o.s * (o.X * o.s - Math.sqrt(R * R - dz * dz) - 3), x0 = o.s * 84, sec = (x, z, c, y0, y1) => [V3(x, (y0 + y1) / 2, z - c), V3(x, y1, z - c * 0.35), V3(x, y1, z + c * 0.5), V3(x, (y0 + y1) / 2, z + c), V3(x, y0, z + c * 0.5), V3(x, y0, z - c * 0.35)];
        const arm = [sec(x0, C.z + dz + sw, 17, -47, -22), sec((x0 + edge) / 2, C.z + dz + sw * 0.4, 10, -45, -32), sec(edge, C.z + dz, 9, -45.5, -34)];
        B.add(M.hull, loft(arm)); B.armor(M.hull, arm, this._rnd, { cellU: 10, cellV: 7, density: 0.6, thick: 0.6 }); B.pipe(M.copper, V3(x0, -48, C.z + dz + sw), V3(edge, -46.5, C.z + dz), 0.9, 10); B.beam(M.teal, V3(x0, -20.9, C.z + dz + sw), V3((x0 + edge) / 2, -31.6, C.z + dz + sw * 0.4), 0.5);
      }
      const pts = new THREE.Points(this._downwashGeometry(420, i), this._downwash); pts.position.copy(C).setY(C.y - 9); pts.scale.setScalar(R); pts.frustumCulled = false; pts.renderOrder = 3; this.add(pts); pts.onBeforeRender = r => { this._downwash.uniforms.uViewH.value = r.domElement.height; };
      this.fans.push({ index: i, center: C, radius: R, rotors, downwash: pts }); this._collider(`ring-${i + 1}`, C.x - R - 14, C.y - 13, C.z - R - 11, C.x + R + 14, C.y + 13, C.z + R + 18);
    });
  }
  _downwashGeometry(n, seed) {
    const r = seededRandom(100 + seed), d = new Float32Array(n * 3), g = new THREE.BufferGeometry();
    for (let i = 0; i < n; i++) { d[i * 3] = r() * Math.PI * 2; d[i * 3 + 1] = 0.32 + Math.sqrt(r()) * 0.66; d[i * 3 + 2] = r(); }
    g.setAttribute('position', new THREE.BufferAttribute(d, 3)); return g; // (角度, 半徑, 相位)
  }
  _createDownwashMaterial() {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uViewH: { value: 900 }, uColor: { value: new THREE.Color(0xeaf4ff) }, uAlpha: { value: 0.2 } },
      vertexShader: `uniform float uTime,uViewH; varying float vA;
        void main(){ float t=fract(position.z+uTime*(.55+.2*fract(position.z*17.))); float a=position.x+uTime*1.4+t*1.6; float r=position.y*(1.-.22*t+.75*t*t);
          vec4 mv=modelViewMatrix*vec4(cos(a)*r,-t*3.,sin(a)*r,1.); gl_Position=projectionMatrix*mv;
          gl_PointSize=min(220.,(3.+t*24.)*projectionMatrix[1][1]*uViewH*.5/max(1.,-mv.z)); vA=smoothstep(0.,.08,t)*(1.-t)*(1.-t); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying float vA;
        void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(uColor,uAlpha*vA*smoothstep(1.,0.,d));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }


  /* ───────────── 指揮拱橋：橫跨降落甲板上方 ───────────── */
  _buildCommandArch() {
    const M = this.materials, B = this._outer, rnd = this._rnd, K = seededRandom(77);
    // 兩支前傾拱腿，根部埋入肩甲；甲板上方淨高 44 公尺、淨寬 124 公尺
    const leg = (s, y, x, w, z, c) => [V3(s * (x - w), y, z - c * 0.5), V3(s * x, y, z - c), V3(s * (x + w), y, z - c * 0.5), V3(s * (x + w), y, z + c * 0.6), V3(s * x, y, z + c), V3(s * (x - w), y, z + c * 0.6)];
    for (const s of [-1, 1]) {
      const st = [leg(s, -12, 82, 8, -26, 34), leg(s, 14, 82, 7, -40, 25), leg(s, 40, 74, 7, -56, 21), leg(s, 58, 60, 9, -64, 22)];
      B.add(M.ceramic, loft(st)); B.armor(M.ceramic, st, rnd, { cellU: 9, cellV: 9, density: 0.5, thick: 0.5 });
      B.beam(M.teal, V3(s * 74.6, 0, -34), V3(s * 74.8, 14, -40), 0.5); B.beam(M.teal, V3(s * 74.8, 14, -40), V3(s * 66.8, 40, -56), 0.5);
      for (let y = 4; y < 40; y += 3.6) for (let k = 0; k < 6; k++) if (K() > 0.3) { const t = y < 14 ? (y + 12) / 26 : 1 + (y - 14) / 26, x = t < 1 ? 90 - t : 89 - (t - 1) * 8, z = t < 1 ? -26 - 14 * t : -40 - 16 * (t - 1); B.box(K() > 0.4 ? M.window : M.room, 1.6, 0.8, 1.8, s * (x - 0.3), y, z - 7 + k * 3.4); }
      this._collider(s < 0 ? 'arch-port' : 'arch-stbd', s < 0 ? -90 : 67, -5, -85, s < 0 ? -67 : 90, 62, 10);
    }
    // 橋身：如新月般的翼形，前後緣是連續觀景窗
    const span = [-74, -56, -30, 0, 30, 56, 74], sec = x => { const u = Math.abs(x) / 74, y = 60 - 12 * u * u, c = 27 - 10 * u, h = 8.5 - 3.4 * u, z = -66 + 8 * u; return [V3(x, y - 0.5, z - c), V3(x, y + h * 0.55, z - c * 0.62), V3(x, y + h, z - c * 0.1), V3(x, y + h * 0.6, z + c * 0.7), V3(x, y - 0.5, z + c), V3(x, y - h * 0.5, z + c * 0.6), V3(x, y - h * 0.6, z - c * 0.5)]; };
    const bridge = span.map(sec); B.add(M.ceramic, loft(bridge)); B.armor(M.ceramic, bridge, rnd, { cellU: 12, cellV: 8, density: 0.4, thick: 0.5, skip: n => Math.abs(n.z) > 0.55 });
    const strip = (i0, i1, t0, t1, m, o) => { for (let k = 1; k < bridge.length; k++) { const q = (r, t) => r[i0].clone().lerp(r[i1], t), n = q(bridge[k], 0.5).sub(q(bridge[k - 1], 0.5)).cross(bridge[k][i1].clone().sub(bridge[k][i0])).normalize(); if (n.z * (i0 === 0 ? -1 : 1) < 0) n.negate(); const cells = Math.round(bridge[k][i0].distanceTo(bridge[k - 1][i0]) / 3); for (let c = 0; c < cells; c++) { const a = (c + 0.07) / cells, b = (c + 0.93) / cells, w = (u, t) => q(bridge[k - 1], t).lerp(q(bridge[k], t), u), ring = [w(a, t0), w(b, t0), w(b, t1), w(a, t1)]; B.add(m, loft([ring.map(p => p.clone().addScaledVector(n, -0.2)), ring.map(p => p.clone().addScaledVector(n, o))])); } } };
    strip(0, 1, 0.2, 0.75, M.window, 0.35); strip(3, 4, 0.15, 0.6, M.window, 0.35); strip(4, 5, 0.25, 0.5, M.room, 0.3);
    this._collider('arch-bridge', -74, 44, -95, 74, 70, -36);
    // 上層建築：偏右的指揮塔、陣列雷達盤、感測尖塔；刻意不對稱
    const tw = (x, z, a, c, y) => [V3(x - a, y, z - c * 0.6), V3(x, y, z - c), V3(x + a, y, z - c * 0.6), V3(x + a, y, z + c * 0.7), V3(x - a, y, z + c * 0.7)];
    const tower = [tw(24, -66, 15, 19, 63), tw(25, -64, 11, 15, 74), tw(26, -61, 12.5, 17, 80), tw(27, -58, 7, 10, 90), tw(28, -54, 2, 5, 112)];
    B.add(M.hull, loft(tower)); B.armor(M.hull, tower.slice(0, 2), rnd, { cellU: 6, cellV: 5, density: 0.6, thick: 0.4 }); B.add(M.copper, loft([tw(27.9, -54.6, 2.5, 5.7, 107), tw(28, -54, 2.2, 5.2, 112.4)]));
    for (let k = 0; k < 9; k++) { for (const s of [-1, 1]) { const x = 26 + s * 12.1; B.box(M.window, 0.8, 2.1, 2, x, 77.6, -72 + k * 2.5); } B.box(M.window, 2.2, 2.1, 0.7, 15.6 + k * 2.6, 77.6, -48.9); }
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) B.box(M.window, 2.4, 2.1, 0.8, 26 + s * (1.5 + k * 2.35), 77.6, -77.4 + k * 1.28, new THREE.Euler(0, -s * 0.5, 0));
    for (const [x, h, r] of [[-22, 30, 0.8], [-28, 20, 0.5], [-16, 16, 0.4], [44, 18, 0.5], [50, 12, 0.35]]) { const y = 64.5 - Math.abs(x) * 0.06; B.add(M.steel, new THREE.CylinderGeometry(r * 0.2, r, h, 8), new THREE.Matrix4().makeTranslation(x, y + h / 2, -66)); for (let k = 1; k < 4; k++) B.box(M.steel, 5 - k, 0.2, 0.2, x, y + h * k / 4, -66); }
    const disc = (x, y, z, r, speed) => { const g = new THREE.Group(), b = new GeometryBatch(8); b.add(M.steel, new THREE.CylinderGeometry(1.2, 2, 5, 14), new THREE.Matrix4().makeTranslation(0, 1.5, 0)); b.add(M.ceramic, new THREE.CylinderGeometry(r * 0.55, r, 1.4, 32), new THREE.Matrix4().makeTranslation(0, 5.2, 0)); b.add(M.hullDark, new THREE.CylinderGeometry(r, r * 0.6, 1.4, 32), new THREE.Matrix4().makeTranslation(0, 3.8, 0)); b.box(M.copper, r * 1.7, 0.3, 1.6, 0, 5.9, 0); b.box(M.teal, r * 0.7, 0.25, 0.7, r * 0.55, 6.05, 0); b.flush(g); g.position.set(x, y, z); this.add(g); this._spinners.push({ object: g, speed }); return g; };
    this.radars = [disc(-42, 61, -62, 11, 0.7), disc(4, 67.4, -60, 5, -1.4)];
    // 降落管制艙：掛在橋身後下緣，正對進場方向
    B.add(M.hullDark, loft([tw(0, -42, 13, 7, 56), tw(0, -41, 15, 9, 51.5), tw(0, -42, 9, 6, 48.5)])); for (let k = -5; k <= 5; k++) B.box(M.window, 2.3, 2, 0.6, k * 2.55, 53.4, -35.6);
  }

  /* ───────────── 艦尾主推進與尾焰 ───────────── */
  _buildEngines() {
    const D = this.dimensions;
    this.engines = { thrust: 0.6, target: 0.6, plumes: [], nozzles: D.NOZZLES.map(([x, y, w, h]) => ({ position: V3(x, y, 476), width: w, height: h })) };
    // 每個噴口三層套疊的扁平火舌；以預乘 alpha 混合，在白雲前也看得清楚
    this._plume = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: { value: 0 }, uThrust: { value: 0.6 }, uDay: { value: 1 } },
      vertexShader: `attribute vec3 aInfo; uniform float uTime,uThrust; varying float vT,vA,vLayer,vSeed; varying vec3 vN,vV;
        void main(){ vT=position.z; vA=aInfo.x; vLayer=aInfo.y; vSeed=aInfo.z; float len=mix(30.,210.,uThrust)*(1.-.24*vLayer)*(1.+.035*sin(uTime*23.+vSeed*9.));
          float pinch=1.-.16*sin(min(1.,vT*3.4)*3.1416); vec3 p=position; float w=vT*vT; 
          p.xy*=pinch*(1.-.55*w); p.x+=sin(vT*9.-uTime*17.+vSeed*5.)*1.5*vT; p.y+=sin(vT*11.-uTime*21.+vSeed*3.)*1.2*vT; p.z=vT*len;
          vec4 mv=modelViewMatrix*vec4(p,1.); vN=normalMatrix*normal; vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform float uTime,uThrust,uDay; varying float vT,vA,vLayer,vSeed; varying vec3 vN,vV;
        float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ float f=abs(dot(normalize(vN),normalize(vV))); float edge=smoothstep(.02,.75,f);
          float s=n(vec2(abs(vA-.5)*22.+vSeed*7.,vT*7.-uTime*9.))*.6+n(vec2(abs(vA-.5)*46.,vT*17.-uTime*19.))*.4;
          float fade=(1.-smoothstep(.12,1.,vT+(s-.5)*.42)); 
          float dia=pow(max(0.,sin(vT*42.-.6)),4.)*exp(-vT*4.2)*uThrust; 
          vec3 hot=vec3(1.7,1.75,1.9), mid=vec3(1.25,.55,.16), cool=vec3(.8,.2,.06);
          vec3 c=mix(hot,mid,smoothstep(.0,.13+.05*vLayer,vT)); c=mix(c,cool,smoothstep(.28,.95,vT+(.5-s)*.3)); c+=vec3(.7,.85,1.2)*dia;
          float a=edge*fade*(.3+.13*vLayer)*(.55+.75*s)*smoothstep(0.,.15,uThrust); a=clamp(a+dia*edge*.35,0.,1.);
          gl_FragColor=vec4(c*a*1.05,a*mix(.3,.9,uDay)); 
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.engines.nozzles.forEach((nz, i) => {
      const pos = [], nor = [], info = [], A = 40, Z = 26;
      for (let layer = 0; layer < 3; layer++) {
        const s = 1 - layer * 0.27, P = (a, t) => { const q = a / A * Math.PI * 2, e = (v, p) => Math.sign(v) * Math.abs(v) ** p, c = Math.cos(q), d = Math.sin(q); return { p: [e(c, 0.55) * nz.width / 2 * s, e(d, 0.7) * nz.height / 2 * s, t / Z], n: [c * 0.55, d, 0.12], i: [a / A, layer, i * 0.37 + layer * 0.21] }; };
        for (let a = 0; a < A; a++) for (let t = 0; t < Z; t++) for (const v of [P(a, t), P(a + 1, t), P(a + 1, t + 1), P(a, t), P(a + 1, t + 1), P(a, t + 1)]) { pos.push(...v.p); nor.push(...v.n); info.push(...v.i); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
      const m = new THREE.Mesh(g, this._plume); m.position.copy(nz.position); m.frustumCulled = false; m.renderOrder = 5; this.add(m); this.engines.plumes.push(m);
    });
    // 尾流火星與熱霧
    const r = seededRandom(404), N = 900, d = new Float32Array(N * 3), o = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const nz = this.engines.nozzles[i % this.engines.nozzles.length]; d.set([nz.position.x + (r() - 0.5) * nz.width * 0.85, nz.position.y + (r() - 0.5) * nz.height * 0.8, nz.position.z], i * 3); o.set([r(), r()], i * 2); }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(d, 3)); eg.setAttribute('aO', new THREE.BufferAttribute(o, 2));
    this._embers = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uThrust: { value: 0.6 }, uViewH: { value: 900 } },
      vertexShader: `attribute vec2 aO; uniform float uTime,uThrust,uViewH; varying float vA,vS; void main(){ float t=fract(aO.x+uTime*(.7+.5*aO.y)); vS=step(.55,aO.y); vec3 p=position; float sp=t*mix(16.,8.,vS);
        p.x+=sin(aO.x*90.)*sp; p.y+=cos(aO.y*70.)*sp; p.z+=t*mix(60.,340.,uThrust); vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        gl_PointSize=min(160.,mix(7.+t*30.,.8,vS)*projectionMatrix[1][1]*uViewH*.5/max(1.,-mv.z)); vA=smoothstep(0.,.12,t)*(1.-t)*uThrust; }`,
      fragmentShader: `varying float vA,vS; void main(){ float d=length(gl_PointCoord-.5)*2.; vec3 c=mix(vec3(.82,.8,.8),vec3(2.2,1.1,.4),vS); gl_FragColor=vec4(c,vA*mix(.13,1.,vS)*smoothstep(1.,0.,d)); 
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    const embers = new THREE.Points(eg, this._embers); embers.frustumCulled = false; embers.renderOrder = 4; embers.onBeforeRender = q => { this._embers.uniforms.uViewH.value = q.domElement.height; }; this.add(embers);
    this._nozzleGlow = new THREE.PointsMaterial({ map: CarrierTextures.glow(), color: 0xffb070, size: 60, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const glow = new THREE.Points(new THREE.BufferGeometry().setFromPoints(this.engines.nozzles.map(n => n.position.clone().add(V3(0, 0, 3)))), this._nozzleGlow); glow.renderOrder = 6; this.add(glow);
  }


  /* ───────────── 燈光 ───────────── */
  _buildLights() {
    const D = this.dimensions, L = D.LANDING, glow = CarrierTextures.glow(), y = D.LAUNCH_Y, line = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
    const points = (list, color, size, min = 5) => {
      const g = new THREE.BufferGeometry().setFromPoints(list), m = new THREE.PointsMaterial({ map: glow, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', `gl_PointSize = max(gl_PointSize, ${min.toFixed(1)});\n#include <logdepthbuf_vertex>`); }; const p = new THREE.Points(g, m); p.renderOrder = 4; this.add(p); return m;
    };
    this._deckGlow = [points(this._edgeLights, 0x4aa8ff, 1.8), points([-1, 1].flatMap(s => line(50, i => V3(s * 24, 0.2, L.THRESHOLD_Z - i * 12))), 0xfff0cf, 1.6), points(line(23, i => V3(-22 + i * 2, 0.2, L.THRESHOLD_Z + 3)), 0x37ff86, 1.8), points(D.CATAPULTS.flatMap(c => [-1, 1].flatMap(s => line(Math.floor((c.Z0 - c.Z1) / 15), i => V3(c.X + s * 9, y + 0.2, c.Z0 - i * 15)))), 0x7ff4ff, 1.4)];
    this._lampGlow = points(this._lamps, 0xd7e8ff, 6, 2);
    this._navGlow = [points([V3(244, -40, 98), V3(126, 51, 440), V3(48, -46, -404)], 0x2bff5e, 14, 9), points([V3(-244, -40, 98), V3(-126, 51, 440), V3(-48, -46, -404)], 0xff2f22, 14, 9)];
    this._strobe = points([V3(28, 113.5, -54), V3(0, -127, 120), V3(104, -119, 440), V3(-104, -119, 440), V3(0, -47, -483)], 0xffffff, 20, 12);
    const F = this._flowQuads, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(F.pos, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(F.col, 3)); this._flow.side = THREE.DoubleSide; this.add(new THREE.Mesh(g, this._flow));
  }

  /** 'day' | 'dusk' | 'night'：只切換艦上燈光；天空與太陽由場景負責 */
  setTimeOfDay(mode) {
    const p = { day: { deck: 0.3, nav: 0.5, win: 0.6, flood: 0, hangar: 430, wash: 0.17, blur: 0xffffff, flow: 1.1, plume: 1 }, dusk: { deck: 0.85, nav: 0.9, win: 1.8, flood: 420, hangar: 430, wash: 0.12, blur: 0xb79a8c, flow: 1.3, plume: 0.5 }, night: { deck: 1, nav: 1, win: 2.5, flood: 1500, hangar: 250, wash: 0.06, blur: 0x39444f, flow: 1.3, plume: 0 } }[mode];
    if (!p) throw new Error(`未知的時段：${mode}`);
    this.timeOfDay = mode; const M = this.materials;
    this._deckGlow.forEach(m => { m.opacity = p.deck; }); this._navGlow.forEach(m => { m.opacity = p.nav; }); M.window.emissiveIntensity = p.win; M.teal.emissiveIntensity = 1.2 + p.win; M.room.emissiveIntensity = 0.7 + p.win * 0.25;
    this._light.uLamp.value = 0.95; this._light.uDay.value = mode === 'day' ? 1 : 0.35; this._downwash.uniforms.uAlpha.value = p.wash; this._blurMat.color.setHex(p.blur); this._flow.uniforms.uGain.value = p.flow; this._plume.uniforms.uDay.value = p.plume;
  }

  /* ───────────── 佔位戰機與艦員 ───────────── */
  _placeJets() {
    this._jets.forEach((t, k) => { for (const list of [PARKED.deck, PARKED.hangar]) { const own = list.filter((_, i) => i % this._jets.length === k); if (own.length) instanceGroup(t, own, this.detail); } });
  }
  /** 身高 1.8 公尺的艦員，背心顏色依職務區分 */
  _placeCrew() {
    const D = this.dimensions, r = seededRandom(808), f = D.HANGAR_FLOOR_Y, hw = D.HANGAR_WIDTH / 2, list = [], add = (x, y, z) => list.push({ x, y, z, yaw: r() * 7 });
    const near = (x, y, z, n, s) => { for (let i = 0; i < n; i++) { const a = r() * 7, d = s * (0.8 + r() * 0.45); add(x + Math.cos(a) * d, y, z + Math.sin(a) * d); } };
    this.deckSpots.forEach(p => near(p.x, 0, p.z, 3, 9)); D.CATAPULTS.forEach(c => near(c.X, D.LAUNCH_Y, c.Z0, 7, 10.5));
    this.hangarSpots.forEach(p => { for (let i = 0; i < 3; i++) add(p.x + (r() - 0.5) * 14, f, p.z + (r() > 0.5 ? 7.6 : -7.6)); });
    for (let i = 0; i < 150; i++) add((r() > 0.5 ? 1 : -1) * (hw - 3.7), f + 8.65 + (r() * 4 | 0) * 3.9, D.HANGAR_Z0 + 16 + r() * (D.HANGAR_LENGTH - 34));
    const part = (color, build) => { const b = new GeometryBatch(1), g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 }); build(b, m); b.flush(g); return g; };
    const vests = [0xe0b51e, 0x3f9a4a, 0x7b3fa0, 0xb5281e, 0x2f63b5, 0xe6e6e0];
    instanceGroup(part(0x2a3038, (b, m) => { for (const s of [-1, 1]) b.box(m, 0.16, 0.85, 0.2, s * 0.11, 0.43, s * 0.05); }), list, this.detail);
    vests.forEach((c, k) => { const own = list.filter((_, i) => i % vests.length === k); instanceGroup(part(c, (b, m) => { b.add(m, taper([-0.2, 0.2, -0.13, 0.13], 0.83, [-0.26, 0.26, -0.15, 0.15], 1.45)); for (const s of [-1, 1]) b.beam(m, V3(s * 0.29, 1.4, 0), V3(s * 0.36, 0.85, -0.1), 0.11); b.add(m, new THREE.SphereGeometry(0.15, 8, 6), new THREE.Matrix4().makeTranslation(0, 1.68, 0)); }), own, this.detail); });
    this.crewCount = list.length;
  }

  /* ───────────── 模擬器整合 ───────────── */

  /** 特效移到 FX_LAYER；機庫內的材質改用燈列照明 */
  _finish() {
    const soft = (m, fade) => {
      m.onBeforeCompile = ((prev) => (s, r) => {
        prev?.call(m, s, r);
        Object.assign(s.uniforms, softDepthUniforms);
        const end = s.vertexShader.lastIndexOf('}');
        s.vertexShader = `varying float vFxDepth;\n${s.vertexShader.slice(0, end)} vFxDepth = gl_Position.w; }`;
        const f = s.fragmentShader, tail = f.lastIndexOf('}'), pre = m.blending === THREE.CustomBlending;
        s.fragmentShader = `varying float vFxDepth;\n${SOFT_DEPTH_GLSL}\n${f.slice(0, tail)}\n float fxSee = softOcclusion( vFxDepth, ${fade.toFixed(1)} ); gl_FragColor${pre ? '' : '.a'} *= fxSee; }`;
      })(m.onBeforeCompile);
      m.depthTest = false; m.needsUpdate = true; m.customProgramCacheKey = () => `carrier-fx-${m.uuid}`;
    };
    const fades = new Map([[this._plume, 4], [this._embers, 4], [this._downwash, 6], [this._blurMat, 0.6]]);
    this.fx = [];
    this.traverse((o) => {
      if (!(o.isPoints || fades.has(o.material))) return;
      if (!o.material.userData.soft) { o.material.userData.soft = true; soft(o.material, fades.get(o.material) ?? 1.5); }
      o.layers.set(FX_LAYER); o.castShadow = false; this.fx.push(o);
    });
    // 流動光帶是不透明的，留在主畫面；補上對數深度
    const F = this._flow;
    F.vertexShader = `#include <common>\n#include <logdepthbuf_pars_vertex>\n${F.vertexShader.replace(/}\s*$/, '\n#include <logdepthbuf_vertex>\n}')}`;
    F.fragmentShader = `#include <logdepthbuf_pars_fragment>\n${F.fragmentShader.replace('void main(){', 'void main(){\n#include <logdepthbuf_fragment>\n')}`;

    // always：整個材質都在機庫；false：依位置判斷（停放的戰機、艦員）
    const lit = (m, always) => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this._light);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShip, vShipN;\nuniform vec3 uShip;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
  vec4 shipP = vec4( position, 1.0 ); vec3 shipN = normal;
  #ifdef USE_INSTANCING
    shipP = instanceMatrix * shipP; shipN = mat3( instanceMatrix ) * shipN;
  #endif
  vShip = ( modelMatrix * shipP ).xyz - uShip; vShipN = shipN;`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vShip, vShipN;\nuniform float uLamp, uGate, uDay;\nuniform vec4 uJet;')
          .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  {
    vec3 n = normalize( vShipN ); ${always ? '' : 'if ( ! gl_FrontFacing ) n = -n;'}
    float row = 0.8 + 0.2 * cos( vShip.z * 0.314159 ), high = smoothstep( -20.0, -12.0, vShip.y );
    float lamp = ( 0.34 + 0.5 * max( n.y, 0.0 ) * row + 0.16 * abs( n.x ) + 0.08 * abs( n.z ) ) * ( 1.0 - 0.65 * high );
    float day = uGate * uDay * smoothstep( -20.0, -120.0, vShip.z ) * ( 0.25 + 0.75 * max( -n.z, 0.0 ) + 0.3 * max( n.y, 0.0 ) );
    vec2 j = ( vShip.xz - uJet.xy ) / uJet.zw;
    float under = uJet.z > 0.0 && n.y > 0.6 && vShip.y < -43.5 ? 1.0 - 0.62 * exp( -dot( j, j ) * 1.6 ) : 1.0;
    vec3 shine = vec3( 0.88, 0.95, 1.0 ) * lamp * uLamp + vec3( 0.95, 1.0, 1.1 ) * day * 0.8;
    float inside = ${always ? '1.0' : 'step( abs( vShip.x ), 60.0 ) * step( -120.0, vShip.z ) * step( vShip.z, 300.0 ) * smoothstep( 2.0, 12.0, -vShip.y )'};
    reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, diffuseColor.rgb * shine * under, inside );
    reflectedLight.directSpecular *= 1.0 - inside; reflectedLight.indirectDiffuse *= 1.0 - inside; reflectedLight.indirectSpecular *= 1.0 - 0.92 * inside;
  }`);
      };
      m.customProgramCacheKey = () => `carrier-lamp-${always}`;
    };
    for (const k of this._interior) lit(this.materials[k], true);
    this.elevators.forEach((_, i) => lit(this.materials[`elevator${i}`], false));
    const seen = new Set();
    this.detail.traverse((o) => { if (o.isInstancedMesh && !seen.has(o.material)) { seen.add(o.material); lit(o.material, false); } });
    this.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    // 機庫天花板：只有飛機在下層時才投影，遮住照在飛機上的太陽
    this._roof = this.children.filter((o) => o.isMesh && (o.material === this.materials.hullDark || o.material === this.materials.ceramic));

    // 勾住後拉成 V 形的攔截索
    this._pull = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.LineBasicMaterial({ color: 0xb8c0c4 }));
    this._pull.frustumCulled = false; this._pull.visible = false; this.add(this._pull);
  }

  setThrust(level) { this.engines.target = THREE.MathUtils.clamp(level, 0, 1); }
  setBlastDeflectors(up, index = 1) { this.blastDeflectors.target = up ? this.blastDeflectors.maxAngle : 0; this.blastDeflectors.index = index; }

  /**
   * 每幀動畫
   * @param {import('./carrierDeck.js').CarrierDeck} deck 升降機與閘門的實際位置
   * @param {{ hook?:{z:number,x:number,wire:number}, shuttle?:number, jet?:{x:number,y:number,z:number,span:number,length:number} }} view
   */
  update(dt, deck, camera, view = {}) {
    dt = Math.min(dt, 0.1); this.time += dt;
    for (const s of this._spinners) s.object.rotation.y = (s.object.rotation.y + s.speed * dt) % (Math.PI * 2);
    this._downwash.uniforms.uTime.value = this._flow.uniforms.uTime.value = this.time; this._strobe.opacity = this.time % 1.6 < 0.1 ? 1 : 0;
    const en = this.engines; en.thrust += (en.target - en.thrust) * (1 - Math.exp(-dt * 1.6));
    this._plume.uniforms.uTime.value = this._embers.uniforms.uTime.value = this.time; this._plume.uniforms.uThrust.value = this._embers.uniforms.uThrust.value = en.thrust;
    const flick = 0.94 + 0.06 * Math.sin(this.time * 31) * Math.sin(this.time * 17.3); this.materials.thrust.emissiveIntensity = 0.15 + 5 * en.thrust * flick; this._nozzleGlow.opacity = en.thrust * 0.7 * flick;

    deck.lifts.forEach((e, i) => { const m = this.elevators[i]; if (m.height !== e.y) { m.height = e.y; this._poseElevator(m); } });
    if (this.hangarDoor.openness !== deck.gate) { this.hangarDoor.openness = deck.gate; this._poseGate(); }
    this._light.uGate.value = deck.gate; this._light.uShip.value.copy(this.position);
    const j = this.blastDeflectors;
    if (j.angle !== j.target) { const st = (j.maxAngle * dt) / 2.6; j.angle = Math.abs(j.target - j.angle) <= st ? j.target : j.angle + Math.sign(j.target - j.angle) * st; this._poseDeflectors(); }
    if (view.shuttle !== undefined) this.catapults[1].shuttle.position.z = view.shuttle - 4;
    const h = view.hook; this._pull.visible = !!h;
    if (h) { const w = this.arrestorWires[h.wire - 1], p = this._pull.geometry.attributes.position; p.setXYZ(0, w.a.x, 0.3, w.a.z); p.setXYZ(1, h.x, 0.3, Math.min(h.z, w.a.z)); p.setXYZ(2, w.b.x, 0.3, w.b.z); p.needsUpdate = true; }
    const a = view.jet, below = !!a && a.y < -2 && Math.abs(a.x) < 62 && a.z > -185 && a.z < 300;
    this._light.uJet.value.set(a?.x ?? 0, a?.z ?? 0, below ? a.span * 0.55 : 0, below ? a.length * 0.5 : 0);
    if (this._shade !== below) { this._shade = below; for (const m of this._roof) m.castShadow = below; }
    if (camera) this._updateLandingAid(camera);
  }

  /** 釋放 GPU 資源 */
  dispose() {
    this.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { for (const v of Object.values(m)) if (v?.isTexture && v !== m.envMap) v.dispose(); m.dispose(); } });
    this.removeFromParent();
  }
}
