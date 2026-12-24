/**
 * Northrop Grumman B-2 Spirit — 無尾飛翼（全長 21.0 m、翼展 52.4 m、高 5.18 m）
 *
 * 平面外形的頂點取自 Virginia Tech 的分析圖：筆直前緣、所有後緣邊線與左右前緣平行，形成雙 W 鋸齒。
 * 機體不是由零件拼接，而是「上下表面高度場」：中央隆起、兩側發動機艙與機腹在同一張曲面上融合，
 * 高度依「到前緣、到鋸齒後緣的垂直距離」收薄，因此翼尖極薄、所有邊緣都是銳利的楔形。
 */
import * as THREE from 'three';
import { Builder } from './kit.js';
import { thicknessField } from './forms.js';

const NOSE = -10;                                       // 機首 z；重心在機首後方 10 m
/** 右半平面外形 [x, 距機首]：機首、翼尖前緣、翼尖後緣、外側凹角、中段尖角、內側凹角、機尾 */
const PLAN = [[0, 0], [26.2, 17.9], [22.1, 21.0], [13.36, 14.5], [6.5, 19.0], [3.96, 17.05], [0, 20.24]];
const TE = [[0, 20.24], [3.96, 17.05], [6.5, 19.0], [13.36, 14.5], [22.1, 21.0], [26.2, 17.9]];
const SLOPE = PLAN[1][1] / PLAN[1][0], COS = 1 / Math.hypot(1, SLOPE);

