// 靶機射擊：武裝機型、機砲、追蹤飛彈、計分
import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRCRAFT_CONFIGS, AIRCRAFT_GROUPS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { DRONES, GUN, MISSILES, ROUND, TargetRange, isArmed, leadPoint, rotate, segmentDistance, turnToward } from '../src/gameplay/TargetRange.js';
import { BOMB_RANGE, BOMB_ROUND, BombRun, predictImpact } from '../src/gameplay/BombRun.js';
import { BAY, KINDS, PUSH, RELOAD, WeaponSystem } from '../src/gameplay/WeaponSystem.js';
import { WEAPON_LAYOUTS } from '../src/config/WeaponLayouts.js';
import { Bindings } from '../src/input/bindings.js';

const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647, DT = 1 / 60;
const make = (id = 'f-16c', init = {}) => {
  const config = AIRCRAFT_CONFIGS[id], sim = new FlightPhysicsEngine(config, { groundHeight: () => 0 }), range = new TargetRange(() => 0, seeded(7));
  sim.reset({ altitude: 3000, speed: 230, ...init }); sim.update(DT); range.setAircraft(config);
  return { sim, range };
};
/** 讓靶機固定在機首正前方 */
const pin = (range, away, off = 0) => {
  const d = range.target; range.drones = [d]; const f = range.nose, p = range.pos;
  Object.assign(d, { x: p.x + f.x * away + off, y: p.y + f.y * away, z: p.z + f.z * away, heading: 0, level: p.y, kind: 'basic' });
  return d;
};
const run = (m, seconds, control, each) => { const out = []; for (let i = 0; i < seconds / DT; i++) { m.sim.update(DT); out.push(...m.range.update(DT, m.sim, control)); if (each?.(out) === false) break; } return out; };

test('只有軍用機有武器：民航客機與運輸機不能開始', () => {
  const civil = AIRCRAFT_GROUPS.filter((g) => /客機|運輸機/.test(g.label)).flatMap((g) => g.items.map((i) => i.id));
  assert.equal(civil.length, 5);
  for (const [id, c] of Object.entries(AIRCRAFT_CONFIGS)) {
    assert.equal(isArmed(c), !civil.includes(id), id);
    const { sim, range } = make(id); assert.equal(range.start(sim), !civil.includes(id)); assert.equal(range.active, !civil.includes(id));
  }
});

test('幾何：旋轉、預瞄點、轉向上限、線段距離', () => {
  const f = rotate({ x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, 0, 0, -1); assert.ok(Math.abs(f.x + 1) < 1e-9 && Math.abs(f.z) < 1e-9);
  const p = leadPoint({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1000, vx: 100, vy: 0, vz: 0 }, 1000);
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 1000 * p.time) < 1e-6 && p.x > 100);
  assert.equal(leadPoint({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1000, vx: 0, vy: 0, vz: -2000 }, 1000), null);
  const t = turnToward({ x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }, 0.1); assert.ok(Math.abs(Math.atan2(t.x, -t.z) - 0.1) < 1e-9);
  const back = turnToward({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 1 }, 0.1); assert.ok(Math.abs(Math.hypot(back.x, back.y, back.z) - 1) < 1e-9 && back.z > -1);
  assert.equal(segmentDistance({ x: -10, y: 3, z: 0 }, { x: 20, y: 0, z: 0 }), 3);
});

test('機砲：對準就打得到，打完自動重新裝填', () => {
  const m = make(); m.range.start(m.sim); pin(m.range, 600);
  const e = run(m, 3, { gun: true }, (l) => !l.some((x) => x.type === 'kill'));
  assert.ok(e.some((x) => x.type === 'hit')); assert.equal(e.at(-1).by, 'gun'); assert.equal(m.range.score, 100); assert.ok(m.range.accuracy > 0);
  const r = make(); r.range.start(r.sim); const f = run(r, GUN.rounds * GUN.interval + 0.5, { gun: true });
  assert.equal(f.filter((x) => x.type === 'reload').length, 1); assert.equal(r.range.firing, false); assert.equal(r.range.shots, GUN.rounds);
  run(r, GUN.reload, {}); assert.equal(r.range.rounds, GUN.rounds);
});

test('射速不受幀率影響', () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) { const m = make(); m.range.start(m.sim); for (let i = 0; i < 4 / dt; i++) { m.sim.update(dt); m.range.update(dt, m.sim, { gun: true }); } assert.ok(Math.abs(m.range.shots - 4 / GUN.interval) <= 2, `${dt}: ${m.range.shots}`); }
});

