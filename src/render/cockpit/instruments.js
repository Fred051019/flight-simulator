/**
 * instruments.js — 座艙顯示器的頁面（Canvas 2D）
 *
 * 每頁為 (c, w, h, t, s)：c 已平移到該螢幕左上角並裁切；t 為 telemetry；
 * s 為附加狀態 { config, input, x, z, rings, target, time, wingRig }。只讀不寫。
 */
export const KT = 1.94384, FT = 3.28084, RAD = Math.PI / 180, TAU = Math.PI * 2;
export const C = { bg: '#04070a', line: '#35464f', dim: '#8aa0aa', ink: '#eef6f8', green: '#4be08a', cyan: '#57d3ff', magenta: '#ff6ee0', amber: '#ffb63d', red: '#ff4b3e', sky: '#1f6fc0', ground: '#7a4e27' };
const FONT = '"Roboto Mono",Consolas,"DejaVu Sans Mono",monospace';
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function tx(c, s, x, y, size, color = C.ink, align = 'left', weight = 600) {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(s, x, y);
}
export function line(c, pts, color, width = 2) {
  c.strokeStyle = color; c.lineWidth = width; c.beginPath();
  for (let i = 0; i < pts.length; i += 4) { c.moveTo(pts[i], pts[i + 1]); c.lineTo(pts[i + 2], pts[i + 3]); }
  c.stroke();
}
export const page = (c, w, h, title, color = C.dim) => { c.fillStyle = C.bg; c.fillRect(0, 0, w, h); if (title) tx(c, title, w * 0.04, h * 0.055, h * 0.05, color); };

/** 垂直捲動刻度帶 */
export function tape(c, x, y, w, h, value, step, px, right, fmt = (v) => v) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = 'rgba(8,14,18,.62)'; c.fillRect(x, y, w, h);
  const cy = y + h / 2, n = Math.ceil(h / 2 / px) + 1, base = Math.round(value / step), size = Math.min(w * 0.27, px * 0.62);
  for (let i = base - n; i <= base + n; i++) {
    const yy = cy - (i * step - value) * (px / step), e = right ? x : x + w;
    line(c, [e, yy, e + (right ? 1 : -1) * w * 0.13, yy], C.ink, 1.5);
    if (i % 2 === 0 && (i >= 0 || right)) tx(c, fmt(i * step), right ? x + w * 0.2 : x + w * 0.8, yy, size, C.ink, right ? 'left' : 'right', 500);
  }
  const bh = size * 1.7;
  c.fillStyle = '#000'; c.fillRect(x, cy - bh / 2, w, bh); c.strokeStyle = C.ink; c.lineWidth = 1.5; c.strokeRect(x + 1, cy - bh / 2, w - 2, bh);
  tx(c, fmt(Math.round(value)), right ? x + w * 0.94 : x + w * 0.86, cy, size * 1.25, C.ink, 'right', 700);
  c.restore();
}

export function horizon(c, x, y, w, h, t, k) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.translate(x + w / 2, y + h / 2); c.rotate(-t.roll * RAD);
  const R = Math.hypot(w, h), o = t.pitch * k;
  c.fillStyle = C.sky; c.fillRect(-R, -R * 6 + o, R * 2, R * 6); c.fillStyle = C.ground; c.fillRect(-R, o, R * 2, R * 6);
  line(c, [-R, o, R, o], C.ink, 2);
  for (let p = -90; p <= 90; p += 5) {
    const yy = o - p * k;
    if (!p || Math.abs(yy) > h * 0.42) continue;
    const L = p % 10 ? w * 0.06 : w * 0.13;
    line(c, [-L, yy, L, yy], C.ink, 1.5);
    if (p % 10 === 0) { tx(c, Math.abs(p), -L * 1.18, yy, k * 4.2, C.ink, 'right'); tx(c, Math.abs(p), L * 1.18, yy, k * 4.2); }
  }
  c.restore();
}

