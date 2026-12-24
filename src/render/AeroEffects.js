/**
 * AeroEffects.js — 引擎尾焰、音爆雲、翼尖拉煙、氣動加熱、貼地沙塵與水霧
 *
 * 尾焰與音爆雲在小範圍包圍盒內做光線步進，任何角度（含正後方）都有體積感。
 * 所有特效位於 FX_LAYER：在體積雲合成後才繪製，並讀取主畫面深度處理遮擋。
 */
import * as THREE from 'three';
import { FX_LAYER, SOFT_DEPTH_GLSL, softDepthUniforms, sharedUniforms } from './shaderPatches.js';
import { heatUniforms } from './airframeShader.js';
import { nozzleDeflection, wingTip } from './AircraftModelLoader.js';
import { GroundWake } from './GroundWake.js';
import { getDetailTexture } from '../world/TerrainSystem.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const VOLUME_VERT = /* glsl */`
varying vec3 vLocal;
varying float vDepth;
uniform mat4 uInvModel;
varying vec3 vCam;
void main() {
  vLocal = position;
  vCam = ( uInvModel * vec4( cameraPosition, 1.0 ) ).xyz;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

// 局部空間的光線與包圍盒求交，並以場景深度截斷
const VOLUME_HEAD = /* glsl */`
varying vec3 vLocal;
varying vec3 vCam;
varying float vDepth;
uniform float uTime;
${SOFT_DEPTH_GLSL}
float hash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float noise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( hash( i ), hash( i + vec3( 1, 0, 0 ) ), f.x ), mix( hash( i + vec3( 0, 1, 0 ) ), hash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( hash( i + vec3( 0, 0, 1 ) ), hash( i + vec3( 1, 0, 1 ) ), f.x ), mix( hash( i + vec3( 0, 1, 1 ) ), hash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
bool clipBox( vec3 ro, vec3 rd, vec3 lo, vec3 hi, out float t0, out float t1 ) {
  vec3 a = ( lo - ro ) / rd, b = ( hi - ro ) / rd, mn = min( a, b ), mx = max( a, b );
  t0 = max( max( mn.x, max( mn.y, mn.z ) ), 0.0 );
  t1 = min( mx.x, min( mx.y, mx.z ) );
  t1 = min( t1, sceneViewDepth() / vDepth );      // rd 未正規化：t = 1 落在包圍盒表面
  return t1 > t0;
}
float dither() { return fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

/* 尾焰：局部座標 xy 以噴口半寬/半高為 1、z 0~1 為長度 */
const PLUME_FRAG = /* glsl */`
${VOLUME_HEAD}
uniform vec3 uCore, uOuter;
uniform float uIntensity, uDiamonds, uCells, uFlat, uPulse, uPulseAmp, uSpread;
void main() {
  vec3 ro = vCam, rd = vLocal - vCam;
  float t0, t1;
  if ( ! clipBox( ro, rd, vec3( -2.2, -2.2, 0.0 ), vec3( 2.2, 2.2, 1.0 ), t0, t1 ) ) discard;
  const int N = 26;
  float dt = ( t1 - t0 ) / float( N );
  vec3 sum = vec3( 0.0 );
  for ( int i = 0; i < N; i++ ) {
    vec3 p = ro + rd * ( t0 + ( float( i ) + dither() ) * dt );
    float z = p.z;
    // 矩形噴口的截面往下游逐漸變圓
    float rect = pow( pow( abs( p.x ), 6.0 ) + pow( abs( p.y ), 6.0 ), 1.0 / 6.0 );
    float r = mix( length( p.xy ), rect, uFlat * exp( -z * 5.0 ) );
    float turb = noise( vec3( p.xy * 2.4, z * 16.0 - uTime * 34.0 ) );
    float width = 1.0 + uSpread * z + ( turb - 0.5 ) * 0.5 * z;
    float env = pow( 1.0 - z, 1.4 );
    float outer = exp( -pow( r / width, 2.0 ) * 2.4 ) * env * ( 0.65 + 0.5 * turb );
    float core = exp( -pow( r / ( 0.62 * width ), 2.0 ) * 2.6 ) * pow( 1.0 - z, 2.2 );
    // 馬赫環：膨脹與壓縮波交會處的菱形亮斑，間距向後縮短、亮度遞減
    float c = pow( z, 0.88 ) * uCells, f = abs( fract( c ) - 0.5 ) * 2.0;
    float edge = ( 1.0 - f ) * 0.72;
    float diamond = smoothstep( edge + 0.16, edge - 0.10, r ) * smoothstep( 0.95, 0.15, f ) * exp( -c * 0.42 ) * step( 0.18, c );
    // 爆震：環狀壓力波沿尾焰傳播
    float ring = uPulseAmp * exp( -pow( ( fract( z * 3.0 - uPulse ) - 0.5 ) * 6.0, 2.0 ) ) * smoothstep( 1.5, 0.7, r ) * env;
    sum += uOuter * outer * 0.8 + uCore * ( core * 1.15 + diamond * uDiamonds * 4.6 + ring * 1.7 );
  }
  // 沿視線的光學厚度：以噴口半徑為單位
  float len = length( rd * vec3( 1.0, 1.0, uCells * 1.3 ) ) * dt;
  vec3 c = sum * min( len, 0.35 ) * uIntensity;
  gl_FragColor = vec4( c, 1.0 );
}`;

/* 音爆雲：貼著機身最寬處向後張開的錐狀凝結霧，後緣陡然消失 */
const CONE_FRAG = /* glsl */`
${VOLUME_HEAD}
uniform float uStrength;
uniform vec3 uSunColor, uSkyColor;
void main() {
  vec3 ro = vCam, rd = vLocal - vCam;
  float t0, t1;
  if ( ! clipBox( ro, rd, vec3( -1.0, -1.0, 0.0 ), vec3( 1.0, 1.0, 1.0 ), t0, t1 ) ) discard;
  const int N = 34;
  float dt = ( t1 - t0 ) / float( N ), trans = 1.0, scale = length( rd );
  vec3 col = vec3( 0.0 );
  for ( int i = 0; i < N; i++ ) {
    vec3 p = ro + rd * ( t0 + ( float( i ) + dither() ) * dt );
    float r = length( p.xy ), z = p.z, a = atan( p.y, p.x );
    float n = noise( vec3( cos( a ) * 3.0, sin( a ) * 3.0, z * 5.0 - uTime * 7.0 ) ) * 0.6 + noise( vec3( p.xy * 9.0, z * 14.0 - uTime * 16.0 ) ) * 0.4;
    float surf = 0.24 + 0.68 * pow( z, 0.72 );                       // 錐面半徑
    float shell = exp( -pow( ( r - surf ) / ( 0.05 + 0.13 * z ), 2.0 ) );
    float inner = smoothstep( surf, surf * 0.55, r ) * 0.10 * smoothstep( 0.1, 0.7, z );
    float d = ( shell + inner ) * smoothstep( 0.0, 0.16, z ) * smoothstep( 0.98, 0.86, z + ( n - 0.5 ) * 0.1 ) * smoothstep( 0.12, 0.62, n + 0.22 );
    d *= uStrength * 11.0;
    float st = exp( -d * dt * scale );
    col += trans * ( 1.0 - st ) * ( uSunColor * ( 0.55 + 0.45 * n ) + uSkyColor );
    trans *= st;
  }
  gl_FragColor = vec4( col, 1.0 - trans );   // 預乘 alpha
}`;

const RIBBON_VERT = /* glsl */`
attribute vec2 aData;     // 透明度、橫向 -1~1
varying vec2 vD;
varying float vDepth;
void main() {
  vD = aData;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const RIBBON_FRAG = /* glsl */`
varying vec2 vD;
varying float vDepth;
uniform vec3 uColor;
${SOFT_DEPTH_GLSL}
void main() {
  float a = vD.x * exp( -vD.y * vD.y * 3.5 ) * ( 1.0 - vD.y * vD.y ) * softOcclusion( vDepth, 0.6 );
  if ( a < 0.002 ) discard;
  gl_FragColor = vec4( uColor * a, a );
}`;

const fxMaterial = (o) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, ...o });
const PREMULTIPLIED = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

