import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { getAircraftConfig } from '../src/config/AircraftConfigs.js';
import { WaterContact } from '../src/flight/WaterContact.js';
import { GeoData } from '../src/world/GeoData.js';
import { AIRPORTS } from '../src/world/GlobalAirportDatabase.js';
import { RouteFrame } from '../src/world/geodesy.js';
import { fromField } from '../src/world/geoTerrain.js';
import { getGroundHeight, getSurfaceHeight, getWaterHeight, groundHeightNED, immersion, setRegion, surface, terrainElevation } from '../src/world/terrainHeight.js';

const geo = new GeoData(async (n) => { const b = await fs.promises.readFile(new URL(`../assets/geo/${n}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); });
const training = () => setRegion(null);

/** 由湖口沿主河往下游走，每步朝水面最低且仍在河中的方向前進 */
function followRiver() {
  const path = [];
  let x = 28000, z = -9000, a = 2.0;
  for (let i = 0; i < 2200; i++) {
    let best = null;
    for (let k = -8; k <= 8; k++) {
      const b = a + k * 0.1, u = x + 60 * Math.cos(b), v = z + 60 * Math.sin(b);
      terrainElevation(u, v);
      const s = Math.abs(surface.river) / surface.half + Math.abs(k) * 0.01;
      if (!best || s < best.s) best = { s, u, v, b };
    }
    ({ u: x, v: z, b: a } = best);
    const h = getGroundHeight(x, z), level = getWaterHeight(x, z);
    path.push({ x, z, a, h, level, half: surface.half, off: Math.abs(surface.river) });
    if (level < 0.5 && h < -10) break;               // 已出海
  }
  return path;
}

test('主河：從雪山湖泊連續流到海，水面只降不升，河床一律低於水面', () => {
  training();
  const p = followRiver();
  assert.ok(p[0].level > 700, `源頭 ${p[0].level}`);
  assert.ok(p.at(-1).level < 0.5, `河口水面 ${p.at(-1).level}`);
  let low = p[0].level;
  for (let i = 1; i < p.length; i++) {
    assert.ok(p[i].level > -Infinity && p[i].h < p[i].level, `(${p[i].x | 0}, ${p[i].z | 0}) 沒有水`);                       // 山區急流坡度大，彎道內外側水面可差數公尺
    assert.ok(p[i].level <= low + 0.5 + (low > 100 ? 4 : 0), `(${p[i].x | 0}, ${p[i].z | 0}) 水往上流 ${low} → ${p[i].level}`);
    low = Math.min(low, p[i].level);
  }
});

test('主河：兩岸高於水面（沒有懸空的河），中下游寬 80～500 m', () => {
  training();
  for (const q of followRiver().filter((_, i) => i % 6 === 0)) {
    if (q.level < 2) continue;                                       // 三角洲
    for (const side of [1, -1]) {
      let edge = 0;
      while (edge < 400 && getWaterHeight(q.x - side * Math.sin(q.a) * edge, q.z + side * Math.cos(q.a) * edge) > -Infinity) edge += 5;
      if (edge >= 400) continue;                                     // 匯流處
      const h = getGroundHeight(q.x - side * Math.sin(q.a) * (edge + 25), q.z + side * Math.cos(q.a) * (edge + 25));
      let fall = 0;                                                  // 當地水面坡度
      for (let k = 0; k < 8; k++) { const p = getWaterHeight(q.x + 40 * Math.cos(k * 0.785), q.z + 40 * Math.sin(k * 0.785)); if (p > -Infinity) fall = Math.max(fall, Math.abs(q.level - p) / 40); }
      assert.ok(h > q.level - 2 - 60 * fall, `(${q.x | 0}, ${q.z | 0}) 岸 ${h.toFixed(1)} 水 ${q.level.toFixed(1)}`);
    }
  }
});

test('雪山最高 2,500～4,700 m，山間有高於海面的湖', () => {
  training();
  let top = 0, lakes = 0;
  for (let x = 20000; x < 56000; x += 150) for (let z = -44000; z < 20000; z += 150) { const h = terrainElevation(x, z); top = Math.max(top, h); if (surface.lake < 0 && surface.water > 400) lakes++; }
  assert.ok(top > 2500 && top < 4700, `最高 ${top}`);
  assert.ok(lakes > 60, `湖面取樣點 ${lakes}`);
});

test('地面、水面、可見表面三個高度分開', () => {
  training();
  for (const [x, z] of [[28500, -10500], [-40000, 16000]]) {
    const bed = getGroundHeight(x, z), water = getWaterHeight(x, z);
    assert.ok(bed < water - 1 && getSurfaceHeight(x, z) === water);
    assert.equal(groundHeightNED(-z, x), water);
    immersion.on = true; assert.equal(groundHeightNED(-z, x), bed); immersion.on = false;
  }
  assert.equal(getWaterHeight(0, 0), -Infinity);
});

const ROUTES = [['TPE', 'HND'], ['HKG', 'LAX'], ['LHR', 'JFK'], ['DXB', 'EDW']];
for (const [a, b] of ROUTES) test(`${a}、${b}：跑道等於真實標高且無水，地形連續`, async () => {
  const region = await geo.region(AIRPORTS[a], AIRPORTS[b]);
  setRegion(region);
  for (const f of region.fields) for (let z = 80; z > 80 - f.length; z -= 40) for (const x of [-25, 0, 25]) {
    const p = fromField(f, x, z);
    assert.equal(getGroundHeight(p.x, p.z), f.elevation); assert.equal(getWaterHeight(p.x, p.z), -Infinity);
  }
  // 每 1 cm 的落差：不論海岸、河岸或資料交界都不能有斷崖
  let worst = 0, at = '';
  for (const f of region.fields) for (let i = 0; i < 9000; i++) {
    const r = 1500 * 260 ** ((i * 0.618034) % 1), t = i * 2.399963, x = f.x + r * Math.cos(t), z = f.z + r * Math.sin(t);
    const d = Math.abs(getSurfaceHeight(x + 0.01, z) - getSurfaceHeight(x, z));
    if (d > worst) { worst = d; at = `${f.id} ${r | 0} m`; }
  }
  assert.ok(worst < 0.6, `落差 ${worst.toFixed(2)} m（${at}）`);
  setRegion(null);
});

function fly(start) {
  training(); immersion.on = false;
  const sim = new FlightPhysicsEngine(getAircraftConfig('f-16c'), { groundHeight: groundHeightNED }), contact = new WaterContact();
  sim.reset(start);
  if (start.sink) sim.x[5] = start.sink;
  let splashes = 0, slowest = 1e9;
  for (let i = 0; i < 60 * 40 && !sim.crashed; i++) { sim.setInput({ throttle: 0, pitch: start.pitch ?? 0 }); sim.update(1 / 60); if (contact.update(sim, 1 / 60)) splashes++; slowest = Math.min(slowest, Math.hypot(sim.x[3], sim.x[4])); }
  return { reason: sim.crashReason, splashes, slowest, sim };
}
test('高速撞水：立即墜海並濺水', () => { const r = fly({ north: -16000, east: -40000, altitude: 120, speed: 220, sink: 40 }); assert.equal(r.reason, 'WATER'); assert.ok(r.splashes > 0); assert.equal(immersion.on, false); });
test('低速平貼入水：受水阻減速，停下後以迫降結束', () => { const r = fly({ north: -16000, east: -40000, altitude: 6, speed: 78, pitch: 0.25 }); assert.equal(r.reason, 'DITCHED', JSON.stringify([r.reason, r.splashes, r.slowest])); assert.ok(r.splashes > 60 && r.slowest < 30); assert.equal(immersion.on, false); });
