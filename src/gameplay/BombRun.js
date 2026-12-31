/**
 * BombRun.js — 對地轟炸：靶場的地面靶、炸彈落下、落點預測與命中判定（純邏輯，不引用 Three.js 或 DOM）
 *
 * 由 TargetRange 持有，只用於轟炸機。地面靶沿航線一個接一個出現，玩家只需小幅修正方向。
 * 炸彈為點質量模型：重力加上隨空氣密度與速度變化的阻力，沒有導引。
 * 落點預測（CCIP）與實際落下使用同一個 stepBomb，並計入飛機速度、俯衝角、坡度（沿機身彈射）與離艙前的延遲。
 * 引信分兩段：落地瞬間揚起煙塵與衝擊波（blast 事件，同時計分），FUSE 秒後才有火光與黑煙（由畫面處理）。
 *所有數值都是遊戲參數，不對應任何真實武器。
 * 座標與 TargetRange 相同：x 向東、y 向上、z 向南，公尺與秒。
 */
import { airDensity } from './MissileFlight.js';

export const BOMB_ROUND = 240;                      // 一局秒數
export const BOMB = Object.freeze({ drag: 3.4e-5, eject: 3, delay: 0.52, gravity: 9.80665, maxFall: 60 });   // delay：按下到離開彈艙的時間
/** 地面靶：radius 內為命中；分數越高越難 */
export const SITES = Object.freeze({
  circle: { name: '圓形標靶', points: 100, radius: 75, speed: 0, weight: 5 },
  stack: { name: '貨櫃靶', points: 200, radius: 50, speed: 0, weight: 3 },
  mover: { name: '移動靶車', points: 300, radius: 55, speed: 11, weight: 2 },
});
export const FUSE = 0.1;                             // 落地到火光的秒數
export const DIRECT = 0.35, NEAR = 2.2;             // 半徑的 35% 內為正中；2.2 倍內算近失
/** 靶場範圍（試飛場南方的低地）；超出後新的靶會把航線帶回中心 */
export const BOMB_RANGE = Object.freeze({ x: -1000, z: 22000, radius: 9000 });
const AHEAD = 3, SPACING = [4300, 5200], FIRST = 6500, OPEN = 9, KEEP = 24;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.round(a / TAU);

/** 推進一枚炸彈 */
export function stepBomb(b, dt) {
  const k = BOMB.drag * (airDensity(b.y) / 1.225) * Math.hypot(b.vx, b.vy, b.vz), ax = -k * b.vx, ay = -BOMB.gravity - k * b.vy, az = -k * b.vz;
  b.x += (b.vx + ax * dt / 2) * dt; b.y += (b.vy + ay * dt / 2) * dt; b.z += (b.vz + az * dt / 2) * dt;
  b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
}

/** 落點：由目前狀態一路積分到地面；太久沒落地時為 null */
export function predictImpact(from, surface, step = 0.25) {
  const b = { ...from };
  for (let t = 0; t < BOMB.maxFall; t += step) {
    const x = b.x, y = b.y, z = b.z; stepBomb(b, step);
    const g = surface(b.x, b.z);
    if (b.y <= g) { const k = clamp((y - g) / Math.max(y - b.y, 1e-6), 0, 1); return { x: x + (b.x - x) * k, y: g, z: z + (b.z - z) * k, time: t + step * k }; }
  }
  return null;
}

export class BombRun {
  constructor(surface, random, isWater = () => false) { this.surface = surface; this.random = random; this.isWater = isWater; this.reset(); }

  reset() { this.sites = []; this.bombs = []; this.impact = null; this.target = null; this.aim = null; this.focus = null; this.dropped = this.hits = this.missed = 0; this._wait = this._hold = 0; this._id = 0; }

  start(pos, vel) { this.reset(); this._fill(pos, vel); this._choose(); }

  /** 炸彈離開彈艙；vel 已含彈射速度 */
  drop(at, vel) { this.bombs.push({ id: ++this._id, ...at, vx: vel.x, vy: vel.y, vz: vel.z }); this.dropped++; }