const clamp01 = (t) => Math.max(0, Math.min(1, t)), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 單調三次內插表 */
function curve(pts) {
  const n = pts.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
const lead = (x) => Math.abs(x) * SLOPE;
const trail = (x) => { const a = Math.abs(x); for (let i = 1; i < TE.length; i++) if (a <= TE[i][0]) return lerp(TE[i - 1][1], TE[i][1], (a - TE[i - 1][0]) / (TE[i][0] - TE[i - 1][0])); return TE.at(-1)[1]; };
/** 到鋸齒後緣的最短距離 */
const toTrail = (x, s) => {
  const a = Math.abs(x); let best = Infinity;
  for (let i = 1; i < TE.length; i++) {
    const [x0, z0] = TE[i - 1], dx = TE[i][0] - x0, dz = TE[i][1] - z0, t = clamp01(((a - x0) * dx + (s - z0) * dz) / (dx * dx + dz * dz));
    best = Math.min(best, Math.hypot(a - x0 - dx * t, s - z0 - dz * t));
  }
  return s > trail(x) ? 0 : best;
};
/** 楔形邊緣：u 由 0 起線性增厚，到 1 時平滑接上 */
const wedge = (u) => { const t = clamp01(u); return 1 - (1 - t) ** 2.1; };

const wingUp = curve([[0, 0.62], [5, 0.62], [9, 0.46], [13.4, 0.33], [20, 0.24], [26.2, 0.07]]);
const wingDn = curve([[0, 0.45], [5, 0.42], [9, 0.32], [13.4, 0.23], [20, 0.16], [26.2, 0.06]]);
const spine = curve([[0.55, 0], [1.4, 0.34], [2.2, 0.82], [3.2, 1.22], [4.3, 1.42], [6, 1.48], [10.5, 1.46], [12.6, 1.18], [15.7, 0.55], [18.4, 0.12], [19.8, 0]]);
const spineW = curve([[0.55, 0.55], [1.5, 1.05], [2.6, 1.6], [4.2, 1.95], [7, 2.15], [13, 2.1], [19, 1.5]]);
const belly = curve([[0.6, 0], [1.4, 0.2], [2.4, 0.55], [3.9, 0.86], [5.5, 0.93], [10, 0.93], [12.6, 0.72], [15.7, 0.34], [18.7, 0.05], [20, 0]]);
export const INTAKE = { x: 4.0, half: 1.55, lip: 5.95, end: 17.0 };
const cowlH = curve([[5.4, 0.72], [7, 0.86], [9.4, 0.86], [11.5, 0.72], [14, 0.4], [16, 0.12], [17, 0]]);
const bell = (u) => (u >= 1 ? 0 : (1 - u * u) ** 1.5 * (1 + 0.55 * u * u));
/** 發動機艙蓋：從鋸齒進氣口開始，高出主翼表面 */
const cowl = (x, s) => cowlH(s) * bell(Math.abs(Math.abs(x) - INTAKE.x) / (INTAKE.half + 0.25));
/** 進氣口唇緣的鋸齒：兩個尖角，邊線與前緣平行 */
const lipAt = (x) => { const u = (Math.abs(x) - INTAKE.x) / INTAKE.half, t = Math.abs(((u + 1) % 1) * 2 - 1); return INTAKE.lip + (1 - t) * INTAKE.half * 0.5 * SLOPE; };

const skinTop = (x, s) => {
  const a = Math.abs(x), dl = (s - lead(x)) * COS, dt = toTrail(x, s), e = wedge(dl / lerp(3.4, 1.7, a / 26)) * wedge(dt / lerp(6.2, 2.1, clamp01(a / 14)));
  const back = smooth(9.6, 11.5, s);                                                              // 進氣口後方，艙蓋與機背已合為一體
  // 排氣槽：發動機艙後段下凹的淺槽，向後變淺
  const trough = 0.24 * (1 - smooth(1.05, 1.4, Math.abs(a - INTAKE.x))) * smooth(14.5, 14.95, s) * (1 - smooth(15.3, 17.0, s));
  return Math.max(wingUp(a) * e + spine(s) * bell(a / spineW(s)) * wedge(dl / 1.2) + back * cowl(x, s) * wedge(dt / 3) - trough, 0) + 0.006;
};
const skinBottom = (x, s) => {
  const a = Math.abs(x), dl = (s - lead(x)) * COS, dt = toTrail(x, s), e = wedge(dl / lerp(3.8, 1.7, a / 26)) * wedge(dt / lerp(6.8, 2.1, clamp01(a / 14)));
  return -(wingDn(a) * e + belly(s) * (1 - smooth(0.5, 11.5, a)) * wedge(dl / 3) * wedge(dt / 5)) - 0.006;
};
const top = (x, z) => skinTop(x, z - NOSE), bottom = (x, z) => skinBottom(x, z - NOSE);

/** 分割測站：包含所有轉折點，中央較密 */
const stations = (a, b) => {
  const cuts = [a, ...[-22.1, -13.36, -6.5, -3.96, 0, 3.96, 6.5, 13.36, 22.1].filter((x) => x > a + 0.01 && x < b - 0.01), b], out = [];
  for (let i = 0; i < cuts.length - 1; i++) { const mid = Math.abs(cuts[i] + cuts[i + 1]) / 2, n = Math.max(1, Math.ceil((cuts[i + 1] - cuts[i]) / (mid < 7 ? 0.27 : 0.8))); for (let k = 0; k < n; k++) out.push(lerp(cuts[i], cuts[i + 1], k / n)); }
  out.push(cuts.at(-1));
  return out;
};

/* 後緣活動面（右側）：x 範圍、弦長；兩段升降副翼與最外側的開裂式方向舵 */
const CONTROLS = [{ x: [7.0, 12.9], c: 1.75, kind: 'inner' }, { x: [13.9, 17.5], c: 1.75, kind: 'outer' }, { x: [17.7, 21.7], c: 1.85, kind: 'split' }];
const hingeLine = (c, x) => trail(x) + NOSE - c.c;

/** 座艙罩：環繞機背前緣的四片窗，d 為帶號距離（玻璃內為負） */
export const WINDSHIELD_GLSL = /* glsl */`
    float ax = abs( vObj.x ), up = step( 0.5, vObj.y ) * step( vObj.z, -5.7 );
    float lowY = 0.74 + 0.05 * ( vObj.z + 8.6 ), topY = mix( 1.36, 1.3, smoothstep( -8.2, -6.0, vObj.z ) );
    float d = smax( smax( lowY - vObj.y, vObj.y - topY, 0.05 ), vObj.z + 5.95 + 0.55 * ( topY - vObj.y ), 0.1 );
    d = max( d, 0.035 - ax );                                                       // 中柱
    d = max( d, 0.04 - abs( ax - 0.93 - 0.32 * ( topY - vObj.y ) ) );               // 正面與側面玻璃之間的斜柱`;

/** 座艙內壁：直接取用機背前段的高度場 */
export const NOSE_LINER = () => thicknessField({ xs: stations(-1.95, 1.95), z0: (x) => NOSE + Math.max(1.0, lead(x) + 0.35), z1: () => NOSE + 6.2, top, bottom, nz: 72, ease: 0 });
/** 內壁左右兩端的直立封板：沿上下蒙皮之間封閉，讓座艙看不到翼內 */
export function NOSE_SIDES() {
  const pos = [], nrm = [], idx = [], n = 40, x = 1.93, a = NOSE + lead(x) + 0.02, z1 = NOSE + 6.2;
  for (const s of [1, -1]) for (let i = 0; i <= n; i++) { const z = a + ((z1 - a) * i) / n, k = pos.length / 3; pos.push(s * x, bottom(x, z), z, s * x, top(x, z), z); nrm.push(-s, 0, 0, -s, 0, 0); if (i) { idx.push(k - 2, k - 1, k, k - 1, k + 1, k, k - 2, k, k - 1, k - 1, k, k + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setIndex(idx); return g;
}

export function buildB2(config) {
  const b = new Builder(config, { color: 0x2c3036, metalness: 0.45, roughness: 0.45 }, /* glsl */`
    float ax2 = abs( vObj.x ), s = vObj.z + 10.0, le = ( s - ax2 * ${SLOPE.toFixed(4)} ) * ${COS.toFixed(4)};
    float band = ax2 < 26.6 ? 1.0 - smoothstep( 0.62, 0.64, le ) : 0.0;
    col = mix( col, col * 0.72, band ); rough = mix( rough, 0.6, band );                                            // 前緣吸波結構
    float tape = min( abs( le - 0.63 ), abs( le - 1.05 ) );
    col = mix( col, col * 0.62, ( 1.0 - smoothstep( 0.012, 0.03, tape ) ) * step( le, 1.2 ) );
    // 蒙皮接縫：平行於左右前緣的菱形分割
    vec2 dia = vec2( s - vObj.x * ${SLOPE.toFixed(4)}, s + vObj.x * ${SLOPE.toFixed(4)} ) * ${COS.toFixed(4)};
    float seam = max( panelLine( dia.x, 3.35 ), panelLine( dia.y, 3.35 ) );
    col *= 1.0 - 0.3 * seam;
    // 複合材料表面的緞面反差與補塗痕跡
    float sheen = airNoise( vObj * vec3( 0.7, 1.0, 0.7 ) ), patch0 = airNoise( vObj * vec3( 0.28, 1.0, 0.28 ) + 7.0 );
    col *= 0.93 + 0.12 * sheen + 0.05 * step( 0.62, patch0 );
    rough = clamp( rough + ( sheen - 0.5 ) * 0.16, 0.2, 0.8 );
    if ( vObjN.y > 0.25 ) {
      ${WINDSHIELD_GLSL}
      float frame = up * inside( d - 0.07 ), pane = up * inside( d );
      col = mix( col, vec3( 0.03, 0.033, 0.037 ), frame );
      col = mix( col, vec3( 0.012, 0.016, 0.02 ), pane ); rough = mix( rough, 0.05, pane ); metal = mix( metal, 0.75, pane );
      // 排氣槽：耐熱鈦合金與煙痕
      float nx = abs( ax2 - 4.0 ), hot = ( 1.0 - smoothstep( 1.12, 1.22, nx ) ) * smoothstep( 14.72, 14.8, s ) * ( 1.0 - smoothstep( 17.2, 18.6, s + nx * 0.4 ) );
      col = mix( col, mix( vec3( 0.075, 0.062, 0.053 ), vec3( 0.04, 0.038, 0.038 ), smoothstep( 14.8, 17.5, s ) ), hot * 0.9 ); rough = mix( rough, 0.58, hot );
      float slot = ( 1.0 - smoothstep( 1.04, 1.08, nx ) ) * smoothstep( 14.5, 14.56, s ) * ( 1.0 - smoothstep( 14.92, 15.02, s ) );
      col = mix( col, vec3( 0.006 ), slot ); rough = mix( rough, 0.95, slot ); metal = mix( metal, 0.05, slot );      // 扁平噴口
      // 機背加油口與維修蓋
      float cap = min( roundBox( vec2( vObj.x, s - 7.6 ), vec2( 0.34, 0.5 ), 0.08 ), roundBox( vec2( ax2 - 0.55, s - 4.85 ), vec2( 0.4, 0.45 ), 0.05 ) );
      col = mix( col, col * 0.6, inside( abs( cap ) - 0.018 ) );
    }
  `, null, 0);

  /* 主體：依活動面切開後緣，其餘延伸到鋸齒邊；法線來自同一個高度場，接縫不可見 */
  const spans = [[-26.2, null]];
  for (const c of [...CONTROLS].reverse()) spans.push([-c.x[1], { ...c, side: -1 }], [-c.x[0], null]);
  for (const c of CONTROLS) spans.push([c.x[0], { ...c, side: 1 }], [c.x[1], null]);
  spans.push([26.2, null]);
  const skin = (g, node = b.root, material = b.paint) => b.mesh(g, material, 0, node);
  for (let i = 0; i < spans.length - 1; i++) {
    const [x0, c] = spans[i], x1 = spans[i + 1][0];
    skin(thicknessField({ xs: stations(x0, x1), z0: (x) => lead(x) + NOSE, z1: (x) => (c ? hingeLine(c, x) - 0.004 : trail(x) + NOSE), top, bottom, nz: Math.max(Math.abs(x0), Math.abs(x1)) < 8 ? 60 : 30 }));
    if (!c) continue;
    const xs = stations(x0 + 0.004, x1 - 0.004), A = [x0, 0, hingeLine(c, x0)], B = [x1, 0, hingeLine(c, x1)], axis = [B[0] - A[0], 0, B[2] - A[2]];
    const add = (f, g, mix, max) => {
      const node = b.pivot([A[0], (top(A[0], A[2]) + bottom(A[0], A[2])) / 2, A[2]]);
      skin(thicknessField({ xs, z0: (x) => hingeLine(c, x), z1: (x) => trail(x) + NOSE, top: f, bottom: g, nz: 8 }), node);
      b.rig.surfaces.push({ node, axis: new THREE.Vector3(...axis).normalize(), side: c.side, mix, max });
    };
    const mid = (x, z) => (top(x, z) + bottom(x, z)) / 2;
    if (c.kind === 'inner') add(top, bottom, (s, t) => t.controls.pitch * 0.8 + s * t.controls.roll * 0.35 - t.flaps * 0.35, 0.42);
    else if (c.kind === 'outer') add(top, bottom, (s, t) => s * t.controls.roll * 0.8 + t.controls.pitch * 0.35, 0.42);
    else { // 開裂式方向舵：上下兩片對開，偏航時只張開轉彎內側；減速板鍵兩側同時張開
      const open = (s, t) => Math.max(Math.max(0, s * t.controls.yaw), t.airbrake * 0.8, t.gear > 0.5 && !t.onGround ? 0.12 : 0);
      add(top, (x, z) => mid(x, z) + 0.002, open, 0.95);
      add((x, z) => mid(x, z) - 0.002, bottom, (s, t) => -open(s, t), 0.95);
    }
  }

  /* 內部承力板：整片平面輪廓以 Shape 描繪、擠出並倒圓，形成前緣的圓角，也封住活動面的縫隙 */
  const right = [...PLAN.slice(0, 2)], cove = (x, c) => [x, trail(x) - c - 0.03];
  right.push(PLAN[2], [21.7, trail(21.7)]);
  for (const c of [...CONTROLS].reverse()) right.push([c.x[1], trail(c.x[1])], cove(c.x[1], c.c), cove(c.x[0], c.c), [c.x[0], trail(c.x[0])]);
  right.push(PLAN[3], PLAN[4], PLAN[5], PLAN[6]);
  const order = right.filter((p, i) => i === 0 || Math.hypot(p[0] - right[i - 1][0], p[1] - right[i - 1][1]) > 0.02);
  const at = order.findIndex((p) => p === PLAN[3]);
  if (at > 0) { order.splice(at, 1); order.splice(order.findIndex((p) => Math.abs(p[0] - 13.9) < 0.01 && Math.abs(p[1] - trail(13.9)) < 0.01) + 1, 0, PLAN[3]); }
  const shape = new THREE.Shape([...order, ...order.slice(1, -1).reverse().map(([x, s]) => [-x, s])].map(([x, s]) => new THREE.Vector2(x * 0.9985, s + (s < 1 ? 0.02 : 0))));
  b.mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 }).rotateX(Math.PI / 2).translate(0, 0.006, NOSE), b.edge, 0.9);

  /* 背負式進氣道：艙蓋從鋸齒唇緣開始，與下方機背之間留出深色的 S 形管道 */
  for (const side of [1, -1]) {
    const x0 = INTAKE.x - INTAKE.half, x1 = INTAKE.x + INTAKE.half, xs = Array.from({ length: 41 }, (_, i) => side * lerp(side > 0 ? x0 : x1, side > 0 ? x1 : x0, i / 40)).sort((p, q) => p - q);
    const full = (x, z) => skinTop(x, z - NOSE) + (1 - smooth(9.6, 11.5, z - NOSE)) * cowl(x, z - NOSE);
    const gap = (x) => 0.075 * smooth(0, 0.3, 1 - Math.abs((Math.abs(x) - INTAKE.x) / INTAKE.half));
    skin(thicknessField({ xs, z0: (x) => lipAt(x) + NOSE, z1: () => NOSE + 11.6, top: (x, z) => full(x, z) + 0.004, bottom: (x, z) => Math.max(full(x, z) - 0.03 - gap(x), top(x, z) - 0.02), nz: 40, ease: 0 }));
    // 管道：入口下方的深色斜坡與風扇前的黑色隔面
    const inner = (x, z) => full(x, z) - 0.035 - gap(x);
    b.mesh(thicknessField({ xs: xs.slice(2, -2), z0: (x) => lipAt(x) + NOSE + 0.03, z1: () => NOSE + 9.4, top: (x, z) => top(x, z) + 0.012, bottom: (x, z) => top(x, z) - 0.05, nz: 20, ease: 0 }), b.dark, 0);
    b.mesh(thicknessField({ xs: xs.slice(2, -2), z0: () => NOSE + 8.4, z1: () => NOSE + 8.5, top: inner, bottom: (x, z) => top(x, z) - 0.05, nz: 1, ease: 0 }), b.dark, 0);
    // 附面層分流板：進氣口前方的鋸齒薄片
    b.mesh(thicknessField({ xs: xs.slice(4, -4), z0: (x) => lipAt(x) + NOSE - 0.55, z1: (x) => lipAt(x) + NOSE + 0.5, top: (x, z) => top(x, z) + 0.05 + 0.1 * smooth(-0.55, 0.3, z - NOSE - lipAt(x)), bottom: (x, z) => top(x, z) - 0.02, nz: 6, ease: 0 }), b.edge, 0);
  }

  /* 起落架：前輪柱向後收；主輪柱向前收，四輪轉向架與大片外側艙門 */
  b.gear({ color: 0xd9dcde, bayColor: 0xd3d6d4,
    nose: { wheel: [0.44, 0.26], twin: 0.52, pivot: [0, -0.32, -8.2], stow: [0, -0.42, -6.35], win: [0.16, 0.84], thick: 0.085, lamps: [[0.4, -0.16], [0.4, 0.16]],
      braces: [{ to: [0, -0.4, -7.2], at: 0.45 }],
      bays: [{ dir: 'y', u: [-0.52, 0.52], z: [-8.75, -5.75], d: [-1.45, -0.1], roof: -0.12, vee: 0.2, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.45 }, { k: [0.5, 1], hinge: 'hi', open: 1.45 }] }] },
    main: { wheel: [0.56, 0.4], twin: 0.92, axles: [-0.62, 0.62], pivot: [6.0, -0.3, 0.45], stow: [5.75, -0.18, -1.75], win: [0.15, 0.85], thick: 0.13, tilt: 0.12,
      braces: [{ to: [5.0, -0.35, 0.4], at: 0.5 }, { to: [6.0, -0.35, 1.5], at: 0.42, kind: 'ram' }],
      bays: [{ dir: 'y', u: [4.95, 7.05], z: [-3.2, 1.35], d: [-1.5, -0.12], roof: 0.42, roofOut: 0.2, vee: 0.3, doors: [{ k: [0, 1], hinge: 'hi', open: 1.62 }] }] },
  });
  /* 機腹艙門：左右各一個空艙，每艙兩片長門，前後緣為鋸齒 */
  b.bays([{ dir: 'y', both: true, u: [0.1, 2.42], z: [-3.75, 2.75], d: [-1.6, -0.5], roof: 0.72, roofOut: 0.5, vee: 0.22, doors: [{ k: [0, 0.5], hinge: 'lo', open: 1.5 }, { k: [0.5, 1], hinge: 'hi', open: 1.5 }] }]);
  b.navLights([26.0, 0.05, 7.9], [0, 0.03, 10.2], 0.05);
  return b.finish();
}
