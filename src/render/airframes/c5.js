/** Lockheed C-5M Super Galaxy — 雙層巨型機身、高置後掠翼、T 型尾翼、可開啟的機尾跳板與對開艙門（全長 75.53 m、翼展 67.91 m、高 19.84 m） */
import { Builder, MIX as M, fuselage, sectionAt, wingPiece } from './kit.js';
import { turbofan } from './airliner.js';

/** 機首外形；座艙內壁共用同一組。飛行甲板在上層，下方是可掀起的機首罩 */
export const NOSE_STATIONS = [
  [-34.8, -1.75, 0.01, 0.01, 0.01, 2], [-34.7, -1.75, 0.6, 0.62, 0.55, 2], [-34.2, -1.7, 1.25, 1.4, 1.15, 2], [-33.2, -1.55, 1.95, 2.4, 1.75, 2], [-31.8, -1.3, 2.55, 3.45, 2.35, 2, 2.1],
  [-30.0, -1.0, 3.05, 4.3, 2.95, 2, 2.2], [-27.5, -0.65, 3.45, 4.78, 3.5, 2, 2.5], [-24, -0.45, 3.6, 4.85, 3.8, 2, 2.8],
];
const BODY = [
  ...NOSE_STATIONS, [15, -0.45, 3.6, 4.85, 3.8, 2, 2.8], [20.5, 0.05, 3.5, 4.35, 3.4, 2, 2.8], [27, 1.35, 2.95, 3.0, 2.6, 2, 2.6], [33.5, 2.6, 1.95, 1.75, 1.75, 2, 2.4], [37.6, 3.3, 0.8, 0.85, 0.85, 2], [38.8, 3.5, 0.2, 0.25, 0.25, 2],
];

