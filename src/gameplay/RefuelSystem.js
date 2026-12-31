/**
 * RefuelSystem.js — 空中加油：加油機航跡、硬管與軟管的對接判定、輸油（純邏輯，不引用 Three.js，可在 Node 測試）
 *
 * 硬管（boom）：玩家在加油機尾後下方保持隊形；位置穩定 2 秒後，操作員把硬管伸進受油口。離開活動範圍就脫離。
 * 軟管（probe）：玩家以每秒 0.4～3 m 的接近速度把受油管插進浮錨；插上後再往前推 1 m 以上才開始輸油，退到底即脫離。
 *
 * 階段 phase：idle → join 會合 → astern 預備與對接 → contact 已接上 → clear 完成，加油機離開
 * 對飛機的影響只有一項：接上後增加 sim.fuel；撞上加油機時呼叫 sim.crash('MIDAIR')。
 *
 * 座標：世界 x 向東、y 向上、z 向南；加油機座標（相對位置）x 向右、y 向上、z 向後。
 * 位置取自 getThreePose()，與畫面同一時刻，加油機和飛機才不會互相抖動。
 */
import { sampleAtmosphere } from '../physics/FlightPhysicsEngine.js';
import { BOOM_POINT, DROGUE_POINT, TANKER, refuelAltitude, refuelOf, refuelSpeed } from '../config/RefuelConfigs.js';

const RAD = Math.PI / 180, NM = 1852, FT = 0.3048;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), toward = (v, to, step) => v + clamp(to - v, -step, step);
const JOIN = 6000, NEAR = 160;                     // 加油機出現在前方的距離、改為對接階段的距離（m）
const STEADY = 2, STEADY_SPEED = 1.0;               // 硬管伸出前需要穩定的秒數與相對速度（m/s）
export const LATCH = Object.freeze({ radius: 0.45, min: 0.4, max: 3 });   // 浮錨接合：半徑（m）、接近速度（m/s）
const MIN_ALTITUDE = 10000 * FT, MIN_DISTANCE = 100;

/** 四元數（Three.js 座標）轉動向量 */
function turn(q, [X, Y, Z]) {
  const { x, y, z, w } = q, tx = 2 * (y * Z - z * Y), ty = 2 * (z * X - x * Z), tz = 2 * (x * Y - y * X);
  return [X + w * tx + y * tz - z * ty, Y + w * ty + z * tx - x * tz, Z + w * tz + x * ty - y * tx];
}

export class RefuelSystem {
  constructor() { this.config = null; this.spec = null; this.reset(); }

  get available() { return !!this.spec; }
  get active() { return this.phase !== 'idle' && this.phase !== 'clear'; }
  get connected() { return this.phase === 'contact'; }
  get boom() { return this.spec?.type === 'boom'; }
  /** 對接目標（加油機座標）：硬管為標準位置，軟管為浮錨目前的位置 */
  get goal() { return this.boom ? BOOM_POINT : this.drogue; }

  setAircraft(config) { this.config = config; this.spec = refuelOf(config); this.reset(); }

  reset() {
    this.phase = 'idle'; this.tanker = null; this.flow = 0; this.given = 0; this.steady = 0; this.time = 0; this.full = false; this.flowing = false;
    this.arm = { elevation: TANKER.boom.stow, azimuth: 0, length: TANKER.boom.min, deployed: 0 };
    this.drogue = [...DROGUE_POINT]; this.swing = [0, 0, 0, 0]; this.reel = 0; this.probe = 0; this.slack = 0;
    this.rel = null; this.vel = [0, 0, 0]; this.gap = Infinity; this._was = null; this._pose = undefined; this._events = [];
  }

