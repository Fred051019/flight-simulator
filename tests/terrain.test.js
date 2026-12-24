/** 地形驗證：npm test（不需瀏覽器） */
import test from 'node:test';
import assert from 'node:assert/strict';
import { getGroundHeight, getSurfaceHeight, getWaterHeight, surface, isWater, groundHeightNED, terrainElevation, canyonCenter, canyonSlope, CANYON, RUNWAY, WATER_LEVEL } from '../src/world/terrainHeight.js';
import { buildCourse, CourseScorer, RING_HEIGHT, setCourseHeight } from '../src/world/canyonCourse.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';
import { getAircraftConfig } from '../src/config/AircraftConfigs.js';

test('跑道 4,500 × 60 m 範圍內高度恆為 0', () => {
  assert.equal(RUNWAY.zStart - RUNWAY.zEnd, 4500);
  for (let z = RUNWAY.zEnd; z <= RUNWAY.zStart; z += 25) for (let x = -30; x <= 30; x += 5) assert.equal(getGroundHeight(x, z), 0);
});

test('地形連續：間距縮到 1 cm 時高度差同步趨近 0，極遠處亦同', () => {
  // 斷層的高度差不會隨間距縮小；陡坡則會。上限 0.2 m / 1 cm 約為 87° 的坡（海蝕柱與峽谷岩壁）
  for (const base of [0, 5e6]) for (let i = 0; i < 20000; i++) {
    const x = base + i * 37.7, z = -base + i * 11.3;
    const d = Math.abs(terrainElevation(x + 0.01, z) - terrainElevation(x, z));
    assert.ok(d < 0.2, `(${x}, ${z}) 落差 ${d}`);
  }
});

test('有山脈也有水面，且不低於水面', () => {
  let max = 0, water = 0;
  for (let i = 0; i < 40000; i++) {
    const h = getSurfaceHeight(((i * 7919) % 400000) - 200000, ((i * 104729) % 400000) - 200000);
    assert.ok(h >= WATER_LEVEL);
    max = Math.max(max, h);
    if (h === WATER_LEVEL) water++;
  }
  assert.ok(max > 3000 && water > 1000, `最高 ${max}，水面 ${water}`);
});

test('平飛撞山會判定墜毀，跑道靜置不會', () => {
  const sim = new FlightPhysicsEngine(getAircraftConfig('f-22'), { groundHeight: groundHeightNED });
  sim.reset({ north: 12000, east: 15000, altitude: 1700, mach: 0.7, heading: 90 });
  for (let i = 0; i < 60 * 150 && !sim.crashed; i++) sim.update(1 / 60);
  assert.equal(sim.crashReason, 'TERRAIN_IMPACT');
  sim.reset({ onGround: true });
  for (let i = 0; i < 600; i++) sim.update(1 / 60);
  assert.equal(sim.crashed, false);
});

test('原點 6 km 內為平坦鹽湖，且不會被當成水面', () => {
  for (let i = 0; i < 20000; i++) {
    const a = i * 2.4, r = 6000 * Math.sqrt(i / 20000), h = terrainElevation(r * Math.cos(a), r * Math.sin(a));
    assert.ok(h >= 0 && h < 3, `半徑 ${r} 高度 ${h}`);
  }
});

test('峽谷：岩壁 600~1,000 m、谷底寬 150~300 m', () => {
  for (let s = 9200; s < CANYON.end; s += 50) {
    const c = canyonCenter(s), k = canyonSlope(s), l = Math.hypot(1, k);
    const at = (d) => getGroundHeight(c + d / l, -(s - (d * k) / l)), floor = at(0);
    let width = 0;
    for (const side of [-1, 1]) {
      let top = 0, d = 0;
      for (let q = 250; q < 700; q += 10) top = Math.max(top, at(side * q));
      assert.ok(top - floor > 600 && top - floor < 1000, `里程 ${s} 岩壁 ${top - floor}`);
      while (at(side * d) < floor + 5) d += 1;
      width += d;
    }
    assert.ok(width > 150 && width < 310, `里程 ${s} 谷底寬 ${width}`);
  }
});

test('最細地形網格的頂點高度與 getGroundHeight 完全相同', () => {
  for (let i = 0; i < 20000; i++) {
    const x = ((i * 7919) % 80000) - 40000, z = ((i * 104729) % 90000) - 50000;
    assert.equal(terrainElevation(x, z, 320 / 48), getGroundHeight(x, z));
  }
});

test('光環：可調高度全範圍都不碰岩壁，沿中心飛行全數通過，偏離則算錯過', () => {
  const rings = buildCourse();
  assert.equal(setCourseHeight(rings, 9999), RING_HEIGHT.max);
  assert.equal(setCourseHeight(rings, 0), RING_HEIGHT.min);
  for (const h of [RING_HEIGHT.min, 180, RING_HEIGHT.max, RING_HEIGHT.default]) for (const g of (setCourseHeight(rings, h), rings)) {
    assert.ok(Math.abs(g.y - g.ground - h) <= 14.01);
    for (let a = 0; a < 6.28; a += 0.2) {
      const u = Math.cos(a) * g.radius;
      assert.ok(getGroundHeight(g.x - g.dir.z * u, g.z + g.dir.x * u) < g.y + Math.sin(a) * g.radius, `光環 ${g.index} 埋進地形`);
    }
  }
  for (const [offset, dt] of [[0, 1 / 60], [0, 1.5], [60, 1 / 60]]) { // 1.5 s 一步：一幀跨過多環也不可漏判
    const c = new CourseScorer(rings), v = 1000;
    for (let s = 7000; s < 42000; s += v * dt) {
      const g = rings.reduce((a, b) => (Math.abs(b.z + s) < Math.abs(a.z + s) ? b : a));
      c.update({ x: canyonCenter(s), y: dt > 1 ? rings[c.result.next]?.y ?? 0 : g.y + offset, z: -s }, 60, dt);
    }
    const r = c.result;
    assert.equal(r.state, 'finished');
    if (dt < 1) { assert.equal(r.passed, offset ? 0 : rings.length); assert.ok(Math.abs(r.averageAgl - 60) < 1e-6); assert.ok(Math.abs(r.time - (rings.at(-1).z - rings[0].z) / -v) < 0.05); }
    assert.equal(r.passed + r.missed, rings.length);
  }
});

test('中途墜毀或爬離峽谷會中止計分，回到入口可重來', () => {
  const rings = buildCourse(), c = new CourseScorer(rings);
  for (let s = 8000; s < 12000; s += 5) c.update({ x: canyonCenter(s), y: 70, z: -s }, 60, 1 / 60);
  assert.equal(c.result.state, 'running');
  for (let i = 0; i < 300; i++) c.update({ x: canyonCenter(12000), y: 2000, z: -12000 - i }, 1500, 1 / 60);
  assert.equal(c.result.state, 'aborted');
  c.update({ x: 0, y: 100, z: -7500 }, 90, 1 / 60);
  assert.equal(c.result.state, 'idle');
});
