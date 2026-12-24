/**
 * Rockwell B-1B Lancer — 翼身融合、可變後掠翼（全長 44.5 m、翼展 41.8 m／24.1 m、高 10.4 m）
 *
 * 機身與翼根融合體由 LatheGeometry 逐站壓扁而成；主翼、尾翼與前翼以翼剖面 ExtrudeGeometry 擠出。
 * 左右主翼各自掛在獨立的樞軸 Group，後掠角由 AircraftModelLoader 依 telemetry.wing 每幀旋轉（15°～67.5°）。
 */
import * as THREE from 'three';
import { Builder, MIX as M, rib, sectionAt, tube } from './kit.js';
import { extrudedWing, latheBody, turned, upperPanel } from './forms.js';

const Z = -24.7;                                         // 機首 z；以下測站以「距機首」書寫
const aft = (list) => list.map(([s, ...r]) => [s + Z, ...r]);
/** 主翼轉軸（右側，模型空間） */
export const WING_PIVOT = [4.2, -0.06, -1.3];

/** 機首外形；座艙內壁共用同一組 */
export const NOSE_STATIONS = aft([
  [0, 0, 0.012, 0.012, 0.012, 2], [0.35, 0.02, 0.17, 0.15, 0.13, 2], [1.1, 0.06, 0.44, 0.38, 0.3, 2], [2.2, 0.16, 0.77, 0.72, 0.52, 2], [3.4, 0.3, 1.02, 0.96, 0.75, 2], [4.6, 0.42, 1.2, 1.12, 0.93, 2],
  [5.4, 0.5, 1.29, 1.26, 1.05, 2], [6.3, 0.62, 1.37, 1.58, 1.2, 2.05], [7.2, 0.72, 1.43, 1.86, 1.32, 2.1], [8.4, 0.8, 1.48, 1.98, 1.42, 2.15], [10, 0.82, 1.52, 1.99, 1.44, 2.2],
]);
const BODY = [...NOSE_STATIONS, ...aft([
  [13, 0.78, 1.6, 1.8, 1.4, 2.2, 2.6], [18.5, 0.75, 1.7, 1.55, 1.37, 2.2, 3], [24, 0.75, 1.9, 1.55, 1.37, 2.2, 3.2], [30, 0.78, 2.1, 1.6, 1.4, 2.2, 3], [34.5, 0.85, 2.12, 1.62, 1.4, 2.1, 2.6],
  [38, 0.95, 1.72, 1.42, 1.16, 2, 2.2], [41, 0.9, 1.08, 0.98, 0.78, 2], [43.2, 0.78, 0.5, 0.48, 0.42, 2], [44.3, 0.68, 0.12, 0.12, 0.11, 2], [44.5, 0.66, 0.01, 0.01, 0.01, 2],
])];

