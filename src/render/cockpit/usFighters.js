/**
 * usFighters.js — F-16C、F/A-18E、F-15EX、F-35A、F-22 的座艙配置
 *
 * 依據（公開資料）：
 *  - F-16C Block 50：寬視野 HUD，左側攻角指示燈、右側加油與前輪轉向燈；整合控制面板在 HUD 正下方，左為威脅方位儀、右為資料輸入顯示器、
 *    備用姿態儀與燃油流量；兩具 4 吋顯示器夾著兩膝間的中央台；右側直列引擎儀表；後傾 30° 座椅、右側力感側桿、無前框氣泡罩
 *  - F/A-18E：左右 5 吋顯示器、中央觸控前上方顯示器、下方 6.25 吋移動地圖、左下引擎燃油顯示器、右下備用儀表；弓形框後視鏡、中央桿、捕捉鉤手柄
 *  - F-15EX：10×19 吋單片觸控顯示器、低輪廓 HUD（25°×20°）、備用顯示器與引擎燃油液壓顯示器；中央桿、座椅兩側彈射手柄
 *  - F-35A：20×8 吋全景顯示器、沒有 HUD；備用顯示器在兩膝之間；左側長滑軌油門、右側主動側桿；前方有艙罩弓形框
 *  - F-22：中央 8 吋、左右與下方各一具 6.25 吋、整合控制面板兩側各一具 3×4 吋，沒有傳統圓表；30°×25° HUD、無弓形框艙罩、右側桿
 * 面板位置依公開照片與上述資料排列；個別開關的確切位置與尺寸為推估。
 */
import * as P from './instruments.js';
import * as Q from './modernPages.js';
import * as F from './fighterPages.js';
import { ON, aoaIndexer, bow, centreStick, compass, ejection, gearLamps, glareshield, lamps, mirrors, panel, plate, projector, pull, rudderPedals, sideConsole, sideStick, throttle } from './parts.js';

const UP = Math.PI / 2;

/** 兩側側台的箱體 */
export function consoleBoxes(k, x, w, top, material, len = 1.06, z = 0.1) { for (const s of [-1, 1]) k.box(w, 0.5, len, material, s * x, top - 0.25, z); }
const GULL = 0x59626a, GULL_FACE = '#565f66';                                                           // 美軍座艙的鷗灰色

