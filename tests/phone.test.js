import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { lanAddresses, startRelay } from '../server/ws-relay.js';
import { PhoneLink } from '../src/input/PhoneLink.js';
import { PhoneFeed } from '../src/input/phoneTelemetry.js';
import { TiltStick, attitude, resolveAngle, upVector } from '../src/mobile/tilt.js';
import { encodeQR } from '../src/ui/qrcode.js';
import { TargetRange } from '../src/gameplay/TargetRange.js';
import { AIRCRAFT_CONFIGS } from '../src/config/AircraftConfigs.js';
import { FlightPhysicsEngine } from '../src/physics/FlightPhysicsEngine.js';

const RAD = Math.PI / 180, near = (a, b, e = 0.6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);

/* ───────── 體感 ───────── */

/** 由「向上」的方向反推瀏覽器回報的 beta、gamma（beta −180~180、gamma ±90） */
const sensor = ([x, y, z]) => { let b = Math.asin(y) / RAD, g = Math.atan2(-x, z) / RAD; if (Math.abs(g) > 90) { b = 180 - b; g += g > 0 ? -180 : 180; if (b > 180) b -= 360; } return [b, g]; };
/** 操控者看到的滾轉、俯仰（度）→ 手機座標中的向上方向；angle 為畫面轉角 */
const held = (roll, pitch, angle) => {
  const right = -Math.sin(roll * RAD), top = Math.cos(roll * RAD) * Math.cos(pitch * RAD), out = -Math.cos(roll * RAD) * Math.sin(pitch * RAD), a = angle * RAD;
  return [Math.cos(a) * right + Math.sin(a) * top, -Math.sin(a) * right + Math.cos(a) * top, out];
};

test('體感：四種握持方向都得到相同的俯仰與滾轉', () => {
  for (const angle of [0, 90, 180, 270]) for (const roll of [-40, -10, 0, 25]) for (const pitch of [-70, -45, -20, 5]) {
    const up = upVector(...sensor(held(roll, pitch, angle))), a = attitude(up, resolveAngle(angle, up));
    near(a.roll, roll); near(a.pitch, pitch);
  }
});

test('體感：校正後中立為零，方向正確，抖動不會動舵', () => {
  const stick = new TiltStick('mid'), hold = (r, p, ms, from) => { for (let t = 0; t <= ms; t += 16) stick.update(...sensor(held(r, p, 90)), 90, from + t); };
  hold(0, -50, 300, 0);
  assert.equal(stick.pitch, 0); assert.equal(stick.roll, 0);
  hold(1.5, -51.5, 300, 400); near(stick.roll, 0, 1e-6); near(stick.pitch, 0, 1e-6);           // 死區
  hold(20, -50, 500, 800); assert.ok(stick.roll > 0.2, '右傾 → 右滾'); near(stick.pitch, 0, 0.05);
  hold(0, -35, 500, 1400); assert.ok(stick.pitch > 0.2, '往自己方向傾 → 機頭上仰');
  hold(30, -20, 300, 2000); stick.calibrate(); hold(30, -20, 300, 2400);
  assert.equal(stick.pitch, 0); assert.equal(stick.roll, 0);
});

/* ───────── 電腦端融合 ───────── */

const linked = () => { let now = 0; const l = new PhoneLink({ now: () => now }); l.phone = true; const run = (s, keys = () => false) => { let v; for (let i = 0; i < s * 60; i++) { now += 1000 / 60; if (l.feed) l.accept(l.feed); v = l.sample(1 / 60, keys); } return v; }; return { l, run }; };

test('手機訊號平滑進入；按住鍵盤的軸立即退出，放開後淡回', () => {
  const { l, run } = linked();
  l.feed = { t: 'c', pitch: 0.8, roll: -0.5, yaw: 0, throttle: 0.7 };
  const v = run(0.3); near(v.pitch, 0.8, 0.01); near(v.roll, -0.5, 0.01);
  assert.equal(l.takeLever(), 0.7); assert.equal(l.takeLever(), null);
  const k = run(0.02, (a) => a === 'pitch'); assert.equal(k.pitch, 0); near(k.roll, -0.5, 0.01);
  assert.ok(run(0.1).pitch < 0.35); near(run(0.5).pitch, 0.8, 0.01);
});

