/**
 * CarrierOps.js — 「雲脊號」的起降作業：攔截索、甲板牽引、升降機、磁軌彈射、碰撞判定（不引用 Three.js）
 *
 * 飛行與滑行完全由 FlightPhysicsEngine 計算；攔截索與彈射器以外力作用在機體上（sim.external）。
 * 只有牽引車拖行時飛機不受自身動力影響，由 tow() 沿路徑移動，機輪仍貼在甲板與升降機上。
 *
 * state：free 自由、trap 攔截中、held 已攔停、tow 牽引中、ready 在彈射位待命、stroke 彈射中
 */
import { CATAPULTS, LAUNCH_Y, LIFT, RUNWAY, WIRES } from './carrierDeck.js';
import { sampleAtmosphere } from '../physics/FlightPhysicsEngine.js';

const G = 9.80665, RAD = 180 / Math.PI, LANE = CATAPULTS[1];
const TOW_DECK = 8, TOW_HANGAR = 12;                       // 牽引速度（m/s）
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 能使用攔截索、升降機與彈射器的機型：尺寸放得進升降機，起落架承受得了無平飄的觸地 */
export const canOperate = (c) => c.category !== 'airliner' && c.geometry.wingSpan < 20 && c.geometry.length < LIFT.length - 4 && c.gear.maxSink > 5;

/** 離艦所需空速：以目前重量、海拔與起飛襟翼計，對失速速度保留約 40% 餘裕 */
export function flyingSpeed(c, mass, altitude, flaps = 0.5) {
  const cl = c.aero.clAlpha * c.aero.alphaStall * 0.62 + c.devices.flaps.dCl * flaps * 0.6;
  return Math.sqrt((2 * mass * G) / (sampleAtmosphere(altitude).density * c.geometry.wingArea * cl)) * 1.15;
}

/** 過點的向心 Catmull-Rom 曲線，回傳等距取樣點 [x, z][] */
function smoothPath(p, step = 0.5) {
  const out = [], P = [[2 * p[0][0] - p[1][0], 2 * p[0][1] - p[1][1]], ...p, [2 * p.at(-1)[0] - p.at(-2)[0], 2 * p.at(-1)[1] - p.at(-2)[1]]], dist = (a, b) => Math.max(1e-3, Math.hypot(a[0] - b[0], a[1] - b[1]));
  for (let i = 1; i < P.length - 2; i++) {
    const [a, b, c, d] = P.slice(i - 1, i + 3), t1 = Math.sqrt(dist(a, b)), t2 = t1 + Math.sqrt(dist(b, c)), t3 = t2 + Math.sqrt(dist(c, d)), n = Math.max(1, Math.ceil(dist(b, c) / step));
    for (let k = 0; k < n; k++) {
      const t = t1 + ((t2 - t1) * k) / n, m = (u, v, s, e) => [0, 1].map((j) => (u[j] * (e - t) + v[j] * (t - s)) / (e - s));
      const A = m(a, b, 0, t1), B = m(b, c, t1, t2), C = m(c, d, t2, t3);
      out.push(m(m(A, B, 0, t2), m(B, C, t1, t3), t1, t2));
    }
  }
  out.push(p.at(-1));
  return out;
}

export class CarrierOps {
  constructor(deck) { this.deck = deck; this._p = {}; this._safe = new Float64Array(13); this.events = []; this.reset(); }

  /** ready 為 true：飛機已由出生點放在中央磁軌上 */
  reset(sim, ready = false) {
    this.state = 'free'; this.wire = 0; this.path = null; this.lift = -1; this.shuttle = LANE.z0; this.landing = null; this.tried = false; this.last = null; this.safe = false; this.hold = 0;
    this.events.length = 0;
    this.deck.reset();
    if (sim) sim.external = null;
    if (sim && ready && canOperate(sim.cfg)) { this.deck.gate = this.deck.gateTarget = 1; this._ready(sim); }
  }

  _say(text, ms, kind = 'info') { this.events.push({ text, ms, kind }); }
  /** 在 sim.update() 之前呼叫。@returns {boolean} true 表示這一步由牽引車移動，不必推進物理 */
  before(sim, dt) {
    if (!this.deck.active) return false;
    const p = this.deck.local(sim.x[0], sim.x[1], -sim.x[2], this._p), near = Math.hypot(p.x, p.y, p.z);
    this.distance = near;
    sim.wind[0] = -this.deck.windAt(near); sim.wind[1] = sim.wind[2] = 0;
    // 閘門：接近下層或有飛機在艦上時打開
    this.deck.gateTarget = near < 700 ? 1 : 0;
    this.deck.update(dt);
    if (this.state !== 'tow' || sim.crashed) return false;
    this._tow(sim, dt);
    return true;
  }

