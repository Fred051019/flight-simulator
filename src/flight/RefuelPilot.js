/**
 * RefuelPilot.js — 空中加油的隊形控制（可在 Node 測試）
 *
 * 自動：從會合、對接、受油到脫離全程代飛。
 * 輔助：靠近加油機後由程式穩住飛機，玩家的桿與油門改為「移動位置」：鬆手就停在原處。
 * 兩者共用同一個控制器，只透過 sim.setInput() 操作，與手動飛行受同樣的物理限制。
 */
import { BOOM_POINT, DROGUE_POINT } from '../config/RefuelConfigs.js';

const G = 9.80665, RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ASSIST = { range: 130, closure: 25, move: 1.6 };       // 輔助接手的距離（m）與接近速度（m/s）、玩家移動位置的速度（m/s）

export class RefuelPilot {
  constructor() { this.reset(); }
  reset() { this.stage = 'join'; this.wait = 0; this.target = null; this._i = 0; this._settle(); this.assisting = false; this.push = 0; }

  _settle() { this._speed = undefined; this._acc = 0; this._rpm = null; }

  /** 輔助是否應該接手 */
  ready(r) { return r.active && r.phase !== 'join' && r.gap < ASSIST.range * (this.assisting ? 1.4 : 1) && (this.assisting || Math.abs(r.vel[2]) < ASSIST.closure); }

  /** 自動加油 */
  auto(dt, sim, r, controls) {
    this.assisting = false;
    const g = r.goal, o = r.off, v = r.vel, still = Math.hypot(...v), back = r.boom ? 12 : 7;
    this.wait += dt;
    let target = [g[0], g[1] - (r.boom ? 2.5 : 0), g[2] + back], creep = null;
    if (r.phase === 'join' || (this.stage === 'join' && r.gap > 60)) { this.stage = 'join'; target = [g[0], g[1] - 6, g[2] + 40]; }
    else if (r.connected) { this.stage = 'hold'; target = r.boom ? BOOM_POINT : [DROGUE_POINT[0], DROGUE_POINT[1], DROGUE_POINT[2] - (r.full ? -3 : 3)]; if (!r.boom) creep = 0.9; }
    else {
      if (this.stage === 'join' || this.stage === 'hold') { this.stage = 'pre'; this.wait = 0; }
      if (this.stage === 'pre') {
        const e = Math.hypot(o[0], r.rel[1] - target[1], r.rel[2] - target[2]);
        if (e > 1.6 || still > 0.7 || (r.boom ? r.arm.deployed : r.reel) < 1) this.wait = 0;
        if (this.wait > 2) this.stage = 'in';
      }
      if (this.stage === 'in') {
        if (r.boom) { target = BOOM_POINT; creep = 1.1; }
        else {
          creep = 1.2; target = [g[0], g[1], g[2] - 4];                          // 穿過浮錨平面；側向誤差大時先停下來對準
          if (o[2] < 3 && o[2] > 0.8 && Math.hypot(o[0], o[1]) > 0.35) target[2] = g[2] + 2;
          if (o[2] < -0.3) { this.stage = 'pre'; this.wait = 0; }
        }
      }
    }
    this.fly(dt, sim, r, target, controls, creep);
  }

  /** 對接輔助；move：玩家的輸入 { right, up, ahead }，各 -1～1 */
  assist(dt, sim, r, controls, move) {
    if (!this.assisting) { this.assisting = true; this.target = [...r.rel]; this.target[2] -= clamp(r.vel[2], 0, 12) * 1.2; this._settle(); }
    const T = this.target, far = r.gap > 40 ? 3 : 1, m = ASSIST.move * far * (r.connected ? 0.6 : 1) * (sim.cfg.category === 'airliner' ? 0.7 : 1), k = m * dt;
    T[0] += move.right * k; T[1] += move.up * k; T[2] -= move.ahead * k;
    for (let i = 0; i < 3; i++) T[i] = clamp(T[i], r.rel[i] - 2 * far, r.rel[i] + 2 * far);    // 目標不會離飛機太遠，鬆手後很快停住
    const g = r.boom ? BOOM_POINT : DROGUE_POINT;
    T[2] = Math.max(T[2], g[2] - (r.boom ? 3 : 9)); T[1] = Math.min(T[1], g[1] + (r.boom ? 2 : 3));   // 擋住撞向加油機的方向
    // 大致對準、而且玩家沒有按那個方向時，慢慢貼向對接位置
    const aim = r.connected && !r.boom ? DROGUE_POINT : r.goal, close = Math.hypot(r.off[0], r.off[1]) < 2.5 && r.off[2] < 16;
    if (close) { if (!move.right) T[0] += (aim[0] - T[0]) * Math.min(1, dt * 0.9); if (!move.up) T[1] += (aim[1] - T[1]) * Math.min(1, dt * 0.9); if (r.boom && !move.ahead && Math.abs(r.off[2]) < 2.5) T[2] += (aim[2] - T[2]) * Math.min(1, dt * 0.9); }
    this.fly(dt, sim, r, T, controls, r.gap > 40 ? 6 : 1.8, [move.right * m, move.up * m, move.ahead * m]);
  }