/** 主飛行顯示器 */
export function pfd(c, w, h, t) {
  c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const top = h * 0.09, H = h * 0.74, k = H / 46, cx = w / 2, cy = top + H / 2;
  horizon(c, w * 0.02, top, w * 0.96, H, t, k);
  // 坡度刻度
  c.save(); c.translate(cx, cy); const R = H * 0.46;
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const s = Math.sin(a * RAD), q = Math.cos(a * RAD), e = a % 30 ? 1.05 : 1.1; line(c, [s * R, -q * R, s * R * e, -q * R * e], C.ink, 1.5); }
  c.rotate(-t.roll * RAD); c.fillStyle = C.ink; c.beginPath(); c.moveTo(0, -R); c.lineTo(-R * 0.045, -R * 0.91); c.lineTo(R * 0.045, -R * 0.91); c.fill(); c.restore();
  // 機身符號
  c.fillStyle = '#000'; c.strokeStyle = C.ink; c.lineWidth = 1.5;
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx + s * w * 0.07, cy - 3); c.lineTo(cx + s * w * 0.18, cy - 3); c.lineTo(cx + s * w * 0.18, cy + 4); c.lineTo(cx + s * w * 0.085, cy + 4); c.lineTo(cx + s * w * 0.085, cy + 12); c.lineTo(cx + s * w * 0.07, cy + 12); c.closePath(); c.fill(); c.stroke(); }
  c.fillRect(cx - 3, cy - 3, 6, 6);
  // 航跡向量
  if (t.tas > 30) { const y = cy + clamp(t.alpha, -15, 20) * k, x = cx + clamp(t.beta, -15, 15) * k; c.strokeStyle = C.magenta; c.lineWidth = 2; c.beginPath(); c.arc(x, y, k * 0.9, 0, TAU); c.moveTo(x - k * 0.9, y); c.lineTo(x - k * 2.2, y); c.moveTo(x + k * 0.9, y); c.lineTo(x + k * 2.2, y); c.stroke(); }
  tape(c, w * 0.02, top, w * 0.17, H, t.eas * KT, 10, H / 13, false);
  tape(c, w * 0.76, top, w * 0.2, H, t.altitude * FT, 100, H / 9, true);
  tx(c, `M ${t.mach.toFixed(t.mach < 1 ? 3 : 2).replace(/^0/, '')}`, w * 0.03, h * 0.045, h * 0.055, C.ink);
  tx(c, `${t.nz.toFixed(1)} G`, cx, h * 0.045, h * 0.055, t.warnings.overG ? C.red : C.green, 'center');
  tx(c, `${t.verticalSpeed >= 0 ? '+' : '-'}${Math.round(Math.abs(t.verticalSpeed) * FT * 60 / 50) * 50}`, w * 0.97, h * 0.045, h * 0.05, C.ink, 'right');
  // 雷達高度
  if (t.agl < 760) { c.fillStyle = '#000'; c.fillRect(cx - w * 0.09, top + H * 0.88, w * 0.18, H * 0.1); tx(c, Math.max(0, Math.round(t.agl * FT / 10) * 10), cx, top + H * 0.93, h * 0.055, t.agl < 60 ? C.amber : C.ink, 'center'); }
  // 航向弧
  c.save(); c.beginPath(); c.rect(0, h * 0.85, w, h * 0.15); c.clip();
  const r = w * 0.42, hy = h * 0.88 + r;
  for (let d = Math.ceil((t.heading - 40) / 5) * 5; d < t.heading + 40; d += 5) {
    const a = (d - t.heading) * 1.4 * RAD, s = Math.sin(a), q = Math.cos(a), e = d % 10 ? 0.97 : 0.94;
    line(c, [cx + s * r, hy - q * r, cx + s * r * e, hy - q * r * e], C.ink, 1.5);
    if (d % 30 === 0) tx(c, (((d % 360) + 360) % 360) / 10, cx + s * r * 0.87, hy - q * r * 0.87, h * 0.042, C.ink, 'center');
  }
  c.restore();
  tx(c, String(Math.round(t.heading) % 360).padStart(3, '0'), cx, h * 0.965, h * 0.055, C.green, 'center');
}