  /** 在 sim.update() 之後呼叫 */
  after(sim, dt) {
    if (!this.deck.active || this.state === 'tow') return;
    const t = sim.telemetry, p = this.deck.local(sim.x[0], sim.x[1], -sim.x[2], this._p), last = this.last;
    this.last = { x: p.x, y: p.y, z: p.z };
    if (sim.crashed) { sim.external = null; return; }
    if (Math.hypot(p.x, p.y, p.z) > 760) { this.tried = false; this.safe = false; if (this.state !== 'free') this._free(sim); return; }
    if (this._collide(sim, p)) return;
    const V = Math.hypot(sim.x[3], sim.x[4]);
    if (this.state === 'free' && last && t.onGround && p.y > -1 && p.y < 6 && canOperate(sim.cfg) && sim.x[3] > 15 && Math.abs(p.x) < RUNWAY.half && Math.abs(wrap(t.heading / RAD)) < 0.35) {
      // 主輪壓過攔截索的瞬間勾住
      const wheel = -sim.cfg.gear.wheels[1].pos[0], i = WIRES.findIndex((z) => last.z + wheel > z && p.z + wheel <= z);
      if (i >= 0) this._trap(sim, i, p, V);
      else if (!this.tried && p.z < WIRES[3] - 25) { this.tried = true; this._say('沒有勾到攔截索：推滿油門重飛', 4200, 'warn'); }
    }
    if (this.state === 'free' && p.y > 25) this.tried = false;
    if (this.state === 'trap' && V < 0.6) { this.state = 'held'; this.hold = 0; this._say(`第 ${this.wire} 索攔停　偏離中線 ${Math.abs(this.landing.offset).toFixed(1)} m，觸地下沉率 ${this.landing.sink.toFixed(1)} m/s`, 6500, 'good'); }
    if (this.state === 'held' && (this.hold += dt) > 1 && sim.input.throttle < 0.4) this._free(sim);      // 收油門後鬆開
    if (this.state === 'stroke') {
      this.shuttle = p.z;
      if (p.z <= LANE.z1) { this._free(sim); this._say(`離艦　空速 ${Math.round(t.eas * 1.94384)} 節：保持機首朝上，收起落架`, 4200, 'good'); }
    }
    if (this.state === 'ready') this.shuttle = p.z;
  }

  _free(sim) { this.state = 'free'; sim.external = null; }

  _trap(sim, i, p, V) {
    const distance = Math.max(105, (V * V) / 56), a = (V * V) / (2 * distance), F = [0, 0, 0], t0 = sim.time;
    this.state = 'trap'; this.wire = i + 1; this.landing = { offset: p.x, sink: this._touch ?? 0, speed: V };
    this.trapZ = WIRES[i];
    // 液壓緩衝器控制減速度，並抵消發動機推力；停住後繼續拉住
    sim.external = (x, s) => {
      const v = Math.hypot(x[3], x[4]), pull = (s.mass * a + Math.max(0, s.engine.thrust)) * Math.min(1, (s.time - t0) / 0.25 + 0.1) * Math.tanh(v / 0.5);
      F[0] = (-pull * x[3]) / Math.max(v, 1e-3); F[1] = (-pull * x[4]) / Math.max(v, 1e-3);
      return F;
    };
    this._say(`勾住第 ${i + 1} 索`, 1500, 'trap');
  }

  /** 拖上彈射位：機鼻對正，以牽引桿固定，直到彈射 */
  _ready(sim) {
    this.state = 'ready'; this.path = null; this.lift = -1; this.shuttle = LANE.z0;
    const n0 = -(this.deck.place.z + LANE.z0), e0 = this.deck.place.x + LANE.x, F = [0, 0, 0], w = 6;
    sim.external = (x, s) => { const k = s.mass * w * w, d = 2 * s.mass * w; F[0] = k * (n0 - x[0]) - d * x[3]; F[1] = k * (e0 - x[1]) - d * x[4]; return F; };
  }

