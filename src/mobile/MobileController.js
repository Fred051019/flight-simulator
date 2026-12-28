/**
 * MobileController.js — 手機操控頁：體感／觸控搖桿、油門推桿、方向舵、開關、武器、儀表與震動
 *
 * 操作面板一律以橫向繪製。手機開啟「直向鎖定」時，改由網頁自己旋轉 90°，
 * 因此 iPhone 不解除鎖定也能橫握；觸控座標與陀螺儀角度都換算到面板方向後才使用。
 */
import { LinkTransport } from './LinkTransport.js';
import { TiltStick, upVector } from './tilt.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const store = { get(k, d) { try { return localStorage.getItem(`flightphone_${k}`) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(`flightphone_${k}`, v); } catch { /* 無痕模式 */ } } };

const AB_ON = 0.95, AB_OFF = 0.94, AB_ZONE = 0.16;                     // 推桿最上方 16% 的行程對應 95～100%
const SEND_GAP = 14, HEARTBEAT = 30;                                   // 毫秒：最快約 60 Hz，沒有變化時也維持約 33 Hz
const canVibrate = typeof navigator.vibrate === 'function';

const app = {
  mode: store.get('mode', 'tilt'), invert: store.get('invert', '0') === '1',
  tilt: new TiltStick(store.get('level', 'mid')), sensor: 0,
  pad: { pitch: 0, roll: 0 }, yaw: 0, brake: false, gun: false,
  lever: 0, leverHeld: false, leverMoved: false, leverAt: -1e9, wantAB: false,
  t: null, running: false, pin: '', deckAngle: 90, sentAt: 0, rtt: null, guard: 0,
};

/* ───────── 連線 ───────── */

const link = new LinkTransport({
  onState(state, why) {
    if (state === 'open') { app.retry = 0; if (!app.running) enter(); banner(''); } else if (state === 'denied') {
      app.running = false; showJoin(why === 'locked' ? '輸入錯誤太多次，請一分鐘後再試。' : '配對碼不正確，請看電腦畫面上的 4 位數字。');
    } else if (state === 'closed') { app.running = false; showJoin(why === 'replaced' ? '已改由另一支手機操控。' : '電腦已結束連線，請重新配對。'); } else if (app.running) {
      banner('連線中斷，重新連接中'); clearTimeout(app.timer);
      app.timer = setTimeout(() => { if (app.running) link.connect(app.pin); }, Math.min(500 * 2 ** (app.retry = (app.retry ?? 0) + 1), 4000));
    } else showJoin('連不上電腦。請確認伺服器仍在執行，而且手機連的是同一個 Wi-Fi。');
  },
  onMessage(m) {
    if (m.t === 't') telemetry(m); else if (m.t === 'v') feedback(m); else if (m.t === 'host') banner(m.on ? '' : '等待電腦重新開啟遊戲');
    else if (m.t === 'p') { app.rtt = performance.now() - m.n; $('rtt').textContent = `${Math.max(1, Math.round(app.rtt))} ms`; }
  },
});

function banner(text) { $('banner').textContent = text; $('banner').hidden = !text; }

function showJoin(error = '') {
  $('deck').hidden = true; $('join').hidden = false; $('error').textContent = error; $('start').disabled = false; $('start').textContent = '開始操控';
}

/** 「開始操控」：感測器權限與全螢幕都必須在點擊當下要求 */
function begin(event) {
  event.preventDefault();
  const pin = $('pin').value.trim();
  if (!/^\d{4}$/.test(pin)) { $('error').textContent = '請輸入電腦畫面上的 4 位數字。'; $('pin').focus(); return; }
  $('error').textContent = ''; $('start').disabled = true; $('start').textContent = '連線中';
  const ask = globalThis.DeviceOrientationEvent?.requestPermission?.().catch(() => 'denied');
  const full = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
  full?.then(() => screen.orientation?.lock?.('landscape')).catch(() => { /* 不支援時由網頁自行旋轉 */ });
  if (canVibrate) navigator.vibrate(15);
  app.pin = pin;
  Promise.resolve(ask).then((answer) => { app.permission = answer ?? 'granted'; link.connect(pin); });
}

