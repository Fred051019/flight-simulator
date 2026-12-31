/**
 * TouchControls.js — 手機與平板：直接在遊戲畫面上的觸控操作
 *
 * 左手：油門推桿、方向舵、減速板與輪煞；右手：只有搖桿，落指處即為中心。不常用的開關排在右上角。
 * 也可改用傾斜手機代替搖桿。按鈕在手指碰到的當下就動作，不等放開。
 * 由 InputManager 持有：每幀以 sample() 取得桿量、takeLever() 取得推桿位置，與鍵盤、手把相加。
 * 開關與動作經 press(id) 送出，和鍵盤走同一條路徑。
 */
import { TiltStick } from '../mobile/tilt.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const curve = (v) => { const a = clamp((Math.abs(v) - 0.06) / 0.94, 0, 1); return Math.sign(v) * (a * 0.6 + a ** 3 * 0.4); };
const AB_ZONE = 0.16;                                  // 推桿最上方 16% 的行程為後燃器
const BUZZ = 12;

/** 以觸控為主要操作方式的裝置；網址加上 ?touch=1 或 ?touch=0 可強制指定 */
export function isTouchDevice(l = location, n = navigator, m = globalThis.matchMedia) {
  const q = new URLSearchParams(l.search).get('touch');
  return q !== null ? q !== '0' : n.maxTouchPoints > 0 && !!m?.('(pointer: coarse)').matches;
}

/** 推桿行程（0～1）→ 油門與後燃器 */
export function leverToThrust(p, wet) {
  p = clamp(p, 0, 1);
  if (!wet) return { throttle: p, afterburner: false };
  return p > 1 - AB_ZONE * 0.6 ? { throttle: 1, afterburner: true } : { throttle: Math.min(1, p / (1 - AB_ZONE)), afterburner: false };
}
export const thrustToLever = (throttle, afterburner, wet) => (!wet ? throttle : afterburner ? 1 : throttle * (1 - AB_ZONE));

export class TouchControls {
  /** @param {{ root:HTMLElement, store:object, press:(id:string)=>void, tip:(s:string)=>void }} o */
  constructor({ root, store, press, tip }) {
    this.root = root; this.store = store; this.press = press; this.tip = tip;
    this.mode = store.get('touchMode', 'stick') === 'tilt' ? 'tilt' : 'stick';
    this.invert = store.get('touchInvert', '0') === '1';
    this.stick = { pitch: 0, roll: 0 }; this.yaw = 0; this.brake = false; this.held = false;
    this.setSize(store.get('touchSize', 'm'));
    this.lever = null; this.burn = null; this.sensor = 0; this.suspended = false;
    this.tilt = new TiltStick('mid');
    this.el = Object.fromEntries([...root.querySelectorAll('[data-t]')].map((e) => [e.dataset.t, e]));
    this._bind();
    addEventListener('deviceorientation', (e) => this._orientation(e));
  }

  /* ───────── 觸控 ───────── */