  /** 不能呼叫加油機的原因；可以時為空字串 */
  block(sim, nav) {
    const t = sim.telemetry;
    if (!this.spec) return '只有軍用機能空中加油';
    if (t.onGround || t.altitude < MIN_ALTITUDE) return '爬升到 10,000 英尺以上才能呼叫加油機';
    if (this.capacity(sim) < this.config.mass.maxFuel * 0.04) return '油箱已經接近全滿';
    if (nav?.active && !nav.local && nav.state.distance < MIN_DISTANCE) return `距目的地不到 ${MIN_DISTANCE} NM，請直接進場`;
    return '';
  }
  /** 還能加多少（kg）：受油箱容量與最大起飛重量限制 */
  capacity(sim) { const m = this.config.mass; return Math.max(0, Math.min(m.maxFuel - sim.fuel, m.maxTakeoff - sim.mass)); }

  /**
   * 呼叫加油機。near 為 true 時直接出現在前方，飛機已在預備位置
   * @returns {string} 不能呼叫的原因；空字串代表成功
   */
  start(sim, nav, near = false) {
    const why = near ? (this.spec ? '' : '只有軍用機能空中加油') : this.block(sim, nav);
    if (why) return why;
    this.reset();
    const p = sim.getThreePose(null).position, t = sim.telemetry, raw = (t.worldHeading ?? t.heading) * RAD;
    const f = nav?.active && !nav.local && !near ? nav.field : null, h = f ? Math.atan2(f.x - p.x, p.z - f.z) : raw;    // 沿航線朝目的地飛，加油時不會偏離
    const altitude = near ? p.y : refuelAltitude(p.y), air = sampleAtmosphere(altitude), speed = Math.min(refuelSpeed(this.config) * Math.sqrt(1.225 / air.density), 0.8 * air.speedOfSound);
    const T = (this.tanker = { x: 0, y: 0, z: 0, heading: h, speed, climb: 0, roll: 0 });
    if (near) {                                       // 對接點後方 25 m、下方 4 m
      this._axes(); const c = this._arm(sim), g = this.goal, d = [g[0], g[1] - 4, g[2] + 25];
      for (const [k, i] of [['x', 0], ['y', 1], ['z', 2]]) T[k] = c.world[i] - (this.R[i] * d[0] + this.U[i] * d[1] - this.F[i] * d[2]);
    } else { T.x = p.x + Math.sin(h) * JOIN; T.y = altitude + 12; T.z = p.z - Math.cos(h) * JOIN; }
    this.phase = near ? 'astern' : 'join';
    this._measure(sim);
    this._say(near ? 'precontact' : 'join');
    return '';
  }

  /** 加油機離開；已接上時先脫離 */
  leave() {
    if (!this.active) return;
    if (this.connected) this._part('manual');
    this.phase = 'clear'; this.time = 0; this._say('leave');
  }
  /** 玩家按下脫離 */
  disconnect() { if (this.connected) this._part('manual'); }

  _axes() { const s = Math.sin(this.tanker.heading), c = Math.cos(this.tanker.heading); this.F = [s, 0, -c]; this.R = [c, 0, s]; this.U = [0, 1, 0]; }
  /** 對接點的世界位置 */
  _arm(sim) {
    const pose = (this._pose = sim.getThreePose(null, this._pose)), o = turn(pose.quaternion, this.spec.at), p = pose.position;
    return { world: [p.x + o[0], p.y + o[1], p.z + o[2]] };
  }
  /** 加油機座標 → 世界 */
  world([x, y, z]) { const T = this.tanker, { R, F } = this; return { x: T.x + R[0] * x - F[0] * z, y: T.y + y, z: T.z + R[2] * x - F[2] * z }; }
  _local(w) { const T = this.tanker, d = [w[0] - T.x, w[1] - T.y, w[2] - T.z], { R, F } = this; return [d[0] * R[0] + d[2] * R[2], d[1], -(d[0] * F[0] + d[2] * F[2])]; }

