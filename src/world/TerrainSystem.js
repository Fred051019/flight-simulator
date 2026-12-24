/**
 * TerrainSystem.js — 以四元樹 LOD 動態更新的程序化地形
 *
 *  - 高度來自 terrainHeight.js 的 getGroundHeight(x, z)，畫面與物理用同一個函式。
 *  - 水域的網格頂點放在水面上，水深、河道距離與湖岸距離由頂點屬性傳入，水色、波紋與岸線逐像素計算，
 *    遠處網格比河寬還粗時，河道仍保持連續。
 *  - 每個區塊的頂點以區塊角落為原點，位置 = 區塊世界座標 −  浮動原點（64 位元相減），
 *    送進 GPU 的數值永遠很小，Mach 10 飛離數千公里也不會抖動。
 *  - 頂點在相鄰兩級 LOD 間連續變形（geomorph），切換時不跳動。
 *  - 區塊在 Web Worker 生成，主執行緒只負責上傳；瀏覽器不允許 Worker 時退回主執行緒並限制每幀時間。
 *  - setRegion() 切換到真實地球：高度改查 geoTerrain，顏色與水域改用 GeoImagery 的衛星影像。
 *  - 子區塊未備妥前沿用上一級，不會破洞；依飛行方向提前生成前方區塊。
 */
import * as THREE from 'three';
import { EARTH_RADIUS, sharedUniforms } from '../render/shaderPatches.js';
import { N, S, allocate, buildChunk } from './chunkBuilder.js';
import { RouteFrame } from './geodesy.js';
import { terrainElevation, surface, simplex2, airfieldDistance, getRegion, setRegion, WATER_LEVEL } from './terrainHeight.js';

export { getGroundHeight, getWaterHeight, getSurfaceHeight, groundHeightNED, isWater, RUNWAY, AIRFIELD, WATER_LEVEL } from './terrainHeight.js';

const LEAF = 320;                // 最細區塊邊長（m），格距 6.7 m，峽谷岩壁才夠細緻
const LEVELS = 11;               // 最粗區塊邊長 = 320·2^11 ≈ 655 km
const SPLIT = 1.9;               // 距離 < SPLIT × 邊長時細分
const LITE_SPLIT = 1.35;         // 手機：三角形約減半
export const TILE_PERIOD = 49152; // 細節貼圖座標的共同週期（m）

function buildIndex() {
  const idx = new Uint16Array((S - 1) * (S - 1) * 6);
  let k = 0;
  for (let j = 0; j < S - 1; j++) {
    for (let i = 0; i < S - 1; i++) {
      const a = j * S + i, b = a + 1, c = a + S, d = c + 1;
      if ((i + j) & 1) { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
      else { idx[k++] = a; idx[k++] = c; idx[k++] = d; idx[k++] = a; idx[k++] = d; idx[k++] = b; }
    }
  }
  return new THREE.BufferAttribute(idx, 1);
}

class Chunk {
  constructor(index, material) {
    const g = (this.geometry = new THREE.BufferGeometry());
    const d = (this.data = allocate());
    g.setIndex(index);
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3));
    g.setAttribute('aMorph', new THREE.BufferAttribute(d.mor, 4)); // 上一級 LOD 的 (高度, 法線 x, 法線 z)，w 為區塊邊長
    g.setAttribute('aSurf', new THREE.BufferAttribute(d.surf, 4)); // 未套水面的高度、峽谷、荒漠 + 鹽湖、開闊度
    g.setAttribute('aRiver', new THREE.BufferAttribute(d.riv, 3)); // 到河道中心的有號距離、河道半寬、到湖岸的距離（m）
    g.setAttribute('aGeo', new THREE.BufferAttribute(d.geo, 2)); // 相對經度、緯度
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false; // 曲率會移動頂點，改由 TerrainSystem 自行剔除
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
  }

  /** 換上算好的頂點，回傳換下來的陣列供重複使用 */
  fill(data, min, max) {
    const g = this.geometry.attributes, old = this.data;
    this.data = data; this.min = min; this.max = max; this.uploaded = false;
    for (const [name, k] of [['position', 'pos'], ['normal', 'nor'], ['aMorph', 'mor'], ['aSurf', 'surf'], ['aRiver', 'riv'], ['aGeo', 'geo']]) { g[name].array = data[k]; g[name].needsUpdate = true; }
    return old;
  }
}

/* ───────── 細節貼圖：可重複拼接的噪聲，RG = 法線斜率、B = 高度、A = 另一組噪聲 ───────── */

export function tileableNoise(size, period, seed) {
  // 週期性梯度噪聲：多層相加後仍可無縫拼接
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0;
  for (let o = 0, p = period; p <= size / 4 && o < 6; o++, p *= 2) {
    const ang = new Float32Array(p * p);
    for (let i = 0; i < p * p; i++) {
      const s = Math.sin((i + 1) * 127.1 + seed * 311.7 + o * 74.7) * 43758.5453;
      ang[i] = (s - Math.floor(s)) * Math.PI * 2;
    }
    const cell = size / p;
    for (let y = 0; y < size; y++) {
      const fy = y / cell, j = Math.floor(fy), ty = fy - j, uy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      for (let x = 0; x < size; x++) {
        const fx = x / cell, i = Math.floor(fx), tx = fx - i, ux = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
        const d = (a, b) => {
          const t = ang[((j + b) % p) * p + ((i + a) % p)];
          return Math.cos(t) * (tx - a) + Math.sin(t) * (ty - b);
        };
        const top = d(0, 0) + (d(1, 0) - d(0, 0)) * ux, bot = d(0, 1) + (d(1, 1) - d(0, 1)) * ux;
        out[y * size + x] += amp * (top + (bot - top) * uy);
      }
    }
    norm += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, (out[i] / norm) * 2.6));
  return out;
}

let detailTexture = null;
export function getDetailTexture(anisotropy = 8) {
  if (detailTexture) return detailTexture;
  const n = 512;
  const h = tileableNoise(n, 6, 1), k = tileableNoise(n, 4, 2);
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)];
      const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
      data[i * 4] = Math.max(0, Math.min(255, 127.5 - dx * 700));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 - dy * 700));
      data[i * 4 + 2] = 127.5 + h[i] * 127;
      data[i * 4 + 3] = 127.5 + k[i] * 127;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return (detailTexture = t);
}

