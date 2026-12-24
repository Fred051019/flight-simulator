/**
 * heavyLayouts.js — B-1B、B-2、B-52H 的駕駛艙
 *
 * 依據（公開資料）：
 *  - B-1B：正副駕駛並排；升級後以四具彩色多功能顯示器取代兩具單色顯示器（每席兩具）
 *  - B-2：兩席並排，左為駕駛、右為任務指揮官；每席前方與中央台為成組的多功能顯示器
 *  - B-52H：指針式儀表；八具引擎各有 EPR、燃油流量、排氣溫度、轉速、滑油壓力表；左右席儀表排列相反；每席一具電光觀測螢幕
 * 顯示器尺寸、桿與油門的確切位置、按鍵與頂板內容為推估。
 */
import * as THREE from 'three';
import * as P from './instruments.js';
import * as T from './transportPages.js';
import * as H from './heavyPages.js';
import { applyAirframeShader } from '../airframeShader.js';
import * as B1 from '../airframes/b1b.js';
import * as B2 from '../airframes/b2.js';
import * as B52 from '../airframes/b52.js';
import { fuselage } from '../airframes/kit.js';

const UP = Math.PI / 2;

/** 艙體：內壁沿用機首外形並挖出風擋；地板與後艙壁封閉，任何方向都看不到機身外 */
function shell(k, spec, glsl, geometry, m, o) {
  const color = o.color, liner = applyAirframeShader(new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: o.side ?? THREE.BackSide, emissive: color, emissiveIntensity: 0.16 }), {
    noCut: true, livery: `${glsl}\nif ( up * inside( d + 0.02 ) > 0.5 ) discard; col = mix( col, vec3( 0.03, 0.032, 0.035 ), up * inside( d - 0.055 ) );`,
  });
  k.owned.push(liner);
  geometry.computeVertexNormals(); geometry.setAttribute('aObj', geometry.attributes.position.clone());
  k.add(geometry, liner, 0, -spec.eye[1], -spec.eye[2]);
  k.quad([-3, -1.25, -2.2], [3, -1.25, -2.2], [3, -1.25, 1.6], [-3, -1.25, 1.6], m.black);
  k.quad([-3.4, -1.3, 1.45], [3.4, -1.3, 1.45], [3.4, 2.2, 1.45], [-3.4, 2.2, 1.45], m.trim);
  k.box(0.6, 1.5, 0.03, m.panel, 0, -0.45, 1.43);
  k.box(o.shade ?? o.w, 0.05, 0.56, m.black, 0, -0.41, -1.08, 0.05);                                              // 遮光罩
  k.box(o.w - 0.1, 0.72, 0.05, m.panel, 0, -0.8, -0.87, -0.18);                                        // 主儀表板
}
const mats = (k, trim, panel) => ({ trim: k.mat(trim, 0.9, 0, 0.2), dark: k.mat(0x2b3032, 0.9), black: k.mat(0x141618, 0.95), panel: k.mat(panel, 0.85, 0, 0.2) });

function sideConsoles(k, m, x, w, face) {
  for (const s of [-1, 1]) {
    k.box(w, 0.42, 1.4, m.panel, s * x, -0.95, -0.05);
    k.keys(w * 0.72, 0.46, [['○INT', '○EXT'], ['●OXY', 'MASK'], ['○VOL', '○VOL'], ['ICS', 'CALL']], [s * x, -0.737, 0.2], { rx: -UP, face });
  }
}
function pedals(k, m, X) { for (const s of [-1, 1]) for (const e of [-1, 1]) k.box(0.1, 0.16, 0.03, m.dark, s * X + e * 0.13, -1.1, -1.05, -0.5); }

function overhead(k, y, z, tilt, m, w, len, rows, face) {
  k.box(w + 0.04, 0.05, len + 0.06, m.panel, 0, y + 0.03, z + 0.01, tilt);
  k.keys(w, len, rows, [0, y, z], { rx: UP + tilt, face });
}