  /** 相對位置與速度：rel 為對接點，vel 為飛機相對加油機（右、上、前） */
  _measure(sim) {
    this._axes();
    const T = this.tanker, x = sim.x, v = [x[4] - this.F[0] * T.speed, -x[5] - T.climb, -x[3] - this.F[2] * T.speed];
    this.rel = this._local(this._arm(sim).world);
    this.vel = [v[0] * this.R[0] + v[2] * this.R[2], v[1], v[0] * this.F[0] + v[2] * this.F[2]];
    const g = this.goal; this.off = [this.rel[0] - g[0], this.rel[1] - g[1], this.rel[2] - g[2]];      // 正值：偏右、偏高、太後面
    this.gap = Math.hypot(...this.off);
  }

  /** 每次物理推進後呼叫；dt 與 sim.update() 相同 @returns {object[]} 事件 */
  update(dt, sim) {
    if (this.phase === 'idle' || dt <= 0) return this._take();
    const T = this.tanker; this.time += dt;
    if (this.phase === 'clear') { T.climb = toward(T.climb, 7, dt * 1.5); T.speed += dt * 0.8; T.roll = toward(T.roll, 0.3, dt * 0.08); T.heading += (9.8 * Math.tan(T.roll) / T.speed) * dt; }
    this._axes();
    T.x += this.F[0] * T.speed * dt; T.y += T.climb * dt; T.z += this.F[2] * T.speed * dt;
    this._measure(sim);
    if (sim.crashed) { this.phase = 'idle'; return this._take(); }
    if (this.phase === 'clear') { this._equipment(dt); if (this.time > 45 || this.gap > 4000) this.reset(); return this._take(); }

    if (this.phase === 'join' && this.gap < NEAR) { this.phase = 'astern'; this._say('precontact'); }
    else if (this.phase === 'astern' && this.gap > NEAR * 2.5) this.phase = 'join';
    if (this.phase === 'join' && this.gap > 40000) { this._say('lost'); this.phase = 'clear'; this.time = 0; }
    this._equipment(dt);
    if (this.boom) this._boom(dt); else this._hose(dt);
    if (this.connected) this._pump(dt, sim);
    if (this._hits(sim)) sim.crash('MIDAIR');
    this._was = [...this.off];
    return this._take();
  }

  /** 收放：硬管放下、軟管捲出、受油管伸出 */
  _equipment(dt) {
    const out = this.active && this.gap < 1500, B = TANKER.boom, a = this.arm;
    this.probe = this.spec.fixed ? 1 : toward(this.probe, this.active && !this.boom && this.gap < 600 ? 1 : 0, dt / 3);
    if (this.boom) {
      a.deployed = toward(a.deployed, out ? 1 : 0, dt / 6);
      if (!this.connected && !this.reaching) { a.elevation = toward(a.elevation, out ? B.elevation - 3 : B.stow, dt * 5); a.azimuth = toward(a.azimuth, 0, dt * 4); a.length = toward(a.length, B.min, dt * 2.5); }
    } else {
      this.reel = toward(this.reel, out ? 1 : 0, dt / 7);
      // 浮錨：氣流造成的緩慢擺動，被撞開後以彈簧回到原位
      const s = this.swing, w = this.time, live = [0.10 * Math.sin(w * 0.9) + 0.05 * Math.sin(w * 2.1 + 1), 0.09 * Math.sin(w * 0.7 + 2) + 0.05 * Math.sin(w * 1.7)];
      for (let i = 0; i < 2; i++) { s[i + 2] += (-s[i] * 5 - s[i + 2] * 1.3) * dt; s[i] += s[i + 2] * dt; }
      const k = this.reel, e = TANKER.hose.exit;
      if (!this.connected) for (let i = 0; i < 3; i++) this.drogue[i] = e[i] + (DROGUE_POINT[i] - e[i]) * Math.max(0.03, k) + (i < 2 ? (live[i] + s[i]) * k : 0);
    }
  }

