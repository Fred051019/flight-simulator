/**
 * euroLayouts.js — 陣風、颱風、獅鷲 E 的座艙配置
 *
 * 依據（公開資料）：
 *  - 陣風：廣角 HUD，其正下方為中央平視顯示器（不必低頭即可閱讀），兩側各一具觸控螢幕；右側桿、左油門
 *  - 颱風：單片全像 HUD、橫列三具多功能顯示器、左側遮光罩下的手動資料輸入面板；中央桿
 *  - 獅鷲 E：單片 19×8 吋廣域觸控顯示器、HUD；中央桿
 * 面板尺寸比例、按鍵與側台排列為推估；顯示內容只含飛行、導航、引擎與系統資料。
 */
import * as THREE from 'three';
import * as P from './instruments.js';
import * as Q from './modernPages.js';
import { arch, consoles, glare, pedals } from './modernLayouts.js';

const UP = Math.PI / 2;
const ejection = (k, x, y, z) => k.add(new THREE.TorusGeometry(0.045, 0.01, 8, 20), k.mat(0xe2b714, 0.6), x, y, z, 0.5);

export function rafale(k) {
  const black = k.mat(0x141618, 0.95), grey = k.mat(0x3a4043, 0.9), dark = k.mat(0x24282a, 0.9);
  k.tub({ w: [0.42, 0.47], front: -1.04, back: 0.66, floor: -1.1, sill: -0.42, rear: 0.12, rail: 0.12 }, dark, black);
  glare(k, 0.4, -0.35, -0.76, -1.15, 0.1, black);
  k.box(0.22, 0.05, 0.3, black, 0, -0.27, -0.9);
  k.combiner(0.29, 0.22, [0, -0.02, -0.72], -0.42);
  k.wallTrim(0.445, -0.7, 0.5, -0.46, grey);
  const z = -0.73, rx = -0.17;
  k.box(0.84, 0.66, 0.05, grey, 0, -0.67, z - 0.045, rx);
  // HUD 正下方的平視顯示器：凸出的光學箱，螢幕緊接著 HUD 底座
  k.box(0.25, 0.25, 0.16, black, 0, -0.42, z - 0.02);
  k.screen(0.21, 0.19, 1900, (c, w, h, t, s) => P.nav(c, w, h, t, s, 30000), [0, -0.405, z + 0.068], { rx: -0.08, bezel: 0.012 });
  k.keys(0.21, 0.03, [['A/P', 'NAV', 'ILS', 'COM', '○BRT']], [0, -0.532, z + 0.066], { rx: -0.08 });
  for (const [s, f] of [[-1, P.fighterEngine], [1, P.flightControls]]) k.screen(0.165, 0.165, 2000, f, [s * 0.245, -0.475, z + 0.02], { rx, ry: -s * 0.14, bezel: 0.014 });
  k.box(0.24, 0.46, 0.09, dark, 0, -0.77, z + 0.03, -0.28);
  k.screen(0.1, 0.1, 2200, Q.standbyDisplay, [0, -0.632, z + 0.105], { rx: -0.28, bezel: 0.01 });
  k.keys(0.19, 0.14, [['1', '2', '3', 'CLR'], ['4', '5', '6', 'ENT'], ['7', '8', '9', '0']], [0, -0.775, z + 0.105], { rx: -0.28 });
  k.keys(0.09, 0.1, [['●NOSE'], ['●L', '●R'], ['○LAND LT']], [-0.375, -0.5, z + 0.075], { rx, ry: 0.4 });
  k.keys(0.09, 0.1, [['○CAB', '○OXY'], ['●HYD', '●GEN']], [0.375, -0.5, z + 0.075], { rx, ry: -0.4 });
  k.gearHandle([-0.31, -0.64, z + 0.07], 0.07);
  consoles(k, 0.365, 0.17, -0.6, grey);
  k.throttles([-0.36, -0.585, -0.17], 2, 0.045, 0.11, black, 0.7);
  k.stick([0.355, -0.6, -0.2], 0.16, black, 0.08);
  k.box(0.09, 0.05, 0.24, black, 0.365, -0.575, 0.04);
  k.keys(0.15, 0.38, [['○TRIM', '○VOL'], ['FCS', 'CANARD'], ['ENG G', 'ENG D'], ['FUEL', 'APU']], [-0.36, -0.597, 0.27], { rx: -UP });
  k.keys(0.15, 0.34, [['○INT', '○EXT'], ['●BATT', 'GEN'], ['○TEMP', '●OBOGS'], ['CANOPY', 'SEAT']], [0.36, -0.597, 0.3], { rx: -UP });
  pedals(k, -0.94, -0.88, grey);
  k.seat(0, 0.12, 0x2f3632); ejection(k, 0, -0.85, -0.18);
  arch(k, -0.6, 0.46, -0.4, 0.28, 0.014, k.mat(0x2b3033, 0.7), 0.16);
  return { look: -0.13, fov: 74, cut: { lo: [-0.62, -1.3, -1.08], hi: [0.62, 1.2, 2.0] } };
}

