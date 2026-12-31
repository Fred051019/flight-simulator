/**
 * GroundWake.js — 超低空高速飛行時捲起的沙塵與海面水霧
 *
 * 粒子以絕對世界座標（64 位元）模擬，送進 GPU 前才減去攝影機座標，遠離原點也不抖動。
 */
import * as THREE from 'three';
import { FX_LAYER, SOFT_DEPTH_GLSL, softDepthUniforms } from './shaderPatches.js';
import { getRegion, terrainElevation, surface, RUNWAY } from '../world/terrainHeight.js';

const MAX = 900;
export const WAKE_AGL = 30;       // m

export const PUFF_VERT = /* glsl */`
attribute vec4 aColor;      // rgb、透明度
attribute vec2 aSize;       // 直徑（m）、旋轉
uniform float uPixels;      // 畫面高度（px）
varying vec4 vColor;
varying float vRot;
varying float vDepth;
void main() {
  vColor = aColor; vRot = aSize.y;
  vec4 mv = vec4( mat3( viewMatrix ) * position, 1.0 );   // position 已相對攝影機
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min( aSize.x * uPixels * projectionMatrix[1][1] * 0.5 / max( vDepth, 0.5 ), 900.0 );
  vColor.a *= smoothstep( 3.0, 22.0, vDepth );            // 避免貼臉的大片粒子
}`;
export const PUFF_FRAG = /* glsl */`
varying vec4 vColor;
varying float vRot;
varying float vDepth;
uniform sampler2D uDetail;
${SOFT_DEPTH_GLSL}
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot( p, p );
  if ( r > 1.0 ) discard;
  float c = cos( vRot ), s = sin( vRot );
  float n = texture2D( uDetail, mat2( c, s, -s, c ) * p * 0.16 + vRot ).b;
  float a = vColor.a * pow( 1.0 - r, 1.3 ) * smoothstep( 0.22, 0.72, n + ( 1.0 - r ) * 0.28 ) * softOcclusion( vDepth, 5.0 );
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( vColor.rgb * a, a );
}`;

const DUST = { salt: [0.66, 0.60, 0.50], sand: [0.60, 0.48, 0.34], canyon: [0.54, 0.33, 0.22], soil: [0.30, 0.27, 0.18], sea: [0.86, 0.92, 0.96] };

