/** 物理驗證：npm test（不需瀏覽器） */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FlightPhysicsEngine, AeroModel, sampleAtmosphere } from '../src/physics/FlightPhysicsEngine.js';
import { AIRCRAFT_CONFIGS, AIRCRAFT_GROUPS, getAircraftConfig } from '../src/config/AircraftConfigs.js';

const make = (id, init) => new FlightPhysicsEngine(getAircraftConfig(id)).reset(init);
/** 以 60 fps 推進，control(遙測, 引擎, 秒) 每幀呼叫 */
function run(sim, seconds, control) {
  for (let i = 0; i < seconds * 60 && !sim.crashed; i++) {
    control?.(sim.telemetry, sim, i / 60);
    sim.update(1 / 60);
  }
  return sim.telemetry;
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} 實際 ${a}，預期 ${b} ± ${tol}`);
/** 簡易高度保持 */
const holdAltitude = (sim, t, target, maxGamma = 6) => {
  const gamma = Math.asin(Math.max(-1, Math.min(1, t.verticalSpeed / t.tas))) * 57.3;
  const want = Math.max(-maxGamma, Math.min(maxGamma, (target - t.altitude) * 0.004));
  sim.setInput({ pitch: Math.max(-0.6, Math.min(0.6, (want - gamma) * 0.12)), roll: -t.roll * 0.02 });
};

test('大氣模型符合美國標準大氣 1976', () => {
  const table = [[0, 1.225, 340.29], [10000, 0.41351, 299.53], [20000, 0.088910, 295.07], [30000, 0.018410, 301.71], [50000, 1.0269e-3, 329.80], [80000, 1.8458e-5, 282.54]];
  for (const [h, rho, a] of table) {
    const s = sampleAtmosphere(h);
    near(s.density / rho, 1, 0.005, `${h} m 密度`);
    near(s.speedOfSound, a, 0.6, `${h} m 音速`);
  }
});

test('穿音速波阻：Mach 0.85~1.2 劇增，突破後下降', () => {
  for (const cfg of Object.values(AIRCRAFT_CONFIGS)) {
    const m = new AeroModel(cfg);
    const below = cfg.cargo || cfg.aero.wave.mStart < 0.82 ? 0.75 : 0.88;             // 運輸機與亞音速大型軍機的機翼較厚、後掠較小，波阻較早出現
    assert.ok(m.waveDrag(1.1) > 5 * m.waveDrag(below), cfg.name);
    assert.ok(m.waveDrag(2) < m.waveDrag(1.1), cfg.name);
  }
});

test('升力曲線在臨界攻角後崩落', () => {
  for (const cfg of Object.values(AIRCRAFT_CONFIGS)) {
    const m = new AeroModel(cfg);
    const o = { stallPos: cfg.aero.alphaStall, stallNeg: cfg.aero.alphaStallNeg, dCl: 0, dCd: 0, groundEffect: 1 };
    const cl = (deg) => m.coefficients((deg * Math.PI) / 180, 0.3, o, {}).cl;
    let peak = 0, at = 0;
    for (let d = 0; d < 60; d += 0.5) if (cl(d) > peak) { peak = cl(d); at = d; }
    const stall = (cfg.aero.alphaStall * 180) / Math.PI;
    near(at, stall, 9, `${cfg.name} 最大升力攻角`);
    assert.ok(cl(stall + 10) < peak * 0.9, `${cfg.name} 失速後升力應下降`);
  }
});

test('所有機型配平後鬆桿可維持平飛 60 秒', () => {
  for (const id of Object.keys(AIRCRAFT_CONFIGS)) {
    const sim = make(id, { altitude: 9000 });
    const t = run(sim, 60);
    near(t.altitude, 9000, 120, id);
    near(t.roll, 0, 2, id);
  }
});

test('結果與畫面更新率無關', () => {
  const at = (fps) => {
    const s = make('f-22', { altitude: 5000, speed: 250 });
    s.setInput({ pitch: 0.4, roll: 0.3, throttle: 1 });
    for (let i = 0; i < fps * 4; i++) s.update(1 / fps);
    return s;
  };
  const a = at(30), b = at(120);
  near(a.time, b.time, 0.01);
  near(a.telemetry.altitude, b.telemetry.altitude, 2);
});

test('無力矩時角動量守恆（歐拉方程式與四元數積分）', () => {
  const s = make('f-22', { altitude: 400000, speed: 10 });
  s.setFcsMode('DIRECT');
  s.fuel = 0; s._updateMass(); s.engine.thrust = 0; s.ctrl = [0, 0, 0]; s.fcs.trim = 0;
  s.x[10] = 1.0; s.x[11] = 0.6; s.x[12] = 0.4;
  const H = () => {
    const [w, x, y, z, p, q, r] = s.x.slice(6), [a, b, c] = [p * s.inertia[0], q * s.inertia[1], r * s.inertia[2]];
    return [
      (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * c,
      2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * c,
      2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * c,
    ];
  };
  const h0 = H();
  run(s, 20);
  const h1 = H(), n = Math.hypot(...h0);
  h0.forEach((v, i) => near(h1[i] / n, v / n, 1e-3, `H[${i}]`));
});

test('G 力與攻角保護：全拉桿不超過機型上限', () => {
  for (const [id, speed, floor] of [['b787-9', 200, 2.1], ['f-22', 400, 8.3], ['darkstar', 450, 3.5], ['fa-37', 400, 14],
    ['a350-1000-gold', 200, 2.1], ['f-16c', 400, 8.3], ['fa-18e', 400, 7.0], ['f-15ex', 400, 8.3], ['f-35a', 400, 8.3],
    ['rafale', 400, 8.3], ['typhoon', 400, 8.3], ['gripen-e', 400, 8.3], ['c-17', 170, 1.8], ['c-5m', 170, 1.7], ['b-1b', 230, 2.1], ['b-2', 200, 1.6], ['b-52h', 190, 1.6]]) {
    const cfg = getAircraftConfig(id);
    const s = make(id, { altitude: 3000, speed });
    s.setInput({ pitch: 1, throttle: 1, afterburner: true });
    let maxA = 0;
    run(s, 5, (t) => { maxA = Math.max(maxA, t.alpha); });
    assert.ok(s.peakNz <= cfg.fcs.nzMax * 1.05 && s.peakNz >= floor, `${id} 峰值 ${s.peakNz.toFixed(2)}G`);
    assert.ok(maxA <= (cfg.fcs.alphaMax * 180) / Math.PI + 1.5, `${id} 攻角 ${maxA.toFixed(1)}`);
  }
});

test('關閉限制後 F-22 可做普加喬夫眼鏡蛇並改出', () => {
  const s = make('f-22', { altitude: 3000, speed: 125 });
  s.setFcsMode('UNLIMITED');
  let peak = 0, minAlt = 1e9;
  const t = run(s, 9, (t, e, sec) => {
    peak = Math.max(peak, t.alpha);
    minAlt = Math.min(minAlt, t.altitude);
    s.setInput({ pitch: peak < 95 && sec < 4 ? 1 : 0, throttle: 1 });
  });
  assert.ok(peak > 90 && peak < 130, `峰值攻角 ${peak.toFixed(0)}°`);
  assert.ok(t.alpha < 25, `改出攻角 ${t.alpha.toFixed(1)}°`);
  assert.ok(minAlt > 2900, '高度大致維持');
  // 一般模式推力不足時沒有向量噴嘴餘裕，仍守 28° 上限
  const n = make('f-22', { altitude: 3000, speed: 125 });
  let limited = 0;
  run(n, 4, (t) => { n.setInput({ pitch: 1, throttle: 0.3 }); limited = Math.max(limited, t.alpha); });
  assert.ok(limited < 30, `限制開啟時 ${limited.toFixed(1)}°`);
});

test('F-22 向量噴嘴：低速拉滿桿可受控停在 60° 攻角，鬆桿即改出', () => {
  const s = make('f-22', { altitude: 4000, speed: 130 });
  let beta = 0, peak = 0;
  const t = run(s, 8, (u, e, sec) => {
    s.setInput({ pitch: sec < 4 ? 1 : 0, throttle: 1, afterburner: true });
    beta = Math.max(beta, Math.abs(u.beta)); peak = Math.max(peak, u.alpha);
  });
  assert.ok(peak > 50 && peak < 63, `峰值攻角 ${peak.toFixed(1)}°`);
  assert.ok(beta < 8, `側滑 ${beta.toFixed(1)}°`);
  assert.ok(t.alpha < 28, `改出後 ${t.alpha.toFixed(1)}°`);
});

test('F-22 後燃器：點火迅速，低空 Mach 0.4 加速到 0.8 不超過 18 秒', () => {
  const s = make('f-22', { altitude: 300, mach: 0.4 });
  let lit = 0, done = 0;
  run(s, 30, (t, e, sec) => {
    holdAltitude(s, t, 300); s.setInput({ throttle: 1, afterburner: true });
    if (!lit && t.afterburner > 0.95) lit = sec;
    if (!done && t.mach >= 0.8) done = sec;
  });
  assert.ok(lit > 0 && lit < 1.8, `點火 ${lit.toFixed(2)} 秒`);
  assert.ok(done > 0 && done < 18, `加速 ${done.toFixed(1)} 秒`);
});

test('F/A-37 可變翼：超音速自動向前收起、減速後展開，放輪時不得收起', () => {
  const s = make('fa-37', { altitude: 9000, mach: 0.8 });
  const span0 = s.telemetry.wingSpan;
  run(s, 30, (t) => { holdAltitude(s, t, 9000); s.setInput({ throttle: 1, afterburner: true }); });
  assert.ok(s.telemetry.mach > 1.2 && s.telemetry.wing === 1, `Mach ${s.telemetry.mach.toFixed(2)} 翼位 ${s.telemetry.wing}`);
  assert.ok(s.telemetry.wingSpan < span0 * 0.65);
  run(s, 90, (t) => { holdAltitude(s, t, 9000); s.setInput({ throttle: 0, afterburner: false, airbrake: 1 }); });
  assert.equal(s.telemetry.wing, 0);
  s.setInput({ wing: 'STOWED', gearDown: true });
  assert.equal(run(s, 4, (t) => holdAltitude(s, t, 9000)).wing, 0);
  // 收起後超音速阻力較低
  const top = (wing) => { const e = make('fa-37', { altitude: 11000, mach: 1.0 }); return run(e, 30, (t) => { holdAltitude(e, t, 11000); e.setInput({ throttle: 0.85, wing }); }).mach; };
  assert.ok(top('STOWED') > top('SPREAD') + 0.05);
});

test('787 解除限制後拉桿失速：掉翼並損失高度', () => {
  const s = make('b787-9', { altitude: 6000, speed: 130 });
  s.setFcsMode('UNLIMITED');
  let bank = 0, stalled = false;
  const t = run(s, 24, (t, e, sec) => {
    bank = Math.max(bank, Math.abs(t.roll));
    stalled ||= t.warnings.stall;
    s.setInput({ pitch: sec < 10 ? 0.45 : 0, throttle: 0 });
  });
  assert.ok(stalled);
  assert.ok(bank > 15, `最大掉翼坡度 ${bank.toFixed(0)}°`);
  assert.ok(t.altitude < 5500, `高度 ${t.altitude.toFixed(0)}`);
});

test('起飛：可離地；暗星滑跑距離遠大於戰機', () => {
  const roll = {};
  for (const [id, vr] of [['b787-9', 78], ['f-22', 70], ['darkstar', 125], ['fa-37', 65],
    ['a350-1000-gold', 80], ['f-16c', 72], ['fa-18e', 68], ['f-15ex', 72], ['f-35a', 74], ['rafale', 66], ['typhoon', 68], ['gripen-e', 68], ['c-17', 58], ['c-5m', 66], ['b-1b', 82], ['b-2', 70], ['b-52h', 72]]) {
    const s = make(id, { onGround: true, flaps: 0.5 });
    run(s, 80, (t) => {
      s.setInput({ throttle: 1, afterburner: true, pitch: t.tas > vr ? 0.4 : 0 });
      if (!roll[id] && t.agl > 12) roll[id] = s.x[0];
    });
    assert.ok(roll[id], `${id} 未能離地`);
  }
  console.log('離地 35 ft 距離 (m):', Object.fromEntries(Object.entries(roll).map(([k, v]) => [k, Math.round(v)])));
  assert.ok(roll.darkstar > 2.5 * roll['f-22']);
});

test('787 進場落地可存活，重落地判定墜毀', () => {
  const land = (sink) => {
    const s = make('b787-9', { altitude: 25, speed: 75, flaps: 1, gearDown: true, fuel: 20000 });
    s.x[5] = sink;
    s.setInput({ throttle: 0, pitch: sink > 6 ? -0.5 : 0 });
    run(s, 40, (t) => { if (t.onGround) s.setInput({ pitch: 0, brake: 1, reverse: true, throttle: 0.6 }); if (t.groundSpeed < 15) s.setInput({ reverse: false, throttle: 0 }); });
    return s;
  };
  const ok = land(1.5);
  assert.equal(ok.crashed, false, ok.crashReason);
  assert.ok(ok.telemetry.onGround && ok.telemetry.groundSpeed < 5, `${ok.telemetry.groundSpeed} m/s`);
  assert.equal(land(12).crashed, true);
});

test('超燃衝壓：低速低空拒絕點火，高空 Mach 3 後衝刺至 Mach 10', () => {
  const low = make('darkstar', { altitude: 9000, mach: 0.9 });
  low.setInput({ throttle: 1, scramjet: true });
  assert.equal(run(low, 3).scramjetInhibit, 'MACH_LOW');
  const lowAlt = make('darkstar', { altitude: 14000, mach: 3.2 });
  lowAlt.setInput({ throttle: 1, scramjet: true });
  assert.equal(run(lowAlt, 1).scramjetInhibit, 'ALTITUDE_LOW');

  const s = make('darkstar', { altitude: 9000, mach: 0.85 });
  let ignition = 0, top = 0, minFuel = 0;
  run(s, 1000, (t) => {
    const M = t.mach;
    holdAltitude(s, t, M < 1.3 ? 10500 : M < 3 ? 10500 + ((M - 1.3) / 1.7) * 8500 : 19000 + ((M - 3) / 7) * 12500);
    s.setInput({ throttle: 1, afterburner: t.scramjet < 0.9, scramjet: true });
    if (!ignition && t.scramjet > 0.5) ignition = M;
    if (M > top) { top = M; minFuel = t.fuel; }
  });
  console.log(`點火 Mach ${ignition.toFixed(2)}，極速 Mach ${top.toFixed(2)}，剩餘燃油 ${Math.round(minFuel)} kg，總溫 ${Math.round(s.telemetry.stagnationTemp)} K`);
  assert.ok(ignition >= 3);
  assert.ok(top >= 10 && top < 10.6);
});

test('選單分組涵蓋全部機型，兩架 A350 共用氣動基底但塗裝不同', () => {
  const listed = AIRCRAFT_GROUPS.flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual([...listed].sort(), Object.keys(AIRCRAFT_CONFIGS).sort());
  assert.equal(listed.length, 18);
  const g = getAircraftConfig('a350-1000-gold'), s = getAircraftConfig('a350-1000-silver');
  assert.equal(g.aero, s.aero);
  assert.notEqual(g.livery, s.livery);
});

test('新機型極速：F-15EX 約 2.5、F-16C 約 2、F/A-18E 與 F-35A 約 1.6，A350 為次音速', () => {
  const top = (id, alt, mach, sec) => {
    const s = make(id, { altitude: alt, mach });
    return run(s, sec, (t) => { holdAltitude(s, t, alt); s.fuel = s.cfg.mass.maxFuel * 0.5; s.setInput({ throttle: 1, afterburner: true }); }).mach;
  };
  const v = { 'f-15ex': top('f-15ex', 13000, 1.4, 260), 'f-16c': top('f-16c', 12000, 1.2, 240), 'fa-18e': top('fa-18e', 11500, 1.1, 260), 'f-35a': top('f-35a', 11500, 1.1, 260), 'a350-1000-gold': top('a350-1000-gold', 11000, 0.8, 240) };
  console.log('極速 Mach:', Object.fromEntries(Object.entries(v).map(([k, m]) => [k, +m.toFixed(2)])));
  near(v['f-15ex'], 2.5, 0.12); near(v['f-16c'], 2.0, 0.12); near(v['fa-18e'], 1.65, 0.12); near(v['f-35a'], 1.62, 0.12);
  assert.ok(v['a350-1000-gold'] > 0.87 && v['a350-1000-gold'] < 0.96);
});

test('機型個性：F-16C 滾轉最快，F-15EX 爬升最快，F/A-18E 與 F-35A 低速攻角最大', () => {
  const ids = ['f-16c', 'fa-18e', 'f-15ex', 'f-35a'];
  const m = Object.fromEntries(ids.map((id) => {
    let roll = 0, aoa = 0, beta = 0;
    const a = make(id, { altitude: 3000, speed: 200 });
    run(a, 1.5, (t) => { a.setInput({ roll: 1, throttle: 1 }); roll = Math.max(roll, t.rollRate); });
    const b = make(id, { altitude: 3000, speed: 90 });
    run(b, 4, (t) => { b.setInput({ pitch: 1, throttle: 1, afterburner: true }); aoa = Math.max(aoa, t.alpha); beta = Math.max(beta, Math.abs(t.beta)); });
    const c = make(id, { altitude: 1000, mach: 0.85 }); // 固定 45° 爬升角
    run(c, 25, (t) => { const g = Math.asin(t.verticalSpeed / t.tas) * 57.3; c.setInput({ throttle: 1, afterburner: true, pitch: Math.max(-0.5, Math.min(0.5, (45 - g) * 0.05)), roll: -t.roll * 0.02 }); });
    return [id, { roll, aoa, beta, climb: c.telemetry.altitude + c.telemetry.tas ** 2 / 19.6 }];
  }));
  const best = (k) => ids.reduce((x, y) => (m[y][k] > m[x][k] ? y : x));
  assert.equal(best('roll'), 'f-16c');
  assert.equal(best('climb'), 'f-15ex');
  assert.ok(m['f-16c'].aoa < 27.5 && m['f-15ex'].aoa < 30);
  assert.ok(m['fa-18e'].aoa > 42 && m['fa-18e'].aoa < 52, `F/A-18E ${m['fa-18e'].aoa}`);
  assert.ok(m['f-35a'].aoa > 45 && m['f-35a'].aoa < 53, `F-35A ${m['f-35a'].aoa}`);
  for (const id of ids) assert.ok(m[id].beta < 5, `${id} 側滑 ${m[id].beta}`);
});

test('F/A-18E 艦載起落架承受 7.5 m/s 觸地，F-16C 則會損毀', () => {
  const drop = (id) => {
    const s = make(id, { altitude: 12, speed: 70, flaps: 1, gearDown: true, fuel: 2000 });
    s.x[5] = 7.5;
    s.setInput({ throttle: 0.2 });
    s.fcs.compute = () => [0, 0, 0]; // 不平飄，直接以既有下沉率觸地
    run(s, 3);
    return s;
  };
  assert.equal(drop('fa-18e').crashed, false);
  assert.equal(drop('f-16c').crashed, true);
});

test('颱風可超音速巡航；陣風、獅鷲軍推只略過音速，三架後燃極速在公開值附近', () => {
  const max = (id, ab, sec) => { const s = make(id, { altitude: 11500, mach: 0.9 }); return run(s, sec, (t) => { holdAltitude(s, t, 11500); s.fuel = 3000; s.setInput({ throttle: 1, afterburner: ab }); }).mach; };
  const dry = { rafale: max('rafale', false, 260), typhoon: max('typhoon', false, 260), 'gripen-e': max('gripen-e', false, 260) }, wet = { rafale: max('rafale', true, 200), typhoon: max('typhoon', true, 200), 'gripen-e': max('gripen-e', true, 200) };
  console.log('軍推', dry, '後燃', wet);
  assert.ok(dry.typhoon > 1.3 && dry.typhoon < 1.55); assert.ok(dry.rafale < 1.25 && dry['gripen-e'] < 1.2);
  near(wet.rafale, 1.8, 0.12); near(wet.typhoon, 2.0, 0.12); near(wet['gripen-e'], 2.0, 0.12);
});

test('運輸機：載重越重起飛距離越長，C-17 比 C-5M 短；反推與煞車能在短距離停下', () => {
  const dist = (id, cargo) => { const s = make(id, { onGround: true, flaps: 0.5, fuel: 35000, cargo: { mass: cargo, x: getAircraftConfig(id).cargo.loadX } }); let d = 0; run(s, 90, (t) => { s.setInput({ throttle: 1, pitch: t.eas > 60 ? 0.35 : 0 }); if (!d && t.agl > 10.7) d = s.x[0]; }); return d; };
  const a = dist('c-17', 0), b = dist('c-17', 77500), c = dist('c-5m', 0), d = dist('c-5m', 110000);
  console.log('起飛距離 C-17', Math.round(a), Math.round(b), 'C-5M', Math.round(c), Math.round(d));
  assert.ok(a && b && c && d); assert.ok(b > a * 1.5 && d > c * 1.5 && a < c);
  const s = make('c-17', { altitude: 12, speed: 62, flaps: 1, gearDown: true, fuel: 20000, cargo: { mass: 40000, x: 0.6 } }); let from = null;
  s.x[5] = 1.5; run(s, 45, (t) => { if (t.onGround && from === null) from = s.x[0]; s.setInput(t.onGround ? { throttle: t.groundSpeed > 12 ? 0.9 : 0, reverse: t.groundSpeed > 12, brake: 1, airbrake: 1, pitch: 0 } : { throttle: 0.1 }); });
  assert.equal(s.crashed, false, s.crashReason); assert.ok(s.telemetry.groundSpeed < 3); assert.ok(s.x[0] - from < 1100, `滑行 ${s.x[0] - from} m`);
});

test('F-22 可超音速巡航，787 無法突破音障', () => {
  const max = (id, alt, ab, sec) => {
    const s = make(id, { altitude: alt, mach: 0.8 });
    return run(s, sec, (t) => { holdAltitude(s, t, alt); s.fuel = 5000; s.setInput({ throttle: 1, afterburner: ab }); }).mach;
  };
  const cruise = max('f-22', 12000, false, 400), dash = max('f-22', 12000, true, 300), jet = max('b787-9', 11000, false, 200);
  console.log(`F-22 軍推 Mach ${cruise.toFixed(2)}，後燃 Mach ${dash.toFixed(2)}；787 Mach ${jet.toFixed(2)}`);
  assert.ok(cruise > 1.3 && cruise < 1.9);
  assert.ok(dash > 1.9 && dash < 2.4);
  assert.ok(jet < 0.96);
});

test('Three.js 座標：機首 -Z、朝東時面向 +X、仰角使機首朝 +Y', () => {
  const nose = (heading) => {
    const s = make('f-22', { altitude: 3000, speed: 150, heading });
    const { x, y, z, w } = s.getThreePose().quaternion;
    return { v: [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))], a: (s.telemetry.pitch * Math.PI) / 180 };
  };
  const n = nose(0), e = nose(90);
  near(n.v[2], -Math.cos(n.a), 1e-6); near(n.v[1], Math.sin(n.a), 1e-6);
  near(e.v[0], Math.cos(e.a), 1e-6); near(e.v[1], Math.sin(e.a), 1e-6);
});

test('起落架位置：輪距與軸距符合真機，靜置時機身水平、三輪受力', () => {
  // [軸距, 主輪距]，公尺
  const real = { 'b787-9': [25.83, 9.8], 'a350-1000-gold': [32.48, 10.73], 'f-22': [6.17, 3.23], 'f-35a': [5.75, 4.34], 'f-16c': [3.97, 2.36], 'fa-18e': [5.42, 3.12], 'f-15ex': [5.32, 2.76] };   // 歐洲三角翼戰機與兩款運輸機的輪位為推估，見 README
  for (const [id, [base, track]] of Object.entries(real)) {
    const w = AIRCRAFT_CONFIGS[id].gear.wheels;
    near(w[0].pos[0] - w[1].pos[0], base, 0.05, `${id} 軸距`);
    near(w[2].pos[1] - w[1].pos[1], track, 0.05, `${id} 主輪距`);
  }
  for (const id of Object.keys(AIRCRAFT_CONFIGS)) {
    const w = AIRCRAFT_CONFIGS[id].gear.wheels, s = make(id, { onGround: true });
    near(w.reduce((a, q) => a + q.share, 0), 1, 0.01, `${id} 承重比例合計`);
    near(w.reduce((a, q) => a + q.share * q.pos[0], 0), 0, 0.06, `${id} 承重比例與輪位一致`);
    run(s, 3, (t, e) => e.setInput({ throttle: 0, brake: 1 }));
    assert.ok(Math.abs(s.telemetry.pitch) < 1.5, `${id} 靜置俯仰 ${s.telemetry.pitch}`);
    for (const c of s.telemetry.strut.slice(0, w.some((q) => q.leg === 'tip') ? 4 : undefined)) assert   // 翼尖輔助輪平時只輕觸地面
     .ok(c > 0.02 && c < AIRCRAFT_CONFIGS[id].gear.travel, `${id} 支柱壓縮量 ${c}`);
  }
  const air = make('f-16c', { altitude: 500, speed: 150, gearDown: true });
  run(air, 0.5);
  assert.deepEqual([...air.telemetry.strut], [0, 0, 0]);
});
