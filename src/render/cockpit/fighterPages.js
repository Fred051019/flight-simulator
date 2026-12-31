/**
 * fighterPages.js — 戰機專用的顯示器頁面：雷達、掛載、各機型的大螢幕版面與備用儀表
 *
 * 介面與 instruments.js 相同：(c, w, h, t, s)。雷達與掛載頁讀取遊戲中的靶機與掛點（s.range），
 * 沒有開始靶機射擊時雷達為空白掃描。畫面為遊戲用的簡化版面，不是真實系統的操作邏輯。
 */
import { C, FT, KT, OUTLINE, RAD, TAU, clamp, course, egt, fighterEngine, flightControls, horizon, line, nav, nozzle, page, pfd, steer, systems, tx } from './instruments.js';
import { efd, gauge, sub } from './modernPages.js';

const LB = 2.2046, NM = 1852;
const hdg = (t) => String(Math.round(t.heading) % 360).padStart(3, '0');
const deg3 = (v) => String(Math.round(v) % 360).padStart(3, '0');
export const map = (range) => (c, w, h, t, s) => nav(c, w, h, t, s, range);

/** 邊鍵文字：top、bottom、left、right 各對應面板上的按鍵；'[ ]' 開頭表示反白 */
export function legends(c, w, h, { top = [], bottom = [], left = [], right = [] }, color = C.ink, size = 0.045) {
  const z = h * size, put = (v, x, y, align) => { if (!v) return; const box = v[0] === '['; if (box) v = v.slice(1); c.font = `600 ${z}px monospace`; if (box) { const W = z * 0.62 * v.length + 6; c.fillStyle = color; c.fillRect(align === 'left' ? x - 3 : align === 'right' ? x - W + 3 : x - W / 2, y - z * 0.62, W, z * 1.24); } tx(c, v, x, y, z, box ? C.bg : color, align); };
  top.forEach((v, i) => put(v, w * (i + 0.5) / top.length, h * 0.035, 'center')); bottom.forEach((v, i) => put(v, w * (i + 0.5) / bottom.length, h * 0.965, 'center'));
  left.forEach((v, i) => put(v, w * 0.015, h * (i + 0.5) / left.length, 'left')); right.forEach((v, i) => put(v, w * 0.985, h * (i + 0.5) / right.length, 'right'));
}
/** 在邊鍵文字內側畫另一頁 */
export const framed = (f, L, color) => (c, w, h, t, s) => { c.fillStyle = C.bg; c.fillRect(0, 0, w, h); sub(c, w * 0.09, h * 0.08, w * 0.82, h * 0.84, f, t, s); legends(c, w, h, typeof L === 'function' ? L(t, s) : L, color); };