/* ───────── 材質 ───────── */

/** 體積雲投在地面的影子；uWeather 由 AtmosphereSky 提供 */
export const CLOUD_SHADOW_GLSL = /* glsl */`
uniform sampler2D uWeather;
uniform float uCloudCover;
uniform float uCloudBase;
float cloudShadow( vec2 tilePos, float alt ) {
  vec2 p = tilePos + uSunDirW.xz / max( uSunDirW.y, 0.12 ) * max( uCloudBase + 400.0 - alt, 0.0 );
  float w = texture2D( uWeather, p / ${TILE_PERIOD}.0, 1.5 ).r;
  float s = smoothstep( 1.0 - uCloudCover, 1.0 - uCloudCover + 0.22, w );
  return 1.0 - 0.72 * s * step( 0.02, uSunDirW.y );
}
`;

/** 地形與機場共用的 uniform */
export const groundUniforms = {
  uOriginMod: { value: new THREE.Vector2() },   // 浮動原點對 TILE_PERIOD 取餘數
  uWeather: { value: null },
  uCloudCover: { value: 0 },
  uCloudBase: { value: 1500 },
};

const TERRAIN_COLOR = /* glsl */`
  vec3 tn = normalize( vTerrN );
  float alt = vTerr.y;
  vec2 tp = vTerr.xz;
  float raw = vSurf.x, canyon = vSurf.y, desert = clamp( vSurf.z, 0.0, 1.0 ), salt = clamp( vSurf.z - 1.0, 0.0, 1.0 );
  vec4 d1 = texture2D( uDetail, tp / 24.0 );
  vec4 d2 = texture2D( uDetail, tp.yx / 192.0 );
  vec4 d3 = texture2D( uDetail, tp / 1536.0 );
  vec4 d4 = texture2D( uDetail, tp.yx / 12288.0 );
  float slope = 1.0 - tn.y;
  // 陡壁改用側面投影，貼圖才不會被拉長
  float facing = smoothstep( 0.35, 0.65, tn.x * tn.x / max( tn.x * tn.x + tn.z * tn.z, 1e-4 ) );
  vec2 wallUv = vec2( mix( tp.x, tp.y, facing ), alt );
  vec4 w2 = texture2D( uDetail, wallUv / vec2( 96.0, 192.0 ) );
  #ifdef LITE
  vec4 w1 = w2;
  // 分支內的貼圖讀取沒有可靠的導數，改用預先算好的 mip：LOD( 貼圖週期 )
  float pxm = max( length( dFdx( vTerr ) ), length( dFdy( vTerr ) ) ) * 512.0;
  #define LOD( period ) max( log2( pxm / ( period ) ), 0.0 )
  #define DETAIL( uv, period ) textureLod( uDetail, uv, LOD( period ) )
  #else
  vec4 w1 = texture2D( uDetail, wallUv / 24.0 );
  #define DETAIL( uv, period ) texture2D( uDetail, uv )
  #endif
  float steep = smoothstep( 0.25, 0.5, slope );
  float fineB = mix( d1.b, w1.b, steep );
  #ifdef LITE
  d2 = mix( d2, d3, 0.8 * smoothstep( 900.0, 4500.0, length( vViewPosition ) ) );
  #else
  d2 = mix( d2, texture2D( uDetail, tp.yx / 768.0 ), smoothstep( 900.0, 4500.0, length( vViewPosition ) ) );
  #endif
  float nMid = d2.b + d3.b - 1.0, nBig = d3.a + d4.b - 1.0;

  float water = ( 1.0 - smoothstep( -0.5, -0.05, raw ) ) * ( 1.0 - smoothstep( 0.02, 0.12, slope ) );
  // 河道：由有號距離的梯度得到流向；梯度異常大代表內插跨越兩條河之間，不是真的河道
  vec2 tdx = dFdx( tp ), tdy = dFdy( tp );
  float det = tdx.x * tdy.y - tdx.y * tdy.x, rdx = dFdx( vRiver.x ), rdy = dFdy( vRiver.x );
  vec2 rg = vec2( tdy.y * rdx - tdx.y * rdy, tdx.x * rdy - tdy.x * rdx ) / ( abs( det ) < 1e-7 ? 1e-7 : det );
  float valid = 1.0 - smoothstep( 1.9, 2.8, length( rg ) );
  float half_ = max( vRiver.y, 1.0 ), bank = abs( vRiver.x ) - half_, rpx = max( abs( rdx ) + abs( rdy ), 1.0 );
  float river = ( 1.0 - smoothstep( -0.7 * rpx, 0.7 * rpx, bank ) ) * min( 1.0, 2.2 * half_ / rpx ) * valid * step( vRiver.y, 900.0 );
  float lpx = max( fwidth( vRiver.z ), 1.0 ), lake = 1.0 - smoothstep( -0.7 * lpx, 0.7 * lpx, vRiver.z );
  river *= 1.0 - lake;
  vec2 flow = vec2( rg.y, -rg.x ) / max( length( rg ), 0.2 );
  float inland = max( river, lake );
  float depth = mix( max( -raw, 0.0 ), mix( ( 1.6 + half_ * 0.045 ) * max( 1.0 - vRiver.x * vRiver.x / ( half_ * half_ ), 0.0 ), 0.5 - vRiver.z * 0.09, lake ), inland );
  float rock = smoothstep( 0.10, 0.24, slope + nMid * 0.07 );
  float snow = smoothstep( 1450.0, 2100.0, alt + nBig * 700.0 + nMid * 350.0 ) * ( 1.0 - smoothstep( 0.36, 0.60, slope + nMid * 0.08 ) ) * ( 1.0 - canyon );
  float alpine = smoothstep( 1100.0, 1900.0, alt + nBig * 500.0 );
  float forest = smoothstep( 0.02, 0.16, nBig * 0.7 + nMid * 0.35 + smoothstep( 40.0, 260.0, alt ) * 0.35 - 0.12 ) * ( 1.0 - alpine ) * ( 1.0 - smoothstep( 0.15, 0.6, desert ) );

  // 翠綠山坡
  vec3 grass = mix( vec3( 0.060, 0.115, 0.030 ), vec3( 0.135, 0.150, 0.055 ), clamp( 0.5 + nBig * 0.9 + nMid * 0.5, 0.0, 1.0 ) );
  // 192 m 貼圖在遠處會露出重複格線，逐漸換成大尺度
  vec3 col = mix( grass, mix( vec3( 0.022, 0.044, 0.016 ), vec3( 0.045, 0.070, 0.022 ), d2.b ), forest );
  col = mix( col, vec3( 0.17, 0.155, 0.115 ), alpine * 0.8 );
  // 沙漠金沙：大尺度色差加風紋
  vec3 sand = mix( vec3( 0.40, 0.255, 0.115 ), vec3( 0.56, 0.40, 0.205 ), clamp( 0.5 + nBig * 0.8 + nMid * 0.6, 0.0, 1.0 ) );
  sand = mix( sand, vec3( 0.20, 0.155, 0.075 ), 0.45 * smoothstep( 0.52, 0.8, d1.a * 0.5 + d3.b * 0.5 ) * ( 1.0 - canyon ) );  // 稀疏灌叢
  col = mix( col, sand, smoothstep( 0.2, 0.8, desert + nMid * 0.35 ) );
  // 鹽湖：灰白鹽殼與龜裂
  float crack = smoothstep( 0.06, 0.0, abs( d1.a - 0.5 ) ) * ( 1.0 - smoothstep( 150.0, 700.0, length( vViewPosition ) ) );
  vec3 saltCol = mix( vec3( 0.42, 0.36, 0.275 ), vec3( 0.62, 0.575, 0.49 ), clamp( 0.5 + nBig * 1.1 + nMid * 0.5, 0.0, 1.0 ) ) * ( 1.0 - 0.28 * crack );
  col = mix( col, saltCol, smoothstep( 0.25, 0.75, salt + nMid * 0.3 ) );

  // 灰白花崗岩
  vec3 granite = mix( vec3( 0.155, 0.150, 0.148 ), vec3( 0.40, 0.385, 0.365 ), clamp( 0.45 + nMid * 0.8 + ( w2.b - 0.5 ) * 0.9, 0.0, 1.0 ) );
  granite = mix( granite, sand * 0.62, desert * ( 1.0 - canyon ) * ( 1.0 - alpine ) );
  // 深紅峽谷岩壁：水平岩層依海拔排列，帶垂直水痕
  vec3 red = vec3( 0.0 ), mesa = vec3( 0.0 );
  #ifdef LITE
  if ( canyon > 0.003 )
  #endif
  {
  float bed = alt + ( d3.b - 0.5 ) * 26.0 + ( w2.a - 0.5 ) * 9.0;
  float s1 = DETAIL( vec2( bed / 610.0, 0.37 ), 610.0 ).b, s2 = DETAIL( vec2( bed / 97.0, 0.71 ), 97.0 ).b;
  red = mix( vec3( 0.235, 0.062, 0.030 ), vec3( 0.46, 0.170, 0.075 ), smoothstep( 0.25, 0.75, s1 ) );
  red = mix( red, vec3( 0.60, 0.36, 0.20 ), 0.75 * smoothstep( 0.62, 0.78, s2 ) );
  red = mix( red, vec3( 0.125, 0.040, 0.026 ), 0.6 * smoothstep( 0.36, 0.22, s2 ) );
  red *= 0.78 + 0.44 * DETAIL( vec2( wallUv.x / 41.0, alt / 900.0 ), 41.0 ).b;
  mesa = mix( vec3( 0.36, 0.165, 0.085 ), sand, 0.35 + 0.4 * d2.b );
  }
  col = mix( col, mesa, canyon );
  col = mix( col, mix( granite, red, canyon ), max( rock, 0.0 ) );

  // 河谷：沖積平原的翠綠草地與水邊沙洲
  float lush = ( 1.0 - smoothstep( 120.0, 950.0, bank + nMid * 420.0 ) ) * ( 1.0 - alpine ) * ( 1.0 - canyon ) * ( 1.0 - smoothstep( 0.10, 0.25, slope ) );
  col = mix( col, mix( vec3( 0.050, 0.125, 0.026 ), vec3( 0.105, 0.165, 0.040 ), d2.b ), lush * 0.88 );
  float shoal = ( 1.0 - smoothstep( 6.0, 34.0, min( bank, vRiver.z ) + ( d2.a - 0.5 ) * 60.0 ) ) * valid;
  col = mix( col, mix( vec3( 0.42, 0.37, 0.27 ), vec3( 0.30, 0.29, 0.27 ), alpine ), shoal * 0.8 );
  // 海灘
  col = mix( col, vec3( 0.60, 0.48, 0.29 ), ( 1.0 - smoothstep( 1.8, 7.5, raw + nMid * 3.0 ) ) * ( 1.0 - salt ) * ( 1.0 - rock ) * step( desert, 0.98 ) );
  col *= 0.72 + 0.56 * mix( 0.5, fineB, 0.8 );
  col = mix( col, vec3( 0.80, 0.84, 0.9 ), snow );
  #ifdef GEO
  // 真實地球：衛星影像由粗到細疊合，近處以噪聲補足影像解析度以下的紋理
  vec4 sat = texture2D( uMacro, geoUv( uBoxM ) );
  float close = 0.0, k;
  // uGeoSide：0 只看起飛端、1 只看目的端、2 兩端都近（短航線）
  if ( uGeoSide != 1 ) {
  k = geoEdge( uBoxFA ); sat = mix( sat, texture2D( uFarA, geoUv( uBoxFA ) ), k ); close = max( close, 0.5 * k );
  }
  if ( uGeoSide != 0 ) {
  k = geoEdge( uBoxFB ); sat = mix( sat, texture2D( uFarB, geoUv( uBoxFB ) ), k ); close = max( close, 0.5 * k );
  }
  if ( uGeoSide != 1 ) {
  k = geoEdge( uBoxNA ); sat = mix( sat, texture2D( uNearA, geoUv( uBoxNA ) ), k ); close = max( close, k );
  }
  if ( uGeoSide != 0 ) {
  k = geoEdge( uBoxNB ); sat = mix( sat, texture2D( uNearB, geoUv( uBoxNB ) ), k ); close = max( close, k );
  }
  float field = clamp( vSurf.z - 1.0, 0.0, 1.0 );
  salt = 0.0;
  // 雪線：1,800 m，高緯度較低；熱帶與乾燥高原（影像偏黃褐）較高。陡壁露出花崗岩
  float lat = abs( vGeo.y ), snowLine = 1800.0 + 110.0 * max( 22.0 - lat, 0.0 ) - 44.0 * max( lat - 45.0, 0.0 ) + 1100.0 * smoothstep( 0.03, 0.13, sat.r - sat.b );
  float high = smoothstep( snowLine - 900.0, snowLine - 100.0, alt );
  snow = smoothstep( snowLine - 100.0, snowLine + 900.0, alt + nBig * 700.0 + nMid * 420.0 + ( 0.16 - slope ) * 1500.0 ) * ( 1.0 - smoothstep( 0.22, 0.42, slope + nMid * 0.10 ) ) * ( 1.0 - canyon );
  float crag = high * smoothstep( 0.14, 0.32, slope + nMid * 0.07 ) * ( 1.0 - canyon );
  float landMask = smoothstep( 0.35, 0.65, sat.a );
  vec3 ground = sat.rgb * 1.22;
  ground = mix( ground, mix( vec3( 0.045, 0.100, 0.026 ), vec3( 0.095, 0.145, 0.040 ), d2.b ), lush * 0.55 * ( 1.0 - close ) );
  ground = mix( ground, vec3( 0.38, 0.34, 0.25 ), shoal * 0.6 * ( 1.0 - close ) );
  ground = mix( ground, granite * ( 0.72 + 0.56 * fineB ), crag * 0.8 );
  ground *= 1.0 + ( nBig * 0.5 + nMid * 0.35 ) * ( 1.0 - close ) + nMid * 0.10;
  ground *= 0.80 + 0.40 * mix( 0.5, fineB, 1.0 - smoothstep( 300.0, 2500.0, length( vViewPosition ) ) );
  ground = mix( ground, mix( vec3( 0.115, 0.130, 0.060 ), vec3( 0.20, 0.19, 0.12 ), d2.b ) * ( 0.8 + 0.4 * d1.b ), field * ( 1.0 - landMask ) );
  // 北極海的海冰：夏季影像中的開闊水面在高緯度改為浮冰
  float ice = smoothstep( 78.0, 83.0, vGeo.y + nBig * 5.0 ) * ( 1.0 - landMask );
  ground = mix( ground, mix( vec3( 0.55, 0.62, 0.68 ), vec3( 0.80, 0.84, 0.88 ), d3.b ), ice );
  water = ( 1.0 - landMask ) * ( 1.0 - ice ) * ( 1.0 - field ) * ( 1.0 - canyon );
  ground = mix( ground, vec3( 0.80, 0.84, 0.90 ), snow );
  inland *= landMask * ( 1.0 - field );
  // 影像上的湖泊與河面：水深由頂點的水底高度推不出時以 3 m 計
  depth = max( depth, water * step( 0.0, raw ) * 3.0 );
  col = mix( ground, col, canyon );
  rock = max( rock * canyon, crag );
  #endif
  float sea = water * ( 1.0 - inland );                                    // 海面（真實地球含影像中的水域），湧浪與碎浪只用於此
  water = max( water, inland * ( 1.0 - canyon ) );
  tn = normalize( mix( tn, vec3( 0.0, 1.0, 0.0 ), water ) );
  snow *= 1.0 - water;
  // 谷底受岩壁遮蔽，天空光較弱
  float openSky = mix( 0.62, 1.0, vSurf.w );

  // 水色：光在水中依波長衰減，淺處透出沙底呈土耳其藍，深處為深藍；河水偏綠、冰川湖偏藍綠
  float dist = length( vViewPosition );
  float deep = max( depth + nMid * min( depth, 8.0 ) * 0.5, 0.0 );
  vec3 seaCol = vec3( 0.50, 0.44, 0.31 ) * ( 0.75 + 0.5 * d2.b ) * exp( -deep * vec3( 0.55, 0.115, 0.13 ) ) + vec3( 0.004, 0.105, 0.115 ) * ( 1.0 - exp( -deep * 0.5 ) ) * exp( -deep * 0.055 ) + vec3( 0.004, 0.024, 0.050 ) * ( 1.0 - exp( -deep * 0.09 ) );
  #ifdef GEO
  seaCol = mix( max( sat.rgb * 0.55, vec3( 0.004, 0.020, 0.042 ) ), seaCol, step( raw, 0.0 ) * exp( -deep * 0.10 ) * mix( 0.62, 0.30, smoothstep( 24.0, 42.0, abs( vGeo.y ) ) ) );
  #endif
  vec3 riverCol = vec3( 0.23, 0.20, 0.13 ) * exp( -deep * vec3( 0.9, 0.55, 0.8 ) ) + vec3( 0.012, 0.060, 0.050 ) * ( 1.0 - exp( -deep * 0.6 ) );
  vec3 lakeCol = vec3( 0.34, 0.33, 0.27 ) * exp( -deep * vec3( 0.7, 0.16, 0.2 ) ) + mix( vec3( 0.006, 0.050, 0.070 ), vec3( 0.012, 0.135, 0.150 ), smoothstep( 500.0, 1300.0, alt ) ) * ( 1.0 - exp( -deep * 0.35 ) );
  seaCol = mix( seaCol, mix( riverCol, lakeCol, lake ), inland * smoothstep( -0.2, 7.0, alt ) );
  vec3 swell = vec3( 0.0 );
  float foamTex = 0.0;
  #ifdef LITE
  if ( water > 0.003 )
  #endif
  {
  swell = seaSwell( tp, dist ) * mix( 0.12, 1.0, sea );
  foamTex = DETAIL( tp / 48.0 + uTime * 0.01, 48.0 ).b * DETAIL( tp.yx / 24.0 - uTime * 0.014, 24.0 ).a;
  }
  float surf = smoothstep( -7.0, -0.3, raw + 2.2 * sin( uTime * 0.7 + d2.b * 9.0 ) ) * smoothstep( 0.20, 0.42, foamTex );
  #ifdef GEO
  surf *= step( raw, 0.0 ) * ( 1.0 - smoothstep( 2500.0, 7000.0, dist ) ) * close;
  #endif
  float crest = smoothstep( 0.62, 1.25, swell.z ) * smoothstep( 0.26, 0.46, foamTex ) * ( 1.0 - smoothstep( 1500.0, 5000.0, dist ) );
  float foam = clamp( surf + crest * 0.7, 0.0, 1.0 ) * sea;
  col = mix( col, mix( seaCol, vec3( 0.62, 0.68, 0.70 ), foam ), water );
  diffuseColor.rgb = col;
`;

