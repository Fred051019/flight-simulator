/**
 * AirportBuilder.js — 機場：跑道、滑行道、停機坪、航廈或機庫、塔台與燈光
 *
 * 局部座標：起降跑道沿 -Z，原點在跑道頭內側 100 m；航廈在 side 所指的一側（1 右、-1 左）。
 * 預設為試飛場的 4,500 × 60 m 跑道；真實機場由 airportSpec() 依 GlobalAirportDatabase 產生。
 *
 * 跑道標線依 ICAO 樣式直接在著色器內以公尺計算，任何距離都清晰。
 * PAPI 依「攝影機相對燈組的仰角」決定紅白，與真實燈具相同：3° 下滑道上為兩白兩紅。
 */
import * as THREE from 'three';
import { sharedUniforms } from '../render/shaderPatches.js';
import { RUNWAY } from './terrainHeight.js';
import { toField } from './geoTerrain.js';
import { CLOUD_SHADOW_GLSL, groundUniforms, getDetailTexture } from './TerrainSystem.js';

const PAVEMENT_Y = 0.04;
const RUNWAY_Y = 0.06;
const PAPI_DISTANCE = 400;       // 距跑道頭（m），與瞄準點標線齊平

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; }
  return t;
}

const TRAINING = Object.freeze({ length: RUNWAY.length, width: RUNWAY.width, names: ['36', '18'], side: 1, strips: [], terminal: false, x: 0, z: 0, cos: 1, sin: 0, elevation: 0 });

/** 由機場資料與整平區（geoTerrain.airportField）產生建構參數 */
export function airportSpec(airport, field, frame) {
  const strips = airport.runways.slice(1).map((r) => {
    const a = toField(field, frame.toWorld(r.from.lat, r.from.lon)), b = toField(field, frame.toWorld(r.to.lat, r.to.lon));
    return { x: a.x, z: a.z, angle: Math.atan2(b.x - a.x, a.z - b.z), length: Math.hypot(b.x - a.x, b.z - a.z), width: r.width, names: [r.name, r.reverse] };
  });
  return { id: airport.id, length: field.length, width: airport.runway.width, names: [airport.runway.name, airport.runway.reverse], side: airport.side, strips, terminal: !airport.military, x: field.x, z: field.z, cos: field.cos, sin: field.sin, elevation: field.elevation };
}

/** 長平面須沿長邊細分，曲率才會與地形一致 */
function slab(x0, x1, z0, z1, y, seg = 60) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.max(1, Math.ceil((x1 - x0) / seg)), Math.max(1, Math.ceil((z1 - z0) / seg)));
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  return g;
}

