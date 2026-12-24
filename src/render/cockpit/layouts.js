/**
 * layouts.js — F-22、787、暗星、F/A-37 的座艙配置，以及全機型對照表 LAYOUTS（其餘見 modernLayouts、euroLayouts、transportLayouts）
 *
 * 依據：
 *  - F-22：公開資料的六具液晶顯示器配置（中央 8×8 吋、左右與下方各一 6.25 吋、前上方兩具小型）、整合控制面板、寬視野 HUD、右側桿左油門
 *  - 787：四具 12×9.1 吋橫列 + 中央台一具、備用儀表、模式控制面板、雙 HUD、駕駛盤、頂板
 *  - 暗星：電影設定無前風擋、以合成視景飛行；其餘面板位置為推估
 *  - F/A-37：電影座艙沒有公開配置，全部為依劇情設定的推估
 * 顯示內容只含飛行、導航、引擎與系統資料。
 */
import * as THREE from 'three';
import * as P from './instruments.js';
import { applyAirframeShader } from '../airframeShader.js';
import { NOSE_STATIONS, WINDSHIELD_GLSL } from '../airframes/b787.js';
import { fuselage } from '../airframes/kit.js';
import { a350, f15, f16, f35, fa18 } from './modernLayouts.js';
import { gripen, rafale, typhoon } from './euroLayouts.js';
import { c17, c5 } from './transportLayouts.js';
import { b1, b2, b52 } from './heavyLayouts.js';

const UP = Math.PI / 2;

function f22(k) {
  const black = k.mat(0x131517, 0.95), grey = k.mat(0x33393e, 0.9), dark = k.mat(0x1f2327, 0.9);
  k.tub({ w: [0.4, 0.46], front: -0.98, back: 0.62, floor: -1.12, sill: -0.33, rear: 0.12, rail: 0.12 }, dark, black);
  // 遮光罩
  k.add(new THREE.CylinderGeometry(0.42, 0.44, 0.44, 40, 1, false, UP, Math.PI).rotateX(UP).scale(1, 0.2, 1), black, 0, -0.305, -0.925);
  k.box(0.2, 0.07, 0.3, black, 0, -0.215, -0.86);
  k.combiner(0.27, 0.27, [0, -0.02, -0.68], -0.42);
  k.wallTrim(0.43, -0.7, 0.5, -0.37, grey);
  // 主儀表板
  k.box(0.82, 0.62, 0.05, grey, 0, -0.66, -0.735, -0.16);
  const z = -0.69, rx = -0.16;
  k.screen(0.203, 0.203, 1900, (c, w, h, t, s) => P.nav(c, w, h, t, s), [0, -0.53, z], { rx, buttons: 5 });
  k.screen(0.159, 0.159, 2000, P.fighterEngine, [-0.232, -0.5, z + 0.012], { rx, ry: 0.16, buttons: 4 });
  k.screen(0.159, 0.159, 2000, P.flightControls, [0.232, -0.5, z + 0.012], { rx, ry: -0.16, buttons: 4 });
  k.screen(0.159, 0.159, 2000, P.pfd, [0, -0.748, z + 0.05], { rx: -0.3, buttons: 4 });
  // 前上方：兩具小型顯示器夾著整合控制面板
  k.screen(0.102, 0.07, 2400, P.ufdCaution, [-0.135, -0.343, z + 0.025], { rx, bezel: 0.009 });
  k.screen(0.102, 0.07, 2400, P.ufdFuel, [0.135, -0.343, z + 0.025], { rx, bezel: 0.009 });
  k.keys(0.13, 0.078, [['COM', 'NAV', 'STPT', 'ALT'], ['1', '2', '3', 'AP'], ['4', '5', '6', 'HUD'], ['7', '8', '9', '0']], [0, -0.342, z + 0.03], { rx });
  k.keys(0.1, 0.08, [['●GEAR', 'LAND'], ['○BRK', '○LT']], [-0.29, -0.365, z + 0.02], { rx, ry: 0.2 });
  k.keys(0.1, 0.08, [['○CAB', '○OXY'], ['ECS', 'APU']], [0.29, -0.365, z + 0.02], { rx, ry: -0.2 });
  k.gearHandle([-0.352, -0.5, z + 0.05]);
  // 側台：左油門、右側桿
  for (const s of [-1, 1]) k.box(0.17, 0.5, 1.15, grey, s * 0.37, -0.8, -0.02);
  k.keys(0.15, 0.36, [['○CABIN', '○TEMP'], ['L GEN', 'R GEN'], ['ENG L', 'ENG R'], ['●APU', 'BATT'], ['○VOL', '○VOL']], [-0.37, -0.548, 0.27], { rx: -UP });
  k.keys(0.15, 0.4, [['○INT', '○EXT'], ['ANTI ICE', 'PITOT'], ['●OXY', '○FLOW'], ['CANOPY', 'SEAT']], [0.37, -0.548, 0.26], { rx: -UP });
  k.throttles([-0.36, -0.52, -0.18], 2, 0.05, 0.12, black, 0.8);
  k.stick([0.36, -0.55, -0.2], 0.15, black, 0.1);
  k.seat(0, 0.1, 0x23282a);
  for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(0.035, 0.009, 8, 20), k.mat(0xe2b714, 0.6), s * 0.21, -0.72, 0.02, 0, UP);  // 彈射手柄
  // 腳舵踏板
  for (const s of [-1, 1]) { const n = k.mover([s * 0.12, -0.98, -0.82], (o, t, q) => { o.position.z = -0.82 + s * q.input.yaw * -0.05; }); k.box(0.09, 0.14, 0.02, grey, 0, 0, 0, -0.4, 0, 0, n); }
  return { look: -0.1, fov: 74, cut: { lo: [-0.6, -1.3, -1.02], hi: [0.6, 1.2, 1.35] } };
}

