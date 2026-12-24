/**
 * Autopilot.js — 自動駕駛：沿航線飛往目的地、進場、自動降落（純函式風格，可在 Node 測試）
 *
 * 只透過 sim.setInput() 操作，與玩家受同一套物理限制。油門、襟翼、起落架寫入 InputManager 的狀態，
 * 解除後從目前位置直接接手，不會跳動。
 *
 * 階段：climb → cruise → descent → ils（沿航向道與下滑道）→ flare → rollout → 完成
 */
import { CRUISE_ALTITUDE, GLIDE } from '../world/NavigationSystem.js';
import { fromField } from '../world/geoTerrain.js';
import { wrap180 } from '../world/geodesy.js';

const KT = 0.514444, FT = 0.3048, RAD = Math.PI / 180, G = 9.80665;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const GATE = 27000;                                  // 最後進場航道的切入點，距瞄準點（m）

/** 進場速度（等效空速 m/s）。運輸機的重量差距很大，依目前總質量換算 */
export const approachSpeed = (c, mass) => (c.speeds ? c.speeds.approach * Math.sqrt((mass ?? c.speeds.refMass) / c.speeds.refMass) : c.id === 'darkstar' ? 125 : c.category === 'airliner' ? 77 : 78);
export const cruiseMach = (c) => (c.speeds ? c.speeds.cruiseMach : c.category === 'airliner' ? 0.85 : c.id === 'darkstar' ? 0.95 : 0.88);

export class Autopilot {
  constructor(groundHeight = () => 0) { this.ground = groundHeight; this.on = false; this.phase = 'off'; }

  engage(sim) {
    const t = sim.telemetry;
    this.on = true; this.captured = false; this.done = false; this.phase = 'climb';
    // 已在高空時保持目前高度；運輸機越重，能維持的巡航高度越低（35,000 → 27,000 ft）
    const heavy = sim.cfg.speeds ? clamp((sim.mass / sim.cfg.mass.maxTakeoff - 0.62) / 0.36, 0, 1) : 0;
    this.level = t.altitude > 27000 * FT ? t.altitude : CRUISE_ALTITUDE - heavy * 8000 * FT;
    this._i = 0; this._thr = 0; this._sink = null;
  }
  disengage() { this.on = false; this.phase = 'off'; }

