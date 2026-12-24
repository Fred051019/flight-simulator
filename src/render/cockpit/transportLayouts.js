/**
 * transportLayouts.js — C-17 與 C-5M 的駕駛艙
 *
 * 依據（公開資料）：
 *  - C-17：四具多功能顯示器、正副駕駛各一具全功能 HUD；兩席使用操縱桿而非駕駛盤（波音照片標示為 control stick）；兩個觀察員席
 *  - C-5M：現代化後的六具多功能顯示器；駕駛盤；飛行工程師席位於正副駕駛後方右側
 * 顯示器尺寸、按鍵排列、頂板與工程師面板為推估。
 */
import * as THREE from 'three';
import * as P from './instruments.js';
import * as T from './transportPages.js';
import { applyAirframeShader } from '../airframeShader.js';
import * as C17 from '../airframes/c17.js';
import * as C5 from '../airframes/c5.js';
import { fuselage } from '../airframes/kit.js';

const UP = Math.PI / 2;

/** 兩型共用的艙體：內壁沿用機首外形並挖出風擋，地板與後艙壁封閉 */
function shell(k, spec, nose, m) {
  const liner = applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x6f7a78, roughness: 0.92, side: THREE.BackSide, emissive: 0x6f7a78, emissiveIntensity: 0.16 }), {
    noCut: true, livery: `${nose.WINDSHIELD_GLSL}\nif ( up * inside( d + 0.02 ) > 0.5 ) discard; col = mix( col, vec3( 0.03, 0.032, 0.035 ), up * inside( d - 0.055 ) );`,
  });
  k.owned.push(liner);
  const g = fuselage(nose.NOSE_STATIONS, { seg: 96, step: 0.12 }); g.computeVertexNormals();
  g.setAttribute('aObj', g.attributes.position.clone());
  k.add(g, liner, 0, -spec.eye[1], -spec.eye[2]);
  k.quad([-3, -1.25, -1.9], [3, -1.25, -1.9], [3, -1.25, 2.0], [-3, -1.25, 2.0], m.black);
  k.quad([-3.4, -1.3, 1.85], [3.4, -1.3, 1.85], [3.4, 2.2, 1.85], [-3.4, 2.2, 1.85], m.trim);
  k.box(0.72, 1.9, 0.03, m.panel, 0, -0.3, 1.83);
  k.box(2.9, 0.05, 0.62, m.black, 0, -0.41, -1.12, 0.05);                                              // 遮光罩
  k.box(2.7, 0.68, 0.05, m.panel, 0, -0.79, -0.87, -0.18);                                             // 主儀表板
}
/** 頂板：四具引擎的啟動、燃油與電力 */
function overhead(k, y, z, tilt, m, w = 0.8, len = 0.96) {
  k.box(w + 0.04, 0.05, len + 0.06, m.panel, 0, y + 0.03, z + 0.01, tilt);
  k.keys(w, len, [
    ['#ENG 1', '#ENG 2', '#ENG 3', '#ENG 4'], ['○START', '○START', '○START', '○START'], ['●GEN 1', '●GEN 2', '●GEN 3', '●GEN 4'], ['●PUMP', '●PUMP', '●PUMP', '●PUMP'],
    ['HYD 1', 'HYD 2', 'HYD 3', 'HYD 4'], ['#ICE', '#AIR', '#CARGO', '#LIGHTS'], ['○WING', '●PACK 1', 'RAMP', 'BEACON'], ['○ENG', '●PACK 2', 'DOOR', 'STROBE'], ['PITOT', '○TEMP', 'FLOOD', 'LANDING'],
  ], [0, y, z], { rx: UP + tilt, face: '#4b5453' });
}
function centre(k, m, count) {
  k.box(0.6, 0.5, 1.2, m.panel, 0, -1.03, 0.0);
  k.throttles([0, -0.78, -0.32], count, 0.062, 0.16, k.mat(0xc9cbca, 0.6), 0.85);
  k.lever([-0.2, -0.78, -0.3], 0.13, 0xd8d8d4, 0.7, -0.5, (t) => 1 - t.airbrake, 'flat');
  k.lever([0.2, -0.78, -0.3], 0.13, 0xd8d8d4, -0.6, 0.7, (t) => t.flaps, 'flat');
  for (const s of [-1, 1]) {
    k.screen(0.12, 0.09, 1900, T.mcdu, [s * 0.17, -0.765, -0.02], { rx: -UP + 0.12, bezel: 0.01 });
    k.keys(0.2, 0.17, [['RTE', 'LEGS', 'FIX', 'MENU'], ['A', 'B', 'C', 'D'], ['1', '2', '3', 'CLR'], ['4', '5', '6', 'EXEC']], [s * 0.17, -0.777, 0.14], { rx: -UP, face: '#454c4c' });
  }
  k.keys(0.54, 0.3, [['=121.500', '=251.000'], ['UHF 1', 'UHF 2', 'VHF', 'HF'], ['○VOL', '○XPDR', '○VOL', 'IDENT'], ['●RAMP', 'DOOR', 'ADS', 'PARK']], [0, -0.777, 0.42], { rx: -UP, face: '#454c4c' });
}
function sides(k, m, X, seat) {
  for (const s of [-1, 1]) {
    k.seat(s * X, 0.18, seat, 0.52);
    k.box(0.36, 0.42, 1.5, m.panel, s * (X + 0.68), -0.95, -0.1);
    k.lever([s * (X + 0.55), -0.74, -0.3], 0.08, 0x2a2d30, 0.2, 0.2, () => 0);                          // 前輪轉向手柄
    k.keys(0.24, 0.5, [['○INT', '○EXT'], ['●OXY', 'MASK'], ['○VOL', '○VOL'], ['ICS', 'CALL']], [s * (X + 0.68), -0.737, 0.12], { rx: -UP, face: '#454c4c' });
    for (const e of [-1, 1]) k.box(0.1, 0.16, 0.03, m.dark, s * X + e * 0.13, -1.1, -1.05, -0.5);
  }
}
const mats = (k) => ({ trim: k.mat(0x737e7b, 0.9, 0, 0.2), dark: k.mat(0x2f3536, 0.9), black: k.mat(0x16181a, 0.95), panel: k.mat(0x4c5655, 0.85, 0, 0.2) });