function enter() {
  app.running = true; app.sensor = 0; app.startedAt = performance.now(); app.tilt.neutral = null;
  $('join').hidden = true; $('deck').hidden = false;
  document.activeElement?.blur?.();
  layout(); setMode(app.mode); keepAwake();
  setTimeout(() => {                                                    // 沒有感測器資料：改用觸控
    if (!app.running || app.mode !== 'tilt' || app.sensor) return;
    setMode('touch', false);
    tip(!isSecureContext ? '目前是一般連線，瀏覽器不提供陀螺儀，已改用觸控。' : app.permission === 'denied' ? '沒有動作感測權限，已改用觸控。' : '讀不到陀螺儀，已改用觸控。');
  }, 1200);
}

async function keepAwake() { try { app.wake = await navigator.wakeLock?.request('screen'); } catch { /* 省電模式可能拒絕 */ } }

/* ───────── 版面與座標 ───────── */

/** 面板尺寸；直向時以 CSS 旋轉 */
function layout() {
  const w = innerWidth, h = innerHeight, turned = h > w, deck = $('deck');
  app.turned = turned;
  const W = turned ? h : w, H = turned ? w : h, d = document.documentElement;
  deck.style.width = `${W}px`; deck.style.height = `${H}px`;
  deck.style.transform = !turned ? '' : app.deckAngle === 90 ? `translateX(${w}px) rotate(90deg)` : `translateY(${h}px) rotate(-90deg)`;
  // 瀏海的安全距離跟著旋轉換邊：左、右
  d.dataset.turn = turned ? app.deckAngle : 0;
  deck.classList.toggle('tight', H < 350 || W < 700);
  deck.style.setProperty('--h', `${H / 100}px`); deck.style.setProperty('--w', `${W / 100}px`);
}
const toDeck = (x, y) => (!app.turned ? [x, y] : app.deckAngle === 90 ? [y, innerWidth - x] : [innerHeight - y, x]);
/** 元素在面板座標中的範圍 */
function box(el) {
  const r = el.getBoundingClientRect(), [x0, y0] = toDeck(r.left, r.top), [x1, y1] = toDeck(r.right, r.bottom);
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
}
const screenAngle = () => (screen.orientation?.angle ?? window.orientation ?? 0) + (app.turned ? app.deckAngle : 0);

/** 只追蹤第一根手指；其他手指不會搶走控制，掌緣誤觸也不影響 */
function drag(el, { start, move, end }) {
  let id = null;
  el.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); el.classList.add('held'); start?.(...toDeck(e.clientX, e.clientY)); send(); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; move(...toDeck(e.clientX, e.clientY)); send(); });
  const stop = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('held'); end?.(); send(true); };
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, stop);
}

/* ───────── 傳送 ───────── */

const round = (v) => Math.round(v * 1000) / 1000;
/** 送出目前操縱量；感測器與手指一有變化就呼叫，由最短間隔限速 */
function send(force = false) {
  const now = performance.now();
  if (!app.running || (!force && now - app.sentAt < SEND_GAP)) return;
  app.sentAt = now;
  const s = app.mode === 'tilt' ? app.tilt : app.pad, m = { t: 'c', pitch: round(clamp(s.pitch, -1, 1) * (app.invert ? -1 : 1)), roll: round(clamp(s.roll, -1, 1)), yaw: round(app.yaw), brake: app.brake, gun: app.gun };
  if (app.leverMoved) { m.throttle = app.lever; app.leverMoved = false; }   // 只在手指推動後才送，連線時不會改變電腦的油門
  link.send(m, !('throttle' in m) || app.leverHeld);
}
const setSwitch = (k, v) => link.send({ t: 's', [k]: v });
const action = (id) => link.send({ t: 'a', id });

setInterval(() => { if (app.running && performance.now() - app.sentAt > HEARTBEAT - 4) send(true); }, HEARTBEAT);
setInterval(() => { if (app.running) link.send({ t: 'p', n: performance.now() }); }, 1000);