/** 翼尖渦流：以絕對座標記錄軌跡，再轉成面向攝影機的帶狀面 */
class VortexTrail {
  constructor(scene, color, max = 220, life = 2.4) {
    this.max = max; this.life = life;
    this.points = [];
    const g = (this.geometry = new THREE.BufferGeometry());
    this.pos = new Float32Array(max * 2 * 3);
    this.data = new Float32Array(max * 2 * 2);
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aData', new THREE.BufferAttribute(this.data, 2).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, fxMaterial({ uniforms: { ...softDepthUniforms, uColor: { value: color } }, vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, side: THREE.DoubleSide, ...PREMULTIPLIED }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(FX_LAYER);
    scene.add(this.mesh);
  }

  reset() { this.points.length = 0; }

  /** tip：翼尖的絕對世界座標 */
  update(tip, strength, time, origin, camera, width) {
    const P = this.points;
    while (P.length && time - P[0].t > this.life) P.shift();
    const last = P[P.length - 1];
    if (!last || time - last.t > this.life / (this.max - 4)) P.push({ x: tip.x, y: tip.y, z: tip.z, s: strength, t: time });
    if (P.length > this.max - 1) P.shift();
    const visible = P.some((p) => p.s > 0.01);
    this.mesh.visible = visible;
    if (!visible) return;
    const n = P.length + 1, c = camera.position;
    const at = (i) => (i < P.length ? P[i] : { x: tip.x, y: tip.y, z: tip.z, s: strength, t: time });
    for (let i = 0; i < n; i++) {
      const p = at(i), a = at(Math.max(i - 1, 0)), b = at(Math.min(i + 1, n - 1));
      const x = p.x - origin.x, y = p.y, z = p.z - origin.z;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, ex = c.x - x, ey = c.y - y, ez = c.z - z;
      let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
      const l = Math.hypot(sx, sy, sz) || 1, age = (time - p.t) / this.life;
      const w = (width * (0.35 + 2.2 * age)) / l;
      sx *= w; sy *= w; sz *= w;
      const k = i * 6;
      this.pos[k] = x - sx; this.pos[k + 1] = y - sy; this.pos[k + 2] = z - sz;
      this.pos[k + 3] = x + sx; this.pos[k + 4] = y + sy; this.pos[k + 5] = z + sz;
      const al = p.s * (1 - age) ** 1.5 * 0.75;
      this.data[i * 4] = this.data[i * 4 + 2] = al;
      this.data[i * 4 + 1] = -1; this.data[i * 4 + 3] = 1;
    }
    this.geometry.setDrawRange(0, (n - 1) * 6);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aData.needsUpdate = true;
  }
}

