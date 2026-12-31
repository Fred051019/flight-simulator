/**
 * ImpactEffects.js — 火花、碎片與空中衝擊波（只負責畫面）
 *
 * 火花是沿速度方向拉長的發光細條；碎片會翻滾並拖著煙；衝擊波是邊緣發亮的半透明球殼。
 * 位置為絕對世界座標，繪製時減去浮動原點。物件數量固定，超過時覆蓋最舊的。
 */
import * as THREE from 'three';

const SPARKS = 480, DEBRIS = 36, SHELLS = 5, GRAVITY = 9.8;
const rand = (a, b) => a + (b - a) * Math.random();
/** 隨機方向，長度為 s */
export function scatter(s) { const a = Math.random() * 6.283, c = rand(-1, 1), r = Math.sqrt(1 - c * c) * s; return { x: Math.cos(a) * r, y: c * s, z: Math.sin(a) * r }; }

export class ImpactEffects {
  constructor(parent) {
    this.group = new THREE.Group(); parent.add(this.group);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    this.sparkMesh = this._pool(new THREE.BoxGeometry(1, 1, 1), glow, SPARKS); this.sparkMesh.setColorAt(0, new THREE.Color());
    this.debrisMesh = this._pool(new THREE.BoxGeometry(1, 0.12, 0.6), new THREE.MeshStandardMaterial({ color: 0x8a3c1c, roughness: 0.8 }), DEBRIS);
    this.sparks = Array.from({ length: SPARKS }, () => ({ life: 0 })); this.debris = Array.from({ length: DEBRIS }, () => ({ life: 0 })); this.sparkHead = this.debrisHead = 0;
    const ball = new THREE.SphereGeometry(1, 40, 24);
    this.shells = Array.from({ length: SHELLS }, () => {
      const m = new THREE.Mesh(ball, new THREE.ShaderMaterial({
        uniforms: { uFade: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */`#include <common>
#include <logdepthbuf_pars_vertex>
varying float vRim;
void main() { vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vRim = 1.0 - abs( dot( normalize( normalMatrix * normal ), normalize( mv.xyz ) ) ); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
        fragmentShader: /* glsl */`#include <logdepthbuf_pars_fragment>
varying float vRim; uniform float uFade;
void main() {
#include <logdepthbuf_fragment>
  gl_FragColor = vec4( vec3( 1.0, 0.95, 0.88 ) * pow( vRim, 5.0 ) * uFade, 1.0 ); }`,
      }));
      m.visible = false; m.userData = { age: 9, span: 1, size: 1 }; this.group.add(m); return m;
    });
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._d = new THREE.Vector3(); this._z = new THREE.Vector3(0, 0, 1); this._c = new THREE.Color(); this._e = new THREE.Euler();
  }

  _pool(shape, material, n) { const m = new THREE.InstancedMesh(shape, material, n); m.frustumCulled = false; m.count = 0; this.group.add(m); return m; }

  reset() { for (const q of [...this.sparks, ...this.debris]) q.life = 0; for (const s of this.shells) { s.userData.age = 9; s.visible = false; } this.sparkMesh.count = this.debrisMesh.count = 0; }

  /** base 為共同的速度；speed 為向外飛散的最大速度 */
  spray(p, base, count, speed, { life = 0.6, size = 0.09 } = {}) {
    for (let i = 0; i < count; i++) {
      const v = scatter(speed * rand(0.35, 1)), t = life * rand(0.5, 1.2);
      Object.assign(this.sparks[(this.sparkHead = (this.sparkHead + 1) % SPARKS)], { x: p.x, y: p.y, z: p.z, vx: base.x + v.x, vy: base.y + v.y, vz: base.z + v.z, ox: base.x, oy: base.y, oz: base.z, life: t, max: t, size });
    }
  }

  wreck(p, base, count, speed) {
    for (let i = 0; i < count; i++) {
      const v = scatter(speed * rand(0.4, 1));
      Object.assign(this.debris[(this.debrisHead = (this.debrisHead + 1) % DEBRIS)], { x: p.x, y: p.y, z: p.z, vx: base.x + v.x, vy: base.y + v.y + 6, vz: base.z + v.z, life: rand(2.2, 4), size: rand(0.7, 2.4), a: rand(0, 6), b: rand(0, 6), spin: rand(4, 13), smoke: 0 });
    }
  }

  shell(p, size, span = 0.32) { const s = this.shells.reduce((a, b) => (b.userData.age / b.userData.span > a.userData.age / a.userData.span ? b : a)); Object.assign(s.userData, { age: 0, size, span, x: p.x, y: p.y, z: p.z }); }

  /** @param {(q:object)=>void} smoke 碎片每隔一段時間呼叫一次，由外部放出煙 */
  update(dt, origin, eye, smoke) {
    let n = 0;
    for (const q of this.sparks) {
      if (q.life <= 0 || (q.life -= dt) <= 0) continue;
      const k = Math.exp(-dt * 1.6); q.vx = q.ox + (q.vx - q.ox) * k; q.vz = q.oz + (q.vz - q.oz) * k; q.vy = q.oy + (q.vy - q.oy) * k; q.oy -= GRAVITY * dt; q.vy -= GRAVITY * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const far = Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z), w = Math.max(q.size, far * 0.0019), heat = q.life / q.max;
      this._d.set(q.vx - q.ox, q.vy - q.oy, q.vz - q.oz); const v = this._d.length() || 1; this._d.divideScalar(v);
      this.sparkMesh.setMatrixAt(n, this._m.compose(this._p.set(q.x - origin.x, q.y, q.z - origin.z), this._q.setFromUnitVectors(this._z, this._d), this._s.set(w, w, Math.max(w * 2, v * 0.045))));
      this.sparkMesh.setColorAt(n++, this._c.setRGB(7 * heat, 4.2 * heat * heat, 1.6 * heat ** 3));                    // 白熱 → 橘 → 暗紅
    }
    this.sparkMesh.count = n; this.sparkMesh.visible = n > 0; this.sparkMesh.instanceMatrix.needsUpdate = true; if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;

    n = 0;
    for (const q of this.debris) {
      if (q.life <= 0 || (q.life -= dt) <= 0) continue;
      const k = Math.exp(-dt * 0.55); q.vx *= k; q.vy = q.vy * k - GRAVITY * dt; q.vz *= k; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.a += q.spin * dt; q.b += q.spin * 0.7 * dt;
      if (dt > 0 && (q.smoke -= dt) <= 0) { q.smoke = 0.045; smoke(q); }
      this.debrisMesh.setMatrixAt(n++, this._m.compose(this._p.set(q.x - origin.x, q.y, q.z - origin.z), this._q.setFromEuler(this._e.set(q.a, q.b, 0)), this._s.setScalar(q.size)));
    }
    this.debrisMesh.count = n; this.debrisMesh.visible = n > 0; this.debrisMesh.instanceMatrix.needsUpdate = true;

    for (const s of this.shells) {
      const u = s.userData; u.age += dt; const k = u.age / u.span; s.visible = k < 1; if (!s.visible) continue;
      s.position.set(u.x - origin.x, u.y, u.z - origin.z); s.scale.setScalar(u.size * (0.08 + 0.92 * (1 - (1 - k) ** 2))); s.material.uniforms.uFade.value = 0.6 * (1 - k) ** 1.6;
    }
  }
}