  /**
   * 飛到加油機座標的 target 並停住
   * @param {number|null} creep 前後方向的速度上限（m/s）；null 為依距離
   * @param {number[]} lead 目標本身的移動速度（右、上、前），玩家按住方向時使用
   */
  fly(dt, sim, r, target, controls, creep = null, lead = [0, 0, 0]) {
    const t = sim.telemetry, c = sim.cfg, big = c.category === 'airliner', v = r.vel;
    const ex = target[0] - r.rel[0], ey = target[1] - r.rel[1], ez = r.rel[2] - target[2], far = r.gap > 250;
    /* 前後：遠處依煞停距離決定接近速度 */
    const cap = creep ?? 45, brake = big ? 0.12 : 0.25, want = clamp(lead[2] + Math.sign(ez) * Math.min(Math.abs(ez) * (big ? 0.14 : 0.22), Math.sqrt(2 * brake * Math.abs(ez))), creep === null ? -12 : -Math.max(1.5, cap), cap);
    const dv = want - v[2], p = c.propulsion, mix = 1 - Math.exp(-dt / 0.35);
    // 量測目前的加速度，換算還差多少轉速；引擎反應慢，所以油門多推一些來抵銷延遲
    const now = this._speed === undefined ? 0 : (v[2] - this._speed) / dt; this._speed = v[2];
    this._acc += (now - this._acc) * mix; this._rpm = this._rpm === null ? t.rpm : this._rpm + (t.rpm - this._rpm) * mix;
    const power = Math.max(0.5, t.thrust / t.mass / Math.max(0.1, t.rpm)), a = clamp(dv * (big ? 0.35 : 0.6), -1.5, 1.5);
    const spool = clamp(this._rpm + (a - this._acc) / power, 0, 1), boost = clamp(p.spoolTime * 1.1, 1, 3), thr = (t.rpm + (spool - t.rpm) * boost - p.idle) / (1 - p.idle);
    const wet = !!p.thrustWet && (controls.afterburner ? dv > 0.5 : dv > 6 && t.rpm > 0.95);
    Object.assign(controls, { throttle: clamp(thr, 0, 1), afterburner: wet, scramjet: false, gearDown: false, flaps: 0, airbrake: dv < -5 && thr < 0.03 ? 1 : dv > -2 ? 0 : controls.airbrake });
    /* 上下 */
    const vy = clamp(lead[1] + ey * (big ? 0.18 : 0.4), far ? -25 : -4, far ? 15 : 4), up = clamp((vy - v[1]) * (big ? 0.42 : 1.1), big ? -2 : -4, big ? 2 : 4), gamma = Math.asin(clamp(t.verticalSpeed / Math.max(60, t.tas), -1, 1));
    const load = (Math.cos(gamma) + up / G) / Math.max(0.6, Math.cos(t.roll * RAD));
    this._i = clamp(this._i + (load - t.nz) * dt * 0.12, -0.35, 0.35);
    const pitch = clamp((load - 1) / (c.fcs.nzMax - 1) + (load - t.nz) * (big ? 0.12 : 0.05) + this._i, -1, 1);
    /* 左右 */
    const lim = far ? 28 : 12, vx = clamp(lead[0] + ex * (big ? 0.13 : 0.25), far ? -60 : -3, far ? 60 : 3), bank = clamp(Math.atan(((vx - v[0]) * (big ? 0.32 : 0.5)) / G) / RAD, -lim, lim);
    const roll = clamp((bank - t.roll) * 0.03 - t.rollRate * 0.006, -0.5, 0.5);
    sim.setInput({ pitch, roll, yaw: 0, throttle: controls.throttle, afterburner: wet, scramjet: false, airbrake: controls.airbrake, flaps: 0, gearDown: false, brake: 0, reverse: false });
  }
}