  _launch(sim) {
    const alt = -sim.x[2], V = Math.max(45, flyingSpeed(sim.cfg, sim.mass, alt, sim.pos.flaps) - this.deck.place.wind), a = (V * V) / (2 * (LANE.z0 - LANE.z1 - 4)), F = [0, 0, 0], e0 = this.deck.place.x + LANE.x, t0 = sim.time;
    this.state = 'stroke'; this.launchSpeed = V;
    sim.external = (x, s) => { F[0] = Math.max(0, s.mass * a * 1.04 * Math.min(1, (s.time - t0) / 0.3 + 0.2) - s.engine.thrust); F[1] = s.mass * (9 * (e0 - x[1]) - 6 * x[4]); return F; };
    this._say('彈射', 1200, 'launch');
  }

  /* ───────── 玩家動作 ───────── */

  /** 目前按下母艦鍵會做什麼：{ id, name, hint } 或 null */
  get action() { return this._action; }
  _choose(sim) {
    if (!this.deck.active || sim.crashed) return null;
    if (this.state === 'tow') return { id: 'skip', name: '直達', hint: '牽引中：{key}可直接到彈射位' };
    if (this.state === 'ready') return { id: 'launch', name: '彈射', hint: sim.input.throttle < 0.9 ? '已掛上中央磁軌：推滿油門，{key}彈射' : '{key}彈射' };
    if (this.state === 'held') return { id: 'tow', name: '牽引', hint: '收油門即可滑行；{key}由牽引車送到彈射位' };
    const t = sim.telemetry, p = this.deck.local(sim.x[0], sim.x[1], -sim.x[2], this._p);
    if (this.state !== 'free' || !t.onGround || t.groundSpeed > 2 || !canOperate(sim.cfg) || this.deck.height(sim.x[0], sim.x[1], -sim.x[2]) === null) return null;
    const i = this.deck.liftAt(p.x, p.z);
    if (i >= 0) { const e = this.deck.lifts[i]; return e.v ? null : { id: 'lift', name: '升降機', hint: `{key}操作升降機${e.y < -1 ? '上升' : '下降'}`, lift: i }; }
    return { id: 'tow', name: '牽引', hint: '{key}由牽引車送到彈射位' };
  }
  refresh(sim) { this._action = this._choose(sim); return this._action; }

  /** 母艦鍵 */
  press(sim) {
    const a = this.refresh(sim);
    if (!a) return this.deck.active ? '停在雲脊號上才能使用' : '雲脊號在試飛場空域，按 8 或 9 前往';
    if (a.id === 'launch') { if (sim.input.throttle < 0.9) return '先推滿油門再彈射'; this._launch(sim); }
    else if (a.id === 'lift') { const e = this.deck.lifts[a.lift]; this.deck.moveLift(a.lift, e.y > -1); }
    else if (a.id === 'skip') { this._place(sim, LANE.x, LANE.z0, 0, LAUNCH_Y, 0); this.deck.lifts[this.lift]?.target === LAUNCH_Y && this.deck.moveLift(this.lift, false); this._ready(sim); }
    else this._startTow(sim);
    this.refresh(sim);
    return null;
  }

  /* ───────── 牽引 ───────── */

