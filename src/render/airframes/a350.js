/**
 * Airbus A350-1000（全長 73.79 m、翼展 64.75 m）— 星宇航空 AIRSORAYAMA 彩繪機
 *
 * livery 'gold' 空山金：香檳金機身；'silver' 空山銀：亮銀機身。
 * 兩者機腹為深色，機首往機腹各有一道對比色金屬飾帶（金機配銀、銀機配金），依實機照片繪製。
 */
import * as THREE from 'three';
import { Builder, MIX as M, fuselage, sectionAt, wingPiece } from './kit.js';
import { decalPatch, strokeText, turbofan } from './airliner.js';

/** 機首外形；座艙內壁共用同一組，確保內外的風擋對齊 */
export const NOSE_STATIONS = [
  [-35, -1.05, 0.01, 0.01, 0.01, 2], [-34.96, -1.05, 0.27, 0.21, 0.21, 2], [-34.8, -1.03, 0.6, 0.48, 0.47, 2], [-34.3, -0.95, 1.1, 0.95, 0.88, 2], [-33.4, -0.78, 1.66, 1.5, 1.34, 2],
  [-32.2, -0.56, 2.13, 2.08, 1.84, 2], [-30.6, -0.33, 2.52, 2.62, 2.34, 2], [-28.5, -0.13, 2.81, 2.93, 2.74, 2], [-25.5, 0, 2.98, 3.045, 3.045, 2],
];
const BODY = [
  ...NOSE_STATIONS,
  [14, 0, 2.98, 3.045, 3.045, 2], [20, 0.22, 2.82, 2.83, 2.86, 2], [26, 0.85, 2.2, 2.24, 2.32, 2], [32, 1.52, 1.32, 1.42, 1.5, 2], [36.8, 1.93, 0.52, 0.62, 0.66, 2], [38.75, 2.08, 0.17, 0.24, 0.24, 2],
];
const FAIRING = [[-14, -2.2, 0.5, 0.3, 0.6, 2.6], [-10, -2.0, 3.05, 1.0, 1.36, 3], [3, -2.0, 3.2, 1.05, 1.46, 3], [9, -2.0, 0.6, 0.3, 0.75, 2.6]];

