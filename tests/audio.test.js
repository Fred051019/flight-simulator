/** 音效的純數學部分：樣本合成、聲音模型、警告判斷 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import * as N from '../src/audio/noise.js';
import { PROFILES, jet, mixTargets, profileOf } from '../src/audio/soundModel.js';
import { AlertDirector, groundAlert } from '../src/audio/alerts.js';

const INSIDE = { inside: 1, front: 0, distance: 0 }, BEHIND = { inside: 0, front: -1, distance: 25 }, AHEAD = { inside: 0, front: 1, distance: 25 };
const base = { mach: 0.7, tas: 220, eas: 200, dynamicPressure: 24000, density: 1.0, alpha: 3, rpm: 0.9, afterburner: 0, scramjet: 0, pulseHz: 0, gear: 0, flaps: 0, airbrake: 0, buffet: 0, onGround: false, groundSpeed: 220, warnings: {} };

test('每架飛機都有聲音設定', () => { for (const id in AIRCRAFT_CONFIGS) assert.ok(PROFILES[id], id); });

test('樣本：無 NaN、不爆音、循環首尾相接', () => {
  for (const f of ['sonicBoom', 'thump', 'lightOff', 'tyreChirp', 'clunk']) { const d = N[f](24000); assert.ok(d.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), f); }
  const p = N.pink(48000, 3); let step = 0; for (let i = 1; i < p.length; i++) step = Math.max(step, Math.abs(p[i] - p[i - 1]));
  assert.ok(Math.abs(p[0] - p[p.length - 1]) <= step);
});

test('後燃器爆裂聲：導數偏度大於 3，一般噪音接近 0', () => {
  assert.ok(N.derivativeSkewness(N.crackle(48000, 24000, 3, 150, 0.6)) > 3);
  assert.ok(Math.abs(N.derivativeSkewness(N.pink(48000, 3))) < 0.2);
});

test('引擎：油門與後燃器使聲音連續變大，後燃器才有明顯爆裂', () => {
  const p = PROFILES['f-16c']; let last = 0;
  for (let r = 0.05; r <= 1; r += 0.05) { const v = mixTargets({ ...base, rpm: r }, p, BEHIND).jet; assert.ok(v > last); last = v; }
  const dry = mixTargets({ ...base, rpm: 1 }, p, BEHIND), wet = mixTargets({ ...base, rpm: 1, afterburner: 1 }, p, BEHIND);
  assert.ok(wet.jet > dry.jet * 1.4 && wet.crackle > dry.crackle * 3);
});

test('機型差異：客機風扇音、F135 比 F414 低沉、暗星衝壓為高頻', () => {
  const at = (id, o = {}) => mixTargets({ ...base, rpm: 1, ...o }, PROFILES[id], BEHIND);
  assert.ok(Math.abs(at('a350-1000-gold').bpfHz - 990) < 1);                       // 22 片 × 2,700 rpm ÷ 60
  assert.ok(at('a350-1000-gold').jetHz < 60 && at('a350-1000-gold').buzz > 0);
  assert.ok(jet(PROFILES['f-35a'], 1, 1).peakHz < jet(PROFILES['fa-18e'], 1, 1).peakHz);
  const s = at('darkstar', { mach: 5, scramjet: 1 }); assert.ok(s.scram > 0.3 && s.scramHz > 3000);
  assert.equal(at('fa-37', { pulseHz: 45, afterburner: 1 }).pulseHz, 45);
});

test('超音速後艙內變安靜，機外前方聽到風扇、後方聽到噴流', () => {
  const p = PROFILES['f-22'], loud = (m) => { const v = mixTargets({ ...base, mach: m, rpm: 1 }, p, INSIDE); return v.int * v.jet + v.wind; };
  assert.ok(loud(1.2) < loud(0.95) * 0.6);
  const a = mixTargets(base, p, BEHIND), b = mixTargets(base, p, AHEAD);
  assert.ok(a.extAft > b.extAft && b.extFore > a.extFore);
});

test('近地警告：客機分兩級，正常進場不誤報，戰機依拉起所需高度', () => {
  const A = AIRCRAFT_CONFIGS['a350-1000-gold'], F = AIRCRAFT_CONFIGS['fa-18e'], g = (c, o) => groundAlert({ onGround: false, crashed: false, gear: 0, tas: 80, eas: 80, ...o }, c);
  assert.equal(g(A, { agl: 300, verticalSpeed: -4, gear: 1 }), null);
  assert.equal(g(A, { agl: 300, verticalSpeed: -17 }), 'SINK_RATE');
  assert.equal(g(A, { agl: 200, verticalSpeed: -25 }), 'PULL_UP');
  assert.equal(g(F, { agl: 80, verticalSpeed: 0, tas: 283, eas: 280 }), null);        // 峽谷平飛
  assert.equal(g(F, { agl: 220, verticalSpeed: -90, tas: 280, eas: 270 }), 'PULL_UP');
  assert.equal(g(F, { agl: 40, verticalSpeed: -5, gear: 1, tas: 72, eas: 72 }), null);  // 艦載式大下沉率進場
});

test('警告播報：需持續才觸發、有間隔、高優先可打斷', () => {
  const d = new AlertDirector(), F = AIRCRAFT_CONFIGS['f-16c'], t = { onGround: false, crashed: false, gear: 0, tas: 200, eas: 180, agl: 3000, verticalSpeed: 0, warnings: { stall: true } };
  assert.equal(d.update(0.05, 0, t, F), null);
  const said = []; for (let i = 1; i <= 100; i++) { const v = d.update(0.05, i * 0.05, t, F); if (v) said.push(v); }
  assert.ok(said.length >= 2 && said.length <= 3 && said.every((v) => v === 'STALL'));
  t.agl = 150; t.verticalSpeed = -80; let first; for (let i = 0; i < 10 && !first; i++) first = d.update(0.05, 5.05 + i * 0.05, t, F);
  assert.equal(first, 'PULL_UP');
});

test('所有機型實際飛行的 telemetry 都能產生有限的聲音參數', () => {
  for (const c of Object.values(AIRCRAFT_CONFIGS)) {
    const sim = new FlightPhysicsEngine(c); sim.reset({ altitude: 3000, mach: 0.6 }); sim.setInput({ throttle: 1, afterburner: true }); for (let i = 0; i < 60; i++) sim.update(1 / 60);
    for (const v of [INSIDE, BEHIND, AHEAD]) for (const [k, x] of Object.entries(mixTargets(sim.telemetry, profileOf(c), v))) assert.ok(Number.isFinite(x) && x >= 0, `${c.id} ${k} ${x}`);
  }
});