/** 機頭在世界座標的方位；真實航線上 t.heading 是磁航向，畫地圖要用原始值 */
export const course = (t) => t.worldHeading ?? t.heading;
/** 目前的導航點：真實航線為目的機場，試飛場為基地 */
export function steer(t, s) {
  const f = s.nav?.field, x = f ? f.x : 0, z = f ? f.z : 0, dx = x - s.x, dz = z - s.z, rel = ((Math.atan2(dx, -dz) / RAD - course(t)) % 360 + 540) % 360 - 180;
  return { x, z, name: f ? s.nav.arr.id : 'BASE', distance: Math.hypot(dx, dz), relative: rel, bearing: (t.heading + rel + 360) % 360 };
}
/** 導航圖：機首朝上，含跑道、航線、靶機、峽谷路線與下一環 */
export function nav(c, w, h, t, s, range = 24000) {
  page(c, w, h);
  const cx = w / 2, cy = h * 0.8, R = h * 0.68, k = R / range, a = -course(t) * RAD, q = Math.cos(a), n = Math.sin(a);
  const map = (x, z) => { const dx = (x - s.x) * k, dz = (z - s.z) * k; return [cx + dx * q - dz * n, cy + dx * n + dz * q]; };
  c.save(); c.beginPath(); c.rect(0, h * 0.09, w, h * 0.91); c.clip();
  c.strokeStyle = C.line; c.lineWidth = 1.5; for (const f of [0.25, 0.5, 0.75]) { c.beginPath(); c.arc(cx, cy, R * f, Math.PI, TAU); c.stroke(); }
  c.strokeStyle = C.ink; c.beginPath(); c.arc(cx, cy, R, Math.PI, TAU); c.stroke();
  for (let d = 0; d < 360; d += 10) {
    const b = (d - t.heading) * RAD, x = Math.sin(b), y = Math.cos(b);
    if (y < -0.05) continue;
    line(c, [cx + x * R, cy - y * R, cx + x * R * 0.965, cy - y * R * 0.965], C.ink, 1.5);
    if (d % 30 === 0) tx(c, d % 90 ? d / 10 : 'NESW'[d / 90], cx + x * R * 0.91, cy - y * R * 0.91, h * 0.045, C.ink, 'center');
  }
  if (s.nav) {
    const F = s.nav.fields; if (F.length > 1) line(c, [...map(F[0].x, F[0].z), ...map(F.at(-1).x, F.at(-1).z)], C.magenta, 2);
    F.forEach((f, i) => { const p = map(f.x, f.z), e = map(f.x + f.sin * 3500, f.z - f.cos * 3500); line(c, [...p, ...e], C.ink, Math.max(3, 60 * k)); tx(c, (i ? s.nav.arr : s.nav.dep).id, p[0] + 8, p[1] + 8, h * 0.036, C.cyan); });
  } else { const [r0, r1] = [map(0, 0), map(0, -4500)]; line(c, [...r0, ...r1], C.ink, Math.max(3, 60 * k)); tx(c, 'BASE', r0[0] + 8, r0[1] + 8, h * 0.036, C.cyan); }
  if (s.rings) {
    c.strokeStyle = C.magenta; c.lineWidth = 2; c.beginPath(); s.rings.forEach((g, i) => { const p = map(g.x, g.z); i ? c.lineTo(...p) : c.moveTo(...p); }); c.stroke();
    if (s.target) { const p = map(s.target.x, s.target.z); c.fillStyle = C.amber; c.beginPath(); c.arc(...p, h * 0.014, 0, TAU); c.fill(); }
  }
  if (s.refuel) { const p = map(s.refuel.world([0, 0, 0]).x, s.refuel.world([0, 0, 0]).z); if (Math.hypot(p[0] - cx, p[1] - cy) < R) { c.strokeStyle = C.green; c.lineWidth = 2; c.beginPath(); c.arc(...p, h * 0.016, 0, TAU); c.stroke(); tx(c, 'TKR', p[0] + h * 0.025, p[1], h * 0.034, C.green); } }
  for (const d of s.range?.drones ?? []) { const p = map(d.x, d.z), q = h * 0.016; if (Math.hypot(p[0] - cx, p[1] - cy) > R) continue; c.fillStyle = C.red; c.beginPath(); c.moveTo(p[0], p[1] - q); c.lineTo(p[0] - q, p[1] + q * 0.8); c.lineTo(p[0] + q, p[1] + q * 0.8); c.fill(); if (d === s.range.target) { c.strokeStyle = C.ink; c.lineWidth = 1.5; c.beginPath(); c.arc(...p, q * 1.9, 0, TAU); c.stroke(); } }
  if (!s.nav) for (const [name, x, z] of [['ALPS', 24000, -12000], ['ISLES', -27000, 0], ['CANYON', 0, -25000]]) { const p = map(x, z); if (Math.hypot(p[0] - cx, p[1] - cy) < R * 0.9) tx(c, name, ...p, h * 0.036, C.green, 'center'); }
  c.fillStyle = C.ink; c.beginPath(); c.moveTo(cx, cy - h * 0.03); c.lineTo(cx - h * 0.02, cy + h * 0.03); c.lineTo(cx + h * 0.02, cy + h * 0.03); c.fill();
  c.restore();
  tx(c, `GS ${Math.round(t.groundSpeed * KT)}  TAS ${Math.round(t.tas * KT)}`, w * 0.03, h * 0.045, h * 0.045, C.ink);
  tx(c, `${Math.round(range / 1852)} NM`, w * 0.97, h * 0.045, h * 0.045, C.dim, 'right');
}

export function dial(c, x, y, r, v, label, text, color = C.green, max = 1.1) {
  const a0 = 0, a1 = 210 * RAD, a = a0 + clamp(v / max, 0, 1) * a1;
  c.fillStyle = 'rgba(140,160,170,.28)'; c.beginPath(); c.moveTo(x, y); c.arc(x, y, r, a0, a); c.fill();
  c.strokeStyle = C.ink; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r, a0, a1); c.stroke();
  line(c, [x, y, x + Math.cos(a) * r, y + Math.sin(a) * r], C.ink, 2.5);
  line(c, [x + Math.cos(a1) * r * 0.9, y + Math.sin(a1) * r * 0.9, x + Math.cos(a1) * r * 1.12, y + Math.sin(a1) * r * 1.12], C.red, 3);
  c.strokeStyle = C.ink; c.strokeRect(x + r * 0.05, y - r * 0.68, r * 1.1, r * 0.46);
  tx(c, text, x + r * 1.08, y - r * 0.44, r * 0.36, color, 'right');
  if (label) tx(c, label, x - r * 0.3, y - r * 0.44, r * 0.3, C.cyan, 'right');
}
export const egt = (t) => Math.round(320 + 520 * t.rpm + 160 * t.afterburner);

