/**
 * RangeRenderer.js — 靶機、曳光彈、飛彈、煙跡與爆炸的畫面
 *
 * 只讀取 TargetRange 的狀態與事件，不影響計算。位置以絕對世界座標計算，再減去浮動原點。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BombTargets } from './BombTargets.js';
import { FUSE } from './BombRun.js';
import { DRONES } from './TargetRange.js';
import { ImpactEffects, scatter } from './ImpactEffects.js';
import { getSurfaceHeight } from '../world/terrainHeight.js';
import { missileGeometry, missileMaterial } from './missileShapes.js';
import { FX_LAYER, softDepthUniforms } from '../render/shaderPatches.js';
import { PUFF_FRAG, PUFF_VERT } from '../render/GroundWake.js';

const TRACERS = 64, PUFFS = 2200, TRAIL = 8, rand = (a, b) => a + (b - a) * Math.random();

/** 靶機外形：機首朝 −Z，全長約 9 m；高彩度塗裝，遠處也看得到 */
function droneGeometry() {
  const paint = (g, hex) => { const f = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = f.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); f.deleteAttribute('uv'); f.setAttribute('color', new THREE.BufferAttribute(a, 3)); return f; };
  const slab = (pts, t) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }).translate(0, 0, -t / 2);
  const wing = slab([[-4, -1.6], [-4, -0.7], [-0.4, 1.4], [0.4, 1.4], [4, -0.7], [4, -1.6]], 0.14).rotateX(-Math.PI / 2);
  const tail = slab([[-1.9, -4.3], [-1.9, -3.7], [-0.3, -2.7], [0.3, -2.7], [1.9, -3.7], [1.9, -4.3]], 0.12).rotateX(-Math.PI / 2);
  const fin = slab([[2.7, 0.3], [4.4, 0.3], [4.5, 2.1], [3.9, 2.1]], 0.12).rotateY(-Math.PI / 2);
  const g = mergeGeometries([
    paint(new THREE.CylinderGeometry(0.62, 0.62, 5.4, 16).rotateX(Math.PI / 2), 0xff5a14), paint(new THREE.CylinderGeometry(0.64, 0.64, 0.7, 16).rotateX(Math.PI / 2).translate(0, 0, 0.9), 0xf6f3ea),
    paint(new THREE.SphereGeometry(0.62, 16, 10).scale(1, 1, 2.6).translate(0, 0, -2.7), 0xf6f3ea), paint(new THREE.CylinderGeometry(0.62, 0.36, 1.6, 16).rotateX(-Math.PI / 2).translate(0, 0, 3.5), 0x32383c),
    paint(new THREE.CylinderGeometry(0.34, 0.34, 2.6, 12).rotateX(Math.PI / 2).translate(0, -0.85, 0.4), 0x32383c), paint(wing, 0xff5a14), paint(tail, 0xff5a14), paint(fin, 0xf6f3ea),
  ]);
  g.computeVertexNormals();
  return g;
}

