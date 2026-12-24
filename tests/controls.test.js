/** 出生點、按鍵配置、手把軸向 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { groundHeightNED } from '../src/world/terrainHeight.js';
import { SPAWNS, carryOver, prepareSpawn } from '../src/flight/spawns.js';
import { ACTIONS, Bindings } from '../src/input/bindings.js';
import { PAD_BUTTONS, PAD_DEFAULTS, STICK_BUTTONS, deadzone, radialDeadzone, readPad } from '../src/input/gamepad.js';

const KT = 0.514444, all = Object.values(AIRCRAFT_CONFIGS);

test('每架飛機 × 每個出生點：放手 5 秒不墜毀、不失速、不超限', () => {
  for (const c of all) for (const id of Object.keys(SPAWNS)) {
    const sim = new FlightPhysicsEngine(c, { groundHeight: groundHeightNED }), plan = prepareSpawn(c, id, groundHeightNED);
    sim.reset(plan.init); if (plan.input) sim.setInput(plan.input);
    for (let i = 0; i < 300; i++) sim.update(1 / 60);
    const t = sim.telemetry, tag = `${c.id} ${id} M${t.mach.toFixed(2)} ${Math.round(t.altitude)} m α${t.alpha.toFixed(1)}`;
    assert.equal(sim.crashed, false, tag); assert.ok(!t.warnings.stall && !t.warnings.overspeed && !t.warnings.overG, tag);
  }
});

test('出生點數值：30,000 英尺、峽谷離地 80 m 與 550 節、80,000 英尺', () => {
  const F = AIRCRAFT_CONFIGS['fa-18e'], canyon = prepareSpawn(F, 'canyon', groundHeightNED);
  assert.ok(Math.abs(canyon.init.speed / KT - 550) < 1); assert.ok(canyon.init.altitude - groundHeightNED(canyon.init.north, 0) >= 80);
  assert.ok(Math.abs(prepareSpawn(F, 'cruise', groundHeightNED).init.altitude - 9144) < 1);
  const D = prepareSpawn(AIRCRAFT_CONFIGS.darkstar, 'strato', groundHeightNED); assert.ok(Math.abs(D.init.altitude - 24384) < 1 && D.input.scramjet && !D.notes.length);
  const low = prepareSpawn(AIRCRAFT_CONFIGS['f-16c'], 'strato', groundHeightNED); assert.ok(low.init.altitude < 15240 && /升限/.test(low.notes[0]));
  assert.match(prepareSpawn(AIRCRAFT_CONFIGS['a350-1000-gold'], 'canyon', groundHeightNED).notes[0], /速限/);
});

test('暗星由 80,000 英尺出生點放手即可點燃超燃衝壓', () => {
  const c = AIRCRAFT_CONFIGS.darkstar, sim = new FlightPhysicsEngine(c), p = prepareSpawn(c, 'strato', () => 0);
  sim.reset(p.init); sim.setInput(p.input); for (let i = 0; i < 600; i++) sim.update(1 / 60);
  assert.ok(sim.telemetry.scramjet > 0.9 && sim.telemetry.mach > 3.6);
});

test('飛行中換機：保留位置與航向，速度調整到新機型可承受的範圍', () => {
  const sim = new FlightPhysicsEngine(AIRCRAFT_CONFIGS['f-22']); sim.reset({ altitude: 16000, mach: 1.8, heading: 90, north: 5000, east: 300 }); sim.update(1 / 60);
  const { init, notes } = carryOver(AIRCRAFT_CONFIGS['b787-9'], sim.telemetry, sim.getThreePose().position);
  assert.ok(Math.abs(init.north - 5000) < 1 && Math.abs(init.east - 300) < 15 && Math.abs(init.heading - 90) < 0.5 && init.altitude < 13100 && notes.length === 2);
});

test('預設按鍵：沒有重複，符合指定配置', () => {
  const b = new Bindings({ get: (k, d) => d, set() {} }), codes = Object.values(b.map).flat();
  assert.equal(new Set(codes).size, codes.length);
  const want = { KeyS: 'pitchUp', KeyW: 'pitchDown', KeyA: 'rollLeft', KeyD: 'rollRight', KeyQ: 'yawLeft', KeyE: 'yawRight', ShiftLeft: 'throttleUp', ControlLeft: 'throttleDown', Tab: 'afterburner', KeyX: 'scramjet', KeyG: 'gear', KeyF: 'flaps', KeyB: 'airbrake', KeyC: 'camera', KeyV: 'fcs', KeyM: 'mute', KeyH: 'ui', Digit1: 'spawn1', Digit2: 'spawn2', Digit3: 'spawn3', Digit4: 'spawn4' };
  for (const [c, a] of Object.entries(want)) assert.equal(b.actionOf(c), a, c);
  for (const t of [PAD_BUTTONS, STICK_BUTTONS]) for (const a of Object.values(t)) assert.ok(ACTIONS[a], a);
});

test('手把死區：中央歸零、離開時連續、推到底為 1、斜推不變形', () => {
  assert.equal(deadzone(0.09, 0.1), 0); assert.ok(deadzone(0.11, 0.1) < 0.02); assert.equal(deadzone(-1, 0.1), -1);
  const [x, y] = radialDeadzone(0.6, 0.6, 0.1); assert.ok(Math.abs(x - y) < 1e-9 && x > 0.5); assert.deepEqual(radialDeadzone(0.05, 0.05, 0.1), [0, 0]);
});

test('手把讀值：標準手把板機控制油門；搖桿靜止的滑桿不搶油門、不滿舵', () => {
  const btn = (v) => ({ value: v, pressed: v > 0.5 }), xb = { mapping: 'standard', axes: [0.02, 1, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => btn(i === 7 ? 1 : 0)) };
  const a = readPad(xb, PAD_DEFAULTS, {}); assert.ok(a.pitch > 0.99 && Math.abs(a.roll) < 0.05 && a.throttleRate === 1 && a.throttle === null);
  const m = {}, hotas = { mapping: '', axes: [0, 0, 0, 0, 0, -1, 1], buttons: [] };
  let r = readPad(hotas, PAD_DEFAULTS, m); assert.equal(r.yaw, 0); assert.equal(r.throttle, null);
  hotas.axes[6] = -1; hotas.axes[5] = 0; r = readPad(hotas, PAD_DEFAULTS, m); assert.equal(r.throttle, 1); assert.equal(r.yaw, 0);
  const inv = structuredClone(PAD_DEFAULTS); inv.invert.pitch = true; assert.ok(readPad(xb, inv, {}).pitch < -0.99);
});
