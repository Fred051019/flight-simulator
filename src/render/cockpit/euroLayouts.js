/**
 * euroLayouts.js — 陣風、颱風、獅鷲 E 的座艙配置
 *
 * 依據（公開資料）：
 *  - 陣風：30°×20° 全像 HUD；其正下方為 10 吋平視顯示器，影像聚焦在遠處，因此螢幕縮在深罩內；兩側各一具 5 吋觸控螢幕；
 *    單支油門與右側桿、後傾 29° 座椅、側開式艙罩
 *  - 颱風：寬視野全像 HUD；三具相同的 6.25 吋顯示器橫列，每邊有可程式化按鍵；左遮光罩為手動資料輸入面板、右遮光罩為返航備用儀表；
 *    右側專用警告面板；雙油門與中央桿
 *  - 獅鷲 E：單片 19×8 吋廣域觸控顯示器、HUD、單支油門、短中央桿
 * 面板位置依公開照片與上述資料排列；個別開關的確切位置與尺寸為推估。
 */
import * as P from './instruments.js';
import * as Q from './modernPages.js';
import * as F from './fighterPages.js';
import { ON, bow, centreStick, compass, ejection, gearLamps, glareshield, lamps, mirrors, panel, plate, projector, rudderPedals, sideConsole, sideStick, throttle } from './parts.js';
import { consoleBoxes } from './usFighters.js';

const UP = Math.PI / 2;