// 湧浪：週期須整除 TILE_PERIOD，浮動原點搬移時相位才會連續
const SWELL = [[512, 384, 0.030], [768, -512, 0.024], [1171, 743, 0.030], [-1811, 1433, 0.028], [2903, 2411, 0.030], [-1009, 3607, 0.028]]
  .map(([a, b, slope]) => {
    const k = (2 * Math.PI) / TILE_PERIOD, x = a * k, z = b * k, m = Math.hypot(x, z);
    return `p = dot( tp, vec2( ${x.toFixed(9)}, ${z.toFixed(9)} ) ) + uTime * ${Math.sqrt(9.81 * m).toFixed(5)}; f = ${slope} * ( 1.0 - smoothstep( ${(180 / m).toFixed(1)}, ${(700 / m).toFixed(1)}, dist ) ); g += vec2( ${(x / m).toFixed(4)}, ${(z / m).toFixed(4)} ) * cos( p ) * f; h += sin( p ) * 0.4;`;
  }).join('\n  ');
const SEA_GLSL = /* glsl */`
// 回傳 (斜率 x, 斜率 z, 浪高)
vec3 seaSwell( vec2 tp, float dist ) {
  vec2 g = vec2( 0.0 ); float h = 0.0, p, f;
  ${SWELL}
  return vec3( g, h );
}
`;