/** 787 EICAS：推力、排氣溫度、起落架、襟翼、燃油 */
export function eicas(c, w, h, t, s) {
  page(c, w, h);
  const r = Math.min(w * 0.13, h * 0.115);
  [0.27, 0.72].forEach((f, i) => {
    dial(c, w * f, h * 0.19, r, t.rpm, i ? '' : 'TPR', (t.rpm * 100).toFixed(1));
    dial(c, w * f, h * 0.45, r, egt(t) / 1000, i ? '' : 'EGT', egt(t), C.green, 1.05);
    tx(c, (t.fuelFlow * 1.8).toFixed(1), w * f, h * 0.60, h * 0.045, C.green, 'center');
  });
  tx(c, 'FF', w * 0.495, h * 0.60, h * 0.04, C.cyan, 'center');
  line(c, [w * 0.04, h * 0.66, w * 0.96, h * 0.66], C.line, 1.5);
  tx(c, 'GEAR', w * 0.08, h * 0.72, h * 0.04, C.cyan);
  const g = t.gear > 0.99 ? ['DOWN', C.green] : t.gear < 0.01 ? ['UP', C.ink] : ['TRANS', C.amber];
  c.strokeStyle = g[1]; c.lineWidth = 2; c.strokeRect(w * 0.08, h * 0.76, w * 0.2, h * 0.075); tx(c, g[0], w * 0.18, h * 0.798, h * 0.042, g[1], 'center');
  tx(c, 'FLAPS', w * 0.4, h * 0.72, h * 0.04, C.cyan); c.strokeStyle = C.ink; c.strokeRect(w * 0.42, h * 0.76, w * 0.055, h * 0.17); c.fillStyle = C.green; c.fillRect(w * 0.42, h * 0.76, w * 0.055, h * 0.17 * t.flaps); tx(c, [0, 5, 15, 20, 25, 30][Math.round(t.flaps * 5)], w * 0.52, h * 0.79 + h * 0.13 * t.flaps, h * 0.05, C.green);
  tx(c, 'TOTAL FUEL', w * 0.66, h * 0.72, h * 0.036, C.cyan); tx(c, (t.fuel / 1000).toFixed(1), w * 0.9, h * 0.78, h * 0.055, C.ink, 'right'); tx(c, 'KGS X 1000', w * 0.9, h * 0.835, h * 0.028, C.dim, 'right');
  tx(c, `GR WT ${(t.mass / 1000).toFixed(1)}`, w * 0.9, h * 0.9, h * 0.036, C.dim, 'right');
}

/** 787 外側顯示器：左 1/3 為輔助欄，其餘為 PFD */
export function pfdAux(c, w, h, t, s) {
  const a = w * 0.3; c.fillStyle = C.bg; c.fillRect(0, 0, w, h);
  const rows = [['FLT', 'SIM 787'], ['UTC', clock(s.time)], ['TAIL', 'B-SIM'], ['MACH', t.mach.toFixed(2)], ['SAT', `${Math.round(t.temperature - 273.15)}C`], ['TAT', `${Math.round(t.totalTemperature - 273.15)}C`]];
  rows.forEach(([k, v], i) => { tx(c, k, a * 0.08, h * (0.08 + i * 0.13), h * 0.036, C.dim); tx(c, v, a * 0.92, h * (0.08 + i * 0.13), h * 0.046, C.ink, 'right'); });
  line(c, [a, 0, a, h], C.line, 2);
  c.save(); c.translate(a, 0); c.beginPath(); c.rect(0, 0, w - a, h); c.clip(); pfd(c, w - a, h, t); c.restore();
}
/** 787 內側顯示器：左右各半 */
export const split = (L, R) => (c, w, h, t, s) => {
  for (const [f, x] of [[L, 0], [R, w / 2]]) { c.save(); c.translate(x, 0); c.beginPath(); c.rect(0, 0, w / 2, h); c.clip(); f(c, w / 2, h, t, s); c.restore(); }
  line(c, [w / 2, 0, w / 2, h], C.line, 3);
};
const clock = (s) => [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, Math.floor(s) % 60].map((v) => String(v).padStart(2, '0')).join(':');

