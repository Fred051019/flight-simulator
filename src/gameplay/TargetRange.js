/**
 * TargetRange.js — 武器與靶機射擊模式：靶機、機砲、追蹤飛彈與計分（純邏輯，不引用 Three.js 或 DOM）
 *
 * 所有數值都是為了好玩而設定的遊戲參數，不對應任何真實武器。各機型的掛載不同（config/WeaponLayouts.js），
 * 彈艙與離機程序由 WeaponSystem 處理；飛彈點火後才由這裡接手飛行。
 * 沒有開始靶機射擊時也能開火：沒有目標，飛彈直飛，不消耗彈藥。
 * 轟炸機不打靶機，改玩對地轟炸：計時、連擊與計分在這裡，地面靶與炸彈見 BombRun.js（range.bombing）。
 * 座標與畫面相同：x 向東、y 向上、z 向南，單位為公尺與秒（絕對座標，未減浮動原點）。
 *
 * 用法：range.setAircraft(config) → range.start(sim) → 每幀 range.update(dt, sim, { gun }) → 回傳事件
 *   事件 type：bay（艙門開始開或關妥）、release（推離機身）、launch（點火）、impact（撞地）、hit、kill、locked、reload、low（剩 10 秒）、finish；轟炸另有 drop（離開彈艙）、blast（落地）
 */
import { WeaponSystem } from './WeaponSystem.js';
import { BOMB_ROUND, BombRun, SITES } from './BombRun.js';
import { isBomber } from '../config/WeaponLayouts.js';

export const ROUND = 180;                       // 一局秒數
export const GUN = Object.freeze({ rounds: 400, interval: 0.05, reload: 4, speed: 1100, life: 1.8, radius: 12, assist: 0.045, damage: 1 });
/** lrm 中程：射程遠、速度快；srm 短程：鎖定範圍寬、鎖得快、轉彎靈活。accel 為點火後加速到全速的加速度 */
export const MISSILES = Object.freeze({
  lrm: Object.freeze({ range: 9000, cone: 0.5, lockTime: 1.1, boost: 400, minSpeed: 600, turn: 1.3, life: 20, radius: 16 }),
  srm: Object.freeze({ range: 3500, cone: 0.95, lockTime: 0.5, boost: 320, minSpeed: 480, turn: 2.4, life: 9, radius: 16 }),
});
export const LAUNCH = Object.freeze({ gap: 0.4, kick: 22, accel: 700, freeLife: 6 });
/** 靶機種類：分數越高越靈活 */
export const DRONES = Object.freeze({
  basic: { name: '標準靶機', points: 100, hp: 5, speed: 1, turn: 0.03, weight: 5 },
  weaver: { name: '迴避靶機', points: 200, hp: 5, speed: 1.05, turn: 0.14, weight: 3 },
  sprint: { name: '高速靶機', points: 300, hp: 4, speed: 1.3, turn: 0.05, weight: 2 },
});
const ACTIVE = 4, COMBO_TIME = 12, MAX_COMBO = 5, FLOOR = 250, LOST = 11000;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a) => Math.hypot(a.x, a.y, a.z);
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const unit = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const angle = (a, b) => Math.acos(clamp(dot(a, b) / ((len(a) * len(b)) || 1), -1, 1));

/** 以四元數旋轉向量 */
export function rotate(q, x, y, z) {
  const a = 2 * (q.y * z - q.z * y), b = 2 * (q.z * x - q.x * z), c = 2 * (q.x * y - q.y * x);
  return { x: x + q.w * a + q.y * c - q.z * b, y: y + q.w * b + q.z * a - q.x * c, z: z + q.w * c + q.x * b - q.y * a };
}

/** 單位向量 from 朝 to 轉動，最多 max 弧度 */
export function turnToward(from, to, max) {
  const a = angle(from, to);
  if (a <= max || a < 1e-6) return unit(to);
  if (a > 3.1) return unit({ x: from.x - from.z * max, y: from.y + 0.01, z: from.z + from.x * max });      // 正後方：先往旁邊轉
  const k = Math.sin(max) / Math.sin(a), h = Math.sin(a - max) / Math.sin(a), t = unit(to);
  return unit({ x: from.x * h + t.x * k, y: from.y * h + t.y * k, z: from.z * h + t.z * k });
}