  /** 每個元件各自追蹤一根手指，左右手可同時操作 */
  _drag(el, start, move, end) {
    let id = null;
    el.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; el.setPointerCapture(id); el.classList.add('held'); start(e); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move?.(e); });
    const stop = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('held'); end?.(); };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, stop);
  }

  _bind() {
    const { throttle, stick, yaw, brake } = this.el;
    let grip = 0;
    this._drag(throttle, (e) => { grip = e.clientY + this.travel * this._rail(); this.gripping = true; }, (e) => {
      const was = this.burn ?? this.burning, v = leverToThrust((grip - e.clientY) / this._rail(), this.wet);
      this.travel = clamp((grip - e.clientY) / this._rail(), 0, 1);
      this.lever = v.throttle; this.burn = v.afterburner;
      if (this.burn !== was) navigator.vibrate?.(this.burn ? 45 : 15);
      this._draw();
    }, () => { this.gripping = false; });

    const ring = stick.firstElementChild;
    let origin = null, r = 56;                                 // 以落指處為中心，不必看著搖桿找位置
    this._drag(stick, (e) => {
      if (this.mode !== 'stick') return;
      const box = stick.getBoundingClientRect();
      r = ring.offsetWidth / 2;
      // 圓環不超出螢幕，貼邊按下時仍推得到底
      origin = { x: clamp(e.clientX, box.left + r, box.right - r * 0.7), y: Math.min(e.clientY, box.bottom - r * 0.7) };
      stick.style.setProperty('--ox', `${origin.x - box.left}px`); stick.style.setProperty('--oy', `${origin.y - box.top}px`);
      origin = { x: e.clientX, y: e.clientY }; this.held = true; this._wake();
    }, (e) => {
      if (!origin) return;
      let x = (e.clientX - origin.x) / r, y = (e.clientY - origin.y) / r;
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      this.stick.roll = curve(x); this.stick.pitch = curve(y) * (this.invert ? -1 : 1); this._knob(x, y);
    }, () => { origin = null; this.held = false; this.stick.pitch = this.stick.roll = 0; this._knob(0, 0); for (const k of ['--ox', '--oy']) stick.style.removeProperty(k); });

    const slide = (e) => { const r = yaw.getBoundingClientRect(), v = clamp(((e.clientX - r.left) / r.width - 0.5) * 2.4, -1, 1); this.yaw = Math.abs(v) < 0.08 ? 0 : v; yaw.style.setProperty('--x', v); };
    this._drag(yaw, slide, slide, () => { this.yaw = 0; yaw.style.setProperty('--x', 0); });
    this._drag(brake, () => { this.brake = true; navigator.vibrate?.(BUZZ); this.press('brake'); }, null, () => { this.brake = false; });

    for (const b of this.root.querySelectorAll('[data-act]')) {
      const { act } = b.dataset, fire = () => { navigator.vibrate?.(BUZZ); if (act === 'calibrate') this.calibrate(true); else this.press(act); };
      // 設定會換掉整個畫面，等放開才動作，免得同一下又按到選單
      if (act === 'menu') this._drag(b, () => {}, null, fire); else this._drag(b, fire);
    }
    this.root.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });   // 不再產生多餘的 click 與連點放大
    this.root.addEventListener('pointerdown', () => this._wake(), true);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _rail() { return Math.max(60, this.el.throttle.clientHeight - 30); }
  /** 有觸碰時顯示清楚，3 秒沒碰就變淡，不擋畫面 */
  _wake() { this.root.classList.remove('idle'); clearTimeout(this._idle); this._idle = setTimeout(() => this.root.classList.add('idle'), 3000); }
  setSize(size) { this.root.dataset.size = size; }
  _knob(x, y) { const s = this.el.stick.style; s.setProperty('--x', x); s.setProperty('--y', y); }
  _draw() { const s = this.el.throttle; s.style.setProperty('--p', this.travel ?? 0); s.classList.toggle('burn', !!(this.gripping ? this.burn ?? this.burning : this.burning)); }

  release() { this.stick.pitch = this.stick.roll = this.yaw = 0; this.brake = this.held = false; this.lever = this.burn = null; }

  /* ───────── 傾斜 ───────── */

  /** 必須在點擊當下呼叫：iOS 只在這時詢問動作感測權限 */
  async start() {
    if (this.mode !== 'tilt') return;
    const ask = globalThis.DeviceOrientationEvent?.requestPermission;
    let answer = 'granted';
    if (ask) try { answer = await ask.call(DeviceOrientationEvent); } catch { answer = 'denied'; }
    this.tilt.neutral = null;
    const before = this.sensor;
    setTimeout(() => {
      if (this.mode !== 'tilt' || this.sensor > before) return;
      this.setMode('stick', false);
      this.tip(answer === 'denied' ? '沒有動作感測權限，已改用觸控搖桿' : '讀不到傾斜感測器，已改用觸控搖桿');
    }, 1500);
  }

  _orientation(e) {
    if (e.beta === null || e.gamma === null) return;
    this.sensor++;
    this.tilt.update(e.beta, e.gamma, screen.orientation?.angle ?? globalThis.orientation ?? 0, performance.now());
  }

  calibrate(say) { this.tilt.calibrate(); if (say) this.tip('已把目前的握持角度設為水平'); }
  setMode(mode, remember = true) { this.mode = mode; if (remember) this.store.set('touchMode', mode); this.stick.pitch = this.stick.roll = 0; this._knob(0, 0); }
  setInvert(on) { this.invert = on; this.store.set('touchInvert', on ? '1' : '0'); }

  /* ───────── 每幀 ───────── */

  sample() {
    if (this.mode === 'stick') return { pitch: this.stick.pitch, roll: this.stick.roll, yaw: this.yaw };
    const s = this.suspended ? 0 : this.invert ? -1 : 1;                 // 自動駕駛時不採用傾斜，避免誤解除
    return { pitch: this.tilt.pitch * s, roll: this.tilt.roll * Math.abs(s), yaw: this.yaw };
  }
  /** 取走推桿的新位置；沒有推動時為 null */
  takeLever() { if (this.lever === null) return null; const v = { throttle: this.lever, afterburner: this.burn }; this.lever = this.burn = null; return v; }

  /** 依遙測更新按鈕狀態。s: { t, input, config, cargo, paused, autopilot, warp, route, range, refuel, carrier }；range 為 TargetRange */
  show({ t, input, config, cargo, paused, autopilot, warp, route, range = null, refuel = null, carrier }) {
    this.wet = !!config.propulsion.thrustWet; this.burning = !!input.afterburner;
    if (!this.gripping) this.travel = thrustToLever(input.throttle ?? 0, this.burning, this.wet);
    if (this.mode === 'tilt') this._knob(this.tilt.roll, this.tilt.pitch);
    const flaps = Math.round((t.flaps ?? 0) * 100), drop = cargo && !t.onGround, weapons = range?.armed ? range.weapons : null, shoot = !!weapons && !t.onGround && !refuel?.active, hunt = shoot && range.active, swing = !!config.geometry.swing, door = !!(config.cargo || config.devices?.ramp || weapons?.hasBay);
    const key = [Math.round(this.travel * 200), Math.round((input.throttle ?? 0) * 100), this.burning, input.gearDown, Math.round(t.gear * 20), flaps, input.airbrake, drop, t.onGround, paused, autopilot, warp, route, carrier, input.ramp, input.wing, input.scramjet, config.id, this.mode, shoot, range?.armed, range?.active, refuel?.available, refuel?.phase, shoot && [weapons.count('lrm'), weapons.count('srm'), range.locks.lrm >= 1, range.locks.srm >= 1, range.locks.bomb >= 1, weapons.count('bomb'), !!range.reloading]].join();
    if (key === this.key) return;
    this.key = key;
    this._draw();
    const { el } = this, set = (k, text, on = false, hidden = false) => { const b = el[k]; b.hidden = hidden; b.setAttribute('aria-pressed', String(!!on)); const o = b.querySelector('b') ?? b; if (o.textContent !== text) o.textContent = text; };
    el.percent.textContent = this.burning ? '後燃' : `${Math.round((input.throttle ?? 0) * 100)}%`;
    el.throttle.classList.toggle('wet', this.wet);
    set('gear', t.gear > 0.98 ? '放下' : t.gear < 0.02 ? '收起' : '移動中', input.gearDown);
    set('flaps', flaps ? `${flaps}%` : '收起', flaps > 0);
    set('airbrake', input.airbrake ? '張開' : '收起', input.airbrake);
    el.brake.firstElementChild.textContent = shoot && !range.bombing ? '機砲' : drop ? '空投' : '輪煞'; el.brake.querySelector('b').textContent = drop ? '釋放' : shoot && !range.bombing && range.reloading ? '裝填中' : '按住'; el.brake.hidden = !drop && !(shoot && !range.bombing) && !t.onGround;
    if (range?.armed) el.range.firstChild.textContent = range.bombing ? '靶場' : '靶機';
    for (const [id, k] of [['missile', range?.bombing ? 'bomb' : 'lrm'], ['missileShort', 'srm']]) {
      const on = shoot && weapons.max(k) > 0, lock = on && range.locks[k] >= 1;
      if (on) el[id].firstChild.textContent = weapons.name(k);
      set(id, on ? `${lock ? (k === 'bomb' ? '投彈 ' : '已鎖定 ') : ''}${weapons.count(k)}` : '', lock, !on);
    }
    set('nextTarget', '切換', false, !hunt);
    set('range', range?.active ? '結束' : '開始', range?.active, !range?.armed);
    set('refuel', refuel?.connected ? '脫離' : refuel?.active ? '取消' : '呼叫', refuel?.active, !refuel?.available || t.onGround);
    set('ramp', input.ramp ? '開啟' : '關閉', input.ramp, !door);
    set('wing', { AUTO: '自動', SPREAD: '展開', STOWED: '收起' }[input.wing] ?? '自動', input.wing !== 'AUTO', !swing);
    set('scramjet', input.scramjet ? '點火' : '關閉', input.scramjet, !config.propulsion.scramjet);
    set('calibrate', '校正', false, this.mode !== 'tilt');
    set('pause', paused ? '繼續' : '暫停', paused);
    set('autopilot', '自駕', autopilot, !route); set('warp', `${warp}x`, warp > 1, !route); set('skip', '進場', false, !route);
    set('carrier', carrier ?? '', false, !carrier);
    el.stick.dataset.mode = this.mode;
  }
}
