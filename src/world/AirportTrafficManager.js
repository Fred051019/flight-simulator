/**
 * AirportTrafficManager.js — 停機坪上的客機與滑行中的 AI 客機
 *
 * 滑行路徑與禮讓規則在 groundTraffic.js；這裡負責外觀、塗裝與燈光。
 * 所有座標都是機場局部座標（航廈側為 +x，由 AirportBuilder.mirror 鏡射）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fuselage, mirrored, wingPiece } from '../render/airframes/kit.js';
import { toField } from './geoTerrain.js';
import { GroundTraffic } from './groundTraffic.js';
export { GroundTraffic };

const RAD = Math.PI / 180;

/* ───────── 外觀 ───────── */

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
/** 塗裝：機身、機腹、尾翼與金屬度；配色為通用示意，不含商標 */
const LIVERIES = [
  { hull: [0.97, 0.575, 0.165], belly: [0.06, 0.062, 0.07], fin: [0.95, 0.55, 0.155], metal: 0.8 },     // 空山金
  { hull: [0.58, 0.635, 0.70], belly: [0.105, 0.115, 0.13], fin: [0.34, 0.415, 0.5], metal: 0.8 },      // 空山銀
  { hull: lin('#f4f5f6'), belly: lin('#c9cdd1'), fin: lin('#c4122e'), metal: 0 },                        // 白紅
  { hull: lin('#f3f5f7'), belly: lin('#1f5fae'), fin: lin('#143f86'), metal: 0 },                        // 藍白
  { hull: lin('#eef0ee'), belly: lin('#b9c0bd'), fin: lin('#0c6b57'), metal: 0 },                        // 白綠
  { hull: lin('#8fc6e8'), belly: lin('#d7dde0'), fin: lin('#8fc6e8'), metal: 0 },                        // 淺藍
  { hull: lin('#f5f5f3'), belly: lin('#f5f5f3'), fin: lin('#e8862a'), metal: 0 },                        // 白橘
  { hull: lin('#eceae4'), belly: lin('#8a7350'), fin: lin('#6d2438'), metal: 0 },                        // 米白酒紅
  { hull: lin('#e9ebee'), belly: lin('#5c636b'), fin: lin('#2b3138'), metal: 0 },                        // 白灰
];
const MILITARY = [{ hull: lin('#8d949a'), belly: lin('#82898f'), fin: lin('#7d848a'), metal: 0 }];

