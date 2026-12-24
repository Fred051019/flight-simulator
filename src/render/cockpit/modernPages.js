/**
 * modernPages.js — F-16C、F/A-18E、F-15EX、F-35A 與 A350 的顯示器頁面
 *
 * 介面與 instruments.js 相同：(c, w, h, t, s)。只含飛行、導航、引擎與系統資料。
 */
import { C, FT, KT, RAD, TAU, clamp, egt, efb, fighterEngine, flightControls, horizon, line, nav, nozzle, page, pfd, systems, tape, tx } from './instruments.js';

const hdg = (t) => String(Math.round(t.heading) % 360).padStart(3, '0');

/** 在子區域內畫另一頁 */
function sub(c, x, y, w, h, f, t, s) { c.save(); c.translate(x, y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); f(c, w, h, t, s); c.restore(); }

/* ───────── 指針式儀表（F-16、F/A-18 的備用與引擎儀表） ───────── */

function face(c, x, y, r) {
  c.fillStyle = '#050708'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#59646a'; c.lineWidth = r * 0.07; c.stroke();
}
/** o: { label, min, max, marks:[值], fmt, a0, a1, red } 角度以 12 點鐘為 0°、順時針為正 */
export function gauge(c, x, y, r, value, o) {
  const a0 = (o.a0 ?? -140) * RAD, a1 = (o.a1 ?? 140) * RAD, at = (v) => a0 + (clamp(v, o.min, o.max) - o.min) / (o.max - o.min) * (a1 - a0), P = (a, q) => [x + Math.sin(a) * r * q, y - Math.cos(a) * r * q];
  face(c, x, y, r);
  if (o.red != null) { c.strokeStyle = C.red; c.lineWidth = r * 0.07; c.beginPath(); c.arc(x, y, r * 0.86, at(o.red) - Math.PI / 2, a1 - Math.PI / 2); c.stroke(); }
  const fine = (o.marks.length - 1) * (o.sub ?? 2);
  for (let i = 0; i <= fine; i++) { const a = a0 + (a1 - a0) * i / fine; line(c, [...P(a, 0.9), ...P(a, i % (o.sub ?? 2) ? 0.82 : 0.76)], C.ink, Math.max(1, r * 0.03)); }
  for (const m of o.marks) tx(c, o.fmt ? o.fmt(m) : m, ...P(at(m), 0.58), r * 0.24, C.ink, 'center');
  tx(c, o.label, x, y + r * 0.42, r * 0.17, C.dim, 'center');
  line(c, [...P(at(value) + Math.PI, 0.16), ...P(at(value), 0.8)], '#fff', r * 0.07);
  c.fillStyle = '#20272b'; c.beginPath(); c.arc(x, y, r * 0.1, 0, TAU); c.fill();
}
function altimeter(c, x, y, r, t) {
  const ft = t.altitude * FT; face(c, x, y, r);
  for (let i = 0; i < 10; i++) { const a = i * 36 * RAD; line(c, [x + Math.sin(a) * r * 0.9, y - Math.cos(a) * r * 0.9, x + Math.sin(a) * r * 0.76, y - Math.cos(a) * r * 0.76], C.ink, r * 0.035); tx(c, i, x + Math.sin(a) * r * 0.6, y - Math.cos(a) * r * 0.6, r * 0.22, C.ink, 'center'); }
  c.fillStyle = '#12181b'; c.fillRect(x - r * 0.44, y - r * 0.17, r * 0.88, r * 0.34); tx(c, String(Math.max(0, Math.round(ft / 20) * 20)), x + r * 0.4, y + r * 0.01, r * 0.28, C.ink, 'right');
  const a = (ft % 1000) / 1000 * TAU; line(c, [x + Math.sin(a) * r * 0.3, y - Math.cos(a) * r * 0.3, x + Math.sin(a) * r * 0.86, y - Math.cos(a) * r * 0.86], '#fff', r * 0.07);
  tx(c, 'ALT', x, y + r * 0.42, r * 0.16, C.dim, 'center');
}
/** 姿態球 */
function adi(c, x, y, r, t) {
  c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip(); horizon(c, x - r, y - r, r * 2, r * 2, t, r / 34); c.restore();
  c.strokeStyle = '#59646a'; c.lineWidth = r * 0.07; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
  line(c, [x - r * 0.62, y, x - r * 0.24, y, x + r * 0.62, y, x + r * 0.24, y, x, y - 2, x, y + 2], C.amber, r * 0.07);
}
/** 水平狀態指示器：羅盤盤面隨航向旋轉，指針指向基地 */
function hsi(c, x, y, r, t, s) {
  face(c, x, y, r);
  for (let d = 0; d < 360; d += 10) {
    const a = (d - t.heading) * RAD, q = d % 30 ? 0.86 : 0.8; line(c, [x + Math.sin(a) * r * 0.92, y - Math.cos(a) * r * 0.92, x + Math.sin(a) * r * q, y - Math.cos(a) * r * q], C.ink, 1.5);
    if (d % 30 === 0) { c.save(); c.translate(x + Math.sin(a) * r * 0.67, y - Math.cos(a) * r * 0.67); c.rotate(a); tx(c, d % 90 ? d / 10 : 'NESW'[d / 90], 0, 0, r * 0.17, C.ink, 'center'); c.restore(); }
  }
  const b = Math.atan2(-s.x, s.z) - t.heading * RAD; line(c, [x + Math.sin(b) * r * 0.5, y - Math.cos(b) * r * 0.5, x - Math.sin(b) * r * 0.5, y + Math.cos(b) * r * 0.5], C.amber, r * 0.05);
  c.fillStyle = C.amber; c.beginPath(); c.arc(x + Math.sin(b) * r * 0.5, y - Math.cos(b) * r * 0.5, r * 0.06, 0, TAU); c.fill();
  c.fillStyle = C.ink; c.beginPath(); c.moveTo(x, y - r * 0.12); c.lineTo(x - r * 0.08, y + r * 0.1); c.lineTo(x + r * 0.08, y + r * 0.1); c.fill();
  tx(c, `${(Math.hypot(s.x, s.z) / 1852).toFixed(0)} NM`, x, y + r * 0.3, r * 0.15, C.green, 'center');
}

