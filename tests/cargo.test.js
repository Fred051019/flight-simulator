import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRCRAFT_CONFIGS, getAircraftConfig } from '../src/config/AircraftConfigs.js';
import { airdropInit, dropSpeedOf } from '../src/flight/spawns.js';
import { CargoSystem, canopyDiameter, dropScore, loadOptions, stepDrop, stowPallets } from '../src/gameplay/CargoSystem.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { DROP_ZONES, RUN_IN } from '../src/world/dropZones.js';
import { groundHeightNED, isWater } from '../src/world/terrainHeight.js';

const TRANSPORTS = ['c-17', 'c-5m'], clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mission = (id, { mode = 'airdrop', zone = 'desert', load = 1 } = {}) => {
  const config = getAircraftConfig(id), sim = new FlightPhysicsEngine(config, { groundHeight: groundHeightNED }), cargo = new CargoSystem(groundHeightNED, (n, e) => isWater(e, -n));
  Object.assign(cargo, { mode, zoneId: zone, loadIndex: load }); cargo.setAircraft(config);
  return { config, sim, cargo };
};
const airborne = (m, over = {}) => { m.sim.reset({ ...airdropInit(m.config, m.cargo.zone, m.cargo.mass), cargo: { mass: m.cargo.mass, x: m.config.cargo.loadX }, ...over }); m.cargo.apply(m.sim); return m; };
/** 依 HUD 的導引飛向目標，保持目標區上方 250 m */
function fly(m, seconds, { ramp = (g) => g?.distance < 5000, onStep } = {}) {
  const { sim, cargo, config } = m, events = [], want = dropSpeedOf(config, sim.mass);
  for (let i = 0; i < seconds * 60; i++) {
    const t = sim.telemetry, g = cargo.guide, vs = clamp((cargo._zone.ground + 250 - t.altitude) * 0.15, -4, 4), roll = !g || g.along > 0 ? 0 : g.miss !== null ? clamp(-g.cross * 0.06, -12, 12) : clamp(g.turn * 1.2, -20, 20);
    sim.setInput({ pitch: clamp((vs - t.verticalSpeed) * 0.04, -0.5, 0.5), roll: clamp((roll - t.roll) * 0.03, -0.4, 0.4), throttle: clamp(0.45 + (want - t.eas) * 0.12, 0, 1), flaps: 0.5, gearDown: false, ramp: ramp(g) ? 1 : 0 });
    sim.update(1 / 60); events.push(...cargo.update(1 / 60, sim));
    assert.equal(sim.crashed, false, `${config.id} ${sim.crashReason}`);
    if (onStep?.(t, cargo, events) === false) break;
  }
  return events;
}

test('只有 C-5M 與 C-17 有貨運；選項不超過最大酬載，棧板都在貨艙內且重心在 loadX', () => {
  for (const [id, c] of Object.entries(AIRCRAFT_CONFIGS)) assert.equal(loadOptions(c).length, TRANSPORTS.includes(id) ? 3 : 0, id);
  for (const id of TRANSPORTS) {
    const c = getAircraftConfig(id);
    for (const { mass, name } of loadOptions(c)) {
      assert.ok(mass <= c.cargo.maxPayload); assert.match(name, /噸$/);
      const p = stowPallets(c, mass), sum = p.reduce((s, q) => s + q.mass, 0);
      assert.ok(Math.abs(sum - mass) < 1e-3); assert.ok(Math.abs(p.reduce((s, q) => s + q.mass * q.x, 0) / sum - c.cargo.loadX) < 1e-6);
      for (const q of p) assert.ok(q.x < c.cargo.railFront && q.x > c.cargo.sill, `${id} 棧板 ${q.x}`);
      for (let i = 1; i < p.length; i++) assert.ok(p[i].x - p[i - 1].x > 2.85, `${id} 棧板間距 ${p[i].x - p[i - 1].x}`);
    }
  }
});

test('載重寫入物理引擎：總質量增加，換成戰機後歸零', () => {
  const m = mission('c-17', { mode: 'freight', load: 2 }); m.sim.reset({ onGround: true }); const empty = m.sim.mass;
  m.cargo.apply(m.sim); assert.ok(Math.abs(m.sim.mass - empty - 77500) < 1e-6);
  m.cargo.setAircraft(getAircraftConfig('f-16c')); assert.equal(m.cargo.active, false); assert.equal(m.cargo.mass, 0); m.cargo.apply(m.sim); assert.equal(m.sim.mass, empty);
});

test('釋放條件：艙門、高度、速度與地面都會阻擋並說明原因', () => {
  const m = airborne(mission('c-17'));
  assert.match(m.cargo.release(m.sim), /貨艙門/);
  m.sim.pos.ramp = 1; m.sim.setInput({ ramp: 1 }); m.sim._updateTelemetry(); assert.equal(m.cargo.releaseBlock(m.sim), '');
  const at = (over) => { airborne(m, over); m.cargo.reset(); m.sim.pos.ramp = 1; m.sim._updateTelemetry(); return m.cargo.releaseBlock(m.sim); };
  assert.match(at({ altitude: 900 }), /太高/); assert.match(at({ altitude: 40 }), /太低/); assert.match(at({ speed: 110 }), /太快/); 
  m.sim.reset({ onGround: true }); m.sim.update(0.5); assert.match(m.cargo.releaseBlock(m.sim), /起飛/);
});

