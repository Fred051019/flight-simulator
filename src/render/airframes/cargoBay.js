/**
 * cargoBay.js — 運輸機的貨艙內部與機尾艙門
 *
 * 艙門由機身外皮取樣而成（與輪艙門相同的做法），關閉時與機身齊平；開啟時在機身材質上挖空開口。
 *   ramp   下層跳板，以前緣為軸放下：空中放到與貨艙地板齊平，地面上再往下觸地
 *   doors  上層或兩側的艙門：hinge 'aft' 以後緣為軸向上收進機尾；'side' 以外側為軸左右對開
 * 座標為模型空間（機首 -Z、右 +X、上 +Y，公尺）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyAirframeShader } from '../airframeShader.js';
import { panelMeshes, skinGrid, skinSampler, skinTriangles } from './gear.js';

const V = (p) => new THREE.Vector3(...p);
const FIRST_SLOT = 4;                    // 開口 uniform 共 6 組，前 4 組留給輪艙

/** 由四邊形條帶組成的雙面內壁：rows 為 [z, [[x, y]…]] */
function strip(rows) {
  const pos = [], idx = [], n = rows[0][1].length;
  for (const [z, pts] of rows) for (const [x, y] of pts) pos.push(x, y, z);
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, c = a + n; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const f = g.toNonIndexed(); f.computeVertexNormals();
  return f;
}
const box = (x, y, z, w, h, d) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(); g.deleteAttribute('uv'); return g; };

/**
 * @param b Builder
 * @param {object} spec
 *   floor 地板 y、width 半寬、ceil 天花板 y、front 前壁 z、sill 艙口 z
 *   ramp { u, z:[前, 後], d, ground 觸地時的額外下放角（rad） }
 *   doors { type, u, z, d, open }
 *   tail [[z, 半寬, 天花板 y]…] 艙口之後的尾段內壁
 */
