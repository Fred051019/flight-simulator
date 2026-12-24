/**
 * CargoSystem.js — 運輸機的貨運與人道物資空投（純邏輯，不依賴 Three.js，可在 Node 測試）
 *
 * 任務 A「freight」：載貨起飛，降落在目的機場並停下；觸地下沉率超過 600 ft/min 貨物受損。
 * 任務 B「airdrop」：飛臨橘紅色煙霧目標區，開貨艙門、釋放棧板，依落點與煙霧中心的距離評分。
 *
 * 與物理引擎的關係：載重與其重心位置以 sim.setCargo(mass, x) 寫入，飛機因此變重、抬頭、
 * 或在棧板離艙後上浮；棧板離艙後改由這裡以點質量模型積分（重力、箱體阻力、降落傘阻力、風）。
 *
 * 座標為 NED：n 北、e 東、h 海拔（向上為正）。
 */
import { sampleAtmosphere } from '../physics/FlightPhysicsEngine.js';
import { DROP_ZONES } from '../world/dropZones.js';

const G = 9.80665, KT = 1.94384, FPM = 196.8504;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 釋放條件 */
export const DROP_LIMITS = Object.freeze({ aglMin: 50, aglMax: 400, knots: 180, ramp: 0.98 });
/** 觸地下沉率上限（ft/min）；超過後每多 6 ft/min 損失 1% 貨物完整度 */
export const HARD_TOUCHDOWN = 600;
const PITCH_MAX = 3.3, RAMP_LENGTH = 6;            // 棧板間距上限、跳板長度（m）
const BOX = { area: 6.2, cd: 1.1 };                // 棧板迎風面（m²）與阻力係數
const CHUTE = { delay: 0.7, fill: 2.1, sink: 8.5, cd: 0.85 };   // 離艙到拉出、充氣時間（s）、海平面終端速度（m/s）
const HEAVY = 6000;                                // 超過此重量用三頂傘

export const GRADES = [[30, '正中目標'], [80, '優異'], [160, '良好'], [300, '尚可'], [Infinity, '偏離目標']];
/** 落點距離 → 0～100 分 */
export const dropScore = (d) => Math.round(clamp(1 - (d - 10) / 390, 0, 1) * 100);
export const gradeOf = (d) => GRADES.find(([m]) => d <= m)[1];

/** 載重選項：依機型的上限調整，最重一級不超過該機型的最大酬載 */
export function loadOptions(config) {
  if (!config.cargo) return [];
  const names = ['輕載', '標準救援物資', '極限重型設備'];
  return config.cargo.loads.map((mass, i) => ({ mass, name: `${names[i]} ${+(mass / 1000).toFixed(1)} 噸` }));
}

/** 貨艙內的棧板：以 loadX 為中心前後排列，由機尾往前編號 */
export function stowPallets(config, mass) {
  const c = config.cargo, n = c.pallets[mass] ?? Math.max(1, Math.round(mass / 10000)), room = 2 * Math.min(c.railFront - c.loadX, c.loadX - c.sill) - 2.8, gap = n > 1 ? Math.min(PITCH_MAX, room / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => ({ mass: mass / n, x: c.loadX - ((n - 1) / 2 - i) * gap, v: 0, sliding: false, gone: false }));
}

const air = {};
/** 風隨高度降低而減弱（近地面約為六成） */
const windFactor = (agl) => 0.6 + 0.4 * clamp(agl / 300, 0, 1);

