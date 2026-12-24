/**
 * modernLayouts.js — F-16C、F/A-18E、F-15EX、F-35A 與 A350-1000 的座艙配置
 *
 * 依據（公開資料）：
 *  - F-16C：兩具 4×4 吋多功能顯示器、寬視野 HUD 下方的整合控制面板與資料輸入顯示器、兩膝間中央台儀表、右側桿、後傾座椅、無前框氣泡罩
 *  - F/A-18E：兩具 5×5 吋顯示器、中央觸控顯示器與下方移動地圖、左下引擎燃油顯示器、中央桿
 *  - F-15EX：單片 10×19 吋觸控大型顯示器、低輪廓 HUD、備用顯示器與引擎燃油液壓顯示器、中央桿
 *  - F-35A：20×8 吋全景顯示器、沒有 HUD 而以頭盔投影符號、右側桿左油門
 *  - A350：六片相同的 15 吋顯示器（兩側斜置、中央上下各一）、側桿、無駕駛盤
 * 面板尺寸與按鍵排列為依照片比例的推估；顯示內容只含飛行、導航、引擎與系統資料。
 */
import * as THREE from 'three';
import * as P from './instruments.js';
import * as Q from './modernPages.js';
import { applyAirframeShader } from '../airframeShader.js';
import { NOSE_STATIONS, WINDSHIELD_GLSL } from '../airframes/a350.js';
import { fuselage } from '../airframes/kit.js';

const UP = Math.PI / 2;

/** 座艙罩弓形框（半橢圓） */
export function arch(k, z, half, y0, y1, r, material, rake = 0) {
  const pts = Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI; return new THREE.Vector3(Math.cos(a) * half, y0 + (y1 - y0) * Math.sin(a) ** 0.8, z + rake * Math.sin(a)); });
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 8), material);
}
/** 遮光罩：前寬後窄的弧形罩，後緣為儀表板上緣 */
export function glare(k, half, y, z0, z1, h, material) {
  k.add(new THREE.CylinderGeometry(half * 0.92, half, z0 - z1, 40, 1, false, UP, Math.PI).rotateX(UP).scale(1, h / half, 1), material, 0, y, (z0 + z1) / 2);
}
export function pedals(k, y, z, material, gap = 0.12) {
  for (const s of [-1, 1]) { const n = k.mover([s * gap, y, z], (o, t, q) => { o.position.z = z + s * q.input.yaw * -0.05; }); k.box(0.09, 0.14, 0.02, material, 0, 0, 0, -0.4, 0, 0, n); }
}
/** 兩側側台 */
export function consoles(k, x, w, top, material, len = 1.15, z = -0.02) { for (const s of [-1, 1]) k.box(w, 0.5, len, material, s * x, top - 0.25, z); }

