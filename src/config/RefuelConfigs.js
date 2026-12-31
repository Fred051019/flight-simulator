/**
 * RefuelConfigs.js — 空中加油：各軍用機的受油方式，以及加油機（KC-46A）的幾何與限制
 *
 * type  boom 硬管：機背受油口，由加油機的硬管伸過來插入
 *       probe 軟管：受油管，由玩家飛進加油機拖曳的浮錨
 * at    對接點（模型空間：x 向右、y 向上、z 向後，公尺）；受油口高度由程序化外觀量得
 * base  受油管收起時的根部；fixed 為固定式，不能收起
 * rate  受油速率（kg/min）  [估]；加油機端的上限見 TANKER
 * burn  巡航油耗（kg/浬），由本模擬器的物理引擎量得，用來估算航程
 *
 * 受油方式依實際機型。暗星與 F/A-37 是電影機型：暗星比照 SR-71 用硬管，F/A-37 是艦載機，比照美國海軍用軟管。
 */
export const REFUEL = Object.freeze({
  'f-16c': { type: 'boom', at: [0, 0.76, -1.6], rate: 1100, burn: 1.9 },
  'f-15ex': { type: 'boom', at: [-1.45, 0.83, -3.4], rate: 1300, burn: 3.6 },      // 左翼根
  'f-35a': { type: 'boom', at: [0, 0.97, -3.3], rate: 1300, burn: 3.3 },
  'f-22': { type: 'boom', at: [0, 0.87, -2.4], rate: 1300, burn: 4.5 },
  darkstar: { type: 'boom', at: [0, 1.2, -5], rate: 2300, burn: 9.2 },
  'c-17': { type: 'boom', at: [0, 3.26, -18.2], rate: 3000, burn: 14 },
  'c-5m': { type: 'boom', at: [0, 4.24, -26.5], rate: 3000, burn: 19 },
  'b-1b': { type: 'boom', at: [0, 1.42, -20.6], rate: 3000, burn: 17 },             // 風擋前方的機首
  'b-2': { type: 'boom', at: [0, 2.1, -2.4], rate: 2700, burn: 10.5 },
  'b-52h': { type: 'boom', at: [0, 1.9, -15.6], rate: 3000, burn: 15.5 },
  'fa-18e': { type: 'probe', at: [0.86, 1.02, -8.2], base: [0.5, 0.45, -6.3], rate: 1100, burn: 3.4 },
  rafale: { type: 'probe', at: [0.335, 0.66, -7.35], base: [0.335, 0.62, -6.1], fixed: true, rate: 1100, burn: 2.9 },
  typhoon: { type: 'probe', at: [0.98, 0.72, -7.3], base: [0.42, 0.4, -5.4], rate: 1100, burn: 3.1 },
  'gripen-e': { type: 'probe', at: [-0.98, 0.78, -6.2], base: [-0.42, 0.4, -4.3], rate: 1000, burn: 2.1 },   // 左側
  'fa-37': { type: 'probe', at: [1.0, 0.72, -8.8], base: [0.45, 0.3, -6.6], rate: 1100, burn: 2.9 },
});
export const refuelOf = (config) => (config ? REFUEL[config.id] ?? null : null);

/**
 * KC-46A：同一架飛機有硬管，也有翼下軟管莢艙。
 * 尺寸（48.1 × 50.5 m）、硬管每分鐘 1,200 加侖、軟管 400 加侖、可供油 94,198 kg 為公開規格；
 * 硬管、軟管的長度與活動範圍為推估。座標為加油機的模型空間。
 */
export const TANKER = Object.freeze({
  name: 'KC-46A', call: 'SHELL 71', span: 48.1, length: 50.5, offload: 94198,
  boom: { pivot: [0, -1.75, 15.6], elevation: 30, length: 14.5, min: 11.6, max: 17.6, low: 20, high: 40, azimuth: 14, stow: -5, rate: 3634 },
  hose: { exit: [-16.2, -1.45, 6.6], length: 22, angle: 9.5, rate: 1211, flowFrom: 1, flowTo: 8, pull: -0.5, push: 10.5 },
});

const RAD = Math.PI / 180, FT = 0.3048, KT = 0.514444;
/** 對接位置（加油機座標）：硬管的標準長度與角度，或浮錨全長拖曳的位置 */
export const BOOM_POINT = (() => { const b = TANKER.boom, a = b.elevation * RAD; return [b.pivot[0], b.pivot[1] - Math.sin(a) * b.length, b.pivot[2] + Math.cos(a) * b.length]; })();
export const DROGUE_POINT = (() => { const h = TANKER.hose, a = h.angle * RAD; return [h.exit[0], h.exit[1] - Math.sin(a) * h.length, h.exit[2] + Math.cos(a) * h.length]; })();

/** 加油高度：接近目前高度，但限制在 18,000～27,000 英尺，重機才有足夠推力 */
export const refuelAltitude = (altitude) => Math.min(27000 * FT, Math.max(18000 * FT, altitude));
/** 加油機的等效空速（m/s）：戰機 290 節、大型機 275 節 */
export const refuelSpeed = (config) => (config.category === 'airliner' ? 275 : 290) * KT;

/** 目前油量還能飛多遠（浬），保留 8% 油箱容量 */
export const reach = (config, fuel) => { const r = refuelOf(config); return r ? Math.max(0, fuel - config.mass.maxFuel * 0.08) / r.burn : Infinity; };
/** 飛完 nm 浬約需空中加油幾次：每次在剩 30% 時加滿 */
export function refuelsNeeded(config, nm, fuel) {
  const r = refuelOf(config);
  if (!r || nm <= reach(config, fuel)) return 0;
  return Math.ceil((nm - reach(config, fuel)) / ((config.mass.maxFuel * 0.7) / r.burn));
}