export class RangeRenderer {
  /** @param {THREE.Scene} scene @param {THREE.Texture} detail 雜訊貼圖 */
  constructor(scene, detail) {
    this.group = new THREE.Group(); this.group.name = 'target-range'; scene.add(this.group);
    this.droneShape = droneGeometry();
    this.skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: 0xff5a14, emissiveIntensity: 0.12 });
    this.drones = Array.from({ length: 4 }, () => { const m = new THREE.Mesh(this.droneShape, this.skin); m.castShadow = true; m.visible = false; m.rotation.order = 'YXZ'; this.group.add(m); return m; });
    this.shapes = { lrm: missileGeometry.lrm(), srm: missileGeometry.srm() }; this.missileSkin = missileMaterial();
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.2, 1.1) });                 // 亮度大於 1 才會產生光暈
    this.flame = new THREE.ConeGeometry(0.075, 1.6, 10).rotateX(Math.PI / 2).translate(0, 0, 0.8);
    this.flameCore = new THREE.ConeGeometry(0.045, 0.8, 8).rotateX(Math.PI / 2).translate(0, 0, 0.4); this.white = new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 11, 7) });
    this.missiles = [];
    this.tracers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.9, 0.8), fog: false }), TRACERS);
    this.tracers.frustumCulled = false; this.tracers.count = 0; this.group.add(this.tracers);
    this.halo = new THREE.InstancedMesh(this.tracers.geometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.38, 0.06), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), TRACERS);
    this.halo.frustumCulled = false; this.halo.count = 0; this.group.add(this.halo);
    // 槍口火光：白熱的核心，外圍五道向外張開的火舌
    const petal = (a) => new THREE.ConeGeometry(0.13, 1.25, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.6).rotateX(0.55).rotateZ(a), white = new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 9, 5) });
    this.muzzle = new THREE.Mesh(mergeGeometries([new THREE.ConeGeometry(0.26, 2.3, 10).rotateX(-Math.PI / 2).translate(0, 0, -1.15), ...[0, 1, 2, 3, 4].map((i) => petal(i * 1.2566))]), this.glow); this.muzzle.add(new THREE.Mesh(new THREE.ConeGeometry(0.13, 1.3, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.62), white), new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), white));
    this.fx = new ImpactEffects(this.group); this.trails = new Map(); this.wounds = new Map(); this.later = []; this.muzzle.visible = false; this.group.add(this.muzzle);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); this._s = new THREE.Vector3(); this._ahead = new THREE.Vector3(0, 0, -1);
    this.ground = new BombTargets(this.group, getSurfaceHeight); this.columns = [];
    this._puffs(detail);
    // 白色衝擊波：貼地向外擴散的圓環與半球
    const mat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 });
    this.shocks = Array.from({ length: 6 }, () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 72).rotateX(-Math.PI / 2), mat()), new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12, 0, 6.2832, 0, Math.PI / 2), mat())); g.visible = false; g.age = 9; this.group.add(g); return g; });
    this.fuses = [];
  }

  _puffs(detail) {
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0 })); this.head = 0;
    const g = (this.cloud = new THREE.BufferGeometry());
    this.pos = new Float32Array(PUFFS * 3); this.col = new Float32Array(PUFFS * 4); this.size = new Float32Array(PUFFS * 2);
    for (const [name, a, n] of [['position', this.pos, 3], ['aColor', this.col, 4], ['aSize', this.size, 2]]) g.setAttribute(name, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { ...softDepthUniforms, uDetail: { value: detail }, uPixels: { value: 720 } };
    this.smoke = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    this.smoke.frustumCulled = false; this.smoke.layers.set(FX_LAYER); this.smoke.renderOrder = 2; this.smoke.visible = false;
    this.group.add(this.smoke);
  }

  /** 換場景、重新開始時清除殘留的煙與火光 */
  reset() { this.fx.reset(); this.trails.clear(); this.wounds.clear(); this.later = []; this.columns = []; this.fuses = []; for (const s of this.shocks) { s.age = 9; s.visible = false; } for (const q of this.puffs) q.life = 0; this.smoke.visible = false; }

  /** hot：火光強度，隨時間冷卻成煙；late：煙在幾秒內才慢慢顯現，避免蓋住火球 */
  _puff(p, v, { life, size, grow, alpha = 0.6, hot = 0, shade = 0.8, drag = 1.5, lift = 0, late = 0 }) {
    Object.assign(this.puffs[(this.head = (this.head + 1) % PUFFS)], { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, life, max: life, size, grow, alpha, hot, shade, drag, lift, late, rot: Math.random() * 6.28 });
  }

  /** 空中爆炸：白色閃光與衝擊波 → 火球 → 黑煙，並噴出火花與拖煙的碎片。power 為規模，wreck 為碎片數 */
  _burst(e, power = 1, wreck = 0) {
    const w = 0.55, base = { x: e.vx * w, y: e.vy * w, z: e.vz * w }, P = power, S = Math.sqrt(P);
    const out = (s) => { const v = scatter(s); return { x: base.x + v.x, y: base.y + v.y, z: base.z + v.z }; };
    this.fx.shell(e, 46 * P); this.fx.spray(e, base, Math.round(70 * P), 170 * S, { life: 0.9, size: 0.14 });
    if (wreck) this.fx.wreck(e, { x: e.vx * 0.8, y: e.vy * 0.8, z: e.vz * 0.8 }, wreck, 46);
    this._puff(e, base, { life: 0.12, size: 60 * P, grow: 160, alpha: 1, hot: 30 });                                                       // 閃光
    for (let i = 0; i < 3; i++) this._puff(e, base, { life: 0.26, size: 24 * P, grow: 90 * P, alpha: 0.9, hot: 16 });
    for (let i = 0; i < 40 * P; i++) this._puff(e, out(rand(8, 62) * S), { life: rand(0.6, 1.5), size: rand(6, 13) * S, grow: 16 * S, alpha: 0.88, hot: Math.random() < 0.25 ? rand(6, 11) : rand(1.6, 4), shade: 0.13, drag: 2.8 });
    for (let i = 0; i < 26 * P; i++) this._puff(e, out(rand(4, 30) * S), { life: rand(3, 6.5), size: rand(8, 15) * S, grow: 9 * S, alpha: 0.62, shade: rand(0.08, 0.24), drag: 1.7, lift: 2.5, late: rand(0.5, 0.9) });
  }

  /** 砲彈命中：火花、白熱閃點與一小團灰煙 */
  _hit(e) {
    const base = { x: e.vx ?? 0, y: e.vy ?? 0, z: e.vz ?? 0 }, p = { x: e.x + rand(-1.6, 1.6), y: e.y + rand(-0.7, 0.7), z: e.z + rand(-1.6, 1.6) };
    this.fx.spray(p, base, 14, 75, { life: 0.42, size: 0.07 });
    this._puff(p, base, { life: 0.09, size: 5, grow: 26, alpha: 1, hot: 26 });
    for (let i = 0; i < 3; i++) this._puff(p, { x: base.x * 0.7 + rand(-9, 9), y: base.y + rand(-9, 9), z: base.z * 0.7 + rand(-9, 9) }, { life: rand(0.4, 0.9), size: 2.2, grow: 7, alpha: 0.6, hot: 4, shade: 0.24 });
  }

  /** 飛彈點火：閃光、向後噴出的煙團與火花 */
  _launch(m, vel) {
    const b = { x: m.x - m.dir.x * 2, y: m.y - m.dir.y * 2, z: m.z - m.dir.z * 2 };
    this._puff(b, vel, { life: 0.14, size: 5, grow: 34, alpha: 1, hot: 24, drag: 0 });
    for (let i = 0; i < 16; i++) { const k = rand(15, 70); this._puff(b, { x: vel.x * 0.8 - m.dir.x * k + rand(-7, 7), y: vel.y * 0.8 - m.dir.y * k + rand(-7, 7), z: vel.z * 0.8 - m.dir.z * k + rand(-7, 7) }, { life: rand(0.8, 1.8), size: rand(1.4, 2.6), grow: 5, alpha: 0.6, hot: i < 5 ? 2.5 : 0, shade: 0.88, drag: 2.2 }); }
    this.fx.spray(b, { x: vel.x - m.dir.x * 60, y: vel.y - m.dir.y * 60, z: vel.z - m.dir.z * 60 }, 18, 26, { life: 0.35, size: 0.04 });
  }

  /** 炸彈落地的瞬間：揚起煙塵（水面為水柱）與白色衝擊波環；火光在 FUSE 秒後由 _ignite 產生 */
  _impact(e) {
    const s = this.shocks.reduce((a, b) => (b.age > a.age ? b : a)); Object.assign(s, { age: 0, at: { x: e.x, y: e.y + 1.5, z: e.z } });
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * 6.283, v = rand(55, 95);                                                                   // 貼地向外衝的塵環
      this._puff({ x: e.x, y: e.y + 2, z: e.z }, { x: Math.cos(a) * v, y: rand(3, 14), z: Math.sin(a) * v }, { life: rand(1.6, 3), size: rand(7, 12), grow: 13, alpha: 0.5, shade: e.wet ? 0.95 : rand(0.5, 0.66), drag: 1.7 });
    }
    this.fuses.push({ e, left: FUSE });
  }

  _shocks(dt, origin) {
    for (const f of this.fuses) if ((f.left -= dt) <= 0) this._ignite(f.e);
    this.fuses = this.fuses.filter((f) => f.left > 0);
    for (const s of this.shocks) {
      s.age += dt; s.visible = s.age < 1.1; if (!s.visible) continue;
      const k = s.age / 1.1, r = 12 + 340 * (1 - (1 - k) ** 1.6), fade = (1 - k) ** 1.7;                              // 先快後慢
      s.position.set(s.at.x - origin.x, s.at.y, s.at.z - origin.z); s.scale.set(r, r * 0.55, r);
      s.children[0].material.opacity = 0.6 * fade; s.children[1].material.opacity = 0.06 * fade;
    }
  }

  /** 引信延遲結束：火光、黑煙；落在水面時只有白色水柱。命中的靶會持續冒煙 */
  _ignite(e) {
    const up = (s, w) => { const a = Math.random() * 6.283, r = Math.random() * s; return { x: Math.cos(a) * r, y: rand(0.25, 1) * w, z: Math.sin(a) * r }; };
    if (!e.wet) {
      for (let i = 0; i < 3; i++) this._puff({ x: e.x, y: e.y + 12, z: e.z }, { x: 0, y: 0, z: 0 }, { life: 0.3, size: 60, grow: 220, alpha: 0.9, hot: 16 });
      for (let i = 0; i < 40; i++) this._puff({ x: e.x, y: e.y + 5, z: e.z }, up(70, 90), { life: rand(1, 2.2), size: rand(14, 26), grow: 26, alpha: 0.85, hot: rand(4, 9), shade: 0.2, drag: 2 });
    }
    for (let i = 0; i < 46; i++) this._puff({ x: e.x, y: e.y + 4, z: e.z }, up(e.wet ? 22 : 60, e.wet ? 95 : 55), { life: rand(4, 8), size: rand(14, 28), grow: 13, alpha: 0.5, shade: e.wet ? 0.95 : rand(0.06, 0.2), drag: 1.3, lift: e.wet ? -9 : 3 });
    if (e.result === 'direct' || e.result === 'hit') this.columns.push({ x: e.x, y: e.y, z: e.z, left: 25, wait: 0 });
  }

  _columns(dt) {
    for (const c of this.columns) { c.left -= dt; if ((c.wait -= dt) > 0) continue; c.wait = 0.16; this._puff({ x: c.x, y: c.y + 6, z: c.z }, { x: rand(1, 5), y: rand(12, 18), z: rand(-2, 2) }, { life: rand(5, 7), size: 12, grow: 7, alpha: 0.55, hot: 1.5, shade: 0.12, drag: 0.4, lift: 2 }); }
    this.columns = this.columns.filter((c) => c.left > 0);
  }

  events(list) {
    for (const e of list) {
      if (e.type === 'blast') { this._impact(e); continue; }
      if (e.type === 'kill') {
        const big = e.by === 'missile'; this._burst(e, big ? 1.25 : 0.95, big ? 12 : 8);
        for (const t of [0.16, 0.38]) this.later.push({ left: t, e: { x: e.x + e.vx * t * 0.7 + rand(-6, 6), y: e.y + rand(-5, 5), z: e.z + e.vz * t * 0.7 + rand(-6, 6), vx: e.vx, vy: e.vy, vz: e.vz }, power: rand(0.3, 0.5) });   // 油箱殉爆
      } else if (e.type === 'impact') this._burst(e, 0.9);
      else if (e.type === 'lost' && !e.free) this._burst(e, 0.4);
      else if (e.type === 'hit') this._hit(e);
    }
  }

  _look(dir) { return this._q.setFromUnitVectors(this._ahead, dir); }

  update(range, dt, origin, eye, light, pixels) {
    const at = (o, p) => o.position.set(p.x - origin.x, p.y, p.z - origin.z), live = range.active;
    this.skin.emissiveIntensity = 0.05 + 0.25 * Math.max(light.r, light.g, light.b);
    this.drones.forEach((m, i) => {
      const d = live ? range.drones[i] : null; m.visible = !!d; if (!d) return;
      at(m, d); m.rotation.set(Math.atan2(d.vy, d.speed), -d.heading, -d.bank);
      // 遠處略為放大，維持看得見的大小
      m.scale.setScalar(Math.max(1.4, Math.hypot(d.x - eye.x, d.y - eye.y, d.z - eye.z) / 850));
    });

    // 受損的靶機拖著黑煙，越嚴重越濃
    if (dt > 0 && live) for (const d of range.drones) {
      const hurt = 1 - d.hp / DRONES[d.kind].hp; if (hurt <= 0) continue;
      const wait = (this.wounds.get(d.id) ?? 0) - dt; this.wounds.set(d.id, wait > 0 ? wait : 0.035); if (wait > 0) continue;
      this._puff({ x: d.x - d.vx * 0.02, y: d.y, z: d.z - d.vz * 0.02 }, { x: d.vx * 0.3 + rand(-2, 2), y: rand(-1, 2), z: d.vz * 0.3 + rand(-2, 2) }, { life: 1 + 1.6 * hurt, size: 2.2, grow: 4.5, alpha: 0.25 + 0.4 * hurt, hot: hurt > 0.55 ? 5 : 0, shade: 0.14 });
    }

    let n = 0;
    for (const b of range.bullets) {
      if (n >= TRACERS) break;
      const far = Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z), r = Math.max(0.045, far * 0.00075);
      this._d.set(b.vx - range.vel.x, b.vy - range.vel.y, b.vz - range.vel.z).normalize();
      this.halo.setMatrixAt(n, this._m.compose(this._v.set(b.x - origin.x, b.y, b.z - origin.z), this._look(this._d), this._s.set(r * 2.6, r * 2.6, 24)));
      this.tracers.setMatrixAt(n++, this._m.compose(this._v.set(b.x - origin.x, b.y, b.z - origin.z), this._look(this._d), this._s.set(r, r, 13)));
    }
    this.halo.count = n; this.halo.visible = n > 0; this.halo.instanceMatrix.needsUpdate = true;
    this.tracers.count = n; this.tracers.visible = n > 0; this.tracers.instanceMatrix.needsUpdate = true;
    this.muzzle.visible = range.firing && !!range.muzzle && Math.random() < 0.8;
    if (this.muzzle.visible) { at(this.muzzle, range.muzzle); this.muzzle.quaternion.copy(this._look(this._d.set(range.nose.x, range.nose.y, range.nose.z))); this.muzzle.rotateZ(rand(0, 6.28)); this.muzzle.scale.set(rand(0.6, 0.9), rand(0.6, 0.9), rand(0.5, 1.1)); }
    if (range.firing && dt > 0 && range.muzzle && Math.random() < dt * 40) this._puff(range.muzzle, { x: range.vel.x * 0.72 + rand(-3, 3), y: range.vel.y * 0.72 + rand(-3, 3), z: range.vel.z * 0.72 + rand(-3, 3) }, { life: rand(0.25, 0.5), size: 0.5, grow: 4, alpha: 0.32, hot: 1.5, shade: 0.7 });   // 砲口煙向後飄

    while (this.missiles.length < range.missiles.length) { const g = new THREE.Group(); g.add(new THREE.Mesh(this.shapes.lrm, this.missileSkin), new THREE.Mesh(this.flame, this.glow)); g.children[1].add(new THREE.Mesh(this.flameCore, this.white)); this.group.add(g); this.missiles.push(g); }
    this.missiles.forEach((g, i) => {
      const m = range.missiles[i]; g.visible = !!m; if (!m) return;
      g.children[0].geometry = this.shapes[m.kind]; g.children[1].position.z = this.shapes[m.kind].userData.tail;
      at(g, m); g.quaternion.copy(this._look(this._d.set(m.dir.x, m.dir.y, m.dir.z)));
      g.scale.setScalar(Math.max(1, Math.hypot(m.x - eye.x, m.y - eye.y, m.z - eye.z) / 420)); g.children[1].scale.z = rand(0.8, 1.3); g.children[1].visible = m.burning;
      if (dt <= 0 || !m.burning) return;
      if (!this.trails.has(m.id)) { this.trails.set(m.id, 0); this._launch(m, range.vel); }
      const step = m.speed * dt, left = this.trails.get(m.id) + step, k = Math.floor(left / TRAIL); this.trails.set(m.id, left - k * TRAIL);
      this._puff({ x: m.x - m.dir.x * 2.4, y: m.y - m.dir.y * 2.4, z: m.z - m.dir.z * 2.4 }, { x: m.dir.x * m.speed, y: m.dir.y * m.speed, z: m.dir.z * m.speed }, { life: 0.05, size: rand(2.4, 3.4), grow: 0, alpha: 0.7, hot: 9, drag: 0 });   // 尾焰光暈                                                       // 沿路徑等距留下煙
      for (let j = 0; j < k; j++) { const s = 4 + left - (k - j) * TRAIL; this._puff({ x: m.x - m.dir.x * s, y: m.y - m.dir.y * s, z: m.z - m.dir.z * s }, { x: rand(-1, 1), y: rand(-1, 1), z: rand(-1, 1) }, { life: rand(3.2, 5), size: rand(1.7, 2.3), grow: 1.5, alpha: 0.55, hot: this.head % 5 ? 0 : 0.5, shade: rand(0.82, 0.97), drag: 0.8 }); }
    });
    if (dt > 0) for (const q of range.decoys.items) {                                                                // 熱焰彈為亮點加白煙，干擾絲為閃爍的銀色薄霧
      if (q.kind === 'flare') this._puff(q, { x: q.vx * 0.2, y: q.vy * 0.2, z: q.vz * 0.2 }, { life: rand(0.8, 1.5), size: 3.2, grow: 4, alpha: 0.6, hot: 22 * Math.min(1, q.life), shade: 0.9 });
      else if (Math.random() < 0.5) this._puff({ x: q.x + rand(-9, 9), y: q.y + rand(-6, 6), z: q.z + rand(-9, 9) }, { x: 0, y: -1, z: 0 }, { life: 0.35, size: 1.6, grow: 2, alpha: 0.5, hot: 1.2, shade: 1 });
    }
    for (const q of this.later) if ((q.left -= dt) <= 0) this._burst(q.e, q.power);
    this.later = this.later.filter((q) => q.left > 0);
    this.fx.update(dt, origin, eye, (q) => this._puff(q, { x: q.vx * 0.2, y: q.vy * 0.2, z: q.vz * 0.2 }, { life: rand(0.8, 1.7), size: 1.5 * q.size ** 0.5, grow: 3, alpha: 0.5, hot: q.life > 2.4 ? 5 : 0, shade: 0.12 }));
    if (this.trails.size > 40) for (const id of this.trails.keys()) if (!range.missiles.some((m) => m.id === id)) this.trails.delete(id);
    if (this.wounds.size > 40) this.wounds.clear();
    this.ground.update(range.bombing, origin, eye, light); this._shocks(dt, origin); if (dt > 0) this._columns(dt);
    this._smoke(dt, eye, light, pixels);
  }

  _smoke(dt, eye, light, pixels) {
    let n = 0;
    for (const q of this.puffs) {
      if (q.life <= 0 || (q.life -= dt) <= 0) continue;
      const damp = Math.exp(-dt * q.drag); q.vx *= damp; q.vz *= damp; q.vy = q.vy * damp + q.lift * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const age = 1 - q.life / q.max, o = n * 3, c = n * 4, fire = q.hot * Math.max(0, 1 - age * 1.9) ** 2;
      this.pos[o] = q.x - eye.x; this.pos[o + 1] = q.y - eye.y; this.pos[o + 2] = q.z - eye.z;
      this.col[c] = q.shade * light.r + fire; this.col[c + 1] = q.shade * light.g + fire * 0.45; this.col[c + 2] = q.shade * light.b + fire * 0.12;
      this.col[c + 3] = q.alpha * Math.min(1, age * 20 + 0.4) * (1 - age) ** 1.2 * (q.late ? Math.min(1, (q.max - q.life) / q.late) ** 2 : 1);
      this.size[n * 2] = q.size + q.grow * Math.sqrt(age) * q.max; this.size[n * 2 + 1] = q.rot + age * 0.6;
      n++;
    }
    this.smoke.visible = n > 0; this.uniforms.uPixels.value = pixels; this.cloud.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize']) this.cloud.attributes[a].needsUpdate = true;
  }
}