export function f16(k) {
  const black = k.mat(0x141618, 0.95), grey = k.mat(0x3b4043, 0.9), dark = k.mat(0x24282b, 0.9);
  k.tub({ w: [0.4, 0.45], front: -1.0, back: 0.7, floor: -1.08, sill: -0.4, rear: 0.12, rail: 0.13 }, dark, black);
  glare(k, 0.36, -0.33, -0.72, -1.12, 0.1, black);
  k.box(0.17, 0.1, 0.34, black, 0, -0.235, -0.86);
  k.combiner(0.24, 0.24, [0, -0.02, -0.66], -0.5);
  k.wallTrim(0.425, -0.7, 0.5, -0.44, grey);
  // 儀表板：上段放整合控制面板，兩側多功能顯示器，中央台延伸到兩膝之間
  const z = -0.7, rx = -0.18;
  k.box(0.78, 0.36, 0.05, grey, 0, -0.52, z - 0.04, rx);
  k.keys(0.15, 0.14, [['COM1', 'COM2', 'IFF', 'LIST'], ['1 ILS', '2 ALOW', '3', 'RCL'], ['4 STPT', '5 CRUS', '6 TIME', 'ENTR'], ['7 MARK', '8 FIX', '9 A-CAL', '0 M-SEL']], [0, -0.352, z + 0.05], { rx: -0.1 });
  k.screen(0.13, 0.062, 2300, Q.ded, [0.165, -0.352, z + 0.035], { rx, ry: -0.12, bezel: 0.008 });
  k.keys(0.1, 0.06, [['●AUTO', '○BRT'], ['ALT', 'ATT']], [-0.15, -0.352, z + 0.035], { rx, ry: 0.12 });
  for (const [s, f] of [[-1, P.fighterEngine], [1, P.nav]]) k.screen(0.1016, 0.1016, 3000, f, [s * 0.187, -0.47, z + 0.045], { rx, ry: -s * 0.12, bezel: 0.02, buttons: 5 });
  k.box(0.27, 0.62, 0.1, dark, 0, -0.76, z + 0.02, -0.28);
  k.screen(0.235, 0.36, 1500, Q.vipPedestal, [0, -0.625, z + 0.125], { rx: -0.28, bezel: 0.006 });
  // 左前副面板：起落架手柄與指示燈；右前副面板：直列引擎儀表
  k.keys(0.11, 0.1, [['●NOSE'], ['●LEFT', '●RIGHT'], ['○LAND LT']], [-0.33, -0.455, z + 0.07], { rx, ry: 0.35 });
  k.gearHandle([-0.335, -0.575, z + 0.1], 0.07);
  k.screen(0.068, 0.27, 1500, Q.engineStack, [0.325, -0.48, z + 0.075], { rx, ry: -0.35, bezel: 0.006 });
  // 側台：左油門、右側桿（力感側桿行程很小）
  consoles(k, 0.35, 0.17, -0.6, grey);
  k.throttles([-0.345, -0.585, -0.16], 1, 0.075, 0.12, black, 0.75);
  k.keys(0.15, 0.4, [['○TRIM', '○DEF'], ['●FLCS', 'ALT FLAP'], ['EPU', '○FUEL'], ['MAIN PWR', 'JFS'], ['○UHF', '○VOL']], [-0.345, -0.597, 0.28], { rx: -UP });
  k.keys(0.15, 0.36, [['○INT', '○EXT'], ['ANTI ICE', 'PROBE'], ['○TEMP', '○AIR'], ['●OXY', 'NVIS']], [0.345, -0.597, 0.3], { rx: -UP });
  k.stick([0.34, -0.6, -0.2], 0.16, black, 0.045);
  k.box(0.09, 0.05, 0.24, black, 0.35, -0.575, 0.03);                                                     // 右臂靠墊
  pedals(k, -0.92, -0.86, grey);
  // 後傾 30° 的座椅與黃黑彈射拉環
  const pad = k.mat(0x2c3331, 0.95);
  k.box(0.44, 0.9, 0.1, pad, 0, -0.48, 0.42, 0.45); k.box(0.26, 0.24, 0.1, pad, 0, 0.0, 0.62, 0.3); k.box(0.44, 0.1, 0.46, pad, 0, -0.93, 0.06, 0.16);
  k.add(new THREE.TorusGeometry(0.045, 0.01, 8, 20), k.mat(0xe2b714, 0.6), 0, -0.83, -0.16, 0.5);
  arch(k, 0.62, 0.45, -0.42, 0.3, 0.022, k.mat(0x2b3033, 0.7), 0.05);
  return { look: -0.14, fov: 74, cut: { lo: [-0.62, -1.3, -1.04], hi: [0.62, 1.2, 2.2] } };
}

