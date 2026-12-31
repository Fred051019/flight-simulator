/** 雲脊號：甲板接觸、攔截索、升降機、磁軌彈射、碰撞 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { groundHeightNED } from '../src/world/terrainHeight.js';
import { prepareSpawn } from '../src/flight/spawns.js';
import { CarrierDeck, CARRIER, CATAPULTS, LAUNCH_Y, PARKED, RUNWAY } from '../src/carrier/carrierDeck.js';
import { CarrierOps, canOperate } from '../src/carrier/CarrierOps.js';

const all = Object.values(AIRCRAFT_CONFIGS), jets = all.filter(canOperate), H = 1 / 60;
function start(c, id) {
  const deck = new CarrierDeck(); deck.active = true;
  const sim = new FlightPhysicsEngine(c, { groundHeight: groundHeightNED, platform: deck }), ops = new CarrierOps(deck);
  sim.reset(prepareSpawn(c, id, groundHeightNED).init);
  ops.reset(sim, id === 'carrier');
  const log = [];
  const step = () => { if (!ops.before(sim, H)) { sim.update(H); ops.after(sim, H); } ops.refresh(sim); for (const e of ops.events) log.push(e.text); ops.events.length = 0; };
  return { deck, sim, ops, log, step, run: (s, f) => { for (let i = 0; i < s / H && !sim.crashed; i++) { if (f?.() === true) return true; step(); } return false; }, pos: () => deck.local(sim.x[0], sim.x[1], -sim.x[2]) };
}
/** 沿 3.5° 下滑道進場的簡單飛行員：桿控制高度偏差，油門維持速度 */
function pilot(w, V) {
  let I = 0.3;
  return () => {
    const { sim, ops } = w, t = sim.telemetry, g = ops.guide(sim), p = w.pos();
    if (!g) { sim.setInput({ pitch: 0, roll: 0, throttle: t.onGround ? 1 : sim.input.throttle }); return; }
    const want = -Math.tan(RUNWAY.glide) * t.groundSpeed - Math.max(-4, Math.min(4, g.high * 0.35)), e = want - t.verticalSpeed;
    const dv = V - t.tas; I = Math.max(0, Math.min(1, I + dv * 0.004 * H * 10));
    sim.setInput({ pitch: Math.max(-0.06, Math.min(0.06, e * 0.012)), roll: Math.max(-0.3, Math.min(0.3, -p.x * 0.004 - sim.x[4] * 0.03 - t.roll * 0.02)), throttle: Math.max(0, Math.min(1, I + dv * 0.06)) });
  };
}

test('只有戰機能使用母艦；大型機改為從旁通過', () => {
  assert.equal(jets.length, 9);
  const p = prepareSpawn(AIRCRAFT_CONFIGS['c-17'], 'carrier', groundHeightNED);
  assert.ok(!p.init.onGround && /太大/.test(p.notes[0]));
});

test('每架戰機：放手停在磁軌上不動；推滿油門彈射後能爬升', () => {
  for (const c of jets) {
    const w = start(c, 'carrier'), { sim, ops } = w;
    w.run(4); let p = w.pos();
    assert.ok(!sim.crashed && ops.state === 'ready' && Math.hypot(p.x, p.z - CATAPULTS[1].z0) < 0.6 && p.y > LAUNCH_Y + 1, `${c.id} 待命 ${JSON.stringify(p)} ${sim.crashReason}`);
    assert.match(ops.press(sim) ?? '', /油門/);
    sim.setInput({ throttle: 1, afterburner: !!c.propulsion.thrustWet }); w.run(5);
    assert.ok(Math.abs(w.pos().z - CATAPULTS[1].z0) < 1.5, `${c.id} 全推力仍被固定`);
    assert.equal(ops.press(sim), null);
    let low = 1e9, peak = 0;
    w.run(19, () => { peak = Math.max(peak, Math.abs(sim.telemetry.nx)); if (ops.state === 'free') { sim.setInput({ pitch: sim.telemetry.pitch < 12 ? 0.35 : 0, gearDown: false }); low = Math.min(low, w.pos().y); } });
    assert.ok(!sim.crashed && w.pos().y > 30 && low > LAUNCH_Y - 12, `${c.id} 離艦 ${sim.crashReason} ${ops.hit} 最低 ${low.toFixed(1)} 高 ${w.pos().y.toFixed(0)}`);
    assert.ok(peak < 4.5, `${c.id} 彈射 ${peak.toFixed(1)} G`);
  }
});