/** 尾焰外觀：依推進模式在幾組參數間混合 */
const PLUME = {
  cruise: { core: [0.35, 0.42, 0.62], outer: [0.10, 0.10, 0.16], length: 5, intensity: 0.32, diamonds: 0.0, cells: 5, spread: 0.3 },
  burner: { core: [1.0, 0.62, 0.30], outer: [0.85, 0.24, 0.07], length: 15, intensity: 2.6, diamonds: 1.0, cells: 9, spread: 0.25 },
  detonation: { core: [0.72, 0.66, 1.0], outer: [0.42, 0.20, 0.72], length: 13, intensity: 1.5, diamonds: 0.8, cells: 7, spread: 0.45 },
  scramjet: { core: [0.42, 0.78, 1.0], outer: [0.06, 0.26, 1.0], length: 24, intensity: 3.4, diamonds: 0.9, cells: 11, spread: 0.6 },
};

export class AeroEffects {
  constructor(scene) {
    this.scene = scene;
    this.trailColor = new THREE.Color(1, 1, 1);
    this.trails = [new VortexTrail(scene, this.trailColor), new VortexTrail(scene, this.trailColor)];
    this.wake = new GroundWake(scene, getDetailTexture());
    this.plumes = [];
    this.heat = 0;
    this.prevMach = 0;
    this._v = new THREE.Vector3();
    const g = new THREE.BoxGeometry(2, 2, 1).translate(0, 0, 0.5);
    this.coneUniforms = { ...softDepthUniforms, ...sharedUniforms, uInvModel: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uStrength: { value: 0 }, uSunColor: { value: new THREE.Color() }, uSkyColor: { value: new THREE.Color() } };
    this.cone = new THREE.Mesh(g, fxMaterial({ uniforms: this.coneUniforms, vertexShader: VOLUME_VERT, fragmentShader: CONE_FRAG, side: THREE.BackSide, ...PREMULTIPLIED }));
    this.cone.layers.set(FX_LAYER);
    this.cone.renderOrder = 2;
    this.cone.frustumCulled = false;
  }

