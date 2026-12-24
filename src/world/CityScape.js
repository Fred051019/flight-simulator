/**
 * CityScape.js — 機場周邊的城市：依建成區遮罩散布的街區、市中心高樓群與地標
 *
 * 街區以 1.6 km 見方為一組 InstancedMesh，飛近時才生成並快取；高樓群與地標從遠處就看得到。
 * 建築位置由建成區資料與固定亂數決定，是示意性的密度，不是逐棟還原。
 */
import * as THREE from 'three';
import { RouteFrame } from './geodesy.js';
import { fieldDistance } from './geoTerrain.js';
import { getSurfaceHeight, surface, terrainElevation } from './terrainHeight.js';

const CELL = 1600, LOT = 50, REACH = 7200;
const hash = (a, b) => { let h = Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); return (h ^ (h >>> 13)) >>> 0; };
const random = (s) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

/** 外牆：依實際尺寸排列窗戶，遠處改用平均色避免閃爍；黃昏時部分窗戶亮燈 */
function facadeMaterial(uniforms, props = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05, ...props });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWall; varying vec3 vFace; varying float vSeed;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vec3 size = vec3( 1.0 ); vSeed = 0.37;
        #ifdef USE_INSTANCING
        size = vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) );
        vSeed = fract( instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071 );
        #endif
        vWall = position * size; vFace = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vWall; varying vec3 vFace; varying float vSeed; uniform float uNight;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        float side = 1.0 - step( 0.5, abs( vFace.y ) );
        vec2 bay = vec2( ( abs( vFace.x ) > abs( vFace.z ) ? vWall.z : vWall.x ) / 3.4, vWall.y / 3.6 );
        vec2 f = fract( bay ), w = fwidth( bay );
        float far = smoothstep( 0.25, 0.7, max( w.x, w.y ) );
        float pane = mix( step( 0.18, f.x ) * step( f.x, 0.86 ) * step( 0.25, f.y ) * step( f.y, 0.82 ), 0.36, far ) * side;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.055, 0.075, 0.095 ), pane * 0.72 );
        float lit = step( 0.62, fract( sin( dot( floor( bay ) + vSeed * 91.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.22, pane * 0.8 );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3( 1.0, 0.66, 0.34 ) * pane * mix( lit, 0.38, far ) * uNight;');
  };
  return m;
}

const box = (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); const i = Array.from(g.index.array).filter((_, k) => k < 18 || k >= 24); g.setIndex(i); return g; })();   // 省略底面

