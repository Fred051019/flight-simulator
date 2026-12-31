/**
 * modernLayouts.js — A350-1000 的駕駛艙配置（戰機見 usFighters.js、euroLayouts.js）
 *
 * 依據（公開資料）：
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
