/**
 * groundTraffic.js — 滑行客機的路徑與交通規則（純邏輯，不引用 Three.js，可在 Node 測試）
 *
 * 座標為機場局部座標（航廈側為 +x，跑道沿 -z）。循環：
 *   停機位 → 後推 → 平行滑行道 → 跑道等待點（玩家使用跑道時停等）→ 起飛 → 稍後由跑道遠端脫離 → 滑回停機坪
 */
const KT = 0.514444, TAXI = 15 * KT, RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ───────── 滑行邏輯 ───────── */

/** 折線 → 圓角路徑，每 3 m 一點：{ x, z, h（行進方向，0 為 -z、向 +x 為正）, s } */
export function smoothPath(points, radius = 42) {
  const raw = [];
  const line = (a, b) => { const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let i = 0; i < n; i++) raw.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]); };
  let from = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], a = points[i - 1], b = points[i + 1], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), r = Math.min(radius, la * 0.48, lb * 0.48);
    const u = [p[0] + ((a[0] - p[0]) * r) / la, p[1] + ((a[1] - p[1]) * r) / la], v = [p[0] + ((b[0] - p[0]) * r) / lb, p[1] + ((b[1] - p[1]) * r) / lb];
    line(from, u);
    const n = Math.max(4, Math.round((r * 1.6) / 3));
    for (let k = 0; k < n; k++) { const t = k / n, m = 1 - t; raw.push([m * m * u[0] + 2 * m * t * p[0] + t * t * v[0], m * m * u[1] + 2 * m * t * p[1] + t * t * v[1]]); }
    from = v;
  }
  line(from, points.at(-1)); raw.push(points.at(-1));
  let s = 0;
  return raw.map((p, i) => {
    const a = raw[Math.max(0, i - 1)], b = raw[Math.min(raw.length - 1, i + 1)];
    if (i) s += Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]);
    return { x: p[0], z: p[1], h: Math.atan2(b[0] - a[0], a[1] - b[1]), s };
  });
}

function along(path, s, out) {
  const n = path.length - 1, k = clamp((s / path[n].s) * n, 0, n), i = Math.min(n - 1, Math.floor(k));
  let j = i; while (j < n - 1 && path[j + 1].s < s) j++; while (j > 0 && path[j].s > s) j--;
  const a = path[j], b = path[j + 1], t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
  out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t; out.h = a.h + wrap(b.h - a.h) * t;
  return out;
}

class TaxiPlane {
  constructor(traffic, gate, livery, scale) { this.t = traffic; this.gate = gate; this.livery = livery; this.scale = scale; this.x = this.z = this.h = this.y = this.pitch = this.v = 0; this.visible = true; this.wait = 0; }

  begin(phase, s = 0) {
    const { t: T, gate: g } = this;
    this.phase = phase; this.s = s; this.wait = 0;
    this.path = {
      parked: () => T.park(g, this.scale), push: () => smoothPath([[T.park(g, this.scale)[0].x, g.z], [T.lane, g.z], [T.lane, g.z - 70]], 50),
      out: () => smoothPath([[T.lane, g.z - 70], [T.lane, T.exit], [T.taxiway, T.exit], [T.taxiway, T.head], [T.hold, T.head]]),
      line: () => smoothPath([[T.hold, T.head], [0, T.head], [0, T.head - 90]], 60),
      roll: () => [{ x: 0, z: T.head - 90, h: 0, s: 0 }, { x: 0, z: T.head - 30000, h: 0, s: 29910 }],
      in: () => smoothPath([[T.hold * 0.55, T.far], [T.taxiway, T.far], [T.taxiway, T.entry], [T.lane, T.entry], [T.lane, g.z], [T.park(g, this.scale)[0].x, g.z]]),
      away: () => T.park(g, this.scale),
    }[phase]();
    this.visible = phase !== 'away';
    if (phase !== 'roll') this.v = Math.min(this.v, TAXI);
    this.y = this.pitch = 0;
    if (phase === 'parked') Object.assign(this, { x: this.path[0].x, z: g.z, h: Math.PI / 2, v: 0 }); else if (phase !== 'away') this._place();
  }

  _place() { const p = along(this.path, this.s, (this._p ??= {})); this.x = p.x; this.z = p.z; this.h = this.phase === 'push' ? wrap(p.h + Math.PI) : p.h; }