export function typhoon(k) {
  const black = k.mat(0x141618, 0.95), grey = k.mat(0x3f4548, 0.9), dark = k.mat(0x272b2d, 0.9);
  k.tub({ w: [0.44, 0.48], front: -1.05, back: 0.66, floor: -1.12, sill: -0.43, rear: 0.1, rail: 0.12 }, dark, black);
  glare(k, 0.41, -0.34, -0.76, -1.16, 0.1, black);
  k.box(0.21, 0.06, 0.32, black, 0, -0.26, -0.91);
  k.combiner(0.3, 0.23, [0, -0.01, -0.72], -0.42);
  k.wallTrim(0.455, -0.7, 0.5, -0.47, grey);
  const z = -0.74, rx = -0.16;
  k.box(0.88, 0.66, 0.05, grey, 0, -0.67, z - 0.045, rx);
  // 三具同尺寸的多功能顯示器橫列，每邊都有可程式化按鍵
  const mhdd = [0.159, 0.159, 2050];
  k.screen(...mhdd, P.fighterEngine, [-0.232, -0.505, z + 0.02], { rx, ry: 0.12, bezel: 0.022, buttons: 6 });
  k.screen(...mhdd, P.nav, [0, -0.52, z + 0.03], { rx, bezel: 0.022, buttons: 6 });
  k.screen(...mhdd, P.flightControls, [0.232, -0.505, z + 0.02], { rx, ry: -0.12, bezel: 0.022, buttons: 6 });
  // 左遮光罩：手動資料輸入；中央：備用頁；右遮光罩：備用儀表
  k.keys(0.19, 0.06, [['NAV', 'COM', 'XPDR', '1', '2', '3', 'CLR'], ['LAND', 'FUEL', 'MISC', '4', '5', '6', 'ENT']], [-0.235, -0.385, z + 0.05], { rx, ry: 0.1 });
  k.keys(0.14, 0.05, [['●A/P', '●A/T', 'ILS', '○BRT']], [0, -0.39, z + 0.058], { rx });
  k.screen(0.15, 0.05, 2100, Q.ded, [0.225, -0.385, z + 0.05], { rx, ry: -0.1, bezel: 0.006 });
  k.box(0.24, 0.42, 0.09, dark, 0, -0.8, z + 0.02, -0.28);
  k.screen(0.105, 0.105, 2100, Q.standbyDisplay, [0, -0.71, z + 0.1], { rx: -0.28, bezel: 0.01 });
  k.keys(0.12, 0.15, [['●ENG L', '●ENG R'], ['HYD L', 'HYD R'], ['GEN', 'FUEL'], ['OXY', 'ECS']], [0.3, -0.68, z + 0.05], { rx, ry: -0.2 });          // 右側專用警告面板
  k.keys(0.1, 0.09, [['●NOSE'], ['●L', '●R']], [-0.32, -0.655, z + 0.055], { rx, ry: 0.2 });
  k.gearHandle([-0.36, -0.755, z + 0.09], 0.07);
  consoles(k, 0.38, 0.17, -0.63, grey);
  k.throttles([-0.375, -0.61, -0.17], 2, 0.05, 0.13, black, 0.75);
  k.lever([-0.445, -0.62, 0.02], 0.08, 0xb9bec0, 0.5, -0.5, (t) => t.airbrake, 'flat');
  k.keys(0.15, 0.4, [['○TRIM', 'FCS RSET'], ['●LP L', '●LP R'], ['APU', 'BOOST'], ['○VOL', '○VOL'], ['EPS', 'JFS']], [-0.375, -0.627, 0.28], { rx: -UP });
  k.keys(0.15, 0.4, [['○INT', '○EXT'], ['●GEN L', '●GEN R'], ['○TEMP', '○CABIN'], ['●OXY', 'PITOT'], ['CANOPY', 'SEAT']], [0.375, -0.627, 0.24], { rx: -UP });
  k.stick([0, -0.98, -0.34], 0.36, black, 0.2);
  pedals(k, -0.96, -0.9, grey, 0.16);
  k.seat(0, 0.12, 0x31382f); ejection(k, 0, -0.86, -0.2);
  arch(k, -0.6, 0.48, -0.4, 0.29, 0.015, k.mat(0x2b3033, 0.7), 0.15);
  return { look: -0.13, fov: 74, cut: { lo: [-0.64, -1.3, -1.09], hi: [0.64, 1.2, 2.0] } };
}

