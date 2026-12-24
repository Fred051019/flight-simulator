// 大型軍機：後掠翼時程、減速傘、六支起落架、機腹艙門
import test from 'node:test';
import assert from 'node:assert/strict';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';

const make = (id, state) => new FlightPhysicsEngine(AIRCRAFT_CONFIGS[id], { groundHeight: () => 0 }).reset(state);
const run = (sim, seconds, control) => { for (let i = 0; i < seconds * 60 && !sim.crashed; i++) { if (control) sim.setInput(control(sim.telemetry)); sim.update(1 / 60); } return sim.telemetry; };
const hold = (alt, extra = {}) => (t) => ({ throttle: 1, pitch: Math.max(-0.3, Math.min(0.3, (alt - t.altitude) * 0.002 - t.verticalSpeed * 0.02)), ...extra });

test('B-1B：主翼後掠角隨馬赫數連續增加，低速完全展開', () => {
  const { schedule, sweepFrom, sweepTo } = AIRCRAFT_CONFIGS['b-1b'].geometry.swing;
  assert.equal(sweepFrom, 15); assert.equal(sweepTo, 67.5);
  for (let i = 1; i < schedule.length; i++) assert.ok(schedule[i][0] > schedule[i - 1][0] && schedule[i][1] >= schedule[i - 1][1]);
  const slow = make('b-1b', { altitude: 3000, speed: 130 }); assert.ok(run(slow, 12, () => ({ throttle: 0.6 })).wing < 0.05);
  const fast = make('b-1b', { altitude: 9000, mach: 0.9 }), t = run(fast, 40, hold(9000, { afterburner: true }));
  assert.ok(t.mach > 0.85 && t.wing > 0.5, `mach ${t.mach} wing ${t.wing}`);
});

test('B-52H：只在落地後才放減速傘，並明顯縮短滑行距離', () => {
  const stop = (airbrake) => {
    const c = AIRCRAFT_CONFIGS['b-52h'], sim = make('b-52h', { altitude: c.gear.wheels[0].pos[2] + 1, speed: c.speeds.approach, flaps: 1, gearDown: true, fuel: 30000 });
    let x0 = null, best = 0;
    for (let i = 0; i < 60 * 60 && !sim.crashed; i++) {
      const t = sim.telemetry; sim.setInput({ throttle: 0, airbrake, brake: t.onGround ? 0.35 : 0 }); sim.update(1 / 60);
      if (sim.telemetry.onGround && x0 === null) x0 = sim.x[0];
      best = Math.max(best, sim.telemetry.chute);
      if (x0 !== null && sim.telemetry.groundSpeed < 3) return { d: sim.x[0] - x0, best, t: sim.telemetry };
    }
    assert.fail(`沒有停下：${sim.crashReason}`);
  };
  const free = stop(0), chute = stop(1);
  assert.equal(free.best, 0); assert.ok(chute.best > 0.95); assert.ok(chute.d < free.d * 0.65, `${chute.d} / ${free.d}`);
  assert.ok(chute.t.chute < 0.3, '停下時傘衣應已垂下');
  const air = make('b-52h', { altitude: 2000, speed: 75, flaps: 1 }); run(air, 6, () => ({ throttle: 0.6, airbrake: 1 })); assert.equal(air.telemetry.chuteOut, false);
});

test('B-52H：六支起落架都有獨立的支柱壓縮量，機翼水平停放', () => {
  const sim = make('b-52h', { onGround: true }), t = run(sim, 8, () => ({ throttle: 0, brake: 1 }));
  assert.equal(t.strut.length, 6); for (let i = 0; i < 4; i++) assert.ok(t.strut[i] > 0.02, `支柱 ${i}`);
  assert.ok(Math.abs(t.roll) < 1.5 && Math.abs(t.pitch) < 2.5);
});

test('B-2：沒有垂直尾翼仍能維持航向，側滑受控', () => {
  const sim = make('b-2', { altitude: 4000, speed: 170 }); run(sim, 4, () => ({ throttle: 0.6, yaw: 1 }));
  const t = run(sim, 14, () => ({ throttle: 0.6, yaw: 0 })); assert.ok(Math.abs(t.beta) < 1.5, `beta ${t.beta}`); assert.ok(!sim.crashed);
});

test('機腹艙門：三款都能開關，開啟時阻力增加', () => {
  for (const id of ['b-1b', 'b-2', 'b-52h']) {
    const speed = (ramp) => run(make(id, { altitude: 5000, speed: 170 }), 14, (t) => ({ ...hold(5000)(t), throttle: 0.5, ramp }));
    const shut = speed(0), open = speed(1);
    assert.equal(shut.ramp, 0); assert.ok(open.ramp > 0.99, id); assert.ok(open.tas < shut.tas, id);
  }
});