/** 雷達 B 型顯示：橫軸為方位 ±60°、縱軸為距離 */
export const radar = (ink = C.green, grid = 'rgba(75,224,138,.28)') => (c, w, h, t, s) => {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const T = s.range?.target, far = T ? Math.hypot(T.x - s.x, T.z - s.z) / NM : 0, scale = far > 9 ? 20 : far > 4.5 ? 10 : 5, x0 = w * 0.06, W = w * 0.88, y0 = h * 0.08, H = h * 0.84;
  c.strokeStyle = grid; c.lineWidth = 1.5; c.strokeRect(x0, y0, W, H);
  for (const f of [0.25, 0.5, 0.75]) line(c, [x0 + W * f, y0, x0 + W * f, y0 + H, x0, y0 + H * f, x0 + W, y0 + H * f], grid, 1.2);
  const sweep = x0 + W * (0.5 + 0.5 * Math.sin(s.time * 1.5)); line(c, [sweep, y0 + H * 0.97, sweep, y0 + H], ink, 3);
  // 地平線隨坡度與俯仰移動
  c.save(); c.beginPath(); c.rect(x0, y0, W, H); c.clip(); c.translate(w / 2, h / 2 + clamp(t.pitch, -30, 30) * h * 0.008); c.rotate(-t.roll * RAD); line(c, [-W * 0.34, 0, -W * 0.08, 0, W * 0.08, 0, W * 0.34, 0], C.cyan, 1.5); c.restore();
  for (const d of s.range?.drones ?? []) {
    const dx = d.x - s.x, dz = d.z - s.z, rel = ((Math.atan2(dx, -dz) / RAD - course(t)) % 360 + 540) % 360 - 180, r = Math.hypot(dx, dz) / NM;
    if (Math.abs(rel) > 60 || r > scale) continue;
    const x = x0 + W * (0.5 + rel / 120), y = y0 + H * (1 - r / scale), q = w * 0.016, on = d === T, col = on && Object.values(s.range.locks).some((v) => v >= 1) ? C.red : on ? C.amber : ink;
    c.fillStyle = c.strokeStyle = col; c.lineWidth = 2;
    if (on) { c.beginPath(); c.moveTo(x, y - q * 1.5); c.lineTo(x + q * 1.5, y); c.lineTo(x, y + q * 1.5); c.lineTo(x - q * 1.5, y); c.closePath(); c.stroke(); const a = d.heading - course(t) * RAD; line(c, [x, y, x + Math.sin(a) * q * 3.4, y - Math.cos(a) * q * 3.4], col, 2); tx(c, Math.round(d.y * FT / 1000), x, y + q * 3, h * 0.04, col, 'center'); } else c.fillRect(x - q, y - q * 0.6, q * 2, q * 1.2);
  }
  tx(c, scale, x0 + W - 4, y0 + h * 0.03, h * 0.056, ink, 'right');
  tx(c, T ? `${far.toFixed(1)} NM  ${Math.round(T.y * FT / 100) * 100} FT` : s.range ? 'RWS  NO TRACK' : 'STBY', w / 2, h * 0.04, h * 0.056, ink, 'center');
  tx(c, `${Math.round(t.eas * KT)}`, x0 + 4, h * 0.96, h * 0.056, ink); tx(c, `${Math.round(t.altitude * FT / 10) * 10}`, x0 + W - 4, h * 0.96, h * 0.056, ink, 'right');
};

/** 掛載頁：機體俯視圖、每個掛點的裝載、機砲餘彈、彈艙狀態 */
export const stores = (ink = C.green) => (c, w, h, t, s) => {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const W = s.range?.weapons, o = OUTLINE[s.config.id], len = s.config.geometry.length, k = Math.min((h * 0.6) / len, (w * 0.9) / (s.config.geometry.wingSpan ?? 13)), cx = w / 2, cy = h * 0.4;
  c.strokeStyle = 'rgba(160,180,190,.5)'; c.lineWidth = 1.5; for (const m of [1, -1]) { c.beginPath(); o.forEach(([x, z], i) => (i ? c.lineTo(cx + m * x * k, cy + z * k) : c.moveTo(cx + m * x * k, cy + z * k))); c.stroke(); }
  if (!W) { tx(c, 'STORES', cx, h * 0.86, h * 0.055, C.dim, 'center'); return; }
  const q = h * 0.013; for (const p of W.stations) { const x = cx + p.x * k, y = cy + p.z * k; c.fillStyle = p.loaded ? (p.kind === 'srm' ? C.cyan : ink) : '#000'; c.strokeStyle = p.loaded ? C.bg : C.dim; c.lineWidth = 1; c.beginPath(); c.roundRect(x - q * 0.7, y - q * 2.2, q * 1.4, q * 4.4, q * 0.6); c.fill(); c.stroke(); }
  W.kinds.forEach((m, i) => { const y = h * (0.8 + i * 0.07); tx(c, W.name(m), w * 0.06, y, h * 0.052, m === 'srm' ? C.cyan : ink); tx(c, `${W.count(m)}/${W.max(m)}`, w * 0.5, y, h * 0.056, W.count(m) ? C.ink : C.amber, 'right'); });
  tx(c, 'GUN', w * 0.6, h * 0.8, h * 0.05, C.dim); tx(c, s.range.reloading ? 'RLD' : s.range.rounds, w * 0.94, h * 0.8, h * 0.056, s.range.reloading ? C.amber : C.ink, 'right');
  if (W.hasBay) { tx(c, 'BAY', w * 0.6, h * 0.87, h * 0.05, C.dim); tx(c, W.openness > 0.02 ? 'OPEN' : 'CLSD', w * 0.94, h * 0.87, h * 0.052, W.openness > 0.02 ? C.amber : ink, 'right'); }
  tx(c, s.range.active ? 'ARM' : 'SAFE', w * 0.94, h * 0.05, h * 0.055, s.range.active ? C.red : ink, 'right');
};