test('飛彈：鎖定後才能發射，會追上偏離機首的靶機；用完逐枚補充', () => {
  const m = make(); m.range.start(m.sim); pin(m.range, 2500, 900);
  assert.match(m.range.launch(), /尚未鎖定/);
  const l = run(m, 1.2, {}); assert.ok(l.some((x) => x.type === 'locked'));
  const w = m.range.weapons, max = w.max('lrm');
  assert.equal(m.range.launch(), null); assert.equal(w.count('lrm'), max - 1);
  const e = run(m, MISSILES.lrm.life, {}, (q) => !q.some((x) => x.type === 'kill')); assert.equal(e.at(-1).by, 'missile');
  run(m, RELOAD.range + 0.1, {}); assert.equal(w.count('lrm'), max);
  for (const s of w.stations) s.loaded = false; w.refill.lrm = 3; m.range.gap = 0; assert.match(m.range.launch(), /補充中，3 秒/);
});

test('在地面不能開火', () => {
  const m = make('f-16c', { altitude: 0, speed: 0, onGround: true }); m.range.start(m.sim); run(m, 0.5, { gun: true });
  assert.equal(m.range.shots, 0); assert.match(m.range.launch(), /離地/);
});

test('一局：連擊加倍、時間到結束、墜毀結束，隨時保持四架靶機', () => {
  const m = make(); m.range.start(m.sim);
  for (let i = 1; i <= 7; i++) { const d = m.range.target; m.range._damage(d, 99, 'gun'); assert.equal(m.range.combo, Math.min(i, 5)); m.range.update(DT, m.sim); assert.equal(m.range.drones.length, 4); }
  const before = m.range.score; assert.ok(before >= 7 * 100); assert.equal(m.range.kills, 7);
  m.range.time = 10.5; const e = run(m, 11, {}); assert.deepEqual(e.filter((x) => /low|finish/.test(x.type)).map((x) => x.type), ['low', 'finish']);
  assert.equal(m.range.state, 'finished'); assert.equal(m.range.score, before); assert.equal(m.range.bullets.length, 0);
  const c = make(); c.range.start(c.sim); c.sim.crashed = true; assert.equal(c.range.update(DT, c.sim).at(-1).reason, 'crash');
  assert.ok(ROUND >= 60);
});

test('靶機在山地上空保持離地高度，數值不發散', () => {
  const m = make(), hill = (x, z) => 1500 + 1200 * Math.sin(x / 4000) * Math.cos(z / 4000); m.range.surface = hill; m.range.start(m.sim);
  for (const kind of Object.keys(DRONES)) { const d = m.range._spawn(false); d.kind = kind; for (let i = 0; i < 120 * 30; i++) { m.range._steer(d, 1 / 30); assert.ok(d.y - hill(d.x, d.z) > 40, `${kind} ${d.y - hill(d.x, d.z)}`); } }
});

test('舊的自訂按鍵：新動作的預設鍵若已被玩家占用就留空，不搶走', () => {
  const saved = { mute: ['Digit8', 'KeyI'] }, b = new Bindings({ get: () => JSON.stringify(saved), set() {} });
  assert.equal(b.actionOf('Digit8'), 'mute'); assert.equal(b.actionOf('KeyI'), 'mute'); assert.deepEqual(b.map.range, []); assert.deepEqual(b.map.missile, []);
});

/* ───────── 彈艙與掛載 ───────── */

test('每架武裝機型都有掛載；飛彈由最後一個掛點先離機', () => {
  for (const [id, c] of Object.entries(AIRCRAFT_CONFIGS)) {
    assert.equal(!!WEAPON_LAYOUTS[id], isArmed(c), id);
    if (!isArmed(c)) continue;
    const w = new WeaponSystem(); w.setAircraft(c); assert.ok(w.max(BOMBERS.includes(id) ? 'bomb' : 'lrm') > 0, id);
    for (const s of w.stations) { assert.ok(KINDS.includes(s.kind) && s.mode in PUSH, id); if (s.bay) assert.ok(s.bay in w.open, `${id} ${s.bay}`); }
  }
});