export function b1(k, spec) {
  const m = mats(k, 0x5d676b, 0x3f474a), X = 0.52, z = -0.82, rx = -0.18, y = -0.6, face = '#353c3f';
  shell(k, spec, B1.WINDSHIELD_GLSL, fuselage(B1.NOSE_STATIONS, { seg: 96, step: 0.12 }), m, { color: 0x596367, w: 2.3, shade: 1.86 });
  const o = { rx, bezel: 0.016, buttons: 5 };
  for (const s of [-1, 1]) {                                                                            // 每席兩具彩色多功能顯示器
    k.screen(0.19, 0.19, 1700, P.pfd, [s * 0.64, y, z], o);
    k.screen(0.19, 0.19, 1700, P.nav, [s * 0.41, y, z], o);
    k.stick([s * X, -1.2, -0.34], 0.5, m.black, 0.18);                                                  // 戰機式操縱桿
    k.seat(s * X, 0.2, 0x3c4438, 0.48);
  }
  k.screen(0.27, 0.19, 1500, H.tapes, [0, y, z], { rx, bezel: 0.014 });
  k.screen(0.2, 0.17, 1600, H.planform, [0, y - 0.225, z + 0.036], { rx, bezel: 0.012 });
  k.screen(0.075, 0.075, 2100, P.standby, [-0.205, y - 0.2, z + 0.03], { rx, bezel: 0.009 });
  k.keys(0.09, 0.12, [['●FLAP'], ['●SLAT'], ['BAY']], [0.18, y - 0.215, z + 0.03], { rx, face });
  k.gearHandle([0.265, y - 0.2, z + 0.03], 0.09);
  k.keys(0.42, 0.07, [['●MASTER', '●ENG 1-2', '●ENG 3-4', '●TFR']], [0, -0.44, -0.79], { face });
  // 正駕駛油門在左側台，副駕駛油門在中央台：兩席都以左手控油門、右手握桿
  k.box(0.34, 0.46, 1.25, m.panel, 0, -1.0, 0.02);
  k.throttles([-0.03, -0.77, -0.26], 4, 0.048, 0.13, k.mat(0x24282b, 0.6), 0.8);
  k.lever([0.135, -0.77, -0.22], 0.13, 0xd9b23a, 0.75, -0.6, (t) => t.wing, 'flat');                    // 後掠角手柄
  k.lever([0.135, -0.77, -0.06], 0.1, 0xd8d8d4, -0.6, 0.7, (t) => t.flaps, 'flat');
  k.keys(0.3, 0.42, [['=121.500', '=251.000'], ['UHF 1', 'UHF 2'], ['○VOL', '○XPDR'], ['SCAS P', 'SCAS Y'], ['●SMCS', '○TRIM']], [0, -0.765, 0.3], { rx: -UP, face });
  sideConsoles(k, m, 1.03, 0.26, face);
  k.throttles([-0.98, -0.73, -0.3], 4, 0.044, 0.13, k.mat(0x24282b, 0.6), 0.8);
  overhead(k, 0.47, 0.1, 0.24, m, 0.62, 0.62, [['#ENG 1', '#ENG 2', '#ENG 3', '#ENG 4'], ['○START', '○START', '○START', '○START'], ['●GEN 1', '●GEN 2', '', '●GEN 3'], ['HYD 1', 'HYD 2', 'HYD 3', 'HYD 4'], ['PITOT', '○TEMP', 'LIGHTS', 'STROBE']], face);
  pedals(k, m, X);
  return { look: -0.14, fov: 72, shift: true, cut: null };
}