function b787(k, spec) {
  const trim = k.mat(0x8f8c84, 0.9, 0, 0.2), dark = k.mat(0x3c4043, 0.9), black = k.mat(0x17191b, 0.95), panel = k.mat(0x6d6f6e, 0.85, 0, 0.2);
  const X = 0.53;
  // 艙內壁：機首外形向內縮，玻璃區挖空，與外觀的四片風擋完全對應
  const liner = applyAirframeShader(new THREE.MeshStandardMaterial({ color: 0x8b8981, roughness: 0.92, side: THREE.BackSide, emissive: 0x8b8981, emissiveIntensity: 0.16 }), {
    noCut: true, livery: `${WINDSHIELD_GLSL}\nif ( up * inside( d + 0.02 ) > 0.5 ) discard; col = mix( col, vec3( 0.03, 0.032, 0.035 ), up * inside( d - 0.055 ) );`,
  });
  k.owned.push(liner);
  const shell = fuselage(NOSE_STATIONS, { seg: 96, step: 0.12 }); shell.computeVertexNormals();
  shell.setAttribute('aObj', shell.attributes.position.clone());
  k.add(shell, liner, 0, -spec.eye[1], -spec.eye[2]);
  k.quad([-2.3, -1.25, -1.7], [2.3, -1.25, -1.7], [2.3, -1.25, 1.9], [-2.3, -1.25, 1.9], black);
  k.quad([-2.6, -1.3, 1.75], [2.6, -1.3, 1.75], [2.6, 1.6, 1.75], [-2.6, 1.6, 1.75], trim);                      // 後艙壁與門
  k.box(0.72, 1.9, 0.03, panel, 0, -0.3, 1.73);
  // 遮光罩與模式控制面板
  k.box(2.5, 0.05, 0.62, black, 0, -0.4, -1.12, 0.05);
  k.box(0.96, 0.1, 0.1, dark, 0, -0.42, -0.83);
  k.keys(0.62, 0.075, [['=250', '=.84', '=360', '=+0', '=12000'], ['●A/T', '●LNAV', '○HDG', '●VNAV', '●A/P']], [0, -0.418, -0.777], { face: '#4c4f50' });
  for (const s of [-1, 1]) k.keys(0.14, 0.075, [['○MINS', '○BARO', 'FPV'], ['○MODE', '○RNG', 'TERR']], [s * 0.405, -0.418, -0.777], { face: '#4c4f50' });
  // 主儀表板：四具 12×9.1 吋橫列、中央備用儀表
  k.box(2.4, 0.66, 0.05, panel, 0, -0.76, -0.85, -0.2);
  const y = -0.625, z = -0.8, rx = -0.2, big = [0.305, 0.231, 1660];
  k.screen(...big, P.pfdAux, [-0.62, y, z], { rx, bezel: 0.012 });
  k.screen(...big, P.split((c, w, h, t, s) => P.nav(c, w, h, t, s, 48000), P.eicas), [-0.26, y, z], { rx, bezel: 0.012 });
  k.screen(...big, P.split(P.systems, (c, w, h, t, s) => P.nav(c, w, h, t, s, 20000)), [0.26, y, z], { rx, bezel: 0.012 });
  k.screen(...big, P.pfdAux, [0.62, y, z], { rx, bezel: 0.012 });
  k.screen(0.08, 0.08, 2200, P.standby, [-0.035, y + 0.055, z + 0.012], { rx, bezel: 0.008 });
  k.keys(0.075, 0.09, [['●AUTOBRK'], ['○RTO']], [-0.035, y - 0.065, z + 0.004], { rx, face: '#55585a' });
  k.gearHandle([0.052, y - 0.01, z], 0.09);
  // 中央台：下顯示器、鍵盤、油門、襟翼與減速板手柄
  k.box(0.5, 0.5, 1.25, panel, 0, -1.03, -0.05);
  k.screen(0.305, 0.2, 1500, P.fmc, [0, -0.83, -0.68], { rx: -0.95, bezel: 0.012 });
  k.throttles([0, -0.78, -0.33], 2, 0.075, 0.17, k.mat(0xc9cbca, 0.6), 0.85);
  k.lever([-0.13, -0.78, -0.33], 0.15, 0xd8d8d4, 0.7, -0.5, (t) => 1 - t.airbrake, 'flat');
  k.lever([0.13, -0.78, -0.33], 0.15, 0xd8d8d4, -0.6, 0.7, (t) => t.flaps, 'flat');
  for (const s of [-1, 1]) k.keys(0.2, 0.24, [['=RTE 1'], ['INIT', 'RTE', 'DEP', 'ALTN'], ['A', 'B', 'C', 'D', 'E'], ['F', 'G', 'H', 'I', 'J'], ['1', '2', '3', 'CLR'], ['4', '5', '6', 'EXEC']], [s * 0.115, -0.777, -0.04], { rx: -UP, face: '#55585a' });
  k.keys(0.44, 0.3, [['=121.500', '=118.100'], ['VHF L', 'VHF C', 'VHF R', 'HF'], ['○VOL', '○XPDR', '○VOL', 'IDENT'], ['FUEL L', 'FUEL R', 'PARK', 'EVAC']], [0, -0.777, 0.3], { rx: -UP, face: '#55585a' });
  // 頂板
  k.box(0.72, 0.05, 1.0, panel, 0, 0.66, -0.2, 0.32);
  k.keys(0.68, 0.94, [
    ['#ELEC', '#HYD', '#FUEL', '#AIR'], ['●BATT', '●L ENG', '●L FWD', '●L PACK'], ['APU GEN', 'C1 ELEC', 'X FEED', 'TRIM AIR'], ['L GEN', '●R ENG', '●R FWD', '●R PACK'],
    ['R GEN', '○DEMAND', 'JETTISON', '○F DECK'], ['#ENGINE', '#ANTI ICE', '#PRESS', '#LIGHTS'], ['○START L', '○WING', '○LDG ALT', 'BEACON'], ['○START R', '○ENG', 'OUTFLOW', 'STROBE'], ['EEC', 'WIPER L', 'WIPER R', 'LANDING'],
  ], [0, 0.63, -0.21], { rx: UP + 0.32, face: '#63676a' });
  // 兩席：駕駛盤、抬頭顯示器、座椅、側台與電子飛行包
  for (const s of [-1, 1]) {
    const col = k.mover([s * X, -1.2, -0.44], (o, t, q) => { o.rotation.x = q.input.pitch * 0.12; });
    k.cyl(0.028, 0.46, dark, 0, 0.23, 0, -0.1, 0, 0, col);
    const wheel = new THREE.Group(); wheel.position.set(0, 0.47, 0.0); wheel.rotation.x = -0.35; col.add(wheel);
    k.moving.push((t, q) => { wheel.rotation.z = -q.input.roll * 0.9; });
    k.box(0.15, 0.07, 0.04, dark, 0, 0, 0, 0, 0, 0, wheel);
    for (const e of [-1, 1]) { k.box(0.11, 0.032, 0.032, dark, e * 0.115, 0.0, 0, 0, 0, e * 0.35, wheel); k.add(new THREE.CapsuleGeometry(0.017, 0.12, 4, 12), black, e * 0.17, 0.065, 0, 0, 0, e * -0.12, wheel); }
    k.seat(s * X, 0.18, 0x3a4148, 0.52);
    k.box(0.36, 0.36, 1.5, panel, s * 1.22, -0.92, -0.1);
    k.screen(0.19, 0.27, 1150, P.efb, [s * 1.1, -0.56, -0.55], { rx: -0.35, ry: -s * 0.75, buttons: 3 });
    k.box(0.12, 0.3, 0.1, dark, s * 1.13, -0.68, -0.59, -0.35, -s * 0.75);
    k.lever([s * 1.1, -0.74, -0.22], 0.08, 0x2a2d30, 0.2, 0.2, () => 0);
    for (const e of [-1, 1]) k.box(0.1, 0.16, 0.03, dark, s * X + e * 0.13, -1.1, -1.05, -0.5);
  }
  k.combiner(0.25, 0.18, [X, 0.0, -0.4], -0.12);
  k.combiner(0.25, 0.18, [-X, 0.0, -0.4], -0.12);
  k.box(0.1, 0.05, 0.42, trim, -X, 0.3, -0.12); k.box(0.1, 0.05, 0.42, trim, X, 0.3, -0.12);                       // HUD 投影器
  return { look: -0.14, fov: 72, shift: true, cut: null };
}

