/**
 * VolumetricClouds.js — 光線步進體積雲
 *
 * 在主畫面之後以半解析度執行，讀取場景深度決定雲與地形、飛機的前後關係，因此可以真正飛進雲裡。
 * 雲層高度帶同樣套用地球曲率，與地形的地平線一致。
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATMOSPHERE_GLSL, sharedUniforms } from './shaderPatches.js';
import { tileableNoise, groundUniforms, TILE_PERIOD } from '../world/TerrainSystem.js';

const fract = (v) => v - Math.floor(v);
const hash3 = (x, y, z, s) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 53.3) * 43758.5453);

/** 可拼接的 3D 噪聲：worley（花椰菜狀）與 perlin 混合 */
function noiseVolume(n, freqs, perlinFreq) {
  const data = new Uint8Array(n * n * n);
  const layers = freqs.map((f, s) => {
    const p = new Float32Array(f * f * f * 3);
    for (let i = 0; i < f * f * f; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = hash3(i % f, Math.floor(i / f) % f, Math.floor(i / f / f), s * 3 + k + 1);
    return { f, p };
  });
  const worley = ({ f, p }, x, y, z) => {
    const fx = x * f, fy = y * f, fz = z * f, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let best = 9;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = (((iz + c + f) % f) * f * f + ((iy + b + f) % f) * f + ((ix + a + f) % f)) * 3;
      const dx = ix + a + p[k] - fx, dy = iy + b + p[k + 1] - fy, dz = iz + c + p[k + 2] - fz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return 1 - Math.min(Math.sqrt(best), 1);
  };
  const grad = (f, s) => {
    const g = new Float32Array(f * f * f * 3);
    for (let i = 0; i < f * f * f; i++) {
      const u = hash3(i, 1, 2, s) * 2 - 1, a = hash3(i, 3, 4, s) * 6.2832, r = Math.sqrt(1 - u * u);
      g[i * 3] = r * Math.cos(a); g[i * 3 + 1] = r * Math.sin(a); g[i * 3 + 2] = u;
    }
    return { f, g };
  };
  const pl = perlinFreq ? [grad(perlinFreq, 11), grad(perlinFreq * 2, 12), grad(perlinFreq * 4, 13)] : [];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = ({ f, g }, x, y, z) => {
    const fx = x * f, fy = y * f, fz = z * f, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const tx = fx - ix, ty = fy - iy, tz = fz - iz, u = fade(tx), v = fade(ty), w = fade(tz);
    let sum = 0;
    for (let c = 0; c < 2; c++) for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const k = (((iz + c) % f) * f * f + ((iy + b) % f) * f + ((ix + a) % f)) * 3;
      sum += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * (g[k] * (tx - a) + g[k + 1] * (ty - b) + g[k + 2] * (tz - c));
    }
    return sum;
  };
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
    const X = x / n, Y = y / n, Z = z / n;
    let w = 0, amp = 0.6, norm = 0;
    for (const l of layers) { w += amp * worley(l, X, Y, Z); norm += amp; amp *= 0.5; }
    w /= norm;
    let v = w;
    if (pl.length) {
      const p = 0.5 + 0.75 * (perlin(pl[0], X, Y, Z) + 0.5 * perlin(pl[1], X, Y, Z) + 0.25 * perlin(pl[2], X, Y, Z));
      v = (Math.max(0, Math.min(1, p)) - (w - 1)) / (2 - w); // Perlin-Worley 重新映射
    }
    data[i] = Math.max(0, Math.min(255, v * 255));
  }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** 天氣圖：數值經排名均化，雲量參數即為實際覆蓋比例 */