function createMaterial(uniforms, split, lite) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  if (lite) mat.defines.LITE = '';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aMorph;
        uniform vec2 uOriginMod;
        varying vec3 vTerr;       // xz：週期化座標（貼圖用）、y：海拔
        varying vec3 vTerrN;
        attribute vec4 aSurf;
        varying vec4 vSurf;
        attribute vec3 aRiver;
        varying vec3 vRiver;
        #ifdef GEO
        attribute vec2 aGeo;
        varying vec2 vGeo;
        #endif`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        vec3 tWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        float tMorph = smoothstep( ${(split * 1.4).toFixed(3)}, ${(split * 1.9).toFixed(3)}, distance( tWorld, cameraPosition ) / aMorph.w );
        vec3 objectNormal = normalize( mix( normal, vec3( aMorph.y, sqrt( max( 1.0 - dot( aMorph.yz, aMorph.yz ), 0.0 ) ), aMorph.z ), tMorph ) );`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = vec3( position.x, mix( position.y, aMorph.x, tMorph ), position.z );
        vTerr = vec3( tWorld.x + uOriginMod.x, transformed.y, tWorld.z + uOriginMod.y );
        vTerrN = objectNormal;
        vSurf = aSurf;
        vRiver = aRiver;
        #ifdef GEO
        vGeo = aGeo;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', /* glsl */`#include <clipping_planes_pars_fragment>
        uniform sampler2D uDetail;
        uniform float uTime;
        varying vec3 vTerr;
        varying vec3 vTerrN;
        varying vec4 vSurf;
        varying vec3 vRiver;
        #ifdef GEO
        varying vec2 vGeo;
        uniform sampler2D uNearA, uNearB, uFarA, uFarB, uMacro;
        uniform int uGeoSide;
        uniform vec4 uBoxNA, uBoxNB, uBoxFA, uBoxFB, uBoxM;
        vec2 geoUv( vec4 b ) { return vec2( ( vGeo.x - b.x ) * b.z, ( b.y - vGeo.y ) * b.w ); }
        float geoEdge( vec4 b ) { vec2 u = geoUv( b ), m = min( u, 1.0 - u ); return smoothstep( 0.0, 0.07, min( m.x, m.y ) ); }
        #endif
        ${CLOUD_SHADOW_GLSL}
        ${SEA_GLSL}`)
      .replace('#include <map_fragment>', TERRAIN_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( mix( 0.96, 0.6, snow ), mix( 0.10, 0.75, foam ), water );')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        float grain = mix( 1.0, 0.35, salt );
        vec2 g = grain * ( ( d1.rg - 0.498 ) * mix( 0.35, 0.8, rock ) + ( d2.rg - 0.498 ) * mix( 0.35, 1.3, rock ) + ( d3.rg - 0.498 ) * mix( 0.12, 1.1, max( rock, alpine * 0.7 ) ) );
        g *= 1.0 - 0.55 * snow;
        // 岩壁：沿牆面方向的凹凸
        vec2 wg = ( ( w1.rg - 0.498 ) * 0.9 + ( w2.rg - 0.498 ) * 1.3 ) * steep;
        vec3 bumpV = vec3( g.x, 0.0, g.y ) * ( 1.0 - steep ) + vec3( ( 1.0 - facing ) * wg.x, wg.y, facing * wg.x );
        #ifdef LITE
        if ( water > 0.003 )
        #endif
        {
        vec2 rip = ( DETAIL( tp / 96.0 + uTime * 0.012, 96.0 ).rg + DETAIL( tp.yx / 384.0 - uTime * 0.006, 384.0 ).rg - 0.996 ) * 0.10
          + ( DETAIL( tp / 16.0 - uTime * 0.05, 16.0 ).rg - 0.498 ) * 0.10 * ( 1.0 - smoothstep( 100.0, 900.0, dist ) );
        // 河面：波紋沿流向移動。兩組相位交替淡入淡出，貼圖不會越拉越長
        float ph = fract( uTime * 0.22 ), ph2 = fract( ph + 0.5 ), near_ = 1.0 - smoothstep( 500.0, 3500.0, dist );
        vec2 f1 = DETAIL( tp / 21.0 - flow * ph * 0.55, 21.0 ).rg - 0.498, f2 = DETAIL( tp / 21.0 + 0.37 - flow * ph2 * 0.55, 21.0 ).rg - 0.498;
        rip = mix( rip * mix( 1.0, 0.55, lake ), mix( f1, f2, abs( ph * 2.0 - 1.0 ) ) * 0.22 * near_ + rip * 0.35, river * inland );
        bumpV = mix( bumpV, vec3( rip.x - swell.x, 0.0, rip.y - swell.y ), water );
        }
        normal = normalize( mat3( viewMatrix ) * normalize( tn + bumpV ) );`)
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        float cs = cloudShadow( tp, alt );
        reflectedLight.directDiffuse *= cs;
        reflectedLight.directSpecular *= cs;
        reflectedLight.indirectDiffuse *= openSky;
        // 向陽岩壁反射到背陽面的暖光
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3( 0.30, 0.17, 0.10 ) * canyon * steep * max( uSunDirW.y, 0.0 );
        reflectedLight.directDiffuse *= mix( 0.72, 1.0, openSky );`);
  };
  return mat;
}

/* ───────── 樹木：只在低空、攝影機附近出現，提供速度感 ───────── */

class Vegetation {
  constructor(lite) {
    this.imagery = null;          // 真實地球：依衛星影像的顏色決定哪裡長樹
    this.cell = 160;
    this.radius = lite ? 7 : 11;             // 格
    this.max = 5200;
    const cone = (r, h, y) => new THREE.ConeGeometry(r, h, 6, 1, true).translate(0, y, 0);
    const parts = [cone(2.6, 6, 4.2), cone(1.9, 5, 7.6)];
    const pos = [], nor = [], col = [];
    for (const p of parts) {
      const q = p.toNonIndexed();
      const a = q.attributes.position.array;
      pos.push(...a); nor.push(...q.attributes.normal.array);
      for (let i = 0; i < a.length; i += 3) { const s = 0.55 + 0.055 * a[i + 1]; col.push(0.035 * s, 0.062 * s, 0.022 * s); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), this.max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.cache = new Map();
    this.key = '';
    this.base = { x: 0, z: 0 };
  }

  cellTrees(cx, cz) {
    const key = `${cx},${cz}`;
    let list = this.cache.get(key);
    if (list) return list;
    list = [];
    let s = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    rnd();
    const x0 = cx * this.cell, z0 = cz * this.cell;
    const dens = simplex2(x0 / 1100, z0 / 1100) + 0.25;
    const n = this.imagery ? 22 : dens > 0 ? Math.floor(4 + dens * 22) : Math.floor(rnd() * 3), px = {}, g = {};
    for (let i = 0; i < n; i++) {
      const x = x0 + rnd() * this.cell, z = z0 + rnd() * this.cell, k = 0.7 + rnd() * 0.9;
      if (airfieldDistance(x, z) < 40) continue;
      if (this.imagery) {
        this.frame.toGeo(x, z, g);
        const c = this.imagery.at(g.lat, g.lon, px);
        if (!c || !c.land || c.g < c.r + 2 || c.g <= c.b || c.r + c.g + c.b > 300 || rnd() > (c.urban ? 0.35 : 0.5 + (300 - c.r - c.g - c.b) / 200)) continue;
        const y = terrainElevation(x, z);
        if (y > Math.max(1, surface.water + 0.5) && surface.canyon < 0.2) list.push(x, y - 0.4, z, k * 0.9);
        continue;
      }
      const h = terrainElevation(x, z);
      if (h < surface.water + 2 || h < WATER_LEVEL + 5 || Math.min(Math.abs(surface.river) - surface.half, surface.lake) < 25 || h > 1700 || (surface.desert > 0.25 + rnd() * 0.3 && Math.abs(surface.river) > 700)) continue;
      list.push(x, h - 0.4, z, k);
    }
    this.cache.set(key, list);
    if (this.cache.size > 1400) this.cache.delete(this.cache.keys().next().value);
    return list;
  }

  update(eye, origin, visible) {
    this.mesh.visible = visible;
    if (!visible) return;
    const cx = Math.round(eye.x / this.cell), cz = Math.round(eye.z / this.cell), key = `${cx},${cz}`;
    if (key !== this.key) {
      this.key = key;
      this.base.x = cx * this.cell; this.base.z = cz * this.cell;
      const m = this.mesh.instanceMatrix.array;
      const R = this.radius;
      let k = 0;
      for (let j = -R; j < R; j++) {
        for (let i = -R; i < R; i++) {
          if (i * i + j * j > R * R) continue;
          const t = this.cellTrees(cx + i, cz + j);
          for (let q = 0; q < t.length && k < this.max; q += 4, k++) {
            const o = k * 16, s = t[q + 3];
            m.fill(0, o, o + 16);
            m[o] = m[o + 10] = s; m[o + 5] = s * 1.1; m[o + 15] = 1;
            m[o + 12] = t[q] - this.base.x; m[o + 13] = t[q + 1]; m[o + 14] = t[q + 2] - this.base.z;
          }
        }
      }
      this.mesh.count = k;
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    this.mesh.position.set(this.base.x - origin.x, 0, this.base.z - origin.z);
  }
}

/* ───────── 四元樹 ───────── */

export class TerrainSystem {
  /** @param {{ budgetMs?: number, maxChunks?: number, trees?: boolean, lite?: boolean }} [options] lite：手機，較疏的網格與較少的貼圖讀取 */
  constructor(options = {}) {
    this.budgetMs = options.budgetMs ?? (options.lite ? 3 : 5);
    this.split = options.lite ? LITE_SPLIT : SPLIT;
    this.maxChunks = options.maxChunks ?? 760;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    this.uniforms = {
      ...groundUniforms, ...sharedUniforms,
      uDetail: { value: getDetailTexture(options.lite ? 2 : 8) },
      uGeoSide: { value: 2 },
      uTime: { value: 0 },
    };
    this.material = createMaterial(this.uniforms, this.split, !!options.lite);
    this.index = buildIndex();
    this.epoch = 0;
    this.nodes = new Map();      // key → Chunk
    this.free = [];
    this.frame = 0;
    this.queue = [];
    this.visible = [];
    this.pending = 0;
    this._startWorkers();
    this._ahead = { x: 0, z: 0 };     // 依速度預測的前方位置
    this.trees = new Vegetation(options.lite);
    this.treesEnabled = options.trees ?? true;
    this.group.add(this.trees.mesh);
    this._frustum = new THREE.Frustum();
    this._mat = new THREE.Matrix4();
    this._sphere = new THREE.Sphere();
  }

  _chunk(level, ix, iz) {
    const c = this.nodes.get(`${level}/${ix}/${iz}`);
    if (c) c.used = this.frame;
    return c;
  }

  /**
   * 切換世界。region 由 GeoData.region() 產生；null 回到程序化的試飛場。
   * @param {object|null} region @param {import('./GeoImagery.js').GeoImagery|null} [imagery]
   */
  setRegion(region, imagery = null) {
    setRegion(region);
    // 底線開頭的是各執行緒自建的索引（含類別方法），不可複製給 Worker
    const plain = region && Object.fromEntries(Object.entries(region).filter(([k]) => k[0] !== '_'));
    for (const w of this.workers) w.postMessage({ region: plain });
    this.imagery = imagery; this.trees.imagery = imagery; this.trees.frame = region && RouteFrame.from(region.frame);
    this.trees.cache.clear(); this.trees.key = '';
    if (region) this.material.defines.GEO = ''; else delete this.material.defines.GEO;
    if (imagery) Object.assign(this.uniforms, imagery.uniforms);
    this.material.needsUpdate = true;
    this.flush();
  }

  /** 補上新的全球區塊並重建地形 */
  addBlocks(blocks) {
    Object.assign(getRegion().blocks, blocks);
    for (const w of this.workers) w.postMessage({ blocks });
    this.flush();
  }

  /** 捨棄所有已生成的區塊；計算中的結果到達時會因批次不同而被忽略 */
  flush() {
    this.epoch++;
    for (const c of this.nodes.values()) { if (c.mesh.parent) this.group.remove(c.mesh); this.free.push(c); }
    this.nodes.clear(); this.inflight.clear();
    this.queue.length = this.visible.length = 0;
    this._shown = null; this._last = null;
  }

  _request(level, ix, iz, priority) { this.queue.push({ level, ix, iz, priority }); }

  _startWorkers() {
    this.workers = [];
    this.inflight = new Map();   // key → 區塊位置
    this.arrived = [];
    this.pool = [];
    if (typeof Worker === 'undefined') return;
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < count; i++) {
      try {
        const w = new Worker(new URL('./chunkWorker.js', import.meta.url), { type: 'module' });
        w.jobs = new Set();
        w.onmessage = ({ data }) => {
          if (data.ready) { w.ready = true; return; }
          w.jobs.delete(data.key);
          this.arrived.push(data);
        };
        w.onerror = () => { // 載入失敗：退回未完成的工作，改用其他執行緒
          for (const k of w.jobs) this.inflight.delete(k);
          this.workers = this.workers.filter((o) => o !== w);
          w.terminate();
        };
        this.workers.push(w);
      } catch { /* 改由主執行緒生成 */ }
    }
  }

  /** 將算好的區塊放入場景 */
  _install({ level, ix, iz }, data, min, max) {
    let c = this.free.pop();
    if (!c) {
      if (this.nodes.size >= this.maxChunks) this._evict();
      c = this.free.pop() ?? new Chunk(this.index, this.material);
    }
    const size = LEAF * 2 ** level;
    c.x = ix * size; c.z = iz * size; c.size = size; c.used = this.frame;
    this.pool.push(c.fill(data, min, max));
    this.nodes.set(`${level}/${ix}/${iz}`, c);
  }

  _process(budgetMs) {
    const t0 = performance.now();
    while (this.arrived.length) {
      const a = this.arrived.shift(), job = this.inflight.get(a.key);
      this.inflight.delete(a.key);
      if (job && !this.nodes.has(`${job.level}/${job.ix}/${job.iz}`)) this._install(job, a.out, a.min, a.max); else this.pool.push(a.out);
      if (performance.now() - t0 > budgetMs) break;
    }
    this.queue.sort((a, b) => a.priority - b.priority);
    const ready = this.workers.filter((w) => w.ready);
    this.pending = this.queue.length;
    for (const q of this.queue) {
      const key = `${this.epoch}:${q.level}/${q.ix}/${q.iz}`, size = LEAF * 2 ** q.level;
      if (this.inflight.has(key)) continue;
      const out = this.pool.pop() ?? allocate();
      if (ready.length) {
        const w = ready.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a));
        if (w.jobs.size >= 4) { this.pool.push(out); break; }
        w.jobs.add(key);
        this.inflight.set(key, q);
        w.postMessage({ key, x: q.ix * size, z: q.iz * size, size, out }, Object.values(out).map((a) => a.buffer));
      } else {
        const { min, max } = buildChunk(q.ix * size, q.iz * size, size, out);
        this._install(q, out, min, max);
        this.pending--;
        if (performance.now() - t0 > budgetMs) break;
      }
    }
  }

  _evict() { // 釋放最久未使用的區塊
    const old = [...this.nodes].filter(([, c]) => c.used < this.frame - 2).sort((a, b) => a[1].used - b[1].used);
    for (const [key, c] of old.slice(0, 40)) {
      this.nodes.delete(key);
      if (c.mesh.parent) this.group.remove(c.mesh);
      this.free.push(c);
    }
  }

  /** 眼睛到區塊包圍盒的距離 / 邊長 */
  _ratio(size, ix, iz, min, max) {
    const e = this._eye, a = this._ahead, x = ix * size, z = iz * size;
    const dx = Math.max(x - e.x, 0, e.x - x - size), dz = Math.max(z - e.z, 0, e.z - z - size);
    const ax = Math.max(x - a.x, 0, a.x - x - size), az = Math.max(z - a.z, 0, a.z - z - size);
    const dy = Math.max(min - e.y, 0, e.y - max);
    this._horizontal = Math.sqrt(dx * dx + dz * dz);
    return Math.sqrt(Math.min(dx * dx + dz * dz, ax * ax + az * az) + dy * dy) / size;
  }

  _visit(level, ix, iz) {
    const size = LEAF * 2 ** level;
    const c = this._chunk(level, ix, iz);
    if (!c) { this._request(level, ix, iz, this._ratio(size, ix, iz, 0, 500) - level); return; }
    const ratio = this._ratio(size, ix, iz, c.min, c.max);
    if (this._horizontal > this._range) return;
    if (level > 0 && ratio < this.split) {
      let ready = true;
      for (let k = 0; k < 4; k++) {
        const jx = ix * 2 + (k & 1), jz = iz * 2 + (k >> 1);
        if (!this._chunk(level - 1, jx, jz)) {
          ready = false;
          this._request(level - 1, jx, jz, this._ratio(size / 2, jx, jz, c.min, c.max) - level);
        }
      }
      if (ready) {
        for (let k = 0; k < 4; k++) this._visit(level - 1, ix * 2 + (k & 1), iz * 2 + (k >> 1));
        return;
      }
    }
    this.visible.push(c);
  }

  /**
   * @param {{x:number,y:number,z:number}} eye 攝影機的絕對世界座標（64 位元）
   * @param {{x:number,z:number}} origin 浮動原點
   * @param {THREE.Camera} camera 已更新矩陣的攝影機
   */
  update(eye, origin, camera, time = 0, budgetMs = this.budgetMs) {
    this.frame++;
    // 前方一秒的位置也納入細分（上限 450 m），區塊在飛抵之前就備妥
    const p = this._last, dt = p ? time - p.t : 0;
    if (dt > 0) {
      const k = Math.min(1 / dt, 450 / Math.max(Math.hypot(eye.x - p.x, eye.z - p.z), 1e-3));
      this._lead = { x: (eye.x - p.x) * k, z: (eye.z - p.z) * k };
    } else if (dt < 0) this._lead = null;
    this._last = { x: eye.x, z: eye.z, t: time };
    this._ahead.x = eye.x + (this._lead?.x ?? 0); this._ahead.z = eye.z + (this._lead?.z ?? 0);
    this._eye = eye;
    this.uniforms.uTime.value = time;
    if (this.imagery) this.uniforms.uGeoSide.value = this.imagery.side(eye, this.trees.frame);
    const mod = (v) => v - Math.floor(v / TILE_PERIOD) * TILE_PERIOD;
    groundUniforms.uOriginMod.value.set(mod(origin.x), mod(origin.z));

    // 只需畫到地平線（加上可能露出地平線的山頂）
    this._range = Math.min(Math.sqrt(2 * EARTH_RADIUS * Math.max(eye.y, 60)) + 190000, 800000);
    this.queue.length = 0;
    this.visible.length = 0;
    const root = LEAF * 2 ** LEVELS;
    const rx = Math.floor(eye.x / root), rz = Math.floor(eye.z / root);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      this._ratio(root, rx + i, rz + j, 0, 0);
      if (this._horizontal <= this._range) this._visit(LEVELS, rx + i, rz + j);
    }

    // 更新可見集合：移除上一幀、加入這一幀
    this._mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._mat);
    const show = new Set(this.visible);
    let ahead = 2;                             // 視野外的新區塊每幀先送兩塊到顯示卡，轉動視角時才不會一次送一大批
    for (const c of this._shown ?? []) if (!show.has(c)) this.group.remove(c.mesh);
    for (const c of this.visible) {
      const m = c.mesh;
      if (!m.parent) this.group.add(m);
      const x = c.x - origin.x, z = c.z - origin.z;
      m.matrix.elements[12] = x; m.matrix.elements[13] = 0; m.matrix.elements[14] = z;
      m.matrixWorldNeedsUpdate = true;
      const h = c.size / 2, dx = c.x + h - eye.x, dz = c.z + h - eye.z;
      const near = Math.max(Math.hypot(dx, dz) - h * 1.42, 0), far = Math.hypot(dx, dz) + h * 1.42;
      const lo = c.min - (far * far) / (2 * EARTH_RADIUS), hi = c.max - (near * near) / (2 * EARTH_RADIUS);
      this._sphere.center.set(x + h, (lo + hi) / 2, z + h);
      this._sphere.radius = Math.hypot(h * 1.42, (hi - lo) / 2) + 50;
      m.visible = this._frustum.intersectsSphere(this._sphere) || (!c.uploaded && ahead-- > 0);
      if (m.visible) c.uploaded = true;
    }
    this._shown = show;

    this._process(budgetMs);

    const low = this.treesEnabled && eye.y < 2600;
    this.trees.update(eye, origin, low);
  }

  /** 下一次繪製時不分方向畫出所有區塊，供 SceneManager.warmUp() 預先上傳 */
  showAll() { for (const c of this.visible) { c.mesh.visible = true; c.uploaded = true; } }

  /** 進場前一次生成視野內所有區塊；onProgress(0~1) */
  async prewarm(eye, origin, camera, onProgress) {
    const time = this.uniforms.uTime.value, t0 = performance.now();
    this._lead = null;
    while (performance.now() - t0 < 30000) {
      this.update(eye, origin, camera, time, 40);
      onProgress?.(1 - this.pending / (this.pending + 60));
      if (!this.pending) break;
      await new Promise((r) => setTimeout(r, 4));
    }
  }
}