/** 合併多個幾何（同一材質） */
function join(list) {
  const pos = [], nor = [];
  for (const g of list) { const q = g.index ? g.toNonIndexed() : g; for (const v of q.attributes.position.array) pos.push(v); for (const v of q.attributes.normal.array) nor.push(v); g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
/** 方形錐台，底寬 a、頂寬 b、由 y0 到 y1 */
const taper = (a, b, y0, y1, sides = 4) => { const g = new THREE.CylinderGeometry(b / Math.SQRT2, a / Math.SQRT2, y1 - y0, sides, 1); g.rotateY(Math.PI / sides); g.translate(0, (y0 + y1) / 2, 0); return g.toNonIndexed(); };
const flat = (g) => { g.computeVertexNormals(); return g; };

const LANDMARK = {
  slab: ({ h, w = 50 }) => [taper(w, w * 0.94, 0, h * 0.86), taper(w * 0.86, w * 0.7, h * 0.86, h)],
  spire: ({ h, w = 58 }) => [taper(w, w, 0, h * 0.1), taper(w, w * 0.42, h * 0.1, h * 0.78), taper(5, 1, h * 0.78, h)],
  stepped: ({ h, w = 58 }) => [taper(w * 1.5, w * 1.5, 0, h * 0.18), taper(w, w * 0.95, h * 0.18, h * 0.68), taper(w * 0.7, w * 0.6, h * 0.68, h * 0.8), taper(w * 0.3, w * 0.2, h * 0.8, h * 0.87), taper(4, 1, h * 0.87, h)],
  pagoda: ({ h }) => [taper(66, 50, 0, h * 0.24), ...Array.from({ length: 8 }, (_, i) => taper(44, 55, h * (0.24 + i * 0.066), h * (0.24 + (i + 1) * 0.066 - 0.004))), taper(28, 24, h * 0.768, h * 0.86), taper(9, 2, h * 0.86, h)],
  lattice: ({ h }) => [taper(h * 0.15, h * 0.055, 0, h * 0.35), taper(h * 0.055, h * 0.03, h * 0.35, h * 0.72), taper(h * 0.055, h * 0.055, h * 0.55, h * 0.58, 8), taper(h * 0.045, h * 0.045, h * 0.7, h * 0.73, 8), taper(h * 0.012, h * 0.005, h * 0.73, h)],
  burj: ({ h, w = 74 }) => [...[1, 0.86, 0.72, 0.58, 0.44, 0.3, 0.18].map((k, i) => taper(w * k, w * k * 0.97, h * [0, 0.16, 0.3, 0.42, 0.53, 0.63, 0.71][i], h * [0.16, 0.3, 0.42, 0.53, 0.63, 0.71, 0.8][i], 6)), taper(7, 1, h * 0.8, h)],
};

export class CityScape {
  /** @param {{ region, imagery, airports }} world airports 為航線兩端的機場資料 */
  constructor({ region, imagery, airports }) {
    this.region = region; this.imagery = imagery; this.airports = airports;
    this.frame = RouteFrame.from(region.frame);
    this.group = new THREE.Group(); this.group.name = 'city';
    this.uniforms = { uNight: { value: 0 } };
    this.material = facadeMaterial(this.uniforms);
    this.cells = new Map();
    this.density = 1;
    this._skylines();
  }

  /** 街道方位（度，真北）換算成世界座標的轉角 */
  _turn(p, street) { return -((street - this.frame.convergence(p.x, p.z)) * Math.PI) / 180; }

  _instances(list, origin) {
    const mesh = new THREE.InstancedMesh(box, this.material, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    list.forEach((b, i) => { m.compose(p.set(b.x - origin.x, b.y, b.z - origin.z), q.setFromAxisAngle(up, b.turn), s.set(b.w, b.h, b.d)); mesh.setMatrixAt(i, m); mesh.setColorAt(i, c.setRGB(...b.tint)); });
    mesh.userData.origin = origin;
    return mesh;
  }

  _skylines() {
    this.far = [];
    this.airports.forEach((a, n) => {
      for (const [k, sky] of a.skyline.entries()) {
        const o = this.frame.toWorld(sky.lat, sky.lon), turn = this._turn(o, sky.street), rnd = random(hash(n * 97 + k, sky.n) || 1), list = [], ca = Math.cos(turn), sa = Math.sin(turn), pitch = Math.max(70, (sky.r * 1.6) / Math.sqrt(sky.n));
        for (let i = 0, tries = 0; i < sky.n && tries < sky.n * 14; tries++) {
          const r = sky.r * Math.sqrt(rnd()) * (0.45 + 0.55 * rnd()), t = rnd() * 6.283;
          const lx = Math.round((Math.cos(t) * r * (sky.squash ?? 1)) / pitch) * pitch + (rnd() - 0.5) * 14, lz = Math.round((Math.sin(t) * r) / pitch) * pitch + (rnd() - 0.5) * 14;
          const x = o.x + lx * ca + lz * sa, z = o.z - lx * sa + lz * ca, y = terrainElevation(x, z);
          if (y < 1 || y < surface.water || list.some((b) => Math.hypot(b.x - x, b.z - z) < 34)) continue;
          const core = 1 - Math.hypot(lx / (sky.squash ?? 1), lz) / (sky.r * 1.15), h = Math.max(38, sky.top * (0.25 + 0.75 * Math.max(0, core)) * (0.45 + 0.55 * rnd())), g = 0.22 + 0.3 * rnd(), warm = rnd() * 0.05;
          list.push({ x, y: y - 3, z, w: 24 + 22 * rnd(), d: 24 + 26 * rnd(), h, turn, tint: [g + warm, g + 0.01, g + 0.03 - warm * 0.6] });
          i++;
        }
        if (list.length) this.far.push(this._instances(list, { x: Math.round(o.x), z: Math.round(o.z) }));
      }
      for (const l of a.landmarks) {
        const p = this.frame.toWorld(l.lat, l.lon), plain = l.kind === 'lattice';
        const mesh = new THREE.Mesh(flat(join(LANDMARK[l.kind](l))), plain ? new THREE.MeshStandardMaterial({ color: new THREE.Color(...l.tint), roughness: 0.6, metalness: 0.2 }) : (this.glass ??= facadeMaterial(this.uniforms, { color: new THREE.Color(0.26, 0.31, 0.36), roughness: 0.35, metalness: 0.25 })));
        mesh.position.y = getSurfaceHeight(p.x, p.z) - 2; mesh.rotation.y = this._turn(p, a.skyline[0]?.street ?? 0);
        mesh.userData.origin = { x: p.x, z: p.z };
        this.far.push(mesh);
      }
    });
    for (const m of this.far) { m.frustumCulled = false; this.group.add(m); }
  }

  _cell(cx, cz) {
    const list = [], rnd = random(hash(cx, cz) || 1), g = {}, px = {}, x0 = cx * CELL, z0 = cz * CELL, mid = this.frame.toGeo(x0 + CELL / 2, z0 + CELL / 2, {}), a = this.airports.reduce((p, q) => (Math.hypot(q.lat - mid.lat, q.lon - mid.lon) < Math.hypot(p.lat - mid.lat, p.lon - mid.lon) ? q : p));
    const turn = this._turn({ x: x0, z: z0 }, a.skyline[0]?.street ?? 0), n = Math.floor(CELL / LOT), dry = a.id === 'DXB';
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = rnd(), v = rnd(), k = rnd(), t = rnd();
      if (i % 5 === 4 || j % 7 === 6) continue;                                    // 街道
      const x = x0 + (i + 0.5 + (u - 0.5) * 0.3) * LOT, z = z0 + (j + 0.5 + (v - 0.5) * 0.3) * LOT;
      this.frame.toGeo(x, z, g);
      const c = this.imagery.at(g.lat, g.lon, px);
      if (!c || !c.land || !c.urban || c.g > c.r + 14 || k > 0.74) continue;
      if (fieldDistance(this.region, x, z) < 230) continue;
      const y = terrainElevation(x, z);
      if (y < 1 || y < surface.water) continue;
      const big = t > 0.93, h = big ? 18 + 34 * u : 5 + 10 * v * v + (c.r + c.g + c.b > 330 ? 4 : 0), s = 0.2 + 0.2 * t;
      // 顏色取自當地衛星影像再混入牆面色，遠看才會融入市區
      const lin = (q) => (q / 255) ** 2.2 * 1.25, mix = (q, w) => lin(q) * 0.6 + w * 0.4;
      list.push({ x, y: y - 2.5, z, w: big ? 28 + 16 * v : 14 + 24 * u, d: big ? 24 + 16 * u : 13 + 24 * v, h: h + 2.5, turn, tint: dry ? [mix(c.r, s * 1.12), mix(c.g, s), mix(c.b, s * 0.82)] : t < 0.25 ? [mix(c.r, s * 1.05), mix(c.g, s * 0.8), mix(c.b, s * 0.68)] : [mix(c.r, s), mix(c.g, s * 0.98), mix(c.b, s * 0.94)] });
    }
    if (!list.length) return null;
    const m = this._instances(list, { x: x0, z: z0 });
    m.computeBoundingSphere(); m.boundingSphere.radius += 40;
    this.group.add(m);
    return m;
  }

  update(eye, origin, elevation) {
    this.uniforms.uNight.value = elevation < 12 ? 0.9 : 0;
    const place = (m) => { m.position.x = m.userData.origin.x - origin.x; m.position.z = m.userData.origin.z - origin.z; };
    for (const m of this.far) { m.visible = Math.hypot(m.userData.origin.x - eye.x, m.userData.origin.z - eye.z) < 110000; if (m.visible) place(m); }
    const reach = eye.y < 5500 ? REACH * this.density : 0, cx = Math.floor(eye.x / CELL), cz = Math.floor(eye.z / CELL), R = Math.ceil(REACH / CELL);
    let budget = 3;                                                                // 每幀最多生成三格，避免卡頓
    const wanted = [];
    for (const [, m] of this.cells) if (m) m.visible = false;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const d = Math.hypot((cx + i + 0.5) * CELL - eye.x, (cz + j + 0.5) * CELL - eye.z);
      if (d < reach) wanted.push([d, cx + i, cz + j]);
    }
    wanted.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of wanted) {
      const key = `${i},${j}`;
      if (!this.cells.has(key)) { if (budget-- <= 0) continue; this.cells.set(key, this._cell(i, j)); }
      const m = this.cells.get(key);
      if (m) { m.visible = true; place(m); }
    }
    if (this.cells.size > 260) for (const [k, m] of this.cells) { if (this.cells.size <= 200) break; if (!m || !m.visible) { if (m) { this.group.remove(m); m.dispose(); } this.cells.delete(k); } }
  }

  /** 起始時一次生成周圍街區 */
  prewarm(eye, origin, elevation) { for (let i = 0; i < 40; i++) this.update(eye, origin, elevation); }

  dispose() {
    this.group.removeFromParent();
    for (const m of [...this.far, ...this.cells.values()]) if (m) { if (m.isInstancedMesh) m.dispose(); else m.geometry.dispose(); }
    this.material.dispose(); this.glass?.dispose();
  }
}