export function gripen(k) {
  const black = k.mat(0x131517, 0.95), grey = k.mat(0x363c40, 0.9), dark = k.mat(0x212528, 0.9);
  k.tub({ w: [0.42, 0.46], front: -1.02, back: 0.64, floor: -1.08, sill: -0.41, rear: 0.12, rail: 0.12 }, dark, black);
  glare(k, 0.39, -0.33, -0.75, -1.13, 0.09, black);
  k.box(0.2, 0.06, 0.3, black, 0, -0.25, -0.88);
  k.combiner(0.27, 0.22, [0, -0.015, -0.7], -0.42);
  k.wallTrim(0.435, -0.7, 0.5, -0.45, grey);
  const z = -0.71, rx = -0.2;
  k.box(0.82, 0.62, 0.05, grey, 0, -0.64, z - 0.045, rx);
  k.screen(0.483, 0.203, 2000, Q.panoramic, [0, -0.475, z + 0.015], { rx, bezel: 0.014 });
  k.keys(0.44, 0.032, [['●A/P', 'NAV', 'ILS', 'COM1', 'COM2', 'IFF', '○BRT', '○VOL']], [0, -0.348, z + 0.05], { rx });
  k.box(0.22, 0.36, 0.09, dark, 0, -0.78, z + 0.04, -0.3);
  k.screen(0.105, 0.09, 2100, Q.standbyDisplay, [0, -0.67, z + 0.12], { rx: -0.3, bezel: 0.01 });
  k.keys(0.075, 0.12, [['●GEAR'], ['○LIGHT'], ['BRAKE']], [-0.335, -0.48, z + 0.06], { rx, ry: 0.35 });
  k.keys(0.075, 0.12, [['ENG'], ['APU'], ['●BATT']], [0.335, -0.48, z + 0.06], { rx, ry: -0.35 });
  k.gearHandle([-0.32, -0.65, z + 0.08], 0.07);
  consoles(k, 0.36, 0.17, -0.6, grey);
  k.throttles([-0.355, -0.58, -0.17], 1, 0.075, 0.12, black, 0.75);
  k.keys(0.15, 0.38, [['○TRIM', 'FCS'], ['ENG', 'START'], ['●FUEL', 'APU'], ['○VOL', '○VOL']], [-0.355, -0.597, 0.27], { rx: -UP });
  k.keys(0.15, 0.38, [['○INT', '○EXT'], ['●GEN', 'BATT'], ['○TEMP', '●OBOGS'], ['CANOPY', 'SEAT']], [0.355, -0.597, 0.25], { rx: -UP });
  k.stick([0, -0.95, -0.32], 0.33, black, 0.18);
  pedals(k, -0.92, -0.86, grey, 0.15);
  k.seat(0, 0.12, 0x2b3230); ejection(k, 0, -0.84, -0.19);
  arch(k, -0.6, 0.45, -0.38, 0.27, 0.014, k.mat(0x2b3033, 0.7), 0.15);
  return { look: -0.13, fov: 74, cut: { lo: [-0.6, -1.3, -1.06], hi: [0.6, 1.2, 1.9] } };
}