export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 1.75, vObj.y ) * step( vObj.z, -27.6 );
    vec2 f = vec2( ax, vObj.y ), g = vec2( vObj.z, vObj.y );
    float dF = smax( smax( edgeD( f, vec2( 0.05, 2.12 ), vec2( 0.98, 2.04 ) ), edgeD( f, vec2( 0.98, 2.04 ), vec2( 0.88, 2.78 ) ), 0.1 ), smax( edgeD( f, vec2( 0.88, 2.78 ), vec2( 0.05, 2.88 ) ), edgeD( f, vec2( 0.05, 2.88 ), vec2( 0.05, 2.12 ) ), 0.06 ), 0.08 );
    float dS = smax( smax( edgeD( g, vec2( -31.9, 2.0 ), vec2( -28.7, 2.06 ) ), edgeD( g, vec2( -28.7, 2.06 ), vec2( -28.7, 2.7 ) ), 0.12 ), smax( edgeD( g, vec2( -28.7, 2.7 ), vec2( -30.7, 2.8 ) ), edgeD( g, vec2( -30.7, 2.8 ), vec2( -31.9, 2.0 ) ), 0.12 ), 0.12 );
    dS = smax( dS, 1.06 - 0.12 * ( vObj.y - 2.04 ) - ax, 0.08 );
    float post = 0.045 - min( abs( vObj.z + 30.55 ), abs( vObj.z + 29.6 ) );
    float d = min( dF, max( dS, post ) );`;

export function buildC5(config) {
  const b = new Builder(config, { color: 0x858f96, roughness: 0.62, metalness: 0.08 }, /* glsl */`
    bool body = abs( vObj.x ) < 3.65 && vObj.y < 4.45;
    if ( body && vObj.z < -26.5 ) {
      ${WINDSHIELD_GLSL}
      float frame = up * inside( d - 0.05 ), glassIn = up * inside( d );
      col = mix( col, vec3( 0.12, 0.13, 0.14 ), frame );
      col = mix( col, vec3( 0.018, 0.026, 0.036 ), glassIn ); rough = mix( rough, 0.06, glassIn ); metal = mix( metal, 0.1, glassIn );
      col = mix( col, vec3( 0.10, 0.11, 0.12 ), 1.0 - smoothstep( -33.75, -33.7, vObj.z ) );                     // 黑色雷達罩
      float visor = abs( vObj.z + 27.4 - 0.16 * ( vObj.y - 1.6 ) );                                              // 機首罩的分界線
      col = mix( col, col * 0.45, inside( visor - 0.03 ) * step( vObj.y, 1.65 ) );
      col = mix( col, col * 0.45, inside( abs( vObj.y - 1.65 ) - 0.025 ) * step( vObj.z, -27.4 ) );
    }
    if ( body && abs( vObj.x ) > 1.8 ) {
      float wz = ( fract( vObj.z / 1.6 ) - 0.5 ) * 1.6;                                                          // 上層甲板的小窗
      float win = step( 5.0, vObj.z ) * step( vObj.z, 14.0 ) * inside( roundBox( vec2( wz, vObj.y - 2.3 ), vec2( 0.13, 0.17 ), 0.1 ) );
      col = mix( col, vec3( 0.03, 0.04, 0.05 ), win );
      float door = min( abs( roundBox( vec2( vObj.z + 25.2, vObj.y + 1.6 ), vec2( 0.5, 0.95 ), 0.14 ) ), abs( roundBox( vec2( vObj.z - 17.0, vObj.y + 1.7 ), vec2( 0.55, 1.0 ), 0.14 ) ) );
      col = mix( col, col * 0.5, inside( door - 0.02 ) );
    }
    col *= 1.0 + 0.06 * ( airNoise( vObj * 0.6 ) - 0.5 );
  `, null, 0.3);
  b.mesh(fuselage(BODY, { seg: 96, step: 0.4 }), undefined, 1.2);
  b.mesh(fuselage([[-12.5, 3.3, 0.4, 0.3, 0.3], [-9, 3.6, 2.7, 1.3, 0.8, 2.4], [2, 3.7, 2.8, 1.25, 0.8, 2.4], [9, 3.6, 1.7, 0.95, 0.6, 2.2], [13, 3.5, 0.2, 0.5, 0.3]], { seg: 48, step: 0.5 }), undefined, 1.2);   // 翼身整流罩
  b.both(fuselage([[-11.5, -2.6, 0.2, 0.2, 0.2], [-8.6, -2.9, 1.4, 1.1, 1.05, 2.4], [-5, -2.95, 1.85, 1.35, 1.5, 2.7, 3], [8.5, -2.95, 1.85, 1.35, 1.5, 2.7, 3], [12.5, -2.8, 1.3, 1.0, 1.1, 2.4], [16.5, -2.5, 0.15, 0.15, 0.15]], { seg: 48, step: 0.45, x: 3.3 }), undefined, 1.2);

  const wing = [
    { p: [1.5, 4.35, -9.9], c: 14.9, t: 0.13 }, { p: [3.0, 4.25, -9.0], c: 14.0, t: 0.125 }, { p: [13, 3.55, -3.8], c: 9.4, t: 0.115 }, { p: [24, 2.76, 1.95], c: 6.3, t: 0.11 },
    { p: [33.2, 2.1, 6.8], c: 3.9, t: 0.1 }, { p: [33.95, 2.05, 7.6], c: 2.5, t: 0.06 },
  ];
  b.wing(wing, [{ s0: 1.04, s1: 1.97, c: 0.74, mix: M.flap, max: 0.6 }, { s0: 2.03, s1: 2.8, c: 0.74, mix: M.flap, max: 0.6 }, { s0: 2.84, s1: 3.92, c: 0.77, mix: M.aileron, max: 0.4 }]);
  for (const [x, y, z, l] of [[5.0, 3.35, 0.6, 5.6], [9.0, 3.05, 1.4, 5.4], [14.6, 2.72, 2.6, 5.0], [18.2, 2.46, 3.9, 4.6], [22.0, 2.18, 5.1, 4.2]]) {
    b.both(fuselage([[z, y + 0.15, 0.03, 0.03, 0.03], [z + l * 0.3, y, 0.24, 0.24, 0.36], [z + l * 0.65, y, 0.26, 0.26, 0.34], [z + l, y + 0.05, 0.04, 0.05, 0.05]], { seg: 16, x }));
  }
  for (const s of [1, -1]) {
    turbofan(b, { x: s * 12.2, y: 1.35, z: -10.2, scale: 0.84, blades: 38, wingY: 1.8 });
    turbofan(b, { x: s * 18.9, y: 0.9, z: -6.7, scale: 0.84, blades: 38, wingY: 1.8 });
  }

  const fin = [{ p: [0, 3.6, 23.6], c: 13.6, t: 0.11 }, { p: [0.0001, 5.2, 25.9], c: 11.5, t: 0.11 }, { p: [0.0002, 13.7, 31.6], c: 7.7, t: 0.1 }];
  b.mesh(wingPiece(fin, 0, 1, 0, 1)); b.mesh(wingPiece(fin, 1, 2, 0, 0.72));
  const f0 = sectionAt(fin, 1.002), f1 = sectionAt(fin, 1.97), A = [0, f0.p[1], f0.p[2] + f0.c * 0.72], B = [0, f1.p[1], f1.p[2] + f1.c * 0.72];
  b.rig.surfaces.push({ ...b.hinged(wingPiece(fin, 1.002, 1.985, 0.717, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.4 });
  b.mesh(fuselage([[30.0, 13.8, 0.03, 0.03, 0.03], [31.2, 13.8, 0.5, 0.5, 0.45], [36.5, 13.85, 0.55, 0.45, 0.45], [40.2, 13.9, 0.14, 0.16, 0.14], [40.7, 13.9, 0.03, 0.03, 0.03]], { seg: 28 }), undefined, 1.2);
  b.wing([{ p: [0.2, 13.9, 30.8], c: 7.9, t: 0.1 }, { p: [10.05, 13.55, 36.4], c: 3.2, t: 0.09 }, { p: [10.45, 13.54, 36.9], c: 2.3, t: 0.06 }], [{ s0: 0.06, s1: 0.97, c: 0.72, mix: M.elevator, max: 0.4 }]);

  b.navLights([33.8, 2.1, 7.5], [0, 13.9, 40.75], 0.1);
  // 28 輪：鼻輪四輪並列；每側兩組六輪轉向架（前排兩輪、後排四輪），收起時轉 90° 收入側莢
  b.gear({ color: 0xdfe2e3, bayColor: 0xb9beb9,
    nose: { wheel: [0.62, 0.42], twin: 1.9, rows: [[0, [-1.02, -0.5, 0.5, 1.02]]], pivot: [0, -2.2, -20.4], stow: [0, -2.35, -18.1], win: [0.16, 0.84], thick: 0.16, lamps: [[0.3, 0.26], [0.3, -0.26]],
      braces: [{ to: [0, -2.2, -18.9], at: 0.45 }],
      bays: [{ dir: 'y', u: [-1.45, 1.45], z: [-20.9, -17.2], d: [-4.5, -2.4], roof: -1.6, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] }] },
    main: { wheel: [0.62, 0.43], twin: 1.3, rows: [[-0.95, [-0.33, 0.33]], [0.6, [-0.98, -0.5, 0.5, 0.98]]], sets: [-2.6, 2.6], pivot: [3.9, -2.0, 1.8], stow: [3.72, -3.15, 1.9], axle: [0, 0.05, 1], win: [0.16, 0.84], thick: 0.19, cylinder: 0.6,
      braces: [{ to: [2.8, -2.4, 1.8], at: 0.42, r: 0.1, bend: [0, 0, 1] }],
      bays: [{ dir: 'y', u: [2.55, 5.0], z: [-3.2, 6.9], d: [-4.6, -2.6], roof: -2.0, roofOut: -2.8, doors: [{ k: [0, 0.42], hinge: 'lo', open: 1.45 }, { k: [0.42, 1], hinge: 'hi', open: 2.5 }] }] },
  });
  b.cargoBay({ floor: -3.45, width: 2.85, ceil: 0.65, front: -15, sill: 19.6,
    ramp: { u: 2.3, z: [19.6, 27.0], d: [-3.9, -0.7], ground: 0.27 },
    doors: { type: 'side', u: 1.5, z: [27.06, 33.2], d: [-1.9, 1.6], open: 1.75 },
    tail: [[23.5, 2.74, 1.4, -1.78], [27, 2.6, 2.1, -0.55], [33, 1.78, 2.9, 1.18], [34, 0.6, 2.4, 1.8]] });
  return b.finish();
}
