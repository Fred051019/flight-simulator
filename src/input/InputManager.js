/**
 * InputManager.js — 鍵盤、手把、飛行搖桿、手機 → sim.setInput()
 *
 * 鍵盤配置來自 Bindings，可由玩家自訂；手把以 Gamepad API 每幀輪詢，插上即用。
 * 手機經 PhoneLink 的 WebSocket 傳入；按住鍵盤時該軸立即改由鍵盤操縱。
 * 鍵盤的桿量以有限速率趨近，按住越久舵量越大；手把的類比量經死區、曲線與平滑處理後直接採用。
 */
import { PAD_BUTTONS, PAD_DEFAULTS, STICK_BUTTONS, readPad } from './gamepad.js';
import { PhoneLink } from './PhoneLink.js';

const AXES = { pitch: ['pitchUp', 'pitchDown'], roll: ['rollRight', 'rollLeft'], yaw: ['yawRight', 'yawLeft'] };
export const WING_MODES = Object.freeze(['AUTO', 'SPREAD', 'STOWED']);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const typing = (e) => !!e.target?.closest?.('input, select, textarea');

export class InputManager {
  /**
   * @param {(action:string)=>void} onAction 非操縱類動作（視角、暫停…）與 'menu'
   * @param {{ get(k,d):string, set(k,v):void }} store
   */
  constructor(bindings, onAction, store) {
    this.bindings = bindings;
    this.onAction = onAction;
    this.store = store;
    this.down = new Set();                    // 目前按住的動作（鍵盤）
    this.codes = new Map();                   // 按鍵 → 按下當時對應的動作
    this.axis = { pitch: 0, roll: 0, yaw: 0 };
    this.stick = { pitch: 0, roll: 0, yaw: 0 };
    this.padHeld = new Set();
    this.memory = new Map();                  // 每支手把的按鈕與靜止值
    this.pads = [];
    this.padBlocked = false;                  // 頁面的權限政策不允許讀取手把
    this.enabled = false;
    this.trigger = this.gun = false;          // 機砲：靶機射擊時專用鍵或輪煞鍵都算（trigger），平時只認專用鍵（gun）
    this.bay = false;                         // WeaponSystem 要求開啟機腹艙門（大型軍機），由 main.js 指定
    this.drive = 0;
    this.phone = new PhoneLink();
    this.touch = null;                        // 觸控裝置由 main.js 指定，見 TouchControls.js
    this.pad = this._loadPad();
    this.reset({});
    addEventListener('keydown', (e) => this._keydown(e));
    addEventListener('keyup', (e) => {
      const id = this.codes.get(e.code);
      if (!this.codes.delete(e.code)) return;
      if (![...this.codes.values()].includes(id)) this.down.delete(id);
    });
    addEventListener('blur', () => this.release());
    addEventListener('gamepadconnected', (e) => this.onPad?.(e.gamepad, true));
    addEventListener('gamepaddisconnected', (e) => { this.memory.delete(e.gamepad.index); this.onPad?.(e.gamepad, false); });
  }

  /* ───────── 鍵盤 ───────── */

  _keydown(e) {
    if (this.capture) return;                 // 按鍵設定畫面正在等待輸入
    if (e.code === 'Escape' && !e.repeat) { this.onAction('menu'); return; }
    if (typing(e) || e.metaKey || e.altKey) return;
    const id = this.bindings.actionOf(e.code);
    // Ctrl 可能被當成油門：此時 Ctrl+S、Ctrl+D 等組合視為同時按住兩鍵，不觸發瀏覽器功能
    if (e.ctrlKey && !this.down.has('throttleDown') && !this.down.has('throttleUp') && !e.code.startsWith('Control')) return;
    if (!id || (!this.enabled && !/^(spawn|mute|ui|range)/.test(id))) return;
    e.preventDefault();
    if (e.repeat) return;
    if (this.enabled) { this.codes.set(e.code, id); this.down.add(id); }
    this._press(id);
  }

  release() { this.trigger = this.gun = this.bay = false; this.touch?.release(); this.down.clear(); this.codes.clear(); this.padHeld.clear(); }

  /** 以模擬器目前的輸入為起點，避免重置後油門跳動；extra 為出生點指定的初始操作 */
  reset(input, extra) {
    this.axis.pitch = this.axis.roll = this.axis.yaw = 0;
    this.state = {
      throttle: input.throttle ?? 0, afterburner: false, scramjet: false, gearDown: input.gearDown ?? false,
      flaps: input.flaps ?? 0, airbrake: 0, ramp: 0, wing: 'AUTO', ...extra,
    };
    for (const m of this.memory.values()) if (m.axes?.throttle) m.axes.throttle.moved = false;   // 油門滑桿要再動一次才接手
  }

  /** 自動駕駛解除時：以目前的操作量接手，避免跳動 */
  hold(input) { for (const k of ['flaps', 'gearDown', 'throttle']) this.state[k] = input[k]; this.state.airbrake = 0; }