test('訊號中斷 0.5 秒後軸向回中；自動駕駛期間不採用', () => {
  const { l, run } = linked();
  l.feed = { t: 'c', pitch: 1, roll: 1, yaw: 1, brake: true }; run(0.3); assert.equal(l.brake, true);
  l.feed = null; near(run(0.4).pitch, 1, 0.01); near(run(0.6).pitch, 0, 0.01); assert.equal(l.brake, false);
  l.feed = { t: 'c', pitch: 1, roll: 0, yaw: 0 }; l.suspended = true; assert.equal(run(0.5).pitch, 0);
});

test('異常資料不會進入飛控', () => {
  const { l, run } = linked();
  l.feed = { t: 'c', pitch: 'x', roll: 99, yaw: null, throttle: 'full' };
  const v = run(0.5); assert.equal(v.pitch, 0); near(v.roll, 1, 0.01); assert.equal(l.takeLever(), null);
  for (const m of [{ t: 'a', id: 'constructor' }, { t: 's', flaps: 9, evil: 1 }, { t: 'a', id: 'cameraNext' }]) l.accept(m);
  assert.deepEqual(l.takeQueue(), [{ set: 'flaps', value: 1 }, { action: 'camera' }]);
});

test('貨艙門開關與空投按鈕；棧板離艙時送出一次震動事件，只有運輸機帶貨艙資料', () => {
  const { l } = linked();
  l.accept({ t: 's', ramp: 1 }); l.accept({ t: 'a', id: 'dropCargo' });
  assert.deepEqual(l.takeQueue(), [{ set: 'ramp', value: 1 }, { action: 'dropCargo' }]);
  const make = (id) => new FlightPhysicsEngine(AIRCRAFT_CONFIGS[id]).reset({ altitude: 500, speed: 80, flaps: 0.5, cargo: { mass: 20000, x: 0.6 } }), sim = make('c-17'), feed = new PhoneFeed(), out = [];
  for (let i = 0; i < 120; i++) { sim.setInput({ ramp: 1 }); sim.update(1 / 60); out.push(...feed.update(1 / 60, { state: 'flying', sim, drops: i > 60 ? 1 : 0 })); }
  assert.equal(out.filter((m) => m.t === 'v' && m.k === 'drop').length, 1);
  const t = out.findLast((m) => m.t === 't'); assert.equal(t.has.cargo, true); assert.equal(t.ramp, 1); assert.equal(t.load, 20); assert.ok(t.door > 0.1);
  const f = new PhoneFeed().update(1 / 60, { state: 'flying', sim: make('f-16c') })[0]; assert.equal(f.has.cargo, false); assert.equal('load' in f, false);
});

test('武器鍵：動作、機砲按住與斷線放開；只有武裝機型帶武器資料，戰機彈艙沿用艙門欄位', () => {
  const { l, run } = linked();
  for (const id of ['missile', 'missileShort', 'nextTarget', 'range']) l.accept({ t: 'a', id });
  assert.deepEqual(l.takeQueue().map((q) => q.action), ['missile', 'missileShort', 'nextTarget', 'range']);
  l.feed = { t: 'c', pitch: 0, roll: 0, yaw: 0, gun: true }; run(0.1); assert.equal(l.gun, true); l.feed = null; run(0.7); assert.equal(l.gun, false);
  const feed = (id, set) => { const cfg = AIRCRAFT_CONFIGS[id], sim = new FlightPhysicsEngine(cfg).reset({ altitude: 3000, speed: 230 }), range = new TargetRange(); sim.update(1 / 60); range.setAircraft(cfg); set?.(range, sim); return new PhoneFeed().update(1 / 60, { state: 'flying', sim, range })[0]; };
  const t = feed('f-22', (r, sim) => { for (let i = 0; i < 60; i++) r.update(1 / 60, sim, { bay: true }); r.launch('srm'); });
  assert.equal(t.has.weapons && t.has.bay, true); assert.equal(t.door, 1); assert.equal(t.wpn.kinds.length, 2); assert.equal(t.wpn.kinds[1].n, t.wpn.kinds[1].max - 1); assert.equal(t.wpn.on, false);
  assert.equal(feed('f-16c').has.bay, false); const b2 = feed('b-2').wpn; assert.equal(b2.mode, 'ground'); assert.deepEqual(b2.kinds.map((q) => q.k), ['bomb']); assert.equal(t.wpn.mode, 'air');
  const civil = feed('c-17'); assert.equal(civil.has.weapons, false); assert.equal('wpn' in civil, false); assert.equal(civil.has.cargo, true);
});

