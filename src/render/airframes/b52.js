/**
 * Boeing B-52H Stratofortress — 八具 TF33、高展弦比下垂長翼、自行車式起落架（全長 48.5 m、翼展 56.4 m、高 12.4 m）
 *
 * 機身為 LatheGeometry 車削後壓成帶圓角的方筒；主翼以翼剖面逐段擠出並沿翼展下垂。
 * 每一具發動機都有自己的唇口環、風扇、外涵排氣縫與尾噴嘴；機尾傘艙可在落地後拋出減速傘。
 */
import * as THREE from 'three';
import { Builder, MIX as M, rib, sectionAt } from './kit.js';
import { extrudedWing, latheBody, turned, upperPanel } from './forms.js';
import { fanTexture } from './airliner.js';
import { buildDragChute } from './dragChute.js';

const Z = -21;                                           // 機首 z；以下測站以「距機首」書寫
const aft = (list) => list.map(([s, ...r]) => [s + Z, ...r]);

/** 機首外形；座艙內壁共用同一組 */
export const NOSE_STATIONS = aft([
  [0, -0.32, 0.015, 0.015, 0.015, 2], [0.14, -0.32, 0.36, 0.33, 0.36, 2], [0.5, -0.3, 0.74, 0.66, 0.74, 2], [1.0, -0.24, 1.02, 0.86, 1.04, 2.1, 2.2], [1.55, -0.16, 1.22, 1.0, 1.3, 2.2, 2.4], [2.0, -0.1, 1.33, 1.22, 1.46, 2.3, 2.6],
  [2.5, -0.05, 1.42, 1.62, 1.6, 2.4, 2.8], [3.1, 0, 1.49, 1.84, 1.74, 2.6, 3], [4.2, 0, 1.55, 1.9, 1.84, 2.8, 3.3], [6.5, 0, 1.57, 1.9, 1.86, 2.9, 3.5],
]);
const BODY = [...NOSE_STATIONS, ...aft([
  [30.5, 0, 1.57, 1.9, 1.86, 2.9, 3.5], [34, 0.2, 1.5, 1.7, 1.72, 2.8, 3.2], [38, 0.42, 1.3, 1.46, 1.42, 2.6, 2.8], [42, 0.62, 1.06, 1.22, 1.14, 2.4], [46, 0.78, 0.8, 0.98, 0.86, 2.4], [47.8, 0.84, 0.7, 0.86, 0.74, 2.4], [48.32, 0.86, 0.6, 0.72, 0.62, 2.3], [48.5, 0.86, 0.36, 0.44, 0.38, 2.2],
])];