function merge(geos) {
  const pos = [], nor = [], uv = [], idx = [];
  let base = 0;
  for (const g of geos) {
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array);
    const n = g.attributes.position.count;
    const ix = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    for (const i of ix) idx.push(i + base);
    base += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

/**
 * 鋪面材質；surface 為 GLSL，可改寫 col / rough / bump（bump 為 xz 斜率）
 * @param {number} layer 疊放次序：鋪面只比地面高幾公分，遠看時以深度偏移避免與地形交錯閃爍
 */
function pavementMaterial(surface, extra = {}, pars = '', layer = 1) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  m.customProgramCacheKey = () => `${layer}${surface}`;      // 各鋪面的著色器不同，不可共用編譯結果
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundUniforms, sharedUniforms, { uDetail: { value: getDetailTexture() } }, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uOriginMod;\nvarying vec2 vLocal;\nvarying vec2 vTile;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position.xz;\nvTile = ( modelMatrix * vec4( position, 1.0 ) ).xz + uOriginMod;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', /* glsl */`#include <clipping_planes_pars_fragment>
        uniform sampler2D uDetail;
        varying vec2 vLocal;
        varying vec2 vTile;
        ${CLOUD_SHADOW_GLSL}
        // 抗鋸齒的區間遮罩：a ≤ x ≤ b
        float band( float x, float a, float b ) {
          float w = max( fwidth( x ), 1e-4 );
          return clamp( ( x - a ) / w + 0.5, 0.0, 1.0 ) * clamp( ( b - x ) / w + 0.5, 0.0, 1.0 );
        }
        // 週期性條紋；太遠時改用平均覆蓋率，避免閃爍
        float stripes( float x, float period, float on ) {
          float w = fwidth( x ) / period;
          float f = fract( x / period ) * period;
          return mix( clamp( f / max( w * period, 1e-4 ) + 0.5, 0.0, 1.0 ) * clamp( ( on - f ) / max( w * period, 1e-4 ) + 0.5, 0.0, 1.0 ), on / period, smoothstep( 0.35, 0.8, w ) );
        }
        ${pars}`)
      .replace('#include <map_fragment>', /* glsl */`
        vec4 n1 = texture2D( uDetail, vLocal / 3.1 );
        vec4 n2 = texture2D( uDetail, vLocal.yx / 37.0 );
        vec4 n3 = texture2D( uDetail, vLocal / 410.0 );
        vec3 col; float rough = 0.9; vec2 bump = ( n1.rg - 0.498 ) * 0.22;
        ${surface}
        diffuseColor.rgb = col;`)
      .replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>\n#ifdef USE_LOGARITHMIC_DEPTH_BUFFER\ngl_FragDepth -= ${(layer * 1.1e-3).toFixed(6)} * logDepthBufFC * 0.5 * smoothstep( 15.0, 120.0, vFragDepth );\n#endif`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( mat3( viewMatrix ) * normalize( vec3( bump.x, 1.0, bump.y ) ) );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat cs = cloudShadow( vTile, 0.0 ); reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs;');
  };
  return m;
}

