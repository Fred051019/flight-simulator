/**
 * WaterContact.js — 機體接觸水面後的力與判定（不引用 Three.js，不修改物理引擎）
 *
 * 物理引擎平時把水面當成下方的表面。機腹或機輪碰到水面的瞬間：
 *   過快、下沉過大或姿態不正 → 視同撞擊，墜毀
 *   其餘 → 水上迫降：支撐面改為水底（immersion），由此處施加浮力與水阻，滑行停止後結束飛行
 */
import { getWaterHeight, immersion } from '../world/terrainHeight.js';

const G = 9.80665;

export class WaterContact {
  reset() { immersion.on = false; this.time = 0; this.out = { x: 0, z: 0 }; }
  constructor() { this.reset(); }

  /** 在 sim.update() 之後呼叫。@returns {null|{ x, z, level, strength }} 需要濺水時回傳位置與強度；x、z 之外另含水平速度 vx、vz */
  update(sim, dt) {
    const t = sim.telemetry, c = sim.cfg, s = sim.x;
    if (this.sim !== sim || sim.time < this.last) { this.sim = sim; this.reset(); }
    this.last = sim.time;
    if (this.done) { if (!sim.crashed) this.done = false; return null; }
    if (!immersion.on && t.agl > 60 && !sim.crashed) return null;
    const level = getWaterHeight(s[1], -s[0]);
    if (level === -Infinity) { if (immersion.on && !sim.crashed) this._end(sim, 'WATER'); immersion.on = false; return null; }
    const belly = Math.max(...c.hull.map((h) => h[2])), reach = sim.pos.gear > 0.5 ? Math.max(belly, c.gear.wheels[1].pos[2] - 0.4) : belly;
    const height = -s[2] - level, speed = Math.hypot(s[3], s[4]), at = (strength) => Object.assign(this.out, { x: s[1], z: -s[0], vx: s[4], vz: -s[3], level, strength });
    if (!immersion.on) {
      if (!sim.crashed && height > reach) return null;
      if (sim.crashed || t.verticalSpeed < -5.5 || speed > 105 || Math.abs(t.roll) > 20 || t.pitch < -4 || t.pitch > 25) { this._end(sim, 'WATER'); return at(6); }
      immersion.on = true; this.time = 0;
      return at(3);
    }
    this.time += dt;
    t.agl = Math.max(0, height - belly);                      // 高度表以水面為準，不顯示到水底的深度
    // 浮力把機腹托在水線附近；水阻與速度平方成正比
    const sink = belly * 0.6 - height, k = Math.exp(-(0.012 + 0.02 * Math.min(1, Math.max(0, sink + 1))) * speed * dt - 0.12 * dt);
    s[3] *= k; s[4] *= k;
    s[5] -= (G + 7 * sink + 3.2 * s[5]) * Math.min(dt, 0.05);
    for (let i = 10; i < 13; i++) s[i] *= Math.exp(-2.5 * dt);
    if (sim.crashed || this.time > 14 || speed < 4) { this._end(sim, 'DITCHED'); return at(0.5); }
    return at(Math.min(2.2, speed / 32) * Math.min(1, dt * 60));
  }

  _end(sim, reason) {
    const t = sim.telemetry;
    sim.crashed = t.crashed = true; sim.crashReason = t.crashReason = reason;
    this.done = true; immersion.on = false;
  }
}