/** 威脅方位儀：圓形螢幕；遊戲裡沒有敵方雷達，因此只有刻度。face 為周圍面板的顏色 */
export const azimuth = (face = '#2c3135') => (c, w, h) => {
  const x = w / 2, y = h / 2, r = w * 0.46; c.fillStyle = face; c.fillRect(0, 0, w, h); c.fillStyle = '#020503'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = '#5c666b'; c.lineWidth = w * 0.05; c.stroke();
  for (let a = 0; a < 360; a += 30) { const n = Math.sin(a * RAD), m = -Math.cos(a * RAD); line(c, [x + n * r * 0.86, y + m * r * 0.86, x + n * r * (a % 90 ? 0.78 : 0.7), y + m * r * (a % 90 ? 0.78 : 0.7)], C.green, 1.4); }
  c.strokeStyle = 'rgba(75,224,138,.45)'; c.lineWidth = 1.2; c.beginPath(); c.arc(x, y, r * 0.42, 0, TAU); c.stroke(); line(c, [x - r * 0.12, y, x + r * 0.12, y, x, y - r * 0.12, x, y + r * 0.12], C.green, 1.6);
};
/** 圓形備用姿態儀 */
export const roundAttitude = (face = '#2c3135') => (c, w, h, t) => {
  const x = w / 2, y = h / 2, r = w * 0.45; c.fillStyle = face; c.fillRect(0, 0, w, h);
  c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip(); horizon(c, x - r, y - r, r * 2, r * 2, t, r / 34); c.restore();
  c.strokeStyle = '#59646a'; c.lineWidth = r * 0.12; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); line(c, [x - r * 0.6, y, x - r * 0.22, y, x + r * 0.6, y, x + r * 0.22, y], C.amber, r * 0.09);
};
/** 單行數字窗 */
export const counter = (label, value) => (c, w, h, t, s) => { c.fillStyle = '#050607'; c.fillRect(0, 0, w, h); tx(c, value(t, s), w * 0.94, h * 0.42, h * 0.58, C.ink, 'right'); tx(c, label, w / 2, h * 0.86, h * 0.24, C.dim, 'center'); };
export const fuelFlow = counter('FUEL FLOW PPH', (t) => String(Math.round(t.fuelFlow * 3600 * LB / 100) * 100));
/** 一組圓表：list 為 [標示, 最小, 最大, 刻度, 取值]；由上往下 */
export const gauges = (list, face = '#2c3135', across = 1) => (c, w, h, t, s) => {
  c.fillStyle = face; c.fillRect(0, 0, w, h); const rows = Math.ceil(list.length / across), cw = w / across, ch = h / rows, r = Math.min(cw, ch) * 0.45;
  list.forEach(([label, min, max, marks, f, red], i) => gauge(c, cw * ((i % across) + 0.5), ch * (Math.floor(i / across) + 0.5), r, f(t, s), { label, min, max, marks, red }));
};
export const VALUE = { fuel: (t) => t.fuel * LB / 1000, cabin: (t) => Math.min(t.altitude * FT / 1000, t.altitude * FT < 23000 ? 8 : 8 + (t.altitude * FT / 1000 - 23) * 0.42), hyd: (t) => (t.warnings.flameout ? 0.4 : 3 * Math.min(1, t.rpm * 2)) };

/* ───────── F-16C ───────── */

export const viperRadar = framed(radar(), { top: ['[FCR', 'RWS', 'NORM', 'OVRD', 'CNTL'], bottom: ['SWAP', '[FCR', 'SMS', 'HSD', 'DCLT'], left: ['', 'A', '6', '4', ''], right: ['', '', '', '', ''] });
export const viperMap = framed(map(30000), { top: ['[HSD', 'DEP', 'CPL', 'NORM', 'CNTL'], bottom: ['SWAP', 'FCR', 'SMS', '[HSD', 'DCLT'], left: ['', '', '', '', ''] });

/* ───────── F/A-18E ───────── */

export const hornetStores = framed(stores(), (t, s) => ({ top: ['', '', '', '', ''], bottom: ['', '', 'MENU', '', ''], left: ['', '', '', '', ''], right: ['', s.range?.active ? 'ARM' : 'SAFE', '', '', ''] }), C.green);
export const hornetRadar = framed(radar(), { top: ['RWS', '', 'NCTR', '', 'AUTO'], bottom: ['CHAN', 'DCLTR', 'MENU', 'SET', 'RSET'], left: ['OPR', '4B', '140°', '', '2.0'], right: ['', '', '', '', ''] }, C.green);