function darkstar(k) {
  const black = k.mat(0x141618, 0.95, 0.05, 0.2), grey = k.mat(0x2d3236, 0.9, 0.05, 0.22), pad = k.mat(0x3b3f42, 0.98, 0, 0.2);
  const W = 0.44, f = -0.82, b = 0.62, top = 0.215, y0 = -1.1;
  // 全封閉艙：前方只有合成視景顯示器，兩側各一扇小窗
  k.quad([-W, y0, f], [W, y0, f], [W, y0, b], [-W, y0, b], black);
  k.quad([-W, y0, b], [W, y0, b], [W, top, b], [-W, top, b], pad);
  k.quad([-0.26, top, f], [0.26, top, f], [0.26, top, b], [-0.26, top, b], pad);
  const w0 = -0.76, w1 = 0.36, lo = -0.17, hi0 = -0.09, hi1 = 0.09;                                              // 側窗範圍
  for (const s of [-1, 1]) {
    k.quad([s * W, y0, f], [s * W, y0, b], [s * W, lo, b], [s * W, lo, f], grey);
    k.quad([s * W, lo, w1], [s * W, lo, b], [s * W, 0.11, b], [s * W, 0.11, w1], grey);
    k.quad([s * W, lo, f], [s * W, lo, w0], [s * W, 0.11, w0], [s * W, 0.11, f], grey);
    k.quad([s * W, hi0, w0], [s * W, hi1, w1], [s * W, 0.11, w1], [s * W, 0.11, w0], grey);
    k.quad([s * W, 0.11, f], [s * W, 0.11, b], [s * 0.26, top, b], [s * 0.26, top, f], pad);
    k.box(0.02, 0.24, 0.035, black, s * (W - 0.008), -0.03, -0.12);                                             // 窗框立柱
    k.box(0.025, 0.02, w1 - w0, black, s * (W - 0.01), lo, (w0 + w1) / 2);
  }
  // 前隔框：開口即為前視攝影機畫面
  const vw = 0.335, v0 = -0.2, v1 = 0.13, zf = -0.74;
  k.quad([-W, v1, zf], [W, v1, zf], [W, top, zf], [-W, top, zf], black);
  k.quad([-W, y0, zf], [W, y0, zf], [W, v0, zf], [-W, v0, zf], black);
  for (const s of [-1, 1]) k.quad([s * vw, v0, zf], [s * W, v0, zf], [s * W, v1, zf], [s * vw, v1, zf], black);
  const evs = k.screen(vw * 2, v1 - v0, 1150, P.synthetic, [0, (v0 + v1) / 2, zf], { overlay: true, bezel: 0.02 });
  k.hud = { node: evs, corners: [[-vw, (v0 - v1) / 2], [vw, (v0 - v1) / 2], [vw, (v1 - v0) / 2], [-vw, (v1 - v0) / 2]] };
  k.box(0.9, 0.04, 0.11, black, 0, v0 - 0.035, -0.69, 0.08);
  // 儀表板
  k.box(0.88, 0.56, 0.05, grey, 0, -0.55, -0.7, -0.2);
  const rx = -0.2, z = -0.655;
  k.screen(0.21, 0.21, 1750, P.pfd, [0, -0.392, z], { rx, buttons: 4 });
  k.screen(0.19, 0.15, 1900, P.machPage, [-0.235, -0.368, z + 0.012], { rx, ry: 0.18 });
  k.screen(0.19, 0.15, 1900, P.thermal, [0.235, -0.368, z + 0.012], { rx, ry: -0.18 });
  k.screen(0.15, 0.15, 1900, P.nav, [0, -0.62, z + 0.05], { rx: -0.32, buttons: 3 });
  k.screen(0.13, 0.13, 1900, P.fighterEngine, [-0.21, -0.55, z + 0.045], { rx: -0.28, ry: 0.15 });
  k.screen(0.13, 0.13, 1900, P.systems, [0.21, -0.55, z + 0.045], { rx: -0.28, ry: -0.15 });
  k.gearHandle([-0.345, -0.47, z + 0.05]);
  k.wallTrim(0.445, -0.7, 0.5, -0.24, grey);
  for (const s of [-1, 1]) k.box(0.15, 0.5, 1.1, grey, s * 0.365, -0.82, 0.0);
  k.throttles([-0.36, -0.55, -0.2], 2, 0.045, 0.12, black, 0.8);
  k.keys(0.13, 0.34, [['#MODE'], ['●TURBINE'], ['RAMJET'], ['SCRAMJET'], ['○INLET'], ['H2 FEED']], [-0.365, -0.567, 0.22], { rx: -UP });
  k.keys(0.13, 0.34, [['○SUIT', '○CABIN'], ['RCS', '●OXY'], ['COOL A', 'COOL B'], ['CAM 1', 'CAM 2']], [0.365, -0.567, 0.22], { rx: -UP });
  k.keys(0.3, 0.12, [['●BUS A', '●BUS B', 'APU'], ['○LT', 'ENG L', 'ENG R']], [0, top - 0.012, -0.36], { rx: UP });
  k.stick([0.35, -0.57, -0.22], 0.15, black, 0.12);
  k.seat(0, 0.12, 0x2a2d30);
  return { look: -0.12, fov: 74, cut: { lo: [-3, -2, -9], hi: [3, 1, -0.7] } };   // 前視攝影機不會拍到自己的機首
}