export function rafale(k) {
  const black = k.mat(0x141618, 0.97), grey = k.mat(0x3b4043, 0.88), dark = k.mat(0x26292b, 0.9), face = '#373c3f';
  k.tub({ w: [0.42, 0.47], front: -1.04, back: 0.66, floor: -1.1, sill: -0.42, rear: 0.12, rail: 0.12 }, dark, black);
  k.wallTrim(0.445, -0.7, 0.5, -0.46, grey);
  glareshield(k, { half: 0.375, front: 0.24, y: -0.323, z0: -0.755, z1: -1.17, crown: 0.09, drop: 0.027, power: 2.2, brow: 0.05, nose: -0.02 }, black);
  projector(k, 0.2, 0.17, 0.08, [0, -0.162, -0.775], black, 0.18);
  k.combiner(0.37, 0.235, [0, -0.03, -0.74], -0.42, { round: 0.075, frame: 0x24282b, tint: 0xc9f0c8, posts: 'rim' });
  for (const s of [-1, 1]) k.box(0.012, 0.09, 0.05, black, s * 0.15, -0.165, -0.7, -0.35);
  k.frame([0, -0.475, -0.735], { rx: -0.17 }, () => {
    plate(k, [[0.18, 0.18], [0.35, 0.09], [0.405, 0.03], [0.4, -0.16], [0.28, -0.24], [0.14, -0.25], [0.13, -0.42]], 0.03, grey);
    // HUD 下緣的控制面板
    k.box(0.27, 0.04, 0.09, black, 0, 0.192, 0.015);
    panel(k, 0.265, 0.036, [['○LUM', 'P.A.', 'ALT', 'CAP', '1', '2', '3', 'VAL', '○CONT']], [0, 0.192, 0.062], { face: '#24292b' });
    // 平視顯示器：螢幕縮在深罩內，影像聚焦於遠處
    const hood = k.mat(0x050607, 1, 0, 0.1);
    for (const s of [-1, 1]) { k.box(0.016, 0.25, 0.13, hood, s * 0.121, 0.045, 0.02); k.box(0.258, 0.016, 0.13, hood, 0, 0.045 + s * 0.117, 0.02); }
    k.screen(0.226, 0.218, 1800, F.rafaleHeadLevel, [0, 0.045, 0.002], { bezel: 0, fast: true });
    // 兩側 5 吋觸控螢幕，略為內傾；螢幕下方有旋鈕
    for (const [s, f] of [[-1, F.stores()], [1, F.rafaleSystems]]) {
      k.screen(0.127, 0.127, 2300, f, [s * 0.226, -0.035, 0.03], { ry: -s * 0.2, bezel: 0.016 });
      k.frame([s * 0.226, -0.128, 0.027], { ry: -s * 0.2 }, () => panel(k, 0.155, 0.03, [['○', 'G', 'D', '○']], [0, 0, 0], { face: '#24292b' }));
    }
    lamps(k, 0.07, 0.032, [[['PANNE', 'a', ON.master], ['ALARME', 'r', (t) => t.warnings.stall || t.warnings.flameout || t.warnings.overG]]], [-0.215, 0.07, 0.012], { solid: true });
    lamps(k, 0.09, 0.032, [[['FEU G', 'r', ON.fire], ['BTP', 'r', ON.never], ['FEU D', 'r', ON.fire]]], [0.22, 0.07, 0.012], { solid: true });
    panel(k, 0.075, 0.13, [['!ARMT'], ['●AIR|AIR'], ['●AIR|SOL']], [-0.352, -0.03, 0.004], { face });
    panel(k, 0.075, 0.13, [['^CASQUE'], ['○VOCAL'], ['^IFF']], [0.352, -0.03, 0.004], { face });
    // 中央台：備用儀表與輸入鍵
    k.frame([0, -0.25, 0.045], { rx: -0.13 }, () => {
      k.box(0.27, 0.27, 0.09, grey, 0, -0.02, -0.05);
      k.screen(0.1, 0.1, 2100, Q.standbyDisplay, [-0.065, 0.045, 0.002], { bezel: 0.012, fast: true });
      panel(k, 0.11, 0.115, [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['EFF', '0', 'VAL']], [0.066, 0.045, 0.002], { face: '#2a2f31' });
      panel(k, 0.25, 0.06, [['◎BARO', '^SECOURS', '^CDVE', '◎MODE']], [0, -0.055, 0.002], { face });
    });
  });
  k.frame([-0.335, -0.655, -0.59], { rx: -0.38, ry: 0.42 }, () => {
    k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03);
    panel(k, 0.145, 0.165, [['', '^PHARE'], ['', '!SECOURS'], ['', '^CROSSE']], [0, 0, 0], { face, title: 'TRAIN' });
    lamps(k, 0.05, 0.036, [[['AV', 'g', ON.down]], [['G', 'g', ON.down], ['D', 'g', ON.down]]], [-0.036, 0.055, 0.002]); k.gearHandle([-0.036, -0.015, 0.006], 0.055);
  });
  k.frame([0.335, -0.655, -0.59], { rx: -0.38, ry: -0.42 }, () => {
    k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03);
    lamps(k, 0.14, 0.15, [[['HYD 1', 'a', ON.never], ['HYD 2', 'a', ON.never]], [['ALT 1', 'a', ON.engine], ['ALT 2', 'a', ON.engine]], [['BINGO', 'a', ON.fuel], ['CDVE', 'a', ON.fcs]], [['OXY', 'a', ON.never], ['COND', 'a', ON.never]], [['AÉROF', 'g', ON.brake], ['RAVIT', 'g', ON.refuel]]], [0, 0, 0.002]);
  });
  consoleBoxes(k, 0.365, 0.17, -0.6, grey);
  // 單支油門（兩具引擎共用），後方為兩支小型引擎開關桿
  throttle(k, [-0.36, -0.592, -0.19], black, { count: 1, slide: true, travel: 0.13, style: 'single' });
  const C = { x: 0.365, y: -0.6, w: 0.158, face };
  for (const s of [-1, 1]) k.lever([-0.36 + s * 0.025, -0.597, 0.0], 0.03, 0x2a2d30, 0.3, -0.3, () => 1);
  sideConsole(k, -1, { ...C, z: 0.04 }, [[0.1, 'MOTEURS', [['^DEM G', '^APU', '^DEM D']]], [0.1, 'CARBURANT', [['^BP G', '○TRANSF', '^BP D', '^PERCHE']]], [0.1, 'RADIO', [['○V/UHF', '○U', '○ICS']]], [0.1, 'FEUX', [['○NAV', '○FORM', '^ANTICOL']]]]);
  sideStick(k, [0.355, -0.592, -0.2], black, 0.07, { rest: 0.17 });
  sideConsole(k, 1, { ...C, z: 0.12 }, [[0.1, 'ÉLECTRIQUE', [['^BAT', '^ALT 1', '^ALT 2']]], [0.1, 'ÉCLAIRAGE', [['○PLANCHE', '○BANQ', '○AMB']]], [0.1, 'COND', [['◎TEMP', '^OBOGS', '^DÉSEMB']]]]);
  rudderPedals(k, -0.94, -0.9, dark, 0.18);
  const pad = k.mat(0x363e39, 0.97);                                                                     // 後傾 29° 的座椅
  k.box(0.44, 0.9, 0.1, pad, 0, -0.48, 0.42, 0.44); k.box(0.26, 0.24, 0.1, pad, 0, 0.0, 0.62, 0.3); k.box(0.42, 0.1, 0.44, pad, 0, -0.93, 0.06, 0.16);
  ejection(k, 'centre', [0, -0.85, -0.17]);
  const at = bow(k, { z: -0.6, half: 0.46, y0: -0.4, y1: 0.28, w: 0.04, rake: 0.16 }, k.mat(0x2f3538, 0.8));
  mirrors(k, at, [UP * 0.62, UP * 1.38], 0.09, 0.045);
  return { look: -0.21, fov: 66, cut: { lo: [-0.62, -1.3, -1.08], hi: [0.62, 1.2, 2.0] } };
}