test('F-22：先開艙門再推出，點火位置就是離機動畫終點；只開要用的一側，發射後自動關閉', () => {
  const m = make('f-22'), w = m.range.weapons, st = w.stations.findLast((s) => s.kind === 'lrm'), other = st.bay.endsWith('R') ? st.bay.replace(/R$/, 'L') : st.bay.replace(/L$/, 'R');
  assert.equal(m.range.launch('lrm'), null);
  let open = 0, side = 0, last = null; const kinds = [];
  for (let i = 0; i < 4 / DT; i++) {
    const before = w.queue[0]?.pos.slice(); m.sim.update(DT);
    for (const e of m.range.update(DT, m.sim)) { kinds.push(e.type); if (e.type === 'release') assert.ok(w.open[st.bay] >= BAY.ready); if (e.type === 'launch') last = before; }
    open = Math.max(open, w.open[st.bay]); side = Math.max(side, w.open[other]);
  }
  assert.deepEqual(kinds, ['bay', 'release', 'launch', 'bay']); assert.equal(open, 1); assert.equal(side, 0); assert.equal(w.openness, 0);
  assert.ok(Math.abs(last[1] - st.y) > 0.8 * st.reach * Math.abs(st.push[1]));
});

test('手動開艙維持開啟；外掛機型沒有彈艙，按下立即點火', () => {
  const m = make('f-35a'); run(m, 1, { bay: true }); assert.equal(m.range.weapons.openness, 1); run(m, 5, { bay: true }); assert.equal(m.range.weapons.openness, 1);
  run(m, 1, {}); assert.equal(m.range.weapons.openness, 0);
  const f = make('f-16c'); assert.equal(f.range.weapons.hasBay, false); f.range.launch('srm'); assert.deepEqual(run(f, DT, {}).map((e) => [e.type, e.kind]), [['launch', 'srm']]);
});

test('自由飛行：不必鎖定就能試射，彈藥自動恢復，不計分', () => {
  const m = make('f-22'), w = m.range.weapons, max = w.max('srm');
  assert.equal(m.range.launch('srm'), null); assert.equal(w.count('srm'), max - 1); run(m, 1.5, {}); assert.equal(m.range.missiles.length, 1); assert.equal(m.range.missiles[0].target, null);
  run(m, 9, {}); assert.equal(m.range.missiles.length, 0); assert.equal(w.count('srm'), max); assert.equal(m.range.score, 0); assert.equal(m.range.state, 'idle');
  run(m, 0.5, { gun: true }); assert.ok(m.range.shots > 0);
});

/* ───────── 對地轟炸 ───────── */

const BOMBERS = ['b-1b', 'b-2', 'b-52h'];
const heading = (r) => Math.atan2(r.vel.x, -r.vel.z);
/** 等速平飛的假飛機：每秒最多轉 5 度，朝目標修正，落點圈對準就投彈 */
const pilot = (id, surface = () => 0, seed = 7) => {
  const range = new TargetRange(surface, seeded(seed)), s = { h: 2.6, x: [0, 0, -1200, 0, 0, 0], telemetry: { onGround: false, ramp: 0 } }, V = 185;
  s.getThreePose = () => ({ position: { x: s.x[1], y: -s.x[2], z: -s.x[0] }, quaternion: { x: 0, y: Math.sin(-s.h / 2), z: 0, w: Math.cos(s.h / 2) } });
  const step = (dt, aim = true) => {
    const t = range.bombing?.target;
    if (aim && t && range.bombing.aim) { const a = range.bombing.aim, d = Math.atan2(a.side, Math.max(a.ahead, 300)); s.h += Math.max(-0.087 * dt, Math.min(0.087 * dt, d)); }
    s.x[3] = Math.cos(s.h) * V; s.x[4] = Math.sin(s.h) * V; s.x[0] += s.x[3] * dt; s.x[1] += s.x[4] * dt;
    s.telemetry.ramp = Math.max(0, Math.min(1, s.telemetry.ramp + (range.weapons.demand ? 0.28 : -0.28) * dt));
    return range.update(dt, s);
  };
  range.setAircraft(AIRCRAFT_CONFIGS[id]); step(DT, false); return { range, s, step };
};

test('只有轟炸機玩對地轟炸：只掛炸彈，沒有靶機、機砲與飛彈', () => {
  for (const [id, c] of Object.entries(AIRCRAFT_CONFIGS)) { const r = new TargetRange(); r.setAircraft(c); assert.equal(!!r.bombing, BOMBERS.includes(id), id); if (r.bombing) assert.deepEqual(r.weapons.kinds, ['bomb']); }
  const m = make('b-2'), r = m.range; r.start(m.sim); assert.equal(r.drones.length, 0); assert.equal(r.bombing.sites.length, 3); assert.match(r.launch('lrm'), /沒有掛載/);
  run(m, 0.5, { gun: true }); assert.equal(r.shots, 0);
});