/** 推進一個離艙的棧板；d: { n, e, h, vn, ve, vh, age, mass, chutes, open } */
export function stepDrop(d, dt, ground, wind) {
  d.age += dt;
  const q = clamp((d.age - CHUTE.delay) / CHUTE.fill, 0, 1);
  d.open = q * q * (3 - 2 * q);
  const rho = sampleAtmosphere(Math.max(0, d.h), air).density, k = windFactor(d.h - ground);
  const full = (2 * d.mass * G) / (1.225 * CHUTE.sink ** 2);             // 全開時的阻力面積（m²）
  const cda = BOX.area * BOX.cd + full * d.open;
  const rn = d.vn - wind[0] * k, re = d.ve - wind[1] * k, V = Math.hypot(rn, re, d.vh), f = 1 / (1 + (0.5 * rho * cda * V * dt) / d.mass);   // 隱式積分，張傘瞬間也穩定
  d.vn = wind[0] * k + rn * f; d.ve = wind[1] * k + re * f; d.vh = (d.vh - G * dt) * f;
  d.n += d.vn * dt; d.e += d.ve * dt; d.h += d.vh * dt;
}
/** 單頂傘的直徑（m），供畫面使用 */
export const canopyDiameter = (mass, chutes) => Math.sqrt((4 * 2 * mass * G) / (1.225 * CHUTE.sink ** 2 * CHUTE.cd * chutes * Math.PI));

export class CargoSystem {
  /** @param {(north:number, east:number)=>number} surfaceHeight 地面或水面的海拔 @param {(north:number, east:number)=>boolean} [isWater] */
  constructor(surfaceHeight, isWater = () => false) {
    this.ground = surfaceHeight; this.isWater = isWater;
    this.local = true;                       // 試飛場才有空投目標區
    this.config = null; this.mode = 'freight'; this.loadIndex = 1; this.zoneId = 'desert';
    this.reset();
  }

  get active() { return !!this.config?.cargo; }
  get options() { return loadOptions(this.config ?? {}); }
  /** 目前設定的載重（kg）；空機為 0 */
  get mass() { return !this.active || this.mode === 'empty' ? 0 : this.options[this.loadIndex].mass; }
  get zone() { return this.active && this.local && this.mode === 'airdrop' ? this._zone : null; }
  get remaining() { return this.pallets.reduce((s, p) => s + (p.gone ? 0 : p.mass), 0); }
  get left() { return this.pallets.filter((p) => !p.gone && !p.sliding).length; }

  setAircraft(config) { this.config = config; this.reset(); }

  /** 重新裝載。每次起飛、傳送或重新開始時呼叫，之後以 apply() 寫入物理引擎 */
  reset() {
    this.pallets = this.mass ? stowPallets(this.config, this.mass) : [];
    this.drops = []; this.wait = 0; this.prev = null; this.clock = 0; this._predict = 0; this.guide = null;
    this.freight = { state: this.mode === 'freight' && this.mass ? 'loaded' : 'none', integrity: 100, sink: 0, from: null };
    this.summary = null;
    const z = DROP_ZONES[this.zoneId];
    this._zone = { ...z, ground: this.mode === 'airdrop' && this.active && this.local ? this.ground(z.north, z.east) : 0 };
  }
  apply(sim) {
    let m = 0, x = 0;
    for (const p of this.pallets) if (!p.gone) { m += p.mass; x += p.mass * p.x; }
    sim.setCargo(m, m ? x / m : 0);
  }

  /** 不能釋放的原因；可以釋放時為空字串 */
  releaseBlock(sim) {
    const t = sim.telemetry, L = DROP_LIMITS;
    if (!this.active) return '只有 C-5M 與 C-17 能空投';
    if (t.onGround) return '起飛後才能空投';
    if (!this.pallets.some((p) => !p.gone)) return '貨艙是空的';
    if (t.ramp < L.ramp) return sim.input.ramp ? '貨艙門還在打開' : '先打開貨艙門';
    if (t.agl > L.aglMax) return `高度太高：請降到離地 ${L.aglMax} m 以下`;
    if (t.agl < L.aglMin) return `高度太低：請爬升到離地 ${L.aglMin} m 以上`;
    if (t.eas * KT > L.knots) return `速度太快：請減到 ${L.knots} 節以下`;
    if (this.wait > 0 || !this.left) return '棧板正在離艙';
    return '';
  }

  /** 釋放最靠近機尾的棧板 @returns {string} 空字串代表已開始滑出 */
  release(sim) {
    const why = this.releaseBlock(sim);
    if (why) return why;
    const next = this.pallets.filter((p) => !p.gone && !p.sliding).reduce((a, b) => (b.x < a.x ? b : a));
    next.sliding = true; this.wait = 0.8;
    return '';
  }

