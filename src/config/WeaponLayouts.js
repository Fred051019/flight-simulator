/**
 * WeaponLayouts.js — 各軍用機的飛彈、炸彈掛點與武器艙（純資料）
 *
 * 移植自 Vector Dominion 的 native/weapon_show.py：掛點數量、離機方式與彈艙分組沿用該專案，
 * 位置依本模擬器的機體外形重新量測。Vector Dominion 沒有的機型（颱風、飆風、獅鷲、F/A-37、暗星、轟炸機）為自行配置。
 *
 * 座標為模型空間（機首 -Z、右 +X、上 +Y，公尺），指飛彈的中心。
 *   kind  lrm 中程、srm 短程、bomb 炸彈（轟炸機只掛炸彈，用於對地轟炸）
 *   mode  rail 沿滑軌直接前射、drop 由彈射器向下推離、swing 由吊臂推出側艙
 *   bay   所屬武器艙；'ramp' 表示大型軍機的機腹艙門，由物理引擎的 ramp 驅動
 *   push  推離方向（右側，左側鏡射）
 * racks 為掛架與滑軌：[x, 底面 y, z, 寬, 高, 長]，左右對稱。發射由最後一個掛點開始。
 */
const pair = (kind, x, y, z, mode, o = {}) => [1, -1].map((s) => Object.freeze({
  kind, x: s * x, y, z, mode, bay: o.bay ? (o.bay === 'ramp' ? 'ramp' : o.bay + (s > 0 ? 'R' : 'L')) : null,
  push: Object.freeze([s * (o.push?.[0] ?? 0), o.push?.[1] ?? -1]), reach: o.reach ?? (mode === 'drop' ? 1.45 : mode === 'swing' ? 0.72 : 0),
}));
const LRM = 0.089, SRM = 0.0635;                                 // 彈體半徑
/** 翼下掛架：top 為翼面底部的 y，h 為掛架高度 */
const pylon = (kind, x, top, z, h = 0.28) => ({ at: pair(kind, x, top - h - (kind === 'lrm' ? LRM : SRM), z, 'rail'), rack: [x, top - h, z + 0.1, 0.1, h + 0.05, kind === 'lrm' ? 2.3 : 2.0] });

const F16 = [pylon('srm', 3.03, 0.01, 0.4), pylon('lrm', 3.97, 0.0, 0.9)];
const F15 = [pylon('srm', 2.46, 0.26, 1.1, 0.26), pylon('srm', 3.39, 0.26, 1.4, 0.26)];
const F35 = pylon('srm', 4.35, 0.01, 1.1, 0.3);
const RAFALE = pylon('lrm', 4.2, 0.07, 3.2), TYPHOON = pylon('srm', 4.4, -0.13, 3.3);
const GRIPEN = [pylon('lrm', 2.3, 0.01, 1.7), pylon('lrm', 3.4, 0.02, 2.6)];

const inside = (kind, xs, y, z, bay = 'MAIN', o = {}) => xs.flatMap((x) => pair(kind, x, y, z, 'drop', { bay, ...o }));
const bomber = (xs, y, zs) => zs.flatMap((z) => inside('bomb', xs, y, z, 'ramp', { reach: 2.6 }));

const NAMES = Object.freeze({ lrm: 'AIM-120', srm: 'AIM-9X', bomb: '炸彈' }), MICA = Object.freeze({ lrm: 'MICA EM', srm: 'MICA IR' });

export const WEAPON_LAYOUTS = Object.freeze({
  'f-22': {
    stations: [
      ...pair('srm', 1.42, -0.44, -1.3, 'swing', { bay: 'SIDE', push: [0.737, -0.676] }),
      ...inside('lrm', [0.22, 0.8], -0.67, -1.25), ...inside('lrm', [0.51], -0.61, -1.33),
    ], bays: ['MAIN', 'SIDE'],
  },
  'f-35a': { stations: [...F35.at, ...inside('lrm', [0.47, 0.91], -0.78, -1.32)], racks: [F35.rack], bays: ['MAIN'] },
  'f-16c': { stations: [...F16[0].at, ...F16[1].at, ...pair('lrm', 4.87, 0.0, 0.7, 'rail')], racks: F16.map((p) => p.rack) },
  'f-15ex': {
    stations: [...F15[0].at, ...F15[1].at,
      ...[2.1, -2.2].flatMap((z) => pair('lrm', 1.98, 0.02, z, 'drop', { push: [0.35, -0.94] })), ...[2.1, -2.2].flatMap((z) => pair('lrm', 1.63, -0.74, z, 'drop', { push: [0.35, -0.94] }))],
    racks: F15.map((p) => p.rack),
  },
  'fa-18e': {
    // 進氣道兩側各一，外加四具翼下雙聯掛架
    stations: [...pair('srm', 6.72, 0.03, 1.2, 'rail'), ...pair('lrm', 1.75, -0.94, -0.6, 'drop', { push: [0.45, -0.89] }), ...[2.0, 2.48, 3.18, 3.66].flatMap((x) => pair('lrm', x, -0.42, 0.9, 'rail'))],
    racks: [2.24, 3.42].flatMap((x) => [[x, -0.23, 1.0, 0.1, 0.33, 2.2], [x, -0.33, 0.9, 0.56, 0.1, 2.3]]),
  },
  rafale: { names: MICA, stations: [...pair('srm', 5.52, 0.1, 3.3, 'rail'), ...RAFALE.at, ...pair('lrm', 0.98, -0.66, 3.0, 'drop', { push: [0.35, -0.94] })], racks: [RAFALE.rack] },
  typhoon: { stations: [...TYPHOON.at, ...pair('lrm', 0.8, -0.88, 3.5, 'drop'), ...pair('lrm', 0.8, -1.25, -1.4, 'drop')], racks: [TYPHOON.rack] },
  'gripen-e': { stations: [...pair('srm', 4.4, 0.05, 3.1, 'rail'), ...GRIPEN[0].at, ...GRIPEN[1].at], racks: GRIPEN.map((p) => p.rack) },
  'fa-37': { stations: [...inside('srm', [0.81], -0.42, -2.95), ...inside('lrm', [0.22, 0.52], -0.43, -2.95)], bays: ['MAIN'] },
  darkstar: { stations: [...inside('srm', [0.81], -0.38, -6.0), ...inside('lrm', [0.22, 0.52], -0.38, -6.0)], bays: ['MAIN'] },
  'b-1b': { stations: bomber([0.4, 0.85], -0.15, [-5.3, -9.9]), bays: ['ramp'] },
  'b-2': { stations: bomber([0.45, 0.95, 1.45, 1.95], -0.85, [-0.5]), bays: ['ramp'] },
  'b-52h': { stations: bomber([0.35, 0.85], -1.2, [2.0, -2.7]), bays: ['ramp'] },
});
export const weaponName = (id, kind) => (WEAPON_LAYOUTS[id]?.names ?? NAMES)[kind];
/** 戰機的武器艙；大型軍機的機腹艙門屬於 devices.ramp */
export const hasWeaponBay = (id) => !!WEAPON_LAYOUTS[id]?.bays?.some((b) => b !== 'ramp');
/** 轟炸機：玩對地轟炸，沒有機砲與飛彈 */
export const isBomber = (id) => !!WEAPON_LAYOUTS[id]?.stations.some((s) => s.kind === 'bomb');