test('回傳資料 10 Hz；音障、失速、觸地與墜毀各送一次事件', () => {
  const cfg = AIRCRAFT_CONFIGS['f-16c'] ?? Object.values(AIRCRAFT_CONFIGS).find((c) => /F-16/.test(c.name)), sim = new FlightPhysicsEngine(cfg), feed = new PhoneFeed(), out = [];
  sim.reset?.({ altitude: 3000, speed: 300 }); sim.update(1 / 60);
  const t = { ...sim.telemetry }, fake = { cfg, input: sim.input, telemetry: t };
  const step = (o = {}) => { t.time += 1 / 60; Object.assign(t, o); out.push(...feed.update(1 / 60, { state: 'flying', sim: fake })); };
  Object.assign(t, { onGround: false, mach: 0.98, crashed: false, warnings: {} });
  for (let i = 0; i < 60; i++) step();
  const n = out.length; assert.ok(n >= 9 && n <= 11, `${n} 筆／秒`);
  step({ mach: 1.01 }); step(); step({ warnings: { stall: true } }); step(); step({ warnings: {}, verticalSpeed: -3 }); step({ onGround: true }); step({ crashed: true }); step();
  assert.deepEqual(out.filter((m) => m.t === 'v').map((m) => m.k), ['sonic', 'stall', 'touchdown', 'crash']);
  assert.equal(out.find((m) => m.t === 't').has.afterburner, true);
});

test('QR Code：與 OpenCV 驗證過的結果一致', () => {
  const m = encodeQR('https://192.168.1.23:8443/controller.html#4821');
  assert.equal(m.length, 33);
  assert.equal(crypto.createHash('sha256').update(m.map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16), 'a5628f6e4f95aa5a');
  assert.throws(() => encodeQR('x'.repeat(214)));
});

/* ───────── 伺服器 ───────── */

let dir, relay;
before(async () => { dir = await mkdtemp(join(tmpdir(), 'relay-')); relay = await startRelay({ port: 0, securePort: 0, host: '127.0.0.1', certDir: dir }); });
after(async () => { await relay.close(); await rm(dir, { recursive: true }); });

const open = (path, { secure = false, origin } = {}) => new Promise((ok, fail) => {
  const ws = new WebSocket(`${secure ? 'wss' : 'ws'}://127.0.0.1:${secure ? relay.securePort : relay.port}${path}`, { rejectUnauthorized: false, origin });
  const inbox = [], waiting = [];
  ws.on('message', (d) => { const m = JSON.parse(d); const i = waiting.findIndex((w) => w.t === m.t); if (i >= 0) waiting.splice(i, 1)[0].ok(m); else inbox.push(m); });
  ws.next = (t) => { const i = inbox.findIndex((m) => m.t === t); return i >= 0 ? Promise.resolve(inbox.splice(i, 1)[0]) : new Promise((r) => waiting.push({ t, ok: r })); };
  ws.say = (m) => ws.send(JSON.stringify(m));
  ws.on('open', () => ok(ws)); ws.on('error', fail);
});
const get = (path, { secure = false, method = 'GET', body, headers } = {}) => new Promise((ok, fail) => {
  const r = (secure ? https : http).request({ host: '127.0.0.1', port: secure ? relay.securePort : relay.port, path, method, headers, rejectUnauthorized: false }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => ok({ status: res.statusCode, text: s })); });
  r.on('error', fail); r.end(body);
});