export function b2(k, spec) {
  const m = mats(k, 0x50575b, 0x33393c), X = 0.55, z = -0.82, rx = -0.18, y = -0.6, face = '#2e3437';
  shell(k, spec, B2.WINDSHIELD_GLSL, B2.NOSE_LINER(), m, { color: 0x4d5559, w: 2.7 });
  k.add(B2.NOSE_SIDES().translate(0, -spec.eye[1], -spec.eye[2]), k.mat(0x4d5559, 0.92, 0, 0.16));      // 中央艙兩側封板
  for (const q of [-1, 1]) k.box(0.74, 0.03, 2.5, m.trim, q * 1.6, -0.75, 0.2);                          // 側台外側的置物平台
  // 每席四具六吋方形彩色顯示器（上下兩排各二），中央台上方為備用顯示器
  const mdu = [0.152, 0.152, 1750], o = { rx, bezel: 0.013, buttons: 5 };
  for (const s of [-1, 1]) {
    k.screen(...mdu, P.pfd, [s * X - 0.092, y + 0.03, z], o);                                           // 垂直狀態顯示
    k.screen(...mdu, P.nav, [s * X + 0.092, y + 0.03, z], o);                                           // 水平狀態顯示
    k.screen(...mdu, H.spiritEngine, [s * X - 0.092, y - 0.155, z + 0.03], o);
    k.screen(...mdu, H.planform, [s * X + 0.092, y - 0.155, z + 0.03], o);
    k.stick([s * X, -1.2, -0.34], 0.47, m.black, 0.18);
    k.seat(s * X, 0.2, 0x3a423a, 0.5);
    k.keys(0.4, 0.05, [['●AP', '●ATHR', 'HDG', 'NAV', 'ALT']], [s * X, y + 0.155, z - 0.02], { rx, face });
  }
  k.screen(0.15, 0.15, 1750, P.systems, [-0.1, y + 0.02, z], o);
  k.screen(0.15, 0.15, 1750, P.fmc, [0.1, y + 0.02, z], o);
  k.screen(0.085, 0.085, 2100, P.standby, [0, y - 0.135, z + 0.022], { rx, bezel: 0.01 });               // 備用顯示
  k.keys(0.08, 0.1, [['●GEAR'], ['●BRK']], [-0.12, y - 0.135, z + 0.022], { rx, face });
  k.gearHandle([0.13, y - 0.135, z + 0.022], 0.085);
  k.box(0.5, 0.46, 1.25, m.panel, 0, -1.0, 0.02);
  k.throttles([0, -0.77, -0.26], 4, 0.05, 0.13, k.mat(0x24282b, 0.6), 0.8);
  k.lever([0.19, -0.77, -0.24], 0.1, 0xd8d8d4, 0.6, -0.5, (t) => 1 - t.airbrake, 'flat');
  for (const s of [-1, 1]) k.keys(0.21, 0.34, [['RTE', 'LEGS', 'FIX'], ['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['CLR', '0', 'ENT']], [s * 0.115, -0.765, 0.17], { rx: -UP, face });
  k.keys(0.44, 0.2, [['=121.500', '=251.000'], ['UHF', 'HF', 'SAT', 'IDENT']], [0, -0.765, 0.47], { rx: -UP, face });
  sideConsoles(k, m, 1.12, 0.3, face);
  overhead(k, 0.4, 0.12, 0.24, m, 0.6, 0.55, [['#ENG 1', '#ENG 2', '#ENG 3', '#ENG 4'], ['○START', '○START', '○START', '○START'], ['●GEN 1', '●GEN 2', '●GEN 3', '●GEN 4'], ['HYD 1', 'HYD 2', 'HYD 3', 'HYD 4'], ['BAY L', 'BAY R', 'LIGHTS', '○TEMP']], face);
  pedals(k, m, X);
  return { look: -0.14, fov: 72, shift: true, cut: null };
}

export function b52(k, spec) {
  const m = mats(k, 0x6d776f, 0x454d49), X = 0.52, z = -0.82, rx = -0.18, y = -0.6, face = '#3b423f';
  shell(k, spec, B52.WINDSHIELD_GLSL, fuselage(B52.NOSE_STATIONS, { seg: 96, step: 0.12 }), m, { color: 0x66716a, w: 2.5 });
  // 中央八具引擎 × 五列圓表；左右席飛行儀表排列相反，各有一具電光觀測螢幕
  k.screen(0.5, 0.31, 1500, H.octoGauges, [0, y - 0.03, z], { rx, bezel: 0.012 });
  for (const s of [-1, 1]) {
    k.screen(0.36, 0.245, 1500, H.steam(s > 0), [s * 0.47, y - 0.005, z + 0.005], { rx, bezel: 0.01 });
    k.screen(0.21, 0.155, 1500, H.evs, [s * 0.79, y - 0.01, z + 0.005], { rx, bezel: 0.018, buttons: 4 });
    k.keys(0.36, 0.07, [['○RDR ALT', '○CLOCK', '○TRIM', 'TFR']], [s * 0.47, y - 0.17, z + 0.028], { rx, face });
    k.seat(s * X, 0.2, 0x4a5340, 0.5);
    // 駕駛盤
    const col = k.mover([s * X, -1.2, -0.44], (g, t, q) => { g.rotation.x = q.input.pitch * 0.12; });
    k.cyl(0.03, 0.44, m.dark, 0, 0.22, 0, -0.1, 0, 0, col);
    const wheel = new THREE.Group(); wheel.position.set(0, 0.45, 0); wheel.rotation.x = -0.35; col.add(wheel);
    k.moving.push((t, q) => { wheel.rotation.z = -q.input.roll * 1.1; });
    k.box(0.16, 0.075, 0.04, m.dark, 0, 0, 0, 0, 0, 0, wheel);
    for (const e of [-1, 1]) { k.box(0.11, 0.032, 0.032, m.dark, e * 0.12, 0, 0, 0, 0, e * 0.25, wheel); k.add(new THREE.CapsuleGeometry(0.018, 0.13, 4, 12), m.black, e * 0.175, 0.065, 0, 0, 0, e * -0.1, wheel); }
  }
  k.keys(0.5, 0.06, [['●1', '●2', '●3', '●4', '●5', '●6', '●7', '●8']], [0, y - 0.235, z + 0.042], { rx, face });
  k.keys(0.44, 0.07, [['●MASTER', 'FIRE', '●GEAR', '●HYD']], [0, -0.44, -0.79], { face });
  k.gearHandle([-0.29, y - 0.19, z + 0.03], 0.09);
  // 中央台：八支油門並排，左為減速板、右為襟翼，後方黃柄為減速傘
  k.box(0.56, 0.46, 1.25, m.panel, 0, -1.0, 0.02);
  k.throttles([0, -0.77, -0.28], 8, 0.043, 0.15, k.mat(0xbfc3bd, 0.6), 0.85);
  k.lever([-0.235, -0.77, -0.24], 0.13, 0xd8d8d4, 0.7, -0.5, (t) => 1 - t.airbrake, 'flat');
  k.lever([0.235, -0.77, -0.24], 0.12, 0xd8d8d4, -0.6, 0.7, (t) => t.flaps, 'flat');
  k.lever([0.17, -0.77, 0.02], 0.09, 0xe0b52c, -0.4, 0.8, (t) => (t.chuteOut ? 1 : 0), 'ball');
  k.box(0.09, 0.05, 0.09, m.dark, 0.17, -0.765, 0.02);
  k.keys(0.5, 0.4, [['=121.500', '=251.000', '=0400'], ['UHF', 'VHF', 'HF'], ['○VOL', '○XWIND', '○VOL'], ['STEER', 'TIP GEAR', 'IDENT']], [0, -0.765, 0.32], { rx: -UP, face });
  sideConsoles(k, m, 1.08, 0.3, face);
  overhead(k, 0.55, 0.05, 0.28, m, 0.72, 0.72, [['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8'], ['○', '○', '○', '○', '○', '○', '○', '○'], ['●FUEL', '●FUEL', '●FUEL', '●FUEL', '●FUEL', '●FUEL', '●FUEL', '●FUEL'], ['●GEN 1', '●GEN 3', '●GEN 5', '●GEN 7'], ['HYD 1', 'HYD 2', 'HYD 3', 'HYD 4'], ['PITOT', '○TEMP', 'LANDING', 'BEACON']], face);
  pedals(k, m, X);
  return { look: -0.14, fov: 72, shift: true, cut: null };
}