/** 線段 p→p+d 與原點的最近距離 */
export function segmentDistance(p, d) {
  const l = dot(d, d), t = l > 0 ? clamp(-dot(p, d) / l, 0, 1) : 0;
  return Math.hypot(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t);
}

/** 預瞄點：砲彈由 origin 以 shooter + speed 射出時，與等速目標相遇的位置；追不上則為 null */
export function leadPoint(origin, shooter, target, speed) {
  const r = sub(target, origin), v = { x: target.vx - shooter.x, y: target.vy - shooter.y, z: target.vz - shooter.z };
  const a = dot(v, v) - speed * speed, b = 2 * dot(r, v), c = dot(r, r), d = b * b - 4 * a * c;
  if (d < 0 || Math.abs(a) < 1e-6) return null;
  const t = (-b - Math.sqrt(d)) / (2 * a);
  return t > 0 ? { x: target.x + v.x * t, y: target.y + v.y * t, z: target.z + v.z * t, time: t } : null;
}

/** 民航機與運輸機沒有武器；由機型設定檔的 armed 決定 */
export const isArmed = (config) => !!config?.armed;

export class TargetRange {
  /** @param {(x:number, z:number)=>number} surface 地表或水面高度 @param {()=>number} random @param {(x:number, z:number)=>boolean} [isWater] */
  constructor(surface = () => 0, random = Math.random, isWater) { this.surface = surface; this.random = random; this.isWater = isWater; this.config = null; this.bombing = null; this.weapons = new WeaponSystem(); this.stop(); }

  setAircraft(config) { this.config = config; this.weapons.setAircraft(config); this.bombing = this.armed && isBomber(config.id) ? new BombRun(this.surface, this.random, this.isWater) : null; this.stop(); }
  get armed() { return isArmed(this.config); }
  /** 計時進行中 */
  get active() { return this.state === 'running'; }

  stop() { this.state = 'idle'; this.reason = ''; this._clear(); }

  _clear() {
    this.time = this.bombing ? BOMB_ROUND : ROUND; this.score = 0; this.kills = 0; this.combo = 0; this.comboLeft = 0; this.best = null;
    this.shots = 0; this.hits = 0; this.launched = 0;
    this.drones = []; this.bullets = []; this.missiles = [];
    this.rounds = GUN.rounds; this.reloading = 0; this.gap = 0; this.cool = 0; this.recent = 0; this.weapons.reset();
    this.firing = false; this.target = null; this.locks = { lrm: 0, srm: 0, bomb: 0 }; this.bombing?.reset(); this.lead = null; this.muzzle = null; this._id = 0; this._events = []; this._warned = false;
  }

  start(sim) {
    if (!this.armed) return false;
    this._clear(); this.state = 'running'; this.reason = '';
    this._read(sim);
    if (this.bombing) { this.bombing.start(this.pos, this.vel); return true; }
    for (let i = 0; i < ACTIVE; i++) this._spawn(i === 0);
    this.target = this.drones[0];
    return true;
  }

  /** 讀取飛機的位置、姿態與速度 */
  _read(sim) {
    const { position: p, quaternion: q } = (this._pose = sim.getThreePose(null, this._pose)), v = sim.x;
    this.pos = { ...p }; this.q = q; this.vel = { x: v[4], y: -v[5], z: -v[3] }; this.speed = len(this.vel);
    this.nose = rotate(q, 0, 0, -1);
  }

  /** 機體座標（右、上、前）→ 世界座標 */
  _mount(right, up, ahead) { const r = rotate(this.q, right, up, -ahead); return { x: this.pos.x + r.x, y: this.pos.y + r.y, z: this.pos.z + r.z }; }

  /** 在前方扇形內放出一架靶機；easy 時放在正前方，讓玩家一開始就看得到 */
  _spawn(easy) {
    const r = this.random, base = clamp(this.speed * 0.62, 85, 420);
    let pick = r() * Object.values(DRONES).reduce((s, d) => s + d.weight, 0), kind = 'basic';
    if (!easy) for (const k in DRONES) if ((pick -= DRONES[k].weight) <= 0) { kind = k; break; }
    const nose = Math.atan2(this.nose.x, -this.nose.z), bearing = nose + (easy ? 0.06 : (r() - 0.5) * 1.3), away = (easy ? 1800 : 2600 + 2600 * r()) * clamp(this.speed / 260, 0.75, 2.2);
    const x = this.pos.x + Math.sin(bearing) * away, z = this.pos.z - Math.cos(bearing) * away;
    const d = { id: ++this._id, kind, x, z, y: Math.max(this.pos.y + (easy ? 60 : (r() - 0.5) * 700), this.surface(x, z) + FLOOR * 1.6), heading: bearing + (easy ? 0 : (r() - 0.5) * 1.8), climb: 0, bank: 0, hp: DRONES[kind].hp, age: r() * 10, speed: base * DRONES[kind].speed, wave: r() * 6.28 };
    d.level = d.y;
    this._steer(d, 0);
    this.drones.push(d);
    return d;
  }