/* ───────── 體感 ───────── */

function onTilt(e) {
  if (e.beta === null || e.gamma === null || !app.running) return;
  app.sensor++;
  if (app.turned && !document.querySelector('.held')) {                 // 直向鎖定時，依重力決定往哪一邊旋轉
    const up = upVector(e.beta, e.gamma)[0], want = up > 0.35 ? 90 : up < -0.35 ? 270 : app.deckAngle;
    if (want !== app.deckAngle) { app.deckAngle = want; layout(); }
  }
  app.tilt.update(e.beta, e.gamma, screenAngle(), performance.now());
  if (app.mode === 'tilt') { drawStick(app.tilt); send(); }
}

function setMode(mode, remember = true) {
  app.mode = mode; if (remember) store.set('mode', mode);
  app.pad.pitch = app.pad.roll = 0;
  for (const b of $('mode').children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('stick').dataset.mode = $('deck').dataset.mode = mode;
  if (mode === 'tilt') $('stick').after($('weapons')); else $('lamps').after($('weapons'));      // 觸控搖桿要用整個右側，武器鍵移到中央
  $('calibrate').disabled = mode !== 'tilt';
  drawStick(mode === 'tilt' ? app.tilt : app.pad); send(true);
}

function drawStick({ pitch, roll }) { const k = $('knob').style; k.setProperty('--x', clamp(roll, -1, 1)); k.setProperty('--y', clamp(-pitch, -1, 1)); }

/* ───────── 油門 ───────── */

const has = (k) => app.t?.has?.[k] ?? true;
/** 推桿行程（0～1）與推力的換算；有後燃器時頂端另有一段卡榫 */
const toTravel = (v) => (!has('afterburner') ? v : v < AB_ON ? (v / AB_ON) * (1 - AB_ZONE) : 1 - AB_ZONE + ((v - AB_ON) / (1 - AB_ON)) * AB_ZONE);
const toThrust = (p) => (!has('afterburner') ? p : p < 1 - AB_ZONE ? (p / (1 - AB_ZONE)) * AB_ON : AB_ON + ((p - 1 + AB_ZONE) / AB_ZONE) * (1 - AB_ON));

function drawLever() {
  const p = toTravel(app.lever), burning = app.leverHeld ? app.wantAB : !!app.t?.afterburner;
  $('throttle').style.setProperty('--p', p);
  $('throttle').classList.toggle('burn', burning); $('throttle').classList.toggle('dry', !has('afterburner'));
  $('percent').textContent = `${Math.round(app.lever * 100)}%`;
  $('throttle').setAttribute('aria-valuenow', Math.round(app.lever * 100));
}
let grip = null;
drag($('throttle'), {
  start(x, y) { grip = { y, p: toTravel(app.lever) }; app.leverHeld = true; app.wantAB = !!app.t?.afterburner; },   // 由目前位置起算，碰到推桿不會跳動
  move(x, y) {
    const r = box($('rail')); app.leverMoved = true; app.lever = round(toThrust(clamp(grip.p + (grip.y - y) / r.h, 0, 1)));
    if (has('afterburner')) {
      if (!app.wantAB && app.lever >= AB_ON) { app.wantAB = true; setSwitch('afterburner', true); buzz(45); } else if (app.wantAB && app.lever < AB_OFF) { app.wantAB = false; setSwitch('afterburner', false); buzz(15); }
    }
    drawLever();
  },
  end() { app.leverHeld = false; app.leverAt = performance.now(); },
});

/* ───────── 方向舵與觸控搖桿 ───────── */

const setYaw = (v) => { app.yaw = Math.abs(v) < 0.06 ? 0 : v; $('yaw').style.setProperty('--x', v); };
drag($('yaw'), { start(x) { this.move(x); }, move(x) { const r = box($('yaw')); setYaw(clamp(((x - r.x) / r.w - 0.5) * 2.5, -1, 1)); }, end() { setYaw(0); } });

let origin = null;
const curve = (v) => { const a = clamp((Math.abs(v) - 0.05) / 0.95, 0, 1); return Math.sign(v) * (a * 0.65 + a ** 3 * 0.35); };
drag($('stick'), {
  start(x, y) { origin = app.mode === 'touch' ? { x, y } : null; },     // 以落指處為中心，不必看著手機找位置
  move(x, y) {
    if (!origin) return;
    const r = box($('stick')).w * 0.42; let dx = (x - origin.x) / r, dy = (y - origin.y) / r; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    app.pad.roll = curve(dx); app.pad.pitch = curve(dy); drawStick({ roll: dx, pitch: dy });
  },
  end() { if (origin) { app.pad.pitch = app.pad.roll = 0; drawStick(app.pad); } origin = null; },
});

/* ───────── 開關 ───────── */

/** 按下立即反應；300 ms 內的重複觸發視為誤觸。鍵盤與輔助工具走 click */
function press(el, fn) {
  let last = -1e9;
  const run = () => { const now = performance.now(); if (now - last < 300) return; last = now; buzz(12); fn(); };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); run(); });
  el.addEventListener('click', (e) => { if (e.detail === 0) run(); });
}
const val = (k) => app.t?.[k];
press($('gear'), () => setSwitch('gearDown', !val('gearDown')));
press($('flaps'), () => setSwitch('flaps', (val('flaps') ?? 0) >= 1 ? 0 : (val('flaps') ?? 0) + 0.5));
press($('airbrake'), () => setSwitch('airbrake', val('airbrake') ? 0 : 1));
press($('door'), () => setSwitch('ramp', val('ramp') ? 0 : 1));
press($('drop'), () => action('dropCargo'));
press($('cam'), () => action('cameraNext'));
press($('time'), () => action('timeNext'));
press($('ap'), () => action('autopilot'));
press($('primary'), () => action('primary'));
press($('scramjet'), () => {
  const s = $('scramjet'), open = s.classList.contains('open');
  clearTimeout(app.guard);
  if (val('scramjet')) { setSwitch('scramjet', false); s.classList.remove('open'); return; }
  if (open) setSwitch('scramjet', true);
  s.classList.toggle('open', !open);
  if (!open) app.guard = setTimeout(() => s.classList.remove('open'), 4000);   // 掀蓋後 4 秒未按自動蓋回
});
drag($('brake'), { start() { app.brake = true; buzz(12); }, move() {}, end() { app.brake = false; } });

