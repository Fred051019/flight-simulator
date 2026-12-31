// 感官與氣動回饋：音速延遲、黑視、艙門與投彈對機身的影響
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SoundField } from '../src/audio/SoundField.js';
import { PilotStrain, blackoutGradient, gShake } from '../src/flight/PilotStrain.js';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { TargetRange } from '../src/gameplay/TargetRange.js';

const DT = 1 / 60;

test('音速延遲：每 340 公尺晚 1 秒；飛離時更晚，超音速遠離則聽不到', () => {
  const when = (distance, speed = 0) => { const f = new SoundField(); f.add({ x: 0, y: 0, z: 0 }, 'boom'); for (let t = DT; t < 60; t += DT) if (f.update(DT, { x: distance + speed * t, y: 0, z: 0 }).length) return t; return null; };
  for (const d of [340, 1700, 3400]) assert.ok(Math.abs(when(d) - d / 340) < 0.04, `${d}`);
  assert.ok(Math.abs(when(1700, 170) - 10) < 0.05); assert.equal(when(1700, 400), null);
  const f = new SoundField(); f.add({ x: 0, y: 0, z: 0 }, 'boom'); f.update(0, { x: 340, y: 0, z: 0 }); assert.equal(f.waves[0].t, 0);        // 暫停時不前進
});

test('黑視：持續高 G 才變暗，短暫高 G 與一般飛行不受影響，鬆桿後恢復', () => {
  const run = (p, s, g) => { for (let i = 0; i < s / DT; i++) p.update(DT, g); return p.dark; };
  assert.equal(run(new PilotStrain(), 20, 4), 0); assert.equal(run(new PilotStrain(), 0.6, 9), 0);
  const p = new PilotStrain(), dark = run(p, 6, 9); assert.ok(dark > 0.7 && dark <= 1, `${dark}`); assert.ok(run(p, 4, 1) < 0.05);
  assert.ok(gShake(9) > 0.95 && gShake(3) === 0 && gShake(9, true) === 0); assert.match(blackoutGradient(0.5), /^radial-gradient/);
});

test('彈艙與投彈：開艙減速並微幅低頭，投彈後變輕上浮，全程可控', () => {
  for (const id of ['b-1b', 'b-2', 'b-52h']) {
    const fly = (act) => {
      const c = AIRCRAFT_CONFIGS[id], sim = new FlightPhysicsEngine(c, { groundHeight: () => 0 }), r = new TargetRange(() => 0); r.setAircraft(c); r.load(sim); sim.reset({ altitude: 3000, speed: 185 });
      const log = { trace: [], up: -9, mass: sim.mass, pitch: sim.telemetry.pitch };
      for (let i = 0; i < 20 / DT; i++) {
        const t = i * DT; if (act && i === 9 * 60) r.launch('bomb');
        sim.setInput({ ramp: act && t > 2 ? 1 : 0 }); const before = sim.telemetry.verticalSpeed; sim.update(DT);
        if (r.update(DT, sim, { bay: act && t > 2 }).some((e) => e.type === 'drop')) log.at = i, log.vs = before; if (i === log.at + 3) log.up = sim.telemetry.verticalSpeed - log.vs;
        log.trace.push(sim.telemetry.pitch);
      }
      return { ...log, v: sim.telemetry.tas, crashed: sim.crashed };
    };
    const a = fly(true), b = fly(false), dip = Math.max(...b.trace.map((p, i) => p - a.trace[i]));      // 與不開艙的同一趟飛行逐刻比較
    assert.ok(b.v - a.v > 1 && b.v - a.v < 12, `${id} 減速 ${b.v - a.v}`); assert.ok(dip > 0.3 && dip < 3, `${id} 低頭 ${dip}`);
    assert.ok(a.up > 0.4 && a.up < 2.5, `${id} 上浮 ${a.up}`); assert.equal(a.crashed, false);
  }
});

test('轟炸機模型：左右彈艙門各為獨立節點', () => {
  const b = readFileSync(new URL('../models/bomber.glb', import.meta.url)), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), names = json.nodes.map((n) => n.name);
  for (const n of ['BombBay_L', 'BombBay_R']) { assert.ok(names.includes(n)); assert.equal(json.nodes.find((q) => q.name === n).children.length, 2); }
});
