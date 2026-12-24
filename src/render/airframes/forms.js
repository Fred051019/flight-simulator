/**
 * forms.js — 大型軍機的建模工具
 *
 *   latheBody      LatheGeometry 車削出的單位圓柱，再逐站做非均勻縮放成扁平（超）橢圓截面
 *   extrudedWing   以翼剖面 Shape 沿翼展 ExtrudeGeometry，再依測站套上弦長、後掠、上反與厚度
 *   upperPanel     貼在翼面上的薄板（擾流板、前緣縫翼）
 *   thicknessField 由上下表面高度函式產生的封閉實體，法線由高度場解析求得（飛翼機）
 * 座標一律為模型空間：機首 -Z、右翼 +X、上方 +Y，公尺。
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fuselageProfile, sectionAt } from './kit.js';

const lerp = (a, b, t) => a + (b - a) * t;

/** 去除貼圖座標與法線並合併重複頂點，交給 Builder 依摺角重算平滑法線 */
function weld(g, flipped = false) {
  g.deleteAttribute('uv'); g.deleteAttribute('normal'); g.clearGroups?.();
  const m = mergeVertices(g, 1e-5);
  if (flipped) { const i = m.index.array; for (let k = 0; k < i.length; k += 3) { const t = i[k]; i[k] = i[k + 1]; i[k + 1] = t; } }
  return m;
}

/**
 * 車削機身。stations 與 fuselage() 相同：[z, 中心 y, 半寬, 上高, 下高, 上指數, 下指數]
 * 指數 2 為橢圓、越大越方；1.2 左右會形成往翼根收薄的融合翼身
 */
export function latheBody(stations, { seg = 64, step = 0.4, x = 0, open = false } = {}) {
  const at = fuselageProfile(stations), zs = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i][0], b = stations[i + 1][0], n = Math.max(1, Math.ceil((b - a) / step));
    for (let k = 0; k < n; k++) zs.push(lerp(a, b, k / n));
  }
  zs.push(stations.at(-1)[0]);
  const profile = zs.map((z) => new THREE.Vector2(1, z));
  if (!open) { profile.unshift(new THREE.Vector2(0, zs[0])); profile.push(new THREE.Vector2(0, zs.at(-1))); }
  const g = new THREE.LatheGeometry(profile, seg).rotateX(Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i)), z = p.getZ(i), [cy, w, up, dn, nt, nb] = at(z);
    if (r < 1e-6) { p.setXYZ(i, x, cy, z); continue; }
    const c = p.getX(i) / r, s = p.getY(i) / r, n = s >= 0 ? nt : nb, ac = Math.abs(c) < 1e-9 ? 0 : Math.abs(c), as = Math.abs(s) < 1e-9 ? 0 : Math.abs(s);
    p.setXY(i, x + w * Math.sign(c) * ac ** (2 / n), cy + (s >= 0 ? up : dn) * Math.sign(s) * as ** (2 / n));
  }
  return weld(g);
}

/** 迴轉體：profile 為 [半徑, z]，中心在 (x, y)；wide 為左右方向的縮放 */
export function turned(profile, x = 0, y = 0, z = 0, { seg = 48, wide = 1 } = {}) {
  return weld(new THREE.LatheGeometry(profile.map(([r, d]) => new THREE.Vector2(Math.max(r, 0), d)), seg).rotateX(Math.PI / 2).scale(wide, 1, 1).translate(x, y, z));
}

/* ───────── 翼面 ───────── */

const STOPS = [0, 0.006, 0.02, 0.05, 0.1, 0.18, 0.28, 0.4, 0.54, 0.7, 0.86, 1];
const naca = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);

/** 翼剖面輪廓：弦向 c0~c1 的封閉 Shape，厚度為單位厚度比 */
function airfoilShape(c0, c1) {
  const cs = [c0, ...STOPS.filter((c) => c > c0 + 0.004 && c < c1 - 0.004), c1], h = (c) => Math.max(naca(c), 0.012);
  return new THREE.Shape([...cs.map((c) => new THREE.Vector2(c, -h(c))), ...[...cs].reverse().map((c) => new THREE.Vector2(c, h(c)))]);
}