  /** 機體座標（前 x、右 y、下 z）→ 世界位移 */
  _offset(q, x, y, z) {
    const X = y, Y = -z, Z = -x, { x: a, y: b, z: c, w } = q, tx = 2 * (b * Z - c * Y), ty = 2 * (c * X - a * Z), tz = 2 * (a * Y - b * X);
    return { e: X + w * tx + b * tz - c * ty, h: Y + w * ty + c * tx - a * tz, n: -(Z + w * tz + a * ty - b * tx) };
  }

  /**
   * 每幀在物理推進之後呼叫
   * @param {{ landed?:boolean }} [place] 是否已降落在目的機場
   * @returns {object[]} 事件：slide、release、chute、land、complete、touchdown、delivered
   */
  update(dt, sim, place = {}) {
    const events = [];
    if (dt <= 0) return events;
    if (this.active) {
      if (this.zone) { sim.wind[0] = this._zone.wind[0]; sim.wind[1] = this._zone.wind[1]; sim.wind[2] = 0; }
      this._slide(dt, sim, events);
      if (this.mode === 'freight') this._freight(sim, place, events);
      if (this.zone) this._aim(dt, sim);
    }
    this._fall(dt, sim, events);
    return events;
  }

  /** 棧板沿滾輪軌滑出；重心隨之後移，離艙後總重減少 */
  _slide(dt, sim, events) {
    this.wait = Math.max(0, this.wait - dt);
    const c = this.config.cargo, t = sim.telemetry;
    let moved = false;
    for (const p of this.pallets) {
      if (!p.sliding || p.gone) continue;
      if (!p.v) events.push({ type: 'slide' });
      p.v = Math.min(9, p.v + Math.max(0.8, 3.4 + G * Math.sin((t.pitch * Math.PI) / 180)) * dt); p.x -= p.v * dt; moved = true;
      if (p.x > c.sill - RAMP_LENGTH) continue;
      p.gone = true;
      const pose = sim.getThreePose(null, this._pose), o = this._offset(pose.quaternion, p.x, 0, c.floor - 1.2), u = this._offset(pose.quaternion, -p.v, 0, 0);
      this._pose = pose;
      const heavy = p.mass > HEAVY, d = { id: this.drops.length, n: -pose.position.z + o.n, e: pose.position.x + o.e, h: pose.position.y + o.h, vn: sim.x[3] + u.n, ve: sim.x[4] + u.e, vh: -sim.x[5] + u.h, age: 0, open: 0, mass: p.mass, chutes: heavy ? 3 : 1, heading: t.worldHeading ?? t.heading, landed: false, distance: null, score: 0 };
      this.drops.push(d);
      events.push({ type: 'release', drop: d, left: this.pallets.filter((q) => !q.gone).length });
    }
    if (moved) this.apply(sim);
  }

  _fall(dt, sim, events) {
    const n = Math.ceil(dt / 0.02), h = dt / n;
    for (const d of this.drops) {
      if (d.landed) { d.rest += dt; continue; }
      const was = d.open;
      for (let i = 0; i < n; i++) {
        const g = this.ground(d.n, d.e);
        if (d.h - 1.1 <= g) { d.h = g + 1.1; d.landed = true; d.rest = 0; d.impact = -d.vh; break; }
        stepDrop(d, h, g, sim.wind);
      }
      if (was < 0.05 && d.open >= 0.05) events.push({ type: 'chute', drop: d });
      if (!d.landed) continue;
      const z = this.zone;
      d.wet = this.isWater(d.n, d.e); d.broken = d.impact > 14;
      if (z) {
        d.distance = Math.hypot(d.n - z.north, d.e - z.east);
        d.score = d.wet ? 0 : Math.round(dropScore(d.distance) * (d.broken ? 0.4 : 1));
        d.grade = d.wet ? '落入水中' : d.broken ? '降落傘未及張開，物資受損' : gradeOf(d.distance);
      } else d.grade = '已落地';
      events.push({ type: 'land', drop: d });
      if (z && !this.summary && this.pallets.every((p) => p.gone) && this.drops.every((q) => q.landed)) {
        const s = this.drops.map((q) => q.score);
        this.summary = { count: s.length, average: Math.round(s.reduce((a, b) => a + b, 0) / s.length), best: Math.min(...this.drops.map((q) => q.distance)), tons: this.drops.reduce((a, q) => a + q.mass, 0) / 1000 };
        events.push({ type: 'complete', summary: this.summary });
      }
    }
  }