export function c17(k, spec) {
  const m = mats(k), X = 0.58, z = -0.82, rx = -0.18, y = -0.62;
  shell(k, spec, C17, m);
  k.box(1.1, 0.1, 0.1, m.dark, 0, -0.42, -0.83);
  k.keys(0.6, 0.078, [['=250', '=.74', '=360', '=12000'], ['●A/T', '●LNAV', '○HDG', '●VNAV', '●A/P']], [0, -0.42, -0.777], { face: '#454c4c' });
  // 四具多功能顯示器：外側飛行、內側導航與引擎；中央為備用儀表與警示
  const mfd = [0.203, 0.203, 1650], o = { rx, bezel: 0.018, buttons: 5 };
  k.screen(...mfd, P.pfd, [-0.72, y, z], o);
  k.screen(...mfd, T.wideNav, [-0.44, y, z], o);
  k.screen(...mfd, T.quadEngine, [0.44, y, z], o);
  k.screen(...mfd, P.pfd, [0.72, y, z], o);
  k.screen(0.2, 0.15, 1700, T.cargoPage, [0.1, y + 0.01, z + 0.005], { rx, bezel: 0.012 });
  k.screen(0.085, 0.085, 2100, P.standby, [-0.13, y + 0.04, z + 0.008], { rx, bezel: 0.01 });
  k.keys(0.3, 0.055, [['●ENG 1', '●ENG 2', '●ENG 3', '●ENG 4']], [0.05, y - 0.125, z - 0.012], { rx, face: '#454c4c' });
  k.gearHandle([0.265, y, z + 0.01], 0.09);
  centre(k, m, 4);
  overhead(k, 0.66, -0.12, 0.3, m);
  sides(k, m, X, 0x39443d);
  for (const s of [-1, 1]) { k.stick([s * X, -1.2, -0.4], 0.5, m.black, 0.16); k.box(0.1, 0.05, 0.42, m.trim, s * X, 0.32, -0.12); }
  k.combiner(0.26, 0.19, [X, 0, -0.42], -0.12);
  k.combiner(0.26, 0.19, [-X, 0, -0.42], -0.12);                                                       // 最後建立的為機長側，供 HUD 對位
  return { look: -0.14, fov: 72, shift: true, cut: null };
}