/* ───────── F-16C ───────── */

/** 中央台：空速、高度、姿態球、升降率、水平狀態指示器、燃油 */
export function vipPedestal(c, w, h, t, s) {
  c.fillStyle = '#23282b'; c.fillRect(0, 0, w, h);
  const r = w * 0.215, vs = t.verticalSpeed * FT * 60 / 1000;
  gauge(c, w * 0.24, h * 0.18, r, t.eas * KT, { label: 'KIAS', min: 80, max: 850, marks: [80, 200, 400, 600, 850], red: 800, sub: 4 });
  altimeter(c, w * 0.76, h * 0.18, r, t);
  adi(c, w * 0.5, h * 0.52, w * 0.25, t);
  // 攻角與升降率直帶
  for (const [x, v, max, k, col] of [[w * 0.11, t.alpha, 30, 'AOA', t.alpha > 20 ? C.red : C.green], [w * 0.89, vs, 6, 'VVI', C.ink]]) {
    c.fillStyle = '#050708'; c.fillRect(x - w * 0.055, h * 0.38, w * 0.11, h * 0.26); const y = h * 0.51 - clamp(v / max, -1, 1) * h * 0.115;
    for (let i = -2; i <= 2; i++) line(c, [x - w * 0.05, h * 0.51 - i * h * 0.055, x - w * 0.02, h * 0.51 - i * h * 0.055], C.dim, 1.5);
    c.fillStyle = col; c.fillRect(x - w * 0.045, y - 2.5, w * 0.09, 5); tx(c, k, x, h * 0.665, h * 0.026, C.dim, 'center');
  }
  hsi(c, w * 0.42, h * 0.84, w * 0.235, t, s);
  gauge(c, w * 0.83, h * 0.85, w * 0.145, t.fuel * 2.2046 / 1000, { label: 'FUEL', min: 0, max: 8, marks: [0, 2, 4, 6, 8], a0: -120, a1: 120 });
}
/** 右前方直列引擎儀表：滑油、噴口、轉速、渦輪溫度 */
export function engineStack(c, w, h, t) {
  c.fillStyle = '#23282b'; c.fillRect(0, 0, w, h);
  const r = Math.min(w * 0.44, h * 0.115);
  gauge(c, w / 2, h * 0.125, r, 20 + 45 * t.rpm, { label: 'OIL', min: 0, max: 100, marks: [0, 50, 100] });
  gauge(c, w / 2, h * 0.375, r, nozzle(t) * 100, { label: 'NOZ POS', min: 0, max: 100, marks: [0, 50, 100] });
  gauge(c, w / 2, h * 0.625, r, t.rpm * 100, { label: 'RPM %', min: 0, max: 110, marks: [0, 50, 100], red: 104, sub: 5 });
  gauge(c, w / 2, h * 0.875, r, egt(t) / 100, { label: 'FTIT', min: 2, max: 12, marks: [2, 6, 10], red: 10.8 });
}
/** 資料輸入顯示器（琥珀綠五行字） */
export function ded(c, w, h, t, s) {
  c.fillStyle = '#060a06'; c.fillRect(0, 0, w, h);
  const G = '#9dff70', brg = ((Math.atan2(-s.x, s.z) / RAD) + 360) % 360;
  [`UHF 251.00   STPT 1`, `HDG ${hdg(t)}  BRG ${String(Math.round(brg)).padStart(3, '0')}`, `DST ${(Math.hypot(s.x, s.z) / 1852).toFixed(1).padStart(5)} NM`, `WIND 000/00`, `M ${t.mach.toFixed(2)}  ${s.input.gearDown ? 'GEAR DN' : 'T 121X'}`].forEach((v, i) => tx(c, v, w * 0.05, h * (0.13 + i * 0.185), h * 0.15, G));
}

