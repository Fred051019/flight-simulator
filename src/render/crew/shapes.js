/** shapes.js — 飛行員模型用的幾何工具：放樣、頭盔曲面、織帶、波紋管與依材質合併 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (p) => new THREE.Vector3(...p);
const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function grid(rows, cols, at, uvAt, flip = false) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { pos.push(...at(i / rows, j / cols)); uv.push(...uvAt(i / rows, j / cols)); }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; flip ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/**
 * 沿路徑放樣。stations 為 [x, y, z, 半寬, 半深, 方正程度(2=橢圓)]；以 Catmull-Rom 補間
 * o: { rows, seg, fold 衣褶深度, turns 衣褶密度, cap 兩端封口, seed }
 */
export function loft(stations, o = {}) {
  const { rows = 24, seg = 24, fold = 0, turns = 9, seed = 0 } = o, n = stations.length - 1;
  const path = new THREE.CatmullRomCurve3(stations.map(V), false, 'catmullrom', 0.5);
  const val = (k, t) => { const u = Math.min(n - 1e-6, t * n), i = Math.floor(u), f = u - i, s = f * f * (3 - 2 * f); return lerp(stations[i][k] ?? 2, stations[i + 1][k] ?? 2, s); };
  const frames = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows, y = path.getTangent(t), x = new THREE.Vector3(1, 0, 0).addScaledVector(y, -y.x).normalize();
    return { p: path.getPoint(t), x, z: new THREE.Vector3().crossVectors(x, y).normalize() };
  });
  const ring = (i, j, k = 1) => {
    const f = frames[i], t = i / rows, a = (j / seg) * Math.PI * 2, P = val(5, t), c = Math.cos(a), s = Math.sin(a), q = (Math.abs(c) ** P + Math.abs(s) ** P) ** (-1 / P);
    const w = 1 + fold * (Math.sin(t * turns * 6.28 + 2.1 * Math.sin(a + seed) + seed) * 0.6 + Math.sin(t * turns * 11 + a * 2 + seed * 3) * 0.4) * smooth(0, 0.06, t) * smooth(1, 0.94, t);
    const u = c * q * val(3, t) * w * k, v = s * q * val(4, t) * w * k;
    return [f.p.x + f.x.x * u + f.z.x * v, f.p.y + f.x.y * u + f.z.y * v, f.p.z + f.x.z * u + f.z.z * v];
  };
  const L = path.getLength(), body = grid(rows, seg, (a, b) => ring(Math.round(a * rows), b * seg), (a, b) => [b * 2, (a * L) / 0.18], frames[0].z.clone().cross(frames[0].x).dot(path.getTangent(0)) < 0);
  if (o.cap === false) return body;
  const caps = [0, rows].map((i) => grid(3, seg, (a, b) => ring(i, b * seg, 1 - a), (a, b) => [b, a], (i === 0) !== (frames[0].z.clone().cross(frames[0].x).dot(path.getTangent(0)) < 0) ? true : false));
  const g = mergeGeometries([body, ...caps]); body.dispose(); caps.forEach((c) => c.dispose()); return g;
}

/** 頭部曲面：a 為方位角（0 正前方，正值向右），p 為離頭頂的角度 */
export function onHead([rx, ry, rz], a, p, k = 1) {
  const s = Math.sin(p), ear = 0.1 * Math.exp(-(((Math.abs(a) - 1.62) / 0.42) ** 2) - ((p - 1.78) / 0.42) ** 2), back = 0.05 * smooth(2, 3.1, Math.abs(a)) * Math.exp(-(((p - 1.35) / 0.6) ** 2));
  const w = p > 1.57 ? 1 - 0.1 * smooth(1.57, 2.4, p) : 1, m = k * (1 + back);
  return [s * Math.sin(a) * rx * (k + ear) * w, Math.cos(p) * ry * m, -s * Math.cos(a) * rz * m * w];
}
/** 頭盔曲面片：方位角 a0~a1，極角由 top(a) 到 bottom(a)；k 為外擴比例或 (a, p) => 比例；貼圖座標為方位與極角 */
export function shell(size, a0, a1, top, bottom, k = 1, o = {}) {
  const { rows = 26, cols = 72 } = o, K = typeof k === 'function' ? k : () => k;
  return grid(rows, cols, (i, j) => { const a = lerp(a0, a1, j), p = lerp(top(a), bottom(a), i); return onHead(size, a, p, K(a, p, i)); }, (i, j) => { const a = lerp(a0, a1, j), p = lerp(top(a), bottom(a), i); return [0.5 + a / (Math.PI * 2), 1 - p / Math.PI]; }, true);
}