  _steer(d, dt) {
    const k = DRONES[d.kind];
    d.age += dt;
    const turn = k.turn * Math.sin(d.age * (d.kind === 'weaver' ? 0.55 : 0.22) + d.wave);
    d.heading += turn * dt; d.bank += (clamp(turn * 6, -1.1, 1.1) - d.bank) * Math.min(1, dt * 2);
    // 保持高度，前方地形升高時提早爬升
    const fx = Math.sin(d.heading), fz = -Math.cos(d.heading);
    if ((d.look = (d.look ?? 0) - dt) <= 0) { d.look = 0.5; let top = -Infinity; for (const s of [0, 4, 9]) top = Math.max(top, this.surface(d.x + fx * d.speed * s, d.z + fz * d.speed * s)); d.floor = top + FLOOR; }
    const want = Math.max(d.level + 60 * Math.sin(d.age * 0.3 + d.wave), d.floor);
    d.climb += (clamp((want - d.y) * 0.25, -25, d.speed * 0.4) - d.climb) * Math.min(1, dt * 1.5);
    d.vx = fx * d.speed; d.vz = fz * d.speed; d.vy = d.climb;
    d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
  }

  /** 切換到下一架靶機：由機首方向最近的開始 */
  next() {
    if (this.active && this.bombing) return this.bombing.next();
    if (!this.active || !this.drones.length) return null;
    const list = [...this.drones].sort((a, b) => this._off(a) - this._off(b)), i = list.indexOf(this.target);
    this.target = list[(i + 1) % list.length]; this._unlock();
    return this.target;
  }
  _off(d) { return angle(this.nose, sub(d, this.pos)); }

  _unlock() { this.locks.lrm = this.locks.srm = this.locks.bomb = 0; }
  /** 兩種飛彈之中較快鎖定的進度 */
  get lock() { return Math.max(...this.weapons.kinds.map((k) => this.locks[k]), 0); }

  /** 發射一枚飛彈（lrm 中程、srm 短程）或投下一枚炸彈（bomb）；不能發射時回傳原因 */
  launch(kind = 'lrm') {
    const w = this.weapons, name = w.name(kind);
    if (!this.armed) return '這架飛機沒有武器';
    if (!w.max(kind)) return `這架飛機沒有掛載 ${name}`;
    if (this.grounded) return kind === 'bomb' ? '離地後才能投彈' : '離地後才能發射';
    if (!w.count(kind)) return this.active ? `${name} 補充中，${Math.ceil(w.refill[kind])} 秒` : '';
    if (this.gap > 0) return '';
    if (this.active && kind !== 'bomb' && this.locks[kind] < 1) return this.target ? `${name} 尚未鎖定：把靶機保持在前方` : '沒有目標';
    w.launch(kind, { target: this.active ? this.target : null, free: !this.active });
    this.launched++; this.gap = LAUNCH.gap; this.recent = 6;
    return null;
  }

  /** 發動機點火：由離機動畫的終點開始飛行 */
  _ignite({ kind, pos: [x, y, z], data }) {
    const m = MISSILES[kind], at = this._mount(x, y, -z);
    if (kind === 'bomb') { this.bombing.drop(at, this.vel); this._events.push({ type: 'drop' }); return; }
    // 離機期間目標已被擊落：改追目前的目標
    const target = data.free ? null : this.drones.includes(data.target) ? data.target : this.target && this._off(this.target) < m.cone ? this.target : null;
    this.missiles.push({ id: ++this._id, kind, ...at, dir: { ...this.nose }, speed: this.speed + LAUNCH.kick, full: Math.max(m.minSpeed, this.speed + m.boost), life: data.free ? LAUNCH.freeLife : m.life, target, free: data.free });
    this._events.push({ type: 'launch', kind });
  }
  _events = [];

