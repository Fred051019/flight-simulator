/**
 * HUD.js — 飛行符號疊層（Canvas 2D）：速度、高度、航向、姿態、座艙抬頭顯示、光環成績與警告
 * 只讀取 telemetry，不改動模擬狀態。引擎與系統狀態見 FlightPanel.js
 */
import { groundAlert } from '../audio/alerts.js';
import { AIM, GLIDE } from '../world/NavigationSystem.js';

const KT = 1.94384, FT = 3.28084, RAD = Math.PI / 180;
const INK = '#d9f7e6', DIM = 'rgba(217,247,230,.62)', WARN = '#ff5a48', CAUTION = '#ffc94d', BLUE = '#7cc7ff', ROUTE = '#ff7df2';
const FONT = '"Noto Sans TC","Microsoft JhengHei","PingFang TC",system-ui,sans-serif';

export const FCS_NAME = { NORMAL: '標準保護', UNLIMITED: '解除限制', DIRECT: '直接操縱' };
export const CRASH_TEXT = { HARD_LANDING: '下沉率過大，起落架折斷', GROUND_IMPACT: '撞擊地面', TERRAIN_IMPACT: '撞上地形', WATER: '高速撞擊水面', DITCHED: '已在水面迫降。此機型沒有浮筒，無法再起飛' };

/** 不緊急的提醒，顯示在角落的訊息欄 */
export function cautions(t) {
  const list = [];
  if (t.warnings.gearOverspeed) list.push('起落架超速');
  if (t.warnings.flapOverspeed) list.push('襟翼超速');
  if (t.warnings.rampOverspeed) list.push('艙門超速：請減速或關閉');
  if (t.stagnationTemp > 800) list.push(`氣動加熱 ${Math.round(t.stagnationTemp / 10) * 10} K`);
  return list;
}