const RUNWAY_SURFACE = /* glsl */`
  float d0 = uStrip.x - vLocal.y;           // 距起點端
  float south = step( d0, uStrip.y * 0.5 );
  float d = south > 0.5 ? d0 : uStrip.y - d0; // 距較近的一端
  float x = south > 0.5 ? vLocal.x : -vLocal.x;                 // 面向進場方向時右側為正
  float ax = abs( x );

  // 瀝青：骨材、補丁色差、縱向施工縫、橫向溝槽
  col = mix( vec3( 0.050, 0.051, 0.053 ), vec3( 0.092, 0.090, 0.087 ), clamp( 0.5 + ( n2.b - 0.5 ) * 0.9 + ( n3.a - 0.5 ) * 1.2, 0.0, 1.0 ) );
  col *= 0.8 + 0.4 * n1.b;
  float near = 1.0 - smoothstep( 60.0, 260.0, length( vViewPosition ) );
  float seam = 1.0 - smoothstep( 0.0, 0.07, abs( fract( vLocal.x / 7.5 + 0.5 ) - 0.5 ) * 7.5 );
  col *= 1.0 - 0.35 * seam * near;
  bump.y += sin( vLocal.y * 165.0 ) * 0.10 * ( 1.0 - smoothstep( 8.0, 30.0, length( vViewPosition ) ) );
  rough = 0.86 + 0.1 * ( n1.b - 0.5 );
  col = mix( col, vec3( 0.05 ), 0.35 * exp( -pow( x / 9.0, 2.0 ) ) );

  // 標線
  float paint = 0.0;
  paint += band( ax, uStrip.z - 1.9, uStrip.z - 1.0 );                                                               // 邊線
  paint += band( ax, -1.0, 0.45 ) * stripes( d - 114.0, 60.0, 36.0 ) * step( 114.0, d );            // 中心線
  paint += band( d, 6.0, 42.0 ) * stripes( ax - 1.8, 3.36, 1.8 ) * band( ax, 1.7, min( uStrip.z - 2.8, 27.2 ) );         // 跑道頭「斑馬線」
  paint += band( d, 400.0, 460.0 ) * band( ax, 9.0, 18.0 );                                       // 瞄準點
  float tdz = 0.0;                                                                               // 接地區
  for ( int i = 1; i <= 6; i++ ) {
    if ( i == 3 ) continue;
    float s = float( i ) * 150.0, n = i <= 1 ? 3.0 : i <= 4 ? 2.0 : 1.0;
    tdz += band( d, s, s + 22.5 ) * band( ax, 9.0, 9.0 + n * 4.5 - 1.5 ) * ( 1.0 - stripes( ax - 12.0, 4.5, 1.5 ) );
  }
  paint += tdz;
  vec2 guv = vec2( x / 24.0 + 0.5, ( d - 54.0 ) / 44.0 );
  if ( guv.x > 0.0 && guv.x < 1.0 && guv.y > 0.0 && guv.y < 1.0 ) {
    guv.x = guv.x * 0.5 + ( south > 0.5 ? 0.0 : 0.5 );
    paint += texture2D( uGlyphs, guv ).r;
  }
  paint = clamp( paint, 0.0, 1.0 ) * ( 0.80 + 0.35 * ( n2.b - 0.3 ) );
  col = mix( col, vec3( 0.66, 0.66, 0.63 ), clamp( paint, 0.0, 1.0 ) );
  rough = mix( rough, 0.62, paint );

  // 胎痕：接地區沿起落架軌跡累積的橡膠，蓋在標線上
  float zone = exp( -pow( ( d - 470.0 ) / 230.0, 2.0 ) ) + 0.35 * exp( -pow( ( d - 900.0 ) / 420.0, 2.0 ) );
  float track = exp( -pow( ( ax - 4.6 ) / 2.3, 2.0 ) ) + 0.35 * exp( -pow( ax / 7.0, 2.0 ) );
  float streak = texture2D( uDetail, vec2( vLocal.x / 2.7, vLocal.y / 260.0 ) ).b * 0.65 + texture2D( uDetail, vec2( vLocal.x / 9.0, vLocal.y / 700.0 ) ).a * 0.6;
  float rubber = clamp( zone * track * ( 0.25 + 1.5 * smoothstep( 0.35, 0.85, streak ) ), 0.0, 0.92 );
  col = mix( col, vec3( 0.016 ), rubber );
  rough = mix( rough, 0.55, rubber );
`;

const CONCRETE_SURFACE = /* glsl */`
  col = mix( vec3( 0.30, 0.292, 0.272 ), vec3( 0.42, 0.408, 0.38 ), clamp( 0.5 + ( n2.b - 0.5 ) * 0.8 + ( n3.a - 0.5 ), 0.0, 1.0 ) );
  vec2 slabId = floor( vLocal / 7.5 );
  float h = fract( sin( dot( slabId, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float near = 1.0 - smoothstep( 150.0, 700.0, length( vViewPosition ) );
  col *= mix( 1.0, 0.88 + 0.24 * h, near ) * ( 0.88 + 0.24 * n1.b );
  vec2 j = abs( fract( vLocal / 7.5 ) - 0.5 ) * 7.5;
  col *= 1.0 - 0.5 * near * ( 1.0 - smoothstep( 0.0, 0.07, 3.75 - max( j.x, j.y ) ) );
  float oil = smoothstep( 0.72, 0.9, n2.a ) * 0.3;
  col *= 1.0 - oil;
`;