/* ───────── F-22 ───────── */

/** 前上方右側：通訊、導航與備用飛行儀表 */
export function raptorUpFront(c, w, h, t, s) {
  page(c, w, h); const n = steer(t, s);
  sub(c, w * 0.52, 0, w * 0.48, h, (q, W, H) => { horizon(q, 0, 0, W, H, t, H / 46); line(q, [W * 0.24, H / 2, W * 0.42, H / 2, W * 0.58, H / 2, W * 0.76, H / 2], C.amber, 2.5); tx(q, hdg(t), W / 2, H * 0.9, H * 0.13, C.ink, 'center'); }, t, s);
  [['KCAS', Math.round(t.eas * KT)], ['ALT', Math.round(t.altitude * FT / 10) * 10], [n.name, `${deg3(n.bearing)}/${Math.round(n.distance / NM)}`], ['FUEL', Math.round(t.fuel * LB / 100) * 100]].forEach(([k, v], i) => { tx(c, k, w * 0.03, h * (0.14 + i * 0.24), h * 0.09, C.dim); tx(c, v, w * 0.49, h * (0.15 + i * 0.24), h * 0.13, C.green, 'right'); });
}

/* ───────── F-15EX：單片 10×19 吋大型顯示器 ───────── */

export function eagleDisplay(c, w, h, t, s) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const b = h * 0.085, H = h - b * 2, a = w * 0.265, m = w * 0.47;
  const strip = (y, list) => list.forEach(([v, col], i) => { const q = w / list.length; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(q * i + 2, y + 2, q - 4, b - 4); tx(c, v, q * (i + 0.5), y + b * 0.54, b * 0.4, col ?? C.cyan, 'center'); });
  const n = steer(t, s);
  strip(0, [['MENU'], [`UHF1 251.000`, C.ink], ['UHF2 243.000', C.ink], [`${n.name} ${deg3(n.bearing)}/${Math.round(n.distance / NM)}`, C.green], [`FUEL ${Math.round(t.fuel * LB / 100) * 100}`, C.ink], [t.fcsMode, t.fcsMode === 'NORMAL' ? C.green : C.amber], [s.range?.active ? 'ARM' : 'SAFE', s.range?.active ? C.red : C.green]]);
  strip(h - b, ['ADI', 'SIT', 'RDR', 'PACS', 'ENG', 'FCS', 'TSD', 'EW'].map((v) => [v]));
  sub(c, 0, b, a, H * 0.56, pfd, t, s); sub(c, 0, b + H * 0.57, a, H * 0.43, fighterEngine, t, s);
  sub(c, a, b, m, H, map(30000), t, s);
  sub(c, a + m, b, w - a - m, H * 0.5, radar(), t, s); sub(c, a + m, b + H * 0.51, w - a - m, H * 0.49, stores(), t, s);
  line(c, [a, b, a, h - b, a + m, b, a + m, h - b, 0, b + H * 0.565, a, b + H * 0.565, a + m, b + H * 0.505, w, b + H * 0.505], C.line, 3);
}

/* ───────── F-35A：20×8 吋全景顯示器 ───────── */