  /** 更換機型時呼叫 */
  attach(aircraft, spec, config) {
    for (const p of this.plumes) p.mesh.removeFromParent();
    this.plumes = [];
    this.spec = spec; this.config = config; this.aircraft = aircraft;
    const box = new THREE.BoxGeometry(4.4, 4.4, 1).translate(0, 0, 0.5);
    for (const e of spec.exhausts) for (const side of e.x ? [1, -1] : [1]) {   // x 為 0 是單發
      const uniforms = {
        ...softDepthUniforms, uInvModel: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uCore: { value: new THREE.Vector3() }, uOuter: { value: new THREE.Vector3() },
        uIntensity: { value: 0 }, uDiamonds: { value: 0 }, uCells: { value: 8 }, uFlat: { value: e.flat ? 1 : 0 }, uPulse: { value: 0 }, uPulseAmp: { value: 0 }, uSpread: { value: 0.3 },
      };
      const mesh = new THREE.Mesh(box, fxMaterial({ uniforms, vertexShader: VOLUME_VERT, fragmentShader: PLUME_FRAG, side: THREE.BackSide, blending: THREE.AdditiveBlending }));
      mesh.position.set(side * e.x, e.y, e.z);
      mesh.layers.set(FX_LAYER);
      mesh.frustumCulled = false;
      aircraft.add(mesh);
      this.plumes.push({ mesh, uniforms, e, side });
    }
    aircraft.add(this.cone);
    heatUniforms.uNoseZ.value = spec.noseZ;
    heatUniforms.uBodyLength.value = config.geometry.length;
    this.reset();
  }

  reset() {
    for (const t of this.trails) t.reset();
    this.wake.reset();
    this.heat = 0;
    this.prevMach = 0;
  }

  _plume(t, dt, time) {
    const airliner = this.config.category === 'airliner';
    const pde = this.config.propulsion.type === 'PULSE_DETONATION';
    // 各模式權重
    const wScram = t.scramjet, wBurn = t.afterburner * (1 - wScram), wCruise = 1 - wScram - wBurn;
    const set = [[PLUME.cruise, wCruise], [pde ? PLUME.detonation : PLUME.burner, wBurn], [PLUME.scramjet, wScram]];
    const mix = (k) => set.reduce((s, [p, w]) => s + p[k] * w, 0);
    const mix3 = (k, out) => out.set(...[0, 1, 2].map((i) => set.reduce((s, [p, w]) => s + p[k][i] * w * p.intensity, 0) / Math.max(mix('intensity'), 1e-3)));
    // 外界壓力越低，尾焰越膨脹、馬赫環間距越長
    const thin = 1 - Math.min(1, t.density / 1.225);
    for (const p of this.plumes) {
      const u = p.uniforms, radius = Math.sqrt(p.e.w * p.e.h);
      const flick = 1 + 0.05 * Math.sin(time * 71) + 0.04 * Math.sin(time * 117);
      const length = mix('length') * radius * 1.7 * (0.55 + 0.45 * t.rpm) * (1 + thin * 0.5) * flick;
      const burn = t.rpm * (wCruise * (airliner ? 0.25 : 1) + wBurn + wScram);
      p.mesh.visible = burn > 0.03 && !t.warnings.flameout;
      p.mesh.scale.set(p.e.w, p.e.h, length);
      u.uTime.value = time % 1000;
      mix3('core', u.uCore.value); mix3('outer', u.uOuter.value);
      u.uIntensity.value = mix('intensity') * burn * flick;
      u.uDiamonds.value = mix('diamonds');
      u.uCells.value = mix('cells') * (1 - thin * 0.25);
      u.uSpread.value = mix('spread') + thin * 0.9;
      u.uPulseAmp.value = pde ? 0.35 + 0.9 * t.afterburner : 0;
      u.uPulse.value = t.pulsePhase;
      const v = this.config.propulsion.vectoring;
      const d = v ? nozzleDeflection(t, v) : { pitch: 0, yaw: 0 };
      p.mesh.rotation.set(-d.pitch, d.yaw, 0);
      if (p.e.pivot) { // 尾焰起點隨噴嘴調節片繞轉軸移動
        const L = p.e.z - p.e.pivot[1];
        p.mesh.position.set(p.side * p.e.x + Math.sin(d.yaw) * L, p.e.pivot[0] + Math.sin(d.pitch) * L, p.e.pivot[1] + Math.cos(d.pitch) * L);
      }
    }
  }