function fa37(k) {
  const black = k.mat(0x121518, 0.95), grey = k.mat(0x2a323b, 0.85), dark = k.mat(0x1c2127, 0.9), blue = k.mat(0x2f6f9c, 0.6, 0.1, 0.5);
  k.tub({ w: [0.36, 0.47], front: -1.02, back: 0.6, floor: -0.98, sill: -0.27, rear: 0.2, rail: 0.1 }, dark, black);
  k.add(new THREE.CylinderGeometry(0.38, 0.4, 0.4, 40, 1, false, UP, Math.PI).rotateX(UP).scale(1, 0.18, 1), black, 0, -0.285, -0.93);
  k.combiner(0.3, 0.25, [0, -0.02, -0.7], -0.45, 0x2a323b);
  // 一體式曲面全景顯示器（三段），下方為翼位與引擎專頁
  k.box(0.78, 0.6, 0.05, grey, 0, -0.62, -0.77, -0.2);
  const rx = -0.2, y = -0.42, z = -0.72;
  k.screen(0.23, 0.18, 1900, P.pfd, [0, y, z], { rx, bezel: 0.006 });
  k.screen(0.2, 0.18, 1900, P.nav, [-0.215, y, z + 0.024], { rx, ry: 0.22, bezel: 0.006 });
  k.screen(0.2, 0.18, 1900, P.fighterEngine, [0.215, y, z + 0.024], { rx, ry: -0.22, bezel: 0.006 });
  k.screen(0.17, 0.17, 1950, P.flightControls, [0, -0.62, z + 0.05], { rx: -0.35 });
  k.keys(0.11, 0.15, [['WING', 'AUTO'], ['SPREAD', 'FWD'], ['○TRIM', '●FBW']], [-0.17, -0.62, z + 0.055], { rx: -0.32, ry: 0.15 });
  k.keys(0.11, 0.15, [['PDE L', 'PDE R'], ['●PULSE', '○FREQ'], ['FUEL', 'APU']], [0.17, -0.62, z + 0.055], { rx: -0.32, ry: -0.15 });
  for (const s of [-1, 1]) { k.box(0.16, 0.5, 1.1, grey, s * 0.35, -0.75, 0.0); k.box(0.004, 0.012, 1.0, blue, s * 0.268, -0.51, 0.0); }
  k.throttles([-0.35, -0.48, -0.2], 2, 0.05, 0.12, black, 0.8);
  k.lever([-0.35, -0.5, 0.08], 0.1, 0x57b6e8, 0.6, -0.6, (t) => t.wing, 'flat');                                // 翼位手柄
  k.keys(0.14, 0.22, [['○CABIN', '○OXY'], ['GEN 1', 'GEN 2'], ['●BATT', 'ECS']], [-0.35, -0.497, 0.28], { rx: -UP });
  k.keys(0.14, 0.34, [['○INT', '○EXT'], ['CANOPY', 'SEAT'], ['DATA', '●LINK']], [0.35, -0.497, 0.24], { rx: -UP });
  k.gearHandle([-0.29, -0.6, z + 0.07]);
  k.wallTrim(0.42, -0.7, 0.5, -0.31, grey);
  k.stick([0.34, -0.5, -0.22], 0.15, black, 0.1);
  k.seat(0, 0.1, 0x20262c);
  // 座艙罩弓形框
  k.add(new THREE.TorusGeometry(0.5, 0.013, 8, 48, Math.PI), k.mat(0x20262c, 0.6), 0, -0.24, 0.16, -0.15);
  return { look: -0.1, fov: 74, cut: { lo: [-0.7, -1.2, -1.06], hi: [0.7, 1.1, 1.5] } };
}

export const LAYOUTS = {
  'f-22': f22, 'b787-9': b787, darkstar, 'fa-37': fa37,
  'a350-1000-gold': a350, 'a350-1000-silver': a350, 'f-16c': f16, 'fa-18e': fa18, 'f-15ex': f15, 'f-35a': f35,
  rafale, typhoon, 'gripen-e': gripen, 'c-5m': c5, 'c-17': c17, 'b-1b': b1, 'b-2': b2, 'b-52h': b52,
};
