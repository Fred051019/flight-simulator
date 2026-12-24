/**
 * heavyPages.js — B-1B、B-2、B-52H 的儀表與顯示器頁面
 *
 * 介面與 instruments.js 相同：(c, w, h, t, s)。
 */
import { C, FT, KT, RAD, TAU, clamp, egt, horizon, line, page, tx } from './instruments.js';

const G = C.green;
const PLAN = { // 右半邊輪廓 [x, z]，z 向後為正
  'b-1b': { len: 45, body: [[0, -24.7], [0.9, -21.5], [1.5, -16.5], [2.6, -9.5], [4.9, -3], [5.4, 0], [5.4, 7.6], [2.1, 8], [1.7, 13.5], [0.4, 18.6], [0, 19.8]], tail: [[0.2, 13], [6.4, 16.6], [6.8, 18.8], [0.4, 18.2]] },
  'b-2': { len: 34, body: [[0, -10], [26.2, 7.9], [24.4, 11], [17.6, 6.2], [10.2, 11], [5.6, 7.8], [0, 11]] },
  'b-52h': { len: 52, body: [[0, -21], [1.4, -18.5], [1.55, -9.4], [28.2, 11.2], [28.2, 15], [1.6, -0.2], [1.4, 15], [0.5, 27.5], [0, 27.5]], tail: [[0.6, 17.5], [8.4, 25], [8.4, 26.6], [0.6, 25.6]] },
};
const WING = [[4.6, -3.2], [20.6, 1.1], [20.9, 4.2], [5.2, 2.9]], PIVOT = [4.95, -0.8];

/** 機體俯視圖：後掠角、操縱面、起落架與機腹艙門狀態 */
export function planform(c, w, h, t, s) {
  page(c, w, h, 'CONFIG', C.cyan);
  const id = s.config.id, p = PLAN[id], k = Math.min((h * 0.68) / p.len, (w * 0.46) / 28), cx = w * 0.5, cy = h * 0.42, sw = s.config.geometry.swing;
  const poly = (pts, m, fill) => { c.beginPath(); pts.forEach(([x, z], i) => { const q = [cx + m * x * k, cy + z * k]; if (i) c.lineTo(...q); else c.moveTo(...q); }); c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = G; c.lineWidth = 1.5; c.stroke(); };
  const sweep = sw ? sw.sweepFrom + (sw.sweepTo - sw.sweepFrom) * t.wing : 0;
  for (const m of [1, -1]) {
    if (sw) { const a = (sweep - sw.sweepFrom) * RAD, q = Math.cos(a), n = Math.sin(a); poly(WING.map(([x, z]) => { const X = x - PIVOT[0], Z = z - PIVOT[1]; return [PIVOT[0] + X * q - Z * n, PIVOT[1] + X * n + Z * q]; }), m, 'rgba(87,211,255,.3)'); }
    poly(p.body, m, 'rgba(75,224,138,.14)'); if (p.tail) poly(p.tail, m, 'rgba(75,224,138,.14)');
  }
  const gear = t.gear > 0.99 ? ['DOWN', G] : t.gear < 0.01 ? ['UP', C.ink] : ['TRANSIT', C.amber], bay = (t.ramp ?? 0) < 0.01 ? ['CLOSED', G] : t.ramp > 0.99 ? ['OPEN', C.amber] : ['MOVING', C.amber];
  const rows = [['GEAR', ...gear], ['BAY DR', ...bay], sw ? ['SWEEP', `${sweep.toFixed(1)}°`, C.cyan] : ['SPD BRK', t.airbrake > 0.05 ? 'OPEN' : 'IN', t.airbrake > 0.05 ? C.amber : G], ['FLAPS', `${Math.round(t.flaps * 100)}%`, C.ink]];
  rows.forEach(([a, v, col], i) => { const x = i % 2 ? w * 0.53 : w * 0.04, y = h * (0.84 + Math.floor(i / 2) * 0.095); tx(c, a, x, y, h * 0.045, C.dim); tx(c, v, x + w * 0.43, y, h * 0.055, col, 'right'); });
}

/** 四具引擎的直條表（B-1B、B-2） */
export function tapes(c, w, h, t, s) {
  page(c, w, h, 'ENGINES', C.cyan);
  const cols = [['RPM', t.rpm / 1.1, (t.rpm * 100).toFixed(0)], ['EGT', egt(t) / 1050, egt(t)], ['FF', clamp(t.fuelFlow / 24, 0, 1), (t.fuelFlow * 3.6).toFixed(0)], ['NOZ', s.config.propulsion.afterburner ? clamp(0.2 + 0.75 * t.afterburner, 0, 1) : 0.3, t.afterburner > 0.05 ? 'AUG' : 'MIL']];
  cols.forEach(([k, v, label], j) => {
    const x = w * (0.045 + j * 0.24); tx(c, k, x + w * 0.09, h * 0.15, h * 0.055, C.dim, 'center'); tx(c, label, x + w * 0.09, h * 0.94, h * 0.06, j === 3 && t.afterburner > 0.05 ? C.amber : G, 'center');
    for (let i = 0; i < 4; i++) { const X = x + i * w * 0.047, H = h * 0.66, q = clamp(v + (i - 1.5) * 0.003, 0, 1) * H; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(X, h * 0.21, w * 0.034, H); c.fillStyle = j < 2 && v > 0.97 ? C.amber : G; c.fillRect(X + 1.5, h * 0.21 + H - q, w * 0.034 - 3, q); }
  });
}