  /**
   * @returns {{ sonicBoom: number }} 本幀突破音障時為 0~1 的強度
   */
  update(t, dt, time, origin, camera, atmosphere, pixelHeight = 720) {
    const { spec, aircraft } = this;
    this._plume(t, dt, time);

    /* 音爆雲：Mach 0.97 ~ 1.03 */
    const humid = 0.25 + 0.75 * (1 - smooth(2000, 12000, t.altitude));
    const cone = smooth(0.965, 0.985, t.mach) * (1 - smooth(1.015, 1.035, t.mach)) * humid;
    this.cone.visible = cone > 0.01;
    if (this.cone.visible) {
      const R = spec.radius * 3.1, L = spec.radius * 3.4;
      this.cone.scale.set(R, R, L * (0.8 + 0.4 * smooth(0.97, 1.03, t.mach)));
      this.cone.position.set(0, 0, spec.coneZ - L * 0.35);
      this.coneUniforms.uStrength.value = cone;
      this.coneUniforms.uTime.value = time % 1000;
    }
    const lit = Math.max(0.15, atmosphere.sunDir.y * 0.7 + 0.45);
    this.coneUniforms.uSunColor.value.copy(atmosphere.sun.color).multiplyScalar(0.75 * lit);
    this.coneUniforms.uSkyColor.value.copy(atmosphere.scene.fog.color).multiplyScalar(0.28);
    this.trailColor.copy(atmosphere.sun.color).multiplyScalar(0.7 * lit).add(this.coneUniforms.uSkyColor.value);

    /* 翼尖渦流：高 G 或高攻角、且空氣潮濕時凝結 */
    const f = this.config.fcs;
    const load = Math.max(smooth(0.32, 0.75, Math.abs(t.nz) / f.nzMax) * (t.nz > 1.6 ? 1 : 0), smooth(0.55, 0.9, (Math.abs(t.alpha) * Math.PI) / 180 / f.alphaMax));
    const wet = 1 - smooth(5000, 14000, t.altitude);
    const strength = load * wet * smooth(45, 90, t.tas);
    for (let i = 0; i < 2; i++) {
      const p = wingTip(aircraft, spec, i ? -1 : 1, this._v).applyQuaternion(aircraft.quaternion).add(aircraft.position);
      this.trails[i].update({ x: p.x + origin.x, y: p.y, z: p.z + origin.z }, strength, time, origin, camera, this.config.geometry.wingSpan * 0.012);
    }

    /* 貼地沙塵 / 貼海水霧：離地 30 m 以內且高速 */
    const a = aircraft.position, c = camera.position;
    this.wake.update(t, dt, { x: a.x + origin.x, z: a.z + origin.z }, { x: c.x + origin.x, y: c.y, z: c.z + origin.z },
      this.config.geometry.wingSpan, this.trailColor, pixelHeight);

    /* 氣動加熱：總溫 800 K 起發紅，蒙皮有熱慣性 */
    const target = clamp01((t.stagnationTemp - 800) / 3000) ** 0.6;
    this.heat += (target - this.heat) * (1 - Math.exp(-dt / (target > this.heat ? 2.2 : 5)));
    if (target === 0 && this.heat < 0.004) this.heat = 0;
    heatUniforms.uHeat.value = this.heat;

    const crossed = this.prevMach > 0 && (this.prevMach - 1) * (t.mach - 1) < 0;
    const up = t.mach > this.prevMach;
    this.prevMach = t.mach;
    return { sonicBoom: crossed ? (up ? 1 : 0.55) : 0 };
  }

  /** 攝影機定位後、繪製前呼叫：更新光線步進所需的逆矩陣 */
  beforeRender() {
    for (const p of this.plumes) { p.mesh.updateWorldMatrix(true, false); p.uniforms.uInvModel.value.copy(p.mesh.matrixWorld).invert(); }
    this.cone.updateWorldMatrix(true, false);
    this.coneUniforms.uInvModel.value.copy(this.cone.matrixWorld).invert();
  }
}