test('落點預測：與實際落點相差不到 5 公尺，不受幀率影響', () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
    const from = { x: 0, y: 1200, z: 0, vx: 150, vy: -3, vz: -110 }, hill = (x) => 80 + x * 0.02, p = predictImpact(from, hill), run = new BombRun(hill, seeded(3));
    run.bombs.push({ id: 1, ...from }); let e; while (!e) [e] = run.update(dt, { pos: { x: 0, y: 1200, z: 0 }, vel: { x: 150, y: 0, z: -110 }, active: false });
    assert.ok(Math.hypot(e.x - p.x, e.z - p.z) < 5, `${dt}: ${Math.hypot(e.x - p.x, e.z - p.z)}`); assert.ok(p.time > 13 && p.time < 17);
  }
});

test('一局轟炸：接近時自動開艙，照瞄準圈投彈就能命中；漏掉的靶中斷連擊，時間到結束', () => {
  for (const id of BOMBERS) {
    const m = pilot(id), r = m.range; r.start(m.s); let shut = 0, hits = 0, passes = 0;
    for (let i = 0; i < BOMB_ROUND / DT + 5 && r.active; i++) {
      const b = r.bombing; if (b.aim && b.aim.eta > 20 && r.weapons.openness < 0.01) shut++;
      const cue = r.locks.bomb && b.target.used !== true && b.aim.distance < b.target.radius * 0.5; if (cue) { assert.ok(r.weapons.openness >= BAY.ready, `${id} 投彈時艙門已開`); if (r.launch('bomb') === null) b.target.used = true; }
      for (const e of m.step(DT)) if (e.type === 'blast' && /hit|direct/.test(e.result)) hits++; else if (e.type === 'finish') passes++;
      assert.ok(b.sites.filter((s) => !s.passed).length === 3 || !r.active);
    }
    assert.ok(hits >= 6, `${id} 命中 ${hits}`); assert.equal(r.kills, hits); assert.ok(r.accuracy > 0.8, `${r.accuracy}`); assert.ok(shut > 0); assert.equal(passes, 1); assert.equal(r.state, 'finished'); assert.ok(r.score > hits * 100);
  }
  const m = pilot('b-2'), r = m.range; r.start(m.s); r.combo = 3; for (let i = 0; i < 90 / DT; i++) m.step(DT); assert.equal(r.combo, 0); assert.ok(r.bombing.missed > 0);
});

test('計分：正中、命中、近失與偏離', () => {
  const b = new BombRun(() => 0, seeded(5)); const at = (d) => { b.sites = [{ id: 1, kind: 'circle', radius: 75, x: 0, y: 0, z: 0, hit: false, near: false }]; return b._land(d, 0, 0).result; };
  assert.deepEqual([10, 60, 120, 400].map(at), ['direct', 'hit', 'near', '']);
});

test('轉向離開時，新的靶會出現在前方；靶場外的靶把航線帶回中心', () => {
  const m = pilot('b-52h'), r = m.range; r.start(m.s); m.s.h += Math.PI; for (let i = 0; i < 40 / DT; i++) m.step(DT, false);
  const t = r.bombing.target, d = Math.atan2(t.x - r.pos.x, r.pos.z - t.z) - heading(r); assert.ok(Math.cos(d) > 0.5);
  const far = pilot('b-2'); far.range.start(far.s); let worst = 0; for (let i = 0; i < 230 / DT; i++) { far.step(DT); worst = Math.max(worst, Math.hypot(far.range.pos.x - BOMB_RANGE.x, far.range.pos.z - BOMB_RANGE.z)); } assert.ok(worst < 32000, `${worst}`);
});

test('自由飛行也能投彈：先開艙再離機，不計分', () => {
  const m = make('b-2'), r = m.range; assert.match(r.launch('srm'), /沒有掛載/); assert.equal(r.launch('bomb'), null);
  const step = (s) => { const out = []; for (let i = 0; i < s / DT; i++) { m.sim.setInput({ ramp: r.weapons.demand ? 1 : 0 }); m.sim.update(DT); out.push(...r.update(DT, m.sim).map((e) => e.type)); } return out; };
  assert.ok(!step(0.3).includes('drop')); assert.deepEqual(step(40).filter((t) => t !== 'bay'), ['release', 'drop', 'blast']); assert.equal(r.score, 0); assert.equal(r.weapons.demand, false); assert.ok(r.weapons.openness < 0.01);
});