  _startTow(sim) {
    const p = { ...this.deck.local(sim.x[0], sim.x[1], -sim.x[2]) }, yaw = Math.atan2(2 * (sim.x[6] * sim.x[9] + sim.x[7] * sim.x[8]), 1 - 2 * (sim.x[8] ** 2 + sim.x[9] ** 2));
    const surf = this.deck.height(sim.x[0], sim.x[1], -sim.x[2]) - this.deck.place.altitude;
    this.rest = p.y - surf; this.pitch = sim._euler().pitch; this.yaw = yaw; this.s = 0; this.v = 0; this.legs = [];
    const lane = [[0, -70], [0, -120], [LANE.x, LANE.z0]];
    if (surf > -1) {                                            // 上層：退到升降機後方 → 轉進升降機 → 下降 → 穿過機庫
      this.lift = p.z > 218 ? 2 : 0;
      const [X, Z] = LIFT.at[this.lift], start = Math.max(p.z, Z + 58);
      if (start - p.z > 1 || Math.abs(wrap(yaw)) > 0.5) this.legs.push(this._leg([[p.x, p.z], [0, Math.max(start, p.z + 12)]], { reverse: true }));
      const from = this.legs.length ? [0, Math.max(start, p.z + 12)] : [p.x, p.z];
      this.legs.push(this._leg([from, ...(from[1] > Z + 90 ? [[0, Z + 66]] : []), [from[1] > Z + 62 ? 0 : from[0], Z + 45], [12, Z + 28], [30, Z + 6], [X, Z - 1]], { speed: TOW_DECK, lift: this.lift }));
      this.legs.push(this._leg([[X, Z - 1], [27, Z - 18], [8, Z - 42], ...(this.lift === 2 ? [[0, Z - 74], [0, 30]] : [[0, Z - 74]]), ...lane], { speed: TOW_HANGAR }));
      this.deck.moveLift(this.lift, false);
    } else {
      const back = p.z < -70 && Math.hypot(p.x - LANE.x, p.z - LANE.z0) > 3;
      if (back) this.legs.push(this._leg([[p.x, p.z], [0, -40]], { reverse: true }));
      this.legs.push(this._leg([back ? [0, -40] : [p.x, p.z], ...(p.z > 0 ? [[0, Math.max(-40, p.z - 40)]] : []), ...lane], { speed: TOW_HANGAR }));
      this.lift = -1;
    }
    sim.external = null; this.state = 'tow'; this.leg = 0; this.wait = null;
    sim.setInput({ throttle: 0, afterburner: false, scramjet: false });
    this._say(surf > -1 ? '牽引車已接上：前往升降機' : '牽引車已接上：前往彈射位', 3000);
  }
  _leg(points, o) { const q = smoothPath(points); let length = 0; const at = q.map((p, i) => (length += i ? Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) : 0)); return { q, at, length, speed: 5, ...o }; }

  _tow(sim, dt) {
    const leg = this.legs[this.leg], D = this.deck;
    let x, z;
    if (this.wait) {                                            // 停在升降機上：隨平台下降
      const e = D.lifts[this.lift];
      [x, z] = leg.q.at(-1); this.v = 0;
      if (e.y === LAUNCH_Y) { this.wait = null; this.leg++; this.s = 0; }
      this._place(sim, x, z, this.yaw, e.y, 0); sim.x[5] = sim.prev[5] = -e.v; this._hud(sim, dt); return;
    }
    const left = leg.length - this.s;
    const block = leg.lift !== undefined && D.lifts[leg.lift].y < -0.01 ? 45 : 0;       // 平台還沒回到甲板：先在外面等
    this.v = Math.min(this.v + 1.6 * dt, leg.speed, Math.sqrt(2 * 1.6 * Math.max(left - block, 0)) + (block ? 0 : 0.15));
    this.s = Math.min(leg.length, this.s + this.v * dt);
    let i = Math.max(1, leg.at.findIndex((d) => d >= this.s)); if (i < 1) i = leg.at.length - 1;
    const [a, b] = [leg.q[i - 1], leg.q[i]], k = clamp((this.s - leg.at[i - 1]) / Math.max(1e-4, leg.at[i] - leg.at[i - 1]), 0, 1);
    x = a[0] + (b[0] - a[0]) * k; z = a[1] + (b[1] - a[1]) * k;
    // 機首跟著路徑方向轉；倒車時機尾朝行進方向，轉向速率有限
    const want = Math.atan2(b[0] - a[0], -(b[1] - a[1])) + (leg.reverse ? Math.PI : 0), turn = wrap(want - this.yaw), rate = 0.55 * dt;
    this.yaw += clamp(turn, -rate, rate);
    const lift = D.liftAt(x, z), y = x === undefined ? 0 : D.height(-(D.place.z + z), D.place.x + x, D.place.altitude + (this.leg === this.legs.length - 1 ? LAUNCH_Y + 2 : 2)) - D.place.altitude;
    this._place(sim, x, z, this.yaw, lift >= 0 && y < -1 ? LAUNCH_Y : y, this.v * (leg.reverse ? -1 : 1));
    this._hud(sim, dt);
    if (this.leg === this.legs.length - 1 && this.lift >= 0 && z < 0) { D.moveLift(this.lift, false); }
    if (this.s >= leg.length - 1e-6 && (this.leg < this.legs.length - 1 || Math.abs(turn) < 0.01)) {
      if (leg.lift !== undefined) { this.wait = true; D.moveLift(leg.lift, true); this._say('升降機下降到機庫', 2600); }
      else if (this.leg < this.legs.length - 1) { this.leg++; this.s = 0; this.v = 0; }
      else { this._place(sim, LANE.x, LANE.z0, 0, LAUNCH_Y, 0); this._ready(sim); }
    }
  }

  /** 把飛機放在甲板上的指定位置；姿態為三輪著地 */
  _place(sim, x, z, yaw, surface, v) {
    const s = sim.x, D = this.deck.place, cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(this.pitch / 2), sp = Math.sin(this.pitch / 2);
    s[0] = -(D.z + z); s[1] = D.x + x; s[2] = -(D.altitude + surface + this.rest);
    s[3] = v * Math.cos(yaw); s[4] = v * Math.sin(yaw); s[5] = 0;
    s[6] = cy * cp; s[7] = -sy * sp; s[8] = cy * sp; s[9] = sy * cp; s[10] = s[11] = s[12] = 0;
    sim.prev.set(s); sim._acc = 0;
  }
  _hud(sim, dt) {
    sim.time += dt;
    sim.pos.gear = 1;
    sim.engine.update(dt, sim.input, { mach: 0, density: sim._air.density, altitude: -sim.x[2], speed: 0, q: 0, alpha: 0, beta: 0, fuel: sim.fuel, onGround: true });
    sim._evaluate(sim.x, null); sim._lastAgl = sim._f.agl; sim._lastSink = 0; sim._wasContact = true;
    sim._updateTelemetry();
  }

  /* ───────── 碰撞 ───────── */

  /** 機首、機尾、翼尖、機腹與垂尾頂端是否進入艦體。低速碰到只會擋住，高速視為撞毀 */
  _collide(sim, p) {
    const s = sim.x, c = sim.cfg, [w, x, y, z] = [s[6], s[7], s[8], s[9]], tail = c.geometry.length * 0.38;
    if (!sim.telemetry.onGround) this._touch = Math.max(0, s[5]);      // 觸地前一刻的下沉率
    this._points ??= new Map();
    let points = this._points.get(c.id);
    if (!points) this._points.set(c.id, (points = [...c.hull, [-tail, 0, -c.geometry.length * 0.17]]));
    for (const [a, b, d] of points) {
      const n = (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * d, e = 2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * d, down = 2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * d;
      const what = this.deck.solid(p.x + e, p.y - down, p.z - n);
      if (!what) continue;
      if (this.safe && sim.telemetry.onGround && Math.hypot(s[3], s[4]) < 9) {
        s.set(this._safe); s[3] = s[4] = s[5] = s[10] = s[11] = s[12] = 0; sim.prev.set(s);
        if (!(this._warned > sim.time - 3)) { this._warned = sim.time; this._say(`碰到${what}，已停住`, 2500, 'warn'); }
        return false;
      }
      this.hit = what; sim.crash('CARRIER'); sim.telemetry.crashed = true; sim.telemetry.crashReason = 'CARRIER'; sim.external = null;
      return true;
    }
    if (sim.telemetry.onGround) { this._safe.set(s); this.safe = true; }
    return false;
  }

  /** 進場導引：相對下滑道的偏差（m），不在進場區時為 null */
  guide(sim) {
    if (!this.deck.active || sim.crashed || this.state !== 'free' || sim.telemetry.onGround) return null;
    const p = this.deck.local(sim.x[0], sim.x[1], -sim.x[2], this._p), out = p.z - RUNWAY.aim;
    if (out < 40 || out > 9000 || Math.abs(p.x) > 400 + out * 0.5 || p.y > 200 + out * 0.3) return null;
    return { out, side: p.x, high: p.y - Math.max(...sim.cfg.gear.wheels.map((w) => w.pos[2])) - out * Math.tan(RUNWAY.glide) };
  }
  /** 鏡頭要高過的物件：升起的偏流板會擋住追尾視角。回傳海拔或 null */
  cameraFloor(north, east, altitude) {
    const base = this.deck.height(north, east, altitude);
    if (base === null || (this.state !== 'ready' && this.state !== 'stroke')) return base;
    const z = -north - this.deck.place.z, x = east - this.deck.place.x;
    return Math.abs(x - LANE.x) < 14 && z > LANE.z0 + 8 && z < LANE.z0 + 60 ? Math.max(base, this.deck.place.altitude + LAUNCH_Y + 6.4) : base;
  }
}