/** 787 下中央顯示器：FMC 式的航路頁與鍵盤游標 */
export function fmc(c, w, h, t, s) {
  page(c, w, h);
  const n = s.target ? Math.hypot(s.target.x - s.x, s.target.z - s.z) / 1852 : Math.hypot(s.x, s.z) / 1852;
  tx(c, 'ACT RTE 1 LEGS', w / 2, h * 0.09, h * 0.075, C.ink, 'center');
  [['BASE 36', `${(Math.hypot(s.x, s.z) / 1852).toFixed(1)} NM`], ['CANYON', `${(Math.hypot(s.x, s.z + 8000) / 1852).toFixed(1)} NM`], ['NEXT', `${n.toFixed(1)} NM`]].forEach(([k, v], i) => { tx(c, k, w * 0.06, h * (0.26 + i * 0.17), h * 0.075, C.magenta); tx(c, v, w * 0.94, h * (0.26 + i * 0.17), h * 0.075, C.ink, 'right'); });
  line(c, [w * 0.04, h * 0.78, w * 0.96, h * 0.78], C.line); tx(c, `POS N${(-s.z / 1852).toFixed(1)} E${(s.x / 1852).toFixed(1)}`, w * 0.06, h * 0.88, h * 0.065, C.green);
}

/** 備用儀表 */
export function standby(c, w, h, t) {
  horizon(c, 0, 0, w, h, t, h / 50);
  tx(c, Math.round(t.eas * KT), w * 0.03, h / 2, h * 0.13, C.ink); tx(c, Math.round(t.altitude * FT), w * 0.97, h / 2, h * 0.13, C.ink, 'right');
  line(c, [w * 0.36, h / 2, w * 0.45, h / 2, w * 0.55, h / 2, w * 0.64, h / 2], C.amber, 3); tx(c, String(Math.round(t.heading) % 360).padStart(3, '0'), w / 2, h * 0.92, h * 0.12, C.ink, 'center');
}

/** 收斂擴張噴口開度 0~1 */
export const nozzle = (t) => clamp(Math.max(0.85 - t.rpm * 1.1, 0.12) + t.afterburner * 0.8, 0, 1);

/** 戰機引擎頁：轉速、溫度、噴口、向量偏角與燃油 */
export function fighterEngine(c, w, h, t, s) {
  page(c, w, h, 'ENG', C.cyan);
  const v = s.config.propulsion.vectoring, pulse = s.config.propulsion.pulse, one = s.config.propulsion.count === 1;
  (one ? [0.5] : [0.27, 0.73]).forEach((f, i) => {
    const x = w * f; dial(c, x - w * 0.03, h * 0.25, h * 0.12, t.rpm, '', `${Math.round(t.rpm * 100)}`);
    if (!one) tx(c, i ? 'R' : 'L', x - w * 0.18, h * 0.16, h * 0.05, C.dim);
    // 噴嘴側視：調節片隨俯仰指令偏轉
    if (v) { c.save(); c.translate(x, h * 0.52); const a = -t.controls.pitch * v.pitch; for (const d of [-1, 1]) { c.save(); c.translate(-w * 0.06, d * h * 0.045); c.rotate(-a + d * (0.12 - 0.2 * t.afterburner) * -1); line(c, [0, 0, w * 0.13, 0], C.ink, 3); c.restore(); } if (t.afterburner > 0.05) { c.rotate(-a); c.fillStyle = `rgba(255,150,60,${0.7 * t.afterburner})`; c.beginPath(); c.moveTo(w * 0.03, -h * 0.03); c.lineTo(w * 0.17, 0); c.lineTo(w * 0.03, h * 0.03); c.fill(); } c.restore(); }
  });
  // 沒有向量噴嘴的機型顯示噴口開度：怠速與後燃時張開，軍用推力時收小
  const open = Math.round(100 * nozzle(t));
  if (!v) for (const f of one ? [0.5] : [0.27, 0.73]) { const x = w * f, g = h * (0.022 + 0.05 * open / 100); line(c, [x - w * 0.07, h * 0.46, x + w * 0.05, h * 0.52 - g, x - w * 0.07, h * 0.58, x + w * 0.05, h * 0.52 + g], C.ink, 3); }
  tx(c, v ? `NOZ ${(t.controls.pitch * v.pitch / RAD).toFixed(0)}°` : `NOZ ${open}%`, w / 2, h * 0.63, h * 0.055, C.green, 'center');
  const rows = [['EGT', `${egt(t)}`], [pulse ? 'PULSE' : 'AB', pulse ? `${t.pulseHz.toFixed(0)} HZ` : t.afterburner > 0.95 ? 'MAX' : t.afterburner > 0.05 ? 'LIGHT' : 'OFF'], ['THRUST', `${Math.round(t.thrust / 1000)} KN`], ['FUEL', `${Math.round(t.fuel)} KG`]];
  rows.forEach(([k, a], i) => { tx(c, k, w * 0.08, h * (0.72 + i * 0.075), h * 0.05, C.dim); tx(c, a, w * 0.92, h * (0.72 + i * 0.075), h * 0.055, i === 1 && t.afterburner > 0.05 ? C.amber : C.ink, 'right'); });
}