test('伺服器：配對、雙向轉發，往返延遲遠低於 15 ms', async () => {
  const pc = await open('/link?role=host'), room = await pc.next('room');
  assert.match(room.pin, /^\d{4}$/); assert.equal(room.phone, false);
  const phone = await open(`/link?role=controller&pin=${room.pin}`, { secure: true });
  assert.equal((await phone.next('joined')).host, true); assert.equal((await pc.next('phone')).on, true);
  phone.say({ t: 'c', pitch: 0.25 }); assert.equal((await pc.next('c')).pitch, 0.25);
  pc.say({ t: 't', ias: 300 }); assert.equal((await phone.next('t')).ias, 300);
  const rtt = [];
  for (let i = 0; i < 200; i++) { const at = performance.now(); phone.say({ t: 'p', n: i }); pc.say(await pc.next('p')); await phone.next('p'); rtt.push(performance.now() - at); }
  rtt.sort((a, b) => a - b); assert.ok(rtt[190] < 15, `95% 往返 ${rtt[190].toFixed(2)} ms`);
  console.log(`伺服器往返延遲：中位數 ${rtt[100].toFixed(2)} ms，95% ${rtt[190].toFixed(2)} ms`);

  pc.close(); assert.equal((await phone.next('host')).on, false);                              // 電腦重新整理：同一組配對碼接回
  const again = await open(`/link?role=host&pin=${room.pin}&key=${room.key}`), back = await again.next('room');
  assert.equal(back.pin, room.pin); assert.equal(back.phone, true); assert.equal((await phone.next('host')).on, true);
  const other = await open(`/link?role=controller&pin=${room.pin}`); await other.next('joined');  // 換一支手機
  assert.equal((await phone.next('bye')).why, 'replaced');
  other.close(); await again.next('phone'); again.close();
});

test('伺服器：HTTPS 備援傳輸可雙向收發', async () => {
  const pc = await open('/link?role=host'), { pin } = await pc.next('room');
  const { token } = JSON.parse((await get('/link/join', { secure: true, method: 'POST', body: JSON.stringify({ pin }) })).text), got = [];
  let arrived; const wait = () => new Promise((r) => { arrived = r; });
  const joined = wait(), stream = https.get({ host: '127.0.0.1', port: relay.securePort, path: `/link/events?token=${token}`, rejectUnauthorized: false }, (r) => { r.setEncoding('utf8'); r.on('data', (d) => { for (const l of d.split('\n')) if (l.startsWith('data: ')) { got.push(JSON.parse(l.slice(6))); arrived(); } }); r.on('error', () => {}); });
  stream.on('error', () => {});
  await joined; assert.equal(got[0].t, 'joined');
  assert.equal((await get(`/link/send?token=${token}`, { secure: true, method: 'POST', body: JSON.stringify(['{"t":"c","roll":1}']) })).status, 204);
  assert.equal((await pc.next('c')).roll, 1);
  const more = wait(); pc.say({ t: 'v', k: 'sonic' }); await more; assert.equal(got.at(-1).k, 'sonic');
  await pc.next('phone'); stream.destroy(); assert.equal((await pc.next('phone')).on, false);
  pc.close();
});

test('伺服器：拒絕其他網站、錯誤配對碼與私密檔案', async () => {
  await assert.rejects(open('/link?role=host', { origin: 'https://example.com' }));
  await assert.rejects(open('/link?role=controller&pin=0000', { origin: 'https://example.com' }));
  await (await open('/link?role=host', { origin: 'http://localhost:5500' })).close();             // Live Server
  assert.equal((await get('/', { headers: { host: 'evil.example' } })).status, 403);
  for (const p of ['/.cert/key.pem', '/node_modules/ws/package.json', '/%2e%2e/%2e%2e/etc/passwd', '/src']) assert.equal((await get(p)).status, 404, p);
  for (const p of ['/', '/controller.html', '/src/mobile/tilt.js']) assert.equal((await get(p, { secure: true })).status, 200, p);
  const taken = new Set(relay.hub.rooms.keys()), wrong = [...Array(10000).keys()].map((i) => String(i).padStart(4, '0')).find((p) => !taken.has(p));
  let last; for (let i = 0; i < 9; i++) { const ws = await open(`/link?role=controller&pin=${wrong}`); last = await ws.next('denied'); if (!i) assert.equal(last.why, 'pin'); }
  assert.equal(last.why, 'locked'); relay.hub.failures.clear();
});

test('區域網路位址：實體網卡排在虛擬網卡之前', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  assert.deepEqual(lanAddresses({ lo: v4('127.0.0.1', true), 'vEthernet (WSL)': v4('172.28.0.1'), 'Wi-Fi': v4('192.168.1.23'), x: v4('169.254.3.4') }).map((a) => a.address), ['192.168.1.23', '172.28.0.1']);
});