/** 指針式圓表：黑底白刻度 */
function gauge(c, x, y, r, v, o = {}) {
  const a0 = (o.from ?? -135) * RAD - Math.PI / 2, a1 = (o.to ?? 135) * RAD - Math.PI / 2, n = o.ticks ?? 10;
  c.fillStyle = '#070808'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#4b5255'; c.lineWidth = r * 0.09; c.stroke();
  c.strokeStyle = '#e9ecea'; c.lineWidth = Math.max(1, r * 0.045);
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86); c.lineTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7); c.stroke(); if (o.nums && i % (o.every ?? 1) === 0) tx(c, o.nums(i), x + Math.cos(a) * r * 0.53, y + Math.sin(a) * r * 0.53, r * 0.21, '#e9ecea', 'center'); }
  if (o.label) tx(c, o.label, x, y + r * (o.labelY ?? 0.36), r * 0.18, '#aab3b1', 'center');
  if (o.red) { const a = a0 + (a1 - a0) * o.red; c.strokeStyle = C.red; c.lineWidth = r * 0.08; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9); c.lineTo(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62); c.stroke(); }
  const hand = (q, L, W) => { const a = a0 + (a1 - a0) * q; c.strokeStyle = '#fff'; c.lineWidth = r * W; c.beginPath(); c.moveTo(x - Math.cos(a) * r * 0.16, y - Math.sin(a) * r * 0.16); c.lineTo(x + Math.cos(a) * r * L, y + Math.sin(a) * r * L); c.stroke(); };
  hand(o.wrap ? v % 1 : clamp(v, 0, 1), 0.8, 0.07); if (o.second !== undefined) hand(o.second % 1, 0.5, 0.13);
  c.fillStyle = '#2a2e30'; c.beginPath(); c.arc(x, y, r * 0.11, 0, TAU); c.fill();
}
const face = (c, w, h) => { c.fillStyle = '#3b4240'; c.fillRect(0, 0, w, h); };

/** B-52H 中央引擎儀表：八具引擎，每具五列（EPR、轉速、排氣溫度、燃油流量、滑油壓力） */
export function octoGauges(c, w, h, t) {
  face(c, w, h);
  const rows = [['EPR', 0.12 + 0.75 * t.rpm ** 2, 0.93], ['RPM', t.rpm / 1.12, 0.94], ['EGT', egt(t) / 1000, 0.9], ['F/F', clamp(t.fuelFlow / 11, 0, 1), 0], ['OIL', 0.42 + 0.14 * t.rpm, 0]];
  const cw = w / 8.7, rh = h / 5.35, r = Math.min(cw, rh) * 0.45;
  for (let i = 0; i < 8; i++) tx(c, String(i + 1), w * 0.075 + cw * (i + 0.5), rh * 0.17, rh * 0.22, '#e9ecea', 'center');
  rows.forEach(([k, v, red], j) => { tx(c, k, w * 0.036, rh * (0.86 + j), rh * 0.18, '#e9ecea', 'center'); for (let i = 0; i < 8; i++) gauge(c, w * 0.075 + cw * (i + 0.5), rh * (0.86 + j), r, v + Math.sin(i * 7.3 + j * 3.1) * 0.012, { ticks: 8, red: red || undefined }); });
}

/** B-52H 單席飛行儀表：姿態、航向、空速、高度、升降率、馬赫、攻角 */
export const steam = (mirror) => (c, w, h, t) => {
  face(c, w, h);
  const r = Math.min(w / 6.5, h / 4.3), X = (i) => w * (mirror ? 5 - 2 * i : 1 + 2 * i) / 6, Y = [h * 0.27, h * 0.75], kt = t.eas * KT, ft = t.altitude * FT;
  gauge(c, X(0), Y[0], r, kt / 500, { nums: (i) => i * 50, every: 2, label: 'KIAS', red: 0.86 });
  // 姿態儀
  c.save(); c.beginPath(); c.arc(X(1), Y[0], r, 0, TAU); c.clip(); horizon(c, X(1) - r, Y[0] - r, r * 2, r * 2, t, r / 38); c.restore();
  c.strokeStyle = '#4b5255'; c.lineWidth = r * 0.09; c.beginPath(); c.arc(X(1), Y[0], r, 0, TAU); c.stroke(); line(c, [X(1) - r * 0.6, Y[0], X(1) - r * 0.2, Y[0], X(1) + r * 0.2, Y[0], X(1) + r * 0.6, Y[0]], C.amber, r * 0.07);
  gauge(c, X(2), Y[0], r, ft / 1000, { from: 0, to: 360, wrap: true, second: ft / 10000, nums: (i) => (i < 10 ? i : ''), label: 'ALT', labelY: 0.3 });
  tx(c, String(Math.round(ft / 10) * 10), X(2), Y[0] - r * 0.28, r * 0.22, '#ffd9a0', 'center');
  gauge(c, X(0), Y[1], r, t.mach / 1, { nums: (i) => `.${i}`, every: 2, label: 'MACH', red: 0.9 });
  // 水平狀態儀
  const x = X(1), y = Y[1]; c.fillStyle = '#070808'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#4b5255'; c.lineWidth = r * 0.09; c.stroke();
  for (let a = 0; a < 360; a += 30) { const q = (a - t.heading - 90) * RAD; tx(c, a % 90 ? String(a / 10) : 'NESW'[a / 90], x + Math.cos(q) * r * 0.7, y + Math.sin(q) * r * 0.7, r * 0.22, a % 90 ? '#e9ecea' : C.amber, 'center'); }
  line(c, [x, y - r * 0.45, x, y + r * 0.45, x - r * 0.28, y, x + r * 0.28, y], '#fff', r * 0.06); c.fillStyle = C.amber; c.beginPath(); c.moveTo(x, y - r * 0.98); c.lineTo(x - r * 0.1, y - r * 1.12); c.lineTo(x + r * 0.1, y - r * 1.12); c.fill();
  gauge(c, X(2), Y[1], r, 0.5 + clamp((t.verticalSpeed * FT * 60) / 12000, -0.5, 0.5), { from: -260, to: 80, nums: (i) => Math.abs(i - 6), every: 2, ticks: 12, label: 'VVI' });
};