  /** 受油口相對硬管轉軸的角度與距離 */
  reachOf(p = this.rel) {
    const [px, py, pz] = TANKER.boom.pivot, x = p[0] - px, y = p[1] - py, z = p[2] - pz, length = Math.hypot(x, y, z);
    return { length, elevation: Math.atan2(-y, Math.hypot(x, z)) / RAD, azimuth: Math.atan2(x, z) / RAD };
  }
  _boom(dt) {
    const B = TANKER.boom, a = this.arm, r = this.reachOf(), slack = this.connected ? 0 : 1.2, speed = Math.hypot(...this.vel);
    const inside = r.length > B.min + slack * 0.5 && r.length < B.max - slack && r.elevation > B.low + slack && r.elevation < B.high - slack && Math.abs(r.azimuth) < B.azimuth - slack;
    if (this.connected) {
      if (!inside) { this._part('limit'); return; }
      a.length = r.length; a.elevation = r.elevation; a.azimuth = r.azimuth; return;
    }
    this.reaching = this.phase === 'astern' && inside && a.deployed >= 1 && !this.full && speed < STEADY_SPEED * (this.reaching ? 1.8 : 1);
    if (!this.reaching) { this.steady = 0; return; }
    this.steady += dt;
    a.elevation = toward(a.elevation, r.elevation, dt * 7); a.azimuth = toward(a.azimuth, r.azimuth, dt * 7);
    if (this.steady > STEADY && Math.abs(a.elevation - r.elevation) < 0.4 && Math.abs(a.azimuth - r.azimuth) < 0.4) { a.length = toward(a.length, r.length, dt * 1.6); if (r.length - a.length < 0.03) this._join(); }
  }

  _hose() {
    const H = TANKER.hose, o = this.off, was = this._was;
    if (this.connected) {
      this.slack = DROGUE_POINT[2] - this.rel[2];                                    // 往前推入的距離
      const side = Math.hypot(this.rel[0] - DROGUE_POINT[0], this.rel[1] - DROGUE_POINT[1]);
      if (this.slack < H.pull || this.slack > H.push || side > 4) { this._part(this.slack < H.pull && this.full ? 'done' : 'limit'); return; }
      for (let i = 0; i < 3; i++) this.drogue[i] = this.rel[i];
      return;
    }
    if (this.phase !== 'astern' || this.reel < 1 || !was || !(was[2] > 0 && o[2] <= 0)) return;
    const miss = Math.hypot(o[0], o[1]), v = this.vel[2];                            // 受油管剛通過浮錨的平面
    if (miss > 2.5) return;
    if (this.full) return;
    if (miss <= LATCH.radius && v >= LATCH.min && v <= LATCH.max) { this._join(); return; }
    const s = this.swing, push = miss <= LATCH.radius ? 1.5 : 0.9, a = Math.atan2(o[1], o[0]);
    s[2] -= Math.cos(a) * push; s[3] -= Math.sin(a) * push - 0.4;
    this._events.push({ type: 'miss', why: miss > LATCH.radius ? 'side' : v > LATCH.max ? 'fast' : 'slow', miss, speed: v });
  }

  _join() { this.phase = 'contact'; this.flow = 0; this.slack = 0; this.reaching = false; this.steady = 0; this._events.push({ type: 'contact' }); this._say('contact'); }
  _part(why) {
    this.phase = 'astern'; this.flow = 0; this.flowing = false; this.steady = 0; this.reaching = false;
    if (!this.boom) { this.swing = [this.drogue[0] - DROGUE_POINT[0], this.drogue[1] - DROGUE_POINT[1], 0, 0]; }
    this._events.push({ type: 'disconnect', why, given: this.given });
    if (why === 'limit') this._say('limit');
    if (this.full) { this.phase = 'clear'; this.time = 0; this._say('complete'); }
  }