test('每架戰機：進場、勾索、牽引、升降機、再彈射', () => {
  for (const c of jets) {
    const w = start(c, 'landing'), { sim, ops, deck } = w, V = sim.telemetry.tas;
    assert.ok(w.run(100, () => { pilot.f ??= null; (w.f ??= pilot(w, V))(); return ops.state === 'trap'; }), `${c.id} 沒有勾到：${sim.crashReason} ${ops.hit} ${JSON.stringify(w.pos())} ${w.log}`);
    let g = 0;
    w.run(12, () => { g = Math.max(g, -sim.telemetry.nx); return ops.state === 'held'; });
    assert.ok(ops.state === 'held' && !sim.crashed && g < 5, `${c.id} 攔停 ${g.toFixed(1)} G ${sim.crashReason}`);
    sim.setInput({ throttle: 0, afterburner: false }); w.run(1.5);
    assert.equal(ops.press(sim), null); assert.equal(ops.state, 'tow');
    let bumps = '';
    const s = sim, t0 = s.time; let last = w.pos();
    w.run(140, () => {
      const p = w.pos(); if (Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) > 0.6) bumps += `跳動 ${JSON.stringify(last)}→${JSON.stringify(p)} `; last = p;
      const yaw = s._euler().heading;
      for (const [a, b, d] of c.hull) { const what = deck.solid(p.x + a * Math.sin(yaw) + b * Math.cos(yaw), p.y - d, p.z - a * Math.cos(yaw) + b * Math.sin(yaw)); if (what) bumps += `${what} ${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)} `; }
      return ops.state === 'ready';
    });
    assert.equal(bumps.slice(0, 300), '', c.id);
    assert.equal(ops.state, 'ready', `${c.id} ${JSON.stringify(w.pos())}`);
    assert.ok(s.time - t0 < 120);
    s.setInput({ throttle: 1, afterburner: !!c.propulsion.thrustWet, flaps: 0.5 }); w.run(4); assert.equal(ops.press(s), null);
    w.run(18, () => { if (ops.state === 'free') s.setInput({ pitch: s.telemetry.pitch < 12 ? 0.35 : 0 }); });
    assert.ok(!s.crashed && w.pos().y > 0, `${c.id} 再次離艦 ${w.pos().y} ${s.crashReason}`);
  }
});

test('從降落甲板任何停妥位置都能牽引；途中可以直達彈射位', () => {
  const c = AIRCRAFT_CONFIGS['f-22'];
  for (const [x, z, h] of [[0, 300, 0], [8, 150, 0], [0, 60, 0], [-10, -120, 0], [0, 235, 30]]) {
    const w = start(c, 'carrier'), { sim, ops } = w;
    sim.reset({ north: -(CARRIER.z + z), east: CARRIER.x + x, altitude: CARRIER.altitude + 2, onGround: true, heading: h, wind: [-20, 0, 0] }); ops.reset(sim); w.run(1);
    assert.equal(ops.press(sim), null); w.run(170, () => ops.state === 'ready'); assert.equal(ops.state, 'ready', `${x},${z}`);
  }
  const w = start(c, 'carrier'); w.sim.reset({ north: -(CARRIER.z + 200), east: CARRIER.x, altitude: CARRIER.altitude + 2, onGround: true }); w.ops.reset(w.sim); w.run(1); w.ops.press(w.sim); w.run(2); w.ops.press(w.sim); w.run(2);
  assert.equal(w.ops.state, 'ready'); assert.ok(Math.abs(w.pos().z - CATAPULTS[1].z0) < 0.5 && !w.sim.crashed);
});

test('自己滑上升降機：隨平台下降不彈跳、不損壞', () => {
  const w = start(AIRCRAFT_CONFIGS['f-35a'], 'carrier'), { sim, ops } = w;
  sim.reset({ north: -(CARRIER.z + 170), east: CARRIER.x + 40, altitude: CARRIER.altitude + 2, onGround: true, wind: [-20, 0, 0] }); ops.reset(sim); sim.setInput({ brake: 1 }); w.run(1);
  assert.equal(ops.refresh(sim).id, 'lift'); ops.press(sim);
  let off = 0; w.run(14, () => { off = Math.max(off, Math.abs(sim.telemetry.agl - 2)); });
  assert.ok(!sim.crashed && w.pos().y < LAUNCH_Y + 3 && off < 0.6, `${w.pos().y} ${off}`);
  ops.press(sim); w.run(14); assert.ok(!sim.crashed && w.pos().y > 1);
});

test('撞上艦體會墜毀，低速碰到停放的飛機只會停住', () => {
  const c = AIRCRAFT_CONFIGS['f-16c'], hit = (dx, dy, dz, heading = 0) => { const w = start(c, 'carrier'), h = (heading * Math.PI) / 180; w.sim.reset({ north: -(CARRIER.z + dz) - 300 * Math.cos(h), east: CARRIER.x + dx - 300 * Math.sin(h), altitude: CARRIER.altitude + dy, speed: 150, heading }); w.ops.reset(w.sim); w.run(5); return w.sim.crashed ? w.ops.hit ?? w.sim.crashReason : null; };
  assert.equal(hit(0, -30, 460), '艦尾'); assert.equal(hit(0, 60, -40), '指揮拱橋'); assert.equal(hit(182, -40, 98, 90) !== null, true); assert.equal(hit(0, 25, 200), null);
  const w = start(c, 'carrier'), q = PARKED.deck[0];
  w.sim.reset({ north: -(CARRIER.z + q.z), east: CARRIER.x + q.x + 24, altitude: CARRIER.altitude + 2, onGround: true, heading: 270 }); w.ops.reset(w.sim); w.sim.setInput({ throttle: 0.5 });
  w.run(12, () => { if (w.sim.telemetry.groundSpeed > 5) w.sim.setInput({ throttle: 0 }); });
  assert.ok(!w.sim.crashed && w.log.some((s) => /停放的戰機/.test(s)), `${w.sim.crashReason} ${w.log}`);
});
