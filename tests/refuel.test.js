/** 空中加油：受油方式、硬管與軟管對接、輸油、對接輔助、碰撞 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine, sampleAtmosphere } from '../src/physics/FlightPhysicsEngine.js';
import { BOOM_POINT, REFUEL, TANKER, refuelSpeed, refuelsNeeded } from '../src/config/RefuelConfigs.js';
import { RefuelSystem, tankerCall } from '../src/gameplay/RefuelSystem.js';
import { RefuelPilot } from '../src/flight/RefuelPilot.js';

const H = 1 / 30;
function setup(id, { near = true, fuel = 0.35, mach = 0, altitude = 7600 } = {}) {
  const c = AIRCRAFT_CONFIGS[id], sim = new FlightPhysicsEngine(c, { groundHeight: () => 0 }), r = new RefuelSystem(), pilot = new RefuelPilot(), controls = { throttle: 0.6 };
  sim.reset({ altitude, ...(mach ? { mach } : { speed: refuelSpeed(c) * Math.sqrt(1.225 / sampleAtmosphere(altitude).density) }), fuel: c.mass.maxFuel * fuel }); r.setAircraft(c); controls.throttle = sim.input.throttle;
  const why = r.start(sim, null, near), log = [];
  const run = (seconds, fly, until = () => false) => { for (let i = 0; i < seconds / H && !sim.crashed; i++) { fly?.(); sim.update(H); log.push(...r.update(H, sim)); if (until()) return i * H; } return seconds; };
  return { c, sim, r, pilot, controls, run, log, why, auto: () => pilot.auto(H, sim, r, controls) };
}
const has = (log, type) => log.filter((e) => e.type === type);

test('受油方式：美國空軍機型用硬管，艦載機與歐洲戰機用軟管，民航機不能加油', () => {
  const by = (type) => Object.keys(REFUEL).filter((k) => REFUEL[k].type === type).sort();
  assert.deepEqual(by('probe'), ['fa-18e', 'fa-37', 'gripen-e', 'rafale', 'typhoon']);
  assert.deepEqual(by('boom'), ['b-1b', 'b-2', 'b-52h', 'c-17', 'c-5m', 'darkstar', 'f-15ex', 'f-16c', 'f-22', 'f-35a']);
  for (const id of Object.keys(AIRCRAFT_CONFIGS)) if (!/^(a350|b787)/.test(id)) assert.ok(REFUEL[id], id);
  const r = new RefuelSystem(); r.setAircraft(AIRCRAFT_CONFIGS['b787-9']); assert.equal(r.available, false);
});

for (const id of Object.keys(REFUEL)) test(`${id}：自動加油，由預備位置接上並輸油`, () => {
  const s = setup(id), { r, sim } = s, before = sim.fuel, took = s.run(150, s.auto, () => r.given > 300);
  assert.ok(!sim.crashed, `${id} ${sim.crashReason}`); assert.ok(r.given > 300, `${id} ${took} s ${r.phase} ${r.gap} ${r.off} ${s.pilot.stage}`);
  assert.equal(has(s.log, 'contact').length, 1); assert.ok(sim.fuel > before);
  s.run(40, s.auto); assert.equal(has(s.log, 'disconnect').length, 0, `${id} 受油中不應脫離`); assert.ok(r.flowing);
});

for (const id of ['f-16c', 'typhoon', 'b-52h']) test(`${id}：由後方 6 km 會合，加滿後加油機離開`, () => {
  const s = setup(id, { near: false, fuel: id === 'b-52h' ? 0.8 : 0.5, mach: 0.8, altitude: 9000 }); assert.equal(s.why, '');
  s.run(1500, s.auto, () => s.r.phase === 'clear');
  assert.ok(!s.sim.crashed); assert.equal(s.r.phase, 'clear', `${s.r.phase} ${s.r.off} fuel ${s.sim.fuel}`);
  assert.ok(s.r.full); assert.ok(s.sim.fuel > s.c.mass.maxFuel * 0.98 || s.sim.mass > s.c.mass.maxTakeoff - 500);
  s.run(60, () => s.sim.setInput({ throttle: 0.6, pitch: 0, roll: 0 })); assert.equal(s.r.phase, 'idle');
});

test('對接輔助：鬆手時停在原處，按住前進就能接上硬管與軟管', () => {
  for (const id of ['f-15ex', 'fa-18e', 'c-17']) {
    const s = setup(id), { r } = s, idle = { right: 0, up: 0, ahead: 0 };
    s.run(20, () => s.pilot.assist(H, s.sim, r, s.controls, idle));
    const at = [...r.rel]; s.run(15, () => s.pilot.assist(H, s.sim, r, s.controls, idle));
    assert.ok(Math.hypot(...r.rel.map((v, i) => v - at[i])) < 1.5, `${id} 漂移`);
    const key = (e) => (Math.abs(e) > 1.2 ? Math.sign(e) : 0), move = () => ({ right: key(-r.off[0]), up: key(-r.off[1]), ahead: r.connected ? (!r.boom && r.slack < 2.5 ? 1 : 0) : r.off[2] > (r.boom ? 1.2 : -9) ? 1 : 0 });   // 像鍵盤一樣，只有按與不按
    s.run(120, () => s.pilot.assist(H, s.sim, r, s.controls, move()), () => r.flowing);
    assert.ok(r.flowing, `${id} ${r.phase} ${r.off}`);
  }
});

test('軟管：太快或沒對準都接不上，浮錨會被撞開', () => {
  const s = setup('rafale'), { r } = s; s.run(12, s.auto);
  const pass = (side, speed) => { r.phase = 'astern'; r._events = []; r.swing = [0, 0, 0, 0]; r.off = [side, 0, -0.01]; r._was = [side, 0, 0.05]; r.vel = [0, 0, speed]; r._hose(); return r._take().find((e) => e.type !== 'call'); };
  assert.equal(pass(0.1, 5).why, 'fast'); assert.equal(pass(0.1, 0.1).why, 'slow'); assert.equal(pass(1, 1.5).why, 'side'); assert.equal(pass(0.1, 1.5).type, 'contact');
});

test('硬管：離開活動範圍就脫離', () => {
  const s = setup('f-22'), { r } = s; s.run(120, s.auto, () => r.flowing); assert.ok(r.connected);
  s.run(30, () => s.pilot.fly(H, s.sim, r, [BOOM_POINT[0], BOOM_POINT[1] - 9, BOOM_POINT[2]], s.controls), () => !r.connected);
  assert.equal(has(s.log, 'disconnect').at(-1).why, 'limit'); assert.equal(r.flow, 0);
});

test('撞上加油機會墜毀；太低、快到目的地、油箱全滿時不能呼叫', () => {
  const s = setup('f-16c'); s.run(120, () => s.pilot.fly(H, s.sim, s.r, [0, 0.5, 5], s.controls)); assert.equal(s.sim.crashReason, 'MIDAIR');
  const q = setup('f-16c'), nav = (d) => ({ active: true, state: { distance: d }, field: { x: 0, z: -9e5 } });
  assert.match(q.r.block(q.sim, nav(40)), /目的地/); assert.equal(q.r.block(q.sim, nav(900)), '');
  q.sim.fuel = q.c.mass.maxFuel; q.sim._updateMass(); assert.match(q.r.block(q.sim, nav(900)), /全滿/);
  q.sim.reset({ altitude: 1500, mach: 0.6 }); assert.match(q.r.block(q.sim, nav(900)), /10,000/);
});

test('跨洋航程估算：F-16C 飛桃園到洛杉磯要加油數次，短程不用', () => {
  const c = AIRCRAFT_CONFIGS['f-16c']; assert.ok(refuelsNeeded(c, 5900, c.mass.maxFuel) >= 3); assert.equal(refuelsNeeded(c, 430, c.mass.maxFuel), 0);
  assert.equal(refuelsNeeded(AIRCRAFT_CONFIGS['b787-9'], 9000, 1), 0);
  for (const id of ['join', 'precontact', 'contact', 'limit', 'backout', 'complete', 'leave', 'lost']) assert.ok(tankerCall(id, 'VIPER 11', true).zh);
  assert.ok(TANKER.boom.rate > TANKER.hose.rate);
});
