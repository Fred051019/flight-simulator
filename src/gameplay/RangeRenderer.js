/**
 * RangeRenderer.js — 靶機、曳光彈、飛彈、煙跡與爆炸的畫面
 *
 * 只讀取 TargetRange 的狀態與事件，不影響計算。位置以絕對世界座標計算，再減去浮動原點。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BombTargets } from './BombTargets.js';
import { getSurfaceHeight } from '../world/terrainHeight.js';
import { missileGeometry, missileMaterial } from './missileShapes.js';
import { FX_LAYER, softDepthUniforms } from '../render/shaderPatches.js';
import { PUFF_FRAG, PUFF_VERT } from '../render/GroundWake.js';

const TRACERS = 64, PUFFS = 900, rand = (a, b) => a + (b - a) * Math.random();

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
    this.missiles = [];
    this.tracers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.9, 0.8), fog: false }), TRACERS);
    this.tracers.frustumCulled = false; this.tracers.count = 0; this.group.add(this.tracers);
    this.muzzle = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.7, 9).rotateX(-Math.PI / 2).translate(0, 0, -0.85), this.glow); this.muzzle.visible = false; this.group.add(this.muzzle);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); this._s = new THREE.Vector3(); this._ahead = new THREE.Vector3(0, 0, -1);
    this.ground = new BombTargets(this.group, getSurfaceHeight); this.columns = [];
    this._puffs(detail);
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
  reset() { this.columns = []; for (const q of this.puffs) q.life = 0; this.smoke.visible = false; }

  /** hot：火光強度，隨時間冷卻成煙 */
  _puff(p, v, { life, size, grow, alpha = 0.6, hot = 0, shade = 0.8, drag = 1.5, lift = 0 }) {
    Object.assign(this.puffs[(this.head = (this.head + 1) % PUFFS)], { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, life, max: life, size, grow, alpha, hot, shade, drag, lift, rot: Math.random() * 6.28 });
  }

  _burst(e) {
    const base = { x: e.vx * 0.55, y: e.vy * 0.55, z: e.vz * 0.55 };
    const out = (s) => { const a = Math.random() * 6.283, c = rand(-1, 1), r = Math.sqrt(1 - c * c) * s; return { x: base.x + Math.cos(a) * r, y: base.y + c * s, z: base.z + Math.sin(a) * r }; };
    for (let i = 0; i < 3; i++) this._puff(e, base, { life: 0.22, size: 26, grow: 90, alpha: 0.9, hot: 14 });                            // 閃光
    for (let i = 0; i < 34; i++) this._puff(e, out(rand(8, 55)), { life: rand(0.7, 1.5), size: rand(6, 13), grow: 15, alpha: 0.85, hot: rand(4, 9), shade: 0.22, drag: 2.6 });
    for (let i = 0; i < 26; i++) this._puff(e, out(rand(4, 30)), { life: rand(2.5, 5.5), size: rand(8, 15), grow: 11, alpha: 0.5, shade: rand(0.14, 0.3), drag: 1.6, lift: 3 });
    for (let i = 0; i < 12; i++) {                                                                                                      // 帶火的碎片
      const v = out(rand(50, 120)); for (let k = 0; k < 5; k++) this._puff({ x: e.x + v.x * k * 0.012, y: e.y + v.y * k * 0.012, z: e.z + v.z * k * 0.012 }, v, { life: rand(0.8, 1.7) - k * 0.1, size: 2.4 - k * 0.3, grow: 1.5, alpha: 0.7, hot: 6, shade: 0.2, drag: 0.7, lift: -26 });
    }
  }

  /** 炸彈落地：比空中爆炸大，揚起塵土；落在水面時為白色水柱。命中的靶會冒煙 */
  _blast(e) {
    const up = (s, w) => { const a = Math.random() * 6.283, r = Math.random() * s; return { x: Math.cos(a) * r, y: rand(0.25, 1) * w, z: Math.sin(a) * r }; };
    if (!e.wet) {
      for (let i = 0; i < 3; i++) this._puff({ x: e.x, y: e.y + 12, z: e.z }, { x: 0, y: 0, z: 0 }, { life: 0.3, size: 60, grow: 220, alpha: 0.9, hot: 16 });
      for (let i = 0; i < 40; i++) this._puff({ x: e.x, y: e.y + 5, z: e.z }, up(70, 90), { life: rand(1, 2.2), size: rand(14, 26), grow: 26, alpha: 0.85, hot: rand(4, 9), shade: 0.2, drag: 2 });
    }
    for (let i = 0; i < 46; i++) this._puff({ x: e.x, y: e.y + 4, z: e.z }, up(e.wet ? 22 : 60, e.wet ? 95 : 55), { life: rand(4, 8), size: rand(14, 28), grow: 13, alpha: 0.5, shade: e.wet ? 0.95 : rand(0.2, 0.42), drag: 1.3, lift: e.wet ? -9 : 3 });
    if (e.result === 'direct' || e.result === 'hit') this.columns.push({ x: e.x, y: e.y, z: e.z, left: 25, wait: 0 });
  }

  _columns(dt) {
    for (const c of this.columns) { c.left -= dt; if ((c.wait -= dt) > 0) continue; c.wait = 0.16; this._puff({ x: c.x, y: c.y + 6, z: c.z }, { x: rand(1, 5), y: rand(12, 18), z: rand(-2, 2) }, { life: rand(5, 7), size: 12, grow: 7, alpha: 0.55, hot: 1.5, shade: 0.12, drag: 0.4, lift: 2 }); }
    this.columns = this.columns.filter((c) => c.left > 0);
  }

  events(list) {
    for (const e of list) {
      if (e.type === 'blast') { this._blast(e); continue; }
      if (e.type === 'kill' || e.type === 'impact') this._burst(e);
      else if (e.type === 'hit') for (let i = 0; i < 3; i++) this._puff(e, { x: rand(-20, 20), y: rand(-20, 20), z: rand(-20, 20) }, { life: 0.3, size: 3, grow: 9, alpha: 0.8, hot: 8, shade: 0.3 });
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

    let n = 0;
    for (const b of range.bullets) {
      if (n >= TRACERS) break;
      const far = Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z), r = Math.max(0.045, far * 0.00075);
      this._d.set(b.vx - range.vel.x, b.vy - range.vel.y, b.vz - range.vel.z).normalize();
      this.tracers.setMatrixAt(n++, this._m.compose(this._v.set(b.x - origin.x, b.y, b.z - origin.z), this._look(this._d), this._s.set(r, r, 13)));
    }
    this.tracers.count = n; this.tracers.visible = n > 0; this.tracers.instanceMatrix.needsUpdate = true;
    this.muzzle.visible = range.firing && !!range.muzzle && Math.random() < 0.7;
    if (this.muzzle.visible) { at(this.muzzle, range.muzzle); this.muzzle.quaternion.copy(this._look(this._d.set(range.nose.x, range.nose.y, range.nose.z))); this.muzzle.scale.setScalar(rand(0.7, 1.3)); }

    while (this.missiles.length < range.missiles.length) { const g = new THREE.Group(); g.add(new THREE.Mesh(this.shapes.lrm, this.missileSkin), new THREE.Mesh(this.flame, this.glow)); this.group.add(g); this.missiles.push(g); }
    this.missiles.forEach((g, i) => {
      const m = range.missiles[i]; g.visible = !!m; if (!m) return;
      g.children[0].geometry = this.shapes[m.kind]; g.children[1].position.z = this.shapes[m.kind].userData.tail;
      at(g, m); g.quaternion.copy(this._look(this._d.set(m.dir.x, m.dir.y, m.dir.z)));
      g.scale.setScalar(Math.max(1, Math.hypot(m.x - eye.x, m.y - eye.y, m.z - eye.z) / 420)); g.children[1].scale.z = rand(0.8, 1.3);
      if (dt <= 0) return;
      const step = m.speed * dt, k = Math.min(8, Math.max(1, Math.round(step / 5)));                                                       // 沿路徑等距留下煙
      for (let j = 0; j < k; j++) { const s = 3 + (step * j) / k; this._puff({ x: m.x - m.dir.x * s, y: m.y - m.dir.y * s, z: m.z - m.dir.z * s }, { x: rand(-1, 1), y: rand(-1, 1), z: rand(-1, 1) }, { life: rand(1.6, 2.4), size: 1.6, grow: 2.6, alpha: 0.5, hot: j ? 0 : 2, shade: 0.85 }); }
    });
    this.ground.update(range.bombing, origin, eye, light); if (dt > 0) this._columns(dt);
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
      this.col[c + 3] = q.alpha * Math.min(1, age * 20 + 0.4) * (1 - age) ** 1.2;
      this.size[n * 2] = q.size + q.grow * Math.sqrt(age) * q.max; this.size[n * 2 + 1] = q.rot + age * 0.6;
      n++;
    }
    this.smoke.visible = n > 0; this.uniforms.uPixels.value = pixels; this.cloud.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize']) this.cloud.attributes[a].needsUpdate = true;
  }
}