  _damage(d, amount, by) {
    if (d.hp <= 0) return;
    d.hp -= amount;
    if (d.hp > 0) { this._events.push({ type: 'hit', x: d.x, y: d.y, z: d.z }); return; }
    this.combo = this.comboLeft > 0 ? Math.min(MAX_COMBO, this.combo + 1) : 1; this.comboLeft = COMBO_TIME;
    const points = DRONES[d.kind].points * this.combo;
    this.score += points; this.kills++;
    this._events.push({ type: 'kill', by, points, combo: this.combo, kind: d.kind, x: d.x, y: d.y, z: d.z, vx: d.vx, vy: d.vy, vz: d.vz });
  }

  _gun(dt, trigger) {
    if (this.reloading > 0 && (this.reloading -= dt) <= 0) { this.reloading = 0; this.rounds = GUN.rounds; }
    this.firing = trigger && !this.reloading && !this.grounded;
    this.cool = Math.max(this.firing ? -dt : 0, this.cool - dt);
    const t = this.target, L = this.config.geometry.length;
    this.muzzle = this._mount(0, -L * 0.045, L * 0.42);
    this.lead = t ? leadPoint(this.muzzle, this.vel, t, GUN.speed) : null;
    if (this.lead && this.lead.time > GUN.life) this.lead = null;
    while (this.firing && this.cool <= 0) {
      this.cool += GUN.interval;
      let aim = this.nose;
      if (this.lead) { const to = unit(sub(this.lead, this.muzzle)); if (angle(aim, to) < GUN.assist) aim = to; }      // 準星夠近時輕微修正
      const s = 0.004, j = () => (this.random() - 0.5) * s;
      this.bullets.push({ ...this.muzzle, vx: this.vel.x + (aim.x + j()) * GUN.speed, vy: this.vel.y + (aim.y + j()) * GUN.speed, vz: this.vel.z + (aim.z + j()) * GUN.speed, life: GUN.life });
      this.shots++;
      if (!--this.rounds) { this.reloading = GUN.reload; this.firing = false; this._events.push({ type: 'reload' }); }
    }
  }

  /** 目標已消失時改選機首方向最近的靶機 */
  _pick() {
    if (this.target && this.drones.includes(this.target)) return;
    this._unlock(); this.lead = null; this.target = [...this.drones].sort((a, b) => this._off(a) - this._off(b))[0] ?? null;
  }

  _track(dt) {
    const t = this.target, was = this.lock, off = t ? this._off(t) : 0, away = t ? len(sub(t, this.pos)) : 0;
    for (const k of this.weapons.kinds) {
      const m = MISSILES[k], seen = t && !this.grounded && off < m.cone && away < m.range;
      this.locks[k] = clamp(this.locks[k] + (seen ? dt / m.lockTime : -dt * 2), 0, 1);
    }
    if (this.lock >= 1 && was < 1) this._events.push({ type: 'locked' });
  }