export function fa18(k) {
  const black = k.mat(0x141618, 0.95), grey = k.mat(0x40464a, 0.9), dark = k.mat(0x272b2e, 0.9);
  k.tub({ w: [0.44, 0.48], front: -1.05, back: 0.66, floor: -1.12, sill: -0.44, rear: 0.1, rail: 0.12 }, dark, black);
  glare(k, 0.41, -0.345, -0.76, -1.16, 0.11, black);
  k.box(0.19, 0.09, 0.34, black, 0, -0.25, -0.92);
  k.combiner(0.23, 0.24, [0, -0.01, -0.7], -0.45);
  k.wallTrim(0.455, -0.7, 0.5, -0.48, grey);
  const z = -0.74, rx = -0.16;
  k.box(0.86, 0.56, 0.05, grey, 0, -0.64, z - 0.045, rx);
  // 左右 5×5 吋顯示器、中央觸控顯示器、下方移動地圖
  k.screen(0.127, 0.127, 2300, P.flightControls, [-0.215, -0.452, z + 0.01], { rx, ry: 0.12, bezel: 0.02, buttons: 5 });
  k.screen(0.127, 0.127, 2300, P.pfd, [0.215, -0.452, z + 0.01], { rx, ry: -0.12, bezel: 0.02, buttons: 5 });
  k.screen(0.12, 0.12, 2000, Q.ufcd, [0, -0.44, z + 0.035], { rx, bezel: 0.014 });
  k.screen(0.159, 0.159, 2200, P.nav, [0, -0.65, z + 0.055], { rx: -0.24, bezel: 0.022, buttons: 5 });
  k.screen(0.1, 0.13, 2000, Q.efd, [-0.235, -0.635, z + 0.045], { rx: -0.2, ry: 0.1, bezel: 0.012 });
  k.screen(0.155, 0.155, 1900, Q.standbyCluster, [0.24, -0.645, z + 0.045], { rx: -0.2, ry: -0.1, bezel: 0.006 });
  k.keys(0.1, 0.08, [['●FLAP', '●GEAR'], ['●L BAR', '○HOOK']], [-0.365, -0.44, z + 0.045], { rx, ry: 0.3 });
  k.keys(0.1, 0.08, [['○HUD', '○CAB ALT'], ['●ENG', 'APU']], [0.365, -0.44, z + 0.045], { rx, ry: -0.3 });
  k.gearHandle([-0.372, -0.6, z + 0.09], 0.08);
  k.lever([0.38, -0.76, z + 0.14], 0.1, 0xd9b51c, -0.7, 0.5, () => 0, 'flat');                            // 捕捉鉤手柄
  consoles(k, 0.375, 0.17, -0.63, grey);
  k.throttles([-0.37, -0.61, -0.17], 2, 0.05, 0.13, black, 0.8);
  k.lever([-0.445, -0.62, 0.02], 0.08, 0xb9bec0, 0.5, -0.5, (t) => t.flaps, 'flat');
  k.keys(0.15, 0.4, [['○TRIM', 'T/O TRIM'], ['●FCS RST', 'GAIN'], ['APU', 'CRANK'], ['○FUEL', 'PROBE'], ['○VOL A', '○VOL B']], [-0.37, -0.627, 0.28], { rx: -UP });
  k.keys(0.15, 0.4, [['GEN L', 'GEN R'], ['●BATT', 'PITOT'], ['○TEMP', '○CABIN'], ['○INST', '○FLOOD'], ['CANOPY', 'INS']], [0.37, -0.627, 0.24], { rx: -UP });
  k.stick([0, -0.98, -0.34], 0.36, black, 0.2);
  pedals(k, -0.96, -0.9, grey, 0.16);
  k.seat(0, 0.12, 0x31383a);
  k.add(new THREE.TorusGeometry(0.045, 0.01, 8, 20), k.mat(0xe2b714, 0.6), 0, -0.86, -0.2, 0.5);
  arch(k, -0.62, 0.47, -0.4, 0.27, 0.014, k.mat(0x2b3033, 0.7), 0.14);
  return { look: -0.13, fov: 74, cut: { lo: [-0.64, -1.3, -1.09], hi: [0.64, 1.2, 2.0] } };
}