function weatherMap() {
  const n = 256, a = tileableNoise(n, 7, 5), b = tileableNoise(n, 5, 8);
  const order = Array.from({ length: n * n }, (_, i) => i).sort((p, q) => a[p] - a[q]);
  const data = new Uint8Array(n * n * 4);
  order.forEach((i, rank) => {
    data[i * 4] = (rank / (n * n)) * 255;
    data[i * 4 + 1] = 127 + b[i] * 127;
    data[i * 4 + 3] = 255;
  });
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */`
varying vec2 vUv;
varying vec3 vDir;
uniform mat4 uInvProj;
uniform mat4 uCamRot;
void main() {
  vUv = uv;
  vec4 v = uInvProj * vec4( position.xy, 1.0, 1.0 );
  vDir = mat3( uCamRot ) * ( v.xyz / v.w / -( v.z / v.w ) );   // 視深為 1 的方向向量
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const FRAG = /* glsl */`
precision highp sampler3D;
varying vec2 vUv;
varying vec3 vDir;
uniform sampler2D uDepth;
uniform sampler3D uShape;
uniform sampler3D uDetail3;
uniform sampler2D uWeather;
uniform float uFar, uCamAlt, uCloudBase, uCloudTop, uCloudCover, uHaze;
uniform vec2 uCamTile;
uniform vec3 uSunColor, uAmbient, uAmbientLow, uFogColor;
uniform vec3 uSunDirW, uSunHaze;
uniform vec2 uWind;
${ATMOSPHERE_GLSL}

const float PERIOD = ${TILE_PERIOD}.0;

float density( vec3 p, float alt, float lod, bool cheap ) {
  float h = ( alt - uCloudBase ) / ( uCloudTop - uCloudBase );
  if ( h <= 0.0 || h >= 1.0 ) return 0.0;
  vec4 w = textureLod( uWeather, p.xz / PERIOD, lod * 0.5 );
  float cov = smoothstep( 1.0 - uCloudCover, 1.0 - uCloudCover + 0.3, w.r );
  if ( cov <= 0.0 ) return 0.0;
  float top = mix( 0.3, 1.0, cov * ( 0.5 + 0.5 * w.g ) );
  float grad = smoothstep( 0.0, 0.08, h ) * ( 1.0 - smoothstep( top * 0.45, top, h ) );
  float s = textureLod( uShape, vec3( p.xz + uWind, alt * 1.15 ).xzy / 4096.0, lod ).r;
  float c = cov * grad;
  float d = clamp( ( s - ( 1.0 - c * 0.85 ) ) / max( c * 0.85, 1e-3 ), 0.0, 1.0 );
  if ( d <= 0.0 || cheap ) return d;
  float e = textureLod( uDetail3, vec3( p.xz + uWind * 1.6, alt ).xzy / 1024.0, lod ).r;
  return clamp( d - ( 1.0 - e ) * 0.85 * ( 1.0 - d ), 0.0, 1.0 );
}

// a·t² + b·t + c = 0 的兩根；無實根時回傳 (1, -1)
vec2 roots( float a, float b, float c ) {
  float D = b * b - 4.0 * a * c;
  if ( D < 0.0 ) return vec2( 1.0, -1.0 );
  float q = -0.5 * ( b + ( b < 0.0 ? -1.0 : 1.0 ) * sqrt( D ) );
  float r1 = q / a, r2 = c / q;
  return vec2( min( r1, r2 ), max( r1, r2 ) );
}

void main() {
  gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
  float raw = texture2D( uDepth, vUv ).r;
  float perp = length( vDir );
  vec3 rd = vDir / perp;
  float maxT = raw >= 1.0 ? 1e9 : ( exp2( raw * log2( uFar + 1.0 ) ) - 1.0 ) * perp;

  float k = max( dot( rd.xz, rd.xz ) / ( 2.0 * EARTH_R ), 1e-11 );
  vec2 rt = roots( k, rd.y, uCamAlt - uCloudTop );
  if ( rt.y <= 0.0 ) return;
  float t0 = max( rt.x, 0.0 ), t1 = rt.y;
  vec2 rb = roots( k, rd.y, uCamAlt - uCloudBase );
  if ( rb.y > 0.0 ) {
    if ( rb.x > t0 ) t1 = min( t1, rb.x );
    else t0 = max( t0, rb.y );
  }
  t1 = min( t1, maxT );
  const float LIMIT = 260000.0;
  if ( t0 >= t1 || t0 > LIMIT ) return;
  t1 = min( t1, t0 + 60000.0 );
  float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );

  float mu = dot( rd, uSunDirW );
  float hg = mix( 0.0796 * 0.51 / pow( 1.49 - 1.4 * mu, 1.5 ) * 1.6, 0.0796 * 0.91 / pow( 1.09 + 0.6 * mu, 1.5 ), 0.45 ) * 9.0;

  // 空曠處大步前進，碰到雲就退回並改用小步，邊緣才會平滑
  float trans = 1.0, tAvg = 0.0, wSum = 0.0, t = t0, misses = 99.0;
  t += max( 90.0, t * 0.022 ) * jitter * 0.3;
  vec3 col = vec3( 0.0 );
  for ( int i = 0; i < STEPS; i++ ) {
    if ( t >= t1 ) break;
    float big = max( 90.0, t * 0.022 ), dt = big * 0.22;
    vec3 p = rd * t;
    float alt = uCamAlt + p.y + dot( p.xz, p.xz ) / ( 2.0 * EARTH_R );
    p.xz += uCamTile;
    float lod = clamp( log2( t / 9000.0 ), 0.0, 4.0 );
    if ( misses > 5.0 ) {
      if ( density( p, alt, lod, true ) <= 0.0 ) { t += big; continue; }
      misses = 0.0;
      t = max( t - big + dt * ( 0.5 + jitter ), t0 );
      continue;
    }
    float d = density( p, alt, lod, t > 45000.0 );
    t += dt;
    if ( d <= 0.0 ) { misses += 1.0; continue; }
    misses = 0.0;
    // 朝太陽方向累積光學厚度
    float od = 0.0, ls = 55.0;
    vec3 q = vec3( p.x, alt, p.z );
    for ( int j = 0; j < LIGHT_STEPS; j++ ) {
      q += uSunDirW * ls;
      od += density( q, q.y, lod + float( j ) * 0.5, true ) * ls;
      ls *= 1.9;
    }
    float ext = d * 0.024;
    float beer = max( exp( -od * 0.02 ), 0.38 * exp( -od * 0.0045 ) );
    float powder = mix( 1.0 - exp( -d * 9.0 ), 1.0, 0.45 + 0.55 * max( mu, 0.0 ) );
    float hh = clamp( ( alt - uCloudBase ) / ( uCloudTop - uCloudBase ), 0.0, 1.0 );
    vec3 lit = uSunColor * beer * powder * hg + mix( uAmbientLow, uAmbient, 0.25 + 0.75 * hh );
    float st = exp( -ext * dt );
    float a = trans * ( 1.0 - st );
    col += lit * a;
    tAvg += t * a; wSum += a;
    trans *= st;
    if ( trans < 0.015 ) { trans = 0.0; break; }
  }
  if ( wSum <= 0.0 ) return;
  tAvg /= wSum;
  vec3 fT, fS;
  aerial( rd * tAvg, uCamAlt, uFogColor, uSunHaze, uSunDirW, uHaze, fT, fS );
  float fade = 1.0 - smoothstep( LIMIT * 0.55, LIMIT, tAvg );
  gl_FragColor = vec4( ( col * fT + fS * ( 1.0 - trans ) ) * fade, mix( 1.0, trans, fade ) );
}`;

const COMPOSITE = /* glsl */`
varying vec2 vUv;
uniform sampler2D uScene, uDepth, uClouds;
uniform vec2 uCloudSize;
uniform float uFar;
float zAt( vec2 uv ) { return texture2D( uDepth, uv ).r; }
void main() {
  vec4 scene = texture2D( uScene, vUv );
  // 依深度相似度的 3×3 高斯升採樣：抹平步進雜點，飛機輪廓也不會出現雲的光暈
  float z = zAt( vUv );
  vec2 st = vUv * uCloudSize, base = floor( st );
  vec4 sum = vec4( 0.0 );
  float ws = 0.0;
  for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) {
    vec2 q = base + vec2( float( i ), float( j ) ) + 0.5, uv = q / uCloudSize;
    float w = exp( -dot( q - st, q - st ) * 0.9 );
    w /= 1e-3 + abs( zAt( uv ) - z );
    sum += texture2D( uClouds, uv ) * w;
    ws += w;
  }
  vec4 c = sum / ws;
  gl_FragColor = vec4( scene.rgb * c.a + c.rgb, 1.0 );
}`;

export class VolumetricClouds {
  constructor() {
    this.base = 1500;
    this.top = 3600;
    this.cover = 0.42;
    this.enabled = true;
    this.scale = 0.5;
    this.weather = weatherMap();
    groundUniforms.uWeather.value = this.weather;
    this.uniforms = {
      ...sharedUniforms,
      uWeather: { value: this.weather },
      uShape: { value: noiseVolume(64, [4, 8, 16], 4) },
      uDetail3: { value: noiseVolume(32, [4, 8], 0) },
      uDepth: { value: null }, uFar: { value: 1 },
      uCamAlt: { value: 0 }, uCamTile: { value: new THREE.Vector2() }, uWind: { value: new THREE.Vector2() },
      uCloudBase: { value: 0 }, uCloudTop: { value: 0 }, uCloudCover: { value: 0 }, uHaze: { value: 0 },
      uSunColor: { value: new THREE.Color() }, uAmbient: { value: new THREE.Color() }, uAmbientLow: { value: new THREE.Color() }, uFogColor: { value: new THREE.Color() },
      uInvProj: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix4() },
    };
    this.material = new THREE.ShaderMaterial({
      defines: { STEPS: 90, LIGHT_STEPS: 5 }, uniforms: this.uniforms,
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    });
    this.composite = new THREE.ShaderMaterial({
      uniforms: { uScene: { value: null }, uDepth: { value: null }, uClouds: { value: null }, uCloudSize: { value: new THREE.Vector2(1, 1) }, uFar: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: COMPOSITE, depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  setQuality({ steps, lightSteps, scale, enabled = true }) {
    this.enabled = enabled;
    this.scale = scale;
    Object.assign(this.material.defines, { STEPS: steps, LIGHT_STEPS: lightSteps });
    this.material.needsUpdate = true;
    if (this._w) this.setSize(this._w, this._h);
  }

  setSize(w, h) {
    this._w = w; this._h = h;
    const cw = Math.max(1, Math.round(w * this.scale)), ch = Math.max(1, Math.round(h * this.scale));
    this.target.setSize(cw, ch);
    this.composite.uniforms.uCloudSize.value.set(cw, ch);
  }

  update(time) {
    groundUniforms.uCloudCover.value = this.enabled ? this.cover : 0;
    groundUniforms.uCloudBase.value = this.base;
    const u = this.uniforms;
    u.uCloudBase.value = this.base; u.uCloudTop.value = this.top; u.uCloudCover.value = this.cover;
    u.uWind.value.set(time * 6, time * 2);
  }

  /** sceneTarget（含深度）→ output：雲與場景合成 */
  render(renderer, camera, sceneTarget, output) {
    const u = this.uniforms, c = this.composite.uniforms, m = groundUniforms.uOriginMod.value;
    c.uScene.value = sceneTarget.texture;
    c.uDepth.value = u.uDepth.value = sceneTarget.depthTexture;
    c.uFar.value = u.uFar.value = camera.far;
    u.uCamAlt.value = camera.position.y;
    u.uCamTile.value.set((m.x + camera.position.x) % TILE_PERIOD, (m.y + camera.position.z) % TILE_PERIOD);
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamRot.value.extractRotation(camera.matrixWorld);
    renderer.setRenderTarget(this.target);
    if (this.enabled && this.cover > 0.01) {
      this.quad.material = this.material;
      this.quad.render(renderer);
    } else {
      const old = renderer.getClearAlpha(), col = renderer.getClearColor(new THREE.Color());
      renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.setClearColor(col, old);
    }
    c.uClouds.value = this.target.texture;
    this.quad.material = this.composite;
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }
}