/* ───────── F/A-18E ───────── */

/** 前上方觸控顯示器：飛航模式與數字鍵 */
export function ufcd(c, w, h, t) {
  page(c, w, h);
  tx(c, `${hdg(t)}`, w * 0.05, h * 0.1, h * 0.12, C.green); tx(c, `${Math.round(t.eas * KT)}`, w * 0.95, h * 0.1, h * 0.12, C.green, 'right');
  const keys = ['1', '2', '3', 'A/P', '4', '5', '6', 'TCN', '7', '8', '9', 'ILS', 'CLR', '0', 'ENT', 'D/L'];
  keys.forEach((k, i) => { const x = w * (0.04 + (i % 4) * 0.235), y = h * (0.22 + Math.floor(i / 4) * 0.19); c.strokeStyle = C.green; c.lineWidth = 1.5; c.strokeRect(x, y, w * 0.21, h * 0.16); tx(c, k, x + w * 0.105, y + h * 0.085, h * 0.075, C.green, 'center'); });
}
/** 引擎與燃油顯示器 */
export function efd(c, w, h, t, s) {
  page(c, w, h);
  const rows = [['RPM', Math.round(t.rpm * 100)], ['TEMP', egt(t)], ['FF', Math.round(t.fuelFlow * 3600 * 2.2046 / 100 / s.config.propulsion.count) * 100], ['NOZ', Math.round(nozzle(t) * 100)], ['OIL', Math.round(20 + 45 * t.rpm)]];
  rows.forEach(([k, v], i) => { const y = h * (0.13 + i * 0.155); tx(c, v, w * 0.35, y, h * 0.1, C.green, 'right'); tx(c, k, w / 2, y, h * 0.062, C.dim, 'center'); tx(c, v, w * 0.96, y, h * 0.1, C.green, 'right'); });
  line(c, [0, h * 0.83, w, h * 0.83], C.line, 1.5); tx(c, 'FUEL LB', w * 0.06, h * 0.92, h * 0.085, C.dim); tx(c, Math.round(t.fuel * 2.2046 / 10) * 10, w * 0.94, h * 0.92, h * 0.12, C.green, 'right');
}
/** 右下備用儀表：姿態、空速、高度、升降率 */
export function standbyCluster(c, w, h, t) {
  c.fillStyle = '#23282b'; c.fillRect(0, 0, w, h);
  const r = Math.min(w, h) * 0.22;
  adi(c, w * 0.27, h * 0.27, r, t); altimeter(c, w * 0.73, h * 0.73, r, t);
  gauge(c, w * 0.73, h * 0.27, r, t.eas * KT, { label: 'KTS', min: 50, max: 850, marks: [50, 250, 450, 650, 850], sub: 2 });
  gauge(c, w * 0.27, h * 0.73, r, t.verticalSpeed * FT * 60 / 1000, { label: 'VSI', min: -6, max: 6, marks: [-6, -3, 0, 3, 6], a0: -250, a1: 70 });
}