export function f15(k) {
  const black = k.mat(0x141618, 0.95), grey = k.mat(0x3a4246, 0.9), dark = k.mat(0x24292c, 0.9);
  k.tub({ w: [0.46, 0.51], front: -1.05, back: 0.7, floor: -1.14, sill: -0.46, rear: 0.0, rail: 0.12 }, dark, black);
  glare(k, 0.44, -0.33, -0.76, -1.16, 0.1, black);
  k.box(0.2, 0.05, 0.3, black, 0, -0.255, -0.9);                                                         // 低輪廓 HUD 底座
  k.combiner(0.27, 0.22, [0, -0.02, -0.72], -0.4);
  k.wallTrim(0.485, -0.7, 0.5, -0.5, grey);
  const z = -0.72, rx = -0.17;
  k.box(0.9, 0.7, 0.05, grey, 0, -0.645, z - 0.05, rx);
  k.screen(0.483, 0.254, 2000, Q.largeArea, [0, -0.495, z + 0.02], { rx, bezel: 0.018 });
  k.keys(0.483, 0.026, [['●A/P', 'NAV', 'TCN', 'ILS', 'COM1', 'COM2', '○BRT', 'IFF', 'EMIS']], [0, -0.352, z + 0.05], { rx });
  k.screen(0.095, 0.095, 2200, Q.standbyDisplay, [0.11, -0.71, z + 0.07], { rx: -0.3, bezel: 0.01 });
  k.screen(0.095, 0.115, 2200, Q.engineFuelHyd, [-0.11, -0.715, z + 0.07], { rx: -0.3, bezel: 0.01 });
  k.keys(0.09, 0.1, [['●NOSE'], ['●L', '●R'], ['○LDG LT']], [-0.33, -0.49, z + 0.04], { rx, ry: 0.25 });
  k.keys(0.09, 0.1, [['○CAB', '○OXY'], ['●HYD', '●GEN'], ['CAUTION']], [0.33, -0.49, z + 0.04], { rx, ry: -0.25 });
  k.gearHandle([-0.335, -0.63, z + 0.07], 0.08);
  consoles(k, 0.4, 0.17, -0.65, grey);
  k.throttles([-0.395, -0.63, -0.17], 2, 0.05, 0.13, black, 0.8);
  k.lever([-0.47, -0.64, 0.02], 0.08, 0xb9bec0, 0.5, -0.5, (t) => t.flaps, 'flat');
  k.keys(0.15, 0.4, [['PITCH', 'ROLL'], ['YAW', '○TRIM'], ['FUEL WING', 'CFT'], ['○VOL', '○VOL'], ['●JFS', 'BRAKE']], [-0.395, -0.647, 0.28], { rx: -UP });
  k.keys(0.15, 0.4, [['GEN L', 'GEN R'], ['ENG L', 'ENG R'], ['○TEMP', '○AIR'], ['○CONSOLE', '○FLOOD'], ['PITOT', '●OXY']], [0.395, -0.647, 0.24], { rx: -UP });
  k.stick([0, -1.0, -0.36], 0.36, black, 0.2);
  pedals(k, -0.98, -0.9, grey, 0.17);
  k.seat(0, 0.14, 0x2f3634);
  for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(0.035, 0.009, 8, 20), k.mat(0xe2b714, 0.6), s * 0.22, -0.8, 0.0, 0, UP);
  arch(k, -0.62, 0.5, -0.43, 0.3, 0.015, k.mat(0x2b3033, 0.7), 0.16);
  return { look: -0.13, fov: 74, cut: { lo: [-0.68, -1.35, -1.09], hi: [0.68, 1.2, 2.4] } };
}

export function f35(k) {
  const black = k.mat(0x131517, 0.95), grey = k.mat(0x30363a, 0.9), dark = k.mat(0x1f2427, 0.9);
  k.tub({ w: [0.44, 0.49], front: -1.05, back: 0.6, floor: -1.08, sill: -0.4, rear: 0.16, rail: 0.13 }, dark, black);
  glare(k, 0.42, -0.31, -0.78, -1.16, 0.085, black);                                                     // 低而平的遮光罩，沒有 HUD
  k.helmet = true;
  k.wallTrim(0.465, -0.7, 0.5, -0.44, grey);
  const z = -0.72, rx = -0.24;
  k.box(0.86, 0.5, 0.05, grey, 0, -0.6, z - 0.045, rx);
  k.screen(0.508, 0.203, 2000, Q.panoramic, [0, -0.445, z + 0.02], { rx, bezel: 0.012 });
  k.box(0.2, 0.34, 0.1, dark, 0, -0.78, z + 0.05, -0.36);
  k.screen(0.12, 0.09, 2200, Q.standbyDisplay, [0, -0.64, z + 0.115], { rx: -0.36, bezel: 0.012 });
  k.keys(0.075, 0.12, [['●GEAR'], ['○LIGHT'], ['BRAKE']], [-0.325, -0.46, z + 0.055], { rx, ry: 0.3 });
  k.keys(0.075, 0.12, [['ENG'], ['IPP'], ['●BATT']], [0.325, -0.46, z + 0.055], { rx, ry: -0.3 });
  k.gearHandle([-0.33, -0.595, z + 0.09], 0.07);
  consoles(k, 0.385, 0.17, -0.6, grey);
  // 左側為前後滑動的油門，右側為主動式側桿
  k.box(0.06, 0.012, 0.3, black, -0.38, -0.595, -0.17);
  const grip = k.mover([-0.38, -0.56, -0.17], (o, t, s) => { o.position.z = -0.08 - s.input.throttle * 0.14 - t.afterburner * 0.04; });
  k.box(0.03, 0.05, 0.05, k.mat(0x5d656a, 0.5, 0.4), 0, -0.02, 0, 0, 0, 0, grip); k.add(new THREE.CapsuleGeometry(0.028, 0.07, 4, 14), black, 0, 0.03, 0, UP - 0.25, 0, 0, grip);
  k.stick([0.375, -0.6, -0.2], 0.16, black, 0.1);
  k.box(0.09, 0.05, 0.24, black, 0.385, -0.575, 0.04);
  k.keys(0.14, 0.3, [['○VOL', '○TEMP'], ['CANOPY'], ['OXY', '●OBOGS'], ['○SEAT']], [-0.38, -0.597, 0.24], { rx: -UP });
  k.keys(0.14, 0.24, [['○INT', '○EXT'], ['ICE', 'ELEC'], ['HMD', 'DEFOG']], [0.38, -0.597, 0.3], { rx: -UP });
  pedals(k, -0.92, -0.88, grey);
  k.seat(0, 0.12, 0x262c2f);
  k.add(new THREE.TorusGeometry(0.045, 0.01, 8, 20), k.mat(0xe2b714, 0.6), 0, -0.84, -0.2, 0.5);
  arch(k, -0.36, 0.5, -0.38, 0.3, 0.014, k.mat(0x2b3033, 0.7), 0.1);                                        // 前掀式艙罩的內框
  return { look: -0.13, fov: 74, cut: { lo: [-0.66, -1.3, -1.09], hi: [0.66, 1.2, 1.9] } };
}