  _pump(dt, sim) {
    const H = TANKER.hose, open = !this.full && (this.boom || (this.slack >= H.flowFrom && this.slack <= H.flowTo));
    if (open && !this.flowing) this._events.push({ type: 'flow' });
    this.flowing = open;
    this.flow = toward(this.flow, open ? Math.min(this.spec.rate, this.boom ? TANKER.boom.rate : H.rate) : 0, dt * 900);
    if (!open) return;
    const add = Math.min((this.flow / 60) * dt, this.capacity(sim), TANKER.offload - this.given);
    sim.fuel += add; this.given += add;
    if (this.capacity(sim) > 1 && this.given < TANKER.offload - 1) return;
    this.full = true; this.flow = 0;
    this._events.push({ type: 'full', given: this.given });
    if (this.boom) this._part('done'); else this._say('backout');
  }

  /** 機身外輪廓的幾個點是否碰到加油機的機身、機翼或尾翼 */
  _hits(sim) {
    if (Math.abs(this.rel[2]) > 90) return false;
    const q = this._pose.quaternion, p = this._pose.position;
    for (const [f, r, d] of this.config.hull) {
      const o = turn(q, [r, -d, -f]), [x, y, z] = this._local([p.x + o[0], p.y + o[1], p.z + o[2]]), a = Math.abs(x);
      if (z > -25 && z < 24 && Math.hypot(x, y - (z > 8 ? (z - 8) * 0.09 : 0)) < (z > 8 ? 2.6 - (z - 8) * 0.12 : 2.7)) return true;
      if (a < 24 && Math.abs(y - (-1.3 + a * 0.105)) < 0.8 && z > -9 + a * 0.62 && z < 4 + a * 0.35) return true;
      if (a < 9.5 && y > 0.4 && y < 2.6 && z > 17 && z < 25) return true;
    }
    return false;
  }

  /** 目前給玩家的指示：[文字, 語氣]；語氣 ok 綠、go 橘、bad 紅 */
  cue() {
    if (!this.active) return null;
    if (this.phase === 'join') return ['飛向加油機', 'go'];
    if (this.connected) {
      if (this.boom) return ['保持位置', 'ok'];
      return this.full ? ['油箱已滿，慢慢後退脫離', 'go'] : this.flowing ? ['保持位置', 'ok'] : this.slack < TANKER.hose.flowFrom ? ['再往前推 1 公尺', 'go'] : ['太前面，稍微後退', 'bad'];
    }
    if (this.boom) return this.reaching ? ['穩住，硬管伸出中', 'ok'] : ['進入對接位置並穩住', 'go'];
    if (this.reel < 1) return ['等軟管放出', 'go'];
    return this.off[2] < 0 ? ['超過浮錨，請後退再試', 'bad'] : this.vel[2] > LATCH.max && this.off[2] < 25 ? ['接近太快', 'bad'] : ['把受油管對準浮錨前進', 'go'];
  }

  _say(id) { this._events.push({ type: 'call', id }); }
  _take() { const e = this._events; this._events = []; return e; }
}

/** 加油機的無線電；格式同 ATCSystem 的通話，沒有錄音，由瀏覽器語音播出 */
export function tankerCall(id, call, boom) {
  const T = {
    join: ['Shell seven one, level, holding track. You are cleared to rejoin.', '加油機已就位，准許會合'],
    precontact: boom ? ['cleared to contact position. Stabilize.', '准許進入對接位置，穩住飛機'] : ['cleared for contact, left hose.', '准許對接左側軟管'],
    contact: ['contact.', '已接上'],
    limit: ['disconnect. Return to pre-contact.', '已脫離，回到預備位置再試'],
    backout: ['fuel complete. Back out slowly.', '加油完成，慢慢後退脫離'],
    complete: ['refueling complete. Safe flight.', '加油完成，一路順風'],
    leave: ['roger, Shell is departing the track.', '收到，加油機離開'],
    lost: ['you are out of range. Shell is departing the track.', '距離太遠，加油機離開'],
  }[id];
  return T && { id: `tanker-${id}`, who: `Tanker ${TANKER.call}`, text: `${call}, ${T[0]}`, say: `${call}, ${T[0]}`, zh: T[1], airport: 'tanker', keys: [] };
}
