/** Boeing 787-9 */
import { Builder, MIX as M, fuselage, sectionAt, wingPiece } from './kit.js';
import { turbofan } from './airliner.js';

/** 機首外形；座艙內壁共用同一組，確保內外的風擋對齊 */
export const NOSE_STATIONS = [
    [-29.8, -0.95, 0.01, 0.01, 0.01, 2], [-29.76, -0.95, 0.26, 0.22, 0.2, 2], [-29.6, -0.93, 0.58, 0.49, 0.45, 2], [-29.2, -0.88, 1.02, 0.88, 0.8, 2], [-28.4, -0.74, 1.55, 1.4, 1.2, 2], [-27.2, -0.55, 2.02, 2.05, 1.7, 2],
    [-25.6, -0.33, 2.42, 2.6, 2.18, 2], [-23.5, -0.12, 2.72, 2.88, 2.6, 2], [-20.5, 0, 2.885, 2.97, 2.97, 2],
];

/** 四片風擋的帶號距離 d（玻璃內為負）與適用範圍 up；外觀與座艙內壁共用 */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 0.3, vObj.y ) * step( vObj.z, -25.0 );
    vec2 f = vec2( ax, vObj.y ), g = vec2( vObj.z, vObj.y );
    float dF = smax( smax( edgeD( f, vec2( 0.045, 0.70 ), vec2( 1.07, 0.66 ) ), edgeD( f, vec2( 1.07, 0.66 ), vec2( 0.96, 1.52 ) ), 0.12 ), smax( edgeD( f, vec2( 0.96, 1.52 ), vec2( 0.045, 1.60 ) ), edgeD( f, vec2( 0.045, 1.60 ), vec2( 0.045, 0.70 ) ), 0.08 ), 0.1 );
    float dS = smax( smax( edgeD( g, vec2( -27.74, 0.66 ), vec2( -25.62, 0.74 ) ), edgeD( g, vec2( -25.62, 0.74 ), vec2( -25.30, 1.02 ) ), 0.12 ), smax( edgeD( g, vec2( -25.30, 1.02 ), vec2( -25.95, 1.49 ) ), edgeD( g, vec2( -25.95, 1.49 ), vec2( -26.58, 1.50 ) ), 0.12 ), 0.1 );
    dS = smax( dS, 1.16 - 0.12 * ( vObj.y - 0.66 ) - ax, 0.1 );
    float d = min( dF, dS );`;

export function build787(config) {
  const b = new Builder(config, { color: 0xcdd1d4, roughness: 0.32, metalness: 0.05 }, /* glsl */`
    float a = atan( vObj.x, vObj.y );
    float side = step( 2.4, abs( vObj.x ) ) * step( abs( vObj.x ), 3.2 );
    // 機腹灰、腰線藍、垂尾藍
    float body = step( length( vObj.xy ), 3.25 );
    col = mix( col, vec3( 0.42, 0.45, 0.48 ), body * ( 1.0 - smoothstep( -1.42, -1.38, vObj.y ) ) );
    float swoosh = -1.0 - 0.42 * ( 1.0 - smoothstep( -27.5, -19.0, vObj.z ) ) + 0.0016 * pow( max( vObj.z + 14.0, 0.0 ), 2.0 );
    col = mix( col, vec3( 0.012, 0.075, 0.24 ), body * smoothstep( swoosh - 0.42, swoosh - 0.38, vObj.y ) * ( 1.0 - smoothstep( swoosh, swoosh + 0.04, vObj.y ) ) * step( -26.0, vObj.z ) );
    float fin = step( 3.0, vObj.y ) * step( 16.0, vObj.z );
    float finMix = max( fin, body * step( swoosh, vObj.y ) * smoothstep( 21.4, 21.6, vObj.z + vObj.y * 0.5 ) );
    col = mix( col, vec3( 0.012, 0.075, 0.24 ), finMix );
    col = mix( col, vec3( 0.03, 0.32, 0.55 ), fin * smoothstep( 0.0, 0.1, sin( vObj.z * 0.55 - vObj.y * 0.75 ) ) );
    // 客艙窗與艙門
    float wz = ( fract( vObj.z / 0.62 ) - 0.5 ) * 0.62;
    float win = side * step( -23.0, vObj.z ) * step( vObj.z, 21.0 ) * inside( roundBox( vec2( wz, vObj.y - 0.62 ), vec2( 0.14, 0.235 ), 0.1 ) );
    float door = 0.0;
    for ( int i = 0; i < 4; i++ ) { float dz = vObj.z - ( -23.9 + float( i ) * 14.9 ); door = max( door, side * inside( abs( roundBox( vec2( dz, vObj.y - 0.35 ), vec2( 0.55, 0.98 ), 0.18 ) ) - 0.018 ) ); win *= step( 0.75, abs( dz ) ); }
    // 駕駛艙風擋：四片大玻璃（前二、側二），前片以正面投影、側片以側面投影描繪，中間留細立柱
    ${WINDSHIELD_GLSL}
    float cw = up * inside( d ), seal = up * inside( d - 0.035 ) * ( 1.0 - cw );
    float wiper = up * inside( abs( edgeD( f, vec2( 0.12, 0.62 ), vec2( 0.86, 0.80 ) ) ) - 0.012 ) * step( 0.12, ax ) * step( ax, 0.86 ) * step( vObj.z, -27.2 );
    float glass = max( win, cw * ( 1.0 - wiper ) );
    col = mix( col, vec3( 0.012, 0.016, 0.022 ), glass );
    col = mix( col, vec3( 0.10, 0.11, 0.12 ), seal );
    col = mix( col, col * 0.45, door );
    rough = mix( rough, 0.06, glass );
  `);
  b.mesh(fuselage([
    ...NOSE_STATIONS,
    [0, 0, 2.885, 2.97, 2.97, 2], [14, 0, 2.885, 2.97, 2.95, 2], [20, 0.35, 2.62, 2.62, 2.65, 2], [26, 1.05, 1.72, 1.78, 1.85, 2], [30.5, 1.55, 0.78, 0.9, 0.95, 2], [33, 1.75, 0.16, 0.26, 0.26, 2],
  ], { seg: 72, step: 0.35 }), undefined, 1.2);
  b.mesh(fuselage([[-10, -1.9, 0.4, 0.3, 0.6, 2.6], [-6, -1.9, 2.9, 1.0, 1.35, 3], [4, -1.9, 3.0, 1.0, 1.4, 3], [9, -1.9, 0.5, 0.3, 0.6, 2.6]], { seg: 40 }), undefined, 1.2); // 翼根整流罩
  b.wing([
    { p: [1.5, -1.75, -8.4], c: 13.6, t: 0.12 }, { p: [9.6, -1.25, -2.9], c: 7.3, t: 0.105 }, { p: [18.5, -0.35, 3.2], c: 4.6, t: 0.095 }, { p: [26.2, 0.75, 8.6], c: 2.5, t: 0.085 }, { p: [29.0, 1.25, 11.6], c: 1.15, t: 0.07 }, { p: [30.06, 1.45, 13.1], c: 0.35, t: 0.06 },
  ], [
    { s0: 0.2, s1: 0.94, c: 0.76, mix: M.flap, max: 0.5 }, { s0: 1.06, s1: 1.9, c: 0.76, mix: M.flap, max: 0.5 }, { s0: 1.95, s1: 2.85, c: 0.76, mix: M.aileron, max: 0.4 },
  ]);
  b.wing([{ p: [0.4, 1.35, 25.2], c: 6.4, t: 0.09 }, { p: [9.3, 2.0, 31.4], c: 2.2, t: 0.08 }, { p: [9.9, 2.05, 32.4], c: 1.0, t: 0.06 }], [{ s0: 0.2, s1: 0.95, c: 0.7, mix: M.elevator, max: 0.4 }]);
  // 單一垂尾
  const fin = [{ p: [0, 2.0, 20.6], c: 9.6, t: 0.09 }, { p: [0.0001, 10.6, 28.4], c: 3.6, t: 0.085 }, { p: [0.0002, 11.4, 29.9], c: 1.9, t: 0.06 }];
  b.mesh(wingPiece(fin, 0, 0.14, 0, 1)); b.mesh(wingPiece(fin, 0.14, 1, 0, 0.68)); b.mesh(wingPiece(fin, 1, 2, 0, 1));
  const f0 = sectionAt(fin, 0.14), f1 = sectionAt(fin, 1);
  const A = [0, f0.p[1], f0.p[2] + f0.c * 0.68], B = [0, f1.p[1], f1.p[2] + f1.c * 0.68];
  b.rig.surfaces.push({ ...b.hinged(wingPiece(fin, 0.145, 0.995, 0.685, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.4 });
  for (const side of [1, -1]) turbofan(b, { x: side * 9.75, y: -3.05, z: -8.6, chevrons: 18, blades: 18, wingY: 1.75 });
  // 主輪架四輪向內收入翼根整流罩；艙門在放下後關回，翼下的門固定在支柱上
  b.gear({
    nose: { wheel: [0.508, 0.406], twin: 0.72, pivot: [0, -2.1, -24.2], stow: [0, -1.65, -26.9], win: [0.16, 0.84], thick: 0.12, lamps: [[0.3, 0.2], [0.3, -0.2]],
      braces: [{ to: [0, -2.0, -25.6], at: 0.45 }],
      bays: [
        { dir: 'y', u: [-0.66, 0.66], z: [-27.55, -24.9], d: [-3.0, -1.4], roof: -1.08, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5, stay: false }, { k: [0.5, 1], hinge: 'hi', open: 1.5, stay: false }] },
        { dir: 'y', u: [-0.5, 0.5], z: [-24.9, -23.7], d: [-3.2, -1.8], roof: -1.6, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] },
      ] },
    main: { wheel: [0.686, 0.533], twin: 1.52, axles: [-0.755, 0.755], tilt: 0.21, pivot: [4.9, -1.56, 1.3], stow: [1.75, -1.76, 1.3], win: [0.16, 0.84], thick: 0.19,
      braces: [{ to: [3.0, -1.9, 1.3], at: 0.5, r: 0.09, bend: [0, 0, -1] }, { to: [4.7, -1.8, -0.5], at: 0.5, r: 0.08, bend: [0, 1, 0] }],
      bays: [
        { dir: 'y', u: [0.12, 2.75], z: [-0.4, 3.0], d: [-3.7, -1.92], roof: -0.7, roofOut: -1.5, doors: [{ k: [0, 1], hinge: 'lo', open: 1.35, stay: false }] },
        { dir: 'y', u: [2.75, 5.15], z: [0.8, 1.8], d: [-3.5, -1.5], roof: -1.45 },
      ],
      legDoor: { dir: 'y', u: [2.76, 5.14], z: [0.83, 1.77], d: [-3.5, -1.5] } },
  });
  return b.finish();
}