test('棧板滑出：重心先後移，離艙後總重減輕並短暫上浮', () => {
  const m = airborne(mission('c-17', { load: 2 })); let back = 0, nz = 0, before = m.sim.cargo.mass, asked = false;
  const events = fly(m, 26, { ramp: () => true, onStep: (t, c) => { if (!asked && t.ramp > 0.99 && t.time > 12) asked = c.release(m.sim) === ''; back = Math.min(back, m.sim.cargo.x - m.config.cargo.loadX); if (c.drops.length) nz = Math.max(nz, t.nz); } });
  assert.deepEqual(events.slice(0, 3).map((e) => e.type), ['slide', 'release', 'chute']);
  assert.ok(back < -1, `重心後移 ${back}`); assert.ok(Math.abs(before - m.sim.cargo.mass - 77500 / 7) < 1e-6); assert.ok(nz > 1.02 && nz < 1.3, `上浮 ${nz}`);
});

test('降落傘：終端速度約 8.5 m/s 並隨風飄，步長不影響結果；重棧板用三頂', () => {
  const drop = (dt) => { const d = { n: 0, e: 0, h: 300, vn: 75, ve: 0, vh: 0, age: 0, mass: 10000 }; let s = 0; while (d.h > 0) { stepDrop(d, dt, 0, [0, 5]); s += dt; } return { ...d, s }; };
  const a = drop(0.02), b = drop(0.05); assert.ok(Math.abs(-a.vh - 8.5) < 0.2); assert.ok(a.e > 60 && a.e < 200, `飄移 ${a.e}`); assert.ok(a.n > 60 && a.n < 260); assert.ok(Math.hypot(a.n - b.n, a.e - b.e) < 5 && a.s > 25);
  assert.ok(canopyDiameter(10000, 3) > 20 && canopyDiameter(10000, 3) < 40);
  assert.equal(dropScore(5), 100); assert.equal(dropScore(400), 0); assert.ok(dropScore(80) > dropScore(160));
});

test('目標區：地面平坦、不在水裡，進場航線不撞地形', () => {
  for (const z of Object.values(DROP_ZONES)) {
    const base = groundHeightNED(z.north, z.east), h = (z.heading * Math.PI) / 180; assert.equal(isWater(z.east, -z.north), false);
    for (let r = 20; r <= 120; r += 20) for (let a = 0; a < 6.28; a += 0.5) assert.ok(Math.abs(groundHeightNED(z.north + r * Math.cos(a), z.east + r * Math.sin(a)) - base) < 12, `${z.name} ${r} m`);
    for (let d = -1500; d <= RUN_IN; d += 50) assert.ok(groundHeightNED(z.north - d * Math.cos(h), z.east - d * Math.sin(h)) < base + 200, `${z.name} 進場 ${d} m`);
  }
});

for (const id of TRANSPORTS) for (const zone of Object.keys(DROP_ZONES)) test(`空投全程：${id} → ${DROP_ZONES[zone].name}，照導引釋放可命中`, () => {
  const m = airborne(mission(id, { zone, load: id === 'c-17' ? 2 : 1 }));
  const events = fly(m, 190, { onStep: (t, c, ev) => { if (c.guide?.miss !== null && c.guide?.along > -30 && !c.drops.length && c.left === c.pallets.length) assert.equal(c.release(m.sim), ''); return !ev.some((e) => e.type === 'land'); } });
  const land = events.find((e) => e.type === 'land'); assert.ok(land); assert.ok(land.drop.distance < 80, `落點 ${land.drop.distance}`); assert.ok(land.drop.score > 80 && !land.drop.broken && !land.drop.wet);
  assert.equal(land.drop.chutes, 3);
});

test('貨運：輕柔落地完好，超過 600 ft/min 受損，未到目的地不算送達', () => {
  const run = (sink, landed = true) => {
    const m = mission('c-17', { mode: 'freight' }), { sim, cargo } = m, events = [];
    sim.reset({ altitude: 40, speed: 66, flaps: 1, gearDown: true, fuel: 20000, cargo: { mass: cargo.mass, x: 0.6 } }); cargo.apply(sim); events.push(...cargo.update(1 / 60, sim)); sim.x[2] = -7; sim.x[5] = sink; sim.fcs.compute = () => [0, 0, 0];
    for (let i = 0; i < 60 * 40 && !sim.crashed; i++) { const t = sim.telemetry; sim.setInput(t.onGround ? { throttle: t.groundSpeed > 12 ? 0.8 : 0, reverse: t.groundSpeed > 12, brake: 1, airbrake: 1 } : { throttle: 0.2 }); sim.update(1 / 60); events.push(...cargo.update(1 / 60, sim, { landed })); }
    return { sim, cargo, events, done: events.find((e) => e.type === 'delivered') };
  };
  const soft = run(1.2); assert.equal(soft.sim.crashed, false); assert.equal(soft.done?.freight.integrity, 100); assert.ok(soft.done.freight.sink < 600 && soft.done.freight.score >= 80, `${soft.done.freight.sink} ${soft.done.freight.score}`);
  const hard = run(4.8); assert.equal(hard.sim.crashed, false, hard.sim.crashReason); assert.ok(hard.cargo.freight.sink > 600, `${hard.cargo.freight.sink}`); assert.ok(hard.done.freight.integrity < 100 && /受損/.test(hard.done.freight.grade));
  assert.equal(run(1.2, false).done, undefined);
});