export function a350(k, spec) {
  const trim = k.mat(0x8c8f93, 0.9, 0, 0.2), dark = k.mat(0x34383c, 0.9), black = k.mat(0x15171a, 0.95), panel = k.mat(0x565d66, 0.85, 0, 0.2);
  const X = 0.55;
  // 艙內壁沿用機首外形，玻璃區挖空，與外觀的六片風擋對應
  const liner = applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x85888c, roughness: 0.92, side: THREE.BackSide, emissive: 0x85888c, emissiveIntensity: 0.16 }), {
    noCut: true, livery: `${WINDSHIELD_GLSL}\nif ( up * inside( d + 0.02 ) > 0.5 ) discard; col = mix( col, vec3( 0.03, 0.032, 0.035 ), up * inside( d - 0.055 ) );`,
  });
  k.owned.push(liner);
  const shell = fuselage(NOSE_STATIONS, { seg: 96, step: 0.12 }); shell.computeVertexNormals();
  shell.setAttribute('aObj', shell.attributes.position.clone());
  k.add(shell, liner, 0, -spec.eye[1], -spec.eye[2]);
  k.quad([-2.4, -1.25, -1.9], [2.4, -1.25, -1.9], [2.4, -1.25, 1.9], [-2.4, -1.25, 1.9], black);
  k.quad([-2.8, -1.3, 1.75], [2.8, -1.3, 1.75], [2.8, 1.8, 1.75], [-2.8, 1.8, 1.75], trim);
  k.box(0.72, 1.9, 0.03, panel, 0, -0.3, 1.73);
  // 遮光罩與飛航控制組件（FCU）
  k.box(2.6, 0.05, 0.62, black, 0, -0.4, -1.12, 0.05);
  k.box(1.3, 0.1, 0.1, dark, 0, -0.415, -0.83);
  k.keys(0.6, 0.078, [['=250', '=070', '=12000', '=+0'], ['○SPD', '●AP1', '○HDG', '●A/THR', '○ALT', '●AP2', '○V/S']], [0, -0.415, -0.777], { face: '#3b4148' });
  for (const s of [-1, 1]) k.keys(0.2, 0.078, [['○QNH', '○ND', '○RNG'], ['FD', 'LS', 'WPT', 'TERR']], [s * 0.42, -0.415, -0.777], { face: '#3b4148' });
  for (const s of [-1, 1]) k.keys(0.09, 0.07, [['●MASTER'], ['WARN']], [s * 0.6, -0.415, -0.777], { face: '#3b4148' });
  // 六片相同尺寸的顯示器
  k.box(2.4, 0.66, 0.05, panel, 0, -0.78, -0.87, -0.18);
  const big = [0.326, 0.218, 1540], y = -0.632, z = -0.82, rx = -0.18, bezel = 0.013;
  k.screen(...big, Q.busPilot(false), [-0.475, y, z + 0.01], { rx, ry: 0.06, bezel });
  k.screen(...big, Q.busPilot(true), [0.475, y, z + 0.01], { rx, ry: -0.06, bezel });
  k.screen(...big, Q.ecam, [0, y, z], { rx, bezel });
  k.box(0.42, 0.4, 0.1, panel, 0, -0.95, z + 0.06, -0.3);
  k.screen(...big, Q.busSystem, [0, -0.83, z + 0.135], { rx: -0.62, bezel });
  for (const s of [-1, 1]) k.screen(...big, Q.busInfo, [s * 0.865, y, z + 0.14], { rx, ry: -s * 0.62, bezel });
  k.screen(0.07, 0.07, 2000, P.standby, [0.236, y + 0.06, z + 0.012], { rx, bezel: 0.008 });
  k.gearHandle([0.236, y - 0.075, z + 0.01], 0.08);
  // 中央台：鍵盤游標控制組件、推力桿、減速板與襟翼手柄
  k.box(0.56, 0.5, 1.12, panel, 0, -1.03, 0.04);
  k.throttles([0, -0.78, -0.3], 2, 0.08, 0.13, k.mat(0x24282c, 0.6), 0.85);
  for (const s of [-1, 1]) {
    k.keys(0.16, 0.15, [['F-PLN', 'PERF', 'DIR', 'INIT'], ['A', 'B', 'C', 'D', 'E'], ['K', 'L', 'M', 'N', 'O'], ['1', '2', '3', 'ENT']], [s * 0.185, -0.777, -0.32], { rx: -UP, face: '#3b4148' });
    k.add(new THREE.SphereGeometry(0.018, 16, 10), k.mat(0xb9bec2, 0.3), s * 0.185, -0.775, -0.21);
  }
  k.lever([-0.17, -0.78, 0.0], 0.09, 0xd8d8d4, 0.6, -0.5, (t) => 1 - t.airbrake, 'flat');
  k.lever([0.17, -0.78, 0.0], 0.09, 0xd8d8d4, -0.6, 0.6, (t) => t.flaps, 'flat');
  k.keys(0.5, 0.34, [['=121.500', '=118.100'], ['VHF 1', 'VHF 2', 'VHF 3', 'SAT'], ['○VOL', '○XPDR', '○VOL', 'IDENT'], ['●ENG 1', '○START', '●ENG 2', 'PARK BRK'], ['○RUD TRIM', 'RESET', '○LT']], [0, -0.777, 0.32], { rx: -UP, face: '#3b4148' });
  // 頂板
  k.box(0.76, 0.05, 1.05, panel, 0, 0.62, -0.1, 0.3);
  k.keys(0.72, 0.98, [
    ['#ADIRS', '#ELEC', '#FUEL', '#AIR'], ['○IR 1', '●BAT 1', '●L PUMP 1', '●PACK 1'], ['○IR 2', '●BAT 2', '●L PUMP 2', '●PACK 2'], ['○IR 3', 'GEN 1', '●R PUMP 1', 'HOT AIR'],
    ['FLT CTL', 'GEN 2', '●R PUMP 2', '○COCKPIT'], ['#FIRE', '#ANTI ICE', '#CABIN P', '#EXT LT'], ['ENG 1', '○WING', '●AUTO', 'STROBE'], ['APU', '○ENG', 'DITCH', 'BEACON'], ['ENG 2', 'PROBE', '○LDG EL', 'LAND'],
  ], [0, 0.59, -0.11], { rx: UP + 0.3, face: '#4a5058' });
  for (const s of [-1, 1]) {
    k.seat(s * X, 0.18, 0x2f3b4b, 0.52);
    // 桌板（收合）與腳踏板；側桿裝在外側側台
    k.box(0.42, 0.018, 0.12, dark, s * X, -0.79, -0.76, -0.5);
    for (const e of [-1, 1]) k.box(0.1, 0.16, 0.03, dark, s * X + e * 0.13, -1.1, -1.05, -0.5);
    k.box(0.34, 0.5, 1.6, panel, s * 1.16, -0.97, -0.02);
    k.stick([s * 1.06, -0.72, -0.24], 0.16, black, 0.24);
    k.box(0.1, 0.05, 0.26, black, s * 1.06, -0.66, 0.06);
    k.lever([s * 1.2, -0.72, -0.24], 0.06, 0x2a2d30, 0.2, 0.2, () => 0);                                 // 前輪轉向手輪
    k.box(0.1, 0.05, 0.42, trim, s * X, 0.32, -0.12);
  }
  k.combiner(0.25, 0.18, [X, 0.0, -0.4], -0.12);
  k.combiner(0.25, 0.18, [-X, 0.0, -0.4], -0.12);                                                        // 最後建立的為機長側，供 HUD 對位
  return { look: -0.14, fov: 72, shift: true, cut: null };
}