/** 圓管，或沿折線的波紋管（ridge 為環紋數） */
export function hose(points, r, o = {}) {
  const { seg = 10, rows = 40, ridge = 0, closed = false } = o, c = new THREE.CatmullRomCurve3(points.map(V), closed);
  const g = new THREE.TubeGeometry(c, ridge ? ridge * 4 : rows, r, seg, closed);
  if (ridge) {
    const p = g.attributes.position, n = g.attributes.normal, w = seg + 1;
    for (let i = 0; i < p.count; i++) { const k = (Math.floor(i / w) % 4) < 2 ? r * 0.16 : -r * 0.1; p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k); }
    g.computeVertexNormals();
  }
  return g;
}

/** 織帶：沿路徑的扁平帶，normal(p) 為朝外方向 */
export function strap(points, width, thick, outward) {
  const c = new THREE.CatmullRomCurve3(points.map(V)), rows = 28;
  const f = Array.from({ length: rows + 1 }, (_, i) => { const p = c.getPoint(i / rows), t = c.getTangent(i / rows), n = V(outward(p)).addScaledVector(t, -V(outward(p)).dot(t)).normalize(); return { p, n, s: new THREE.Vector3().crossVectors(t, n).normalize() }; });
  const corner = [[-1, 0], [-1, 1], [1, 1], [1, 0], [-1, 0]];
  return grid(rows, 4, (i, j) => { const q = f[Math.round(i * rows)], [a, b] = corner[Math.round(j * 4)]; return q.p.clone().addScaledVector(q.s, (a * width) / 2).addScaledVector(q.n, b * thick).toArray(); }, (i, j) => [j * 0.4, i * c.getLength() / 0.1]).toNonIndexed();
}

/** 圓角方塊 */
export function pad(w, h, d, r = 0.008) {
  const x = w / 2 - r, y = h / 2 - r, s = new THREE.Shape();
  s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, h / 2, x, h / 2); s.lineTo(-x, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2);
  const b = Math.min(r, d * 0.4), g = new THREE.ExtrudeGeometry(s, { depth: d - b, bevelEnabled: true, bevelSize: b * 0.6, bevelThickness: b, bevelOffset: -b * 0.6, bevelSegments: 2, curveSegments: 4 });
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 8);
  return g;
}

/** 收集零件並依材質合併成最少的網格 */
export class Parts {
  constructor() { this.sets = new Map(); }
  add(geometry, material, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], scale = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : V(scale));
    const g = geometry.index ? geometry.toNonIndexed() : geometry; if (g !== geometry) geometry.dispose();
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    g.applyMatrix4(m); if (m.determinant() < 0) { for (const a of Object.values(g.attributes)) { const s = a.itemSize; for (let i = 0; i < a.count; i += 3) for (let k = 0; k < s; k++) { const u = a.array[(i + 1) * s + k]; a.array[(i + 1) * s + k] = a.array[(i + 2) * s + k]; a.array[(i + 2) * s + k] = u; } } }
    if (!this.sets.has(material)) this.sets.set(material, []); this.sets.get(material).push(g); return this;
  }
  build(node = new THREE.Group()) {
    for (const [material, list] of this.sets) { const g = list.length > 1 ? mergeGeometries(list) : list[0]; if (list.length > 1) list.forEach((q) => q.dispose()); const m = new THREE.Mesh(g, material); node.add(m); }
    this.sets.clear(); return node;
  }
}