const WHEEL = 5.62;                                  // 重心離地高度（A350-1000 比例）
let shape = null;
/** 低面數廣體客機；aPart：0 機身、1 機翼、2 尾翼、3 引擎、4 起落架 */
function planeGeometry() {
  if (shape) return shape;
  const list = [], add = (g, part, both) => {
    for (const q of both ? [g, mirrored(g)] : [g]) {
      const n = q.index ? q.toNonIndexed() : q.clone();
      for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k);
      const count = n.attributes.position.count;
      n.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(count).fill(part), 1));
      list.push(n);
    }
  };
  add(fuselage([[-35, -1.05, 0.05, 0.05, 0.05], [-34.3, -0.95, 1.1, 0.95, 0.88], [-32.2, -0.56, 2.13, 2.08, 1.84], [-28.5, -0.13, 2.81, 2.93, 2.74], [-25.5, 0, 2.98, 3.045, 3.045], [14, 0, 2.98, 3.045, 3.045], [20, 0.22, 2.82, 2.83, 2.86], [26, 0.85, 2.2, 2.24, 2.32], [32, 1.52, 1.32, 1.42, 1.5], [38.7, 2.08, 0.17, 0.24, 0.24]], { seg: 20, step: 3 }), 0);
  add(fuselage([[-12, -2.2, 0.5, 0.3, 0.6], [-9, -2, 3.05, 1, 1.4], [3, -2, 3.2, 1.05, 1.46], [9, -2, 0.6, 0.3, 0.7]], { seg: 14, step: 5 }), 0);
  const wing = [{ p: [1.6, -2.0, -10.3], c: 14.9, t: 0.125 }, { p: [10.5, -1.2, -4.15], c: 8.6, t: 0.105 }, { p: [27.6, 1.05, 7.85], c: 3.55, t: 0.085 }, { p: [31.4, 2.3, 11.35], c: 1.95, t: 0.07 }, { p: [32.36, 4.2, 14.25], c: 0.5, t: 0.06 }];
  add(wingPiece(wing, 0, 4, 0, 1), 1, true);
  add(wingPiece([{ p: [0.5, 1.35, 29.4], c: 6.7, t: 0.09 }, { p: [9.35, 2.12, 36.3], c: 1.3, t: 0.07 }], 0, 1, 0, 1), 1, true);
  add(wingPiece([{ p: [0, 2.2, 24.5], c: 10.4, t: 0.09 }, { p: [0.0001, 11.75, 33.7], c: 3.0, t: 0.08 }], 0, 1, 0, 1), 2);
  add(fuselage([[-10.6, -3.55, 1.55, 1.55, 1.55], [-9.6, -3.55, 1.85, 1.85, 1.85], [-6.5, -3.55, 1.85, 1.85, 1.85], [-3.6, -3.55, 1.2, 1.2, 1.2], [-2.4, -3.55, 0.45, 0.45, 0.45]], { seg: 16, x: 10.4, step: 2 }), 3, true);
  const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }, wheel = (r, w, x, z) => { const g = new THREE.CylinderGeometry(r, r, w, 12); g.rotateZ(Math.PI / 2); g.translate(x, r - WHEEL, z); return g; };
  add(box(0.5, 4, 1.4, 10.4, -1.9, -5), 1, true);
  add(box(0.35, 3, 0.35, 0, -3.8, -29), 4); add(wheel(0.53, 1.1, 0, -29), 4);
  add(box(0.5, 3.4, 0.6, 5.3, -3.2, 3.4), 4, true); for (const dz of [-1.45, 0, 1.45]) add(wheel(0.7, 1.9, 5.3, 3.4 + dz), 4, true);
  shape = mergeGeometries(list);
  shape.computeVertexNormals();
  // 機身法線改為平滑：以剖面方向近似
  const p = shape.attributes.position, nrm = shape.attributes.normal, part = shape.attributes.aPart;
  const v = new THREE.Vector3(), f = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) if (part.array[i] === 0 || part.array[i] === 3) {
    const eng = part.array[i] === 3, cx = eng ? Math.sign(p.getX(i)) * 10.4 : 0, cy = eng ? -3.55 : p.getZ(i) > 14 ? (p.getZ(i) - 14) * 0.084 : p.getZ(i) < -25 ? (p.getZ(i) + 25) * 0.1 : 0;
    f.fromBufferAttribute(nrm, i); v.set(p.getX(i) - cx, p.getY(i) - cy, 0).normalize();
    if (Math.abs(f.z) < 0.93 && v.dot(f) > 0.5) { v.multiplyScalar(Math.sqrt(1 - f.z * f.z)); v.z = f.z; nrm.setXYZ(i, v.x, v.y, v.z); }
  }
  return shape;
}