/** 擠出翼面片段，參數與 wingPiece 相同：翼展 s0~s1、弦向 c0~c1 */
export function extrudedWing(sections, s0, s1, c0, c1) {
  const stops = [s0];
  for (let k = Math.ceil(s0 + 1e-6); k < s1 - 1e-6; k++) stops.push(k);
  stops.push(s1);
  const n = stops.length - 1, g = new THREE.ExtrudeGeometry(airfoilShape(c0, c1), { depth: n, steps: n, bevelEnabled: false }), p = g.attributes.position;
  const A = sections[0].p, B = sections.at(-1).p, vertical = Math.abs(B[0] - A[0]) < Math.abs(B[1] - A[1]) * 0.2;
  for (let i = 0; i < p.count; i++) {
    const k = Math.min(n, Math.max(0, Math.round(p.getZ(i)))), s = stops[k], q = sectionAt(sections, s), h = p.getY(i) * q.t * q.c;
    // 厚度方向垂直於當地翼展，下垂的長翼也不會被剪切變形
    const a = sectionAt(sections, Math.max(0, s - 0.5)).p, b = sectionAt(sections, Math.min(sections.length - 1, s + 0.5)).p, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = vertical ? -1 : -(b[1] - a[1]) / l, ny = vertical ? 0 : (b[0] - a[0]) / l;
    p.setXYZ(i, q.p[0] + nx * h, q.p[1] + ny * h, q.p[2] + p.getX(i) * q.c);
  }
  return weld(g, true);
}

/** 翼上薄板：沿翼展 s0~s1、弦向 c0~c1，高出蒙皮 lift；回傳 { geometry, hinge 前緣兩端 } */
export function upperPanel(sections, s0, s1, c0, c1, { lift = 0.012, thick = 0.03, under = false } = {}) {
  const nu = Math.max(1, Math.ceil((s1 - s0) * 2)), nc = 6, side = under ? -1 : 1;
  const at = (s, c, d) => { const q = sectionAt(sections, s); return [q.p[0], q.p[1] + side * (naca(Math.max(c, 0.002)) * q.t * q.c + d), q.p[2] + c * q.c]; };
  const pos = [], idx = [], W = nc + 1;
  for (const d of [lift, lift - thick]) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nc; j++) pos.push(...at(lerp(s0, s1, i / nu), lerp(c0, c1, j / nc), d));
  const N = (nu + 1) * W, quad = (a, b, c, d) => (under ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nc; j++) { const a = i * W + j; quad(a, a + 1, a + W, a + W + 1); quad(N + a + 1, N + a, N + a + W + 1, N + a + W); }
  for (let i = 0; i < nu; i++) { const a = i * W, b = a + nc; quad(N + a, a, N + a + W, a + W); quad(b, N + b, b + W, N + b + W); }
  for (let j = 0; j < nc; j++) { const a = j, b = nu * W + j; quad(N + a, N + a + 1, a, a + 1); quad(b, b + 1, N + b, N + b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  return { geometry: g, hinge: [at(s0, c0, 0), at(s1, c0, 0)] };
}

/* ───────── 飛翼厚度場 ───────── */

/**
 * 封閉實體：x 測站 xs、前後邊界 z0(x)~z1(x)、上下表面 top(x, z) / bottom(x, z)。
 * 法線由高度場差分求得，分片建造時接縫兩側的明暗仍連續。
 */
export function thicknessField({ xs, z0, z1, top, bottom, nz = 48, ease = 0.7 }) {
  const pos = [], nor = [], out = [], e = 0.03;
  const spread = (t) => { const s = 0.5 - 0.5 * Math.cos(Math.PI * t); return lerp(t, s, ease); };                 // 前後緣加密
  const normal = (f, x, z, up) => { const dx = (f(x + e, z) - f(x - e, z)) / (2 * e), dz = (f(x, z + e) - f(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz); return up ? [-dx / l, 1 / l, -dz / l] : [dx / l, -1 / l, dz / l]; };
  const grid = (f, up) => xs.map((x) => { const a = z0(x), b = z1(x); return Array.from({ length: nz + 1 }, (_, j) => { const z = lerp(a, b, spread(j / nz)); return { p: [x, f(x, z), z], n: normal(f, x, z, up) }; }); });
  const T = grid(top, true), B = grid(bottom, false), v = (q, n) => { pos.push(...q.p); nor.push(...(n ?? q.n)); };
  const face = (a, b, c, d, n) => { for (const q of [a, b, c, b, d, c]) v(q, n); };
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < nz; j++) {
    face(T[i][j], T[i][j + 1], T[i + 1][j], T[i + 1][j + 1]);
    face(B[i][j + 1], B[i][j], B[i + 1][j + 1], B[i + 1][j]);
  }
  const last = xs.length - 1;
  for (let j = 0; j < nz; j++) { face(B[0][j], B[0][j + 1], T[0][j], T[0][j + 1], [-1, 0, 0]); face(T[last][j], T[last][j + 1], B[last][j], B[last][j + 1], [1, 0, 0]); }
  for (let i = 0; i < last; i++) { face(T[i][0], T[i + 1][0], B[i][0], B[i + 1][0], [0, 0, -1]); face(B[i][nz], B[i + 1][nz], T[i][nz], T[i + 1][nz], [0, 0, 1]); }
  out.push(pos, nor);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
