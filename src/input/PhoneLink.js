/**
 * PhoneLink.js — 電腦端的手機連線：WebSocket 客戶端、訊號融合
 *
 * 由 InputManager 持有。手機的軸向是「目前位置」，封包只留最新一筆；開關與動作則依序執行。
 * 鍵盤隨時優先：按住某一軸的按鍵時，該軸的手機訊號立即退出，放開後約 0.4 秒淡回。
 *
 * 手機 → 電腦
 *   { t:'c', pitch, roll, yaw, throttle, brake, gun }       30～60 Hz；throttle 只在手指推動推桿時才有值
 *   { t:'s', afterburner|scramjet|gearDown|flaps|airbrake|ramp: 值 }   開關的目標狀態，重複送也不會出錯
 *   { t:'a', id:'cameraNext' | 'dropCargo' | 'missile' | … }         單次動作
 *   { t:'p', n }                                        測量往返時間，原樣回傳
 * 電腦 → 手機：見 phoneTelemetry.js
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const AXES = ['pitch', 'roll', 'yaw'];
const SWITCH = { afterburner: Boolean, scramjet: Boolean, gearDown: Boolean, flaps: (v) => clamp(+v || 0, 0, 1), airbrake: (v) => clamp(+v || 0, 0, 1), ramp: (v) => (v ? 1 : 0) };
const ACTION = { cameraNext: 'camera', timeNext: 'warpNext', autopilot: 'autopilot', dropCargo: 'dropCargo', primary: 'primary', missile: 'missile', missileShort: 'missileShort', nextTarget: 'nextTarget', range: 'range' };
const STALE = 500;                                                      // 毫秒；超過就視為放手

/** 是否由本機伺服器或 Live Server 開啟；雲端頁面無法連到區域網路 */
export const canLink = (l = location) => l.protocol === 'http:' && /^(localhost|127(\.\d+){3}|\[::1\]|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/.test(l.hostname);

export class PhoneLink {
  /** @param {{ now?:()=>number, socket?:typeof WebSocket }} options 測試時替換時鐘與 WebSocket */
  constructor({ now = () => performance.now(), socket } = {}) {
    this.now = now; this.Socket = socket;
    this.state = 'off';                       // off、connecting、ready（已有配對碼）、failed
    this.phone = false;                       // 手機是否在線
    this.room = null;                         // { pin, lan, port, securePort }
    this.suspended = false;                   // 自動駕駛期間不採用搖桿
    this.onChange = null;
    this._clear();
  }

  _clear() {
    this.raw = { pitch: 0, roll: 0, yaw: 0, brake: false, gun: false }; this.axis = { pitch: 0, roll: 0, yaw: 0 }; this.weight = { pitch: 1, roll: 1, yaw: 1 };
    this.lever = null; this.queue = []; this.at = -Infinity;
  }

  /* ───────── 連線 ───────── */

  /** 依序嘗試目前網址與預設埠號；連上後斷線會自動重連 */
  connect() {
    if (this.state === 'connecting' || this.state === 'ready') return;
    this.wanted = true; this._set('connecting');
    this._try([...new Set([location.host, 'localhost:8080'])]);
  }
  _try(hosts) {
    if (!hosts.length) { this._set('failed'); if (this.room) this._retry(); return; }
    const Socket = this.Socket ?? WebSocket, q = new URLSearchParams({ role: 'host' }), last = this._saved();
    if (last) { q.set('pin', last.pin); q.set('key', last.key); }
    const ws = new Socket(`ws://${hosts[0]}/link?${q}`);
    let opened = false;
    const timer = setTimeout(() => ws.close(), 2500);
    ws.onmessage = (e) => { if (!opened) { opened = true; clearTimeout(timer); this.ws = ws; } this._receive(e.data); };
    ws.onclose = () => {
      clearTimeout(timer);
      if (!opened) { this._try(hosts.slice(1)); return; }
      if (this.ws !== ws) return;
      this.ws = null; this._phone(false); this._set('failed'); this._retry();
    };
  }
  _retry() { clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.wanted && this.state === 'failed') this.connect(); }, 2000); }
  _saved() { try { return JSON.parse(sessionStorage.getItem('flightsim_room') ?? 'null'); } catch { return null; } }
  /** 重新整理頁面後沿用同一組配對碼 */
  resume() { if (this._saved()) this.connect(); }

  _set(state) { this.state = state; this.onChange?.(); }
  _phone(on) { if (on === this.phone) return; this.phone = on; if (!on) { this.raw = { pitch: 0, roll: 0, yaw: 0, brake: false, gun: false }; this.lever = null; this.queue = []; } this.onChange?.(); }

  _receive(text) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m?.t === 'room') {
      this.room = m;
      try { sessionStorage.setItem('flightsim_room', JSON.stringify({ pin: m.pin, key: m.key })); } catch { /* 無法儲存時改用新的配對碼 */ }
      this._phone(m.phone); this._set('ready');
    } else if (m?.t === 'phone') this._phone(!!m.on);
    else if (m) this.accept(m);
  }

  /** 處理手機訊息；數值一律檢查，不信任來源 */
  accept(m) {
    if (m.t === 'c') {
      for (const k of AXES) this.raw[k] = clamp(Number(m[k]) || 0, -1, 1);
      this.raw.brake = !!m.brake; this.raw.gun = !!m.gun;
      if (Number.isFinite(m.throttle)) this.lever = clamp(m.throttle, 0, 1);
      this.at = this.now();
    } else if (m.t === 's') { for (const k in SWITCH) if (k in m) this.queue.push({ set: k, value: SWITCH[k](m[k]) }); } else if (m.t === 'a' && Object.hasOwn(ACTION, m.id)) this.queue.push({ action: ACTION[m.id] });
    else if (m.t === 'p') this.send({ t: 'p', n: m.n });
    if (this.queue.length > 40) this.queue.splice(0, this.queue.length - 40);
  }

  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  /* ───────── 每幀 ───────── */

  /** @param {(axis:string)=>boolean} keyHeld 該軸的鍵盤是否按住 @returns {{pitch,roll,yaw}} 平滑後的桿量 */
  sample(dt, keyHeld) {
    const live = this.phone && !this.suspended && this.now() - this.at < STALE, k = 1 - Math.exp(-dt / 0.03);   // 約 30 ms，補足封包間隔
    for (const a of AXES) {
      this.weight[a] = keyHeld(a) || this.suspended ? 0 : Math.min(1, this.weight[a] + dt / 0.4);
      this.axis[a] += ((live ? this.raw[a] : 0) - this.axis[a]) * k;
      if (Math.abs(this.axis[a]) < 1e-4) this.axis[a] = 0;
    }
    return { pitch: this.axis.pitch * this.weight.pitch, roll: this.axis.roll * this.weight.roll, yaw: this.axis.yaw * this.weight.yaw };
  }
  get brake() { return this.phone && this.raw.brake && this.now() - this.at < STALE; }
  get gun() { return this.phone && this.raw.gun && this.now() - this.at < STALE; }
  /** 取走推桿的新位置；沒有推動時為 null，因此鍵盤可以隨時接手油門 */
  takeLever() { const v = this.lever; this.lever = null; return v; }
  takeQueue() { return this.queue.splice(0); }
}