export function f16(k) {
  const black = k.mat(0x141618, 0.97), grey = k.mat(GULL, 0.85, 0.05, 0.22), dark = k.mat(0x30363a, 0.9), face = GULL_FACE;
  k.tub({ w: [0.4, 0.45], front: -1.0, back: 0.7, floor: -1.08, sill: -0.4, rear: 0.12, rail: 0.13 }, dark, black);
  k.wallTrim(0.425, -0.7, 0.5, -0.44, grey);
  // 窄而高聳的遮光罩，HUD 投影器坐在正中
  glareshield(k, { half: 0.345, front: 0.2, y: -0.313, z0: -0.730, z1: -1.14, crown: 0.085, drop: 0.012, power: 2, brow: 0.035, nose: -0.02 }, black);
  projector(k, 0.15, 0.17, 0.1, [0, -0.178, -0.74], black, 0.2);
  k.combiner(0.255, 0.23, [0, -0.045, -0.72], -0.42, { round: 0.045, frame: 0x24282b, tint: 0xb8f0cf });
  for (const s of [-1, 1]) k.box(0.012, 0.11, 0.05, black, s * 0.128, -0.17, -0.69, -0.3);              // HUD 支臂
  aoaIndexer(k, [-0.15, -0.125, -0.68], 11, 0.2);
  lamps(k, 0.022, 0.05, [[['RDY', 'b', ON.ready]], [['AR|NWS', 'g', (t, s) => ON.refuel(t, s) || (t.onGround && t.groundSpeed < 35)]], [['DISC', 'a', ON.never]]], [0.15, -0.125, -0.68], { ry: -0.2 });
  // 主儀表板
  k.frame([0, -0.47, -0.72], { rx: -0.2 }, () => {
    plate(k, [[0.3, 0.15], [0.375, 0.09], [0.385, -0.15], [0.13, -0.17], [0.13, -0.42]], 0.03, grey);
    lamps(k, 0.07, 0.022, [[['MASTER|CAUTION', 'a', ON.master], ['TF|FAIL', 'r', ON.never]]], [-0.265, 0.137, 0.012], { ry: 0.12 });
    lamps(k, 0.13, 0.022, [[['ENG FIRE|ENGINE', 'r', ON.engine], ['HYD|OIL', 'r', ON.never], ['FLCS|DBU', 'r', ON.fcs], ['TO/LDG|CONFIG', 'r', ON.config]]], [0.24, 0.137, 0.012], { ry: -0.12 });
    // 整合控制面板：向後凸出，在 HUD 正下方
    k.box(0.152, 0.13, 0.07, black, 0, 0.055, 0.02);
    panel(k, 0.148, 0.126, [['COM 1', 'COM 2', 'IFF', 'LIST', 'A-A', 'A-G'], ['◎SYM', '1|T-ILS', '2|ALOW', '3', 'RCL', '◎BRT'], ['', '4|STPT', '5|CRUS', '6|TIME', 'ENTR', ''], ['^DRIFT', '7|MARK', '8|FIX', '9|A-CAL', '0|M-SEL', '^FLIR']], [0, 0.055, 0.058], { face: '#2b3033' });
    // 左：威脅方位儀與按鍵；右：資料輸入顯示器、備用姿態儀、燃油流量
    k.screen(0.074, 0.074, 2000, F.azimuth(face), [-0.125, 0.082, 0.006], { bezel: 0 });
    panel(k, 0.075, 0.07, [['HAND|OFF', 'LAUNCH', 'MODE'], ['UNKN', 'SYS|TEST', 'T']], [-0.208, 0.085, 0.004], { face });
    k.screen(0.104, 0.05, 2300, Q.ded, [0.134, 0.092, 0.012], { bezel: 0.007 });
    k.screen(0.056, 0.056, 2000, F.roundAttitude(face), [0.228, 0.088, 0.006], { bezel: 0, fast: true });
    k.screen(0.056, 0.024, 2200, F.fuelFlow, [0.292, 0.092, 0.008], { bezel: 0.004 });
    for (const [s, f] of [[-1, F.viperRadar], [1, F.viperMap]]) k.screen(0.1016, 0.1016, 3000, f, [s * 0.2, -0.045, 0.018], { bezel: 0.024, buttons: 5 });
    panel(k, 0.074, 0.15, [['!MASTER|ARM', '^LASER'], ['●ALT|REL', '○HDG'], ['^ROLL', '^PITCH'], ['ADV|MODE', '*STBY']], [-0.318, -0.03, 0.006], { face, title: 'MISC' });
    k.screen(0.066, 0.244, 1600, Q.engineStack, [0.33, -0.052, 0.006], { bezel: 0.003 });
    // 中央台：延伸到兩膝之間
    k.frame([0, -0.225, 0.045], { rx: -0.12 }, () => { k.box(0.25, 0.42, 0.09, grey, 0, 0, -0.048); k.screen(0.236, 0.4, 1450, Q.vipPedestal, [0, 0, 0], { bezel: 0.004, fast: true }); });
  });
  // 左輔助台：起落架、捕捉鉤、煞車傘減速板指示；右輔助台：燃油量、液壓、艙壓、告示燈
  k.frame([-0.335, -0.662, -0.55], { rx: -0.45, ry: 0.42 }, () => {
    k.box(0.16, 0.19, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.265, -0.03);
    panel(k, 0.155, 0.185, [['', '^LDG LT', '^BRAKES'], ['', '!EMER|STORES', '^HOOK'], ['', '○HMCS', '^ANTI|SKID'], ['*FLARE', '*CHAFF', '○CMDS']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    gearLamps(k, 0.044, 0.036, [-0.048, 0.064, 0.002]); k.gearHandle([-0.048, -0.012, 0.006], 0.05);
    lamps(k, 0.044, 0.016, [[['SPEED BRAKE', 'a', ON.brake]]], [-0.048, -0.07, 0.004]);
  });
  k.frame([0.335, -0.662, -0.55], { rx: -0.45, ry: -0.42 }, () => {
    k.box(0.16, 0.19, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.265, -0.03);
    k.screen(0.15, 0.092, 1500, F.gauges([['FUEL', 0, 8, [0, 2, 4, 6, 8], F.VALUE.fuel], ['CABIN', 0, 50, [0, 10, 20, 30, 40, 50], F.VALUE.cabin], ['HYD A', 0, 4, [0, 1, 2, 3, 4], F.VALUE.hyd], ['HYD B', 0, 4, [0, 1, 2, 3, 4], F.VALUE.hyd], ['EPU', 0, 100, [0, 50, 100], () => 0], ['LOX', 0, 5, [0, 1, 3, 5], () => 4.2]], '#3d4447', 3), [0, 0.046, 0.002], { bezel: 0.003 });
    lamps(k, 0.15, 0.082, [[['FLCS FAULT', 'a', ON.fcs], ['ENG FAULT', 'a', ON.engine], ['AVIONICS', 'a', ON.never], ['SEAT NOT|ARMED', 'a', (t) => t.onGround && t.groundSpeed < 1]], [['ELEC SYS', 'a', ON.never], ['SEC', 'a', ON.never], ['EQUIP HOT', 'a', ON.never], ['NWS FAIL', 'a', ON.never]], [['PROBE HEAT', 'a', ON.never], ['FUEL LOW', 'a', ON.fuel], ['RADAR ALT', 'a', ON.never], ['ANTI SKID', 'a', ON.never]], [['C ADC', 'a', ON.never], ['INLET ICING', 'a', ON.never], ['IFF', 'a', ON.never], ['HOOK', 'a', ON.never]]], [0, -0.05, 0.002]);
  });
  consoleBoxes(k, 0.35, 0.17, -0.6, grey);
  throttle(k, [-0.345, -0.592, -0.16], black, { count: 1, travel: 0.17, slide: true, style: 'single' });
  const C = { x: 0.35, y: -0.6, w: 0.162, face };
  sideConsole(k, -1, { ...C, z: 0.0 }, [
    [0.1, 'FLT CONTROL', [['^DIGITAL', '^ALT FLAP', '^MAN TF'], ['^LE FLAP', '●FLCS', 'BIT']]], [0.085, 'FUEL', [['!MASTER', '○ENG FEED', '^AIR|REFUEL']]],
    [0.085, 'ELEC', [['^MAIN|PWR', 'CAUTION|RESET', '*ELEC']]], [0.09, 'ENG & JET START', [['^JFS', '^ENG CONT', '!MAX PWR']]], [0.1, 'AUDIO', [['○COMM 1', '○COMM 2', '○ICP'], ['○MSL', '○TF', '○ILS']]],
  ]);
  sideConsole(k, 1, { ...C, z: -0.42 }, [[0.09, 'SENSOR POWER', [['^LEFT|HDPT', '^RIGHT|HDPT', '^FCR', '^RDR|ALT']]], [0.09, 'HUD', [['^SCALES', '^FPM', '^DED', '^DEPR'], ['^VEL', '^ALT', '^BRT', '^TEST']]]]);
  sideStick(k, [0.345, -0.592, -0.2], black, 0.03, { rest: 0.17 });
  sideConsole(k, 1, { ...C, z: 0.09 }, [[0.1, 'INTERIOR LIGHTING', [['○PRIMARY', '○FLOOD', '○DATA'], ['○PRI', '○FLOOD', '^MAL']]], [0.09, 'AIR COND', [['◎TEMP', '◎AIR SOURCE']]], [0.12, 'AVIONICS POWER', [['^MMC', '^ST STA', '^MFD', '^UFC'], ['◎INS', '^GPS', '^DL', '^MAP']]], [0.1, 'OXYGEN', [['^SUPPLY', '^DILUTER', '^EMER']]]]);
  rudderPedals(k, -0.92, -0.88, dark, 0.19);
  // 後傾 30° 的座椅與兩腿之間的拉環
  const pad = k.mat(0x39423d, 0.97);
  k.box(0.44, 0.9, 0.1, pad, 0, -0.48, 0.42, 0.45); k.box(0.26, 0.24, 0.1, pad, 0, 0.0, 0.62, 0.3); k.box(0.42, 0.1, 0.46, pad, 0, -0.93, 0.06, 0.16);
  ejection(k, 'centre', [0, -0.83, -0.17]);
  bow(k, { z: 0.6, half: 0.45, y0: -0.42, y1: 0.3, w: 0.06, rake: 0.05 }, k.mat(0x3b4246, 0.8));
  return { look: -0.21, fov: 66, cut: { lo: [-0.62, -1.3, -1.04], hi: [0.62, 1.2, 2.2] } };
}

export function fa18(k) {
  const black = k.mat(0x141618, 0.97), grey = k.mat(GULL, 0.85, 0.05, 0.22), dark = k.mat(0x30363a, 0.9), face = GULL_FACE;
  k.tub({ w: [0.44, 0.48], front: -1.05, back: 0.66, floor: -1.12, sill: -0.44, rear: 0.1, rail: 0.12 }, dark, black);
  k.wallTrim(0.455, -0.7, 0.5, -0.48, grey);
  glareshield(k, { half: 0.4, front: 0.27, y: -0.323, z0: -0.745, z1: -1.18, crown: 0.075, drop: 0.017, power: 2.6, brow: 0.03, nose: -0.02 }, black);
  // HUD：前後兩片平行玻璃
  projector(k, 0.16, 0.18, 0.1, [0, -0.185, -0.79], black, 0.16);
  k.combiner(0.2, 0.22, [0, -0.035, -0.73], -0.5, { round: 0.03, frame: 0x24282b, twin: 0.045 });
  for (const s of [-1, 1]) k.box(0.014, 0.1, 0.07, black, s * 0.102, -0.165, -0.71, -0.35);
  aoaIndexer(k, [-0.124, -0.11, -0.7], 8, 0.2);
  k.frame([0, -0.49, -0.745], { rx: -0.18 }, () => {
    plate(k, [[0.36, 0.145], [0.415, 0.09], [0.42, -0.1], [0.3, -0.27], [0.125, -0.28], [0.12, -0.42]], 0.03, grey);
    // 上緣：左警告燈、中央主警告、右告示燈
    lamps(k, 0.13, 0.036, [[['L BLEED', 'r', ON.never], ['R BLEED', 'r', ON.never], ['SPD BRK', 'g', ON.brake], ['STBY', 'g', ON.never]], [['L BAR', 'r', ON.never], ['REC', 'g', ON.never], ['XMIT', 'g', ON.never], ['GO', 'g', ON.never]]], [-0.185, 0.128, 0.008]);
    lamps(k, 0.13, 0.036, [[['RCDR ON', 'g', ON.never], ['DISP', 'g', ON.never], ['SAM', 'r', ON.never], ['AAA', 'r', ON.never]], [['SPN', 'a', ON.stall], ['A/A', 'g', ON.locked], ['AI', 'r', ON.never], ['CW', 'r', ON.never]]], [0.185, 0.128, 0.008]);
    lamps(k, 0.044, 0.026, [[['MASTER|CAUTION', 'a', ON.master]]], [-0.29, 0.128, 0.008], { solid: true });
    lamps(k, 0.036, 0.03, [[['FIRE|L', 'r', ON.fire]]], [-0.342, 0.108, 0.008], { solid: true }); lamps(k, 0.07, 0.03, [[['APU|FIRE', 'r', ON.never], ['FIRE|R', 'r', ON.fire]]], [0.325, 0.108, 0.008], { solid: true });
    // 左右 5 吋顯示器、中央觸控前上方顯示器
    k.screen(0.127, 0.127, 2300, F.hornetStores, [-0.2, 0.02, 0.016], { bezel: 0.023, buttons: 5 });
    k.screen(0.127, 0.127, 2300, F.hornetRadar, [0.2, 0.02, 0.016], { bezel: 0.023, buttons: 5 });
    k.screen(0.13, 0.104, 1900, Q.ufcd, [0, 0.072, 0.046], { bezel: 0.012 }); k.box(0.156, 0.13, 0.05, black, 0, 0.072, 0.012);
    panel(k, 0.176, 0.034, [['○COMM1', '○BRT', '^HUD', '^REJ', '^ALT', '○COMM2']], [0, -0.022, 0.03], { face: '#3a4145' });
    // 主武器開關在左顯示器外側；右側為抬頭顯示器錄影與紅外線控制
    panel(k, 0.07, 0.15, [['●A/A', '●A/G'], ['!MASTER|ARM', ''], ['EMER|JETT', '*DISCH']], [-0.335, 0.005, 0.004], { face, title: 'MASTER ARM' });
    panel(k, 0.07, 0.15, [['^HUD', '^MODE'], ['^IR COOL', '^SPIN|RCVY'], ['○HMD', '*SPIN']], [0.335, 0.005, 0.004], { face });
    // 下排：引擎燃油顯示器、移動地圖、備用儀表與威脅方位儀
    k.screen(0.112, 0.125, 1900, Q.efd, [-0.2, -0.16, 0.026], { bezel: 0.012 });
    k.screen(0.159, 0.159, 2100, F.framed(F.map(30000), { top: ['', '', '20', '', ''], bottom: ['TCN', 'WYPT', 'MENU', 'TIMEUFC', 'DATA'], left: ['', 'POS', 'UPDT', '', ''], right: ['', '', '', 'MK1', ''] }), [0, -0.147, 0.036], { bezel: 0.022, buttons: 5 });
    k.screen(0.138, 0.138, 1900, Q.standbyCluster, [0.194, -0.162, 0.016], { bezel: 0.004 });
    k.screen(0.07, 0.07, 1900, F.azimuth(face), [0.31, -0.115, 0.006], { bezel: 0 });
    panel(k, 0.07, 0.1, [['○IFEI', 'MODE'], ['QTY', 'ZONE']], [-0.31, -0.135, 0.004], { face });
    k.frame([0, -0.33, 0.045], { rx: -0.15 }, () => { k.box(0.23, 0.17, 0.08, grey, 0, 0, -0.045); panel(k, 0.225, 0.165, [['◎ECM', '^DISPENSER', '○AUX REL'], ['^RUD PED ADJ', '', '○DEFOG'], ['*JETT', 'STATIC|SOURCE', '*BIT']], [0, 0, 0], { face, title: 'ECM' }); k.screen(0.05, 0.05, 1500, F.gauges([['CABIN', 0, 50, [0, 20, 40, 50], F.VALUE.cabin]], '#3d4447'), [0, 0.0, 0.005], { bezel: 0 }); });
  });
  // 左垂直面板：起落架、襟翼、選擇投棄；右垂直面板：捕捉鉤、折翼、告示燈
  k.frame([-0.372, -0.66, -0.58], { rx: -0.35, ry: 0.5 }, () => {
    k.box(0.16, 0.2, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.270, -0.03);
    panel(k, 0.155, 0.195, [['', '^FLAP|AUTO/HALF', '○SEL JETT'], ['', '^LDG/TAXI', '^ANTI|SKID'], ['', '^LAUNCH|BAR', '^HOOK|BYPASS']], [0, 0, 0], { face, title: 'LDG GEAR' });
    lamps(k, 0.046, 0.05, [[['NOSE', 'g', ON.down]], [['LEFT', 'g', ON.down], ['RIGHT', 'g', ON.down]], [['HALF', 'g', (t) => t.flaps > 0.05 && t.flaps < 0.7], ['FULL', 'g', (t) => t.flaps >= 0.7]], [['FLAPS', 'a', (t) => t.warnings.flapOverspeed]]], [-0.048, 0.062, 0.002]); k.gearHandle([-0.048, -0.022, 0.006], 0.06);
  });
  k.frame([0.372, -0.66, -0.58], { rx: -0.35, ry: -0.5 }, () => {
    k.box(0.16, 0.2, 0.03, grey, 0, 0, -0.022); k.box(0.16, 0.36, 0.03, dark, 0, -0.270, -0.03);
    panel(k, 0.155, 0.105, [['^WING FOLD', '○AV COOL'], ['', '*HOOK']], [0, -0.045, 0], { face, title: 'ARRESTING HOOK' });
    pull(k, 0.075, 0x222222, [-0.03, -0.058, 0.0], true, -0.5);
    lamps(k, 0.15, 0.085, [[['CK SEAT', 'a', (t) => t.onGround && t.groundSpeed < 1], ['APU ACC', 'a', ON.never], ['BATT SW', 'a', ON.never]], [['FCS HOT', 'a', ON.never], ['GEN TIE', 'a', ON.never], ['SPARE', 'a', ON.never]], [['FUEL LO', 'a', ON.fuel], ['FCES', 'a', ON.fcs], ['SPARE', 'a', ON.never]], [['L GEN', 'a', ON.engine], ['R GEN', 'a', ON.engine], ['SPARE', 'a', ON.never]]], [0, 0.055, 0.002]);
  });
  consoleBoxes(k, 0.375, 0.17, -0.63, grey);
  throttle(k, [-0.37, -0.622, -0.19], black, { count: 2, travel: 0.18, slide: true });
  const C = { x: 0.375, y: -0.63, w: 0.162, face };
  sideConsole(k, -1, { ...C, z: -0.03 }, [
    [0.09, 'EXT LIGHTS', [['○POSITION', '○FORMATION', '^STROBE']]], [0.08, 'FCS', [['○RUD TRIM', 'T/O|TRIM', 'FCS|RESET', '!GAIN']]], [0.1, 'APU / ENG CRANK', [['^APU', '^ENG|CRANK', '*READY']]],
    [0.09, 'FUEL', [['^PROBE', '^EXT TKS', '!DUMP']]], [0.13, 'COMM', [['○VOX', '○ICS', '○RWR', '○WPN'], ['○MIDS A', '○MIDS B', '○TCN', '○AUX']]],
  ]);
  sideConsole(k, 1, { ...C, z: -0.42 }, [
    [0.1, 'ELEC', [['^L GEN', '^BATT', '^R GEN']]], [0.1, 'ECS', [['^BLEED AIR', '○CABIN', '○SUIT']]], [0.12, 'INTR LT', [['○CONSOLES', '○INST PNL', '○FLOOD'], ['○CHART', '^MODE', '○WARN']]],
    [0.1, 'SENSORS', [['^FLIR', '^LTD/R', '◎RADAR', '◎INS']]], [0.09, 'KY-58', [['◎MODE', '○VOLUME', '◎FILL']]], [0.1, 'DEFOG', [['○DEFOG', '^WINDSHIELD']]],
  ]);
  centreStick(k, [0, -0.98, -0.34], 0.32, black, 0.2);
  rudderPedals(k, -0.96, -0.92, dark, 0.19);
  k.seat(0, 0.12, 0x3d4642); ejection(k, 'centre', [0, -0.86, -0.17]);
  const frame = k.mat(0x3b4246, 0.8), at = bow(k, { z: -0.6, half: 0.47, y0: -0.4, y1: 0.27, w: 0.045, rake: 0.14 }, frame);
  mirrors(k, at, [UP * 0.62, UP, UP * 1.38], 0.1, 0.04); compass(k, at(0.62));
  return { look: -0.21, fov: 66, cut: { lo: [-0.64, -1.3, -1.09], hi: [0.64, 1.2, 2.0] } };
}

/**
 * F-15EX 的後座艙：前後座都有 10×19 吋觸控顯示器，後座沒有 HUD。原點為後座人員的眼睛（前座後方 1.4 m，與 airframes/f15.js 的座椅位置一致）
 * 大型顯示器依公開資料；其餘開關、側台與操縱桿的位置為推估
 */
function rearSeat(k, { black, grey, dark, face }) {
  const front = k.grips;                                          // 主桿與油門的手部位置屬於前座
  k.frame([0, 0, 1.4], {}, () => {
    k.tub({ w: [0.51, 0.46], front: -0.88, back: 0.66, floor: -1.14, sill: -0.44, rear: -0.06, rail: 0.1 }, dark, black);
    k.wallTrim(0.47, -0.6, 0.5, -0.48, grey);
    glareshield(k, { half: 0.42, front: 0.4, y: -0.315, z0: -0.66, z1: -0.86, crown: 0.02, drop: 0.012, power: 4, brow: 0.01, nose: -0.02 }, black);
    k.frame([0, -0.49, -0.65], { rx: -0.18 }, () => {
      plate(k, [[0.4, 0.15], [0.43, 0.11], [0.43, -0.17], [0.3, -0.22], [0.16, -0.23], [0.15, -0.34]], 0.03, grey);
      k.box(0.53, 0.296, 0.02, black, 0, -0.012, 0.004); k.screen(0.483, 0.254, 900, F.eagleDisplay, [0, -0.012, 0.022], { bezel: 0.02 });
      lamps(k, 0.05, 0.024, [[['MASTER|CAUTION', 'a', ON.master]]], [-0.225, 0.146, 0.01], { solid: true });
      panel(k, 0.105, 0.13, [['^LAD|PWR', '○LAD|BRT'], ['^JHMCS', '○HMD'], ['^CMD|SEL', '']], [0.345, 0.065, 0.004], { face, title: 'DISPLAYS' });
      panel(k, 0.105, 0.13, [['!EJECT|SEL', '^HOOK'], ['!EMER|LDG GR', '^BRAKE'], ['○ICS', '○UHF']], [-0.345, 0.065, 0.004], { face });
    });
    consoleBoxes(k, 0.39, 0.15, -0.65, grey, 0.92, 0.14);
    throttle(k, [-0.39, -0.642, -0.17], black, { count: 2, travel: 0.18, slide: true });
    const C = { x: 0.39, y: -0.65, w: 0.145, face };
    sideConsole(k, -1, { ...C, z: 0.0 }, [[0.11, 'VOLUME', [['○ICS', '○UHF', '○TONE']]], [0.11, 'SENSORS', [['^POD', '^LASER', '○GAIN']]], [0.12, 'IFF', [['○MASTER', 'REPLY']]]]);
    sideConsole(k, 1, { ...C, z: -0.3 }, [[0.12, 'INT LIGHTS', [['○CONSOLE', '○FLT INST', '○STORM']]], [0.12, 'EW', [['^RWR', '^ICS', '^CMD']]], [0.11, 'OXYGEN', [['^SUPPLY', '○FLOW']]], [0.11, 'AIR COND', [['○TEMP', '^CABIN']]]]);
    centreStick(k, [0, -1.0, -0.36], 0.32, black, 0.2);
    k.seat(0, 0.14, 0x3a4340); ejection(k, 'sides', [0.225, -0.8, -0.02]);
    bow(k, { z: -0.42, half: 0.5, y0: -0.4, y1: 0.28, w: 0.05, rake: 0.04 }, k.mat(0x33393c, 0.8));
  });
  k.grips = front;
}

export function f15(k) {
  const black = k.mat(0x141618, 0.97), grey = k.mat(0x474f54, 0.85, 0.05, 0.22), dark = k.mat(0x2a3033, 0.9), face = '#454d52';
  k.tub({ w: [0.46, 0.51], front: -1.05, back: 0.52, floor: -1.14, sill: -0.46, rear: -0.36, rail: 0.12 }, dark, black);
  k.wallTrim(0.485, -0.7, 0.5, -0.5, grey);
  // 寬平的遮光罩；低輪廓 HUD 只有薄機座，幾乎沒有投影器
  glareshield(k, { half: 0.42, front: 0.3, y: -0.308, z0: -0.745, z1: -1.2, crown: 0.06, drop: 0.012, power: 4, brow: 0.012, nose: -0.03 }, black);
  k.box(0.2, 0.022, 0.2, black, 0, -0.252, -0.8, 0.06);
  k.combiner(0.32, 0.25, [0, -0.045, -0.74], -0.38, { round: 0.035, frame: 0x202427, posts: 'low' });
  for (const s of [-1, 1]) k.box(0.01, 0.075, 0.03, black, s * 0.12, -0.2, -0.715, -0.3);
  k.frame([0, -0.485, -0.725], { rx: -0.18 }, () => {
    plate(k, [[0.4, 0.15], [0.435, 0.11], [0.44, -0.17], [0.3, -0.24], [0.17, -0.25], [0.16, -0.42]], 0.03, grey);
    // 單片 10×19 吋觸控顯示器
    k.box(0.53, 0.296, 0.02, black, 0, -0.012, 0.004);
    k.screen(0.483, 0.254, 2000, F.eagleDisplay, [0, -0.012, 0.022], { bezel: 0.02, fast: true });
    lamps(k, 0.05, 0.024, [[['MASTER|CAUTION', 'a', ON.master]]], [-0.225, 0.146, 0.01], { solid: true });
    lamps(k, 0.13, 0.024, [[['FIRE L', 'r', ON.fire], ['AMAD', 'r', ON.never], ['FIRE R', 'r', ON.fire]]], [-0.12, 0.146, 0.01], { solid: true });
    lamps(k, 0.17, 0.024, [[['CANOPY', 'r', ON.never], ['LOW ALT', 'r', (t) => !t.onGround && t.agl < 60 && t.gear < 0.5], ['OBST', 'r', ON.never], ['AI', 'r', ON.never], ['SAM', 'r', ON.never]]], [0.17, 0.146, 0.01]);
    // 左上：主武器開關；右上：艙壓與液壓
    panel(k, 0.105, 0.13, [['!MASTER|ARM', '^A/A A/G'], ['EMER|JETT', '○SEL|JETT'], ['^BRAKE|HOLD', '^HOOK']], [-0.345, 0.065, 0.004], { face, title: 'ARMAMENT' });
    panel(k, 0.105, 0.13, [['^LAD|PWR', '○LAD|BRT'], ['^HUD', '○HUD|BRT'], ['^JHMCS', '○HMD']], [0.345, 0.065, 0.004], { face, title: 'DISPLAYS' });
    k.screen(0.09, 0.09, 1500, F.gauges([['CABIN', 0, 50, [0, 10, 20, 30, 40, 50], F.VALUE.cabin]], '#3b4246'), [0.35, -0.07, 0.006], { bezel: 0 });
    // 大型顯示器下方：左為引擎、燃油、液壓；右為備用飛行顯示器
    k.frame([0, -0.265, 0.045], { rx: -0.12 }, () => {
      k.box(0.33, 0.2, 0.08, grey, 0, -0.01, -0.047);
      k.screen(0.11, 0.128, 2000, Q.engineFuelHyd, [-0.085, 0.008, 0.002], { bezel: 0.011, buttons: 0 });
      k.screen(0.11, 0.11, 2100, Q.standbyDisplay, [0.085, 0.017, 0.002], { bezel: 0.011, fast: true });
      panel(k, 0.045, 0.13, [['○BARO'], ['CAGE'], ['○BRT']], [0, 0.008, 0.002], { face });
    });
  });
  k.frame([-0.375, -0.67, -0.58], { rx: -0.35, ry: 0.45 }, () => {
    k.box(0.17, 0.2, 0.03, grey, 0, 0, -0.022); k.box(0.17, 0.36, 0.03, dark, 0, -0.270, -0.03);
    panel(k, 0.165, 0.195, [['', '^LDG LT', '^TAXI'], ['', '^PITCH|RATIO', '^ROLL|RATIO'], ['', '^ANTI|SKID', '!EMER|LDG GR']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    lamps(k, 0.05, 0.05, [[['NOSE', 'g', ON.down]], [['LEFT', 'g', ON.down], ['RIGHT', 'g', ON.down]], [['FLAPS', 'a', ON.flaps]]], [-0.052, 0.06, 0.002]); k.gearHandle([-0.052, -0.022, 0.006], 0.06);
  });
  k.frame([0.375, -0.67, -0.58], { rx: -0.35, ry: -0.45 }, () => {
    k.box(0.17, 0.2, 0.03, grey, 0, 0, -0.022); k.box(0.17, 0.36, 0.03, dark, 0, -0.270, -0.03);
    lamps(k, 0.158, 0.11, [[['L GEN', 'a', ON.engine], ['R GEN', 'a', ON.engine], ['EMER BST ON', 'a', ON.never]], [['HYD', 'a', ON.never], ['FUEL LOW', 'a', ON.fuel], ['BST SYS MAL', 'a', ON.never]], [['FLT CONTR', 'a', ON.fcs], ['AV BIT', 'a', ON.never], ['OXY LOW', 'a', ON.never]], [['ANTI-SKID', 'a', ON.never], ['HOOK', 'a', ON.never], ['INLET ICE', 'a', ON.never]]], [0, 0.035, 0.002]);
    panel(k, 0.165, 0.07, [['^STBY|INST', '○CLOCK', '^OXY|TEST']], [0, -0.062, 0], { face });
  });
  consoleBoxes(k, 0.4, 0.17, -0.65, grey);
  throttle(k, [-0.395, -0.642, -0.19], black, { count: 2, travel: 0.18, slide: true });
  const C = { x: 0.4, y: -0.65, w: 0.162, face };
  sideConsole(k, -1, { ...C, z: -0.03 }, [
    [0.1, 'CAS', [['^YAW', '^ROLL', '^PITCH', 'T/O|TRIM']]], [0.1, 'FUEL', [['^WING', '^CTR', '^CONFORMAL', '!DUMP'], ['^EXT|TRANS', '^SLIPWAY', '○', '^EMER']]], [0.09, 'EXT LTS', [['○POSITION', '○FORMATION', '^ANTI-COL']]], [0.1, 'IFF', [['○MASTER', '^MODE 4', 'REPLY']]], [0.1, 'VOLUME', [['○ICS', '○LAUNCH', '○UHF', '○TONE']]],
  ]);
  sideConsole(k, 1, { ...C, z: -0.42 }, [
    [0.11, 'ENGINE', [['^L GEN', '^R GEN', '^EMER GEN'], ['^L ENG', '^R ENG', '!JFS']]], [0.1, 'AIR COND', [['○TEMP', '◎AIR SOURCE', '^CABIN']]], [0.11, 'ANTI-ICE', [['^WINDSHLD', '^PITOT', '^INLET']]],
    [0.13, 'INT LIGHTS', [['○L CONSOLE', '○R CONSOLE', '○FLT INST'], ['○STORM', '○UFC', '○WARN']]], [0.1, 'NAV', [['◎INS', '^GPS', '^EGI']]], [0.09, 'OXYGEN', [['^SUPPLY', '^MSOGS', '○FLOW']]],
  ]);
  centreStick(k, [0, -1.0, -0.36], 0.32, black, 0.2);
  rudderPedals(k, -0.98, -0.92, dark, 0.19);
  k.seat(0, 0.14, 0x3a4340); ejection(k, 'sides', [0.225, -0.8, -0.02]);
  const at = bow(k, { z: -0.62, half: 0.5, y0: -0.43, y1: 0.3, w: 0.05, rake: 0.16 }, k.mat(0x33393c, 0.8));
  mirrors(k, at, [UP * 0.6, UP, UP * 1.4], 0.11, 0.045); compass(k, at(0.62));
  rearSeat(k, { black, grey, dark, face });
  return { look: -0.21, fov: 66, cut: { lo: [-0.68, -1.35, -1.09], hi: [0.68, 1.2, 2.4] } };
}

export function f35(k) {
  const black = k.mat(0x131517, 0.97), grey = k.mat(0x33393c, 0.88), dark = k.mat(0x23282b, 0.9), face = '#30363a';
  k.tub({ w: [0.44, 0.49], front: -1.05, back: 0.6, floor: -1.08, sill: -0.4, rear: 0.16, rail: 0.13 }, dark, black);
  k.wallTrim(0.465, -0.7, 0.5, -0.44, grey);
  k.helmet = true;
  // 低平的整片遮光罩，中央沒有 HUD
  glareshield(k, { half: 0.43, front: 0.33, y: -0.298, z0: -0.755, z1: -1.2, crown: 0.045, drop: 0.017, power: 3.2, brow: 0.02, nose: -0.02 }, black);
  k.frame([0, -0.465, -0.735], { rx: -0.24 }, () => {
    plate(k, [[0.4, 0.14], [0.43, 0.1], [0.42, -0.11], [0.3, -0.15], [0.13, -0.16], [0.085, -0.42]], 0.03, grey);
    // 兩片 10×8 吋併成 20×8 吋
    k.box(0.55, 0.245, 0.02, black, 0, 0.005, 0.0);
    k.screen(0.508, 0.203, 2000, F.lightningDisplay, [0, 0.005, 0.016], { bezel: 0.02, fast: true });
    k.box(0.0016, 0.203, 0.002, black, 0, 0.005, 0.0205);
    lamps(k, 0.052, 0.026, [[['MASTER|WARN', 'r', (t) => t.warnings.stall || t.warnings.flameout || t.warnings.overG], ['MASTER|CAUT', 'a', ON.master]]], [-0.34, 0.09, 0.008]);
    panel(k, 0.07, 0.11, [['!MASTER|ARM'], ['○PCD|BRT']], [-0.34, 0.012, 0.004], { face });
    panel(k, 0.07, 0.11, [['^HMD'], ['○AUDIO']], [0.34, 0.012, 0.004], { face });
    // 細窄中央台：備用飛行顯示器在兩膝之間
    k.frame([0, -0.225, 0.05], { rx: -0.16 }, () => {
      k.box(0.17, 0.27, 0.07, dark, 0, -0.03, -0.042);
      k.screen(0.12, 0.098, 2100, Q.standbyDisplay, [0, 0.04, 0.002], { bezel: 0.013, fast: true });
      panel(k, 0.15, 0.045, [['CAGE', '○BARO', 'BRT']], [0, -0.045, 0.002], { face });
    });
  });
  k.frame([-0.315, -0.655, -0.62], { rx: -0.4, ry: 0.35 }, () => {
    k.box(0.15, 0.15, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.245, -0.03);
    panel(k, 0.145, 0.145, [['', '!EMER|JETT'], ['', '^PARK|BRAKE'], ['', '^LDG LT']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    gearLamps(k, 0.05, 0.034, [-0.036, 0.046, 0.002]); k.gearHandle([-0.036, -0.02, 0.006], 0.05);
  });
  k.frame([0.315, -0.655, -0.62], { rx: -0.4, ry: -0.35 }, () => { k.box(0.15, 0.15, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.245, -0.03); panel(k, 0.145, 0.145, [['^ICE|PROT', '○CABIN|PRESS'], ['!HOOK', '!ALT|GEAR']], [0, 0, 0], { face }); });
  consoleBoxes(k, 0.385, 0.17, -0.6, grey);
  // 長直線滑軌油門與主動側桿：側台幾乎沒有開關
  throttle(k, [-0.38, -0.592, -0.17], black, { count: 1, slide: true, travel: 0.22, style: 'pad' });
  const C = { x: 0.385, y: -0.6, w: 0.155, face };
  sideConsole(k, -1, { ...C, z: 0.06 }, [[0.12, 'ENGINE', [['!ENGINE', '^IPP', '^BATT']]], [0.1, 'COMM', [['○VOL 1', '○VOL 2', '^ICS']]], [0.1, null, null]]);
  sideStick(k, [0.375, -0.592, -0.2], black, 0.11, { rest: 0.17 });
  sideConsole(k, 1, { ...C, z: 0.12 }, [[0.1, 'LIGHTS', [['○INTR', '○EXTR', '^MODE']]], [0.1, 'OXYGEN', [['^OBOGS', '^FLOW', '!BOS']]]]);
  rudderPedals(k, -0.92, -0.9, dark, 0.17);
  k.seat(0, 0.12, 0x2f3638); ejection(k, 'centre', [0, -0.85, -0.17]);
  bow(k, { z: -0.44, half: 0.49, y0: -0.39, y1: 0.3, w: 0.055, d: 0.03, rake: -0.02 }, k.mat(0x2b3033, 0.8));                 // 前掀式艙罩的內框
  return { look: -0.21, fov: 66, cut: { lo: [-0.66, -1.3, -1.09], hi: [0.66, 1.2, 1.9] } };
}

export function f22(k) {
  const black = k.mat(0x131517, 0.97), grey = k.mat(0x3a4144, 0.88), dark = k.mat(0x24292c, 0.9), face = '#363d40';
  k.tub({ w: [0.4, 0.46], front: -0.98, back: 0.62, floor: -1.12, sill: -0.33, rear: 0.12, rail: 0.12 }, dark, black);
  k.wallTrim(0.43, -0.7, 0.5, -0.37, grey);
  glareshield(k, { half: 0.4, front: 0.26, y: -0.283, z0: -0.735, z1: -1.12, crown: 0.075, drop: 0.012, power: 3, brow: 0.025, nose: -0.01 }, black);
  // 寬而矮的 HUD：30°×25°，前緣有防鳥擊的橡膠墊條
  projector(k, 0.2, 0.17, 0.08, [0, -0.172, -0.755], black, 0.18);
  k.combiner(0.36, 0.23, [0, -0.04, -0.73], -0.42, { round: 0.06, frame: 0x24282b, posts: 'rim' });
  for (const s of [-1, 1]) k.box(0.012, 0.09, 0.05, black, s * 0.14, -0.175, -0.69, -0.35);
  k.frame([0, -0.465, -0.715], { rx: -0.18 }, () => {
    plate(k, [[0.33, 0.165], [0.4, 0.12], [0.4, -0.12], [0.3, -0.16], [0.13, -0.17], [0.13, -0.42]], 0.03, grey);
    // 上排：整合控制面板夾在兩具 3×4 吋顯示器中間
    k.box(0.155, 0.09, 0.04, black, 0, 0.12, 0.012);
    panel(k, 0.15, 0.085, [['COM 1', 'COM 2', 'NAV', 'STPT', 'ALT', 'HUD'], ['A/P', '1', '2', '3', 'CLR', '○BRT'], ['A/T', '4', '5', '6', 'MRK', '○SYM'], ['TCN', '7', '8', '9', '0', 'ENT']], [0, 0.12, 0.034], { face: '#24292c' });
    k.screen(0.102, 0.076, 2300, P.ufdCaution, [-0.143, 0.122, 0.012], { bezel: 0.01 });
    k.screen(0.102, 0.076, 2300, F.raptorUpFront, [0.143, 0.122, 0.012], { bezel: 0.01, fast: true });
    // 8 吋主顯示器、三具 6.25 吋副顯示器
    k.screen(0.203, 0.203, 1900, F.framed(F.map(30000), { top: ['SIT', '', '40', '', 'DCLT'], bottom: ['', 'NAV', '[SA', 'FMT', ''] }), [0, -0.043, 0.02], { bezel: 0.02, buttons: 5 });
    k.screen(0.159, 0.159, 2000, F.framed(F.radar(), { top: ['[ATK', '', 'A/A', ''], bottom: ['', 'FMT', '', ''] }), [-0.227, -0.035, 0.022], { ry: 0.12, bezel: 0.02, buttons: 4 });
    k.screen(0.159, 0.159, 2000, F.framed(F.stores(), { top: ['[SMS', '', 'INV', ''], bottom: ['', 'FMT', '', ''] }), [0.227, -0.035, 0.022], { ry: -0.12, bezel: 0.02, buttons: 4 });
    k.frame([0, -0.27, 0.05], { rx: -0.14 }, () => { k.box(0.24, 0.22, 0.09, grey, 0, 0, -0.05); k.screen(0.159, 0.159, 2000, P.fighterEngine, [0, 0.003, 0.004], { bezel: 0.02, buttons: 4 }); });
    lamps(k, 0.05, 0.026, [[['MASTER|CAUTION', 'a', ON.master]]], [-0.245, 0.143, 0.01], { solid: true });
    lamps(k, 0.09, 0.026, [[['FIRE L', 'r', ON.fire], ['APU', 'r', ON.never], ['FIRE R', 'r', ON.fire]]], [0.265, 0.143, 0.01], { solid: true });
    panel(k, 0.085, 0.045, [['!MASTER|ARM', '^A/A A/G']], [-0.29, 0.095, 0.004], { face }); panel(k, 0.085, 0.045, [['○CABIN', '○BRT']], [0.29, 0.095, 0.004], { face });
  });
  k.frame([-0.31, -0.66, -0.6], { rx: -0.4, ry: 0.38 }, () => {
    k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03);
    panel(k, 0.145, 0.165, [['', '^LDG LT'], ['', '!EMER|JETT'], ['', '^HOOK']], [0, 0, 0], { face, title: 'LANDING GEAR' });
    gearLamps(k, 0.05, 0.036, [-0.036, 0.055, 0.002]); k.gearHandle([-0.036, -0.015, 0.006], 0.055);
  });
  k.frame([0.31, -0.66, -0.6], { rx: -0.4, ry: -0.38 }, () => { k.box(0.15, 0.17, 0.03, grey, 0, 0, -0.022); k.box(0.15, 0.36, 0.03, dark, 0, -0.255, -0.03); panel(k, 0.145, 0.165, [['^BRAKES', '^ANTI|SKID'], ['○TEMP', '○DEFOG'], ['^CANOPY', '!EMER|GEAR']], [0, 0, 0], { face, title: 'ECS' }); });
  consoleBoxes(k, 0.37, 0.17, -0.55, grey);
  throttle(k, [-0.36, -0.542, -0.18], black, { count: 2, travel: 0.17, slide: true });
  const C = { x: 0.37, y: -0.55, w: 0.155, face };
  sideConsole(k, -1, { ...C, z: 0.02 }, [[0.11, 'ENGINE START', [['^L ENG', '^APU', '^R ENG']]], [0.1, 'FUEL', [['^AAR DOOR', '^XFER', '!DUMP']]], [0.1, 'EXT LTS', [['○POSITION', '○FORM', '^ANTI-COL']]], [0.1, 'VOLUME', [['○COM 1', '○COM 2', '○ICS']]]]);
  sideStick(k, [0.36, -0.542, -0.2], black, 0.03, { rest: 0.17 });
  sideConsole(k, 1, { ...C, z: 0.12 }, [[0.1, 'ELEC', [['^L GEN', '^BATT', '^R GEN']]], [0.1, 'INTR LT', [['○PANEL', '○FLOOD', '○DISPLAY']]], [0.1, 'OXYGEN', [['^OBOGS', '○FLOW', '!BOS']]]]);
  rudderPedals(k, -0.96, -0.86, dark, 0.18);
  k.seat(0, 0.1, 0x30383a); ejection(k, 'sides', [0.21, -0.72, 0.02]);
  return { look: -0.21, fov: 66, cut: { lo: [-0.6, -1.3, -1.02], hi: [0.6, 1.2, 1.35] } };
}