  update(dt) {
    const T = this.t, end = this.path.at(-1).s;
    this.wait += dt;
    if (this.phase === 'parked') { if (this.wait > 45 + this.gate.i * 6) this.begin('push'); return; }
    if (this.phase === 'away') { if (this.wait > 50 && !T.runwayBusy && !T.watched(T.hold, T.far)) this.begin('in'); return; }
    if (this.phase === 'roll') {
      this.v = Math.min(95, this.v + 2.1 * dt); this.s += this.v * dt;
      if (this.v > 76) { this.pitch = Math.min(0.16, this.pitch + 0.045 * dt); this.y += Math.max(0, this.pitch - 0.04) * this.v * 0.85 * dt; }
      this._place();
      if (this.s > 14000) this.begin('away');
      return;
    }
    // 停止點：路徑終點，或前方的障礙（其他飛機、玩家）
    let room = end - this.s, cap = this.phase === 'push' ? 1.6 : TAXI;
    const gap = T.ahead(this); if (gap < 260) room = Math.min(room, gap - 112 * (0.5 + this.scale / 2));
    const turn = Math.abs(wrap(along(this.path, Math.min(end, this.s + 24), {}).h - along(this.path, this.s, {}).h));
    if (turn > 0.15) cap = Math.min(cap, 4.5);
    const target = Math.min(cap, Math.sqrt(Math.max(0, 2 * 0.45 * (room - 1))));
    this.v += clamp(target - this.v, -1.2 * dt, 0.5 * dt);
    this.s = Math.min(end, this.s + this.v * dt);
    this._place();
    if (end - this.s < 1.6) {
      if (this.phase === 'push') { if (this.wait > end / 1.6 + 12) this.begin('out'); }
      else if (this.phase === 'out') { this.v = 0; this.holding = (this.holding ?? 0) + dt; if (this.holding > 14 && !T.runwayBusy) { this.holding = 0; this.begin('line'); } }
      else if (this.phase === 'line') { if (!T.runwayBusy) this.begin('roll'); }
      else if (this.phase === 'in') this.begin('parked');
    }
  }
}

export class GroundTraffic {
  /** @param {{ zStart:number, zEnd:number, gates:{x,z}[] }} layout 取自 AirportBuilder */
  constructor(layout, { taxi = 3 } = {}) {
    this.head = layout.zStart - 20; this.far = layout.zEnd + 20;
    this.taxiway = 193; this.lane = 430; this.hold = 110; this.exit = -1500; this.entry = Math.max(-2700, this.far);
    this.gates = layout.gates.map((g, i) => ({ ...g, i }));
    this.player = null; this.runwayBusy = true;
    const home = [9, 5, 1].filter((i) => i < this.gates.length).slice(0, taxi);       // 滑行機各自的停機位
    this.planes = home.map((i, k) => new TaxiPlane(this, this.gates[i], k, [1, 0.62, 0.86][k]));
    this.free = new Set(home);
    // 開場：一架接近等待點、一架在滑行道中段、一架剛脫離跑道
    this.planes.forEach((p, k) => { p.begin(k === 2 ? 'in' : 'out'); const end = p.path.at(-1).s; p.s = k === 0 ? end - 420 : k === 1 ? end - 1150 : 90; p.v = TAXI; p._place(); });
  }

  /** 停機位置：機鼻對齊停止線 */
  park(g, scale) { return [{ x: g.x - 35 * scale, z: g.z, h: Math.PI / 2, s: 0 }]; }

  watched(x, z) { const p = this.player; return !!p && Math.hypot(p.x - x, p.z - z) < 2500 && p.height < 1500; }

  /** 正前方最近障礙的距離（m） */
  ahead(me) {
    const dir = me.phase === 'push' ? wrap(me.h + Math.PI) : me.h, sx = Math.sin(dir), cz = -Math.cos(dir);
    let best = Infinity;
    const test = (o) => { const dx = o.x - me.x, dz = o.z - me.z, f = dx * sx + dz * cz, side = Math.abs(dx * cz - dz * sx); if (f > 0 && side < 34 + f * 0.12) best = Math.min(best, f); };
    for (const o of this.planes) if (o !== me && o.visible && o.y < 5 && o.phase !== 'parked') test(o);
    if (this.player && this.player.height < 20) test(this.player);
    return best;
  }

  /** @param {{x,z,height}|null} player 玩家在機場局部座標的位置；height 為離機場標高 */
  update(dt, player) {
    this.player = player;
    const p = player;
    // 玩家在跑道上、起飛爬升中，或在五邊進場時，跑道都視為使用中
    this.runwayBusy = !!p && p.height < 900 && Math.abs(p.x) < (p.height < 25 ? 90 : 3000) && p.z < 15000 && p.z > this.far - 3500;
    for (const o of this.planes) o.update(dt);
  }
}