const clock = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export class CockpitHUD {
  constructor(canvas) { this.canvas = canvas; this.c = canvas.getContext('2d'); }

  resize() {
    const r = Math.min(devicePixelRatio || 1, 2), w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * r) || this.canvas.height !== Math.round(h * r)) { this.canvas.width = Math.round(w * r); this.canvas.height = Math.round(h * r); }
    this.c.setTransform(r, 0, 0, r, 0, 0);
    this.w = w; this.h = h;
  }

  text(s, x, y, size = 14, color = INK, align = 'left', weight = 500) {
    const c = this.c;
    c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.fillStyle = color; c.fillText(s, x, y);
  }

  clear() { this.resize(); this.c.clearRect(0, 0, this.w, this.h); }

  /** view: { mode, camera, config, paused, overlay, top, quad, nose }；top 為頂部控制列高度、quad 為 HUD 玻璃四角、nose 為機首方向在畫面上的位置 */
  draw(t, view) {
    this.clear();
    const { c, w, h } = this, k = view.touch ? Math.max(0.6, Math.min(1.1, w / 1080, h / 460)) : Math.max(0.78, Math.min(1.15, h / 820)), top = view.top ?? 0;
    c.shadowColor = 'rgba(0,0,0,.75)'; c.shadowBlur = view.touch ? 0 : 4; c.lineJoin = 'round';
    this.rate(t);
    if (view.nav?.active && view.guiding) this.approachBoxes(view);
    if (view.mode === 'cockpit') this.headUp(t, view);
    if (view.overlay) {
      if (view.touch) this.strip(t, w / 2, view.nav?.active);
      else {
        if (view.mode !== 'cockpit') this.attitude(t, w / 2, h - 92 * k, 58 * k);
        this.speed(t, w * 0.5 - Math.min(w * 0.33, 430), h * 0.47, k);
        this.altitude(t, w * 0.5 + Math.min(w * 0.33, 430), h * 0.47, k);
      }
    }
    if (view.overlay || view.nav?.active) this.heading(t, w / 2, top + (view.touch ? 19 : 26) * k, k, view.nav, view.touch ? 118 : 210);
    // 觸控的座艙視角：面板放到下方，讓出抬頭顯示器
    const low = view.touch && view.mode === 'cockpit' ? h - 132 * k : 0, side = !view.touch ? 26 : view.mode === 'cockpit' ? 186 : 104, below = view.touch ? 78 : top + 40 * k;
    if (view.challenge) this.challenge(t, view, side, low || below, k);
    if (view.cargo?.active && !t.onGround) this.cargo(t, view, side, low || below + (view.touch || view.challenge?.result.state === 'idle' ? 0 : 156 * k), k);
    this.warnings(t, view, w / 2, Math.max(h * 0.24, top + 122 * k), k);
    c.shadowBlur = 0;
  }

  /** 峽谷光環：成績面板與下一環的方位 */
  challenge(t, { challenge, camera, best, mode }, x, y, k) {
    const r = challenge.result, g = challenge.target;
    if (r.state !== 'idle') {
      const title = { running: '峽谷低空路線', finished: '飛完全程', aborted: '已離開路線' }[r.state];
      this.plate(x - 12, y - 24 * k, 232 * k, (r.state === 'running' ? 122 : 146) * k);
      this.text(title, x, y, 15 * k, r.state === 'finished' ? '#7dffb0' : DIM, 'left', 600);
      this.text(`${r.passed} / ${r.total}`, x, y + 34 * k, 30 * k, INK, 'left', 700);
      this.text(`錯過 ${r.missed}`, x + 196 * k, y + 34 * k, 14 * k, r.missed ? CAUTION : DIM, 'right');
      this.text(`時間 ${clock(r.time)}`, x, y + 60 * k, 15 * k);
      this.text(`平均離地 ${Math.round(r.averageAgl)} m　環高 ${challenge.height} m`, x, y + 82 * k, 14 * k);
      if (r.state === 'finished') this.text(best ? `先前最佳 ${best.passed} 環　${clock(best.time)}` : '第一次紀錄', x, y + 108 * k, 13 * k, DIM);
      if (r.state === 'aborted') this.text('飛回入口可重新挑戰', x, y + 108 * k, 13 * k, DIM);
    }
    if (!g) return;
    const o = challenge.group.position;
    this.marker(camera, g.x + o.x, g.y, g.z + o.z, { k, color: '#ffb066', radius: g.radius, visible: (dist, behind) => dist <= 9000 && !(r.state === 'idle' && (behind || (mode === 'cockpit' && dist > 3500))) });
  }

  /** 場景中某一點的方位標記：以攝影機為準投影；在畫面外時貼邊顯示箭頭。座標已減去浮動原點 */
  marker(camera, X, Y, Z, { k, color, radius, name = '', visible }) {
    const c = this.c, m = camera.matrixWorldInverse.elements, e = camera.projectionMatrix.elements;
    const vx = m[0] * X + m[4] * Y + m[8] * Z + m[12], vy = m[1] * X + m[5] * Y + m[9] * Z + m[13], vz = m[2] * X + m[6] * Y + m[10] * Z + m[14];
    const dist = Math.hypot(vx, vy, vz);
    if (visible && !visible(dist, vz > 0)) return;
    const f = Math.max(-vz, 1), sx = (vx * e[0] / f) * this.w / 2, sy = (-vy * e[5] / f) * this.h / 2;
    const limX = this.w * 0.42, limY = this.h * 0.36, off = vz > 0 || Math.abs(sx) > limX || Math.abs(sy) > limY;
    const label = `${name}${dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`}`;
    c.save(); c.strokeStyle = c.fillStyle = color; c.lineWidth = 2;
    if (!off) {
      const R = Math.max(12, (radius * e[5] / f) * this.h / 2 + 8);
      c.translate(this.w / 2 + sx, this.h / 2 + sy);
      if (R < 60) { c.strokeRect(-R, -R, R * 2, R * 2); this.text(label, 0, R + 18 * k, 13 * k, color, 'center', 600); }
    } else {
      const a = Math.atan2(sy, sx), q = Math.min(limX / Math.max(Math.abs(Math.cos(a)), 1e-3), limY / Math.max(Math.abs(Math.sin(a)), 1e-3));
      c.translate(this.w / 2 + Math.cos(a) * q, this.h / 2 + Math.sin(a) * q);
      this.text(label, 0, 26 * k, 13 * k, color, 'center', 600);
      c.rotate(a); c.beginPath(); c.moveTo(15, 0); c.lineTo(-7, -9); c.lineTo(-7, 9); c.fill();
    }
    c.restore();
  }

  /** 運輸機：貨艙門、載重，以及空投目標區的距離、方位與預計落點 */
  cargo(t, { cargo, sim, camera, origin }, x, y, k) {
    const z = cargo.zone, g = cargo.guide, f = cargo.freight, rows = [], count = cargo.pallets.filter((p) => !p.gone).length;
    const door = t.ramp > 0.98 ? ['RAMP OPEN', '#7dffb0'] : t.ramp < 0.01 ? ['RAMP CLOSED', INK] : ['RAMP MOVING', CAUTION];
    rows.push([door[0], 18, t.warnings.rampOverspeed ? WARN : door[1], 700], [t.cargoMass ? `${(t.cargoMass / 1000).toFixed(1)} Tons　${count} 件` : '空艙', 15, INK]);
    if (z && g) {
      const side = Math.abs(g.turn) < 2 ? '對準' : `${g.turn > 0 ? '右轉' : '左轉'} ${Math.round(Math.abs(g.turn))}°`;
      rows.push([`${z.name}　${g.distance > 1000 ? `${(g.distance / 1000).toFixed(1)} km` : `${Math.round(g.distance)} m`}`, 15, '#ff9a5c', 600], [`方位 ${String(Math.round(g.bearing) % 360).padStart(3, '0')}°　${side}`, 14, INK]);
      if (g.miss !== null) {
        const along = Math.round(Math.abs(g.along)), cross = Math.round(Math.abs(g.cross)), why = cargo.releaseBlock(sim);
        rows.push([`預計落點 ${g.along < 0 ? '近' : '遠'} ${along} m、偏${g.cross < 0 ? '左' : '右'} ${cross} m`, 14, g.miss < 80 ? '#7dffb0' : INK]);
        if (g.ready) rows.push(['現在釋放', 20, '#7dffb0', 700]); else if (why && g.distance < (why.startsWith('高度') ? 1500 : 5000)) rows.push([why, 14, CAUTION]);
      }
    }
    const last = cargo.drops.findLast((d) => d.landed && d.distance !== null);
    if (last) rows.push([`落點 ${Math.round(last.distance)} m　${last.score} 分`, 14, last.score >= 50 ? '#7dffb0' : CAUTION, 600]);
    if (cargo.summary) rows.push([`平均 ${cargo.summary.average} 分　送達 ${+cargo.summary.tons.toFixed(1)} 噸`, 14, INK, 600]);
    if (f.state === 'enroute') rows.push([`運送中　貨物完好 ${Math.round(f.integrity)}%`, 14, f.integrity < 100 ? CAUTION : INK]);
    let h = 12 * k; for (const r of rows) h += (r[1] + 8) * k;
    this.plate(x - 12, y - 24 * k, 262 * k, h);
    y -= 24 * k; for (const [s, size, color, weight] of rows) { y += (size + 8) * k; this.text(s, x, y, size * k, color, 'left', weight ?? 500); }
    if (z) this.marker(camera, z.east - origin.x, z.ground, -z.north - origin.z, { k, color: g?.ready ? '#7dffb0' : '#ff9a5c', radius: 80, name: '空投區 ' });
  }

  /** 平滑後的速度變化率（m/s²） */
  rate(t) {
    const dt = t.time - (this._t ?? t.time);
    if (dt > 0 && dt < 0.5) this.accel += ((t.tas - this._v) / dt - this.accel) * Math.min(1, dt * 4); else if (dt !== 0) this.accel = 0;
    this.accel ||= 0; this._t = t.time; this._v = t.tas;
  }

  /** 座艙抬頭顯示器：只畫在玻璃範圍內，符號與外界真實角度對齊，轉頭時留在機首方向；頭盔顯示的數字則跟著視線 */
  headUp(t, { camera, quad, nose, helmet }) {
    if (!quad || (!nose && !helmet) || quad.some((p) => p.behind)) return;
    const { c, h } = this, f = (h / 2) * camera.projectionMatrix.elements[5], G = '#6dffa8';
    const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), u = (y1 - y0) / 100, cx = helmet ? (x0 + x1) / 2 : nose.x;
    c.save(); if (c.shadowBlur) { c.shadowColor = 'rgba(0,20,10,.75)'; c.shadowBlur = 3; }
    c.beginPath(); quad.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.clip();
    if (nose) this.ladder(t, f, nose, G, u * (helmet ? 4.5 : 7.5), (x1 - x0) * (helmet ? 0.7 : 1));
    const s = Math.max(9, Math.min(u * (helmet ? 5 : 9), (x1 - x0) * 0.065)), L = x0 + (x1 - x0) * 0.04, R = x1 - (x1 - x0) * 0.04, y = y0 + (y1 - y0) * 0.36;
    this.text(Math.round(t.eas * KT), L, y, s * 1.15, G, 'left', 700); this.text(`M ${t.mach.toFixed(2)}`, L, y + s * 1.3, s * 0.85, G); this.text(`G ${t.nz.toFixed(1)}`, L, y + s * 2.4, s * 0.85, t.warnings.overG ? WARN : G); this.text(`α ${t.alpha.toFixed(0)}`, L, y + s * 3.5, s * 0.85, t.warnings.stall ? WARN : G);
    this.text(Math.round(t.altitude * FT).toLocaleString('en'), R, y, s * 1.15, G, 'right', 700); this.text(`${t.verticalSpeed >= 0 ? '+' : '−'}${Math.round(Math.abs(t.verticalSpeed) * FT * 60).toLocaleString('en')}`, R, y + s * 1.3, s * 0.85, G, 'right');
    if (t.agl < 1500) this.text(`R ${Math.max(0, Math.round(t.agl * FT)).toLocaleString('en')}`, R, y + s * 2.4, s * 0.85, G, 'right');
    this.text(String(Math.round(t.heading) % 360).padStart(3, '0'), cx, y0 + s * 1.15, s, G, 'center', 700);
    c.restore();
  }

  /** 俯仰梯：寬度依玻璃大小縮放，兩側留給速度與高度 */
  ladder(t, f, nose, INK, size, width) {
    const { c } = this, gap = width * 0.06, out = width * 0.17;
    c.save(); c.translate(nose.x, nose.y);
    c.strokeStyle = INK; c.lineWidth = 1.6;
    // 機首基準
    c.beginPath(); c.moveTo(-16, 0); c.lineTo(-6, 0); c.moveTo(16, 0); c.lineTo(6, 0); c.moveTo(0, -6); c.lineTo(0, -12); c.stroke();
    c.save(); c.rotate(-t.roll * RAD);
    for (let p = -90; p <= 90; p += 5) {
      const d = p - t.pitch;
      if (Math.abs(d) > 26) continue;
      const y = -Math.tan(d * RAD) * f, L = p === 0 ? width * 0.23 : out;
      c.setLineDash(p < 0 ? [8, 6] : []);
      c.beginPath(); c.moveTo(-L, y); c.lineTo(-gap, y); c.moveTo(L, y); c.lineTo(gap, y);
      if (p) { const e = p > 0 ? 7 : -7; c.moveTo(-L, y); c.lineTo(-L, y + e); c.moveTo(L, y); c.lineTo(L, y + e); }
      c.stroke();
      if (p) { this.text(Math.abs(p), -L - 4, y + size * 0.3, size, INK, 'right'); this.text(Math.abs(p), L + 4, y + size * 0.3, size, INK); }
    }
    c.setLineDash([]); c.restore();
    if (t.tas > 20) { // 航跡（機體系：攻角在下、側滑在旁）
      const x = Math.tan(t.beta * RAD) * f, y = Math.tan(t.alpha * RAD) * f;
      c.lineWidth = 2; c.beginPath(); c.arc(x, y, 7, 0, 7); c.moveTo(x - 7, y); c.lineTo(x - 19, y); c.moveTo(x + 7, y); c.lineTo(x + 19, y); c.moveTo(x, y - 7); c.lineTo(x, y - 14); c.stroke();
    }
    c.restore();
  }

  attitude(t, x, y, r) {
    const c = this.c;
    c.save(); c.shadowBlur = 0; c.beginPath(); c.arc(x, y, r, 0, 7); c.clip();
    c.translate(x, y); c.rotate(-t.roll * RAD);
    const s = r / 32, o = t.pitch * s;
    c.fillStyle = 'rgba(40,110,180,.62)'; c.fillRect(-r * 2, -r * 9 + o, r * 4, r * 9);
    c.fillStyle = 'rgba(105,72,38,.68)'; c.fillRect(-r * 2, o, r * 4, r * 9);
    c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-r * 2, o); c.lineTo(r * 2, o); c.stroke();
    c.lineWidth = 1; for (let p = -80; p <= 80; p += 10) if (p) { const yy = o - p * s; if (Math.abs(yy) < r) { c.beginPath(); c.moveTo(-r * 0.24, yy); c.lineTo(r * 0.24, yy); c.stroke(); } }
    c.restore();
    c.strokeStyle = CAUTION; c.lineWidth = 3; c.beginPath(); c.moveTo(x - r * 0.62, y); c.lineTo(x - r * 0.24, y); c.moveTo(x + r * 0.62, y); c.lineTo(x + r * 0.24, y); c.moveTo(x, y - 2); c.lineTo(x, y + 2); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
  }

  /**
   * ILS 進場光框：沿 3° 下滑道每 0.5 浬一個，框的寬高隨距離放大（角度大致固定）
   * 遠處的點依地球曲率下移，與場景著色器一致，才會貼合跑道
   */
  approachBoxes({ nav, camera, origin, mode }) {
    const { c, w, h } = this, f = nav.field, s = nav.state;
    if (s.out < 250 || s.out > 45000) return;
    const m = camera.matrixWorldInverse.elements, e = camera.projectionMatrix.elements, eye = camera.position;
    const project = (right, out, up) => {
      const lz = 100 - AIM + out, X = f.x + right * f.cos - lz * f.sin - origin.x, Z = f.z + right * f.sin + lz * f.cos - origin.z, d2 = (X - eye.x) ** 2 + (Z - eye.z) ** 2;
      const Y = f.elevation + out * Math.tan(GLIDE) + up - d2 / 12742017.6;
      const vz = m[2] * X + m[6] * Y + m[10] * Z + m[14];
      if (vz > -5) return null;
      return [w / 2 + ((m[0] * X + m[4] * Y + m[8] * Z + m[12]) * e[0]) / -vz * w / 2, h / 2 - ((m[1] * X + m[5] * Y + m[9] * Z + m[13]) * e[5]) / -vz * h / 2];
    };
    c.save(); c.shadowBlur = 0;
    const first = Math.floor((s.out - (mode === 'cockpit' ? 1500 : 150)) / 926);
    for (let i = Math.max(0, first - 9); i <= Math.min(first, 30); i++) {
      const out = 500 + i * 926; if (out > s.out - 100) continue;
      const a = 60 + out * 0.0075, b = 26 + out * 0.0036, q = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) => project(x, out, y));
      if (q.some((p) => !p)) continue;
      const near = 1 - (first - i) / 11;
      c.globalAlpha = 0.25 + 0.7 * near; c.strokeStyle = ROUTE; c.lineWidth = 1 + 1.6 * near;
      c.beginPath();
      // 只畫四個角，不遮擋跑道
      q.forEach((p, j) => { const n = q[(j + 1) % 4], v = q[(j + 3) % 4]; c.moveTo(p[0] + (v[0] - p[0]) * 0.28, p[1] + (v[1] - p[1]) * 0.28); c.lineTo(p[0], p[1]); c.lineTo(p[0] + (n[0] - p[0]) * 0.28, p[1] + (n[1] - p[1]) * 0.28); });
      c.stroke();
    }
    c.restore();
  }

  /** 紫紅色航點指針：目的地方位；超出刻度範圍時貼在邊緣並顯示轉向箭頭 */
  routeBug(t, nav, x, y, k, W, px) {
    const c = this.c, s = nav.state, d = ((s.bearing - t.heading + 540) % 360) - 180, X = Math.max(-W + 12, Math.min(W - 12, d * px)), out = Math.abs(d * px) > W - 12;
    c.save(); c.fillStyle = ROUTE; c.translate(x + X, y + 9 * k);
    c.beginPath();
    if (out) { const g = Math.sign(d); c.moveTo(g * 9, 5); c.lineTo(-g * 5, -3); c.lineTo(-g * 5, 13); } else { c.moveTo(0, 14 * k); c.lineTo(-9, 1); c.lineTo(-9, -5); c.lineTo(-4, -5); c.lineTo(0, 0); c.lineTo(4, -5); c.lineTo(9, -5); c.lineTo(9, 1); }
    c.fill(); c.restore();
    this.text(`${nav.arr.id}　${Math.round(s.distance).toLocaleString('en')} NM　方位 ${String(Math.round(s.bearing) % 360).padStart(3, '0')}°`, x, y + 58 * k, 13 * k, ROUTE, 'center', 600);
  }

  heading(t, x, y, k, nav, half = 210) {
    const c = this.c, W = half * k, px = 4.2 * k;
    if (nav?.active) this.plate(x - W, y - 20 * k, W * 2, 86 * k);
    c.save(); c.beginPath(); c.rect(x - W, y - 20 * k, W * 2, 60 * k); c.clip();
    c.strokeStyle = INK; c.lineWidth = 1.4;
    for (let d = Math.ceil((t.heading - 52) / 5) * 5; d < t.heading + 52; d += 5) {
      const X = x + (d - t.heading) * px, big = d % 10 === 0, v = ((d % 360) + 360) % 360;
      c.beginPath(); c.moveTo(X, y + 6 * k); c.lineTo(X, y + (big ? 14 : 10) * k); c.stroke();
      if (d % 30 === 0) this.text({ 0: '北', 90: '東', 180: '南', 270: '西' }[v] ?? String(v).padStart(3, '0'), X, y, 13 * k, INK, 'center');
    }
    c.restore();
    this.text(String(Math.round(t.heading) % 360).padStart(3, '0') + '°', x, y + 40 * k, 18 * k, INK, 'center', 700);
    if (nav?.active && nav.state.bearing !== undefined && !nav.landed) this.routeBug(t, nav, x, y, k, W, px);
    c.fillStyle = INK; c.beginPath(); c.moveTo(x, y + 16 * k); c.lineTo(x - 5, y + 23 * k); c.lineTo(x + 5, y + 23 * k); c.fill();
  }

  /** 讀數底襯，亮背景下仍清楚 */
  plate(x, y, w, h) { const c = this.c; c.save(); c.shadowBlur = 0; c.fillStyle = 'rgba(6,16,22,.40)'; c.beginPath(); c.roundRect(x, y, w, h, 8); c.fill(); c.restore(); }

  /** 觸控：速度與高度排在航向帶兩側，畫面中央與下方全部留給飛機 */
  strip(t, x, route) {
    const L = x - 104, R = x + 104, vs = t.verticalSpeed;
    this.plate(L - 92, 5, 98, 44); this.plate(R - 6, 5, 98, 44);
    this.text(`${Math.round(t.eas * KT)} kt`, L, 25, 18, t.warnings.overspeed ? WARN : INK, 'right', 700);
    this.text(`M ${t.mach.toFixed(2)}`, L, 42, 12, INK, 'right', 600);
    this.text(`${Math.round(t.altitude * FT).toLocaleString()} ft`, R, 25, 18, INK, 'left', 700);
    this.text(t.agl < 1500 ? `離地 ${Math.max(0, Math.round(t.agl))} m` : `升降 ${vs >= 0 ? '+' : '−'}${Math.abs(vs).toFixed(0)} m/s`, R, 42, 12, t.agl < 60 && vs < -6 ? CAUTION : INK, 'left', 600);
    if (!route) this.plate(x - 94, 5, 188, 44);
  }

  speed(t, x, y, k) {
    this.plate(x - 172 * k, y - 42 * k, 204 * k, 128 * k);
    this.text(Math.round(t.eas * KT), x, y, 38 * k, t.warnings.overspeed ? WARN : INK, 'right', 700);
    this.text('kt', x + 6, y, 14 * k, DIM);
    this.text(`Mach ${t.mach.toFixed(t.mach < 10 ? 2 : 1)}`, x, y + 26 * k, 18 * k, INK, 'right', 600);
    this.text(`真空速 ${Math.round(t.tas * 3.6).toLocaleString()} km/h`, x, y + 48 * k, 13 * k, DIM, 'right');
    const a = this.accel * 3.6;
    this.text(`每秒 ${a >= 0 ? '+' : '−'}${Math.abs(a).toFixed(0)} km/h`, x, y + 74 * k, 15 * k, a > 25 ? '#ffb066' : INK, 'right');
  }

  altitude(t, x, y, k) {
    this.plate(x - 12 * k, y - 42 * k, 204 * k, (t.agl < 1500 ? 132 : 102) * k);
    this.text(Math.round(t.altitude * FT).toLocaleString(), x, y, 38 * k, INK, 'left', 700);
    const w = this.c.measureText(Math.round(t.altitude * FT).toLocaleString()).width;
    this.text('ft', x + w + 6, y, 14 * k, DIM);
    this.text(t.altitude < 10000 ? `${Math.round(t.altitude).toLocaleString()} m` : `${(t.altitude / 1000).toFixed(1)} km`, x, y + 26 * k, 18 * k, INK, 'left', 600);
    const vs = t.verticalSpeed;
    this.text(`升降率 ${vs >= 0 ? '+' : '−'}${Math.abs(vs).toFixed(1)} m/s`, x, y + 48 * k, 13 * k, DIM);
    if (t.agl < 1500) this.text(`離地 ${Math.max(0, Math.round(t.agl)).toLocaleString()} m`, x, y + 78 * k, 15 * k, t.agl < 60 && vs < -6 ? CAUTION : INK);
  }

  /** 只有危及飛行安全的警告留在航向帶下方；其餘提示見 cautions() */
  warnings(t, { paused, config }, x, y, k) {
    const w = t.warnings, list = [];
    if (paused) list.push(['已暫停', INK]);
    if (t.structuralFailure) list.push(['結構超限', WARN]);
    if (w.stall) list.push(['失速：鬆桿並推油門', WARN]);
    if (w.overspeed) list.push(['超速', WARN]);
    if (w.overG) list.push(['過載', WARN]);
    if (w.flameout) list.push(['燃油耗盡', WARN]);
    const ground = groundAlert(t, config);
    if (ground) list.unshift(ground === 'PULL_UP' ? ['拉起', WARN] : ['下沉率過大', CAUTION]);
    list.slice(0, 3).forEach(([s, col], i) => this.text(s, x, y + i * 24 * k, 18 * k, col, 'center', 700));
  }
}

export { CockpitHUD as HUD };