/* ───────── F-15EX：單片 10×19 吋大型顯示器 ───────── */

export function largeArea(c, w, h, t, s) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const b = h * 0.09, H = h - b;
  const cells = ['MENU', `HDG ${hdg(t)}`, `${Math.round(t.eas * KT)} KCAS`, `M ${t.mach.toFixed(2)}`, `${Math.round(t.altitude * FT / 10) * 10} FT`, `FUEL ${Math.round(t.fuel * 2.2046 / 100) * 100}`, s.input.gearDown ? 'GEAR DN' : 'GEAR UP'];
  cells.forEach((v, i) => { const x = (w / cells.length) * i; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(x + 2, 2, w / cells.length - 4, b - 4); tx(c, v, x + w / cells.length / 2, b * 0.52, b * 0.36, C.cyan, 'center'); });
  sub(c, 0, b, w * 0.32, H, pfd, t, s);
  sub(c, w * 0.325, b, w * 0.36, H, (...a) => nav(...a, 30000), t, s);
  sub(c, w * 0.69, b, w * 0.31, H * 0.53, fighterEngine, t, s);
  sub(c, w * 0.69, b + H * 0.54, w * 0.31, H * 0.46, flightControls, t, s);
  line(c, [w * 0.3225, b, w * 0.3225, h, w * 0.6875, b, w * 0.6875, h, w * 0.6875, b + H * 0.535, w, b + H * 0.535], C.line, 3);
}
/** 備用飛行顯示器 */
export function standbyDisplay(c, w, h, t) {
  horizon(c, 0, 0, w, h, t, h / 46);
  c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(0, 0, w * 0.26, h); c.fillRect(w * 0.7, 0, w * 0.3, h);
  tx(c, Math.round(t.eas * KT), w * 0.24, h / 2, h * 0.12, C.ink, 'right'); tx(c, Math.round(t.altitude * FT / 10) * 10, w * 0.98, h / 2, h * 0.1, C.ink, 'right');
  tx(c, `M${t.mach.toFixed(2)}`, w * 0.02, h * 0.1, h * 0.08, C.ink); tx(c, hdg(t), w * 0.48, h * 0.92, h * 0.1, C.ink, 'center');
  line(c, [w * 0.33, h / 2, w * 0.42, h / 2, w * 0.54, h / 2, w * 0.63, h / 2], C.amber, 3);
}
/** 引擎、燃油、液壓 */
export function engineFuelHyd(c, w, h, t, s) { efd(c, w, h * 0.8, t, s); c.fillStyle = C.bg; c.fillRect(0, h * 0.8, w, h * 0.2); [['PC1', 3000], ['UTL', 3000], ['PC2', 3000]].forEach(([k, v], i) => { tx(c, k, w * (0.18 + i * 0.32), h * 0.85, h * 0.06, C.dim, 'center'); tx(c, v, w * (0.18 + i * 0.32), h * 0.94, h * 0.07, C.green, 'center'); }); }

/* ───────── F-35A：20×8 吋全景顯示器 ───────── */

export function panoramic(c, w, h, t, s) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const top = h * 0.1, H = h - top, q = w / 4;
  // 頂端功能列
  const f = clamp(t.fuel / s.config.mass.maxFuel, 0, 1), lit = (on, a, b) => (on ? [a, C.amber] : [b, C.green]);
  const cells = [['ENG', `${Math.round(t.rpm * 100)}%`, t.afterburner > 0.05 ? C.amber : C.green], ['FUEL', `${Math.round(f * 100)}%`, f < 0.12 ? C.red : C.green], ['GEAR', ...lit(t.gear > 0.01, 'DN', 'UP')], ['FCS', ...lit(t.fcsMode !== 'NORMAL', t.fcsMode.slice(0, 5), 'OK')], ['ICAWS', ...lit(t.warnings.stall || t.warnings.overG || t.warnings.overspeed, 'WARN', '0')], ['NAV', hdg(t), C.green], ['TIME', new Date(s.time * 1000).toISOString().slice(11, 19), C.ink]];
  cells.forEach(([k, v, col], i) => { const x = (w / cells.length) * i, cw = w / cells.length; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(x + 2, 2, cw - 4, top - 4); tx(c, k, x + cw * 0.08, top * 0.52, top * 0.34, C.dim); tx(c, v, x + cw * 0.93, top * 0.52, top * 0.42, col, 'right'); });
  // 四個入口：大圖在上，兩側入口下方附小視窗
  sub(c, 0, top, q, H * 0.64, fighterEngine, t, s);
  sub(c, 0, top + H * 0.65, q / 2, H * 0.35, systems, t, s); sub(c, q / 2, top + H * 0.65, q / 2, H * 0.35, efd, t, s);
  sub(c, q, top, q, H, pfd, t, s);
  sub(c, q * 2, top, q * 1.15, H, (...a) => nav(...a, 36000), t, s);
  sub(c, q * 3.15, top, q * 0.85, H * 0.64, flightControls, t, s);
  sub(c, q * 3.15, top + H * 0.65, q * 0.85, H * 0.35, (...a) => nav(...a, 9000), t, s);
  line(c, [q, top, q, h, q * 2, top, q * 2, h, q * 3.15, top, q * 3.15, h, 0, top + H * 0.645, q, top + H * 0.645, q * 3.15, top + H * 0.645, w, top + H * 0.645], C.line, 3);
}