export class GroundWake {
  constructor(scene, detail) {
    this.p = Array.from({ length: MAX }, () => ({ life: 0 }));
    this.head = 0;
    this.debt = 0;
    this.strength = 0;                       // 0~1，供鏡頭震動使用
    const g = (this.geometry = new THREE.BufferGeometry());
    this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX * 2);
    const add = (name, a, n) => g.setAttribute(name, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage));
    add('position', this.pos, 3); add('aColor', this.col, 4); add('aSize', this.size, 2);
    this.uniforms = { ...softDepthUniforms, uDetail: { value: detail }, uPixels: { value: 720 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.frustumCulled = false;
    this.points.layers.set(FX_LAYER);
    this.points.renderOrder = 1;
    scene.add(this.points);
  }

  reset() { for (const q of this.p) q.life = 0; this.prev = null; this.strength = 0; }

  _spawn(x, z, t, k, dir, span) {
    if (!getRegion() && Math.abs(x) < RUNWAY.width / 2 + 4 && z < RUNWAY.zStart && z > RUNWAY.zEnd) return;   // 鋪面不揚塵
    const raw = terrainElevation(x, z), sea = raw < surface.water, level = surface.water;
    if (surface.salt > 1) return;                                                            // 真實機場的整平區
    const mix = (a, b, w) => a.map((v, i) => v + (b[i] - v) * w);
    const color = sea ? DUST.sea : mix(mix(mix(DUST.soil, DUST.sand, surface.desert), DUST.canyon, surface.canyon), DUST.salt, surface.salt);
    if (!sea && Math.random() > 0.25 + 0.75 * surface.desert) return;                        // 植被地表揚塵較少
    const q = this.p[(this.head = (this.head + 1) % MAX)];
    // 翼尖渦流把地表物質向兩側捲開並抬升
    const side = Math.random() < 0.5 ? -1 : 1, spread = Math.random();
    const out = side * (3 + 9 * spread) * (0.6 + 0.6 * k), carry = t.groundSpeed * (0.45 + 0.5 * Math.random());   // 被機尾氣流拖著走，再逐漸停下
    q.sea = sea; q.color = color; q.max = q.life = (sea ? 1.1 : 1.9) * (0.7 + 0.6 * Math.random());
    q.x = x + dir.rx * side * span * (0.08 + 0.42 * spread); q.z = z + dir.rz * side * span * (0.08 + 0.42 * spread);
    q.y = Math.max(raw, level) + 0.4;
    q.vx = dir.x * carry + dir.rx * out; q.vz = dir.z * carry + dir.rz * out;
    q.vy = (sea ? 8 : 5) * (0.4 + Math.random()) * (0.5 + k);
    q.size = (sea ? 2.2 : 3.0) + 2.5 * Math.random(); q.grow = (sea ? 7 : 11) * (0.7 + 0.6 * Math.random());
    q.rot = Math.random() * 6.28; q.alpha = (sea ? 0.62 : 0.46) * (0.35 + 0.65 * k);
  }

  /** 機體入水：向上、向兩側噴起的水柱。speed 為水平速度向量（m/s） */
  splash(p, level, speed, strength, span) {
    for (let i = 0, n = Math.floor(9 * strength + Math.random()); i < n; i++) {
      const q = this.p[(this.head = (this.head + 1) % MAX)], a = Math.random() * 6.283, r = Math.sqrt(Math.random()), up = Math.random();
      q.sea = true; q.color = DUST.sea; q.max = q.life = 0.9 + 0.8 * Math.random();
      q.x = p.x + Math.cos(a) * r * span * 0.3; q.z = p.z + Math.sin(a) * r * span * 0.3; q.y = level + 0.5;
      q.vx = speed.x * (0.3 + 0.5 * Math.random()) + Math.cos(a) * 14 * r; q.vz = speed.z * (0.3 + 0.5 * Math.random()) + Math.sin(a) * 14 * r;
      q.vy = (10 + 26 * up * up) * (0.5 + 0.5 * strength); q.size = 1 + 1.6 * Math.random(); q.grow = 3 + 3 * Math.random();
      q.rot = Math.random() * 6.28; q.alpha = 0.5;
    }
  }

  /** p：飛機絕對座標；eye：攝影機絕對座標；light：受光顏色 */
  update(t, dt, p, eye, span, light, pixelHeight) {
    const near = 1 - Math.min(1, Math.max(0, t.agl) / WAKE_AGL), fast = Math.min(1, Math.max(0, (t.groundSpeed - 60) / 140));
    this.strength = t.onGround || t.crashed || t.overDeck ? 0 : Math.sqrt(near) * fast;
    if (dt > 0 && this.prev && this.strength > 0.02) {
      const dx = p.x - this.prev.x, dz = p.z - this.prev.z, l = Math.hypot(dx, dz);
      if (l > 0.01 && l < 400) {
        const dir = { x: dx / l, z: dz / l, rx: -dz / l, rz: dx / l };
        this.debt += 520 * this.strength * dt;
        for (; this.debt > 1; this.debt--) { const u = Math.random(); this._spawn(this.prev.x + dx * u + dir.x * span * 0.4, this.prev.z + dz * u + dir.z * span * 0.4, t, this.strength, dir, span); }
      }
    }
    this.prev = { x: p.x, z: p.z };
    let n = 0;
    const damp = Math.exp(-dt * 2.4);
    for (const q of this.p) {
      if (q.life <= 0) continue;
      q.life -= dt;
      if (q.life <= 0) continue;
      q.vx *= damp; q.vz *= damp;
      q.vy = q.vy * damp - (q.sea ? 6 : 1.2) * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const age = 1 - q.life / q.max, o = n * 3, c = n * 4;
      this.pos[o] = q.x - eye.x; this.pos[o + 1] = q.y - eye.y; this.pos[o + 2] = q.z - eye.z;
      this.col[c] = q.color[0] * light.r; this.col[c + 1] = q.color[1] * light.g; this.col[c + 2] = q.color[2] * light.b;
      this.col[c + 3] = q.alpha * Math.min(1, age * 10) * (1 - age) ** 1.4;
      this.size[n * 2] = q.size + q.grow * Math.sqrt(age) * q.max; this.size[n * 2 + 1] = q.rot;
      n++;
    }
    this.points.visible = n > 0;
    this.uniforms.uPixels.value = pixelHeight;
    this.geometry.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize']) this.geometry.attributes[a].needsUpdate = true;
  }
}