export const OUTLINE = {
  'f-22': [[0, -10], [0.6, -8.4], [0.9, -5], [2, -4.2], [2.2, -1.4], [6.8, 2.7], [6.8, 3.9], [5.9, 4.8], [2.9, 5.7], [4.5, 7.3], [4.5, 8.5], [2.8, 8.9], [1.3, 7.6], [0.6, 6.8], [0, 6.2]],
  darkstar: [[0, -17.2], [1.1, -12], [1.7, -8], [2.4, -3], [3.2, 0.6], [6.4, 7.1], [7.2, 9.2], [7.2, 10.5], [2.4, 11.8], [2, 13], [0, 13]],
  'f-16c': [[0, -8.7], [0.3, -7.6], [0.55, -6], [0.7, -4.6], [1.3, -1.7], [4.7, 1.1], [4.75, 3.3], [1.2, 3.3], [1, 3.6], [2.8, 5.2], [2.8, 5.95], [0.9, 5.9], [0.5, 5.7], [0, 5.7]],
  'fa-18e': [[0, -9.4], [0.4, -8], [0.6, -7], [1.5, -5], [2, -2.6], [2, -1.4], [6.4, 0.7], [6.5, 3.6], [1.9, 3.4], [1.7, 4.6], [3.5, 6.6], [3.5, 8], [1.2, 8.1], [0, 7.6]],
  'f-15ex': [[0, -10], [0.4, -8.6], [0.75, -7], [1.7, -5.6], [1.8, -2.4], [6.4, 2.4], [6.5, 4.6], [1.9, 4.4], [1.9, 6], [4, 7.4], [4, 9.2], [1.9, 9.2], [1.3, 8.4], [0, 8.4]],
  'f-35a': [[0, -7.9], [0.7, -6.3], [1.2, -4.4], [1.5, -2.2], [5.3, 1], [5.3, 3.5], [1.8, 4], [3.4, 5.3], [3.4, 6.9], [1.6, 7.5], [0.6, 7.6], [0, 7.6]],
  rafale: [[0, -8.1], [0.35, -6.9], [0.57, -5], [0.9, -3.4], [2.5, -1.7], [2.5, -1.25], [1.2, -1.6], [1.6, -0.9], [5.3, 3.35], [5.3, 4.45], [1.2, 4.6], [1, 6.6], [0, 6.6]],
  typhoon: [[0, -8.4], [0.38, -7.1], [0.5, -6.3], [2.1, -4.5], [2.1, -4.18], [0.7, -4.6], [0.9, -2.6], [5.25, 3.6], [5.25, 4.7], [1.2, 4.74], [1, 6.6], [0, 6.6]],
  'gripen-e': [[0, -8], [0.35, -6.7], [0.55, -4.5], [1.05, -3.75], [2.72, -2], [2.72, -1.42], [1, -1.9], [1.1, -0.95], [4.2, 2.75], [4.2, 4], [1, 4.05], [0.7, 6], [0, 6]],
  'fa-37': [[0, -11.5], [0.5, -10.2], [1, -7.9], [2.4, -6.2], [2.4, -5.4], [1.5, -4.7], [1.7, -2.1], [2.9, -0.2], [2.9, 2.6], [4, 1.4], [3, 6.3], [2, 5], [0, 6.3]],
};
const TALON_WING = [[2.35, 0], [7.55, -2.08], [8.4, -1.42], [5.4, 1.55], [2.35, 3.4]];

/** 飛控頁：機體俯視圖、舵面行程、攻角與負載上限 */
export function flightControls(c, w, h, t, s) {
  page(c, w, h, 'FCS', C.cyan);
  const id = s.config.id, k = (h * 0.62) / (id === 'darkstar' ? 31 : s.config.geometry.length < 16.5 ? 17.5 : 21), cx = w / 2, cy = h * (id === 'fa-37' ? 0.48 : 0.42);
  const poly = (pts, m, fill) => { c.beginPath(); pts.forEach(([x, z], i) => { const p = [cx + m * x * k, cy + z * k]; i ? c.lineTo(...p) : c.moveTo(...p); }); c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = C.green; c.lineWidth = 1.5; c.stroke(); };
  for (const m of [1, -1]) {
    if (id === 'fa-37') {
      const a = s.config.geometry.swing.angle * t.wing, q = Math.cos(a), n = Math.sin(a);
      poly(TALON_WING.map(([x, z]) => { const X = x - 3, Z = z - 0.89; return [3 + X * q + Z * n, 0.89 - X * n + Z * q]; }), m, 'rgba(87,211,255,.32)');
    }
    poly(OUTLINE[id], m, 'rgba(75,224,138,.14)');
    const roll = m * t.controls.roll, bx = cx + m * w * 0.4;
    line(c, [bx, h * 0.3, bx, h * 0.6], C.line, 4); line(c, [bx - 7, h * 0.45 - (roll * 0.5 + t.controls.pitch * 0.5) * h * 0.14, bx + 7, h * 0.45 - (roll * 0.5 + t.controls.pitch * 0.5) * h * 0.14], C.amber, 4);
  }
  if (id === 'fa-37') tx(c, t.wing > 0.99 ? 'WING FWD / STOWED' : t.wing < 0.01 ? 'WING SPREAD' : `WING MOVING ${Math.round(t.wing * 100)}%`, cx, h * 0.8, h * 0.05, t.wing > 0.01 && t.wing < 0.99 ? C.amber : C.cyan, 'center');
  tx(c, `AOA ${t.alpha.toFixed(1)}°/${Math.round(t.alphaMax)}`, w * 0.05, h * 0.88, h * 0.055, t.warnings.stall ? C.red : C.ink);
  tx(c, `${t.nz.toFixed(1)}/${s.config.fcs.nzMax} G`, w * 0.95, h * 0.88, h * 0.055, t.warnings.overG ? C.red : C.ink, 'right');
  tx(c, t.fcsMode, w * 0.05, h * 0.955, h * 0.045, t.fcsMode === 'NORMAL' ? C.green : C.amber); tx(c, `YAW ${(t.controls.yaw * 100).toFixed(0)}`, w * 0.95, h * 0.955, h * 0.045, C.dim, 'right');
}