const LIGHT_VERT = /* glsl */`
attribute vec3 aSouth;      // 從南側看到的顏色
attribute vec3 aNorth;      // 從北側看到的顏色
attribute vec3 aInfo;       // 尺寸(m)、PAPI 角度(rad，0 為一般燈)、閃爍相位(<0 為恆亮)
uniform float uScale, uTime, uGain;
uniform vec2 uAxis;         // 跑道方位的 (sin, cos)
varying vec3 vColor;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 transformed = position;
  #include <project_vertex>
  #include <logdepthbuf_vertex>
  vec3 w = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vec3 toEye = cameraPosition - w;
  float dist = length( mvPosition.xyz );
  float behind = toEye.z * uAxis.y - toEye.x * uAxis.x;   // 視線在跑道軸上的分量：正值為從起點端看
  vColor = behind > 0.0 ? aSouth : aNorth;
  if ( aInfo.y > 0.0 ) {
    float ang = atan( toEye.y, length( toEye.xz ) );
    vColor = mix( vec3( 1.0, 0.03, 0.01 ), vec3( 1.0, 0.95, 0.85 ), smoothstep( -0.0006, 0.0006, ang - aInfo.y ) ) * step( 0.0, behind * aNorth.x );
  }
  if ( aInfo.z >= 0.0 ) vColor *= smoothstep( 0.06, 0.0, abs( fract( uTime * 2.0 ) - aInfo.z ) ) * 3.0;
  float px = aInfo.x * uScale / max( dist, 0.1 );
  gl_PointSize = clamp( px, 2.2, 42.0 );
  float fade = aInfo.y > 0.0 ? 1.0 / ( 1.0 + dist / 14000.0 ) : 1.0 / ( 1.0 + dist / 5000.0 );
  vColor *= uGain * fade * min( 1.0, 0.35 + px / 2.2 );
}`;
const LIGHT_FRAG = /* glsl */`
varying vec3 vColor;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float d = length( gl_PointCoord - 0.5 ) * 2.0;
  float a = smoothstep( 1.0, 0.0, d );
  gl_FragColor = vec4( vColor * ( a * a + 2.0 * smoothstep( 0.35, 0.1, d ) ), 1.0 );
}`;

export class AirportBuilder {
  /** @param {object} [spec] 見 airportSpec()；省略時為試飛場 */
  constructor(spec = TRAINING) {
    this.spec = spec;
    this.zStart = 100; this.zEnd = 100 - spec.length;
    this.group = new THREE.Group();
    this.group.name = `airport-${spec.id ?? 'training'}`;
    this.group.rotation.y = -Math.atan2(spec.sin, spec.cos);
    this.mirror = new THREE.Group();                 // 滑行道與建築：以鏡射決定在跑道哪一側
    this.mirror.scale.x = spec.side;
    this.group.add(this.mirror);
    this._buildPavement();
    this._buildBuildings();
    this._buildLights();
    this.group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  }

  _buildPavement() {
    // 跑道編號：數字在上、L/C/R 在下（靠近跑道頭），從進場方向看為正
    const glyphs = (names) => canvasTexture(512, 512, (c, w, h) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff'; c.font = '900 200px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      names.forEach((s, i) => {
        const [, digits, letter] = s.match(/^(\d+)([LCR]?)$/);
        for (const [text, y] of letter ? [[digits, 0.27], [letter, 0.77]] : [[digits, 0.77]]) { c.save(); c.translate(w * (0.25 + 0.5 * i), h * y); c.scale(0.92, 1.18); c.fillText(text, 0, 0); c.restore(); }
      });
    });
    const strip = (length, width, start, names) => {
      const m = new THREE.Mesh(slab(-width / 2, width / 2, start - length, start, RUNWAY_Y), pavementMaterial(RUNWAY_SURFACE, { uGlyphs: { value: glyphs(names) }, uStrip: { value: new THREE.Vector3(start, length, width / 2) } }, 'uniform sampler2D uGlyphs; uniform vec3 uStrip;', 4));
      m.name = `runway-${names[0]}`;
      return m;
    };
    const { zStart, zEnd } = this, hw = this.spec.width / 2, runway = strip(this.spec.length, this.spec.width, zStart, this.spec.names);
    this.strips = this.spec.strips.map((s, i) => {
      const g = new THREE.Group(), shoulder = new THREE.Mesh(slab(-s.width / 2 - 7.5, s.width / 2 + 7.5, -s.length - 60, 60, PAVEMENT_Y - 0.02), pavementMaterial(CONCRETE_SURFACE)), m = strip(s.length, s.width, 0, s.names);
      m.position.y = -0.008 * (i + 1);                    // 交叉跑道略為錯開高度
      g.position.set(s.x, 0, s.z); g.rotation.y = -s.angle; g.add(shoulder, m);
      return g;
    });
    for (const g of this.strips) this.group.add(g);

