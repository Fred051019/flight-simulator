/**
 * kit.js — 程序化機體的幾何工具與組裝器
 *
 * 座標：機首 -Z、右翼 +X、上方 +Y，原點為重心，單位公尺。
 * 所有幾何一律以「模型空間」撰寫；掛在可動部件底下時由 Builder.mesh 自動換算成本地座標。
 */
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyAirframeShader } from '../airframeShader.js';
import { bayUniforms, buildBays, buildGear } from './gear.js';
import { buildCargoBay } from './cargoBay.js';

export const lerp = (a, b, t) => a + (b - a) * t;

/* ───────── 放樣 ───────── */

function gridGeometry(rings, closeStart, closeEnd) {
  const n = rings[0].length, pos = [], idx = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ring, flipped) => {
    const c = pos.length / 3, m = [0, 0, 0];
    for (const p of ring) for (let k = 0; k < 3; k++) m[k] += p[k] / n;
    pos.push(...m);
    const base = pos.length / 3;
    for (const p of ring) pos.push(...p);
    for (let j = 0; j < n; j++) { const a = base + j, b = base + ((j + 1) % n); flipped ? idx.push(c, a, b) : idx.push(c, b, a); }
  };
  if (closeStart) cap(rings[0], false);
  if (closeEnd) cap(rings[rings.length - 1], true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function flip(g) {
  const i = g.index.array;
  for (let k = 0; k < i.length; k += 3) { const t = i[k]; i[k] = i[k + 1]; i[k + 1] = t; }
  return g;
}

export function mirrored(g) {
  const m = g.clone();
  m.scale(-1, 1, 1);
  return m.index ? flip(m) : m;
}

/** 單調三次內插（PCHIP）：通過所有測站且不過衝，外形不會鼓包 */
function pchip(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) { m[i] = 0; continue; }
    const h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i], w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
    m[i] = (w0 + w1) / (w0 / d[i - 1] + w1 / d[i]);
  }
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = Math.min(1, Math.max(0, (x - xs[i]) / h)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** 沿 z 內插測站，每段依長度細分 */
function alongZ(zs, step) {
  const out = [];
  for (let i = 0; i < zs.length - 1; i++) {
    const k = Math.max(1, Math.ceil((zs[i + 1] - zs[i]) / step));
    for (let j = 0; j < k; j++) out.push(lerp(zs[i], zs[i + 1], j / k));
  }
  out.push(zs[zs.length - 1]);
  return out;
}

/** 封閉輪廓：sharp 的點保留稜角，其餘以 Hermite 曲線圓滑通過 */
function outline(points, sharp, sub) {
  const n = points.length, out = [];
  const tan = (i, dir) => {
    const p = points[(i + n) % n];
    if (sharp[(i + n) % n]) { const q = points[(i + dir + n) % n]; return [(q[0] - p[0]) * dir, (q[1] - p[1]) * dir]; }
    const a = points[(i - 1 + n) % n], b = points[(i + 1) % n];
    return [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2];
  };
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n], ma = tan(i, 1), mb = tan((i + 1) % n, -1);
    for (let j = 0; j < sub; j++) {
      const t = j / sub, t2 = t * t, t3 = t2 * t;
      const h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
      out.push([0, 1].map((k) => h[0] * a[k] + h[1] * ma[k] + h[2] * b[k] + h[3] * mb[k]));
    }
  }
  let area = 0;
  for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; area += p[0] * q[1] - q[0] * p[1]; }
  return area < 0 ? out.reverse() : out;
}

/**
 * 任意封閉截面放樣。stations: [z, [[x, y], …]]，各站點數相同。
 * face(x, y) 為第一個截面的前後偏移（斜切的進氣口），向後 fade 公尺內逐漸歸零。
 */
