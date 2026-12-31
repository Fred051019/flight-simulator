// 飛行員裝備、頭盔瞄準與離軸鎖定
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { CREWS, HELMET_SIGHTS, SEATS, SIGHTING, crewsOf, getCrew, sightOf, suitOf } from '../src/config/CrewConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { MISSILES, TargetRange, rotate } from '../src/gameplay/TargetRange.js';
import { blanked, locator } from '../src/ui/HelmetDisplay.js';
import { Bindings } from '../src/input/bindings.js';

const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647, DT = 1 / 60;
const make = (id = 'f-16c', seed = 7) => { const config = AIRCRAFT_CONFIGS[id], sim = new FlightPhysicsEngine(config, { groundHeight: () => 0 }), range = new TargetRange(() => 0, seeded(seed)); sim.reset({ altitude: 4000, speed: 230 }); sim.update(DT); range.setAircraft(config); range.start(sim); return { sim, range }; };
/** 把靶機放在離機首 yaw 弧度（向右為正）的位置 */
const place = (range, away, yaw, i = 0) => { const d = range.drones[i], f = rotate(range.q, Math.sin(yaw), 0, -Math.cos(yaw)), p = range.pos; Object.assign(d, { x: p.x + f.x * away, y: p.y + f.y * away, z: p.z + f.z * away, level: p.y, kind: 'basic', climb: 0, bursts: 0 }); return d; };
const toward = (range, d) => { const v = { x: d.x - range.pos.x, y: d.y - range.pos.y, z: d.z - range.pos.z }, l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
const step = (m, sight) => { m.sim.update(DT); m.range.sight = sight; return m.range.update(DT, m.sim, {}); };

test('裝備資料：每個中隊的飛行服、隊徽、國旗與頭盔都有對應的內容', () => {
  const art = readFileSync(new URL('../src/render/crew/emblems.js', import.meta.url), 'utf8'), head = readFileSync(new URL('../src/render/crew/helmets.js', import.meta.url), 'utf8');
  const fighters = Object.values(AIRCRAFT_CONFIGS).filter((c) => WITH.has(c.id)); assert.equal(fighters.length, WITH.size);
  const ids = new Set();
  for (const [id, list] of Object.entries(CREWS)) for (const c of list) {
    assert.ok(AIRCRAFT_CONFIGS[id], id); assert.ok(suitOf(c)?.suit, c.id); assert.ok(!ids.has(c.id), c.id); ids.add(c.id);
    if (c.emblem) { assert.ok(art.includes(`  ${c.emblem}(c)`), c.emblem); assert.ok(art.includes(`  ${c.flag}(c)`), c.flag); assert.ok(crewsOf(id).length >= 2, id); }
    assert.ok(head.includes(c.helmet.model), c.helmet.model); if (c.sight) assert.ok(HELMET_SIGHTS[c.sight]);
  }
  assert.equal(getCrew('f-16c', '沒有這個').id, CREWS['f-16c'][0].id); assert.equal(getCrew('a350-1000-gold'), null); assert.equal(getCrew('b-2'), null);
});
const WITH = new Set(['f-16c', 'fa-18e', 'f-15ex', 'f-35a', 'f-22', 'rafale', 'typhoon', 'gripen-e']);

test('單座與雙座：只有 F-15EX 是雙座，機體的座椅數與設定一致，雙座機才有後座艙', () => {
  assert.deepEqual(Object.keys(SEATS).sort(), Object.keys(CREWS).sort()); assert.deepEqual(Object.keys(SEATS).filter((id) => SEATS[id] > 1), ['f-15ex']);
  const src = (f) => readFileSync(new URL(`../src/render/${f}`, import.meta.url), 'utf8');
  const file = { 'f-16c': 'f16', 'fa-18e': 'fa18', 'f-15ex': 'f15', 'f-35a': 'f35', 'f-22': 'f22', rafale: 'rafale', typhoon: 'typhoon', 'gripen-e': 'gripen', 'fa-37': 'fa37' };
  for (const [id, f] of Object.entries(file)) assert.equal((src(`airframes/${f}.js`).match(/b\.pilot\(/g) ?? []).length, SEATS[id], id);
  const z = [...src('airframes/f15.js').matchAll(/b\.pilot\(\[0, ([\d.]+), (-[\d.]+)\]/g)].map((m) => Number(m[2])), cockpit = src('cockpit/usFighters.js');
  assert.equal((cockpit.match(/rearSeat\(k, \{/g) ?? []).length, 2); assert.ok(Math.abs(z[1] - z[0] - Number(cockpit.match(/k\.frame\(\[0, 0, ([\d.]+)\]/)[1])) < 1e-6);
});

test('只有真的配備的機型才有頭盔瞄準：F-22 與虛構機沒有', () => {
  for (const id of ['f-22', 'darkstar', 'fa-37']) for (const c of crewsOf(id)) assert.equal(sightOf(c), null, c.id);
  for (const id of WITH) if (id !== 'f-22') for (const c of crewsOf(id)) assert.ok(sightOf(c).cue, c.id);
  assert.equal(sightOf(getCrew('rafale', '17sqn')).name, 'Targo'); assert.equal(sightOf(getCrew('f-35a')).full, true);
});

test('離軸鎖定：看著側面的靶機就能鎖定短程飛彈，沒有瞄準具或沒看著時不行', () => {
  const off = 1.2; assert.ok(off > MISSILES.srm.cone && off < SIGHTING.limit);
  const hold = (look) => { const m = make(); m.range.drones.length = 1; m.range.target = m.range.drones[0]; for (let i = 0; i < 60; i++) { const d = place(m.range, 2000, off); step(m, look(m.range, d)); } return m.range; };
  const none = hold(() => null), yes = hold(toward), away = hold((r) => r.nose);
  assert.equal(none.locks.srm, 0); assert.equal(away.locks.srm, 0); assert.ok(yes.locks.srm >= 1); assert.equal(yes.locks.lrm, 0); assert.equal(yes.cued, true);
  assert.match(none.launch('srm'), /保持在前方$/); assert.match(away.launch('srm'), /轉頭看著它/); assert.equal(yes.launch('srm'), null);
});

test('離軸鎖定：鎖定後移開視線仍保持，超出尋標器範圍就中斷', () => {
  const m = make(); m.range.drones.length = 1; m.range.target = m.range.drones[0];
  const go = (yaw, look, n = 60) => { for (let i = 0; i < n; i++) { const d = place(m.range, 2000, yaw); step(m, look(m.range, d)); } };
  go(1.2, toward); assert.ok(m.range.locks.srm >= 1); go(1.2, (r) => r.nose); assert.ok(m.range.locks.srm >= 1); go(1.9, toward); assert.equal(m.range.locks.srm, 0);
});

test('看向另一架靶機就會改選它；看著機首方向時不會亂跳', () => {
  const m = make(); m.range.drones.length = 2; const [a, b] = m.range.drones; m.range.target = a;
  const both = () => { place(m.range, 1800, 0.05, 0); place(m.range, 2200, -1.0, 1); };
  for (let i = 0; i < 20; i++) { both(); step(m, m.range.nose); } assert.equal(m.range.target, a);
  for (let i = 0; i < 20; i++) { both(); step(m, toward(m.range, b)); } assert.equal(m.range.target, b);
});

test('頭盔顯示：看抬頭顯示器或低頭時清除，引導線角度正確', () => {
  const s = HELMET_SIGHTS.jhmcs; assert.equal(blanked({ yaw: 0, pitch: 0 }, s), true); assert.equal(blanked({ yaw: 0.6, pitch: 0 }, s), false); assert.equal(blanked({ yaw: 0.2, pitch: -0.8 }, s), true);
  assert.equal(blanked({ yaw: 0, pitch: 0 }, HELMET_SIGHTS.gen3), false);
  const r = locator({ x: 10, y: 0, z: 0 }), u = locator({ x: 0, y: 10, z: -10 }); assert.ok(Math.abs(r.deg - 90) < 1e-9 && r.a === 0); assert.ok(Math.abs(u.deg - 45) < 1e-9 && Math.abs(u.a + Math.PI / 2) < 1e-9);
});

test('新按鍵不與原本的動作重複', () => {
  const b = new Bindings({ get: (k, d) => d, set() {} }); assert.ok(b.short('padlock')); assert.ok(b.short('viewPilot')); assert.notEqual(b.short('padlock'), b.short('viewPilot'));
});