export function c5(k, spec) {
  const m = mats(k), X = 0.58, z = -0.82, rx = -0.18, y = -0.63;
  shell(k, spec, C5, m);
  k.box(1.2, 0.1, 0.1, m.dark, 0, -0.42, -0.83);
  k.keys(0.6, 0.078, [['=280', '=.77', '=360', '=12000'], ['●A/T', '●NAV', '○HDG', '●ALT', '●A/P']], [0, -0.42, -0.777], { face: '#454c4c' });
  // 六具直式多功能顯示器：正副駕駛各兩具，中央兩具為引擎與貨艙
  const mfd = [0.16, 0.213, 1650], o = { rx, bezel: 0.014, buttons: 4 };
  [[-0.72, P.pfd], [-0.51, T.wideNav], [-0.115, T.quadEngine], [0.095, T.cargoPage], [0.51, T.wideNav], [0.72, P.pfd]].forEach(([x, f]) => k.screen(...mfd, f, [x, y, z], o));
  k.screen(0.08, 0.08, 2100, P.standby, [-0.31, y + 0.05, z + 0.008], { rx, bezel: 0.01 });
  k.keys(0.09, 0.09, [['●BRAKE'], ['○ANTI SKID']], [-0.31, y - 0.07, z - 0.004], { rx, face: '#454c4c' });
  k.gearHandle([0.29, y, z + 0.01], 0.1);
  centre(k, m, 4);
  overhead(k, 0.5, 0.02, 0.3, m, 0.8, 0.8);
  sides(k, m, X, 0x3f4a50);
  for (const s of [-1, 1]) {
    const col = k.mover([s * X, -1.2, -0.44], (g, t, q) => { g.rotation.x = q.input.pitch * 0.12; });
    k.cyl(0.028, 0.46, m.dark, 0, 0.23, 0, -0.1, 0, 0, col);
    const wheel = new THREE.Group(); wheel.position.set(0, 0.47, 0); wheel.rotation.x = -0.35; col.add(wheel);
    k.moving.push((t, q) => { wheel.rotation.z = -q.input.roll * 0.9; });
    k.box(0.15, 0.07, 0.04, m.dark, 0, 0, 0, 0, 0, 0, wheel);
    for (const e of [-1, 1]) { k.box(0.11, 0.032, 0.032, m.dark, e * 0.115, 0, 0, 0, 0, e * 0.35, wheel); k.add(new THREE.CapsuleGeometry(0.017, 0.12, 4, 12), m.black, e * 0.17, 0.065, 0, 0, 0, e * -0.12, wheel); }
  }
  // 飛行工程師席：右後方，面向側壁
  k.box(0.12, 1.3, 1.2, m.panel, 1.62, -0.45, 1.05);
  k.screen(0.5, 0.26, 900, T.engineerPanel, [1.545, -0.2, 1.05], { ry: -UP, bezel: 0.014 });
  k.keys(1.1, 0.3, [['●GEN 1', '●GEN 2', '●GEN 3', '●GEN 4', 'APU L', 'APU R'], ['○TANK 1', '○TANK 2', '○TANK 3', '○TANK 4', 'X FEED', 'DUMP'], ['●PACK', 'BLEED', '○TEMP', '○PRESS', 'HYD', 'ATM']], [1.553, 0.09, 1.05], { ry: -UP, face: '#454c4c' });
  k.keys(1.1, 0.32, [['●BUS 1', '●BUS 2', '●BUS 3', '●BUS 4'], ['○OIL 1', '○OIL 2', '○OIL 3', '○OIL 4'], ['RAMP', 'VISOR', 'KNEEL', 'DOORS']], [1.553, -0.52, 1.05], { ry: -UP, face: '#454c4c' });
  k.box(0.42, 0.05, 1.1, m.dark, 1.4, -0.72, 1.05);
  return { look: -0.14, fov: 72, shift: true, cut: null };
}