/** 電光觀測系統螢幕：單色畫面與飛行符號（外景以簡化地平線表示） */
export function evs(c, w, h, t) {
  c.fillStyle = '#0b100c'; c.fillRect(0, 0, w, h);
  c.save(); c.translate(w / 2, h * 0.46 + t.pitch * h * 0.02); c.rotate(-t.roll * RAD);
  const g = c.createLinearGradient(0, -h * 0.5, 0, h * 0.7); g.addColorStop(0, '#1b231d'); g.addColorStop(0.415, '#48564a'); g.addColorStop(0.42, '#7f9180'); g.addColorStop(1, '#334034'); c.fillStyle = g; c.fillRect(-w, -h * 4, w * 2, h * 8); c.fillStyle = '#1b231d'; c.fillRect(-w, -h * 4, w * 2, h * 3.5);
  c.strokeStyle = 'rgba(215,235,215,.75)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-w * 0.4, 0); c.lineTo(-w * 0.08, 0); c.moveTo(w * 0.08, 0); c.lineTo(w * 0.4, 0); c.stroke(); c.restore();
  const I = '#d8ecd8'; line(c, [w * 0.46, h * 0.46, w * 0.54, h * 0.46, w * 0.5, h * 0.42, w * 0.5, h * 0.5], I, 2);
  tx(c, `${Math.round(t.eas * KT)}`, w * 0.04, h * 0.1, h * 0.085, I); tx(c, `${Math.round((t.agl ?? t.altitude) * FT)} RA`, w * 0.96, h * 0.1, h * 0.085, I, 'right'); tx(c, String(Math.round(t.heading) % 360).padStart(3, '0'), w / 2, h * 0.1, h * 0.085, I, 'center'); tx(c, 'FLIR', w * 0.04, h * 0.92, h * 0.07, I);
}

/** B-2 引擎與飛控：四具引擎環表與左右開裂式方向舵 */
export function spiritEngine(c, w, h, t) {
  page(c, w, h, 'PROP / FCS', C.cyan);
  for (let i = 0; i < 4; i++) { const x = w * (0.15 + i * 0.235), r = w * 0.085; c.strokeStyle = C.line; c.lineWidth = r * 0.28; c.beginPath(); c.arc(x, h * 0.3, r, 0.75 * Math.PI, 2.25 * Math.PI); c.stroke(); c.strokeStyle = G; c.beginPath(); c.arc(x, h * 0.3, r, 0.75 * Math.PI, (0.75 + 1.5 * clamp(t.rpm / 1.1, 0, 1)) * Math.PI); c.stroke(); tx(c, (t.rpm * 100).toFixed(0), x, h * 0.3, h * 0.07, C.ink, 'center'); tx(c, `${egt(t)}°`, x, h * 0.46, h * 0.05, G, 'center'); }
  tx(c, 'SPLIT RUDDER', w / 2, h * 0.58, h * 0.045, C.dim, 'center');
  for (const m of [1, -1]) { const v = clamp(Math.max(0, m * t.controls.yaw) + t.airbrake, 0, 1), x = w * (0.5 + m * 0.3), y = h * 0.69, L = w * 0.13, a = 0.08 + v * 0.75; line(c, [x, y, x + m * L * Math.cos(a), y - L * Math.sin(a), x, y, x + m * L * Math.cos(a), y + L * Math.sin(a)], v > 0.05 ? C.amber : G, 4); }
  tx(c, `FUEL ${(t.fuel / 1000).toFixed(1)} T`, w * 0.05, h * 0.92, h * 0.06, C.ink); tx(c, `${(t.mass / 1000).toFixed(0)} T`, w * 0.95, h * 0.92, h * 0.06, C.dim, 'right');
}