/** 六片風擋的帶號距離 d（玻璃內為負）；mask 為外圍的黑色「眼罩」 */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 0.3, vObj.y ) * step( vObj.z, -29.6 );
    vec2 f = vec2( ax, vObj.y ), g = vec2( vObj.z, vObj.y );
    float dF = smax( smax( edgeD( f, vec2( 0.04, 0.74 ), vec2( 1.06, 0.69 ) ), edgeD( f, vec2( 1.06, 0.69 ), vec2( 0.94, 1.43 ) ), 0.1 ), smax( edgeD( f, vec2( 0.94, 1.43 ), vec2( 0.04, 1.51 ) ), edgeD( f, vec2( 0.04, 1.51 ), vec2( 0.04, 0.74 ) ), 0.06 ), 0.08 );
    float dS = smax( smax( edgeD( g, vec2( -33.2, 0.66 ), vec2( -31.0, 0.76 ) ), edgeD( g, vec2( -31.0, 0.76 ), vec2( -30.45, 1.04 ) ), 0.25 ), smax( edgeD( g, vec2( -30.45, 1.04 ), vec2( -31.05, 1.44 ) ), edgeD( g, vec2( -31.05, 1.44 ), vec2( -32.3, 1.45 ) ), 0.3 ), 0.12 );
    dS = smax( dS, 1.14 - 0.12 * ( vObj.y - 0.69 ) - ax, 0.08 );
    float post = 0.035 - abs( vObj.z + 31.82 + 0.3 * ( vObj.y - 1.05 ) );
    float mask = min( dF, dS ) - 0.09 - 0.05 * smoothstep( -31.6, -30.4, vObj.z );
    float d = min( dF, max( dS, post ) );`;

const LIVERY = {
  gold: { hull: '0.97, 0.575, 0.165', band: '0.62, 0.585, 0.66', belly: '0.060, 0.062, 0.070', fin: '0.95, 0.55, 0.155', accent: '1.0, 0.80, 0.36', registration: 'B-58554' },
  silver: { hull: '0.58, 0.635, 0.70', band: '0.95, 0.575, 0.17', belly: '0.105, 0.115, 0.130', fin: '0.34, 0.415, 0.50', accent: '0.93, 0.95, 0.98', registration: 'B-58553' },
};

const paintGLSL = (c) => /* glsl */`
    bool wing = abs( vObj.x ) > 3.35 || ( abs( vObj.x ) > 0.62 && vObj.z > 29.0 && abs( vObjN.y ) > 0.6 && abs( vObj.y - 1.31 - 0.083 * abs( vObj.x ) ) < 0.34 );
    bool nacelle = length( vec2( abs( vObj.x ) - 10.4, vObj.y + 3.55 ) ) < 2.15 && vObj.z < -4.6;
    bool fin = abs( vObj.x ) < 0.62 && vObj.z > 24.0 && vObj.y > 3.35 - 0.065 * ( vObj.z - 24.0 );
    vec3 hullC = vec3( ${c.hull} );
    float metalMix = 0.0, paintR = 0.38;
    if ( nacelle ) { col = hullC; metalMix = 1.0; paintR = 0.34; }
    else if ( wing ) {
      // 主翼與平尾為白灰色，只有上翹翼尖與機身同色
      float tip = smoothstep( 30.0, 30.15, abs( vObj.x ) - 0.35 * ( vObj.z - 11.0 ) );
      col = mix( vec3( 0.74, 0.76, 0.78 ), hullC, tip ); metalMix = tip;
    } else if ( fin ) {
      col = vec3( ${c.fin} ); metalMix = 1.0;
      // 尾翼標誌：兩片平行四邊形與四芒北極星
      vec2 q = vec2( vObj.z, vObj.y );
      float slant = 0.42;
      vec2 a = q - vec2( 33.15, 8.55 ), b2 = q - vec2( 32.75, 6.45 );
      a.y += a.x * 0.16; b2.y += b2.x * 0.16;
      float pa = max( abs( a.y ) - 0.66, abs( a.x - a.y * slant ) - 0.98 ), pb = max( abs( b2.y ) - 0.66, abs( b2.x - b2.y * slant ) - 0.98 );
      float logo = max( inside( pa ), inside( pb ) );
      vec2 s = abs( q - vec2( 34.95, 7.72 ) );
      float star = pow( s.x / 0.62, 0.55 ) + pow( s.y / 0.95, 0.55 ) - 1.0;
      float starIn = 1.0 - smoothstep( -0.02, 0.02, star ), starEdge = ( 1.0 - smoothstep( 0.16, 0.20, star ) ) * ( 1.0 - starIn );
      col = mix( col, vec3( 0.90, 0.91, 0.92 ), logo ); metalMix *= 1.0 - logo;
      col = mix( col, vec3( ${c.belly} ), starEdge );
      col = mix( col, vec3( ${c.accent} ), starIn ); paintR = mix( 0.38, 0.2, starIn );
      // 沿前緣的北極星光芒線
      float ray = abs( ( vObj.z - 24.9 ) - ( vObj.y - 2.6 ) * 0.96 - 1.35 );
      float rays = inside( ray - 0.045 ) + inside( abs( ray - 0.26 ) - 0.022 );
      col = mix( col, vec3( ${c.accent} ), clamp( rays, 0.0, 1.0 ) );
    } else {
      col = hullC; metalMix = 1.0;
      // 對比色飾帶：從機首下方展開，向後收束並沿機腹延伸
      float zz = vObj.z + 34.0;
      float top = -1.62 + 0.62 * exp( -pow( ( zz - 13.0 ) / 7.5, 2.0 ) ) - 0.055 * max( zz - 24.0, 0.0 ) * step( zz, 40.0 ) * 0.4 + 0.9 * smoothstep( 44.0, 66.0, zz );
      float low = top - 0.38 - 0.85 * smoothstep( 4.0, 17.0, zz ) * ( 1.0 - smoothstep( 44.0, 58.0, zz ) );
      float notch = inside( abs( vObj.y - ( top - 0.36 + 0.028 * ( zz - 8.0 ) ) ) - 0.13 * smoothstep( 1.0, 7.0, zz ) * ( 1.0 - smoothstep( 9.0, 17.0, zz ) ) );
      float band = inside( vObj.y - top ) * smoothstep( 0.6, 2.2, zz ) * ( 1.0 - smoothstep( 60.0, 62.0, zz + vObj.y ) );
      col = mix( col, vec3( ${c.band} ), band * ( 1.0 - notch ) );
      float belly = inside( vObj.y - low ) * smoothstep( 2.0, 4.0, zz );
      col = mix( col, vec3( ${c.belly} ), belly ); paintR = mix( paintR, 0.28, belly );
      col = mix( col, vec3( ${c.accent} ), inside( abs( vObj.y - low ) - 0.022 ) * smoothstep( 3.0, 5.0, zz ) * step( zz, 58.0 ) );
      // APU 排氣口
      float apu = smoothstep( 38.05, 38.1, vObj.z ); col = mix( col, vec3( 0.03 ), apu ); metalMix *= 1.0 - apu;
      // 客艙窗與四道艙門
      float side = step( 2.2, abs( vObj.x ) ) * step( abs( vObj.x ), 3.2 );
      float wz = ( fract( vObj.z / 0.635 ) - 0.5 ) * 0.635;
      float win = side * step( -27.0, vObj.z ) * step( vObj.z, 24.0 ) * inside( roundBox( vec2( wz, vObj.y - 0.72 ), vec2( 0.125, 0.18 ), 0.1 ) );
      float door = 0.0; vec4 dz = abs( vec4( vObj.z ) - vec4( -28.4, -12.6, 9.4, 25.2 ) );
      float near = min( min( dz.x, dz.y ), min( dz.z, dz.w ) );
      door = side * inside( abs( roundBox( vec2( near, vObj.y - 0.42 ), vec2( 0.56, 1.0 ), 0.18 ) ) - 0.02 );
      win *= step( 0.85, near );
      ${WINDSHIELD_GLSL}
      float cw = up * inside( d ), eye = up * inside( mask );
      col = mix( col, vec3( 0.012, 0.013, 0.016 ), eye ); metalMix *= 1.0 - eye; paintR = mix( paintR, 0.42, eye );
      col = mix( col, vec3( 0.085, 0.09, 0.10 ), up * inside( abs( d - 0.012 ) - 0.012 ) );
      col = mix( col, vec3( 0.020, 0.028, 0.040 ), max( win, cw ) ); metalMix *= 1.0 - max( win, cw ); paintR = mix( paintR, 0.05, max( win, cw ) );
      col = mix( col, col * 0.4, door );
    }
    metal = mix( 0.05, 0.84, metalMix );
    rough = paintR;
  `;

/** 文字貼圖：機身與機腹標題、註冊編號 */
function titleTexture(registration) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
  const g = c.getContext('2d');
  for (const [color, grow] of [['rgba(24, 20, 14, 0.5)', 11], ['#f6f8fa', 0]]) {   // 細深色外框，讓白字在金屬反光上仍可辨識
    g.strokeStyle = color;
    strokeText(g, 'STARLUX', 8, 8, 1000, 176, { grow });
    strokeText(g, 'AIRSORAYAMA', 8, 200, 1720, 176, { grow });
  }
  g.fillStyle = '#f6f8fa';
  g.font = '700 74px "Arial Narrow", Arial, sans-serif'; g.textBaseline = 'middle';
  g.fillText(registration, 1060, 100);
  g.font = '600 44px Arial, sans-serif'; g.fillText('A350-1000', 1480, 60);
  g.font = '500 40px Arial, sans-serif'; g.fillText('AIRBUS', 1480, 120);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildA350(config) {
  const c = LIVERY[config.livery] ?? LIVERY.gold;
  const b = new Builder(config, { color: 0xffffff, roughness: 0.3, metalness: 0.84 }, paintGLSL(c), null, 0.35);
  b.mesh(fuselage(BODY, { seg: 80, step: 0.35 }), undefined, 1.2);
  b.mesh(fuselage(FAIRING, { seg: 48, step: 0.4 }), undefined, 1.2);

  // 主翼：35° 前緣後掠、內側後緣轉折、翼尖平滑上翹
  const wing = [
    { p: [1.6, -2.0, -10.3], c: 14.9, t: 0.125 }, { p: [3.0, -1.86, -9.4], c: 13.6, t: 0.12 }, { p: [10.5, -1.2, -4.15], c: 8.6, t: 0.105 }, { p: [20, -0.05, 2.5], c: 5.7, t: 0.095 },
    { p: [27.6, 1.05, 7.85], c: 3.55, t: 0.085 }, { p: [30.1, 1.62, 9.85], c: 2.65, t: 0.075 }, { p: [31.4, 2.3, 11.35], c: 1.95, t: 0.07 }, { p: [32.05, 3.15, 12.75], c: 1.3, t: 0.065 }, { p: [32.36, 4.2, 14.25], c: 0.5, t: 0.06 },
  ];
  b.wing(wing, [
    { s0: 1.06, s1: 1.93, c: 0.77, mix: M.flap, max: 0.5 }, { s0: 2.05, s1: 3.1, c: 0.77, mix: M.flap, max: 0.5 }, { s0: 3.14, s1: 3.95, c: 0.76, mix: M.aileron, max: 0.4 },
  ]);
  // 襟翼滑軌整流罩
  for (const [x, y, z, l] of [[7.0, -1.95, 1.2, 5.6], [13.4, -1.2, 2.2, 5.2], [17.6, -0.68, 4.4, 4.6], [22.0, -0.1, 6.6, 3.9]]) {
    b.both(fuselage([[z, y + 0.12, 0.03, 0.03, 0.03], [z + l * 0.25, y, 0.22, 0.2, 0.34], [z + l * 0.6, y + 0.02, 0.24, 0.24, 0.32], [z + l, y + 0.05, 0.03, 0.04, 0.04]], { seg: 16, x }));
  }
  b.wing([{ p: [0.5, 1.35, 29.4], c: 6.7, t: 0.09 }, { p: [8.7, 2.05, 35.3], c: 2.6, t: 0.08 }, { p: [9.35, 2.12, 36.3], c: 1.3, t: 0.06 }], [{ s0: 0.18, s1: 0.95, c: 0.7, mix: M.elevator, max: 0.4 }]);
  const fin = [{ p: [0, 2.2, 24.5], c: 10.4, t: 0.09 }, { p: [0.0001, 10.9, 32.9], c: 4.0, t: 0.085 }, { p: [0.0002, 11.75, 34.4], c: 2.2, t: 0.06 }];
  b.mesh(wingPiece(fin, 0, 0.13, 0, 1)); b.mesh(wingPiece(fin, 0.13, 1, 0, 0.69)); b.mesh(wingPiece(fin, 1, 2, 0, 1));
  const f0 = sectionAt(fin, 0.13), f1 = sectionAt(fin, 1);
  const A = [0, f0.p[1], f0.p[2] + f0.c * 0.69], B = [0, f1.p[1], f1.p[2] + f1.c * 0.69];
  b.rig.surfaces.push({ ...b.hinged(wingPiece(fin, 0.135, 0.995, 0.691, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.4 });

  for (const side of [1, -1]) turbofan(b, { x: side * 10.4, y: -3.55, z: -10.6, scale: 1.09, blades: 22, wingY: 1.95 });

  /* 標題字 */
  const map = titleTexture(c.registration);
  const ink = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.02, roughness: 0.4, metalness: 0, depthWrite: false });
  const uv = { star: [0.004, 0.625, 0.496, 1], sora: [0.004, 0.25, 0.846, 0.62], reg: [0.515, 0.7, 0.68, 0.91] };
  const put = (stations, o) => { const m = b.mesh(decalPatch(stations, o), ink, 0); m.castShadow = false; m.renderOrder = 1; };
  for (const side of [1, -1]) {
    put(BODY, { side, z0: -23.4, z1: -13.9, a0: 0.42, a1: 0.94, uv: uv.star });
    put(BODY, { side, z0: -11.2, z1: 3.9, a0: 0.42, a1: 0.94, uv: uv.sora, nz: 40 });
    put(BODY, { side, z0: 19.6, z1: 22.4, a0: 0.42, a1: 0.56, uv: uv.reg });
  }
  put(BODY, { side: 0, z0: -25.0, z1: -14.6, a0: -0.95, a1: 0.95, uv: uv.star, lift: 0.02 });
  put(FAIRING, { side: 0, z0: -11.4, z1: -0.3, a0: -0.66, a1: 0.66, uv: uv.sora, lift: 0.02, nz: 40 });

  b.navLights([30.4, 1.78, 10.0], [0, 2.1, 38.8], 0.09);
  // A350-1000 專用的六輪主輪架，向內收入翼根整流罩；鼻輪向前收
  b.gear({
    nose: { wheel: [0.525, 0.395], twin: 0.72, pivot: [0, -2.1, -29.7], stow: [0, -1.55, -32.2], win: [0.16, 0.84], thick: 0.12, lamps: [[0.3, 0.2], [0.3, -0.2]],
      braces: [{ to: [0, -2.0, -31.0], at: 0.45 }],
      bays: [
        { dir: 'y', u: [-0.66, 0.66], z: [-32.9, -30.4], d: [-3.0, -1.3], roof: -0.98, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5, stay: false }, { k: [0.5, 1], hinge: 'hi', open: 1.5, stay: false }] },
        { dir: 'y', u: [-0.5, 0.5], z: [-30.4, -29.2], d: [-3.3, -1.8], roof: -1.6, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] },
      ] },
    main: { wheel: [0.635, 0.455], twin: 1.4, axles: [-1.47, 0, 1.47], tilt: 0.05, pivot: [5.365, -1.73, 2.3], stow: [2.05, -1.9, 2.3], win: [0.16, 0.84], thick: 0.17,
      braces: [{ to: [3.4, -2.1, 2.3], at: 0.5, r: 0.09, bend: [0, 0, -1] }, { to: [5.1, -1.9, 0.3], at: 0.5, r: 0.08, bend: [0, 1, 0] }],
      bays: [
        { dir: 'y', u: [0.12, 2.86], z: [0.0, 4.65], d: [-3.8, -1.88], roof: -0.72, roofOut: -1.7, doors: [{ k: [0, 1], hinge: 'lo', open: 1.3, stay: false }] },
        { dir: 'y', u: [2.86, 5.65], z: [1.8, 2.85], d: [-3.6, -1.82], roof: -1.74 },
      ],
      legDoor: { dir: 'y', u: [2.87, 5.64], z: [1.83, 2.82], d: [-3.6, -1.82] } },
  });
  return b.finish();
}
