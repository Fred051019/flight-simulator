import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AIRPORTS, AIRPORT_IDS, getAirport } from '../src/world/GlobalAirportDatabase.js';
import { RouteFrame, bearing, distance, wrap180, NM } from '../src/world/geodesy.js';
import { GeoData } from '../src/world/GeoData.js';
import { fromField } from '../src/world/geoTerrain.js';
import { getGroundHeight, groundHeightNED, isWater, setRegion } from '../src/world/terrainHeight.js';
import { buildCourse } from '../src/world/canyonCourse.js';
import { NavigationSystem, SKIP, rawHeading, relocate, tripFuel } from '../src/world/NavigationSystem.js';
import { Autopilot } from '../src/flight/Autopilot.js';
import { GroundTraffic } from '../src/world/groundTraffic.js';
import { AtcController, voiceScript } from '../src/audio/ATCSystem.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { getAircraftConfig } from '../src/config/AircraftConfigs.js';

const data = new GeoData(async (n) => { const b = await readFile(new URL(`../assets/geo/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} ≠ ${b} ±${tol}`);

test('大圓距離與真實航線里程相符', () => {
  near(distance(AIRPORTS.TPE, AIRPORTS.HND) / NM, 1150, 15); near(distance(AIRPORTS.HKG, AIRPORTS.LAX) / NM, 6300, 40); near(distance(AIRPORTS.LHR, AIRPORTS.JFK) / NM, 2990, 20);
});

// 洛杉磯四條平行跑道同為磁航向 251°，北側兩條命名為 24 以便區別，因此容許 12°
test('跑道編號與計算出的磁航向一致', () => {
  for (const id of AIRPORT_IDS) for (const r of AIRPORTS[id].runways) near(wrap180(r.magnetic - Number(r.name.replace(/\D/g, '')) * 10), 0, 12, `${id} ${r.name}`);
});

test('航線座標系可來回換算，且保留沿線距離', () => {
  const a = AIRPORTS.HKG, b = AIRPORTS.LAX, f = new RouteFrame(a, bearing(a, b)), p = f.toWorld(b.lat, b.lon), g = f.toGeo(p.x, p.z);
  near(Math.hypot(p.x, p.z), distance(a, b), 1); near(g.lat, b.lat, 1e-6); near(g.lon, b.lon, 1e-6);
});

test('八座機場的跑道完全平整且等於標高', async () => {
  for (const id of AIRPORT_IDS) {
    const r = await data.region(AIRPORTS[id], AIRPORTS[id]); setRegion(r);
    for (let z = 90; z > 110 - r.fields[0].length; z -= 60) for (const x of [-25, 0, 25]) { const p = fromField(r.fields[0], x, z); near(getGroundHeight(p.x, p.z), AIRPORTS[id].elevation, 1e-6, id); }
  }
  setRegion(null);
});

test('每條 35 NM 進場走廊都高於地形', async () => {
  for (const id of AIRPORT_IDS) {
    const r = await data.region(AIRPORTS[id], AIRPORTS[id]), e = AIRPORTS[id].elevation; setRegion(r);
    for (let d = 1500; d <= SKIP.distance; d += 200) { const p = fromField(r.fields[0], 0, 100 + d), h = Math.min(SKIP.altitude, e + (d + 400) * Math.tan(Math.PI / 60)); assert.ok(h - getGroundHeight(p.x, p.z) > 55, `${id} 距 ${d} m 只高出 ${h - getGroundHeight(p.x, p.z)}`); }
  }
  setRegion(null);
});

test('海陸遮罩：航線中段是海、城市是陸地', async () => {
  const r = await data.region(AIRPORTS.TPE, AIRPORTS.HND), f = RouteFrame.from(r.frame); setRegion(r);
  const at = (lat, lon) => { const p = f.toWorld(lat, lon); return isWater(p.x, p.z); };
  assert.equal(at(28, 128), true); assert.equal(at(35.45, 139.85), true); assert.equal(at(25.04, 121.52), false); assert.equal(at(35.69, 139.7), false);
  const fuji = f.toWorld(35.3606, 138.7274); near(getGroundHeight(fuji.x, fuji.z), 3700, 160, '富士山');
  setRegion(null);
});

test('愛德華峽谷：光環都在谷底上方且寬度足夠', async () => {
  const r = await data.region(AIRPORTS.EDW, AIRPORTS.LAX); setRegion(r);
  const rings = buildCourse(120, r.canyon);
  assert.equal(rings.length, 38);
  for (const g of rings) { const h = g.y - getGroundHeight(g.x, g.z); assert.ok(h > 60 && h < 260, `離地 ${h}`); }
  setRegion(null);
});

test('更換航線座標系時姿態與速度不變', () => {
  const s = new FlightPhysicsEngine(getAircraftConfig('b787-9')); s.reset({ altitude: 9000, heading: 40, speed: 240 });
  const before = { ...s.telemetry }; relocate(s, 5000, -2000, 75); s.update(1 / 120);
  near(rawHeading(s), 115, 0.05); near(s.telemetry.pitch, before.pitch, 0.05); near(s.telemetry.tas, before.tas, 0.1); near((Math.atan2(s.x[4], s.x[3]) * 180) / Math.PI, 115, 0.05);
});

test('跳轉後自動駕駛能降落，塔台依序通話', async () => {
  const a = AIRPORTS.TPE, b = AIRPORTS.HND, region = await data.region(a, b); setRegion(region);
  for (const id of ['a350-1000-gold', 'f-16c']) {
    const c = getAircraftConfig(id), sim = new FlightPhysicsEngine(c, { groundHeight: groundHeightNED }), nav = new NavigationSystem(), ap = new Autopilot(groundHeightNED), atc = new AtcController(), calls = [];
    nav.setRoute(a, b, region); sim.reset(nav.approachInit(c)); nav.away = true; nav.update(sim);
    near(nav.state.distance, 35, 0.3); near(sim.telemetry.altitude, 3048, 1);
    const controls = { throttle: sim.input.throttle, flaps: 0, gearDown: false, airbrake: 0 };
    ap.engage(sim); atc.reset(c, nav, 'approach');
    let sink = 0;
    for (let t = 0; t < 900 && !ap.done; t += 1 / 30) { ap.update(1 / 30, sim, nav, controls); if (!sim.telemetry.onGround) sink = -sim.telemetry.verticalSpeed; sim.update(1 / 30); nav.update(sim); const m = atc.update(1 / 30, sim.telemetry); if (m) calls.push(m.id); }
    assert.ok(ap.done && !sim.crashed, `${id} ${sim.crashReason}`); assert.ok(sink < 2, `觸地下沉 ${sink}`); near(nav.state.right, 0, 5);
    assert.deepEqual(calls, ['approach', 'land', 'welcome']);
  }
  setRegion(null);
});

test('起飛許可與離場指示的內容', async () => {
  const nav = new NavigationSystem(), region = await data.region(AIRPORTS.TPE, AIRPORTS.HND), atc = new AtcController(), c = getAircraftConfig('a350-1000-gold');
  nav.setRoute(AIRPORTS.TPE, AIRPORTS.HND, region); nav.state = { distance: 1145, bearing: 57 };
  atc.reset(c, nav, 'runway');
  const t = { onGround: true, agl: 5 };
  let m = null; for (let i = 0; i < 100 && !m; i++) m = atc.update(0.05, t);
  assert.match(m.text, /^STARLUX 801, wind \d{3} at 8 knots, runway 23L, cleared for takeoff\.$/); assert.match(m.say, /runway two three left/);
  assert.equal(atc.update(0.05, { onGround: false, agl: 500 }), null);
  assert.match(atc.update(0.05, { onGround: false, agl: 700 }).text, /turn heading 055, climb and maintain flight level 350/);
});

test('時間倍速的限制', async () => {
  const nav = new NavigationSystem(), region = await data.region(AIRPORTS.TPE, AIRPORTS.HND); nav.setRoute(AIRPORTS.TPE, AIRPORTS.HND, region);
  const t = { onGround: false, altitude: 10000, agl: 9000, roll: 0, pitch: 2, nz: 1, warnings: {} };
  nav.state = { distance: 500 }; assert.equal(nav.warpBlock(t), '');
  assert.ok(nav.warpBlock({ ...t, roll: 60 })); assert.ok(nav.warpBlock({ ...t, altitude: 1000 }));
  nav.state = { distance: 40 }; assert.ok(nav.warpBlock(t));
});

test('滑行客機在玩家使用跑道時停等，離開後才進跑道，且彼此不相撞', () => {
  const gates = Array.from({ length: 12 }, (_, i) => ({ x: 628, z: -2800 + i * 127 })), g = new GroundTraffic({ zStart: 100, zEnd: -3260, gates });
  let entered = null, closest = Infinity;
  for (let s = 0; s < 1800; s += 1 / 20) {
    g.update(1 / 20, s < 300 ? { x: 0, z: 0, height: 3 } : null);
    for (const p of g.planes) { if (entered === null && ['line', 'roll'].includes(p.phase)) entered = s; if (s < 300) assert.ok(p.x > 100); if (['in', 'out'].includes(p.phase)) assert.ok(p.v < 8); }
    g.planes.forEach((p, i) => g.planes.slice(0, i).forEach((q) => { if (p.visible && q.visible && p.y < 5 && q.y < 5) closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z) - 30 * (p.scale + q.scale)); }));
  }
  assert.ok(entered > 300 && entered < 500, `進入跑道 ${entered}`); assert.ok(closest > 0, `最近 ${closest}`);
});

test('客機燃油足以飛完選定航程並留有備用', () => {
  const c = getAircraftConfig('a350-1000-gold'); assert.ok(tripFuel(c, 6300) > tripFuel(c, 1000)); assert.ok(tripFuel(c, 9000) + c.mass.empty + c.mass.payload <= c.mass.maxTakeoff + 1);
});

test('塔台錄音：每一則可能的通話都有對應片段，且時間不重疊', async () => {
  const index = JSON.parse(await readFile(new URL('../assets/atc/index.json', import.meta.url)));
  for (const id of AIRPORT_IDS) {
    const list = voiceScript(getAirport(id)), clips = index[id];
    assert.deepEqual(Object.keys(clips).sort(), list.map((q) => q.key).sort(), id);
    let end = 0;
    for (const q of list) { const [from, length] = clips[q.key]; assert.ok(from >= end && length > 0.3 && length < 9, `${id} ${q.key}`); end = from + length; }
  }
});