  /** 在 base 前方挑一塊平坦的陸地 */
  _site(base, heading, away, kind) {
    const r = this.random, d = SITES[kind], out = Math.hypot(base.x - BOMB_RANGE.x, base.z - BOMB_RANGE.z) > BOMB_RANGE.radius;
    const home = wrap(Math.atan2(BOMB_RANGE.x - base.x, base.z - BOMB_RANGE.z) - heading), bias = out ? clamp(home, -0.2, 0.2) : 0;
    let best = null;
    for (let i = 0; i < 16; i++) {
      const turn = bias + (r() - 0.5) * (out ? 0.16 : 0.32), h = heading + turn, x = base.x + Math.sin(h) * away, z = base.z - Math.cos(h) * away;
      let lo = Infinity, hi = -Infinity, wet = 0;
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const px = x + a * d.radius, pz = z + b * d.radius, y = this.surface(px, pz); lo = Math.min(lo, y); hi = Math.max(hi, y); if (this.isWater(px, pz)) wet++; }
      const cost = hi - lo + hi * 0.05 + wet * 200 + Math.abs(turn - bias) * 15;
      if (!best || cost < best.cost) best = { cost, x, z, h };
    }
    const side = best.h + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.6);                   // 靶車斜向穿過航線
    return { id: ++this._id, kind, radius: d.radius, x: best.x, y: this.surface(best.x, best.z), z: best.z, heading: side, vx: Math.sin(side) * d.speed, vz: -Math.cos(side) * d.speed, course: best.h, passed: false, hit: false, near: false, eta: Infinity };
  }

  _kind() { let pick = this.random() * Object.values(SITES).reduce((s, d) => s + d.weight, 0); for (const k in SITES) if ((pick -= SITES[k].weight) <= 0) return k; return 'circle'; }

  /** 前方隨時保持三個還沒通過的靶 */
  _fill(pos, vel) {
    const live = this.sites.filter((s) => !s.passed);
    while (live.length < AHEAD) {
      const last = live.at(-1), r = this.random, s = last ? this._site(last, last.course, SPACING[0] + (SPACING[1] - SPACING[0]) * r(), this._kind()) : this._site(pos, Math.atan2(vel.x, -vel.z), FIRST, 'circle');
      live.push(s); this.sites.push(s);
    }
  }

  /** 目標相對預測落點的位置：ahead 前後、side 左右（右為正），eta 為還有幾秒該投彈 */
  offset(s, vel) {
    const p = this.impact, v = Math.hypot(vel.x, vel.z) || 1, dx = s.x + s.vx * p.time - p.x, dz = s.z + s.vz * p.time - p.z;
    const ahead = (dx * vel.x + dz * vel.z) / v, side = (dz * vel.x - dx * vel.z) / v;
    return { ahead, side, eta: ahead / v, distance: Math.hypot(dx, dz) };
  }

  _choose() { this.target = this.sites.find((s) => !s.passed && !s.hit) ?? null; }
  next() { const list = this.sites.filter((s) => !s.passed && !s.hit); this.target = list[(list.indexOf(this.target) + 1) % list.length] ?? null; return this.target; }

  /** 需要開艙：接近投彈點，或炸彈剛離開 */
  get prepare() { return !!this.aim && this.aim.eta < OPEN && this.aim.eta > -1.5; }
  /** 現在投彈就會命中 */
  get cue() { return !!this.aim && this.aim.distance <= this.target.radius * 0.8; }

  /**
   * @param {{ pos, vel, release?, active:boolean, wait?:number }} o  release 為炸彈離艙時的速度；wait 為艙門還要幾秒才打開
   * @returns {object[]} 落地事件 { type:'blast', x, y, z, wet, result:'direct'|'hit'|'near'|'', site, distance }；通過而未命中為 { type:'pass' }
   */
  update(dt, { pos, vel, active, wait = 0, release = { x: vel.x, y: vel.y - BOMB.eject, z: vel.z } }) {
    const out = [], sub = Math.max(1, Math.ceil(dt / 0.034)), h = dt / sub;
    // 落點預測每 0.1 秒重算，其間隨飛機平移
    if ((this._wait -= dt) <= 0 || !this.impact) {
      this._wait = 0.1; const T = BOMB.delay + wait;
      this.impact = predictImpact({ x: pos.x + vel.x * T, y: pos.y + vel.y * T - 4, z: pos.z + vel.z * T, vx: release.x, vy: release.y, vz: release.z }, this.surface);
    } else { this.impact.x += vel.x * dt; this.impact.z += vel.z * dt; }
    for (const s of this.sites) if (s.vx || s.vz) { s.x += s.hit ? 0 : s.vx * dt; s.z += s.hit ? 0 : s.vz * dt; s.y = this.surface(s.x, s.z); }

    for (const b of this.bombs) for (let i = 0; i < sub && !b.done; i++) {
      const was = { x: b.x, y: b.y, z: b.z }; stepBomb(b, h);
      const g = this.surface(b.x, b.z); if (b.y > g) continue;
      const k = clamp((was.y - g) / Math.max(was.y - b.y, 1e-6), 0, 1), x = was.x + (b.x - was.x) * k, z = was.z + (b.z - was.z) * k;
      b.done = true; out.push(this._land(x, g, z));
    }
    this.bombs = this.bombs.filter((b) => !b.done);

    this.aim = null;
    if (active) {
      if (this.impact) for (const s of this.sites) { s.eta = this.offset(s, vel).eta; if (!s.passed && s.eta < -1.5) { s.passed = true; } }
      for (const s of this.sites) if (s.eta < -KEEP && !s.hit) { this.missed++; out.push({ type: 'pass' }); }
      this.sites = this.sites.filter((s) => s.eta >= -KEEP);
      this._fill(pos, vel);
      if (!this.target || this.target.passed || this.target.hit || !this.sites.includes(this.target)) this._choose();
      if (this.target && this.impact) this.aim = this.offset(this.target, vel);
    }
    this._look(dt);
    return out;
  }

  _land(x, y, z) {
    let best = null, distance = Infinity;
    for (const s of this.sites) { const d = Math.hypot(s.x - x, s.z - z); if (!s.hit && d / s.radius < distance) { distance = d / s.radius; best = s; } }
    const e = { type: 'blast', x, y, z, wet: this.isWater(x, z), result: '', site: null, distance: 0 };
    this._blast = { x, y, z }; this._hold = 2.2;
    if (!best || distance > NEAR) return e;
    e.site = best; e.distance = distance * best.radius; e.result = distance <= DIRECT ? 'direct' : distance <= 1 ? 'hit' : best.near ? '' : 'near';
    if (distance <= 1) { best.hit = true; this.hits++; } else best.near = true;
    return e;
  }

  /** 瞄準視角注視的地面位置：平時為預測落點，投彈後看著炸彈落地 */
  _look(dt) {
    this._hold = Math.max(0, this._hold - dt);
    const b = this.bombs[0];
    if (this._hold > 0) this.focus = { key: 'blast', ...this._blast };
    else if (b) { if (this._fall?.id !== b.id) this._fall = { id: b.id, at: predictImpact(b, this.surface) }; this.focus = this._fall.at && { key: b.id, ...this._fall.at }; } else this.focus = this.impact && { key: 'aim', x: this.impact.x, y: this.impact.y, z: this.impact.z };
  }
}
