/**
 * gear.js — 起落架：支柱、機輪、輪艙與艙門的建造與收放動畫
 *
 * 每支起落架以「轉軸位置、放下時的輪軸、收起時的輪軸與輪軸方向」描述，收放路徑由這幾個真實位置決定：
 *  - 支柱繞轉軸由 u0 擺到 u1；輪子繞支柱扭轉，使輪軸在收起時指向 axle（平躺進輪艙的機型）
 *  - 支柱長度差由油壓支柱伸縮補足；觸地時依物理引擎的壓縮量回縮
 *  - 輪艙開口在機身材質上逐像素挖空，艙門由機身外皮取樣而成，關閉時與機身齊平
 * 輪子接地點一律取自 AircraftConfigs 的 gear.wheels，外觀與物理共用同一組座標。
 *
 * 座標為模型空間（機首 -Z、右 +X、上 +Y，公尺），主起落架只寫右側，左側鏡射。
 */
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyAirframeShader } from '../airframeShader.js';

const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const UP = new THREE.Vector3(0, 1, 0);
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vk = new THREE.Vector3(), vd = new THREE.Vector3();

/* ───────── 零件 ───────── */

/** 兩點之間的圓桿 */
function rod(a, b, r0, r1 = r0, seg = 12) {
  const p = V(a), d = V(b).sub(p), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg).translate(0, len / 2, 0);
  return g.applyQuaternion(q0.setFromUnitVectors(UP, d.normalize())).translate(p.x, p.y, p.z);
}
const box = (c, s) => new THREE.BoxGeometry(...s).translate(...c);

/** 輪胎：胎肩圓弧與四道縱溝；軸向為 X */
function tireGeometry(r, w) {
  const rim = r * 0.56, h = w / 2, d = r * 0.022, p = [[rim, -h * 0.7], [rim + (r - rim) * 0.35, -h * 0.98], [r * 0.9, -h], [r * 0.965, -h * 0.86], [r * 0.99, -h * 0.68]];
  for (const g of [-0.45, -0.15, 0.15, 0.45]) p.push([r, h * (g - 0.06)], [r - d, h * (g - 0.045)], [r - d, h * (g + 0.045)], [r, h * (g + 0.06)]);
  for (const [a, b] of [[r * 0.99, 0.68], [r * 0.965, 0.86], [r * 0.9, 1], [rim + (r - rim) * 0.35, 0.98], [rim, 0.7]]) p.push([a, h * b]);
  return new THREE.LatheGeometry(p.map((q) => new THREE.Vector2(...q)), 32).rotateZ(-Math.PI / 2);
}
/** 輪圈：凹面輻板與輪轂蓋 */
function rimGeometry(r, w) {
  const R = r * 0.57, h = w / 2, half = [[R, h * 0.72], [R * 0.95, h * 0.78], [R * 0.88, h * 0.62], [R * 0.78, h * 0.42], [R * 0.42, h * 0.36], [R * 0.36, h * 0.62], [R * 0.2, h * 0.74], [0.001, h * 0.76]];
  const p = [...half.map(([a, b]) => [a, -b]).reverse(), ...half];
  return new THREE.LatheGeometry(p.map((q) => new THREE.Vector2(...q)), 28).rotateZ(-Math.PI / 2);
}
/** 輻板上的散熱孔（深色圓片） */
function ventGeometry(r, w, n = 9) {
  const R = r * 0.57, list = [];
  for (const s of [1, -1]) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    list.push(new THREE.CircleGeometry(R * 0.115, 10).rotateY((s * Math.PI) / 2).translate(s * w * 0.21, Math.cos(a) * R * 0.63, Math.sin(a) * R * 0.63));
  }
  return mergeGeometries(list);
}

/** 依材質收集幾何，最後合併成少量網格 */
class Bag {
  constructor() { this.map = new Map(); }
  add(mat, ...geos) { const l = this.map.get(mat) ?? this.map.set(mat, []).get(mat); for (const g of geos) { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); if (!n.attributes.normal) n.computeVertexNormals(); l.push(n); } return this; }
  into(node) {
    for (const [mat, list] of this.map) { const m = new THREE.Mesh(list.length > 1 ? mergeGeometries(list) : list[0], mat); m.castShadow = m.receiveShadow = true; node.add(m); }
    return node;
  }
}

/* ───────── 機身外皮取樣 ───────── */