export function typhoon(k) {
  const black = k.mat(0x141618, 0.97), grey = k.mat(0x454b4e, 0.88), dark = k.mat(0x2a2e30, 0.9), face = '#41474a';
  k.tub({ w: [0.44, 0.48], front: -1.05, back: 0.66, floor: -1.12, sill: -0.43, rear: 0.1, rail: 0.12 }, dark, black);
  k.wallTrim(0.455, -0.7, 0.5, -0.47, grey);
  glareshield(k, { half: 0.4, front: 0.25, y: -0.318, z0: -0.750, z1: -1.18, crown: 0.085, drop: 0.017, power: 2.4, brow: 0.035, nose: -0.02 }, black);
  // 寬大的全像 HUD：單片玻璃，兩側有立柱
  projector(k, 0.22, 0.19, 0.09, [0, -0.165, -0.79], black, 0.16);
  k.combiner(0.39, 0.25, [0, -0.02, -0.75], -0.42, { round: 0.05, frame: 0x24282b, tint: 0xc4efc4 });
  for (const s of [-1, 1]) k.box(0.016, 0.1, 0.06, black, s * 0.192, -0.17, -0.705, -0.35);
  k.frame([0, -0.485, -0.74], { rx: -0.17 }, () => {
    plate(k, [[0.35, 0.165], [0.42, 0.11], [0.425, -0.12], [0.31, -0.2], [0.14, -0.21], [0.13, -0.42]], 0.03, grey);
    // 左遮光罩：上排自動駕駛鍵，左 12 鍵選頁、右 12 鍵輸入；中央：HUD 面板；右遮光罩：返航備用儀表
    panel(k, 0.215, 0.09, [['●A/P', '●A/T', 'TRACK', 'HDG', 'ALT', 'CLIMB', 'BARO', '○'], ['MIDS', 'NAV', 'AIDS', 'NIS', '1', '2', '3', 'CLR'], ['INT', 'XPDR', 'XMIT', 'RAD1', '4', '5', '6', 'WPT'], ['RAD2', 'DAS', 'MISC', 'SEN', '7', '8', '9', 'ENT']], [-0.213, 0.112, 0.012], { face: '#2b3033' });
    k.box(0.175, 0.07, 0.03, black, 0, 0.118, 0.006); panel(k, 0.17, 0.066, [['○HUD', 'DAY', 'NGT', 'DCLT', '○BRT'], ['●ATT', 'FLIR', 'STBY', 'CAGE', '○CONT']], [0, 0.118, 0.022], { face: '#24292c' });
    k.screen(0.15, 0.058, 2100, F.getUHome, [0.18, 0.122, 0.014], { bezel: 0.009, fast: true });
    panel(k, 0.042, 0.075, [['○BARO'], ['CAGE']], [0.288, 0.12, 0.01], { face });
    lamps(k, 0.036, 0.036, [[['ATTN', 'r', ON.master]]], [-0.35, 0.12, 0.008], { solid: true }); lamps(k, 0.036, 0.036, [[['ATTN', 'r', ON.master]]], [0.34, 0.12, 0.008], { solid: true });
    // 三具同尺寸的多功能顯示器
    const o = { bezel: 0.021, buttons: 6 };
    k.screen(0.159, 0.159, 2000, F.typhoonAttack, [-0.213, -0.043, 0.018], o);
    k.screen(0.159, 0.159, 2000, F.typhoonMap, [0, -0.062, 0.026], { ...o, fast: true });
    k.screen(0.159, 0.159, 2000, F.typhoonEngine, [0.213, -0.043, 0.018], o);
    k.box(0.21, 0.21, 0.02, black, 0, -0.062, 0.008);
    // 中央台
    k.frame([0, -0.275, 0.045], { rx: -0.13 }, () => {
      k.box(0.25, 0.22, 0.09, grey, 0, 0, -0.05);
      panel(k, 0.12, 0.2, [['^LP L', '^LP R'], ['○CABIN', '○TEMP'], ['^PROBE', '^HOOK'], ['RUDDER|ADJ', '○DEMIST']], [-0.062, 0, 0], { face });
      k.screen(0.095, 0.105, 1700, F.gauges([['CABIN', 0, 50, [0, 10, 20, 30, 40, 50], F.VALUE.cabin], ['BRAKE', 0, 4, [0, 1, 2, 3, 4], F.VALUE.hyd]], '#41474a', 1), [0.064, 0.042, 0.002], { bezel: 0.003 });
      panel(k, 0.12, 0.08, [['^EPS', '^ECS'], ['*LINK', '○AUDIO']], [0.062, -0.06, 0], { face });
    });
  });
  k.frame([-0.345, -0.665, -0.59], { rx: -0.36, ry: 0.45 }, () => {
    k.box(0.16, 0.18, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.260, -0.03);
    panel(k, 0.155, 0.175, [['', '^LDG LT', '!SEL|JETT'], ['', '!MASTER|ARM', '^BRAKE|CHUTE'], ['', '!EMGY|GEAR', '^PARK|BRK']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    gearLamps(k, 0.046, 0.036, [-0.05, 0.058, 0.002]); k.gearHandle([-0.05, -0.012, 0.006], 0.055);
  });
  // 右側專用警告面板
  k.frame([0.345, -0.665, -0.59], { rx: -0.36, ry: -0.45 }, () => {
    k.box(0.16, 0.18, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.260, -0.03);
    lamps(k, 0.152, 0.17, [[['L FIRE', 'r', ON.fire], ['APU FIRE', 'r', ON.never], ['R FIRE', 'r', ON.fire]], [['FCS', 'r', ON.fcs], ['CANOPY', 'r', ON.never], ['OXY', 'r', ON.never]], [['L ENG', 'a', ON.engine], ['ECS', 'a', ON.never], ['R ENG', 'a', ON.engine]], [['L HYD', 'a', ON.never], ['FUEL', 'a', ON.fuel], ['R HYD', 'a', ON.never]], [['L GEN', 'a', ON.never], ['ANTISKID', 'a', ON.never], ['R GEN', 'a', ON.never]], [['A/B', 'a', ON.brake], ['SPS', 'a', ON.never], ['MISC', 'a', ON.config]]], [0, 0, 0.002]);
  });
  consoleBoxes(k, 0.38, 0.17, -0.63, grey);
  throttle(k, [-0.375, -0.622, -0.19], black, { count: 2, slide: true, travel: 0.17 });
  const C = { x: 0.38, y: -0.63, w: 0.16, face };
  sideConsole(k, -1, { ...C, z: -0.02 }, [[0.1, 'ENGINE', [['^LP COCK|L', '^LP COCK|R', '^IGN', '^APU']]], [0.09, 'FCS', [['FCS|RSET', '!FCS|OVRD', '○RUD TRIM']]], [0.1, 'FUEL', [['^BOOST L', '○X-FEED', '^BOOST R']]], [0.1, 'COMMS', [['○R1', '○R2', '○MIDS', '○TELEBRIEF']]], [0.08, 'EXT LTS', [['○NAV', '○FORM', '^ANTI-COL']]]]);
  sideConsole(k, 1, { ...C, z: -0.42 }, [[0.1, 'ELEC', [['^L GEN', '^BATT', '^R GEN']]], [0.1, 'ECS', [['◎TEMP', '^AIR', '^DEMIST']]], [0.1, 'INT LTS', [['○PANELS', '○FLOOD', '○DISP']]], [0.12, 'OXYGEN', [['^MSOC', '○FLOW', '!EMGY']]], [0.1, 'MAINT', [['*DATA', '^PDS', '^VOICE']]], [0.1, 'NAV', [['◎LINS', '^GPS']]]]);
  centreStick(k, [0, -0.98, -0.34], 0.32, black, 0.2);
  rudderPedals(k, -0.96, -0.92, dark, 0.19);
  k.seat(0, 0.12, 0x39413a); ejection(k, 'centre', [0, -0.86, -0.17]);
  const at = bow(k, { z: -0.6, half: 0.48, y0: -0.4, y1: 0.29, w: 0.048, rake: 0.15 }, k.mat(0x33393c, 0.8));
  mirrors(k, at, [UP * 0.62, UP, UP * 1.38], 0.1, 0.045); compass(k, at(0.62));
  return { look: -0.21, fov: 66, cut: { lo: [-0.64, -1.3, -1.09], hi: [0.64, 1.2, 2.0] } };
}

export function gripen(k) {
  const black = k.mat(0x131517, 0.97), grey = k.mat(0x444d51, 0.88), dark = k.mat(0x272d30, 0.9), face = '#40494d';
  k.tub({ w: [0.42, 0.46], front: -1.02, back: 0.64, floor: -1.08, sill: -0.41, rear: 0.12, rail: 0.12 }, dark, black);
  k.wallTrim(0.435, -0.7, 0.5, -0.45, grey);
  glareshield(k, { half: 0.385, front: 0.23, y: -0.308, z0: -0.740, z1: -1.15, crown: 0.075, drop: 0.012, power: 3, brow: 0.02, nose: -0.02 }, black);
  projector(k, 0.19, 0.17, 0.08, [0, -0.172, -0.76], black, 0.17);
  k.combiner(0.33, 0.23, [0, -0.035, -0.73], -0.42, { round: 0.055, frame: 0x24282b, tint: 0xc4efd2, posts: 'rim' });
  for (const s of [-1, 1]) k.box(0.012, 0.09, 0.05, black, s * 0.135, -0.17, -0.69, -0.35);
  k.frame([0, -0.47, -0.72], { rx: -0.2 }, () => {
    plate(k, [[0.35, 0.155], [0.4, 0.11], [0.395, -0.12], [0.28, -0.17], [0.13, -0.18], [0.12, -0.42]], 0.03, grey);
    // HUD 下方的前上方控制面板
    k.box(0.27, 0.036, 0.04, black, 0, 0.142, 0.01); panel(k, 0.265, 0.033, [['○BRT', 'A/P', 'A/T', 'ALT', 'HDG', 'COM', 'IFF', '○VOL']], [0, 0.142, 0.032], { face: '#24292c' });
    // 單片 19×8 吋廣域顯示器
    k.box(0.53, 0.246, 0.02, black, 0, -0.002, 0.002);
    k.screen(0.483, 0.203, 2000, F.gripenDisplay, [0, -0.002, 0.018], { bezel: 0.02, fast: true });
    lamps(k, 0.044, 0.028, [[['MASTER|WARN', 'r', ON.master]]], [-0.17, 0.143, 0.01], { solid: true }); lamps(k, 0.044, 0.028, [[['MASTER|WARN', 'r', ON.master]]], [0.17, 0.143, 0.01], { solid: true });
    panel(k, 0.085, 0.13, [['!MASTER|ARM', '^A/A|A/S'], ['!EMER|JETT', '^LINK']], [-0.33, 0.01, 0.004], { face });
    panel(k, 0.085, 0.13, [['○WAD', '○HUD'], ['^HMD', '^REC']], [0.33, 0.01, 0.004], { face });
    // 備用儀表在大型顯示器下方正中
    k.frame([0, -0.225, 0.045], { rx: -0.13 }, () => {
      k.box(0.24, 0.24, 0.09, grey, 0, -0.03, -0.05);
      k.screen(0.105, 0.095, 2100, Q.standbyDisplay, [0, 0.03, 0.002], { bezel: 0.012, fast: true });
      panel(k, 0.05, 0.115, [['○BARO'], ['CAGE']], [-0.094, 0.03, 0], { face }); panel(k, 0.05, 0.115, [['○BRT'], ['TEST']], [0.094, 0.03, 0], { face });
      panel(k, 0.235, 0.05, [['^PEDAL', '○CABIN', '○TEMP', '^DEFOG']], [0, -0.062, 0], { face });
    });
  });
  k.frame([-0.325, -0.645, -0.58], { rx: -0.38, ry: 0.4 }, () => {
    k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03);
    panel(k, 0.145, 0.165, [['', '^LDG LT'], ['', '!EMER|GEAR'], ['', '^PARK|BRK']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    gearLamps(k, 0.05, 0.036, [-0.036, 0.055, 0.002]); k.gearHandle([-0.036, -0.015, 0.006], 0.055);
  });
  k.frame([0.325, -0.645, -0.58], { rx: -0.38, ry: -0.4 }, () => {
    k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03);
    lamps(k, 0.14, 0.15, [[['ENGINE', 'r', ON.engine], ['FIRE', 'r', ON.never]], [['FCS', 'r', ON.fcs], ['OXYGEN', 'r', ON.never]], [['FUEL', 'a', ON.fuel], ['HYDR', 'a', ON.never]], [['ELECTR', 'a', ON.never], ['BRAKES', 'a', ON.never]], [['AIR BRK', 'g', ON.brake], ['REFUEL', 'g', ON.refuel]]], [0, 0, 0.002]);
  });
  consoleBoxes(k, 0.36, 0.17, -0.6, grey);
  throttle(k, [-0.355, -0.592, -0.18], black, { count: 1, slide: true, travel: 0.17, style: 'single' });
  const C = { x: 0.36, y: -0.6, w: 0.158, face };
  sideConsole(k, -1, { ...C, z: 0.0 }, [[0.1, 'ENGINE', [['^START', '^APU', '!LP COCK']]], [0.1, 'FCS', [['○TRIM', '^MODE', 'RESET']]], [0.1, 'FUEL', [['^PROBE', '^XFER', '!DUMP']]], [0.1, 'AUDIO', [['○COM 1', '○COM 2', '○LINK']]]]);
  sideConsole(k, 1, { ...C, z: -0.42 }, [[0.1, 'ELEC', [['^MAIN', '^GEN', '^BATT']]], [0.12, 'LIGHTS', [['○PANEL', '○FLOOD', '○WARN'], ['○NAV', '○FORM', '^ANTI-COL']]], [0.1, 'ECS', [['◎TEMP', '^AIR', '^DEFOG']]], [0.12, 'OXYGEN', [['^OBOGS', '○FLOW', '!EMER']]], [0.12, 'NAV', [['◎INS', '^GPS']]]]);
  centreStick(k, [0, -0.93, -0.34], 0.24, black, 0.14);                                                  // 行程短的小型中央桿
  rudderPedals(k, -0.92, -0.88, dark, 0.18);
  k.seat(0, 0.12, 0x333c3a); ejection(k, 'centre', [0, -0.84, -0.17]);
  const at = bow(k, { z: -0.6, half: 0.45, y0: -0.38, y1: 0.27, w: 0.042, rake: 0.15 }, k.mat(0x363d40, 0.8));
  mirrors(k, at, [UP * 0.62, UP * 1.38], 0.085, 0.04);
  return { look: -0.21, fov: 66, cut: { lo: [-0.6, -1.3, -1.06], hi: [0.6, 1.2, 1.9] } };
}