export function buildCargoBay(b, spec) {
  const tris = skinTriangles(b), { floor, width, ceil, front, sill } = spec;
  const wall = new THREE.MeshStandardMaterial({ color: 0x9aa19b, roughness: 0.8, metalness: 0.05, side: THREE.DoubleSide });
  const deck = new THREE.MeshStandardMaterial({ color: 0x5d6468, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide });
  const rail = new THREE.MeshStandardMaterial({ color: 0xb7bcc0, roughness: 0.35, metalness: 0.8 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffe9c4 });
  const skin = applyAirframeShader(new THREE.MeshStandardMaterial(b.paintSpec.paint), { livery: b.paintSpec.livery, panels: b.paintSpec.panels });
  const mat = { skin, bay: wall };

  /* 內部：地板、滾輪軌、側壁、天花板與照明 */
  const inside = new THREE.Group(), add = (m, ...g) => { const o = new THREE.Mesh(g.length > 1 ? mergeGeometries(g) : g[0], m); o.receiveShadow = true; inside.add(o); };
  const shoulder = floor + (ceil - floor) * 0.72, ring = (w, top, base = floor) => [[-w * 0.84, base], [-w, base + 0.6], [-w, Math.max(base + 0.7, Math.min(shoulder, top - 0.3))], [-w * 0.72, top], [w * 0.72, top], [w, Math.max(base + 0.7, Math.min(shoulder, top - 0.3))], [w, base + 0.6], [w * 0.84, base]];
  // 艙口之後機腹往上收：尾段內壁逐段細分，並收在外皮之內，才不會從機身下方穿出來
  const belly = skinSampler(tris, { dir: 'y', u: [-width - 0.5, width + 0.5], z: [sill, spec.tail.at(-1)[0]], d: [-8, ceil] });
  const tail = [], ends = [[sill, ring(width, ceil)], ...spec.tail.map(([z, w, top, base]) => [z, ring(w, top, base)])];
  for (let i = 0; i < ends.length - 1; i++) {
    const [z0, a] = ends[i], [z1, c] = ends[i + 1], n = Math.ceil((z1 - z0) / 0.5);
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, z = z0 + (z1 - z0) * t;
      tail.push([z, a.map(([x, y], j) => { const px = x + (c[j][0] - x) * t, py = y + (c[j][1] - y) * t, hull = belly(px, z); return [px, hull === null ? py : Math.max(py, hull + 0.06)]; })]);
    }
  }
  add(wall, strip([[front, ring(width, ceil)], ...tail]), strip([[front, [[-width * 0.84, floor], [width * 0.84, floor]]], [front + 0.001, [[-width * 0.72, ceil], [width * 0.72, ceil]]]]));
  add(deck, strip([[front, [[-width * 0.84, floor], [width * 0.84, floor]]], [sill, [[-width * 0.84, floor], [width * 0.84, floor]]]]));
  const rails = [], ribs = [], lights = [], len = sill - front;
  for (const x of [-1.35, -0.45, 0.45, 1.35]) rails.push(box(x, floor + 0.03, (front + sill) / 2, 0.09, 0.06, len));
  for (let z = front + 1.2; z < sill; z += 1.2) { for (const s of [-1, 1]) ribs.push(box(s * (width - 0.05), (floor + 0.6 + shoulder) / 2, z, 0.1, shoulder - floor - 0.6, 0.12)); ribs.push(box(0, ceil - 0.05, z, width * 1.44, 0.1, 0.12)); }
  for (let z = front + 1.8; z < sill; z += 2.4) for (const s of [-1, 1]) lights.push(box(s * width * 0.6, ceil - 0.12, z, 0.12, 0.04, 0.9));
  add(rail, ...rails); add(wall, ...ribs); add(lamp, ...lights);
  b.root.add(inside);

  const parts = [];
  let slot = FIRST_SLOT;
  const cut = ({ u, z, d }) => { const lo = b.bayUniforms.uBayLo.value[slot], hi = b.bayUniforms.uBayHi.value[slot]; lo.set(0, d[0], z[0], 0); hi.set(u, d[1], z[1], 0); slot++; return hi; };
  const cuts = [];
  const panel = (o, k0, k1, hingeAt, axis, angles) => {
    const bay = { dir: 'y', u: [-o.u, o.u], z: o.z, d: o.d }, sample = skinSampler(tris, bay), nz = Math.ceil((o.z[1] - o.z[0]) / 0.3), grid = skinGrid(sample, bay, k0, k1, Math.max(4, Math.ceil((k1 - k0) * o.u * 2 / 0.25)), nz);
    const node = new THREE.Group(), at = hingeAt(grid, nz);
    node.position.copy(at); b.root.add(node);
    panelMeshes(grid, [0, -1], 1, mat, (g) => g, at, false).forEach((m) => node.add(m));
    parts.push({ node, axis: V(axis).normalize(), ...angles });
    return { node, grid, at };
  };

  /* 跳板：外皮加上內側的平整承載面 */
  const R = spec.ramp; cuts.push(cut(R));
  const mid = (g, j) => V(g[g.length >> 1][j]);
  const r = panel(R, 0, 1, (g) => V([0, floor - 0.04, R.z[0]]), [1, 0, 0], {});
  const end = mid(r.grid, r.grid[0].length - 1), slope = Math.atan2(end.y + 0.25 - floor, R.z[1] - R.z[0]);
  Object.assign(parts.at(-1), { air: slope, ground: R.ground });
  const L = Math.hypot(end.y + 0.25 - floor, R.z[1] - R.z[0]), W = R.u * 0.97, plate = [box(0, 0.02, L / 2, W * 2, 0.07, L)];
  for (const s of [-1, 1]) plate.push(box(s * W, 0.1, L / 2, 0.1, 0.2, L));
  const tread = [-1.35, -0.45, 0.45, 1.35].filter((x) => Math.abs(x) < W).map((x) => box(x, 0.08, L / 2, 0.09, 0.05, L * 0.98));
  for (const [m, g] of [[deck, plate], [rail, tread]]) { const o = new THREE.Mesh(mergeGeometries(g).rotateX(-slope), m); o.castShadow = o.receiveShadow = true; r.node.add(o); }

  /* 上層艙門 */
  const D = spec.doors; cuts.push(cut(D));
  if (D.type === 'aft') panel(D, 0, 1, (g, nz) => mid(g, nz), [1, 0, 0], { air: D.open, ground: 0 });
  else for (const s of [0, 1]) {
    // 鉸鏈線沿著艙門外緣（由前角到後角）：機尾腹部往後上收，用水平軸會讓整片門脫離機身
    let edge;
    panel(D, s / 2, (s + 1) / 2, (g) => { const e = g[s ? g.length - 1 : 0]; edge = [V(e[0]), V(e[e.length - 1])]; return edge[0].clone().add(edge[1]).multiplyScalar(0.25).addScaledVector(V(e[e.length >> 1]), 0.5); }, [0, 0, 1], { air: (s ? 1 : -1) * D.open, ground: 0 });
    const axis = parts.at(-1).axis.copy(edge[1]).sub(edge[0]).normalize();
    if (axis.z < 0) axis.negate();
  }

  const cargo = { parts, cuts, inside, floor, drop: 0 };
  animateCargoBay(cargo, { ramp: 0 }, 0);
  return cargo;
}

/** t.ramp：0 關閉 ~ 1 全開；在地面上跳板繼續放到觸地 */
export function animateCargoBay(cargo, t, dt, hidden = false) {
  if (!cargo) return;
  const p = t.ramp ?? 0, open = p > 0.002, k = p * p * (3 - 2 * p);
  cargo.drop += ((t.onGround ? 1 : 0) - cargo.drop) * (dt ? Math.min(1, dt * 0.8) : 1);
  for (const c of cargo.cuts) c.w = open ? 1 : 0;
  cargo.inside.visible = open && !hidden;
  for (const d of cargo.parts) { d.node.visible = open; d.node.quaternion.setFromAxisAngle(d.axis, k * (d.air + d.ground * cargo.drop)); }
}