drag($('gun'), { start() { app.gun = true; buzz(12); }, move() {}, end() { app.gun = false; } });
press($('fireLong'), () => action('missile'));
press($('fireShort'), () => action('missileShort'));
press($('target'), () => action('nextTarget'));
press($('range'), () => action('range'));

press($('calibrate'), () => { if (app.tilt.calibrate()) { drawStick(app.tilt); tip('已將目前角度設為中立'); send(true); } });
for (const b of $('mode').children) press(b, () => {
  setMode(b.dataset.mode);
  if (b.dataset.mode === 'tilt' && !app.sensor) { if (!isSecureContext) offerSecure(); else tip('讀不到陀螺儀，請重新整理並允許「動作與方向」。'); }
});
press($('options'), () => { $('sheet').hidden = !$('sheet').hidden; });
for (const b of $('levels').children) press(b, () => { app.tilt.level = b.dataset.level; store.set('level', b.dataset.level); drawOptions(); });
for (const b of $('inverts').children) press(b, () => { app.invert = b.dataset.invert === '1'; store.set('invert', b.dataset.invert); drawOptions(); });
press($('sheetClose'), () => { $('sheet').hidden = true; });
function drawOptions() {
  for (const b of $('levels').children) b.setAttribute('aria-pressed', String(b.dataset.level === app.tilt.level));
  for (const b of $('inverts').children) b.setAttribute('aria-pressed', String((b.dataset.invert === '1') === app.invert));
}

/* ───────── 電腦傳回的資料 ───────── */