    const strips = [
      slab(-hw - 7.5, hw + 7.5, zEnd - 60, zStart + 60, PAVEMENT_Y),       // 道肩與跑道端
      slab(178, 208, zEnd + 5, zStart - 5, PAVEMENT_Y),                     // 平行滑行道
      slab(300, 660, -2900, -1300, PAVEMENT_Y),                            // 停機坪
    ];
    this.connectors = [zStart - 20, ...[-900, -2100, -3300].filter((z) => z > zEnd + 350), zEnd + 20];
    for (const z of this.connectors) strips.push(slab(hw, 180, z - 15, z + 15, PAVEMENT_Y));
    for (const z of [-1500, -2100, -2700]) strips.push(slab(206, 302, z - 15, z + 15, PAVEMENT_Y));
    const pavement = new THREE.Mesh(merge(strips), pavementMaterial(CONCRETE_SURFACE));

    const y = PAVEMENT_Y + 0.03, line = 0.3;
    const lines = [slab(193 - line, 193 + line, zEnd + 20, zStart - 20, y)];
    for (const z of this.connectors) lines.push(slab(hw + 2, 193, z - line, z + line, y));
    for (const z of [-1500, -2100, -2700]) lines.push(slab(193, 430, z - line, z + line, y));
    lines.push(slab(430 - line, 430 + line, -2820, -1380, y));
    // 停機位：機鼻朝航廈（+x）
    this.gates = Array.from({ length: this.spec.terminal ? 12 : 10 }, (_, i) => ({ x: this.spec.terminal ? 628 : 610, z: this.spec.terminal ? -2800 + i * 127 : -2750 + i * 150 }));
    for (const g of this.gates) lines.push(slab(430, g.x, g.z - line, g.z + line, y), slab(g.x - 6, g.x - 5.2, g.z - 5, g.z + 5, y));
    const yellow = new THREE.Mesh(merge(lines), pavementMaterial('col = vec3( 0.55, 0.36, 0.03 ) * ( 0.75 + 0.5 * n2.b ); rough = 0.7;', {}, '', 3));
    this.group.add(runway);
    this.mirror.add(pavement, yellow);
  }

  _buildBuildings() {
    const wall = canvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#aeb4b8'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 32; i++) { c.fillStyle = i % 2 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.14)'; c.fillRect(i * 8, 0, 4, h); }
      for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(70,60,50,${0.05 * Math.random()})`; c.fillRect(Math.random() * w, 0, 3 + Math.random() * 8, h); }
    }, true);
    wall.repeat.set(0.08, 0.08);
    const door = canvasTexture(512, 256, (c, w, h) => {
      c.fillStyle = '#7d8891'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#75808a' : '#828d96'; c.fillRect((i * w) / 8, 0, w / 8, h);
        c.fillStyle = '#2a3036'; c.fillRect((i * w) / 8, 0, 3, h);
        c.fillStyle = '#28343e'; c.fillRect((i * w) / 8 + 12, 40, w / 8 - 24, 26);
        c.fillStyle = 'rgba(0,0,0,.18)'; for (let k = 90; k < h; k += 22) c.fillRect((i * w) / 8, k, w / 8, 3);
      }
      c.fillStyle = '#c9a227'; c.fillRect(0, h - 12, w, 12);
    }, true);
    const glassTex = canvasTexture(256, 128, (c, w, h) => {
      c.fillStyle = '#1c2a35'; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { c.fillStyle = `hsl(205 30% ${14 + Math.random() * 16}%)`; c.fillRect(i * 16 + 1, j * 32 + 2, 14, 27); }
    }, true);
    const mWall = new THREE.MeshStandardMaterial({ map: wall, roughness: 0.6, metalness: 0.35 });
    const mDoor = new THREE.MeshStandardMaterial({ map: door, roughness: 0.55, metalness: 0.3 });
    const mGlass = new THREE.MeshStandardMaterial({ map: glassTex, roughness: 0.12, metalness: 0.5 });
    mGlass.emissive.setRGB(1, 0.72, 0.42); mGlass.emissiveMap = glassTex; mGlass.emissiveIntensity = 0;
    const mConc = new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 0.9 });
    const mTrim = new THREE.MeshStandardMaterial({ color: 0x3d4a56, roughness: 0.6, metalness: 0.3 });
    const add = (g, m, x, y, z, ry = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true;
      this.mirror.add(o);
      return o;
    };

    /* 機庫：拱形屋頂，大門朝西面向停機坪 */
    const arch = (w, side, rise) => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0); s.lineTo(-w / 2, side);
      for (let i = 1; i < 24; i++) { const t = (i / 24) * Math.PI; s.lineTo((-Math.cos(t) * w) / 2, side + Math.sin(t) * rise); }
      s.lineTo(w / 2, side); s.lineTo(w / 2, 0);
      return s;
    };
    const W = 78, D = 70, side = 13, rise = 10;
    const shell = new THREE.ExtrudeGeometry(arch(W, side, rise), { depth: D, bevelEnabled: false });
    const frame = new THREE.ExtrudeGeometry(arch(W + 2.4, side + 0.6, rise + 0.6), { depth: 2.5, bevelEnabled: false });
    this.nightGlass = mGlass;
    if (this.spec.terminal) this._buildTerminal(add, { mGlass, mConc, mTrim, mWall });
    for (let i = 0; i < (this.spec.terminal ? 0 : 6); i++) {
      const z = -2790 + i * 138, x = 672;
      add(shell, mWall, x, 0, z, Math.PI / 2);                // 局部 +z（深度）轉向 +x
      add(frame, mTrim, x - 1, 0, z, Math.PI / 2);
      const open = i % 3 === 1;                               // 部分機庫大門半開
      const dw = open ? 22 : 34;
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.8, side - 0.8, dw), mDoor, x - 1.3, (side - 0.8) / 2, z + s * (open ? 24 : 17));
      if (open) {
        const glow = new THREE.Mesh(new THREE.PlaneGeometry(26, side - 1.4), new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.9 }));
        glow.position.set(x - 1.2, (side - 1.4) / 2, z); glow.rotation.y = -Math.PI / 2;
        this.mirror.add(glow);
      }
    }

    /* 塔台 */
    const tz = -1180, tx = 420;
    add(new THREE.CylinderGeometry(4.2, 5.6, 44, 20), mConc, tx, 22, tz);
    add(new THREE.CylinderGeometry(9, 5, 4, 20), mConc, tx, 45.5, tz);
    add(new THREE.CylinderGeometry(9.8, 8.2, 5.5, 20, 1, true), mGlass, tx, 50.2, tz);
    add(new THREE.CylinderGeometry(10.6, 10.6, 1, 20), mTrim, tx, 53.4, tz);
    add(new THREE.CylinderGeometry(0.15, 0.3, 14, 6), mTrim, tx, 60, tz);
    add(new THREE.BoxGeometry(46, 9, 26), mConc, tx + 6, 4.5, tz + 14);

    /* 航廈與附屬建築 */
    if (!this.spec.terminal) {
      add(new THREE.BoxGeometry(34, 16, 240), mGlass, 700, 8, -1010);
      add(new THREE.BoxGeometry(40, 1.6, 250), mTrim, 700, 16.8, -1010);
    }
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(24 + (i % 3) * 8, 7 + (i % 2) * 4, 30), mConc, 790, 4, -2700 + i * 260);
    for (let i = 0; i < 4; i++) add(new THREE.CylinderGeometry(11, 11, 12, 28), mConc, 800, 6, -3150 - i * 34);

    /* 停機坪高桿燈 */
    this.masts = [];
    for (let z = -2850; z <= -1350; z += 250) {
      add(new THREE.CylinderGeometry(0.25, 0.45, 26, 8), mTrim, 645, 13, z);
      add(new THREE.BoxGeometry(1, 1.2, 5), mTrim, 645, 26, z);
      this.masts.push([644, 26, z]);
    }
  }

  /** 航廈：弧形屋頂的長廊、中央大廳與每個機門的空橋 */
  _buildTerminal(add, { mGlass, mConc, mTrim, mWall }) {
    const z0 = this.gates[0].z - 60, z1 = this.gates.at(-1).z + 60, mid = (z0 + z1) / 2, len = z1 - z0;
    const arc = (w, base, rise, depth) => {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0); s.lineTo(-w / 2, base);
      for (let i = 1; i < 16; i++) { const t = i / 16; s.lineTo(-w / 2 + w * t, base + Math.sin(t * Math.PI) * rise); }
      s.lineTo(w / 2, base); s.lineTo(w / 2, 0);
      return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    };
    const glassScale = mGlass.map; glassScale.repeat.set(0.03, 0.06);
    add(arc(44, 13, 6, len), mGlass, 694, 0, z0);
    add(arc(47, 14, 6.2, len), mWall, 694, 0.4, z0).scale.set(1, 1, 1);
    // 屋頂蓋住玻璃上緣：把外殼下半部藏進玻璃體
    this.mirror.children.at(-1).position.y = 5.2;
    add(arc(120, 20, 14, 300), mGlass, 770, 0, mid - 150);
    add(arc(128, 21, 14.5, 310), mWall, 770, 6.5, mid - 155);
    add(new THREE.BoxGeometry(150, 9, 420), mConc, 905, 4.5, mid);
    for (const g of this.gates) {
      add(new THREE.BoxGeometry(5, 5, 5), mConc, 668, 6.5, g.z - 17);
      const b = add(new THREE.BoxGeometry(50, 3.2, 3.4), mWall, 646, 6.4, g.z - 12.5);   // 空橋
      b.rotation.y = -0.17;
      add(new THREE.CylinderGeometry(0.7, 0.9, 5, 10), mTrim, 632, 2.5, g.z - 9.9);
      add(new THREE.BoxGeometry(6, 2.6, 2.4), mTrim, 612, 1.5, g.z + 13);                   // 地勤車輛
      add(new THREE.BoxGeometry(9, 3.2, 2.6), mConc, 596, 1.8, g.z - 15);
    }
  }

  _buildLights() {
    const L = [];
    const white = [1, 0.93, 0.78], green = [0.05, 1, 0.3], red = [1, 0.04, 0.02], yellow = [1, 0.62, 0.08], blue = [0.08, 0.25, 1], off = [0, 0, 0];
    const put = (x, y, z, south, north = south, size = 0.9, papi = 0, phase = -1) => L.push({ x, y, z, south, north, size, papi, phase });
    const { zStart, zEnd } = this, { width, length, side } = this.spec, hw = width / 2;
    for (let d = 0; d <= length; d += 60) {                    // 邊燈，末端 600 m 為黃色
      for (const s of [-1, 1]) put(s * (hw + 1.5), 0.45, zStart - d, d > length - 600 ? yellow : white, d < 600 ? yellow : white);
    }
    for (let d = 30; d < length; d += 30) {                    // 中心線燈，末端轉紅白相間、全紅
      const far = (r) => (r < 300 ? red : r < 900 && Math.round(r / 30) % 2 ? red : white);
      put(0, 0.12, zStart - d, far(length - d), far(d), 0.45);
    }
    for (let x = -hw; x <= hw; x += 3) {                       // 跑道頭（綠）與跑道末端（紅）
      put(x, 0.3, zStart + 1, green, red);
      put(x, 0.3, zEnd - 1, red, green);
    }
    for (const [z0, dir] of [[zStart, 1], [zEnd, -1]]) {       // 進場燈：中線、300 m 橫排、順序閃光
      for (let d = 30; d <= 900; d += 30) {
        const [s, n] = dir > 0 ? [white, off] : [off, white];
        for (const x of [-1.5, 0, 1.5]) put(x, 0.8, z0 + dir * d, s, n, 0.9);
        if (d === 300) for (let x = -15; x <= 15; x += 2.5) put(x, 0.8, z0 + dir * d, s, n, 0.9);
        if (d > 300) put(0, 1.0, z0 + dir * d, dir > 0 ? white : off, dir > 0 ? off : white, 2.2, 0, 1 - d / 900);
      }
      // PAPI：位於進場方向左側，外側 2°30' → 內側 3°30'
      for (let i = 0; i < 4; i++) {
        const angle = ((2.5 + (i * 1) / 3) * Math.PI) / 180;
        put(-dir * (hw + 15 + (3 - i) * 9), 0.9, z0 - dir * PAPI_DISTANCE, white, [dir, 0, 0], 2.6, angle);
      }
    }
    for (let z = zStart - 5; z > zEnd; z -= 60) for (const x of [176, 210]) put(side * x, 0.35, z, blue, blue, 0.6);
    for (const m of this.masts) put(side * m[0], m[1], m[2], [1, 0.9, 0.7], undefined, 1.6);
    put(side * 420, 67, -1180, red, red, 1.6);

    const n = L.length, g = new THREE.BufferGeometry();
    const attr = (name, f) => g.setAttribute(name, new THREE.Float32BufferAttribute(L.flatMap(f), 3));
    attr('position', (l) => [l.x, l.y, l.z]);
    attr('aSouth', (l) => l.south);
    attr('aNorth', (l) => l.north);
    attr('aInfo', (l) => [l.size, l.papi, l.phase]);
    this.lightUniforms = { uAxis: { value: new THREE.Vector2(this.spec.sin, this.spec.cos) }, uScale: { value: 1000 }, uTime: { value: 0 }, uGain: { value: 2 } };
    this.lights = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: this.lightUniforms, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.lights.frustumCulled = false;
    this.lightCount = n;

    // PAPI 燈箱
    const box = new THREE.BoxGeometry(2.4, 0.7, 1.2), mat = new THREE.MeshStandardMaterial({ color: 0xb5521c, roughness: 0.7 });
    for (const l of L) if (l.papi) { const m = new THREE.Mesh(box, mat); m.position.set(l.x, 0.45, l.z - 0.75 * l.north[0]); this.group.add(m); }
    this.group.add(this.lights);
  }

  /** @param sunElevation 太陽高度角（度），越暗燈光越亮 */
  update(origin, eye, time, camera, pixelHeight, sunElevation = 45) {
    // 高空俯瞰時深度精度不足以分辨 5 cm 的鋪面厚度，隨視角高度微幅抬升（3,000 m 時約 0.27 m）
    const s = this.spec, away = Math.hypot(eye.x - s.x - s.sin * 2150, eye.z - s.z + s.cos * 2150);
    this.group.position.set(s.x - origin.x, s.elevation + Math.min(2, Math.max(0, eye.y - s.elevation - 300) * 1e-4), s.z - origin.z);
    this.group.visible = away < 90000;
    this.mirror.visible = away < 45000;
    this.lightUniforms.uTime.value = time % 1000;
    this.lightUniforms.uScale.value = pixelHeight * camera.projectionMatrix.elements[5] * 0.5;
    this.lightUniforms.uGain.value = sunElevation < 12 ? 4.5 : 2.4;
    this.nightGlass.emissiveIntensity = sunElevation < 12 ? 0.55 : 0;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); } });
  }
}