  /**
   * @param {object} nav NavigationSystem @param {object} controls InputManager.state（throttle、flaps、gearDown、airbrake…）
   */
  update(dt, sim, nav, controls) {
    if (!this.on) return;
    const t = sim.telemetry, c = sim.cfg, n = nav.state, liner = c.category === 'airliner', vApp = approachSpeed(c, sim.mass), main = c.gear.wheels[1].pos[2];
    controls.afterburner = false; controls.scramjet = false;
    if (t.onGround || this.phase === 'rollout') { if (this.phase === 'flare' || this.phase === 'rollout') return this._rollout(sim, nav, controls); }

    /* 橫向：先飛向切入點，接近延長線後切入航向道 */
    const f = nav.field, vn = sim.x[3], ve = sim.x[4], v = Math.max(t.tas, 40), track = v > 45 && !t.onGround ? Math.atan2(ve, vn) / RAD : t.worldHeading;
    const gate = fromField(f, 0, GATE), gx = gate.x - n.x, gz = gate.z - n.z, toGate = Math.hypot(gx, gz);
    if (!this.captured && ((toGate < 4500 || (n.out > 7000 && n.out < GATE * 2.8 && Math.abs(n.right) < Math.max(2500, n.out * 0.12))) && Math.abs(wrap180(track - nav.runwayCourse)) < 125)) this.captured = true;
    if (this.captured && (n.out < 0 && t.agl > 200)) { this.captured = false; }                     // 錯過跑道：重新繞回切入點
    const course = this.captured ? nav.runwayCourse - Math.atan2(n.right, Math.max(1800, v * 17)) / RAD : Math.atan2(gx, -gz) / RAD;
    const err = wrap180(course - track), low = t.agl < 120, rate = clamp(err * 0.09, -3, 3), limit = low ? 8 : liner ? 25 : 40;
    let bank = clamp(Math.atan((v * rate * RAD) / G) / RAD, -limit, limit);
    if (t.agl < 40 && this.phase !== 'ils' && this.phase !== 'flare') bank = 0;

    /* 垂直 */
    const togo = this.captured ? n.out : toGate + GATE, profile = f.elevation + togo * Math.tan(2.5 * RAD) - 300;
    const min = f.elevation + 950;
    let H, vs, wasIls = this.phase === 'ils' || this.phase === 'flare';
    if (this.captured && (wasIls || (n.above > -25 && togo < 60000 && Math.abs(n.right) < 1500))) {
      if (this.phase !== 'flare') this.phase = 'ils';
      vs = -t.groundSpeed * Math.tan(GLIDE) - clamp(n.above * 0.09, -6, 6);
      const wheel = t.agl - main, flare = clamp(-t.verticalSpeed * (liner ? 4.6 : 3.4), 8, 24);
      if (this.phase === 'flare' || (wheel < flare && t.agl < 60)) { this.phase = 'flare'; vs = -(0.7 + wheel * 0.17); }
    } else {
      H = Math.min(this.level, Math.max(min, this.captured ? Math.min(profile, Math.max(min, t.altitude)) : profile));
      let top = -Infinity;                                                                          // 前方 80 秒內的地形
      for (let k = 0; k <= 8; k++) top = Math.max(top, this.ground(sim.x[0] + vn * k * 10, sim.x[1] + ve * k * 10));
      if (!this.captured || n.out > 15000) H = Math.max(H, top + 350);
      this.phase = H >= this.level - 1 ? (t.altitude < H - 300 ? 'climb' : 'cruise') : t.altitude < H - 300 ? 'climb' : 'descent';
      vs = clamp((H - t.altitude) * 0.07, liner ? -16 : -32, liner ? 17 : 45);
    }

    /* 速度 */
    const below = t.altitude < 10500 * FT, cruise = cruiseMach(c) * t.speedOfSound * Math.sqrt(t.density / 1.225);
    let V = Math.min(cruise, (liner ? 305 : 330) * KT);
    if (below) V = Math.min(V, (c.id === 'darkstar' ? 330 : 250) * KT);
    if (this.phase !== 'climb' && this.phase !== 'cruise') {
      const out = this.captured ? n.out : togo;
      if (out < 32000) V = Math.min(V, vApp * 1.45, c.speeds ? c.devices.flaps.maxSpeed * 0.9 : Infinity);
      if (out < 17000) V = Math.min(V, vApp * 1.2);
      if (out < 11500) V = vApp + 3;
      if (out < 24000) controls.flaps = Math.max(controls.flaps, 0.5);
      if (out < 13500 && t.eas < c.devices.gear.maxSpeed) controls.gearDown = true;
      if (out < 11000) controls.flaps = 1;
    }
    if (this.phase === 'climb' || this.phase === 'cruise') {
      if (t.agl > 40 && t.verticalSpeed > 1) controls.gearDown = false;
      if (t.eas > vApp * 1.22 && t.agl > 250) controls.flaps = 0;
      controls.airbrake = 0;
      if (this.phase === 'climb') vs *= clamp((t.eas - Math.min(V, vApp * (c.speeds ? 1.36 : 1.12))) / 14 + 0.45, 0.12, 1);
    } else controls.airbrake = t.eas > V + 8 && this.phase !== 'flare' ? 1 : t.eas < V + 3 ? 0 : controls.airbrake;
    if (controls.flaps && t.eas > c.devices.flaps.maxSpeed * 0.98) controls.flaps = 0;
    const dv = V - t.eas, acc = this._v === undefined ? 0 : (t.eas - this._v) / dt; this._v = t.eas; this._acc = (this._acc ?? 0) + (acc - (this._acc ?? 0)) * Math.min(1, dt * 2);
    controls.throttle = this.phase === 'flare' ? Math.max(0, controls.throttle - dt * (c.devices.flaps.blown ? 0.1 : 0.35)) : clamp(controls.throttle + clamp((dv * 0.05 - this._acc * 0.32) * dt, -0.25 * dt, 0.25 * dt), 0, 1);

    /* 航跡角 → 負載 → 桿量 */
    const gamma = Math.asin(clamp(t.verticalSpeed / v, -1, 1)), want = Math.asin(clamp(vs / v, -0.35, 0.35)), dn = clamp(((want - gamma) * v * (this.phase === 'flare' ? 1.5 : 0.75)) / G, liner ? -0.25 : -0.5, liner ? 0.3 : 0.6);
    const load = (Math.cos(gamma) + dn) / Math.max(0.5, Math.cos(t.roll * RAD));
    this._i = clamp(this._i + (load - t.nz) * dt * 0.12, -0.35, 0.35);
    const stick = clamp((load - 1) / (c.fcs.nzMax - 1) + (load - t.nz) * (liner ? 0.12 : 0.05) + this._i, -1, 1);
    const roll = clamp((bank - t.roll) * 0.03 - t.rollRate * 0.006, -0.6, 0.6);
    // 觸地前以方向舵消除偏流角
    const yaw = this.phase === 'flare' ? clamp(wrap180(nav.runwayCourse - t.worldHeading) * 0.12, -0.5, 0.5) : 0;
    sim.setInput({ pitch: stick, roll, yaw, throttle: controls.throttle, flaps: controls.flaps, gearDown: controls.gearDown, airbrake: controls.airbrake, afterburner: false, scramjet: false, brake: 0, reverse: false });
  }

  _rollout(sim, nav, controls) {
    const t = sim.telemetry, n = nav.state;
    this.phase = 'rollout';
    Object.assign(controls, { throttle: 0, airbrake: t.groundSpeed > 25 ? 1 : 0, afterburner: false });
    const course = nav.runwayCourse - clamp(n.right * 0.25, -8, 8), yaw = clamp(wrap180(course - t.worldHeading) * 0.14 - t.yawRate * 0.05, -0.7, 0.7);
    const slow = t.groundSpeed < 12;
    sim.setInput({ pitch: 0, roll: clamp(-t.roll * 0.05, -0.4, 0.4), yaw, throttle: 0, airbrake: controls.airbrake, flaps: controls.flaps, gearDown: true, brake: t.groundSpeed > 60 ? 0.35 : 0.6, reverse: t.groundSpeed > 32, afterburner: false });
    if (slow) { controls.airbrake = 0; controls.flaps = 0; this.done = true; this.disengage(); }
  }
}