  /** 若現在釋放，會落在哪裡：把離艙與下降整段先算一遍 */
  _aim(dt, sim) {
    if ((this._predict -= dt) > 0) return;
    this._predict = 0.2;
    const t = sim.telemetry, z = this._zone, n = sim.x[0], e = sim.x[1], c = this.config.cargo, rest = this.pallets.filter((p) => !p.gone && !p.sliding);
    const dn = z.north - n, de = z.east - e, bearing = ((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360, g = this.guide = { distance: Math.hypot(dn, de), bearing, turn: ((bearing - (t.worldHeading ?? t.heading) + 540) % 360) - 180, miss: null, along: 0, cross: 0 };
    if (t.onGround || !rest.length || g.distance > 6000 || t.altitude - z.ground > 900 || t.altitude - z.ground < 20) return;
    const back = c.sill - RAMP_LENGTH, run = Math.min(...rest.map((p) => p.x)) - back, a = Math.max(0.8, 3.4 + G * Math.sin((t.pitch * Math.PI) / 180)), wait = run < 81 / (2 * a) ? Math.sqrt((2 * run) / a) : 9 / a + (run - 81 / (2 * a)) / 9;
    const vn = sim.x[3], ve = sim.x[4], V = Math.hypot(vn, ve) || 1, un = vn / V, ue = ve / V, mass = rest[0].mass;
    const d = { n: n + vn * wait + un * back, e: e + ve * wait + ue * back, h: t.altitude - sim.x[5] * wait - c.floor, vn: vn - un * 8, ve: ve - ue * 8, vh: -sim.x[5], age: 0, mass };
    for (let i = 0; i < 3000 && d.h - 1.1 > z.ground; i++) stepDrop(d, 0.05, z.ground, sim.wind);
    const mn = d.n - z.north, me = d.e - z.east;
    g.miss = Math.hypot(mn, me); g.along = mn * un + me * ue; g.cross = me * un - mn * ue;    // 正值：落點過遠、偏右
    g.ready = g.miss < 60 && !this.releaseBlock(sim);
  }

  /** 貨運：記錄每次觸地的下沉率，停妥在目的機場即送達 */
  _freight(sim, place, events) {
    const f = this.freight, t = sim.telemetry, p = this.prev;
    this.prev = { ground: t.onGround, vs: t.verticalSpeed };
    if (f.state === 'none' || f.state === 'delivered' || f.state === 'lost') return;
    if (sim.crashed) { f.state = 'lost'; f.integrity = 0; events.push({ type: 'lost' }); return; }
    if (f.state === 'loaded' && !t.onGround && t.agl > 30) f.state = 'enroute';
    if (f.state !== 'enroute') return;
    if (p && t.onGround && !p.ground) {
      const sink = Math.max(0, -p.vs) * FPM;
      if (sink > 40) {
        f.sink = Math.max(f.sink, sink);
        const hurt = clamp((sink - HARD_TOUCHDOWN) / 6, 0, 100);
        f.integrity = Math.max(0, f.integrity - hurt);
        events.push({ type: 'touchdown', sink, hurt });
      }
    }
    if (place.landed && t.onGround && t.groundSpeed < 15) {
      f.state = 'delivered';
      f.grade = f.integrity >= 100 ? (f.sink < 200 ? '輕柔著陸，貨物完好' : '貨物完好') : f.integrity > 0 ? '貨物受損' : '貨物全毀';
      f.score = Math.round(f.integrity * (f.sink < 200 ? 1 : 1 - 0.2 * clamp((f.sink - 200) / 400, 0, 1)));
      events.push({ type: 'delivered', freight: { ...f }, tons: this.mass / 1000 });
    }
  }
}