export function lightningDisplay(c, w, h, t, s) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const top = h * 0.1, H = h - top, q = w / 4, g = H * 0.655, f = clamp(t.fuel / s.config.mass.maxFuel, 0, 1), W = s.range?.weapons, bad = t.warnings.stall || t.warnings.overG || t.warnings.overspeed || t.warnings.flameout;
  // 頂端功能列：推力（100% 為軍用推力、150% 為最大後燃）、燃油、起落架、掛載、警告、通訊、導航、時間
  const thrust = Math.round(t.rpm * 100 + t.afterburner * 50), n = steer(t, s);
  const cells = [['ENG', `${thrust}%`, thrust > 100 ? C.amber : C.green, thrust / 150], ['FUEL', Math.round(t.fuel * LB / 100) * 100, f < 0.12 ? C.red : C.green, f], ['GEAR', t.gear > 0.99 ? 'DN' : t.gear > 0.01 ? '///' : 'UP', C.green], ['WPN', W ? W.kinds.reduce((v, k) => v + W.count(k), 0) : '--', C.green], ['ICAWS', bad ? 'WARN' : t.fcsMode !== 'NORMAL' ? 'FLCS' : 'OK', bad ? C.red : t.fcsMode !== 'NORMAL' ? C.amber : C.green], ['COM', '251.00', C.ink], ['NAV', `${n.name} ${Math.round(n.distance / NM)}`, C.green], ['', new Date(s.time * 1000).toISOString().slice(11, 19), C.ink]];
  cells.forEach(([k, v, col, bar], i) => { const x = (w / cells.length) * i, cw = w / cells.length; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(x + 2, 2, cw - 4, top - 4); tx(c, k, x + cw * 0.06, top * 0.46, top * 0.34, C.dim); tx(c, v, x + cw * 0.94, top * 0.46, top * 0.42, col, 'right'); if (bar !== undefined) { c.fillStyle = '#1c282e'; c.fillRect(x + 6, top * 0.78, cw - 12, top * 0.1); c.fillStyle = col; c.fillRect(x + 6, top * 0.78, (cw - 12) * clamp(bar, 0, 1), top * 0.1); } });
  // 左入口：掛載，下附引擎與系統；中央兩格合併為戰況圖；右入口：雷達，下附飛控與近距地圖
  sub(c, 0, top, q, g, stores(), t, s); sub(c, 0, top + g, q / 2, H - g, efd, t, s); sub(c, q / 2, top + g, q / 2, H - g, systems, t, s);
  sub(c, q, top, q * 2, H, map(36000), t, s);
  sub(c, q * 3, top, q, g, radar(), t, s); sub(c, q * 3, top + g, q / 2, H - g, flightControls, t, s); sub(c, q * 3.5, top + g, q / 2, H - g, map(9000), t, s);
  line(c, [q, top, q, h, q * 3, top, q * 3, h, 0, top + g, q, top + g, q * 3, top + g, w, top + g, q / 2, top + g, q / 2, h, q * 3.5, top + g, q * 3.5, h], C.line, 3);
}

/* ───────── 陣風 ───────── */

/** 中央平視顯示器：全幅戰況圖，兩側為直列符號 */
export function rafaleHeadLevel(c, w, h, t, s) {
  nav(c, w, h, t, s, 30000); const n = steer(t, s);
  tx(c, `${n.name} ${deg3(n.bearing)}°`, w * 0.03, h * 0.13, h * 0.042, C.magenta); tx(c, `${Math.round(n.distance / NM)} NM`, w * 0.03, h * 0.18, h * 0.042, C.magenta);
  tx(c, `PET ${Math.round(t.fuel)}`, w * 0.97, h * 0.13, h * 0.042, C.ink, 'right'); tx(c, s.range?.active ? 'ARMÉ' : 'SÛR', w * 0.97, h * 0.18, h * 0.042, s.range?.active ? C.red : C.green, 'right');
}
/** 右觸控螢幕：引擎與燃油 */
export function rafaleSystems(c, w, h, t, s) {
  page(c, w, h, 'MOTEURS', C.cyan);
  [0.27, 0.73].forEach((f, i) => { const x = w * f, rows = [['NH', `${(t.rpm * 100).toFixed(0)}`], ['T4', egt(t)], ['TUY', `${Math.round(nozzle(t) * 100)}%`]]; tx(c, i ? 'D' : 'G', x, h * 0.13, h * 0.06, C.dim, 'center'); c.strokeStyle = C.line; c.lineWidth = 6; c.beginPath(); c.arc(x, h * 0.33, h * 0.12, Math.PI * 0.75, Math.PI * 2.25); c.stroke(); c.strokeStyle = t.afterburner > 0.05 ? C.amber : C.green; c.beginPath(); c.arc(x, h * 0.33, h * 0.12, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * clamp(t.rpm * 0.85 + t.afterburner * 0.15, 0, 1))); c.stroke(); rows.forEach(([k, v], j) => { if (!j) tx(c, v, x, h * 0.34, h * 0.075, C.ink, 'center'); else { tx(c, k, x - w * 0.16, h * (0.46 + j * 0.075), h * 0.042, C.dim); tx(c, v, x + w * 0.17, h * (0.46 + j * 0.075), h * 0.05, C.ink, 'right'); } }); });
  line(c, [w * 0.05, h * 0.68, w * 0.95, h * 0.68], C.line, 1.5); const f = clamp(t.fuel / s.config.mass.maxFuel, 0, 1); tx(c, 'PÉTROLE', w * 0.06, h * 0.75, h * 0.05, C.dim); tx(c, `${Math.round(t.fuel)} KG`, w * 0.94, h * 0.75, h * 0.06, f < 0.12 ? C.red : C.ink, 'right'); c.strokeStyle = C.ink; c.strokeRect(w * 0.06, h * 0.81, w * 0.88, h * 0.06); c.fillStyle = f < 0.12 ? C.red : C.green; c.fillRect(w * 0.06 + 2, h * 0.81 + 2, (w * 0.88 - 4) * f, h * 0.06 - 4);
  tx(c, t.gear > 0.99 ? 'TRAIN SORTI' : t.gear < 0.01 ? 'TRAIN RENTRÉ' : 'TRAIN ///', w * 0.06, h * 0.94, h * 0.045, C.green); tx(c, `${t.nz.toFixed(1)} G`, w * 0.94, h * 0.94, h * 0.05, C.ink, 'right');
}

