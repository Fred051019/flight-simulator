/**
 * transportPages.js — C-17 與 C-5M 的顯示器頁面
 *
 * 介面與 instruments.js 相同：(c, w, h, t, s)。s.cargo 為貨艙狀態（見 gameplay/CargoSystem.js），沒有時顯示空艙。
 */
import { C, KT, RAD, clamp, egt, line, nav, page, pfd, tx } from './instruments.js';

const G = C.green;

/** 四具引擎：推力、排氣溫度、燃油流量，以及起落架、襟翼、總燃油 */
export function quadEngine(c, w, h, t, s) {
  page(c, w, h);
  const n = s.config.propulsion.count, X = (i) => w * (0.24 + i * 0.2);
  tx(c, 'N1 %', w * 0.03, h * 0.09, h * 0.042, C.dim); tx(c, 'EGT', w * 0.03, h * 0.5, h * 0.042, C.dim); tx(c, 'FF', w * 0.03, h * 0.585, h * 0.042, C.dim);
  for (let i = 0; i < n; i++) {
    const x = X(i), y0 = h * 0.42, H = h * 0.27, v = clamp(t.rpm / 1.1, 0, 1);
    c.strokeStyle = C.line; c.lineWidth = 2; c.strokeRect(x - w * 0.028, y0 - H, w * 0.056, H);
    c.fillStyle = t.rpm > 1.04 ? C.amber : G; c.fillRect(x - w * 0.028 + 2, y0 - H * v, w * 0.056 - 4, H * v);
    line(c, [x - w * 0.045, y0 - H * 0.93, x + w * 0.045, y0 - H * 0.93], C.red, 3);
    tx(c, (t.rpm * 100 + (i - 1.5) * 0.1).toFixed(1), x, h * 0.09, h * 0.052, G, 'center');
    tx(c, egt(t) + i * 2, x, h * 0.5, h * 0.05, G, 'center');
    tx(c, (t.fuelFlow * 3600 / n / 1000).toFixed(1), x, h * 0.585, h * 0.05, G, 'center');
  }
  line(c, [w * 0.03, h * 0.65, w * 0.97, h * 0.65], C.line, 2);
  const g = t.gear > 0.99 ? ['DOWN', G] : t.gear < 0.01 ? ['UP', C.ink] : ['TRANSIT', C.amber];
  const rows = [['GEAR', g[0], g[1]], ['FLAPS', `${Math.round(t.flaps * 100)}%`, t.flaps > 0.01 ? G : C.ink], ['FUEL', `${(t.fuel / 1000).toFixed(1)} T`, C.ink], ['GR WT', `${(t.mass / 1000).toFixed(1)} T`, C.ink]];
  rows.forEach(([k, v, col], i) => { const x = i % 2 ? w * 0.53 : w * 0.04, y = h * (0.75 + Math.floor(i / 2) * 0.14); tx(c, k, x, y, h * 0.045, C.dim); tx(c, v, x + w * 0.43, y, h * 0.06, col, 'right'); });
}

/** 貨艙頁：側視圖、棧板位置、艙門狀態、載重與重心位移 */
export function cargoPage(c, w, h, t, s) {
  page(c, w, h, 'CARGO', C.cyan);
  const spec = s.config.cargo, q = s.cargo, ramp = t.ramp ?? 0, x0 = w * 0.07, x1 = w * 0.74, floor = h * 0.5, roof = h * 0.26, L = spec.railFront - spec.sill, at = (x) => x0 + ((spec.railFront - x) / L) * (x1 - x0);
  c.strokeStyle = C.line; c.lineWidth = 3; c.beginPath(); c.moveTo(x1, floor); c.lineTo(x0, floor); c.lineTo(x0, roof); c.lineTo(x1, roof); c.lineTo(w * 0.95, h * 0.33); c.stroke();
  const a = (-24 + 32 * ramp) * RAD, R = w * 0.19; line(c, [x1, floor, x1 + Math.cos(a) * R, floor + Math.sin(a) * R], ramp > 0.99 ? C.amber : ramp > 0.01 ? C.ink : G, 5);
  for (const p of q?.pallets ?? []) { if (p.gone) continue; const x = at(p.x); c.fillStyle = p.sliding ? C.amber : '#c08a4a'; c.fillRect(x - w * 0.021, floor - h * 0.13, w * 0.042, h * 0.12); }
  const kg = t.cargoMass ?? 0;
  const rows = [['RAMP', ramp > 0.99 ? 'OPEN' : ramp < 0.01 ? 'CLOSED' : 'MOVING', ramp > 0.01 ? C.amber : G], ['LOAD', `${(kg / 1000).toFixed(1)} T`, C.ink], ['MAX', `${(spec.maxPayload / 1000).toFixed(1)} T`, C.dim], ['CG', `${(t.cgShift ?? 0) >= 0 ? 'FWD' : 'AFT'} ${Math.abs(t.cgShift ?? 0).toFixed(2)} M`, Math.abs(t.cgShift ?? 0) > 1 ? C.amber : G]];
  rows.forEach(([k, v, col], i) => { const x = i % 2 ? w * 0.53 : w * 0.05, y = h * (0.7 + Math.floor(i / 2) * 0.15); tx(c, k, x, y, h * 0.05, C.dim); tx(c, v, x + w * 0.43, y, h * 0.062, col, 'right'); });
}

/** 飛行工程師席：四具引擎與燃油箱的長條表 */
export function engineerPanel(c, w, h, t, s) {
  page(c, w, h, 'ENGINEER', C.cyan);
  const n = s.config.propulsion.count, cols = [['N1', t.rpm / 1.1], ['N2', (0.6 + 0.4 * t.rpm) / 1.1], ['EGT', egt(t) / 1000], ['OIL', 0.55 + 0.1 * t.rpm], ['FUEL', t.fuel / s.config.mass.maxFuel]];
  cols.forEach(([k, v], j) => {
    const x = w * (0.05 + j * 0.19); tx(c, k, x + w * 0.075, h * 0.92, h * 0.06, C.dim, 'center');
    for (let i = 0; i < n; i++) { const X = x + i * w * 0.04, H = h * 0.68; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(X, h * 0.16, w * 0.028, H); const q = clamp(v, 0, 1) * H; c.fillStyle = v > 0.98 && j < 3 ? C.amber : G; c.fillRect(X + 1, h * 0.16 + H - q, w * 0.028 - 2, q); }
  });
}

/** 正駕駛的導航頁：較大的比例尺 */
export const wideNav = (c, w, h, t, s) => nav(c, w, h, t, s, 48000);
export { pfd };
/** 管制顯示單元：航路與載重摘要 */
export function mcdu(c, w, h, t, s) {
  page(c, w, h);
  tx(c, 'ACT RTE 1', w / 2, h * 0.09, h * 0.08, C.ink, 'center');
  const rows = [['GS', `${Math.round(t.groundSpeed * KT)} KT`], ['HDG', String(Math.round(t.heading) % 360).padStart(3, '0')], ['PAYLOAD', `${((t.cargoMass ?? 0) / 1000).toFixed(1)} T`], ['GR WT', `${(t.mass / 1000).toFixed(1)} T`], ['FUEL', `${(t.fuel / 1000).toFixed(1)} T`]];
  rows.forEach(([k, v], i) => { const y = h * (0.25 + i * 0.15); tx(c, k, w * 0.05, y, h * 0.075, C.dim); tx(c, v, w * 0.95, y, h * 0.09, G, 'right'); });
}