/** 系統狀態：起落架、襟翼、減速板、燃油量、外氣 */
export function systems(c, w, h, t, s) {
  page(c, w, h, 'SYS', C.cyan);
  const rows = [['GEAR', t.gear > 0.99 ? 'DN LOCK' : t.gear < 0.01 ? 'UP' : 'TRANSIT', t.gear > 0.01 && t.gear < 0.99 ? C.amber : C.green], ['FLAPS', `${Math.round(t.flaps * 100)}%`], ['SPD BRK', t.airbrake > 0.05 ? 'OPEN' : 'IN', t.airbrake > 0.05 ? C.amber : C.green], ['OAT', `${Math.round(t.temperature - 273.15)}C`], ['TOTAL T', `${Math.round(t.totalTemperature - 273.15)}C`, t.totalTemperature > 800 ? C.red : C.ink], ['DYN Q', `${(t.dynamicPressure / 1000).toFixed(1)} KPA`]];
  rows.forEach(([k, v, col], i) => { tx(c, k, w * 0.07, h * (0.18 + i * 0.105), h * 0.06, C.dim); tx(c, v, w * 0.93, h * (0.18 + i * 0.105), h * 0.065, col ?? C.ink, 'right'); });
  const f = clamp(t.fuel / s.config.mass.maxFuel, 0, 1); c.strokeStyle = C.ink; c.lineWidth = 2; c.strokeRect(w * 0.07, h * 0.86, w * 0.86, h * 0.07); c.fillStyle = f < 0.12 ? C.red : C.green; c.fillRect(w * 0.07 + 2, h * 0.86 + 2, (w * 0.86 - 4) * f, h * 0.07 - 4);
}

/** F-22 前上方小顯示器：左為警示、右為速度高度備份 */
export function ufdCaution(c, w, h, t) {
  page(c, w, h); const n = t.warnings, list = [[n.stall, 'STALL'], [n.overG, 'OVER G'], [n.overspeed, 'OVERSPD'], [n.gearOverspeed, 'GEAR SPD'], [n.flapOverspeed, 'FLAP SPD'], [n.flameout, 'FLAMEOUT'], [t.airbrake > 0.05, 'SPD BRK'], [t.fcsMode !== 'NORMAL', 'FCS LIM OFF']].filter((q) => q[0]);
  if (!list.length) tx(c, 'ICAWS OK', w / 2, h / 2, h * 0.13, C.green, 'center');
  list.slice(0, 5).forEach(([, s], i) => tx(c, s, w * 0.06, h * (0.14 + i * 0.18), h * 0.13, i < 3 ? C.red : C.amber));
}
export function ufdFuel(c, w, h, t) {
  page(c, w, h); [['KCAS', Math.round(t.eas * KT)], ['ALT', Math.round(t.altitude * FT)], ['HDG', String(Math.round(t.heading) % 360).padStart(3, '0')], ['FUEL', Math.round(t.fuel)]].forEach(([k, v], i) => { tx(c, k, w * 0.05, h * (0.15 + i * 0.23), h * 0.1, C.dim); tx(c, v, w * 0.95, h * (0.15 + i * 0.23), h * 0.135, C.green, 'right'); });
}