let paint = null;
function planeMaterial() {
  if (paint) return paint;
  paint = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 });
  paint.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart; attribute vec4 aHull; attribute vec3 aBelly, aFin;\nvarying vec3 vP; varying vec3 vN2; varying float vPart; varying vec4 vHull; varying vec3 vBelly, vFin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vN2 = normal; vPart = aPart; vHull = aHull; vBelly = aBelly; vFin = aFin;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vP; varying vec3 vN2; varying float vPart; varying vec4 vHull; varying vec3 vBelly, vFin;')
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        vec3 pc = vHull.rgb; float pm = vHull.a;
        if ( vPart < 0.5 ) {
          float w = max( fwidth( vP.y ), 0.01 );
          pc = mix( pc, vBelly, 1.0 - smoothstep( -w, w, vP.y + 0.85 - 0.075 * max( vP.z - 12.0, 0.0 ) ) );
          pc = mix( pc, vFin, smoothstep( -0.06, 0.06, vP.z - 24.0 - ( 3.2 - vP.y ) * 1.1 ) * step( 0.6, vP.y ) );
          float side = step( 1.9, abs( vP.x ) ), fz = max( fwidth( vP.z ), 0.004 ), q = abs( fract( vP.z / 0.635 ) - 0.5 ) * 0.635;
          float win = side * step( -27.0, vP.z ) * step( vP.z, 24.0 ) * ( 1.0 - smoothstep( 0.17, 0.17 + w, abs( vP.y - 0.72 ) ) ) * mix( 1.0 - smoothstep( 0.12, 0.12 + fz, q ), 0.42, smoothstep( 0.15, 0.5, fz ) );
          float cock = step( vP.z, -30.6 ) * step( -33.7, vP.z ) * step( 0.62, vP.y ) * step( vP.y, 1.46 );
          pc = mix( pc, vec3( 0.02, 0.026, 0.034 ), max( win, cock ) ); pm *= 1.0 - max( win, cock ); roughnessFactor = mix( roughnessFactor, 0.12, max( win, cock ) );
        } else if ( vPart < 1.5 ) { pc = vec3( 0.62, 0.64, 0.66 ); pm = 0.1; }
        else if ( vPart < 2.5 ) pc = vFin;
        else if ( vPart < 3.5 ) { float lip = smoothstep( -9.7, -9.8, vP.z ); pc = mix( pc, vec3( 0.75 ), lip ); pm = max( pm, lip * 0.9 ); if ( vN2.z < -0.7 && length( vec2( abs( vP.x ) - 10.4, vP.y + 3.55 ) ) < 1.5 ) { pc = vec3( 0.02 ); pm = 0.0; } }
        else { pc = vec3( 0.035 ); pm = 0.0; roughnessFactor = 0.9; }
        diffuseColor.rgb = pc;`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = pm;')
      .replace('#include <opaque_fragment>', 'outgoingLight = min( outgoingLight, vec3( 2.2 ) );\n#include <opaque_fragment>');
  };
  return paint;
}

const LAMP_VERT = /* glsl */`
attribute vec3 color; attribute float size; uniform float uScale; varying vec3 vC;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 transformed = position;
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  float d = length( mvPosition.xyz ), px = size * uScale / max( d, 0.1 );
  gl_PointSize = clamp( px, 2.0, 30.0 );
  vC = color * min( 1.0, 0.3 + px / 2.0 ) / ( 1.0 + d / 6000.0 );
}`;
const LAMP_FRAG = /* glsl */`
varying vec3 vC;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float a = smoothstep( 1.0, 0.0, length( gl_PointCoord - 0.5 ) * 2.0 );
  gl_FragColor = vec4( vC * a * a * 2.0, 1.0 );
}`;
/** 翼尖航行燈（左紅右綠）、尾燈、上下防撞燈、翼尖與機尾頻閃 */
const LAMPS = [[-32.3, 4.2, 14.3, [1, 0.03, 0.02], 0.7, 0], [32.3, 4.2, 14.3, [0.03, 1, 0.25], 0.7, 0], [0, 2.1, 38.8, [1, 0.95, 0.85], 0.6, 0], [0, 3.2, -4, [1, 0.04, 0.02], 1.3, 1], [0, -3.4, -4, [1, 0.04, 0.02], 1.3, 1], [-32.3, 4.1, 14.6, [1, 1, 1], 1.8, 2], [32.3, 4.1, 14.6, [1, 1, 1], 1.8, 2], [0, 2.2, 38.9, [1, 1, 1], 1.8, 2]];

/** 單一機場的地面交通 */
class AirportTraffic {
  constructor(builder, field, seed) {
    this.field = field; this.builder = builder;
    this.ground = new GroundTraffic(builder, { taxi: builder.spec.terminal ? 3 : 2 });
    const table = builder.spec.terminal ? LIVERIES : MILITARY, skip = this.ground.free, sizes = [1, 0.62, 0.86, 0.6, 0.95];
    this.fixed = builder.gates.map((g, i) => ({ g, i })).filter(({ i }) => !skip.has(i)).map(({ g, i }) => { const s = sizes[(i * 2 + seed) % 5], p = this.ground.park(g, s)[0]; return { x: p.x, z: p.z, h: p.h, y: 0, pitch: 0, scale: s, livery: this._livery(i, seed, table) }; });
    const all = [...this.fixed, ...this.ground.planes], n = all.length, geo = planeGeometry().clone();
    const hull = new Float32Array(n * 4), belly = new Float32Array(n * 3), fin = new Float32Array(n * 3);
    all.forEach((p, i) => { const l = i < this.fixed.length ? p.livery : table[[0, 3, 1][p.livery] % table.length]; hull.set([...l.hull, l.metal], i * 4); belly.set(l.belly, i * 3); fin.set(l.fin, i * 3); });
    geo.setAttribute('aHull', new THREE.InstancedBufferAttribute(hull, 4)); geo.setAttribute('aBelly', new THREE.InstancedBufferAttribute(belly, 3)); geo.setAttribute('aFin', new THREE.InstancedBufferAttribute(fin, 3));
    this.mesh = new THREE.InstancedMesh(geo, planeMaterial(), n);
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.name = 'traffic';
    this.fixed.forEach((p, i) => this._set(i, p));
    const m = this.ground.planes.length * LAMPS.length, lg = new THREE.BufferGeometry();
    for (const [k, w] of [['position', 3], ['color', 3], ['size', 1]]) lg.setAttribute(k, new THREE.BufferAttribute(new Float32Array(m * w), w).setUsage(THREE.DynamicDrawUsage));
    this.lamps = new THREE.Points(lg, new THREE.ShaderMaterial({ vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, uniforms: { uScale: { value: 500 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.lamps.frustumCulled = false;
    builder.mirror.add(this.mesh, this.lamps);
  }

  /** 停放機隊：每座機場的組合不同，前兩架固定為空山金、空山銀 */
  _livery(i, seed, table) { return table[i === 0 ? 0 : i === 3 ? 1 % table.length : (2 + ((i * 3 + seed) % Math.max(1, table.length - 2))) % table.length]; }

  _set(i, p) {
    const m = (this._m ??= new THREE.Matrix4()), q = (this._q ??= new THREE.Quaternion()), e = (this._e ??= new THREE.Euler(0, 0, 0, 'YXZ')), s = p.visible === false ? 0 : p.scale;
    m.compose((this._v ??= new THREE.Vector3()).set(p.x, p.y + WHEEL * p.scale + 0.05, p.z), q.setFromEuler(e.set(p.pitch, -p.h, 0)), (this._s ??= new THREE.Vector3()).setScalar(s));
    this.mesh.setMatrixAt(i, m);
    return m;
  }

  update(dt, player, eyeDistance, time, pixelHeight, fov) {
    const show = eyeDistance < 40000;
    this.mesh.visible = this.lamps.visible = show;
    this.ground.update(dt, player);
    if (!show) return;
    const lp = this.lamps.geometry.attributes, v = (this._l ??= new THREE.Vector3()), flash = time % 1.2, mirror = this.builder.spec.side;
    this.ground.planes.forEach((p, k) => {
      const m = this._set(this.fixed.length + k, p), moving = p.phase !== 'parked';
      LAMPS.forEach(([x, y, z, c, size, kind], j) => {
        const i = k * LAMPS.length + j, strobe = p.phase === 'line' || p.phase === 'roll';
        v.set(x * mirror, y, z).applyMatrix4(m); lp.position.setXYZ(i, v.x, v.y, v.z);
        const on = !p.visible || !moving ? 0 : kind === 0 ? 1 : kind === 1 ? (flash < 0.12 ? 3 : 0) : strobe && (flash > 0.6 && flash < 0.66) ? 4 : 0;
        lp.color.setXYZ(i, c[0] * on, c[1] * on, c[2] * on); lp.size.setX(i, size * p.scale);
      });
    });
    this.mesh.instanceMatrix.needsUpdate = lp.position.needsUpdate = lp.color.needsUpdate = lp.size.needsUpdate = true;
    this.lamps.material.uniforms.uScale.value = pixelHeight / (2 * Math.tan((fov * RAD) / 2));
  }

  dispose() { this.mesh.removeFromParent(); this.lamps.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); this.lamps.geometry.dispose(); this.lamps.material.dispose(); }
}

/** 航線兩端機場的地面交通；掛在 SceneManager.life */
export class AirportTrafficManager {
  /** @param {AirportBuilder[]} builders @param {object[]} fields 對應的整平區 */
  constructor(builders, fields) { this.list = builders.map((b, i) => new AirportTraffic(b, fields[i], i * 2 + (b.spec.id?.charCodeAt(0) ?? 0))); }

  update(sim, dt, scene) {
    const x = sim.x[1], z = -sim.x[0], alt = -sim.x[2];
    for (const a of this.list) {
      const f = a.field, p = toField(f, { x, z }), d = Math.hypot(scene.eye.x - f.x, scene.eye.z - f.z);
      a.update(dt, Math.hypot(p.x, p.z) < 25000 ? { x: p.x * f.side, z: p.z, height: alt - f.elevation - 3 } : null, d, scene.time, scene.pixelHeight, scene.camera.fov);
    }
  }

  dispose() { for (const a of this.list) a.dispose(); }
}