/** 風擋帶號距離 d（玻璃內為負）：正面兩片與左右各兩片側窗 */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 1.0, vObj.y ) * step( vObj.z, -16.2 );
    vec2 f = vec2( ax, vObj.z ), g = vec2( vObj.z, vObj.y );
    float dF = smax( smax( 0.035 - ax, ax - 0.86 - 0.16 * ( vObj.z + 19.2 ), 0.05 ), smax( -19.42 + 0.42 * ax * ax - vObj.z, vObj.z + 18.25 - 0.1 * ax, 0.06 ), 0.08 );
    float dS = smax( smax( 1.4 + 0.06 * ( vObj.z + 19.0 ) - vObj.y, vObj.y - 2.2 - 0.1 * ( vObj.z + 17.6 ), 0.08 ), smax( -19.2 + 0.95 * ( vObj.y - 1.4 ) - vObj.z, vObj.z + 16.75 + 0.35 * ( vObj.y - 1.6 ), 0.1 ), 0.1 );
    dS = smax( dS, 0.93 + 0.16 * ( min( vObj.z, -18.1 ) + 19.2 ) - ax, 0.05 );
    dS = max( dS, 0.04 - abs( vObj.z + 17.85 + 0.35 * ( vObj.y - 1.8 ) ) );
    float d = min( dF, dS );`;

/** 主翼測站（15° 展開位置）；x < 5 的翼根藏在融合體內 */
const lead = (x) => 21.9 + (x - 5.2) * 0.268 + Z, trail = (x) => 27.62 + (x - 5.2) * 0.083 + Z, wy = (x) => -0.06 + (x - 5) * 0.012;
const wingRib = (x, t, a = 0, c = 0) => rib(x, wy(x), lead(x) + a, trail(x) - c, t);
const WING = [wingRib(3.1, 0.1), wingRib(5.3, 0.1), wingRib(9, 0.095), wingRib(13, 0.088), wingRib(17, 0.08), wingRib(19.9, 0.074), wingRib(20.55, 0.066, 0.18, 0.03), wingRib(20.9, 0.05, 0.75, 0.12)];

export function buildB1B(config) {
  const b = new Builder(config, { color: 0x4a5058, metalness: 0.35, roughness: 0.55 }, /* glsl */`
    bool body = abs( vObj.x ) < 2.3 && vObj.y > -0.8 && vObj.y < 3.2;
    if ( body && vObj.z < -15.5 ) {
      ${WINDSHIELD_GLSL}
      float frame = up * inside( d - 0.06 ), pane = up * inside( d );
      col = mix( col, vec3( 0.045, 0.048, 0.052 ), frame );
      vec3 gold = mix( vec3( 0.16, 0.105, 0.035 ), vec3( 0.05, 0.036, 0.018 ), smoothstep( 1.5, 2.5, vObj.y ) );        // 鍍金膜
      col = mix( col, gold, pane ); rough = mix( rough, 0.06, pane ); metal = mix( metal, 0.92, pane );
      col = mix( col, col * 0.7, 1.0 - smoothstep( -21.32, -21.28, vObj.z ) );                                         // 雷達罩
      float hatch = roundBox( vec2( abs( vObj.x ) - 0.62, vObj.z + 16.1 ), vec2( 0.42, 0.48 ), 0.08 );
      if ( vObj.y > 2.0 ) col = mix( col, col * 0.55, inside( abs( hatch ) - 0.018 ) );                                 // 彈射艙蓋
      // 受油口的白色導引線
      float guide = min( abs( vObj.x ) , abs( abs( vObj.x ) - 0.32 ) ) - 0.022;
      col = mix( col, vec3( 0.55, 0.56, 0.56 ), inside( guide ) * step( vObj.z, -20.1 ) * step( -21.2, vObj.z ) * step( 0.6, vObjN.y ) );
    }
    // 翼根融合體的滑動密封板與機背走道線
    if ( vObj.y > 0.0 && abs( vObj.x ) > 2.2 && abs( vObj.x ) < 5.3 && vObj.z > -3.0 && vObj.z < 8.2 ) {
      float slot = abs( vObj.z - 0.3 - ( abs( vObj.x ) - 3.6 ) * 1.6 ) - 0.03;
      col = mix( col, col * 0.55, inside( slot ) );
    }
    float worn = airNoise( vObj * vec3( 0.9, 1.4, 0.22 ) );
    col *= 0.88 + 0.22 * worn;
    rough = clamp( rough + ( worn - 0.5 ) * 0.2, 0.25, 0.9 );
    // 發動機艙後段的煙燻
    float soot = smoothstep( 5.0, 8.0, vObj.z ) * step( vObj.y, -0.6 ) * step( 1.9, abs( vObj.x ) ) * step( abs( vObj.x ), 5.9 );
    col = mix( col, col * 0.55, soot * ( 0.6 + 0.4 * worn ) );
  `, { color: 0x3a3f46, roughness: 0.6 }, 0.55);

  // 中央機身，以及由機首兩側一路展寬到翼根的融合體（上指數 1.25：往外緣收薄）
  b.mesh(latheBody(BODY, { seg: 88, step: 0.34 }), undefined, 1.2);
  b.mesh(latheBody(aft([
    [7.4, 0.2, 0.7, 0.2, 0.2, 1.4], [9.6, 0.12, 1.52, 0.5, 0.42, 1.35, 1.5], [12.9, 0.05, 2.04, 0.86, 0.56, 1.3, 1.6], [17.2, -0.02, 3.08, 1.22, 0.6, 1.25, 1.9], [20, -0.05, 4.18, 1.38, 0.6, 1.25, 2.4],
    [21.9, -0.06, 5.22, 1.44, 0.6, 1.25, 2.8], [24, -0.06, 5.42, 1.44, 0.62, 1.28, 3], [28, -0.06, 5.36, 1.38, 0.62, 1.28, 3], [30.6, -0.05, 5.28, 1.15, 0.58, 1.3, 2.6], [32.4, 0, 5.12, 0.5, 0.36, 1.4, 1.8], [33.1, 0.04, 4.9, 0.05, 0.05, 2],
  ]), { seg: 104, step: 0.36 }), undefined, 1.0);
  // 機鼻空速管
  b.mesh(turned([[0, -1.15], [0.018, -1.13], [0.022, -0.5], [0.04, 0.15]], 0, 0, Z, { seg: 12 }), b.metal);

  /* 主翼：左右獨立樞軸 */
  const [px, py, pz] = WING_PIVOT;
  const parents = [1, -1].map((side) => { const node = b.pivot([side * px, py, pz]); b.rig.wings.push({ node, side, axis: new THREE.Vector3(0, -1, 0) }); return node; });
  const flap = (s, t) => -t.flaps * 1.3;
  b.wing(WING, [{ s0: 1.04, s1: 1.98, c: 0.74, mix: flap, max: 0.62 }, { s0: 2.0, s1: 2.98, c: 0.74, mix: flap, max: 0.62 }, { s0: 3.0, s1: 3.98, c: 0.74, mix: flap, max: 0.62 }, { s0: 4.0, s1: 4.9, c: 0.75, mix: flap, max: 0.62 }], { parents, piece: extrudedWing });
  [1, -1].forEach((side, k) => {
    const place = (g) => (side > 0 ? g : (g.scale(-1, 1, 1), g.index.array.reverse(), g));
    const at = (p) => [side * p[0], p[1], p[2]];
    // 前緣縫翼：七段，隨襟翼向前下方滑出
    for (let i = 0; i < 7; i++) {
      const s0 = 1.06 + (i * 3.86) / 7, s1 = 1.06 + ((i + 1) * 3.86) / 7 - 0.02, up = upperPanel(WING, s0, s1, 0, 0.13, { lift: 0.014, thick: 0.03 }), dn = upperPanel(WING, s0, s1, 0, 0.07, { lift: 0.014, thick: 0.03, under: true });
      const node = b.pivot(at(up.hinge[0]), parents[k]);
      b.mesh(place(up.geometry), b.paint, 0.5, node); b.mesh(place(dn.geometry), b.paint, 0.5, node);
      const h = up.hinge.map(at), axis = new THREE.Vector3(...h[1]).sub(new THREE.Vector3(...h[0])).normalize().multiplyScalar(side);
      b.rig.slats.push({ node, base: node.position.clone(), move: new THREE.Vector3(side * -0.05, -0.12, -0.27), axis, angle: -0.34 });
    }
    // 翼上擾流板：滾轉時單側升起，減速時左右齊開
    for (let i = 0; i < 4; i++) {
      const s0 = 1.3 + i * 0.66, p = upperPanel(WING, s0, s0 + 0.62, 0.55, 0.73, { lift: 0.016 }), h = p.hinge.map(at);
      const axis = h[1].map((v, j) => side * (v - h[0][j]));
      b.rig.surfaces.push({ ...b.hinged(place(p.geometry), h[0], axis, b.paint, parents[k]), side, mix: (s, t) => Math.max(0, Math.max(0, s * t.controls.roll) * (1 - 0.6 * t.wing) + t.airbrake * 0.9), max: 0.95 });
    }
  });

  /* 發動機艙：左右各兩具並列，矩形斜切進氣口過渡到圓形尾段 */
  const box8 = (x, y, w, h, k = 1) => [[x + w, y + h * 0.55], [x + w * 0.62 * k, y + h], [x - w * 0.62 * k, y + h], [x - w, y + h * 0.55], [x - w, y - h * 0.55], [x - w * 0.62 * k, y - h], [x + w * 0.62 * k, y - h], [x + w, y - h * 0.55]];
  const round8 = (x, y, r) => [[0.924, 0.383], [0.383, 0.924], [-0.383, 0.924], [-0.924, 0.383], [-0.924, -0.383], [-0.383, -0.924], [0.383, -0.924], [0.924, -0.383]].map(([c, s]) => [x + r * c, y + r * s]);
  for (const x of [2.92, 4.72]) {
    b.intake(aft([[22.5, box8(x, -1.43, 0.66, 0.84, 1.45)], [24.2, box8(x, -1.5, 0.8, 0.92, 1.3)], [26.6, round8(x, -1.52, 0.97)], [30.2, round8(x, -1.5, 0.98)], [32.4, round8(x, -1.45, 0.83)]]), { sub: 5, step: 0.3, face: (_, y) => 0.42 * (-0.6 - y), fade: 1.7, depth: 2.4, ductY: 0.12 });
    b.roundNozzle({ x, y: -1.45, z: 32.35 + Z, r0: 0.82, r1: 0.5, open: 0.74, len: 1.5, petals: 12 });
    // 噴嘴外的隔熱整流環
    b.both(turned([[0.86, 32.1 + Z], [0.87, 32.4 + Z], [0.84, 32.5 + Z], [0.8, 32.5 + Z]], x, -1.45), b.metal, 0.6);
  }
  // 兩具發動機之間、以及短艙與翼下的整流
  b.both(latheBody(aft([[25.7, -0.8, 0.5, 0.3, 0.3], [26.8, -0.95, 1.55, 0.5, 0.45, 2.6], [29.5, -0.95, 1.55, 0.5, 0.45, 2.6], [31.4, -0.82, 0.8, 0.42, 0.25, 2.2], [32.3, -0.72, 0.46, 0.27, 0.12], [33.6, -0.68, 0.1, 0.2, 0.06]]), { seg: 40, x: 3.82 }), undefined, 1.0);
  b.both(latheBody(aft([[23.6, -2.0, 0.05, 0.05, 0.05], [25.6, -2.1, 0.45, 0.4, 0.14, 2, 2.4], [30, -2.05, 0.45, 0.4, 0.14, 2, 2.4], [32.4, -1.8, 0.05, 0.05, 0.05]]), { seg: 24, x: 3.82 }), undefined, 1.0);

  /* 垂直尾翼與中段的十字形平尾 */
  const F = (y, a, c, t, i) => ({ p: [0.0001 * i, y, a + Z], c: c - a, t });
  const fin = [F(1.9, 33.3, 41.35, 0.075, 0), F(2.55, 35.1, 41.6, 0.09, 1), F(3.45, 36.75, 41.92, 0.095, 2), F(4.2, 37.5, 42.12, 0.095, 3), F(6.7, 40.0, 42.88, 0.085, 4), F(6.98, 40.6, 42.92, 0.06, 5)];
  b.mesh(extrudedWing(fin, 0, 2.45, 0, 1), undefined, 0.6); b.mesh(extrudedWing(fin, 2.45, 5, 0, 0.72), undefined, 0.6);
  const f0 = sectionAt(fin, 2.47), f1 = sectionAt(fin, 4.9), A = [0, f0.p[1], f0.p[2] + f0.c * 0.72], B = [0, f1.p[1], f1.p[2] + f1.c * 0.72];
  b.rig.surfaces.push({ ...b.hinged(extrudedWing(fin, 2.47, 4.98, 0.716, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.42 });
  b.mesh(latheBody(aft([[36.6, 3.62, 0.02, 0.02, 0.02], [37.6, 3.62, 0.2, 0.2, 0.2], [40.5, 3.64, 0.24, 0.23, 0.23], [43, 3.66, 0.12, 0.12, 0.12], [43.9, 3.66, 0.01, 0.01, 0.01]]), { seg: 28 }), undefined, 1.2);
  b.allMoving([rib(0.16, 3.63, 37.7 + Z, 42.55 + Z, 0.075), rib(3.5, 3.63, 39.62 + Z, 42.95 + Z, 0.07), rib(6.5, 3.63, 41.32 + Z, 43.3 + Z, 0.06), rib(6.84, 3.63, 41.85 + Z, 43.28 + Z, 0.045)], 40.6 + Z, (s, t) => t.controls.pitch * 0.85 + s * t.controls.roll * 0.3, 0.38, { piece: extrudedWing });

  /* 機鼻兩側下反 30° 的小前翼（SMCS）：低空減震用，隨俯仰微幅偏轉 */
  b.allMoving([rib(1.06, -0.02, 4.72 + Z, 6.05 + Z, 0.06), rib(1.9, -0.5, 5.62 + Z, 6.12 + Z, 0.05)], 5.6 + Z, (s, t) => -t.controls.pitch * 0.7, 0.3, { piece: extrudedWing });

  /* 起落架 */
  b.gear({ color: 0xe2e4e5, bayColor: 0xd9dbd8,
    nose: { wheel: [0.45, 0.3], twin: 0.6, pivot: [0, -0.4, -15.9], stow: [0, -0.18, -18.45], win: [0.16, 0.84], thick: 0.1, lamps: [[0.4, -0.18], [0.4, 0.18]],
      braces: [{ to: [0, -0.35, -14.6], at: 0.45 }],
      bays: [{ dir: 'y', u: [-0.6, 0.6], z: [-19.05, -15.35], d: [-1.1, -0.1], roof: 0.34, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] }] },
    main: { wheel: [0.585, 0.4], twin: 0.9, axles: [-0.66, 0.66], pivot: [1.72, -0.35, 0.75], stow: [1.0, 0.06, 3.35], win: [0.15, 0.85], thick: 0.14, tilt: -0.12,
      braces: [{ to: [0.7, -0.3, 0.75], at: 0.48 }, { to: [1.6, -0.3, -0.6], at: 0.42, kind: 'ram' }],
      bays: [{ dir: 'y', u: [0.14, 1.98], z: [0.1, 5.1], d: [-1.1, -0.1], roof: 0.95, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.35 }] }] },
  });
  /* 機腹艙門：前方長艙與後方短艙，皆為空艙 */
  const bay = (z0, z1) => ({ dir: 'y', u: [-1.12, 1.12], z: [z0, z1], d: [-1.2, -0.1], roof: 1.35, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.6 }, { k: [0.5, 1], hinge: 'hi', open: 1.6 }] });
  b.bays([bay(-12.3, -2.9), bay(5.5, 9.7)]);
  b.navLights([5.2, 0.05, -2.9], [0, 0.66, 19.82], 0.06);
  return b.finish();
}