const TITLES = { ready: '開始飛行', crashed: '重新開始', paused: '繼續飛行', menu: '繼續飛行' };
const VIEWS = { chase: '追尾', cockpit: '座艙', orbit: '環繞', sight: '投彈瞄準' };
const lamp = (id, on) => { const e = $(id); if (e.classList.contains('on') !== !!on) { e.classList.toggle('on', !!on); e.setAttribute('aria-pressed', String(!!on)); } };
const put = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };

function telemetry(t) {
  app.t = t;
  put('ias', String(Math.max(0, t.ias))); put('alt', t.alt.toLocaleString('en-US')); put('mach', t.mach.toFixed(2)); put('g', t.g.toFixed(1));
  put('name', t.note ? '' : t.name); put('note', t.note || (t.state === 'loading' ? '電腦載入中' : t.ap ? '自動駕駛中' : ''));
  lamp('stall', t.stall); lamp('pull', t.pull);
  lamp('gear', t.gearDown); $('gear').classList.toggle('moving', t.gear > 0.02 && t.gear < 0.98); $('gear').classList.toggle('locked', t.gear >= 0.98); put('gearText', t.gear >= 0.98 ? '放下' : t.gear <= 0.02 ? '收起' : '移動中');
  lamp('flaps', t.flaps > 0); put('flapsText', ['收起', '1 段', '全放'][Math.round(t.flaps * 2)] ?? ''); $('flaps').dataset.step = Math.round(t.flaps * 2);
  lamp('airbrake', t.airbrake > 0); put('airbrakeText', t.airbrake > 0 ? '張開' : '收起');
  lamp('scramjet', t.scramjet); $('scramjet').disabled = !t.has.scramjet; put('scramjetText', !t.has.scramjet ? '此機型沒有' : t.scramjet ? '點火' : $('scramjet').classList.contains('open') ? '再按點火' : '掀開護蓋');
  $('switches').classList.toggle('cargo', !!t.has.cargo); $('switches').classList.toggle('bay', !!t.has.bay); $('switches').classList.toggle('scram', !!t.has.scramjet);
  if (t.has.cargo || t.has.bay) { $('door').children[0].textContent = t.has.bay ? 'BAY DOOR' : 'CARGO DOOR'; $('door').children[1].textContent = t.has.bay ? '彈艙門' : '貨艙門'; lamp('door', t.ramp); $('door').classList.toggle('moving', t.door > 0.02 && t.door < 0.98); put('doorText', t.door >= 0.98 ? '開啟' : t.door <= 0.02 ? '關閉' : '移動中'); $('drop').disabled = !t.load; put('dropText', t.load ? `${t.load} 噸` : '空艙'); }
  weapons(t);
  put('camText', VIEWS[t.view] ?? ''); put('timeText', `${t.warp}x`); lamp('time', t.warp > 1); lamp('ap', t.ap); put('apText', t.ap ? '開' : '關');
  const title = TITLES[t.state]; $('primary').hidden = !title; if (title) put('primary', title);
  if (!app.leverHeld && performance.now() - app.leverAt > 350) app.lever = t.thr;
  drawLever();
  if (t.stall && t.state === 'flying') { if (performance.now() - (app.buffet ?? 0) > 420) { app.buffet = performance.now(); buzz([55, 45, 55, 45, 55]); } }
}