  /** 砲彈與飛彈：以相對靶機的位移判定，高速時也不會穿過 */
  _fly(dt) {
    for (const b of this.bullets) {
      b.life -= dt;
      for (const d of this.drones) {
        if (d.hp <= 0 || segmentDistance(sub(b, d), { x: (b.vx - d.vx) * dt, y: (b.vy - d.vy) * dt, z: (b.vz - d.vz) * dt }) > GUN.radius) continue;
        b.life = 0; this.hits++; this._damage(d, GUN.damage, 'gun'); break;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    }
    for (const m of this.missiles) {
      m.life -= dt; m.speed = Math.min(m.full, m.speed + LAUNCH.accel * dt);
      const k = MISSILES[m.kind], t = m.target?.hp > 0 && this.drones.includes(m.target) ? m.target : null;
      if (t) {
        m.dir = turnToward(m.dir, sub(t, m), k.turn * dt);
        const v = { x: (m.dir.x * m.speed - t.vx) * dt, y: (m.dir.y * m.speed - t.vy) * dt, z: (m.dir.z * m.speed - t.vz) * dt };
        if (segmentDistance(sub(m, t), v) < k.radius) { m.life = 0; m.hit = true; this._damage(t, 99, 'missile'); }
      } else if (!m.free) m.life = Math.min(m.life, 1.2);                               // 目標已消失：短暫直飛後結束
      m.x += m.dir.x * m.speed * dt; m.y += m.dir.y * m.speed * dt; m.z += m.dir.z * m.speed * dt;
      if (!m.hit && m.y < this.surface(m.x, m.z)) { m.life = 0; this._events.push({ type: 'impact', x: m.x, y: this.surface(m.x, m.z), z: m.z, vx: 0, vy: 0, vz: 0 }); }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    this.missiles = this.missiles.filter((m) => m.life > 0);
  }

  /** 炸彈落地與計分；連擊為連續命中的靶數，漏掉一個就中斷 */
  _bombs(dt) {
    const was = this.locks.bomb;
    for (const e of this.bombing.update(dt, { pos: this.pos, vel: this.vel, active: this.active })) {
      if (e.type === 'pass') { this.combo = 0; continue; }
      if (e.result === 'direct' || e.result === 'hit') {
        this.combo = Math.min(MAX_COMBO, this.combo + 1); this.kills++;
        e.points = SITES[e.site.kind].points * (e.result === 'direct' ? 1.5 : 1) * this.combo; e.combo = this.combo;
      } else if (e.result === 'near') e.points = SITES[e.site.kind].points / 4;
      this.score += e.points ?? 0; this._events.push(e);
    }
    this.locks.bomb = this.active && this.bombing.cue ? 1 : 0;
    if (this.locks.bomb && !was) this._events.push({ type: 'locked' });
  }

  /** 彈艙與離機程序；點火的飛彈交給 _fly */
  _weapons(dt, bay, sim) {
    this.gap = Math.max(0, this.gap - dt);
    const { fired, events } = this.weapons.update(dt, { manual: bay, ramp: sim.telemetry.ramp ?? 0, free: !this.active, prepare: this.active && !!this.bombing?.prepare });
    this._events.push(...events);
    for (const f of fired) this._ignite(f);
  }

  /**
   * @param {{ gun?:boolean, bay?:boolean }} control  bay 為手動開啟彈艙
   * @returns {object[]} 本幀事件
   */
  update(dt, sim, { gun = false, bay = false } = {}) {
    if (!this.armed) { this.firing = false; return []; }
    this._read(sim);
    this.grounded = sim.telemetry.onGround;
    if (!this.active) {
      if (sim.crashed) { this.firing = false; this.weapons.reset(); return this._events.splice(0); }
      if (dt > 0) { this.recent = (gun && !this.bombing) || bay || this.weapons.openness > 0 ? 6 : Math.max(0, this.recent - dt); this._weapons(dt, bay, sim); if (this.bombing) this._bombs(dt); else { this._gun(dt, gun); this._fly(dt); } }
      return this._events.splice(0);
    }
    if (sim.crashed) this._finish('crash');
    else if (dt > 0) {
      this.time = Math.max(0, this.time - dt);
      if (this.bombing) { this._weapons(dt, bay, sim); this._bombs(dt); this._clock(); return this._events.splice(0); }
      this.comboLeft = Math.max(0, this.comboLeft - dt); if (!this.comboLeft) this.combo = 0;
      for (const d of this.drones) this._steer(d, dt);
      this._track(dt); this._weapons(dt, bay, sim); this._gun(dt, gun); this._fly(dt);
      // 被擊落或飛得太遠的靶機由新的遞補
      this.drones = this.drones.filter((d) => d.hp > 0 && len(sub(d, this.pos)) < Math.max(LOST, this.speed * 25));
      while (this.drones.length < ACTIVE) this._spawn(false);
      this._pick();
      this._clock();
    }
    return this._events.splice(0);
  }

  _clock() {
    if (this.time <= 10 && !this._warned) { this._warned = true; this._events.push({ type: 'low' }); }
    if (this.time <= 0) this._finish('time');
  }

  _finish(reason) {
    this.state = 'finished'; this.reason = reason; this.firing = false;
    this.bullets = []; this.missiles = []; this.drones = []; this.target = this.lead = null; this._unlock(); this.weapons.reset();
    if (this.bombing) Object.assign(this.bombing, { sites: [], bombs: [], target: null, aim: null });
    this._events.push({ type: 'finish', reason, score: this.score, kills: this.kills });
  }

  /** 機砲或投彈的命中率（0～1） */
  get accuracy() { if (this.bombing) return this.bombing.dropped ? this.bombing.hits / this.bombing.dropped : 0; return this.shots ? this.hits / this.shots : 0; }
}