/* ───────── A350 ───────── */

/** 空中巴士式主飛行顯示器：圓角姿態球、黃框機身符號、底部航向帶 */
function busPfd(c, w, h, t) {
  page(c, w, h);
  const x = w * 0.22, y = h * 0.16, W = w * 0.5, H = h * 0.62, k = H / 44, cx = x + W / 2, cy = y + H / 2;
  // 飛航模式告示列
  const fma = [t.onGround ? 'GROUND' : t.rpm > 0.93 ? 'THR CLB' : 'SPEED', t.verticalSpeed > 1 ? 'CLB' : t.verticalSpeed < -1 ? 'DES' : 'ALT', 'HDG', '', t.fcsMode === 'NORMAL' ? 'NORMAL LAW' : t.fcsMode === 'DIRECT' ? 'DIRECT LAW' : 'LIM OFF'];
  fma.forEach((v, i) => { tx(c, v, w * (0.1 + i * 0.2), h * 0.05, h * 0.034, i === 4 && t.fcsMode !== 'NORMAL' ? C.amber : C.green, 'center'); if (i) line(c, [w * i * 0.2, h * 0.015, w * i * 0.2, h * 0.1], C.line, 1.5); });
  c.save(); c.beginPath(); c.roundRect(x, y, W, H, W * 0.22); c.clip(); horizon(c, x, y, W, H, t, k); c.restore();
  c.save(); c.translate(cx, cy); const R = H * 0.44;
  for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const s = Math.sin(a * RAD), q = Math.cos(a * RAD); line(c, [s * R, -q * R, s * R * 1.07, -q * R * 1.07], C.ink, 1.5); }
  c.rotate(-t.roll * RAD); c.strokeStyle = C.amber; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -R); c.lineTo(-R * 0.05, -R * 0.9); c.lineTo(R * 0.05, -R * 0.9); c.closePath(); c.stroke(); c.restore();
  c.fillStyle = '#000'; c.strokeStyle = C.amber; c.lineWidth = 2.5;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx + s * W * 0.16, cy - 4); c.lineTo(cx + s * W * 0.36, cy - 4); c.lineTo(cx + s * W * 0.36, cy + 4); c.lineTo(cx + s * W * 0.19, cy + 4); c.lineTo(cx + s * W * 0.19, cy + 13); c.lineTo(cx + s * W * 0.16, cy + 13); c.closePath(); c.fill(); c.stroke(); }
  c.fillRect(cx - 4, cy - 4, 8, 8); c.strokeRect(cx - 4, cy - 4, 8, 8);
  tape(c, w * 0.02, y, w * 0.17, H, t.eas * KT, 10, H / 11, false);
  tape(c, w * 0.75, y, w * 0.17, H, t.altitude * FT, 100, H / 8, true, (v) => Math.round(v));
  // 升降率指針
  const vs = clamp(t.verticalSpeed * FT * 60 / 2000, -1, 1); c.fillStyle = '#1a2227'; c.fillRect(w * 0.93, y + H * 0.1, w * 0.05, H * 0.8); line(c, [w * 0.98, cy, w * 0.935, cy - vs * H * 0.36], Math.abs(t.verticalSpeed) > 25 ? C.amber : C.green, 3);
  tx(c, `${t.mach >= 0.5 ? t.mach.toFixed(3).slice(1) : ''}`, w * 0.04, h * 0.84, h * 0.05, C.green);
  if (t.agl < 760) tx(c, Math.max(0, Math.round(t.agl * FT / 5) * 5), cx, y + H * 0.92, h * 0.05, t.agl < 120 ? C.amber : C.green, 'center');
  // 航向帶
  c.save(); c.beginPath(); c.rect(x, h * 0.84, W, h * 0.1); c.clip(); c.fillStyle = '#1a2227'; c.fillRect(x, h * 0.84, W, h * 0.1);
  for (let d = Math.ceil((t.heading - 30) / 5) * 5; d < t.heading + 30; d += 5) { const X = cx + (d - t.heading) * W / 50; line(c, [X, h * 0.84, X, h * (d % 10 ? 0.855 : 0.87)], C.ink, 1.5); if (d % 10 === 0) tx(c, (((d % 360) + 360) % 360) / 10, X, h * 0.905, h * 0.036, C.ink, 'center'); }
  c.restore(); line(c, [cx, h * 0.815, cx, h * 0.865], C.amber, 4);
}
/** 正副駕駛主螢幕：左為 PFD、右為 ND（副駕側相反） */
export const busPilot = (flip) => (c, w, h, t, s) => {
  const a = w * 0.52, nd = (...q) => nav(...q, 48000);
  if (flip) { sub(c, 0, 0, w - a, h, nd, t, s); sub(c, w - a, 0, a, h, busPfd, t, s); } else { sub(c, 0, 0, a, h, busPfd, t, s); sub(c, a, 0, w - a, h, nd, t, s); }
  const x = flip ? w - a : a; line(c, [x, 0, x, h], C.line, 3);
};
/** 引擎與警告顯示：推力與 N1、排氣溫度、襟翼位置、備忘 */
export function ecam(c, w, h, t, s) {
  page(c, w, h);
  const arc = (x, y, r, v, max, label, text, first) => {
    const a0 = -120 * RAD, a1 = 90 * RAD, a = a0 + clamp(v / max, 0, 1) * (a1 - a0), P = (q, k) => [x + Math.sin(q) * r * k, y - Math.cos(q) * r * k];
    c.strokeStyle = C.ink; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2); c.stroke(); c.strokeStyle = C.red; c.beginPath(); c.arc(x, y, r, a1 - 0.22 - Math.PI / 2, a1 - Math.PI / 2); c.stroke();
    line(c, [...P(a, 0.25), ...P(a, 1.06)], C.green, 4); c.strokeStyle = C.line; c.strokeRect(x + r * 0.05, y + r * 0.12, r * 0.95, r * 0.42); tx(c, text, x + r * 0.95, y + r * 0.34, r * 0.34, C.green, 'right');
    if (first) tx(c, label, w * 0.34, y + r * 0.1, h * 0.045, C.ink, 'center');
  };
  const r = h * 0.12;
  [0.17, 0.51].forEach((f, i) => { arc(w * f, h * 0.19, r, t.rpm, 1.08, 'THR %', (t.rpm * 100).toFixed(1), !i); arc(w * f, h * 0.48, r, egt(t), 950, 'EGT °C', egt(t), !i); tx(c, Math.round(t.fuelFlow * 3600 / 2 / 20) * 20, w * f, h * 0.70, h * 0.05, C.green, 'center'); });
  tx(c, 'FF KG/H', w * 0.34, h * 0.70, h * 0.034, C.ink, 'center');
  line(c, [w * 0.68, h * 0.05, w * 0.68, h * 0.95, w * 0.03, h * 0.76, w * 0.66, h * 0.76], C.line, 2);
  // 縫翼與襟翼
  const X = w * 0.82, Y = h * 0.2; tx(c, 'S', w * 0.72, Y - h * 0.08, h * 0.045, C.ink); tx(c, 'F', w * 0.96, Y - h * 0.08, h * 0.045, C.ink, 'center');
  line(c, [X - w * 0.03, Y, X + w * 0.03, Y, X - w * 0.03, Y, X - w * 0.03 - w * 0.05 * t.flaps, Y + h * 0.05 * t.flaps, X + w * 0.03, Y, X + w * 0.03 + w * 0.09 * t.flaps, Y + h * 0.09 * t.flaps], C.green, 5); tx(c, ['0', '1', '2', '3', 'FULL'][Math.round(t.flaps * 4)], X, Y + h * 0.13, h * 0.06, C.green, 'center');
  tx(c, 'FOB', w * 0.72, h * 0.47, h * 0.045, C.ink); tx(c, `${Math.round(t.fuel / 100) * 100}`, w * 0.97, h * 0.47, h * 0.06, C.green, 'right'); tx(c, 'GW', w * 0.72, h * 0.57, h * 0.045, C.ink); tx(c, `${Math.round(t.mass / 100) * 100}`, w * 0.97, h * 0.57, h * 0.06, C.green, 'right'); tx(c, 'KG', w * 0.97, h * 0.64, h * 0.036, C.cyan, 'right');
  const g = t.gear > 0.99 ? ['LDG GEAR DN', C.green] : t.gear < 0.01 ? ['', C.green] : ['GEAR MOVING', C.amber];
  const memo = [g, [t.airbrake > 0.05 ? 'SPEED BRK' : '', C.amber], [t.warnings.stall ? 'STALL' : t.warnings.overspeed ? 'OVERSPEED' : 'ALL ENG NORMAL', t.warnings.stall || t.warnings.overspeed ? C.red : C.green]].filter((v) => v[0]);
  memo.forEach(([v, col], i) => tx(c, v, w * 0.04, h * (0.82 + i * 0.065), h * 0.05, col));
}
/** 下中央：系統頁與多功能頁 */
export function busSystem(c, w, h, t, s) {
  sub(c, 0, 0, w * 0.48, h, systems, t, s); sub(c, w * 0.5, 0, w * 0.5, h, (q, W, H) => {
    page(q, W, H, 'ACTIVE F-PLN', C.ink);
    const rows = [['BASE 36', Math.hypot(s.x, s.z)], ['CANYON', Math.hypot(s.x, s.z + 8000)], ['ALPS', Math.hypot(s.x - 24000, s.z + 12000)], ['ISLES', Math.hypot(s.x + 27000, s.z)]];
    rows.forEach(([k, d], i) => { const y = H * (0.2 + i * 0.13); tx(q, k, W * 0.06, y, H * 0.055, C.green); tx(q, `${(d / 1852).toFixed(0)} NM`, W * 0.94, y, H * 0.055, C.green, 'right'); line(q, [W * 0.05, y + H * 0.06, W * 0.95, y + H * 0.06], C.line, 1); });
    const nm = Math.hypot(s.x, s.z) / 1852, gs = Math.max(30, t.groundSpeed * KT); tx(q, `BASE  ${Math.round(nm / gs * 60)} MIN  GS ${Math.round(gs)}`, W * 0.06, H * 0.8, H * 0.05, C.cyan); tx(q, `POS N${(-s.z / 1852).toFixed(1)} E${(s.x / 1852).toFixed(1)}`, W * 0.06, H * 0.9, H * 0.05, C.dim);
  }, t, s); line(c, [w * 0.49, 0, w * 0.49, h], C.line, 3);
}
/** 外側機載資訊系統：機場圖 */
export function busInfo(c, w, h, t, s) {
  sub(c, 0, 0, w * 0.4, h, (q, W, H) => {
    q.fillStyle = '#17222a'; q.fillRect(0, 0, W, H); tx(q, 'OIS', W * 0.08, H * 0.07, H * 0.06, C.cyan);
    [['A350-1000', C.ink], ['FLT OPS LIBRARY', C.dim], ['T/O PERF', C.dim], ['LDG PERF', C.dim], ['CHARTS', C.green], [`GW ${(t.mass / 1000).toFixed(1)} T`, C.ink], [`OAT ${Math.round(t.temperature - 273.15)} C`, C.ink]].forEach(([v, col], i) => { q.strokeStyle = C.line; q.lineWidth = 1.5; q.strokeRect(W * 0.06, H * (0.14 + i * 0.12), W * 0.88, H * 0.1); tx(q, v, W * 0.12, H * (0.19 + i * 0.12), H * 0.042, col); });
  }, t, s); sub(c, w * 0.4, 0, w * 0.6, h, efb, t, s);
}
