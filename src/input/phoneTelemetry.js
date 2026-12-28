/**
 * phoneTelemetry.js — 電腦 → 手機的資料（純邏輯）
 *
 *   { t:'t', … }                     10 Hz 儀表、開關的實際狀態、警告
 *   { t:'v', k:事件, p:強度 0~1 }     發生當下立即送出：touchdown、sonic、stall、overg、crash、drop（棧板離艙）
 */
import { groundAlert } from '../audio/alerts.js';

const KT = 1.943844, FT = 3.28084;
const round = (v, d = 0) => { const k = 10 ** d; return Math.round(v * k) / k || 0; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class PhoneFeed {
  constructor() { this.wait = 0; this.prev = null; this.air = 0; }

  /**
   * @param {{ state:string, sim, warp:number, autopilot:boolean, note:string, view:string, drops:number, range }} s   drops 為本次飛行已離艙的棧板數；range 為 TargetRange
   * @returns {object[]} 本幀要送出的訊息
   */
  update(dt, { state, sim, warp = 1, autopilot = false, note = '', view = '', drops = 0, range = null }) {
    const out = [], t = sim.telemetry, c = sim.cfg, w = t.warnings ?? {}, p = this.prev;
    const same = p && p.sim === sim && t.time >= p.time && t.time - p.time < 5;      // 換機、傳送後不比較前後狀態
    const now = { sim, time: t.time, mach: t.mach, ground: t.onGround, crashed: t.crashed, stall: !!w.stall, overG: !!w.overG, vs: t.verticalSpeed, drops };
    if (state === 'flying' && same) {
      const event = (k, power) => out.push({ t: 'v', k, p: round(clamp(power, 0.1, 1), 2) });
      if (now.crashed && !p.crashed) event('crash', 1);
      else {
        if (now.ground && !p.ground && this.air > 0.8) event('touchdown', -p.vs / 4);
        if (p.mach < 1 && t.mach >= 1) event('sonic', 1);
        if (now.stall && !p.stall) event('stall', 0.7);
        if (now.overG && !p.overG) event('overg', 0.6);
        if (drops > p.drops) event('drop', 1);
      }
      this.air = now.ground ? 0 : this.air + (t.time - p.time);
    } else if (!same) this.air = now.ground ? 0 : 1;
    this.prev = now;
    if ((this.wait -= dt) <= 0 || out.length) {
      this.wait = 0.1;
      const i = sim.input, live = state === 'flying' || state === 'paused', q = c.propulsion, w0 = range?.armed ? range.weapons : null, bay = !!w0?.hasBay && !w0.heavy;
      out.push({
        t: 't', state: t.crashed && live ? 'crashed' : state, name: c.name, ias: round(t.eas * KT), alt: round(t.altitude * FT), agl: round(t.agl * FT), mach: round(t.mach, 2), g: round(t.nz, 1), hdg: round(t.heading),
        thr: round(i.throttle, 3), afterburner: !!i.afterburner, scramjet: !!i.scramjet, gearDown: !!i.gearDown, gear: round(t.gear, 2), flaps: round(i.flaps, 2), airbrake: round(i.airbrake, 2),
        burn: round(t.afterburner, 2), scram: round(t.scramjet, 2), warp, ap: autopilot, view, note,
        stall: live && !!w.stall, pull: live && !!groundAlert(t, c), overG: live && !!w.overG,
        ...(c.cargo || c.devices?.ramp ? { ramp: i.ramp ? 1 : 0, door: round(t.ramp, 2) } : {}), ...(c.cargo ? { load: round(t.cargoMass / 1000, 1) } : {}),
        ...(bay ? { ramp: i.ramp ? 1 : 0, door: round(w0.openness, 2) } : {}),
        ...(w0 ? { wpn: { on: range.active, mode: range.bombing ? 'ground' : 'air', gun: range.rounds, reload: round(range.reloading, 1), kinds: w0.kinds.map((k) => ({ k, name: w0.name(k), n: w0.count(k), max: w0.max(k), lock: round(range.locks[k], 2) })) } } : {}),
        has: { afterburner: !!q.thrustWet, scramjet: !!q.scramjet, cargo: !!c.cargo, bay: bay || (!c.cargo && !!c.devices?.ramp), weapons: !!w0 },
      });
    }
    return out;
  }
}