export function tube(stations, { sharp = [], sub = 4, step = 0.35, open = false, face = null, fade = 1.2, tail = null, tailFade = 1 } = {}) {
  const zs = stations.map((s) => s[0]), n = stations[0][1].length;
  const curve = Array.from({ length: n }, (_, i) => [0, 1].map((k) => pchip(zs, stations.map((s) => s[1][i][k]))));
  const flags = Array.from({ length: n }, (_, i) => (sharp === true ? true : !!sharp[i]));
  const z0 = zs[0], z1 = zs[zs.length - 1];
  const rings = alongZ(zs, step).map((z) => outline(curve.map(([fx, fy]) => [fx(z), fy(z)]), flags, sub).map(([x, y]) => {
    let dz = 0;
    if (face) dz += face(x, y) * Math.max(0, 1 - (z - z0) / fade);
    if (tail) dz += tail(x, y) * Math.max(0, 1 - (z1 - z) / tailFade);
    return [x, y, z + dz];
  }));
  return gridGeometry(rings, !open, !open);
}

/** 左右對稱機身：每站只給右半邊，由機背中線到機腹中線 */
export function hull(stations, opts = {}) {
  const n = stations[0][1].length, half = opts.sharp ?? [];
  const full = stations.map(([z, p]) => [z, [...p, ...p.slice(1, -1).reverse().map(([x, y]) => [-x, y])]]);
  const flags = [...Array(n).keys()].map((i) => !!half[i]);
  return tube(full, { ...opts, sharp: [...flags, ...flags.slice(1, -1).reverse()] });
}

/** 橢圓系機身的截面函式：z → [中心 y, 半寬, 上高, 下高, 上指數, 下指數] */
export function fuselageProfile(stations) {
  const zs = stations.map((s) => s[0]), f = [1, 2, 3, 4, 5, 6].map((k) => pchip(zs, stations.map((s) => s[k] ?? s[5] ?? 2)));
  return (z) => f.map((q) => q(z));
}

/** 橢圓系機身：每站 [z, 中心 y, 半寬, 上高, 下高, 上指數, 下指數] */
export function fuselage(stations, { seg = 40, x = 0, open = false, step = 0.5 } = {}) {
  const at = fuselageProfile(stations);
  const rings = alongZ(stations.map((s) => s[0]), step).map((z) => {
    const [y, w, ht, hb, nt, nb] = at(z), ring = [];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), n = sn >= 0 ? nt : nb;
      ring.push([x + w * Math.sign(c) * Math.abs(c) ** (2 / n), y + (sn >= 0 ? ht : hb) * Math.sign(sn) * Math.abs(sn) ** (2 / n), z]);
    }
    return ring;
  });
  return gridGeometry(rings, !open, !open);
}

/* ───────── 翼面 ───────── */

const AIRFOIL = [0, 0.012, 0.05, 0.12, 0.22, 0.36, 0.52, 0.7, 0.86, 1];
const thickness = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);

/** 以前後緣座標描述翼剖面：x, y, 前緣 z, 後緣 z, 厚度比 */
export const rib = (x, y, le, te, t = 0.045) => ({ p: [x, y, le], c: te - le, t });

/** 翼剖面控制點：{ p: [x, y, 前緣 z], c: 弦長, t: 厚度比 } */
export function sectionAt(sections, s) {
  const k = Math.min(Math.floor(s), sections.length - 2), t = s - k, a = sections[k], b = sections[k + 1];
  return { p: a.p.map((v, i) => lerp(v, b.p[i], t)), c: lerp(a.c, b.c, t), t: lerp(a.t, b.t, t) };
}

/** 翼面片段：翼展 s0~s1、弦向 c0~c1 */
export function wingPiece(sections, s0, s1, c0, c1) {
  const stops = [s0];
  for (let k = Math.ceil(s0 + 1e-6); k < s1 - 1e-6; k++) stops.push(k);
  stops.push(s1);
  const A = sections[0].p, B = sections[sections.length - 1].p;
  const span = new THREE.Vector2(B[0] - A[0], B[1] - A[1]).normalize();
  const n = [-span.y, span.x];                                      // 厚度方向，垂直翼展
  const cs = [c0, ...AIRFOIL.filter((c) => c > c0 + 0.004 && c < c1 - 0.004), c1];
  const rings = stops.map((s) => {
    const q = sectionAt(sections, s), ring = [];
    const at = (c, side) => {
      const h = side * Math.max(thickness(c) * q.t * q.c, 0.004);
      return [q.p[0] + n[0] * h, q.p[1] + n[1] * h, q.p[2] + c * q.c];
    };
    for (const c of cs) ring.push(at(c, 1));
    for (const c of [...cs].reverse()) ring.push(at(c, -1));
    return ring;
  });
  const g = gridGeometry(rings, true, true);
  if (span.x < 0) flip(g);
  return g;
}

