/**
 * RefuelRenderer.js — 空中加油的畫面：KC-46A、硬管、軟管與浮錨、導引燈，以及受油機上的受油管與受油口
 *
 * 只讀取 RefuelSystem 的狀態。加油機在第一次呼叫時才建立；受油管與受油口掛在機體底下。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildKC46 } from '../render/airframes/kc46.js';
import { BOOM_POINT, TANKER, refuelOf } from '../config/RefuelConfigs.js';

const RAD = Math.PI / 180, SEG = 28, RING = 8, lit = (hex, k) => new THREE.Color(hex).multiplyScalar(k);
const DARK = lit(0x101214, 1), GREEN = lit(0x24ff6a, 3), AMBER = lit(0xffa51e, 3), RED = lit(0xff2a18, 3);
const tubeZ = (r0, r1, z0, z1, n = 16) => new THREE.CylinderGeometry(r1, r0, z1 - z0, n).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
const metal = (color, roughness = 0.45, metalness = 0.5) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

export class RefuelRenderer {
  constructor(scene) { this.scene = scene; this.group = null; this.gear = null; this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3(); this._p = new THREE.Vector3(); this._t = new THREE.Vector3(); this._n = new THREE.Vector3(); this._u = new THREE.Vector3(); }

  /* ───────── 加油機 ───────── */

  _build() {
    const g = (this.group = new THREE.Group()); g.name = 'tanker'; g.rotation.order = 'YXZ';
    this.body = buildKC46(); g.add(this.body);
    const cast = (m, to) => { m.castShadow = m.receiveShadow = true; to.add(m); return m; }, paint = metal(0x7d868c, 0.55, 0.1), steel = metal(0xb9bec2, 0.3, 0.85), black = metal(0x17191b, 0.8, 0.1);
    // 硬管：外管、伸縮內管、噴嘴，中段有 V 形操縱面
    const boom = (this.boom = new THREE.Group()); boom.rotation.order = 'YXZ'; boom.position.set(...TANKER.boom.pivot); g.add(boom);
    cast(new THREE.Mesh(mergeGeometries([new THREE.SphereGeometry(0.42, 18, 12), tubeZ(0.3, 0.3, 0, 8.2), tubeZ(0.3, 0.2, 8.2, 10.9)].map((q) => q.toNonIndexed())), paint), boom);
    for (const s of [1, -1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.07, 0.95).translate(1.35, 0, 0), paint); w.position.set(0, 0.12, 8.4); w.rotation.z = s > 0 ? 0.62 : Math.PI - 0.62; cast(w, boom); }
    this.inner = new THREE.Group(); boom.add(this.inner);
    cast(new THREE.Mesh(tubeZ(0.105, 0.105, -7, -0.35), steel), this.inner);
    cast(new THREE.Mesh(mergeGeometries([tubeZ(0.14, 0.14, -0.55, -0.12), tubeZ(0.14, 0.08, -0.12, 0)].map((q) => q.toNonIndexed())), black), this.inner);
    // 機腹導引燈：左排上下、右排前後；中央綠、兩端紅
    this.lamps = [-0.75, 0.75].map((x) => Array.from({ length: 7 }, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.9), new THREE.MeshBasicMaterial({ color: DARK.clone() })); m.position.set(x, -2.98, -4.6 + i * 1.2); g.add(m); return m; }));
    // 軟管（每幀更新頂點）與浮錨；另一側的莢艙不放出
    const geo = new THREE.BufferGeometry(), idx = [];
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * RING * 3), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((SEG + 1) * RING * 3), 3));
    for (let i = 0; i < SEG; i++) for (let j = 0; j < RING; j++) { const a = i * RING + j, b = i * RING + ((j + 1) % RING), c = a + RING, d = b + RING; idx.push(a, c, b, b, c, d); }
    geo.setIndex(idx); this.hose = cast(new THREE.Mesh(geo, metal(0x1b1c1e, 0.75, 0.05)), g); this.hose.frustumCulled = false;
    this.drogue = new THREE.Group(); g.add(this.drogue);
    const ribs = Array.from({ length: 24 }, (_, i) => new THREE.CylinderGeometry(0.012, 0.012, 0.62, 5).translate(0, 0.31, 0).rotateX(Math.PI / 2 - 0.42).translate(0, 0.09, -0.32).rotateZ((i / 24) * Math.PI * 2));
    cast(new THREE.Mesh(mergeGeometries([tubeZ(0.07, 0.12, -0.75, -0.55, 14), tubeZ(0.12, 0.12, -0.55, -0.28, 14), ...ribs].map((q) => q.toNonIndexed())), steel), this.drogue);
    const cloth = metal(0xc9c4b4, 0.9, 0); cloth.side = THREE.DoubleSide;
    cast(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.31, 0.2, 28, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.17), cloth), this.drogue);
    this.podLight = [-0.24, 0.24].map((x) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshBasicMaterial({ color: RED.clone() })); m.position.set(TANKER.hose.exit[0] + x, TANKER.hose.exit[1] + 0.22, TANKER.hose.exit[2] + 0.02); g.add(m); return m; });
    this.scene.add(g);
  }

  /** 軟管曲線：由莢艙水平拉出，再垂向浮錨 */
  _drawHose(end) {
    const a = this._a.set(...TANKER.hose.exit), b = this._b.set(...end).add(this._t.set(0, 0, -0.7)), c = this._c.lerpVectors(a, b, 0.5), P = this.hose.geometry.attributes.position, N = this.hose.geometry.attributes.normal;
    c.y -= 0.5 + 0.02 * Math.abs(b.z - a.z);                                         // 中段略微下垂
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, q = 1 - t, p = this._p.set(0, 0, 0).addScaledVector(a, q * q).addScaledVector(c, 2 * q * t).addScaledVector(b, t * t);
      const d = this._t.set(0, 0, 0).addScaledVector(a, -2 * q).addScaledVector(c, 2 * q - 2 * t).addScaledVector(b, 2 * t).normalize(), u = this._u.set(0, 1, 0).addScaledVector(d, -d.y).normalize(), n = this._n.crossVectors(d, u);
      for (let j = 0; j < RING; j++) { const w = (j / RING) * Math.PI * 2, co = Math.cos(w), s = Math.sin(w), k = i * RING + j, x = n.x * co + u.x * s, y = n.y * co + u.y * s, z = n.z * co + u.z * s; N.setXYZ(k, x, y, z); P.setXYZ(k, p.x + x * 0.05, p.y + y * 0.05, p.z + z * 0.05); }
    }
    P.needsUpdate = N.needsUpdate = true;
  }

  /* ───────── 受油機 ───────── */

  attach(aircraft, config) {
    this.detach();
    const s = refuelOf(config); if (!s) return;
    const g = (this.gear = new THREE.Group()); g.name = 'refuel-gear'; this.spec = s;
    if (s.type === 'probe') {
      if (s.fixed) return;                                                            // 陣風的固定式受油管已在機體外形內
      const a = new THREE.Vector3(...s.base), b = new THREE.Vector3(...s.at), d = b.clone().sub(a);
      this.slide = d;
      // 後段斜向伸出，前段轉為平行機身
      const elbow = a.clone().addScaledVector(d, 0.45).add(new THREE.Vector3((b.x - a.x) * 0.45, (b.y - a.y) * 0.45, 0)), path = new THREE.CatmullRomCurve3([a, elbow, b.clone().add(new THREE.Vector3(0, 0, 0.45)), b.clone().add(new THREE.Vector3(0, 0, 0.12))], false, 'catmullrom', 0.3);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 18, 0.045, 10), metal(0xa9afb3, 0.4, 0.4)));
      g.add(new THREE.Mesh(mergeGeometries([tubeZ(0.02, 0.05, 0, 0.07, 12), tubeZ(0.05, 0.05, 0.07, 0.2, 12)].map((k) => k.toNonIndexed())).translate(b.x, b.y, b.z), metal(0x2c3033, 0.5, 0.7)));
    } else {
      // 受油口：深色凹槽、白色導引線；貼齊機背的坡度
      aircraft.updateMatrixWorld(true);
      const inv = aircraft.matrixWorld.clone().invert(), ray = new THREE.Raycaster(), from = new THREE.Vector3(s.at[0] + 1e-3, 40, s.at[2]).applyMatrix4(aircraft.matrixWorld), down = new THREE.Vector3(0, -1, 0).transformDirection(aircraft.matrixWorld);
      ray.set(from, down);
      const hit = ray.intersectObject(aircraft, true).find((h) => h.object.visible), up = hit ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(inv) : new THREE.Vector3(0, 1, 0), at = hit ? hit.point.applyMatrix4(inv) : new THREE.Vector3(...s.at);
      if (up.y < 0) up.negate();
      const big = config.category === 'airliner' ? 1.5 : 1, flat = (w, l, x, z, y, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w * big, 0.012, l * big).translate(x * big, y, z * big), m); g.add(o); return o; };
      const white = metal(0xd8dad6, 0.7, 0);
      this.hatch = flat(0.2, 0.62, 0, 0, 0.004, metal(0x0c0d0e, 0.9, 0.1)); for (const x of [-0.2, 0.2]) flat(0.03, 0.9, x, -0.05, 0.002, white);
      this.lamp = flat(0.09, 0.09, 0, 0.12, 0.012, new THREE.MeshBasicMaterial({ color: DARK.clone() }));
      g.position.copy(at); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    }
    aircraft.add(g);
  }
  detach() { this.gear?.removeFromParent(); this.gear?.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); this.gear = this.slide = this.lamp = this.hatch = null; }

  /* ───────── 每幀 ───────── */

  /** 加油機上的觀察位置（場景座標），供「加油機視角」使用 */
  eye(refuel, origin) {
    if (!refuel?.tanker || refuel.phase === 'join' || refuel.phase === 'clear') return null;
    const p = refuel.world(refuel.boom ? [4.2, -2.4, 17] : [-12.6, -1.2, 13]); return { x: p.x - origin.x, y: p.y, z: p.z - origin.z };
  }

  update(refuel, dt, origin) {
    if (this.slide) { const k = refuel.probe; this.gear.visible = k > 0.02; this.gear.position.copy(this.slide).multiplyScalar(k - 1); }
    if (this.lamp) this.lamp.material.color.copy(refuel.connected ? GREEN : refuel.active ? AMBER : DARK);
    const T = refuel.tanker;
    if (!T) { if (this.group) this.group.visible = false; return; }
    if (!this.group) this._build();
    const g = this.group, a = refuel.arm; g.visible = true;
    g.position.set(T.x - origin.x, T.y, T.z - origin.z); g.rotation.set(T.climb / T.speed, -T.heading, -T.roll);
    for (const f of this.body.userData.rig.fans) f.rotation.z += 45 * dt;
    this.boom.rotation.set(a.elevation * RAD, a.azimuth * RAD, 0); this.inner.position.z = a.length;
    const out = !refuel.boom; this.hose.visible = this.drogue.visible = out && refuel.reel > 0.01;
    if (this.hose.visible) { this._drawHose(refuel.drogue); this.drogue.position.set(...refuel.drogue); this.drogue.rotation.set(refuel.swing[1] * 0.25 + 0.06, refuel.swing[0] * 0.25, 0); }
    // 導引燈：亮的位置表示目前偏離的方向，中央綠燈代表位置正確
    const near = refuel.boom && (refuel.phase === 'astern' || refuel.connected), r = near ? refuel.rel : null, v = r ? [(r[1] - BOOM_POINT[1]) / 1.1, -(r[2] - BOOM_POINT[2]) / 1.1] : null;
    this.lamps.forEach((row, k) => { const at = v ? Math.max(0, Math.min(6, Math.round(3 - v[k]))) : -1; row.forEach((m, i) => m.material.color.copy(i !== at ? DARK : i === 3 ? GREEN : i === 0 || i === 6 ? RED : AMBER)); });
    const c = refuel.flowing ? GREEN : refuel.reel >= 1 && !refuel.connected ? AMBER : RED; for (const m of this.podLight) m.material.color.copy(out ? c : DARK);
  }
}