/** 暗星：馬赫數與循環模式 */
export function machPage(c, w, h, t, s) {
  page(c, w, h);
  tx(c, 'MACH', w * 0.06, h * 0.12, h * 0.09, C.dim); tx(c, t.mach.toFixed(t.mach < 10 ? 2 : 1), w * 0.95, h * 0.3, h * 0.34, t.mach > 9.5 ? C.amber : C.ink, 'right', 700);
  const mode = t.scramjet > 0.5 ? ['SCRAMJET', C.cyan] : t.afterburner > 0.5 ? ['TURBINE AB', C.amber] : ['TURBINE', C.green]; tx(c, mode[0], w * 0.06, h * 0.57, h * 0.1, mode[1]);
  const x0 = w * 0.06, W = w * 0.88, y = h * 0.72; c.fillStyle = '#16232b'; c.fillRect(x0, y, W, h * 0.09); c.fillStyle = mode[1]; c.fillRect(x0, y, W * clamp(t.mach / 10.5, 0, 1), h * 0.09);
  line(c, [x0 + (W * 3) / 10.5, y - 6, x0 + (W * 3) / 10.5, y + h * 0.12], C.ink, 2); tx(c, '3.0 IGN', x0 + (W * 3) / 10.5, h * 0.9, h * 0.07, C.dim, 'center'); tx(c, '10', x0 + (W * 10) / 10.5, h * 0.9, h * 0.07, C.dim, 'center');
  if (t.scramjet < 0.5 && s.input.scramjet) tx(c, t.scramjetInhibit || 'IGNITION', w * 0.95, h * 0.57, h * 0.08, C.amber, 'right');
}
/** 暗星：蒙皮溫度 */
export function thermal(c, w, h, t, s) {
  page(c, w, h, 'THERMAL', C.cyan);
  const k = (h * 0.8) / 31, cx = w * 0.36, cy = h * 0.55, T = t.totalTemperature, hot = clamp((T - 400) / 3200, 0, 1), g = c.createLinearGradient(0, cy - 17 * k, 0, cy + 13 * k);
  const col = (v) => `hsl(${220 - 215 * clamp(v, 0, 1)},90%,${36 + 24 * v}%)`; g.addColorStop(0, col(hot)); g.addColorStop(0.35, col(hot * 0.6)); g.addColorStop(1, col(hot * 0.35));
  c.fillStyle = g; for (const m of [1, -1]) { c.beginPath(); OUTLINE.darkstar.forEach(([x, z], i) => (i ? c.lineTo(cx + m * x * k, cy + z * k) : c.moveTo(cx, cy + z * k))); c.closePath(); c.fill(); }
  [['NOSE', T], ['L.E.', 290 + (T - 290) * 0.72], ['SKIN', 290 + (T - 290) * 0.42]].forEach(([n, v], i) => { tx(c, n, w * 0.66, h * (0.25 + i * 0.22), h * 0.06, C.dim); tx(c, `${Math.round(v)} K`, w * 0.96, h * (0.33 + i * 0.22), h * 0.085, v > 1800 ? C.red : v > 800 ? C.amber : C.green, 'right'); });
}

/** 暗星合成視景：透明底，只畫符號（外景由機首攝影機窗口直接看到） */
export function synthetic(c, w, h, t) {
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(20,70,80,.16)'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(120,230,240,.10)'; c.lineWidth = 1; for (let y = 0; y < h; y += 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  tx(c, 'EVS  FWD CAM', w * 0.02, h * 0.07, h * 0.05, '#9df3e2'); tx(c, `OAT ${Math.round(t.temperature - 273.15)}C`, w * 0.98, h * 0.07, h * 0.05, '#9df3e2', 'right');
}

/** 電子飛行包：基地機場圖與本機位置 */
export function efb(c, w, h, t, s) {
  c.fillStyle = '#e9e6da'; c.fillRect(0, 0, w, h); c.fillStyle = '#26323a'; c.fillRect(0, 0, w, h * 0.09); tx(c, 'AIRPORT  BASE', w * 0.05, h * 0.05, h * 0.045, '#fff');
  const k = h / 7200, cx = w * 0.5, cy = h * 0.55, X = (x) => cx + x * k, Y = (z) => cy + (z + 2250) * k;
  c.fillStyle = '#bcb7a4'; c.fillRect(X(-900), Y(-1600), 700 * k, 1500 * k); c.fillStyle = '#3a4145'; c.fillRect(X(-45), Y(-4500), 90 * k, 4500 * k);
  tx(c, '36', X(0), Y(0) + h * 0.035, h * 0.04, '#26323a', 'center'); tx(c, '18', X(0), Y(-4500) - h * 0.03, h * 0.04, '#26323a', 'center'); tx(c, '4500 x 60 M', X(180), Y(-2250), h * 0.034, '#26323a');
  c.strokeStyle = 'rgba(40,60,70,.25)'; c.lineWidth = 1; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo((i * w) / 6, h * 0.09); c.lineTo((i * w) / 6, h); c.moveTo(0, h * (0.09 + i * 0.155)); c.lineTo(w, h * (0.09 + i * 0.155)); c.stroke(); }
  const px = clamp(X(s.x), 6, w - 6), py = clamp(Y(s.z), h * 0.12, h - 8);
  c.save(); c.translate(px, py); c.rotate(t.heading * RAD); c.fillStyle = '#c2189b'; c.beginPath(); c.moveTo(0, -h * 0.03); c.lineTo(h * 0.018, h * 0.022); c.lineTo(-h * 0.018, h * 0.022); c.fill(); c.restore();
}
