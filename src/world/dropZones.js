/**
 * dropZones.js — 試飛場的三個空投目標區（純資料）
 *
 * north、east 為世界座標（m）；heading 為建議的進場航向（度），沿線地形低於目標區上方的進場高度。
 * flat 會把山坡整成一塊平台：[平台半徑, 過渡到原地形的半徑, 平台標高]。
 * wind 為吹向 [北, 東]（m/s），以 300 m 高度為準。
 */
export const DROP_ZONES = Object.freeze({
  snow: { id: 'snow', name: '雪山營地', north: 12250, east: 25250, heading: 90, flat: [260, 1150, 1905], wind: [-2.6, 4.2] },
  river: { id: 'river', name: '河谷平原', north: -18500, east: 3250, heading: 150, wind: [1.5, 3.4] },
  desert: { id: 'desert', name: '沙漠基地', north: 2500, east: -3800, heading: 0, wind: [3.0, -3.8] },
});
export const RUN_IN = 7500;              // 空投任務的起始距離（m）
export const RUN_IN_HEIGHT = 250;        // 目標區上空的建議離地高度（m）

const LEVELED = Object.values(DROP_ZONES).filter((z) => z.flat);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 把目標區整平；h 為原地形高度，座標為場景慣例（x 東、z 南） */
export function levelDropZone(h, x, z) {
  for (const q of LEVELED) {
    const dx = x - q.east, dz = z + q.north, [r0, r1, y] = q.flat;
    if (Math.abs(dx) > r1 || Math.abs(dz) > r1) continue;
    h += (y - h) * (1 - smooth(r0, r1, Math.hypot(dx, dz)));
  }
  return h;
}