/** 武器鍵：只在有武裝的飛機出現；飛彈離機、鎖定與機砲連射各有不同的震動 */
function weapons(t) {
  const w = t.wpn, was = app.wpn; app.wpn = w ? { ...w, plane: t.name } : null;
  $('weapons').hidden = $('lock').hidden = !w; $('deck').classList.toggle('armed', !!w);
  if (!w) { app.gun = false; return; }
  const same = was?.plane === t.name && was.on === w.on;
  const ground = w.mode === 'ground';                                     // 轟炸機：一個投彈鍵，沒有機砲
  $('weapons').classList.toggle('single', w.kinds.length < 2); $('weapons').classList.toggle('ground', ground); $('gun').hidden = ground; if (ground) app.gun = false;
  $('range').children[0].textContent = ground ? '靶場' : '靶機'; $('range').children[1].textContent = ground ? '對地轟炸' : '射擊模式'; put('lock', ground ? 'DROP' : 'LOCK');
  for (const [id, k] of [['fireLong', 'lrm'], ['fireShort', 'srm']]) {
    const e = $(id), is = (x) => x.k === k || (id === 'fireLong' && x.k === 'bomb'), m = w.kinds.find(is), p = same ? was.kinds.find(is) : null; e.hidden = !m;
    if (!m) continue;
    const [name, sub, count] = e.children, text = m.lock >= 1 ? `${ground ? '投彈' : '鎖定'} ${m.n}` : `${m.n}/${m.max}`;
    if (name.textContent !== m.name) { name.textContent = m.name; if (id === 'fireLong') sub.textContent = ground ? '按一下投一枚' : '中程飛彈'; }
    if (count.textContent !== text) count.textContent = text;
    e.classList.toggle('lock', m.lock >= 1); e.classList.toggle('empty', !m.n);
    if (p && m.n < p.n) feedback({ k: 'launch' }); else if (p && p.lock < 1 && m.lock >= 1) buzz(35);
  }
  put('gunText', w.reload ? `裝填 ${Math.ceil(w.reload)}` : String(w.gun)); if (same && w.gun < was.gun) buzz(25);
  $('target').disabled = !w.on; put('targetText', w.on ? '下一個' : '無'); lamp('range', w.on); put('rangeText', w.on ? '結束' : '開始');
  lamp('lock', w.kinds.some((m) => m.lock >= 1));
}

function buzz(pattern) { if (canVibrate) navigator.vibrate(pattern); }
/** 觸地、突破音障、失速、過載、棧板離艙、飛彈離機、墜毀：長短不同的震動；不能震動的手機改以螢幕邊緣閃光表示 */
function feedback({ k, p }) {
  const pattern = { touchdown: [Math.round(60 + 160 * p), 50, 40], sonic: [220, 70, 110], stall: [55, 45, 55, 45, 55], overg: [90, 50, 90], crash: [500, 90, 260], drop: [320, 60, 200], launch: [70, 30, 40] }[k];
  if (!pattern) return;
  buzz(pattern); app.lastEvent = k;
  const f = $('flash'); f.dataset.k = k; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}

let tipTimer = 0;
function tip(text) { put('tip', text); $('tip').hidden = false; clearTimeout(tipTimer); tipTimer = setTimeout(() => { $('tip').hidden = true; }, 3800); }

/* ───────── 啟動 ───────── */

/** 一般連線不能用陀螺儀：提供安全連線的網址，並帶上配對碼 */
async function offerSecure() {
  try {
    const { securePort } = await (await fetch('/link/info')).json();
    if (!securePort) { tip('這台電腦沒有啟用安全連線，只能用觸控。'); return; }
    location.href = `https://${location.hostname}:${securePort}/controller.html#${app.pin || $('pin').value}`;
  } catch { tip('連不上電腦。'); }
}

const pinFromUrl = () => { const m = /^#(\d{4})$/.exec(location.hash); if (m) $('pin').value = m[1]; };
pinFromUrl(); addEventListener('hashchange', pinFromUrl);
$('join').addEventListener('submit', begin);
$('secureLink').addEventListener('click', offerSecure);
$('insecure').hidden = isSecureContext;
$('silent').hidden = canVibrate;
drawOptions(); drawLever();

addEventListener('deviceorientation', onTilt);
addEventListener('resize', layout);
screen.orientation?.addEventListener?.('change', () => { layout(); app.tilt.neutral = null; });   // 換邊握持後重新取中立點
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('touchmove', (e) => { if (app.running) e.preventDefault(); }, { passive: false });   // 避免捲動、縮放與邊緣返回手勢
addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && app.running) { keepAwake(); if (!link.isOpen) link.connect(app.pin); } });
addEventListener('beforeunload', (e) => { if (app.running && !$('deck').hidden && app.t?.state === 'flying') e.preventDefault(); });

window.flightPhone = { app, link };