/* ───────── 組裝器 ───────── */

const offsetOf = (node, root) => { const v = new THREE.Vector3(); for (let n = node; n && n !== root; n = n.parent) v.add(n.position); return v; };

export class Builder {
  constructor(config, paint, livery = '', edge = null, panels = 1) {
    this.config = config;
    this.root = new THREE.Group();
    this.rig = { surfaces: [], gear: [], nozzles: [], petals: [], fans: [], canopy: [], airbrakes: [], wings: [], slats: [] };
    this.paintSpec = { paint, livery, panels };
    this.bayUniforms = bayUniforms();                                  // 輪艙開口，機身材質共用
    const bays = this.bayUniforms;
    this.paint = applyAirframeShader(new THREE.MeshStandardMaterial(paint), { livery, panels, bays });
    this.edge = edge ? applyAirframeShader(new THREE.MeshStandardMaterial({ ...paint, ...edge }), { bays }) : this.paint;   // 前後緣的吸波材料邊條
    this.dark = applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.85, metalness: 0.2 }));
    this.metal = applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x5b5852, roughness: 0.42, metalness: 0.9, side: THREE.DoubleSide }));
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x111112, roughness: 0.92 });
    this.strut = new THREE.MeshStandardMaterial({ color: 0xb9bcbf, roughness: 0.4, metalness: 0.6 });
  }

  /** geometry 為模型空間座標；掛在 parent 底下時自動扣除其位置，並記錄 aObj 供面板線與氣動加熱使用 */
  mesh(geometry, material = this.paint, crease = 0.6, parent = this.root) {
    let g = crease ? toCreasedNormals(geometry, crease) : geometry.index ? geometry.toNonIndexed() : geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!material.map) g.deleteAttribute('uv');
    const src = g.attributes.position;
    g.setAttribute('aObj', new THREE.BufferAttribute(Float32Array.from(src.array), 3));
    const o = offsetOf(parent, this.root);
    if (o.lengthSq()) g.translate(-o.x, -o.y, -o.z);
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  both(geometry, material, crease) { this.mesh(geometry, material, crease); this.mesh(mirrored(geometry), material, crease); }

  /** 在模型空間 at 建立可動節點 */
  pivot(at, parent = this.root) {
    const node = new THREE.Group(), o = offsetOf(parent, this.root);
    node.position.set(at[0] - o.x, at[1] - o.y, at[2] - o.z);
    parent.add(node);
    return node;
  }

  hinged(geometry, origin, axis, material = this.paint, parent = this.root) {
    const node = this.pivot(origin, parent);
    this.mesh(geometry, material, 0.6, node);
    return { node, axis: new THREE.Vector3(...axis).normalize() };
  }

  /**
   * 對稱翼面；surfaces: [{ s0, s1, c, mix, max }]
   * mix(左右側 ±1, 遙測) 回傳 -1~1 的行程，正值為後緣向上；垂尾的正值為後緣向內側
   * edge 為前緣邊條占弦長比例；parents 為 [右, 左] 的父節點（可變翼）；piece 為翼面片段的產生方式
   */
  wing(sections, surfaces = [], { edge = 0, parents = [this.root, this.root], material = this.paint, piece = wingPiece } = {}) {
    const last = sections.length - 1;
    [1, -1].forEach((side, k) => {
      const parent = parents[k], place = (g) => (side > 0 ? g : mirrored(g));
      const fixed = (a, b, c1) => {
        if (edge) this.mesh(place(piece(sections, a, b, 0, edge)), this.edge, 0.6, parent);
        this.mesh(place(piece(sections, a, b, edge, c1)), material, 0.6, parent);
      };
      let s = 0;
      for (const f of [...surfaces].sort((a, b) => a.s0 - b.s0)) {
        if (f.s0 > s + 1e-4) fixed(s, f.s0, 1);
        fixed(f.s0, f.s1, f.c);
        const a = sectionAt(sections, f.s0), b = sectionAt(sections, f.s1);
        const A = [side * a.p[0], a.p[1], a.p[2] + a.c * f.c], B = [side * b.p[0], b.p[1], b.p[2] + b.c * f.c];
        const h = this.hinged(place(piece(sections, f.s0 + 0.002, f.s1 - 0.002, f.c - 0.004, 1)), A, B.map((v, i) => side * (v - A[i])), material, parent);
        this.rig.surfaces.push({ ...h, side, mix: f.mix, max: f.max });
        s = f.s1;
      }
      if (s < last - 1e-4) fixed(s, last, 1);
    });
  }

  /** 全動式尾翼 */
  allMoving(sections, hingeZ, mix, max, { edge = 0, piece = wingPiece } = {}) {
    const last = sections.length - 1;
    for (const side of [1, -1]) {
      const p = sections[0].p, node = this.pivot([side * p[0], p[1], hingeZ]);
      const place = (g) => (side > 0 ? g : mirrored(g));
      if (edge) this.mesh(place(piece(sections, 0, last, 0, edge)), this.edge, 0.6, node);
      this.mesh(place(piece(sections, 0, last, edge, 1)), this.paint, 0.6, node);
      this.rig.surfaces.push({ node, axis: new THREE.Vector3(1, 0, 0), side, mix, max });
    }
  }

  glass(color, opacity = 0.8) {
    return new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, metalness: 0.6, transparent: true, opacity, clearcoat: 1, clearcoatRoughness: 0.03 });
  }

  canopy(geometry, material) {
    const c = this.mesh(geometry, material, 1.2);
    c.castShadow = false;
    this.rig.canopy.push(c);
    return c;
  }

  /** 座艙罩內可見的飛行員與彈射椅；[x, y, z] 為頭部中心 */
  pilot([x, y, z], tint = 0x9aa0a5) {
    const suit = new THREE.MeshStandardMaterial({ color: 0x3d4437, roughness: 0.9 }), shell = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.35 });
    const node = new THREE.Group(), add = (g, m, px, py, pz) => { const o = new THREE.Mesh(g, m); o.position.set(px, py, pz); node.add(o); };
    add(new THREE.SphereGeometry(0.135, 20, 16), shell, x, y, z);
    add(new THREE.SphereGeometry(0.125, 16, 10, 0, 6.3, 0, 1.7).rotateX(-1.45), new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.08, metalness: 0.7 }), x, y - 0.005, z - 0.03);
    add(new THREE.CapsuleGeometry(0.19, 0.18, 4, 12).rotateZ(Math.PI / 2), suit, x, y - 0.3, z + 0.02);
    add(new THREE.BoxGeometry(0.42, 0.62, 0.12), this.dark, x, y - 0.1, z + 0.22);
    add(new THREE.BoxGeometry(0.5, 0.14, 0.42), this.dark, x, y - 0.3, z - 0.72);
    this.root.add(node);
    this.rig.canopy.push(node);
  }

  /**
   * 進氣道：外殼 + 向內收縮的黑色內管。stations 同 tube；face 為斜切面
   * [內管起點以相同截面縮小 lip 比例]
   */
  intake(stations, opts = {}) {
    const both = opts.single ? (g, m, c) => this.mesh(g, m, c) : (g, m, c) => this.both(g, m, c);   // single：機腹中央的單一進氣口
    both(tube(stations, { ...opts, open: true }), undefined, 0.5);
    const shrink = (pts, k, dx = 0, dy = 0) => { const m = [0, 1].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length); return pts.map((p) => [m[0] + dx + (p[0] - m[0]) * k, m[1] + dy + (p[1] - m[1]) * k]); };
    const [z0, face] = stations[0], depth = opts.depth ?? 1.6;
    // floor: [z, y] 讓管道底面在 z 之前升到 y 以上，留出下方的鼻輪艙
    const lift = (pts) => (opts.floor ? pts.map(([x, y]) => [x, Math.max(y, opts.floor[1])]) : pts), mid = opts.floor ? [[opts.floor[0], lift(shrink(face, 0.86))]] : [];
    const duct = tube([[z0 + 0.005, shrink(face, 0.94)], ...mid, [z0 + depth, lift(shrink(face, 0.7, opts.ductX ?? 0, opts.ductY ?? 0))]], { ...opts, fade: depth, open: true });
    // 唇口厚度：外環到管道口之間的環面
    both(flip(tube([[z0, shrink(face, 1.0)], [z0 + 0.006, shrink(face, 0.935)]], { ...opts, open: true })), this.edge, 0.5);
    both(flip(duct), this.dark, 0.5);
    both(tube([[z0 + depth - 0.05, shrink(face, 0.72, opts.ductX ?? 0, opts.ductY ?? 0)], [z0 + depth, shrink(face, 0.72, opts.ductX ?? 0, opts.ductY ?? 0)]], { ...opts, face: null }), this.dark, 0.5);
    both(tube([[z0 - 0.012, shrink(face, 1.012)], [z0 + 0.05, shrink(face, 1.012)]], { ...opts, open: true }), this.edge, 0.5);   // 唇口邊條
  }

  /**
   * 二維向量噴嘴：上下兩片可動調節片，後緣為 V 形（鋸齒匿蹤）
   * o: { x, y, z 轉軸, w 半寬, h0 起點半高, h1 出口半高, len, chevron, wall 側壁長 }
   */
  vectorNozzle(o) {
    const { x, y, z, w, h0, h1, len, chevron = 0.4 } = o;
    this.bayUniforms.uDuct.value.set(x, y, z - 0.32, w * 0.97); this.bayUniforms.uDuctH.value = h0 - 0.075;
    for (const side of [1, -1]) {
      const cx = side * x;
      this.mesh(tube([[z - 1.0, [[cx + w, y + h0], [cx - w, y + h0], [cx - w, y - h0], [cx + w, y - h0]]], [z - 0.3, [[cx + w * 0.98, y + h0], [cx - w * 0.98, y + h0], [cx - w * 0.98, y - h0], [cx + w * 0.98, y - h0]]]], { sharp: true, sub: 2 }), this.dark, 0.5);
      // 噴管內襯：補滿燃燒室與調節片之間的上下空隙
      const ring = (d, k) => [z + d, [[cx + w * 0.98, y + h0 * k], [cx - w * 0.98, y + h0 * k], [cx - w * 0.98, y - h0 * k], [cx + w * 0.98, y - h0 * k]]];
      this.mesh(tube([ring(-0.34, 0.99), ring(0.1, 0.93)], { sharp: true, sub: 2, open: true }), this.hot ??= applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x2b2521, roughness: 0.6, metalness: 0.7, side: THREE.DoubleSide })), 0.5);
      // 側壁固定不動
      for (const e of [1, -1]) {
        const g = new THREE.BufferGeometry(), X = cx + e * w, t = 0.035 * e, L = o.wall ?? len * 0.72;
        const P = [[X, y + h0, z - 0.3], [X, y + h1 * 0.8, z + L], [X, y - h1 * 0.8, z + L], [X, y - h0, z - 0.3]];
        const Q = P.map(([a, b, c]) => [a - t, b, c]);
        g.setAttribute('position', new THREE.Float32BufferAttribute([...P, ...Q].flat(), 3));
        g.setIndex(e > 0 ? [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 1, 2, 6, 1, 6, 5] : [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 1, 6, 2, 1, 5, 6]);
        this.mesh(g, this.metal, 0.3);
      }
      for (const v of [1, -1]) {
        const node = this.pivot([cx, y, z]), n = 9, outer = [], inner = [];
        for (let i = 0; i < n; i++) {
          const u = (i / (n - 1)) * 2 - 1, L = len + chevron * (1 - Math.abs(u)), X = cx + u * w * 0.985;
          const rows = [0, 0.33, 0.66, 1].map((k) => [X, y + v * lerp(h0, h1, k), z + L * k]);
          outer.push(rows);
          inner.push(rows.map(([a, b, c], k) => [a, b - v * lerp(0.09, 0.018, k / 3), c]));
        }
        const sheet = (rows, mat, front) => {
          const pos = rows.flat(2), idx = [];
          for (let i = 0; i < n - 1; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; front ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); }
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
          this.mesh(g, mat, 0.4, node);
        };
        sheet(outer, o.skin ?? this.metal, v > 0);
        sheet(inner, this.hot ??= applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x2b2521, roughness: 0.6, metalness: 0.7, side: THREE.DoubleSide })), v < 0);
        this.rig.nozzles.push({ node, pitchOnly: !o.yaw, flap: v, side, open: o.open ?? 0.1 });
      }
    }
  }

  /** 座艙罩的金屬框：沿用玻璃的測站，取 z0~z1 一段並略微放大 */
  canopyFrame(stations, z0, z1, { grow = 0.016, sub = 8, sharp = [0, 0, 1, 0] } = {}) {
    this.frame ??= applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x4a5054, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }));
    const zs = stations.map((s) => s[0]), at = stations[0][1].map((_, i) => [0, 1].map((k) => pchip(zs, stations.map((s) => s[1][i][k]))));
    const ring = (z) => [z, at.map(([x, y], i) => [x(z) + (i && i < at.length - 1 ? grow : 0), y(z) + (i === 0 ? grow : i === 1 ? grow * 0.7 : 0)])];
    const m = this.mesh(hull([ring(z0), ring((z0 + z1) / 2), ring(z1)], { sharp, sub, step: 0.1, open: true }), this.frame, 0.8);
    this.rig.canopy.push(m);
  }

  /**
   * 圓形收斂擴張噴嘴：葉片環為單一網格，以變形目標在「軍推收縮」與「後燃張開」之間連續變化
   * o: { x, y, z 起點, r0, r1 收縮出口半徑, open 張開出口半徑, len, petals, serrate 鋸齒深度 }
   */
  roundNozzle({ x = 0, y, z, r0, r1, open, len, petals = 15, serrate = 0 }) {
    const n = petals * 4;
    this.bayUniforms.uDuct.value.set(x, y, z - 0.38, r0 * 0.93);
    const sheet = (exit, inner) => {
      const pos = [], idx = [], rows = 5;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, u = (i % 4) / 4, ridge = i % 4 === 0 ? -0.018 : 0, tip = serrate * (1 - Math.abs(u * 2 - 1));
        for (let k = 0; k < rows; k++) {
          const t = k / (rows - 1), r = lerp(r0, exit, t ** 1.25) + (inner ? -lerp(0.07, 0.02, t) : ridge * Math.min(1, t * 4));
          pos.push(Math.cos(a) * r, Math.sin(a) * r, z + (len + tip) * t);
        }
      }
      for (let i = 0; i < n; i++) for (let k = 0; k < rows - 1; k++) { const a = i * rows + k, b = a + rows; inner ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      return g;
    };
    this.hot ??= applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x2b2521, roughness: 0.6, metalness: 0.7, side: THREE.DoubleSide }));
    for (const cx of x ? [x, -x] : [0]) {
      for (const inner of [false, true]) {
        const wide = sheet(open, inner).toNonIndexed().translate(cx, y, 0);
        const m = this.mesh(sheet(r1, inner).translate(cx, y, 0), inner ? this.hot : this.metal, 0.35);
        const base = m.geometry.attributes.position.array, target = wide.attributes.position.array;
        m.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(target.map((v, i) => v - base[i]), 3)];
        m.geometry.morphTargetsRelative = true;
        m.updateMorphTargets();
        m.userData.keep = true;
        this.rig.petals.push(m);
      }
      const lathe = (pts, mat) => { const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), 40); g.rotateX(Math.PI / 2); g.translate(cx, y, z); this.mesh(g, mat, 0.8); };
      lathe([[r0 * 1.03, -0.35], [r0 * 1.035, -0.02], [r0 * 0.99, 0.02], [r0 * 0.93, 0.02]], this.metal);          // 噴嘴根部環
      lathe([[r0 * 0.96, 0.05], [r0 * 0.92, -0.33], [0.3 * r0, -0.35], [0, -0.35]], this.dark);        // 加力燃燒室：法線朝內，底部封閉
      lathe([[r0 * 0.6, -0.2], [r0 * 0.55, -0.12], [r0 * 0.5, -0.2], [r0 * 0.6, -0.2]], this.hot);                 // 火焰穩定環
      lathe([[0, -0.06], [r0 * 0.1, -0.13], [r0 * 0.2, -0.34]], this.hot);                                         // 渦輪尾錐
    }
  }

  /** 減速板：以前緣為轉軸向外張開 */
  airbrake(geometry, hinge, axis, max) { this.rig.airbrakes.push({ ...this.hinged(geometry, hinge, axis), max }); }

  /** 起落架、輪艙與艙門；規格見 gear.js，須在其他外皮都建好之後呼叫 */
  gear(spec) { this.rig.gear = buildGear(this, spec); }

  /** 機腹艙門與武器艙；規格與輪艙相同，由 telemetry.ramp 或 WeaponSystem 驅動，須在外皮建好之後呼叫 */
  bays(specs, bayColor) { this.rig.bays = buildBays(this, specs, bayColor); }

  /** 運輸機的貨艙、跳板與艙門；規格見 cargoBay.js，須在外皮建好之後呼叫 */
  cargoBay(spec) { this.rig.cargo = buildCargoBay(this, spec); }

  /** 航行燈：右綠、左紅、機尾白 */
  navLights(tip, tail, size = 0.05) {
    const add = (p, color) => { const m = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), new THREE.MeshBasicMaterial({ color })); m.material.color.multiplyScalar(2.4); m.position.set(...p); this.root.add(m); };
    add(tip, 0x18ff70); add([-tip[0], tip[1], tip[2]], 0xff2a1c); add(tail, 0xffffff);
  }

  /** 合併同材質的固定件，減少繪製呼叫 */
  finish() {
    const merge = (parent) => {
      const byMat = new Map();
      for (const c of parent.children) {
        if (!c.isMesh || !c.geometry.attributes.aObj || c.material.map || this.rig.canopy.includes(c) || c.userData.keep) continue;
        (byMat.get(c.material) ?? byMat.set(c.material, []).get(c.material)).push(c);
      }
      for (const [mat, list] of byMat) {
        if (list.length < 2) continue;
        const m = new THREE.Mesh(mergeGeometries(list.map((c) => c.geometry)), mat);
        m.castShadow = m.receiveShadow = true;
        for (const c of list) { c.removeFromParent(); c.geometry.dispose(); }
        parent.add(m);
      }
    };
    merge(this.root);
    for (const w of this.rig.wings) merge(w.node);
    this.root.userData.rig = this.rig;
    return this.root;
  }
}

/* ───────── 舵面混控 ───────── */
export const MIX = { // 右滾時右翼後緣向上、拉桿時尾翼後緣向上
  aileron: (side, t) => side * t.controls.roll,
  flaperon: (side, t) => side * t.controls.roll * 0.6 - t.flaps * 1.1,
  flap: (side, t) => -t.flaps * 1.4,
  elevator: (side, t) => t.controls.pitch,
  stabilator: (side, t) => t.controls.pitch * 0.8 + side * t.controls.roll * 0.35,
  elevon: (side, t) => t.controls.pitch * 0.8 + side * t.controls.roll * 0.6,
  canard: (side, t) => t.controls.pitch * -0.75 - Math.max(0, t.alpha ?? 0) / 40 - (t.onGround && t.airbrake > 0.5 ? 1 : 0),   // 拉桿時前緣向上；高攻角自動卸載，落地後大角度下偏煞車
  rudder: (side, t) => -side * t.controls.yaw,
  rudderBrake: (side, t) => -side * t.controls.yaw - t.airbrake * 0.9,         // 減速時左右方向舵外張
};
