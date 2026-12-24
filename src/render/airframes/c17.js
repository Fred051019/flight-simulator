/** Boeing C-17 Globemaster III — 粗壯機身、高置後掠翼與翼尖小翼、T 型尾翼、可開啟的機尾跳板（全長 53.04 m、翼展 51.74 m、高 16.79 m） */
import { Builder, MIX as M, fuselage, sectionAt, wingPiece } from './kit.js';
import { turbofan } from './airliner.js';

/** 機首外形；座艙內壁共用同一組 */
export const NOSE_STATIONS = [
  [-24.2, -0.95, 0.01, 0.01, 0.01, 2], [-24.12, -0.95, 0.42, 0.38, 0.38, 2], [-23.8, -0.92, 0.95, 0.92, 0.86, 2], [-23.1, -0.82, 1.6, 1.62, 1.42, 2], [-22.2, -0.65, 2.15, 2.3, 1.95, 2],
  [-21, -0.42, 2.66, 2.78, 2.48, 2, 2.1], [-19.4, -0.18, 3.1, 3.15, 2.98, 2, 2.3], [-17, 0, 3.43, 3.4, 3.4, 2, 2.6],
];
const BODY = [
  ...NOSE_STATIONS, [11, 0, 3.43, 3.4, 3.4, 2, 2.6], [15.5, 0.32, 3.32, 3.08, 2.88, 2, 2.6], [20, 1.05, 2.82, 2.4, 2.25, 2, 2.6], [24, 1.85, 1.92, 1.62, 1.55, 2, 2.4], [26.9, 2.4, 0.85, 0.85, 0.85, 2], [28.1, 2.6, 0.25, 0.3, 0.3, 2],
];