  _press(id) {
    const s = this.state;
    if (id === 'afterburner') s.afterburner = !s.afterburner;
    else if (id === 'scramjet') s.scramjet = !s.scramjet;
    else if (id === 'gear') s.gearDown = !s.gearDown;
    else if (id === 'flaps') s.flaps = s.flaps >= 1 ? 0 : s.flaps + 0.5;
    else if (id === 'airbrake') s.airbrake = s.airbrake ? 0 : 1;
    else if (id === 'ramp') { s.ramp = s.ramp ? 0 : 1; this.onAction('ramp'); }
    else if (id === 'wing') s.wing = WING_MODES[(WING_MODES.indexOf(s.wing) + 1) % 3];
    else this.onAction(id);
  }

  /* ───────── 手把與搖桿 ───────── */

  _loadPad() {
    const d = structuredClone(PAD_DEFAULTS);
    try { const s = JSON.parse(this.store?.get('pad', 'null') ?? 'null'); if (s) { d.deadzone = clamp(+s.deadzone || 0, 0, 0.4); Object.assign(d.axes, s.axes); Object.assign(d.invert, s.invert); } } catch { /* 使用預設值 */ }
    return d;
  }
  savePad() { this.memory.clear(); this.store?.set('pad', JSON.stringify(this.pad)); }

  /** 手機的開關與動作：開關直接設為指定狀態，與手機面板一致 */
  _phoneQueue() {
    for (const q of this.phone.takeQueue()) if (q.action) this.onAction(q.action); else if (this.enabled) this.state[q.set] = q.value;
  }

  /** 輪詢所有手把與手機的動作；選單開啟時也要呼叫，才能用開始鍵返回 */
  poll() {
    this._phoneQueue();
    let list = [];
    if (!this.padBlocked) try { list = navigator.getGamepads?.() ?? []; } catch { this.padBlocked = true; }
    this.pads = [...list].filter((p) => p && p.connected !== false && p.axes.length);
    const sum = { pitch: 0, roll: 0, yaw: 0, rate: 0, throttle: null };
    this.padHeld.clear();
    for (const p of this.pads) {
      let m = this.memory.get(p.index); if (!m) this.memory.set(p.index, (m = { pressed: [] }));
      const v = readPad(p, this.pad, m), table = p.mapping === 'standard' ? PAD_BUTTONS : STICK_BUTTONS;
      for (const k of ['pitch', 'roll', 'yaw']) sum[k] += v[k];
      sum.rate += v.throttleRate; if (v.throttle !== null) sum.throttle = v.throttle;
      p.buttons.forEach((b, i) => {
        const id = table[i], on = b.pressed || b.value > 0.5, was = m.pressed[i]; m.pressed[i] = on;
        if (!id || !on) return;
        if (id === 'brake' || id === 'fine') { this.padHeld.add(id); if (id === 'brake' && !was && was !== undefined && this.enabled) this.onAction('brake'); } else if (!was && was !== undefined && (this.enabled || id === 'pause')) this._press(id);
      });
    }
    return sum;
  }

  /* ───────── 每幀 ───────── */

  /** 更新並寫入物理引擎 */
  update(dt, sim) {
    const s = this.state, pad = this.poll(), held = (id) => this.down.has(id) || this.padHeld.has(id) || (id === 'brake' && (this.phone.brake || this.touch?.brake)), fine = held('fine') ? 0.5 : 1, out = {};
    const phone = this.phone.sample(dt, (k) => this.down.has(AXES[k][0]) || this.down.has(AXES[k][1]));
    const touch = this.touch?.sample(), thumb = this.touch?.takeLever() ?? null;
    for (const k in AXES) {
      const target = (held(AXES[k][0]) - held(AXES[k][1])) * fine;
      const rate = (Math.abs(target) > Math.abs(this.axis[k]) ? 2.6 : 5) * dt;
      this.axis[k] += clamp(target - this.axis[k], -rate, rate);
      this.stick[k] += (clamp(pad[k], -1, 1) * fine - this.stick[k]) * (1 - Math.exp(-dt / 0.028));   // 約 30 ms 平滑，去除抖動但不拖泥帶水
      if (Math.abs(this.stick[k]) < 1e-4) this.stick[k] = 0;
      out[k] = clamp(this.axis[k] + this.stick[k] + phone[k] + (touch?.[k] ?? 0), -1, 1);
    }
    const push = this.phone.takeLever(), slider = pad.throttle !== null && pad.throttle !== this._lever, lever = slider || push !== null, change = held('throttleUp') - held('throttleDown') + pad.rate;
    if (slider) s.throttle = this._lever = pad.throttle;
    if (push !== null) s.throttle = push;
    if (thumb) { s.throttle = thumb.throttle; s.afterburner = thumb.afterburner; }
    s.throttle = clamp(s.throttle + change * 0.45 * dt, 0, 1);
    if (s.afterburner && (change < -0.05 || (lever && s.throttle < 0.9))) s.afterburner = false;          // 收油門即關閉後燃器
    if (s.afterburner) s.throttle = 1;
    this.drive = clamp(change, -1, 1);                          // 玩家正在加減油門的方向：空中加油的對接輔助用來前後移動
    const brake = held('brake');
    this.gun = held('gun') || this.phone.gun || !!this.touch?.brake; this.trigger = this.gun || brake;
    sim.setInput({ ...out, ...s, ramp: this.bay ? 1 : s.ramp, brake: brake ? 1 : 0, reverse: brake });
  }
}