/* ───────── 颱風 ───────── */

const mhdd = (f, L) => framed(f, L, C.green);
export const typhoonAttack = mhdd(radar(), { top: ['ATCK', 'PA', 'SENS', 'HSI', 'ENG', 'STOR'], bottom: ['', '', '', '', '', ''] });
export const typhoonMap = mhdd(map(36000), { top: ['ATCK', '[PA', 'ELEV', 'HSI', 'WPT', 'CHKL'], bottom: ['', 'DCLT', 'ROSE', 'NORTH', 'SCALE', ''] });
export const typhoonStores = mhdd(stores(), { top: ['[STOR', 'ENG', 'FUEL', 'HYD', 'ECS', 'FREQ'], bottom: ['', '', '', '', '', ''] });
export const typhoonEngine = mhdd(fighterEngine, { top: ['STOR', '[ENG', 'FUEL', 'HYD', 'ECS', 'FREQ'], bottom: ['', '', '', '', '', ''] });
/** 右遮光罩的返航備用儀表：姿態、速度、高度、航向 */
export function getUHome(c, w, h, t) {
  c.fillStyle = '#07090a'; c.fillRect(0, 0, w, h); const r = h * 0.44, x = w * 0.2;
  c.save(); c.beginPath(); c.arc(x, h / 2, r, 0, TAU); c.clip(); horizon(c, x - r, h / 2 - r, r * 2, r * 2, t, r / 34); c.restore(); line(c, [x - r * 0.55, h / 2, x - r * 0.2, h / 2, x + r * 0.55, h / 2, x + r * 0.2, h / 2], C.amber, 2.5);
  [['KDAS', Math.round(t.eas * KT)], ['MACH', t.mach.toFixed(2)], ['ALT', Math.round(t.altitude * FT / 10) * 10], ['HDG', hdg(t)]].forEach(([k, v], i) => { const X = w * (0.42 + (i % 2) * 0.3), Y = h * (i < 2 ? 0.18 : 0.62); tx(c, k, X, Y, h * 0.13, C.dim); tx(c, v, X, Y + h * 0.2, h * 0.21, C.green); });
}

/* ───────── 獅鷲 E：19×8 吋廣域顯示器 ───────── */

export function gripenDisplay(c, w, h, t, s) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const a = w * 0.235, b = h * 0.085, H = h - b; const n = steer(t, s);
  sub(c, a, 0, w - a * 2, H, map(36000), t, s);
  sub(c, 0, 0, a, H * 0.56, radar(), t, s); sub(c, 0, H * 0.57, a, H * 0.43, stores(), t, s);
  sub(c, w - a, 0, a, H * 0.6, pfd, t, s); sub(c, w - a, H * 0.61, a, H * 0.39, fighterEngine, t, s);
  line(c, [a, 0, a, H, w - a, 0, w - a, H, 0, H * 0.565, a, H * 0.565, w - a, H * 0.605, w, H * 0.605], C.line, 3);
  ['TACT', 'NAV', 'SYST', 'COM', `${n.name} ${Math.round(n.distance / NM)}NM`, `${Math.round(t.fuel)} KG`, t.gear > 0.99 ? 'GEAR DN' : 'GEAR UP', s.range?.active ? 'ARM' : 'SAFE'].forEach((v, i, l) => { const q = w / l.length; c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(q * i + 2, H + 2, q - 4, b - 4); tx(c, v, q * (i + 0.5), H + b * 0.54, b * 0.42, i === 7 && s.range?.active ? C.red : C.cyan, 'center'); });
}