/** 風擋帶號距離 d（玻璃內為負）：正面兩片、側面兩片，以及上方的觀察窗 */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 0.35, vObj.y ) * step( vObj.z, -19.3 );
    vec2 f = vec2( ax, vObj.y ), g = vec2( vObj.z, vObj.y );
    float dF = smax( smax( edgeD( f, vec2( 0.05, 0.72 ), vec2( 1.12, 0.62 ) ), edgeD( f, vec2( 1.12, 0.62 ), vec2( 0.98, 1.5 ) ), 0.1 ), smax( edgeD( f, vec2( 0.98, 1.5 ), vec2( 0.05, 1.62 ) ), edgeD( f, vec2( 0.05, 1.62 ), vec2( 0.05, 0.72 ) ), 0.06 ), 0.08 );
    float dS = smax( smax( edgeD( g, vec2( -22.7, 0.58 ), vec2( -20.1, 0.6 ) ), edgeD( g, vec2( -20.1, 0.6 ), vec2( -20.1, 1.4 ) ), 0.12 ), smax( edgeD( g, vec2( -20.1, 1.4 ), vec2( -21.9, 1.5 ) ), edgeD( g, vec2( -21.9, 1.5 ), vec2( -22.7, 0.58 ) ), 0.12 ), 0.12 );
    dS = smax( dS, 1.2 - 0.14 * ( vObj.y - 0.62 ) - ax, 0.08 );
    float post = 0.045 - abs( vObj.z + 21.25 );
    float dT = smax( roundBox( vec2( ax - 0.62, vObj.z + 21.0 ), vec2( 0.4, 0.3 ), 0.1 ), 1.75 - vObj.y, 0.05 );
    float d = min( min( dF, max( dS, post ) ), dT );`;

export function buildC17(config) {
  const b = new Builder(config, { color: 0x7f8a92, roughness: 0.62, metalness: 0.08 }, /* glsl */`
    bool body = abs( vObj.x ) < 3.5 && vObj.y < 3.5;
    if ( body && vObj.z < -17.5 ) {
      ${WINDSHIELD_GLSL}
      float frame = up * inside( d - 0.05 ), glassIn = up * inside( d );
      col = mix( col, vec3( 0.12, 0.13, 0.14 ), frame );
      col = mix( col, vec3( 0.018, 0.026, 0.036 ), glassIn ); rough = mix( rough, 0.06, glassIn ); metal = mix( metal, 0.1, glassIn );
      col = mix( col, col * 0.8, 1.0 - smoothstep( -23.35, -23.3, vObj.z ) );                                    // 雷達罩
    }
    if ( body && abs( vObj.x ) > 2.2 ) {                                                                         // 前方人員門與側面空降門
      float door = min( abs( roundBox( vec2( vObj.z + 17.4, vObj.y + 1.0 ), vec2( 0.5, 0.95 ), 0.14 ) ), abs( roundBox( vec2( vObj.z - 11.4, vObj.y + 1.3 ), vec2( 0.55, 1.0 ), 0.14 ) ) );
      col = mix( col, col * 0.5, inside( door - 0.02 ) );
      float port = roundBox( vec2( vObj.z - 11.4, vObj.y + 0.8 ), vec2( 0.14, 0.17 ), 0.1 );
      col = mix( col, vec3( 0.03, 0.04, 0.05 ), inside( port ) );
    }
    col *= 1.0 + 0.06 * ( airNoise( vObj * 0.6 ) - 0.5 );
  `, null, 0.35);
  b.mesh(fuselage(BODY, { seg: 88, step: 0.35 }), undefined, 1.2);
  // 翼身整流罩、主輪艙側莢
  b.mesh(fuselage([[-9.5, 2.5, 0.4, 0.3, 0.3], [-6.5, 2.7, 2.5, 1.05, 0.6, 2.4], [1.5, 2.8, 2.6, 1.0, 0.6, 2.4], [6.5, 2.7, 1.6, 0.75, 0.5, 2.2], [9.5, 2.6, 0.2, 0.5, 0.3]], { seg: 48, step: 0.4 }), undefined, 1.2);
  b.both(fuselage([[-6.6, -1.9, 0.2, 0.2, 0.2], [-4.4, -2.2, 1.35, 0.95, 0.95, 2.4], [-1.5, -2.25, 1.75, 1.15, 1.25, 2.7, 3], [5.0, -2.25, 1.75, 1.15, 1.25, 2.7, 3], [8.2, -2.1, 1.2, 0.8, 0.9, 2.4], [11.2, -1.9, 0.15, 0.15, 0.15]], { seg: 48, step: 0.4, x: 3.35 }), undefined, 1.2);

  // 主翼：25° 後掠、下反，翼尖小翼
  const wing = [
    { p: [1.5, 3.42, -7.4], c: 12.6, t: 0.135 }, { p: [3.0, 3.3, -6.6], c: 11.7, t: 0.13 }, { p: [9.2, 2.95, -3.35], c: 8.3, t: 0.12 }, { p: [18, 2.42, 1.25], c: 5.2, t: 0.11 },
    { p: [24.6, 2.02, 4.7], c: 2.95, t: 0.1 }, { p: [25.15, 2.25, 5.15], c: 2.7, t: 0.08 }, { p: [25.45, 3.0, 5.75], c: 2.2, t: 0.07 }, { p: [25.82, 4.85, 7.35], c: 1.05, t: 0.06 },
  ];
  b.wing(wing, [{ s0: 1.03, s1: 1.96, c: 0.7, mix: M.flap, max: 0.66 }, { s0: 2.02, s1: 2.72, c: 0.7, mix: M.flap, max: 0.66 }, { s0: 2.76, s1: 3.9, c: 0.76, mix: M.aileron, max: 0.42 }]);
  // 襟翼滑軌整流罩：C-17 的特徵，明顯突出後緣下方
  for (const [x, y, z, l] of [[4.6, 2.55, 0.6, 6.4], [9.4, 2.35, 1.0, 5.4], [12.6, 2.15, 2.2, 4.8], [16.2, 1.98, 3.6, 4.2]]) {
    b.both(fuselage([[z, y + 0.15, 0.03, 0.03, 0.03], [z + l * 0.3, y, 0.26, 0.24, 0.42], [z + l * 0.65, y - 0.02, 0.28, 0.28, 0.42], [z + l, y + 0.02, 0.04, 0.05, 0.05]], { seg: 16, x }));
  }
  for (const s of [1, -1]) {
    turbofan(b, { x: s * 7.3, y: 0.9, z: -9.2, scale: 0.77, blades: 36, wingY: 1.75, long: true });
    turbofan(b, { x: s * 14.5, y: 0.55, z: -5.4, scale: 0.77, blades: 36, wingY: 1.75, long: true });
  }

  // T 型尾翼
  const fin = [{ p: [0, 2.6, 16.6], c: 10.9, t: 0.11 }, { p: [0.0001, 3.9, 18.4], c: 9.2, t: 0.11 }, { p: [0.0002, 11.7, 22.6], c: 6.1, t: 0.1 }];
  b.mesh(wingPiece(fin, 0, 1, 0, 1)); b.mesh(wingPiece(fin, 1, 2, 0, 0.7));
  const f0 = sectionAt(fin, 1.002), f1 = sectionAt(fin, 1.97), A = [0, f0.p[1], f0.p[2] + f0.c * 0.7], B = [0, f1.p[1], f1.p[2] + f1.c * 0.7];
  b.rig.surfaces.push({ ...b.hinged(wingPiece(fin, 1.002, 1.985, 0.697, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.42 });
  b.mesh(fuselage([[21.4, 11.85, 0.03, 0.03, 0.03], [22.3, 11.85, 0.42, 0.44, 0.4], [26, 11.9, 0.46, 0.44, 0.4], [28.6, 11.95, 0.12, 0.14, 0.12], [28.85, 11.95, 0.03, 0.03, 0.03]], { seg: 28 }), undefined, 1.2);
  b.wing([{ p: [0.2, 12.0, 21.9], c: 6.0, t: 0.1 }, { p: [9.5, 11.7, 26.0], c: 2.5, t: 0.09 }, { p: [9.9, 11.69, 26.5], c: 1.8, t: 0.06 }], [{ s0: 0.06, s1: 0.97, c: 0.7, mix: M.elevator, max: 0.42 }]);
  // 機尾下方的穩定鰭
  b.both(wingPiece([{ p: [1.1, 1.0, 22.6], c: 3.0, t: 0.05 }, { p: [1.75, -0.2, 23.6], c: 1.5, t: 0.04 }], 0, 1, 0, 1));

  b.navLights([25.0, 2.15, 5.0], [0, 11.95, 28.9], 0.09);
  // 主輪：每側兩支前後排列的輪柱、各三輪並列；收起時輪軸轉 90° 收入側莢
  b.gear({ color: 0xdfe2e3, bayColor: 0xb9beb9,
    nose: { wheel: [0.51, 0.34], twin: 0.72, pivot: [0, -2.0, -18.4], stow: [0, -1.75, -20.6], win: [0.16, 0.84], thick: 0.13, lamps: [[0.3, 0.22], [0.3, -0.22]],
      braces: [{ to: [0, -2.0, -19.6], at: 0.45 }],
      bays: [{ dir: 'y', u: [-0.68, 0.68], z: [-21.2, -18.0], d: [-3.5, -1.3], roof: -1.1, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] }] },
    main: { wheel: [0.62, 0.46], twin: 1.45, rows: [[0, [-0.62, 0.2, 0.78]]], sets: [-1.3, 1.3], pivot: [4.0, -1.5, 1.66], stow: [3.92, -2.35, 1.72], axle: [0, 0.05, 1], win: [0.16, 0.84], thick: 0.17, cylinder: 0.6,
      braces: [{ to: [3.0, -1.9, 1.66], at: 0.42, r: 0.09, bend: [0, 0, 1] }],
      bays: [{ dir: 'y', u: [2.95, 4.95], z: [-0.85, 4.2], d: [-3.8, -2.2], roof: -1.5, roofOut: -2.15, doors: [{ k: [0, 0.42], hinge: 'lo', open: 1.45 }, { k: [0.42, 1], hinge: 'hi', open: 2.5 }] }] },
  });
  b.cargoBay({ floor: -2.85, width: 2.6, ceil: 0.95, front: -13, sill: 13.6,
    ramp: { u: 2.15, z: [13.6, 19.8], d: [-3.4, -0.5], ground: 0.25 },
    doors: { type: 'aft', u: 1.55, z: [19.86, 23.9], d: [-1.6, 1.0], open: 0.62 },
    tail: [[16.5, 2.55, 1.35, -1.8], [19.8, 2.5, 1.9, -0.72], [23.8, 1.75, 2.2, 0.72], [24.4, 0.6, 1.6, 0.9]] });
  return b.finish();
}