/** 收集外皮三角形（只取靜態蒙皮） */
export function skinTriangles(b) {
  const out = [];
  for (const m of b.root.children) {
    if (!m.isMesh || (m.material !== b.paint && m.material !== b.edge)) continue;
    const p = m.geometry.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) out.push(p.subarray(i, i + 9));
  }
  return out;
}

/**
 * 沿 dir（'y' 由下往上、'x' 由外側往內）找出最外層外皮；bay.d 為有效深度範圍
 * 回傳 (u, z) → 深度座標（y 或 x），找不到時為 null
 */
export function skinSampler(tris, bay) {
  const side = bay.dir === 'x', U = side ? 1 : 0, D = side ? 0 : 1, [u0, u1] = bay.u, [z0, z1] = bay.z, [d0, d1] = bay.d, pad = 0.02;
  const near = tris.filter((t) => {
    const a = Math.min(t[U], t[3 + U], t[6 + U]), b = Math.max(t[U], t[3 + U], t[6 + U]), c = Math.min(t[2], t[5], t[8]), e = Math.max(t[2], t[5], t[8]);
    return b > u0 - pad && a < u1 + pad && e > z0 - pad && c < z1 + pad;
  });
  return (u, z) => {
    let best = null;
    for (const t of near) {
      const ax = t[U], az = t[2], bx = t[3 + U], bz = t[5], cx = t[6 + U], cz = t[8];
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-10) continue;
      const l1 = ((bz - cz) * (u - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (u - cx) + (ax - cx) * (z - cz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const d = l1 * t[D] + l2 * t[3 + D] + l3 * t[6 + D];
      if (d < d0 || d > d1) continue;
      if (best === null || (side ? d > best : d < best)) best = d;
    }
    return best;
  };
}

/** 開口前後緣：vee 讓前後緣中央外凸成六角形（匿蹤機的鋸齒邊） */
const edgeZ = (bay, k) => { const v = (bay.vee ?? 0) * Math.abs(2 * k - 1); return [bay.z[0] + v, bay.z[1] - v]; };

/** 取樣外皮格點，k0~k1 為開口寬度方向的比例 */
export function skinGrid(sample, bay, k0, k1, nu, nz) {
  const g = [];
  for (let i = 0; i <= nu; i++) {
    const k = k0 + ((k1 - k0) * i) / nu, u = bay.u[0] + (bay.u[1] - bay.u[0]) * k, [z0, z1] = edgeZ(bay, k), row = [];
    for (let j = 0; j <= nz; j++) { const z = z0 + ((z1 - z0) * j) / nz; row.push({ u, z, d: sample(u, z) }); }
    g.push(row);
  }
  // 取樣落在外皮之外時沿用相鄰點
  const fix = (a, b) => { if (a.d === null && b && b.d !== null) a.d = b.d; };
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nz; j++) { const c = g[i][j]; fix(c, g[i][j - 1]); fix(c, g[i][j + 1]); fix(c, g[i - 1]?.[j]); fix(c, g[i + 1]?.[j]); }
  const mean = (bay.d[0] + bay.d[1]) / 2;
  return g.map((r) => r.map((c) => (bay.dir === 'x' ? [c.d ?? mean, c.u, c.z] : [c.u, c.d ?? mean, c.z])));
}

function sheet(grid, offset, out, flipped) {
  const pos = [], idx = [], n = grid[0].length;
  for (const r of grid) for (const p of r) pos.push(p[0] + out[0] * offset, p[1] + out[1] * offset, p[2]);
  for (let i = 0; i < grid.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + 1, c = a + n, d = c + 1; flipped ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** 由封閉邊界往內擠出的側壁 */
function rim(grid, from, to) {
  const m = grid.length - 1, n = grid[0].length - 1, loop = [];
  for (let i = 0; i < m; i++) loop.push(grid[i][0]);
  for (let j = 0; j < n; j++) loop.push(grid[m][j]);
  for (let i = m; i > 0; i--) loop.push(grid[i][n]);
  for (let j = n; j > 0; j--) loop.push(grid[0][j]);
  const pos = [], idx = [], L = loop.length;
  for (const p of loop) { pos.push(...from(p), ...to(p)); }
  for (let i = 0; i < L; i++) { const a = i * 2, b = ((i + 1) % L) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const mirrorX = (g) => { const m = g.clone().scale(-1, 1, 1); if (m.index) { const i = m.index.array; for (let k = 0; k < i.length; k += 3) { const t = i[k]; i[k] = i[k + 1]; i[k + 1] = t; } } return m; };

/* ───────── 建造 ───────── */

const MAX_BAYS = 6;

export function bayUniforms() {
  return {
    uDuct: { value: new THREE.Vector4(0, 0, 0, 0) }, uDuctH: { value: 0 },
    uBayLo: { value: Array.from({ length: MAX_BAYS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uBayHi: { value: Array.from({ length: MAX_BAYS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  };
}

const baySkin = (b) => applyAirframeShader(new THREE.MeshStandardMaterial(b.paintSpec.paint), { livery: b.paintSpec.livery, panels: b.paintSpec.panels });

/** 開口範圍寫入機身材質的第 slot 組 uniform；左右對稱的開口共用一組 */
function cutSkin(b, x, slot) {
  const { dir, u, z, d, vee = 0 } = x.bay, lo = b.bayUniforms.uBayLo.value[slot], hi = b.bayUniforms.uBayHi.value[slot], nose = dir !== 'x' && u[0] < 0;
  if (dir === 'x') { lo.set(d[0], u[0], z[0], vee); hi.set(d[1], u[1], z[1], 2); } else { lo.set(nose ? -u[1] : u[0], d[0], z[0], vee); hi.set(u[1], d[1], z[1], 0); }
  x.flag = hi.w; x.hi = hi;
}

/** 一個開口的內襯與艙門；門板加入 doors */
function addBay({ b, tris, mat, doors }, bay, side, win, box) {
  // 右側取樣，左側鏡射
  const mir = side < 0, sample = skinSampler(tris, bay), out = bay.dir === 'x' ? [1, 0] : [0, -1], D = bay.dir === 'x' ? 0 : 1;
  const span = bay.u[1] - bay.u[0], len = bay.z[1] - bay.z[0];
  const place = (g) => (mir ? mirrorX(g) : g);
  if (bay.liner !== false) {
    const nu = Math.max(6, Math.ceil(span / 0.12)), nz = Math.max(8, Math.ceil(len / 0.15)), grid = skinGrid(sample, bay, 0, 1, nu, nz);
    const roofAt = (u) => bay.roof + ((bay.roofOut ?? bay.roof) - bay.roof) * clamp01(((u - bay.u[0]) / span - 0.7) / 0.3);   // 艙頂外側可往下斜，避開翼面
    const deep = (p) => (D ? [p[0], roofAt(p[0]), p[2]] : [bay.roof, p[1], p[2]]);
    const flush = (p) => [p[0] - out[0] * 0.004, p[1] - out[1] * 0.004, p[2]];
    const bag = new Bag().add(mat.bay, rim(grid, flush, deep), sheet(grid.map((r) => r.map(deep)), 0, out));
    // 艙內肋條與管線
    const at = (k, z, lift) => { const u = bay.u[0] + span * k; return D ? [u, roofAt(u) - lift, z] : [bay.roof + lift, u, z]; };
    for (let i = 1, n = Math.max(2, Math.round(len / 0.42)); i < n; i++) { const z = bay.z[0] + (len * i) / n; bag.add(mat.bay, rod(at(0.04, z, 0.02), at(0.96, z, 0.02), 0.022, 0.022, 5)); }
    const s = Math.min(1, span) * 0.02;
    for (const [k, r] of [[0.2, 0.7], [0.27, 0.45], [0.74, 0.6], [0.8, 0.4]]) bag.add(mat.steel, rod(at(k, bay.z[0] + len * 0.1, 0.05), at(k, bay.z[1] - len * 0.1, 0.05), s * r, s * r, 6));
    const node = bag.into(new THREE.Group());
    if (mir) for (const m of node.children) m.geometry = mirrorX(m.geometry);
    for (const m of node.children) m.geometry.computeVertexNormals();
    b.root.add(node);
    box.liners.push(node);
  }
  for (const d of bay.doors ?? []) {
    const nz = Math.max(8, Math.ceil(len / 0.22)), nu = Math.max(3, Math.ceil((span * (d.k[1] - d.k[0])) / 0.12));
    const grid = skinGrid(sample, bay, d.k[0], d.k[1], nu, nz);
    const edge = d.hinge === 'lo' ? grid[0] : grid[nu], A = V(edge[0]), B = V(edge[nz]), mid = V(grid[nu >> 1][nz >> 1]);
    const axis = B.clone().sub(A).normalize();
    const sign = axis.clone().cross(mid.sub(A)).dot(vk.set(out[0], out[1], 0)) > 0 ? 1 : -1;
    const node = new THREE.Group();
    panelMeshes(grid, out, D, mat, place, A, mir).forEach((m) => node.add(m));
    node.position.set(mir ? -A.x : A.x, A.y, A.z);
    if (mir) axis.set(axis.x, -axis.y, -axis.z);
    b.root.add(node);
    doors.push({ node, axis, angle: sign * d.open, stay: d.stay !== false, win, box });
  }
}

/** @param b Builder；spec: { nose, main } 或以 wheels[].leg 指名的各支規格，欄位說明見各機型 */
export function buildGear(b, spec) {
  const wheels = b.config.gear.wheels, tris = skinTriangles(b);
  const mat = {
    strut: new THREE.MeshStandardMaterial({ color: spec.color ?? 0xe4e6e8, roughness: 0.42, metalness: 0.15 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd4d8db, roughness: 0.16, metalness: 0.95 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x777d82, roughness: 0.45, metalness: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141415, roughness: 0.93 }),
    rim: new THREE.MeshStandardMaterial({ color: spec.rimColor ?? 0xdfe2e4, roughness: 0.4, metalness: 0.35 }),
    bay: new THREE.MeshStandardMaterial({ color: spec.bayColor ?? 0xc9cccd, roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff4dc }),
    skin: baySkin(b),
  };
  const gear = { legs: [], doors: [], bays: [], uniforms: b.bayUniforms, applied: null };

  // sets：同一側前後排列的多支主輪柱（運輸機），共用一組物理接地點；輪艙只由第一支建立
  const shift = (p, dz) => [p[0], p[1], p[2] + dz];
  const list = wheels.flatMap((w, index) => {
    const L = spec[w.leg] ?? (w.steer ? spec.nose : spec.main);
    if (!L.sets) return [{ w, index, L, dz: 0 }];
    return L.sets.map((dz, i) => ({ w, index, dz, L: { ...L, pivot: shift(L.pivot, dz), stow: shift(L.stow, dz), braces: (L.braces ?? []).map((k) => ({ ...k, to: shift(k.to, dz) })), bays: i ? [] : L.bays } }));
  });
  list.forEach(({ w, index, L, dz }) => {
    const side = w.pos[1] < 0 ? -1 : 1, mx = (p) => [p[0] * side, p[1], p[2]];
    const [r, width] = L.wheel, hub = [Math.abs(w.pos[1]), -w.pos[2] + r, -w.pos[0] + dz];
    // rows：[輪軸前後位置, [各輪的橫向位置]]，用於三輪或四輪並列的輪軸
    const off = L.off ?? 0, axles = L.rows ? L.rows.map((q) => q[0]) : L.axles ?? [0], twin = L.twin ?? 0;
    const P = L.pivot, A = [hub[0] - off, hub[1], hub[2]], S = L.stow, H = L.thick ?? r * 0.17;
    const u0 = V(mx(A)).sub(V(mx(P))), u1 = V(mx(S)).sub(V(mx(P))), L0 = u0.length(), L1 = u1.length();
    u0.normalize(); u1.normalize();
    const swing = new THREE.Quaternion().setFromUnitVectors(u0, u1), axis = u0.clone().cross(u1).normalize(), angle = u0.angleTo(u1);
    // 輪子繞支柱的扭轉角：讓輪軸外側端在收起時指向 axle
    let twist = 0;
    if (L.axle) {
      const e = new THREE.Vector3(side, 0, 0).applyQuaternion(swing), t = V(mx(L.axle));
      e.addScaledVector(u1, -e.dot(u1)).normalize(); t.addScaledVector(u1, -t.dot(u1)).normalize();
      twist = Math.atan2(e.clone().cross(t).dot(u1), e.dot(t));
    }
    // 左右主輪略有先後，真機的油壓分配不會完全同步
    const lag = !w.steer && side < 0 ? 0.025 : 0, win = [L.win[0] + lag, L.win[1] + lag];

    const node = new THREE.Group(), turn = new THREE.Group(), slide = new THREE.Group();
    node.position.set(...mx(P)); b.root.add(node); node.add(turn); turn.add(slide);
    const rel = (p) => { const m = mx(p); return [m[0] - P[0] * side, m[1] - P[1], m[2] - P[2]]; };
    const on = (f, o = [0, 0, 0]) => { const p = u0.clone().multiplyScalar(L0 * f); return [p.x + o[0], p.y + o[1], p.z + o[2]]; };
    const leg = new Bag(), collar = new Bag(), low = new Bag(), links = [];

    if (L.arm) {
      /* 拖曳臂式：固定支柱到膝部，搖臂向後接輪軸，避震器連接兩者 */
      const K = rel([A[0] + (L.arm[0] ?? 0), A[1] + L.arm[1], A[2] + L.arm[2]]), a = rel(A);
      leg.add(mat.strut, rod([0, 0, 0], K, H * 1.25, H), rod([K[0] - H * 1.5, K[1], K[2]], [K[0] + H * 1.5, K[1], K[2]], H * 1.05));
      low.add(mat.strut, rod(K, a, H * 0.95, H * 0.8), rod([a[0], a[1], a[2]], [a[0] + side * off, a[1], a[2]], H * 0.62));
      const mid = K.map((v, i) => v * 0.28), arm = K.map((v, i) => v + (a[i] - v) * 0.62);
      links.push({ kind: 'ram', a: { f: 'leg', p: mid }, b: { f: 'slide', p: arm }, r: H * 0.75, host: node });
    } else {
      const cyl = L.cylinder ?? 0.56;
      leg.add(mat.strut, rod(on(-0.02), on(cyl), H, H), rod(on(cyl - 0.05), on(cyl), H * 1.18));
      collar.add(mat.strut, rod(on(cyl - 0.13), on(cyl - 0.06), H * 1.22));
      low.add(mat.chrome, rod(on(cyl - 0.25), on(0.97), H * 0.68));
      const a = on(1), lug = on(0.9);
      low.add(mat.strut, rod(lug, a, H * 0.95, H * 1.05));
      if (twin) low.add(mat.strut, rod([a[0] - twin / 2, a[1], a[2]], [a[0] + twin / 2, a[1], a[2]], H * 0.6));
      else if (off) low.add(mat.strut, rod(a, [a[0] + side * off, a[1], a[2]], H * 0.72));
      else { // 單輪前叉
        const f = width / 2 + H * 0.55, top = on(1 - (r * 1.12) / L0);
        for (const s of [1, -1]) low.add(mat.strut, rod([top[0] + s * f, top[1], top[2]], [a[0] + s * f, a[1], a[2]], H * 0.5, H * 0.5, 8));
        low.add(mat.strut, rod([top[0] - f, top[1], top[2]], [top[0] + f, top[1], top[2]], H * 0.6), rod([a[0] - f, a[1], a[2]], [a[0] + f, a[1], a[2]], H * 0.4));
      }
      // 防扭臂：上端固定在套環、下端隨活塞移動
      const tz = L.scissor ?? -1, n = [0, 0, tz * H * 1.15], up = on(cyl - 0.09, n), dn = on(twin || off ? 0.92 : 1 - (r * 1.2) / L0, n);
      links.push({ kind: 'fold', a: { f: 'turn', p: up }, b: { f: 'slide', p: dn }, r: H * 0.34, slack: 1.32, bend: [0, 0, tz], host: turn, mat: mat.strut });
    }
    // 轉軸
    const ax = axis.clone().multiplyScalar(L.axis ?? H * 2.2);
    leg.add(mat.steel, rod([-ax.x, -ax.y, -ax.z], [ax.x, ax.y, ax.z], H * 1.0));
    for (const h of L.lamps ?? []) { // 滑行燈與著陸燈
      const c = on(h[0], [h[1], 0, -H * 1.3]);
      leg.add(mat.steel, rod([c[0], c[1], c[2] + 0.05], [c[0], c[1], c[2] - 0.03], 0.05, 0.075));
      leg.add(mat.lamp, new THREE.CircleGeometry(0.066, 14).rotateY(Math.PI).translate(c[0], c[1], c[2] - 0.032));
    }
    if (L.launchBar) low.add(mat.steel, rod(on(0.9, [0, 0, -H]), [on(1)[0], on(1)[1] + r * 0.55, on(1)[2] - 0.62], 0.035, 0.028, 8));   // 艦載彈射桿

    /* 機輪：同一軸的輪子一起轉 */
    const bogie = new THREE.Group(), hubLocal = rel(L.arm || !off ? hub : A);
    const base = L.arm ? rel(A) : hubLocal, spin = [];
    bogie.position.set(...base); slide.add(bogie);
    const tire = tireGeometry(r, width), rims = rimGeometry(r, width), vents = ventGeometry(r, width);
    const xs = twin ? [-twin / 2, twin / 2] : [side * off];
    for (const [row, az] of axles.entries()) {
      const g = new THREE.Group(); g.position.set(0, 0, az);
      const bag = new Bag();
      for (const x of L.rows ? L.rows[row][1].map((v) => v * side) : xs) bag.add(mat.rubber, tire.clone().translate(x, 0, 0), vents.clone().translate(x, 0, 0)).add(mat.rim, rims.clone().translate(x, 0, 0));
      bag.into(g); bogie.add(g); spin.push(g);
    }
    if (axles.length > 1) {
      const z = axles[axles.length - 1], beam = new Bag();
      beam.add(mat.strut, rod([0, 0, -z * 1.06], [0, 0, z * 1.06], H * 0.72), rod([-H * 1.3, 0, 0], [H * 1.3, 0, 0], H * 0.95));
      for (const a of axles) beam.add(mat.strut, rod([-twin / 2, 0, a], [twin / 2, 0, a], H * 0.5));
      beam.add(mat.steel, rod([H * 1.1, H * 0.7, -z], [H * 1.1, H * 0.7, z], H * 0.14, H * 0.14, 6));     // 煞車拉桿
      beam.into(bogie);
      links.push({ kind: 'ram', a: { f: 'slide', p: on(0.72, [0, 0, -H * 1.2]) }, b: { f: 'bogie', p: [0, H * 0.8, axles[0] * 0.55] }, r: H * 0.24, host: slide });   // 轉向架定位作動筒
    }
    leg.into(node); collar.into(turn); low.into(slide);

    for (const k of L.braces ?? []) {
      const to = mx(k.to), at = on(k.at, k.o ? [k.o[0] * side, k.o[1], k.o[2]] : [0, 0, 0]);
      links.push({ kind: k.kind ?? 'fold', a: { f: 'air', p: to }, b: { f: 'leg', p: at }, r: k.r ?? H * 0.55, slack: k.slack ?? 1.004, bend: k.bend ? mx(k.bend) : [0, 1, 0], host: b.root, mat: k.kind === 'ram' ? undefined : mat.strut });
    }

    const data = { node, turn, slide, bogie, spin, side, index, P: V(mx(P)), u0, axis, angle, twist, L0, L1, win, steer: w.steer, radius: r, tilt: L.tilt ?? 0, tiltNow: 0, omega: 0, links, compress: 1 / Math.max(0.3, -u0.y), arm: null };
    if (L.arm) data.arm = { k: V(rel([A[0] + (L.arm[0] ?? 0), A[1] + L.arm[1], A[2] + L.arm[2]])), len: Math.hypot(L.arm[1], L.arm[2]), dir: Math.sign(-L.arm[2]) || 1 };
    gear.legs.push(data);

    /* 輪艙、艙門 */
    for (const bay of L.bays ?? []) if (!gear.bays.some((x) => x.bay === bay)) gear.bays.push({ bay, win: L.win, liners: [], open: 0 });
    const boxes = gear.bays.filter((x) => (L.bays ?? []).includes(x.bay));
    for (const x of boxes) addBay({ b, tris, mat, doors: gear.doors }, x.bay, hub[0] < 0.01 ? 1 : side, win, x);
    if (L.legDoor) { // 固定在支柱上的門：在收起位置取樣外皮，隨支柱轉出
      const bay = { ...L.legDoor }, sample = skinSampler(tris, bay), grid = skinGrid(sample, bay, 0, 1, 8, 6), D = bay.dir === 'x' ? 0 : 1, out = D ? [0, -1] : [1, 0];
      const holder = new THREE.Group(), inv = swing.clone().invert();
      panelMeshes(grid, out, D, mat, (g) => (side < 0 ? mirrorX(g) : g), new THREE.Vector3(), side < 0).forEach((m) => { m.geometry.translate(-data.P.x, -data.P.y, -data.P.z); m.geometry.applyQuaternion(inv); holder.add(m); });
      node.add(holder);
    }
  });

  /* 連桿的長度與網格 */
  for (const leg of gear.legs) {
    let dMin = leg.links.map(() => Infinity), dMax = leg.links.map(() => 0);
    for (let i = 0; i <= 12; i++) { poseLeg(leg, i / 12, 0, 0, 0); leg.links.forEach((l, k) => { const d = linkEnds(leg, l); dMin[k] = Math.min(dMin[k], d); dMax[k] = Math.max(dMax[k], d); }); }
    poseLeg(leg, 0, 0, 0, 0);
    leg.links.forEach((l, k) => {
      const unit = (r, m) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 9).translate(0, 0.5, 0), m); o.castShadow = o.receiveShadow = true; l.host.add(o); return o; };
      if (l.kind === 'fold') { l.half = Math.max(linkEnds(leg, l) * l.slack, dMax[k] * 1.002) / 2; l.parts = [unit(l.r, l.mat), unit(l.r, l.mat)]; }
      else { l.body = dMin[k] * 0.82; l.parts = [unit(l.r, mat.strut), unit(l.r * 0.6, mat.chrome)]; l.parts[0].scale.y = l.body; }
    });
  }
  gear.bays.forEach((x, i) => cutSkin(b, x, i));
  animateGear(gear, { gear: 1 }, 0);
  return gear;
}

/** 機腹艙門與武器艙：specs 為 [{ …與輪艙相同的開口, both: 左右各一, name: 武器艙名稱 }]，用掉後兩組開口 uniform */
export function buildBays(b, specs, color = 0xb9beb8) {
  const tris = skinTriangles(b), doors = [], bays = [];
  const mat = { steel: new THREE.MeshStandardMaterial({ color: 0x777d82, roughness: 0.45, metalness: 0.7 }), bay: new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }), skin: baySkin(b) };
  specs.forEach((bay, i) => {
    const x = { bay, liners: [] };
    for (const side of bay.both ? [1, -1] : [1]) { const n = doors.length; addBay({ b, tris, mat, doors }, bay, side, [0, 1], x); if (bay.name) for (const d of doors.slice(n)) d.key = bay.name + (side > 0 ? 'R' : 'L'); }
    cutSkin(b, x, 4 + i); bays.push(x);
  });
  const set = { doors, bays };
  animateBays(set, { ramp: 0 });
  return set;
}

/** 沒有名稱的艙門跟著 t.ramp；武器艙依 weaponBays 的 { 艙名R、艙名L: 0~1 } 各自開關 */
export function animateBays(set, t, hidden = false, weaponBays = null) {
  if (!set) return;
  const at = (key) => (key ? weaponBays?.[key] ?? 0 : t.ramp ?? 0);
  for (const x of set.bays) {
    const n = x.bay.name, open = (n ? Math.max(at(`${n}R`), at(`${n}L`)) : at()) > 0.002;          // 左右共用一組開口：另一側的門留在關閉位置，補滿外皮
    x.hi.w = x.flag + (open ? 1 : 0); for (const l of x.liners) l.visible = open && !hidden;
    for (const d of set.doors) if (d.box === x) { d.node.visible = open; d.node.quaternion.setFromAxisAngle(d.axis, d.angle * smooth(0, 1, at(d.key))); }
  }
}

/** 艙門：外皮、內襯與邊緣 */
export function panelMeshes(grid, out, D, mat, place, origin, mir) {
  const thick = 0.024, face = D ? true : false;
  const skin = place(sheet(grid, 0.003, out, !face)), pan = place(sheet(grid, -thick, out, face));
  const edge = place(rim(grid, (p) => [p[0] + out[0] * 0.003, p[1] + out[1] * 0.003, p[2]], (p) => [p[0] - out[0] * thick, p[1] - out[1] * thick, p[2]]));
  const o = [mir ? -origin.x : origin.x, origin.y, origin.z];
  const s = toCreasedNormals(skin, 0.7), inner = toCreasedNormals(mergeGeometries([pan, edge]), 0.5);
  s.setAttribute('aObj', new THREE.BufferAttribute(Float32Array.from(s.attributes.position.array), 3));
  return [[s, mat.skin], [inner, mat.bay]].map(([g, m]) => { g.translate(-o[0], -o[1], -o[2]); const k = new THREE.Mesh(g, m); k.castShadow = k.receiveShadow = true; return k; });
}

/* ───────── 動畫 ───────── */

/** s：0 放下、1 收起；steer 轉向角；sink 壓縮量（公尺）；tilt 轉向架仰角 */
function poseLeg(leg, s, steer, sink, tilt) {
  leg.node.quaternion.setFromAxisAngle(leg.axis, leg.angle * s);
  leg.turn.quaternion.setFromAxisAngle(leg.u0, leg.twist * s + steer);
  const c = sink * leg.compress;
  if (leg.arm) { // 搖臂繞膝部上擺
    const a = (Math.min(sink, leg.arm.len * 0.8) / leg.arm.len) * leg.arm.dir, k = leg.arm.k;
    leg.slide.quaternion.setFromAxisAngle(vd.set(1, 0, 0), a);
    leg.slide.position.copy(k).sub(va.copy(k).applyQuaternion(leg.slide.quaternion)).addScaledVector(leg.u0, -(leg.L0 - leg.L1) * s);
  } else leg.slide.position.copy(leg.u0).multiplyScalar(-(leg.L0 - leg.L1) * s - c);
  leg.bogie.rotation.x = tilt;
}

/** 端點換算到連桿所在的座標系，寫入 l.pa、l.pb，回傳距離 */
function linkEnds(leg, l) {
  const get = (e, o) => {
    o.set(...e.p);
    if (l.host === leg.turn) { if (e.f === 'slide') o.applyQuaternion(leg.slide.quaternion).add(leg.slide.position); return o; }
    if (l.host === leg.slide) { if (e.f === 'bogie') o.applyEuler(leg.bogie.rotation).add(leg.bogie.position); return o; }
    if (e.f === 'slide') o.applyQuaternion(leg.slide.quaternion).add(leg.slide.position).applyQuaternion(leg.turn.quaternion);
    if (l.host === leg.node || e.f === 'air') return o;
    return o.applyQuaternion(leg.node.quaternion).add(leg.P);
  };
  get(l.a, (l.pa ??= new THREE.Vector3())); get(l.b, (l.pb ??= new THREE.Vector3()));
  return l.pa.distanceTo(l.pb);
}

const span = (m, a, b) => { vb.copy(b).sub(a); const d = vb.length(); m.position.copy(a); m.quaternion.setFromUnitVectors(UP, vb.divideScalar(d || 1)); return d; };

function poseLinks(leg) {
  for (const l of leg.links) {
    const d = linkEnds(leg, l);
    if (l.kind === 'fold') {
      const h = Math.sqrt(Math.max(0, l.half * l.half - (d * d) / 4));
      vd.copy(l.pb).sub(l.pa).divideScalar(d || 1);
      vk.set(...l.bend); vk.addScaledVector(vd, -vk.dot(vd)).normalize().multiplyScalar(h).add(l.pa).addScaledVector(vd, d / 2);
      va.copy(vk);
      l.parts[0].scale.y = span(l.parts[0], l.pa, va); l.parts[1].scale.y = span(l.parts[1], va, l.pb);
    } else { span(l.parts[0], l.pa, l.pb); l.parts[1].scale.y = span(l.parts[1], l.pa, l.pb); }
  }
}

/** 艙門開度：先開門、起落架通過、stay 為 false 的門再關上 */
function doorOpen(t, win, stay) {
  const o = smooth(Math.max(0, win[0] - 0.14), win[0] + 0.02, t);
  return stay ? o : o * (1 - smooth(win[1] - 0.02, Math.min(1, win[1] + 0.13), t));
}

/**
 * 每幀更新。t.gear：0 收起 ~ 1 放下；t.strut：各輪壓縮量；t.steer 為方向舵輸入
 * inside 為 true 時（座艙視角）不繪製輪艙內部，避免從座艙地板下穿出
 */
export function animateGear(gear, t, dt, inside = false) {
  if (!gear?.legs) return;
  const g = t.gear, down = g > 0.001;
  for (const leg of gear.legs) {
    leg.node.visible = down;
    for (const l of leg.links) for (const p of l.parts) p.visible = down;
    if (!down) { leg.omega = 0; continue; }
    const s = 1 - smooth(leg.win[0], leg.win[1], g), sink = t.strut?.[leg.index] ?? 0;
    const steer = leg.steer ? -(t.steer ?? 0) * leg.steer * Math.max(0.06, 1 - (t.tas ?? 0) / 60) * (1 - s) : 0;
    const tilt = leg.tilt * (1 - clamp01(sink / 0.06)) * (1 - smooth(0.02, 0.3, s));
    leg.tiltNow += (tilt - leg.tiltNow) * (dt ? Math.min(1, dt * 5) : 1);
    poseLeg(leg, s, steer, sink, leg.tiltNow);
    poseLinks(leg);
    // 觸地時由地面帶動，離地後慢慢停下，收起前煞停
    leg.omega = t.onGround && sink > 0 ? (t.groundSpeed ?? 0) / leg.radius : leg.omega * Math.exp(-(dt || 0) * (s > 0.02 ? 6 : 0.18));
    for (const w of leg.spin) w.rotation.x -= leg.omega * dt;
  }
  for (const x of gear.bays) x.open = 0;
  for (const d of gear.doors) {
    const o = doorOpen(g, d.win, d.stay);
    d.node.visible = o > 0.001;
    d.node.quaternion.setFromAxisAngle(d.axis, d.angle * o);
    if (o > 0.001) d.box.open = 1;
  }
  for (const x of gear.bays) {
    if (x.bay.doors === undefined) x.open = down ? 1 : 0;       // 門固定在支柱上的開口
    x.hi.w = x.flag + (x.open ? 1 : 0);
    for (const l of x.liners) l.visible = x.open > 0 && !inside;
  }
}
