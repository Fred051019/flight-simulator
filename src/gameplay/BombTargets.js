/**
 * BombTargets.js — 轟炸靶場的地面標靶與落下中的炸彈（只讀取 BombRun 的狀態）
 *
 * 地面圓環依地形高度逐點貼合；標靶被擊中後變黑。位置為絕對世界座標減去浮動原點。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { missileGeometry, missileMaterial, paint } from './missileShapes.js';

const ORANGE = [255, 104, 24], WHITE = [240, 238, 228], DARK = [44, 48, 52], BLUE = [46, 96, 150];
const box = (w, h, d, x, y, z, rgb) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), rgb);

const OBJECTS = {
  circle: () => mergeGeometries([paint(new THREE.ConeGeometry(9, 14, 4).rotateY(Math.PI / 4).translate(0, 7, 0), ORANGE), ...[[14, 14], [-14, 14], [14, -14], [-14, -14]].map(([x, z]) => box(2, 5, 2, x, 0, z, WHITE))]),
  stack: () => mergeGeometries([[-9, 0, ORANGE], [0, 0, BLUE], [9, 0, WHITE], [-4.5, 5.2, WHITE], [4.5, 5.2, ORANGE], [0, 10.4, BLUE]].map(([x, y, c]) => box(7.6, 5, 19, x, y, 0, c))),
  // 靶車：車頭朝 −Z，拖著一塊橘白標示板
  mover: () => mergeGeometries([box(4, 3.4, 4, 0, 1, -7, WHITE), box(4.2, 1.2, 14, 0, 1, 1, DARK), box(4, 5, 11, 0, 2.2, 2, ORANGE), ...[-7, 0, 5].flatMap((z) => [-2, 2].map((x) => box(0.8, 2, 2, x, 0, z, DARK)))]),
};

/** 貼地圓環：[內半徑, 外半徑]，頂點高度取自地形 */
function ringGeometry(site, surface) {
  const N = 48, R = site.radius, list = [], idx = [], col = [];
  for (const [a, b, c] of [[0.93, 1, WHITE], [0.6, 0.72, ORANGE], [0.26, 0.35, WHITE]]) {
    const base = list.length / 3, tone = new THREE.Color().setRGB(...c.map((v) => v / 255), THREE.SRGBColorSpace);
    for (let i = 0; i <= N; i++) for (const r of [a, b]) { const t = (i / N) * 6.28319, x = Math.cos(t) * r * R, z = Math.sin(t) * r * R; list.push(x, surface(site.x + x, site.z + z) - site.y + 1.2, z); tone.toArray(col, col.length); }
    for (let i = 0; i < N; i++) { const q = base + i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}

export class BombTargets {
  /** @param {THREE.Object3D} parent @param {(x:number,z:number)=>number} surface */
  constructor(parent, surface) {
    this.surface = surface; this.group = new THREE.Group(); parent.add(this.group);
    this.shapes = Object.fromEntries(Object.entries(OBJECTS).map(([k, f]) => { const g = f(); g.computeVertexNormals(); return [k, g]; }));
    this.skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }); this.burnt = new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 1 });
    this.paint = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 });
    this.bomb = missileGeometry.bomb(); this.steel = missileMaterial(); this.sites = new Map(); this.bombs = []; this._d = new THREE.Vector3(); this._ahead = new THREE.Vector3(0, 0, -1);
  }

  _add(s) {
    const g = new THREE.Group(), body = new THREE.Mesh(this.shapes[s.kind], this.skin); body.castShadow = true; g.add(body); body.rotation.y = -s.heading;
    if (s.kind !== 'mover') g.add(new THREE.Mesh(ringGeometry(s, this.surface), this.paint));
    this.group.add(g); this.sites.set(s.id, g); return g;
  }

  update(run, origin, eye, light) {
    const live = new Set(), day = Math.max(0.12, Math.min(1, Math.max(light.r, light.g, light.b)));
    this.paint.color.setScalar(day);
    for (const s of run?.sites ?? []) {
      live.add(s.id); const g = this.sites.get(s.id) ?? this._add(s), body = g.children[0];
      g.position.set(s.x - origin.x, s.y, s.z - origin.z);
      body.material = s.hit ? this.burnt : this.skin; body.scale.set(1, s.hit ? 0.35 : 1, 1);
      if (!s.hit) body.scale.multiplyScalar(Math.min(3, Math.max(1, Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z) / 1500)));   // 遠處略為放大，維持看得見
    }
    for (const [id, g] of this.sites) if (!live.has(id)) { g.children[1]?.geometry.dispose(); g.removeFromParent(); this.sites.delete(id); }
    const list = run?.bombs ?? [];
    while (this.bombs.length < list.length) { const m = new THREE.Mesh(this.bomb, this.steel); this.group.add(m); this.bombs.push(m); }
    this.bombs.forEach((m, i) => {
      const b = list[i]; m.visible = !!b; if (!b) return;
      m.position.set(b.x - origin.x, b.y, b.z - origin.z); m.quaternion.setFromUnitVectors(this._ahead, this._d.set(b.vx, b.vy, b.vz).normalize());
      m.scale.setScalar(Math.max(1, Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) / 260));
    });
  }
}