/** 風擋帶號距離 d（玻璃內為負）：正面四片、左右側窗各兩片與上方小窗 */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 0.6, vObj.y ) * step( vObj.z, -16.3 );
    float dF = smax( smax( 0.03 - ax, ax - 0.98, 0.04 ), smax( 0.9 + 0.05 * ax - vObj.y, vObj.y - 1.5 + 0.06 * ax, 0.05 ), 0.06 );
    dF = max( dF, 0.03 - abs( ax - 0.5 ) );
    dF = max( dF, vObj.z + 18.0 );
    float dS = smax( smax( 0.88 - vObj.y, vObj.y - 1.42, 0.06 ), smax( -18.75 + 0.5 * ( vObj.y - 0.9 ) - vObj.z, vObj.z + 16.95 + 0.15 * ( vObj.y - 0.9 ), 0.08 ), 0.08 );
    dS = smax( dS, 1.05 + 0.18 * ( vObj.z + 18.6 ) - ax, 0.05 );
    dS = max( dS, 0.04 - abs( vObj.z + 17.85 ) );
    float dT = smax( roundBox( vec2( ax - 0.5, vObj.z + 17.75 ), vec2( 0.26, 0.2 ), 0.06 ), 1.55 - vObj.y, 0.04 );
    float d = min( min( dF, dS ), dT );`;

/** 主翼：35° 後掠，向翼尖平順下垂約 1.5 m；翼根安裝角 6° 由剖面前後緣高低差略去，僅以翼面高度表現 */
const lead = (x) => 11.5 + (x - 1.6) * 0.774 + Z, trail = (x) => 20.75 + (x - 1.6) * 0.571 + Z;
export const wingY = (x) => 1.42 - 1.55 * (Math.max(0, x - 1.6) / 26.6) ** 1.55;
const thick = (x) => 0.14 - 0.06 * Math.min(1, x / 24);
const W = (x, a = 0, c = 0, t = thick(x)) => rib(x, wingY(x), lead(x) + a, trail(x) - c, t);
const WING = [W(0.6), W(1.6), W(5), W(9.6), W(11.4), W(14.6), W(17.6), W(20.5), W(23.4), W(26), W(27.6), W(28.05, 0.25, 0.05, 0.065), W(28.2, 0.8, 0.25, 0.04)];

/** 一具 TF33：前段大直徑風扇整流罩、中段排氣縫、後段細長的核心機與噴嘴；z 為唇口位置 */
function tf33(b, x, y, z) {
  const add = (p, m, crease = 0.8) => b.mesh(turned(p, x, y, z, { seg: 44 }), m, crease);
  b.lip ??= new THREE.MeshStandardMaterial({ color: 0xc4c9cc, roughness: 0.2, metalness: 0.95 });
  b.hotMetal ??= new THREE.MeshStandardMaterial({ color: 0x4a443d, roughness: 0.45, metalness: 0.85, side: THREE.DoubleSide });
  add([[0.53, 0.42], [0.535, 0.14], [0.56, 0.03], [0.595, 0], [0.63, 0.04], [0.655, 0.16]], b.lip);                               // 進氣口唇環
  add([[0.655, 0.15], [0.69, 0.5], [0.705, 1.0], [0.69, 1.55], [0.63, 1.98], [0.6, 2.0], [0.6, 1.7]], b.paint);                  // 風扇整流罩
  add([[0.56, 1.5], [0.545, 2.1], [0.56, 2.5], [0.55, 3.1], [0.47, 3.75], [0.43, 3.8]], b.paint);                                // 核心機整流罩
  add([[0.45, 3.6], [0.445, 3.85], [0.4, 4.35], [0.385, 4.35], [0.37, 3.6]], b.hotMetal);                                        // 尾噴嘴
  add([[0.24, 3.5], [0.2, 4.1], [0.02, 4.55]], b.hotMetal);                                                                       // 尾錐
  add([[0.02, 0.4], [0.53, 0.42]].reverse(), b.dark);
  add([[0.38, 3.62], [0.02, 3.6]], b.dark);
  add([[0.54, 0.4], [0.535, 0.15]].reverse(), b.dark);
  // 風扇罩兩側的輔助進氣門
  for (let i = 0; i < 6; i++) { const a = -0.5 + i * 0.2; for (const s of [1, -1]) { const g = new THREE.BoxGeometry(0.012, 0.1, 0.3).translate(0.692, 0, 0.62).rotateZ(a); if (s < 0) g.rotateY(0).scale(-1, 1, 1), g.index.array.reverse(); b.mesh(g.translate(x, y, z), b.dark, 0.5); } }
  const fan = new THREE.Mesh(new THREE.CircleGeometry(0.54, 36), (b.fanMat ??= new THREE.MeshStandardMaterial({ map: fanTexture(26), roughness: 0.4, metalness: 0.5 })));
  fan.position.set(x, y, z + 0.36); fan.rotation.y = Math.PI; b.root.add(fan); b.rig.fans.push(fan);
}

export function buildB52(config) {
  const b = new Builder(config, { color: 0x5c636a, metalness: 0.3, roughness: 0.6 }, /* glsl */`
    // 上深下淺的雙色塗裝：分界沿機身側面起伏，翼面則依法線方向
    float ridge = 0.12 * sin( vObj.z * 0.55 ) + 0.18 * ( airNoise( vec3( vObj.z * 0.35, 2.0, 4.0 ) ) - 0.5 );
    float side = abs( vObj.x ) < 1.62 && vObj.y < 2.0 ? smoothstep( -0.05, 0.05, vObj.y + 0.35 - 0.75 * smoothstep( 10.0, 26.0, vObj.z ) + ridge ) : smoothstep( -0.12, 0.12, vObjN.y + 0.05 );
    if ( abs( vObj.x ) < 0.6 && vObj.y > 2.0 ) side = 1.0;
    vec3 belly = vec3( ${new THREE.Color(0x8c949c).toArray().map((v) => v.toFixed(4)).join(', ')} );
    col = mix( belly, col, side );
    if ( abs( vObj.x ) < 1.7 && vObj.z < -13.5 ) {
      ${WINDSHIELD_GLSL}
      float frame = up * inside( d - 0.05 ), pane = up * inside( d );
      col = mix( col, vec3( 0.05, 0.053, 0.056 ), frame );
      col = mix( col, vec3( 0.016, 0.022, 0.028 ), pane ); rough = mix( rough, 0.05, pane ); metal = mix( metal, 0.35, pane );
      float dome = 1.0 - smoothstep( -20.06, -20.0, vObj.z );
      col = mix( col, vec3( 0.035, 0.037, 0.04 ), dome * 0.85 );                                                        // 黑色雷達罩
      float hatch = min( roundBox( vec2( abs( vObj.x ) - 0.62, vObj.z + 16.8 ), vec2( 0.42, 0.45 ), 0.08 ), roundBox( vec2( abs( vObj.x ) - 0.55, vObj.z + 14.6 ), vec2( 0.4, 0.42 ), 0.08 ) );
      if ( vObj.y > 1.5 ) col = mix( col, col * 0.6, inside( abs( hatch ) - 0.018 ) );
    }
    // 機身側面的蒙皮皺摺：B-52 前機身著名的鼓皺
    if ( abs( vObj.x ) > 1.2 && abs( vObj.x ) < 1.62 && vObj.z < 0.0 ) col *= 0.98 + 0.025 * sin( vObj.z * 9.0 + vObj.y * 5.0 );
    float worn = airNoise( vObj * vec3( 0.7, 1.2, 0.2 ) );
    col *= 0.88 + 0.22 * worn; rough = clamp( rough + ( worn - 0.5 ) * 0.2, 0.3, 0.9 );
  `, null, 0.7);

  b.mesh(latheBody(BODY, { seg: 88, step: 0.36 }), undefined, 1.0);
  // 翼根整流與機背的翼中段隆起
  b.mesh(latheBody(aft([[9.6, 1.5, 0.3, 0.1, 0.3], [11.4, 1.45, 1.5, 0.5, 0.6, 2.6], [15, 1.42, 1.72, 0.56, 0.5, 2.8], [19.5, 1.4, 1.7, 0.52, 0.5, 2.8], [23.5, 1.5, 0.9, 0.36, 0.4, 2.4], [25.5, 1.55, 0.1, 0.1, 0.1]]), { seg: 56, step: 0.4 }), undefined, 1.0);
  // 機鼻下方左右兩具光電感測器整流罩，以及兩側的電子裝備鼓包
  for (const s of [1, -1]) {
    b.mesh(latheBody(aft([[0.55, -1.02, 0.03, 0.03, 0.03], [0.68, -1.04, 0.25, 0.24, 0.26], [1.0, -1.06, 0.34, 0.32, 0.36], [1.45, -1.1, 0.34, 0.32, 0.36], [2.0, -1.2, 0.26, 0.26, 0.24], [2.6, -1.25, 0.04, 0.05, 0.05]]), { seg: 32, step: 0.12, x: s * 0.5 }), undefined, 1.0);
    b.mesh(turned([[0.001, 0], [0.15, 0.012], [0.17, 0.05]], s * 0.5, -1.05, 0.6 + Z, { seg: 24 }), b.glass(0x0a1016, 0.95), 0.8);
    b.mesh(latheBody(aft([[2.9, -0.5, 0.05, 0.05, 0.05], [3.5, -0.5, 0.2, 0.3, 0.3], [5.6, -0.5, 0.2, 0.3, 0.3], [6.4, -0.5, 0.04, 0.05, 0.05]]), { seg: 24, x: s * 1.5 }), undefined, 1.0);
  }

  /* 主翼：無副翼，滾轉與減速全靠翼上七片擾流板 */
  const flap = { mix: M.flap, max: 0.7 };
  b.wing(WING, [{ s0: 1.02, s1: 1.98, c: 0.76, ...flap }, { s0: 2.0, s1: 2.96, c: 0.76, ...flap }, { s0: 4.04, s1: 4.98, c: 0.74, ...flap }, { s0: 5.0, s1: 5.94, c: 0.74, ...flap }], { piece: extrudedWing });
  for (const side of [1, -1]) {
    const place = (g) => (side > 0 ? g : (g.scale(-1, 1, 1), g.index.array.reverse(), g)), at = (p) => [side * p[0], p[1], p[2]];
    for (const [s0, s1] of [[2.55, 2.95], [3.0, 3.48], [3.52, 3.98], [4.05, 4.5], [4.54, 4.98], [5.03, 5.48], [5.52, 5.95]]) {
      const p = upperPanel(WING, s0, s1, 0.56, 0.735, { lift: 0.018 }), h = p.hinge.map(at), axis = h[1].map((v, j) => side * (v - h[0][j]));
      b.rig.surfaces.push({ ...b.hinged(place(p.geometry), h[0], axis), side, mix: (s, t) => Math.max(0, s * t.controls.roll) + t.airbrake * 0.85, max: 0.95 });
    }
    // 襟翼滑軌
    for (const x of [3.2, 7.6, 12.6, 16.4]) b.mesh(latheBody([[trail(x) - 2.4, wingY(x) - 0.22, 0.03, 0.03, 0.03], [trail(x) - 1.2, wingY(x) - 0.26, 0.12, 0.12, 0.2], [trail(x) + 0.35, wingY(x) - 0.12, 0.02, 0.02, 0.03]], { seg: 16, x: side * x }), undefined, 1.0);
  }

  /* 四組前伸式雙聯吊艙，共八具發動機 */
  const pods = [[10.6, 13.0], [18.4, 19.0]];
  for (const [x, s] of pods) {
    const y = wingY(x) - 1.42, z = s + Z, le = lead(x), wy = wingY(x);
    for (const side of [1, -1]) {
      for (const e of [-1, 1]) tf33(b, side * x + e * 0.74, y, z);
      // 兩具之間的共用艙體，以及往後上方接到翼前緣的派龍架
      b.mesh(latheBody([[z + 0.7, y, 0.06, 0.2, 0.2], [z + 1.4, y + 0.02, 0.3, 0.42, 0.34], [z + 3.2, y + 0.04, 0.3, 0.42, 0.32], [z + 4.5, y + 0.16, 0.1, 0.24, 0.16], [z + 5.0, y + 0.22, 0.02, 0.08, 0.05]], { seg: 28, x: side * x }), undefined, 1.0);
      const n = 8, rows = Array.from({ length: n + 1 }, (_, i) => { const k = i / n, q = z + 0.95 + (le + 1.6 - z - 0.95) * k; return [q, 0.02 + 0.15 * Math.sin(Math.PI * Math.min(1, k * 1.15)) ** 0.6, y + 0.42 + (wy + 0.05 - y - 0.42) * Math.min(1, k * 1.05) ** 0.85, y + 0.12 + (wy - 0.25 - y - 0.12) * Math.max(0, (k - 0.42) / 0.58) ** 1.2]; });
      b.mesh(latheBody(rows.map(([q, w, hi, lo]) => [q, (hi + lo) / 2, w, (hi - lo) / 2, (hi - lo) / 2, 3.2]), { seg: 32, step: 0.4, x: side * x }), undefined, 0.9);
    }
  }

  /* 巨大垂直尾翼與低置水平尾翼 */
  const F = (y, a, c, t, i) => ({ p: [0.0001 * i, y, a + Z], c: c - a, t });
  const fin = [F(1.7, 36.6, 46.0, 0.07, 0), F(2.2, 37.75, 46.12, 0.09, 1), F(5.5, 40.72, 46.55, 0.09, 2), F(8.8, 43.7, 46.96, 0.085, 3), F(9.2, 44.4, 46.98, 0.06, 4)];
  b.mesh(extrudedWing(fin, 0, 1, 0, 1), undefined, 0.6); b.mesh(extrudedWing(fin, 1, 4, 0, 0.8), undefined, 0.6);
  const f0 = sectionAt(fin, 1.02), f1 = sectionAt(fin, 3.9), A = [0, f0.p[1], f0.p[2] + f0.c * 0.8], B = [0, f1.p[1], f1.p[2] + f1.c * 0.8];
  b.rig.surfaces.push({ ...b.hinged(extrudedWing(fin, 1.004, 3.996, 0.797, 1), A, B.map((v, i) => v - A[i])), side: 1, mix: M.rudder, max: 0.4 });
  b.wing([rib(0.5, 1.02, 38.3 + Z, 46.55 + Z, 0.09), rib(4.5, 1.12, 42.1 + Z, 47.05 + Z, 0.085), rib(8.0, 1.2, 45.4 + Z, 47.5 + Z, 0.075), rib(8.45, 1.21, 46.1 + Z, 47.5 + Z, 0.05)], [{ s0: 0.18, s1: 1.99, c: 0.84, mix: M.elevator, max: 0.4 }], { piece: extrudedWing });

  /* 起落架：四支雙輪主柱收入機身前後輪艙，機輪扭轉後平躺；左側向前收、右側向後收 */
  const bayOf = (z) => ({ dir: 'y', u: [0.06, 1.5], z: [z - 2.75, z + 2.75], d: [-1.95, -1.2], roof: 0.1, doors: [{ k: [0, 0.22], hinge: 'lo', open: 1.5 }, { k: [0.22, 1], hinge: 'hi', open: 1.55 }] });
  const front = bayOf(-8.1), rear = bayOf(7.2);
  const leg = (z, dir, bay, lamp) => ({ wheel: [0.71, 0.42], twin: 0.74, pivot: [0.92, -0.72, z], stow: [0.82, -0.72, z + dir * 1.85], axle: [0, 1, 0], win: [0.15, 0.85], thick: 0.15,
    braces: [{ to: [0.35, -0.6, z - dir * 0.1], at: 0.45 }, { to: [0.92, -0.6, z + dir * 1.5], at: 0.42, kind: 'ram' }], bays: [bay], ...(lamp ? { lamps: [[0.35, 0]] } : {}) });
  b.gear({ color: 0xdfe2e3, bayColor: 0xcfd3cf,
    frontLeft: leg(-8.1, -1, front, true), frontRight: leg(-8.1, 1, front, true), rearLeft: leg(7.2, -1, rear), rearRight: leg(7.2, 1, rear),
    tip: { wheel: [0.4, 0.2], pivot: [22.55, wingY(22.55) - 0.02, 8.3], stow: [20.75, wingY(20.75) - 0.02, 8.3], win: [0.2, 0.8], thick: 0.075, cylinder: 0.62,
      braces: [{ to: [21.7, wingY(21.7) - 0.05, 8.3], at: 0.4, kind: 'ram' }],
      bays: [{ dir: 'y', u: [20.28, 22.72], z: [7.84, 8.76], d: [-0.6, 0.42], roof: wingY(22.8) + 0.07, doors: [{ k: [0, 0.38], hinge: 'lo', open: 1.5 }, { k: [0.38, 1], hinge: 'hi', open: 1.45 }] }] },
  });
  /* 機腹艙門：兩片長門，空艙 */
  b.bays([{ dir: 'y', u: [-1.3, 1.3], z: [-4.95, 4.2], d: [-1.95, -1.2], roof: 0.75, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.45 }, { k: [0.5, 1], hinge: 'hi', open: 1.45 }] }]);

  /* 減速傘艙：機尾下方的艙門，門後接牽引繩 */
  const lid = latheBody(aft([[46.1, 0.02, 0.05, 0.03, 0.03], [46.3, 0.0, 0.36, 0.07, 0.07, 2.4], [47.7, 0.1, 0.36, 0.07, 0.07, 2.4], [47.95, 0.12, 0.05, 0.03, 0.03]]), { seg: 28, step: 0.2 });
  const door = b.hinged(lid, [0, 0.0, 46.15 + Z], [1, 0, 0]);
  b.rig.chute = buildDragChute(b, { at: [0, 0.16, 47.9 + Z], radius: 4.7, riser: 16, ground: 3.2, door });
  b.navLights([28.15, wingY(28.15), 13.2], [0, 0.86, 27.55], 0.07);
  return b.finish();
}
