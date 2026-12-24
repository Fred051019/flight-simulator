/** KeySettings.js — 操作設定畫面：點選欄位後按下新按鍵；手把與搖桿的軸向、反向與死區 */
import { ACTIONS, canBind, keyName } from '../input/bindings.js';
import { PAD_BUTTONS, PAD_DEFAULTS, STICK_BUTTONS } from '../input/gamepad.js';

const AXIS_LABEL = { roll: '滾轉軸', pitch: '俯仰軸', yaw: '方向舵軸', throttle: '油門滑桿' };
const PAD_NAMES = ['A / ✕', 'B / ○', 'X / □', 'Y / △', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', '返回鍵', '開始鍵', '左搖桿按下', '右搖桿按下', '十字鍵上', '十字鍵下', '十字鍵左', '十字鍵右'];

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export class KeySettings {
  /** @param {{ root:HTMLElement, bindings, input, onChange:()=>void }} o */
  constructor({ root, bindings, input, onChange }) {
    Object.assign(this, { root, bindings, input, onChange });
    this.list = root.querySelector('[data-list]');
    this.note = root.querySelector('[data-note]');
    root.querySelector('[data-reset]').addEventListener('click', () => { this._stop(); bindings.resetAll(); input.pad = structuredClone(PAD_DEFAULTS); input.savePad(); this._changed('已恢復預設按鍵'); });
    root.querySelector('[data-close]').addEventListener('click', () => this.close());
    addEventListener('keydown', (e) => this._key(e), true);
    this.render();
  }

  open() {
    this.root.hidden = false; this._say(''); this.render(); this.root.querySelector('[data-close]').focus();
    const tick = () => { if (!this.isOpen) return; this._meters(); requestAnimationFrame(tick); };   // 即時顯示軸的位置，方便確認對應
    tick();
  }
  close() { this._stop(); this.root.hidden = true; }
  get isOpen() { return !this.root.hidden; }

  _say(s) { this.note.textContent = s || '點選按鍵欄位，再按下要使用的按鍵。每個動作可設兩個按鍵。'; }
  _changed(msg) { this._say(msg); this.render(); this.onChange(); }

  render() {
    this.list.replaceChildren();
    let group = '';
    for (const [id, a] of Object.entries(ACTIONS)) {
      if (a.group !== group) { group = a.group; this.list.append(el('h3', { textContent: group })); }
      const row = el('div', { className: 'keyrow' }, el('span', { textContent: a.label }));
      for (let slot = 0; slot < 2; slot++) {
        const code = this.bindings.map[id][slot], live = this.wait && this.wait.id === id && this.wait.slot === slot;
        const b = el('button', { type: 'button', textContent: live ? '請按鍵…' : code ? keyName(code) : '＋' });
        b.setAttribute('aria-label', `${a.label} 按鍵 ${slot + 1}：${code ? keyName(code) : '未設定'}`);
        b.classList.toggle('wait', !!live);
        b.addEventListener('click', () => { if (live) { this._stop(); this.render(); return; } this.wait = { id, slot }; this.input.capture = true; this._say(`按下「${a.label}」的新按鍵。Esc 取消${code ? '，Delete 清除' : ''}。`); this.render(); this.list.querySelector('.wait')?.focus(); });
        row.append(b);
      }
      this.list.append(row);
    }
    this._renderPad();
  }

  /** 手把與搖桿 */
  _renderPad() {
    const { input } = this, sum = input.poll(), pad = input.pads[0], cfg = input.pad, save = () => input.savePad();
    this._padId = pad?.id; this.meters = {};
    this.list.append(el('h3', { textContent: '手把與飛行搖桿' }));
    const status = input.padBlocked ? '這個頁面不允許讀取手把。請改用下載版，以 Live Server 開啟。' : pad ? `已連接：${pad.id.replace(/\s*\(.*$/, '')}` : '尚未偵測到。接上裝置後按任一按鈕，就會自動出現。';
    this.list.append(el('p', { textContent: status }));
    for (const [k, label] of Object.entries(AXIS_LABEL)) {
      const pick = el('select', {}, el('option', { value: 'auto', textContent: '自動' }), ...Array.from({ length: Math.max(8, pad?.axes.length ?? 0) }, (_, i) => el('option', { value: String(i), textContent: `軸 ${i + 1}` })), el('option', { value: 'none', textContent: '不使用' }));
      pick.value = String(cfg.axes[k]); pick.setAttribute('aria-label', label);
      pick.addEventListener('change', () => { cfg.axes[k] = pick.value; save(); });
      const flip = el('input', { type: 'checkbox', checked: cfg.invert[k] }); flip.addEventListener('change', () => { cfg.invert[k] = flip.checked; save(); });
      this.meters[k] = el('meter', { min: 0, max: 1, value: 0.5 });
      this.list.append(el('div', { className: 'keyrow' }, el('span', {}, el('span', { textContent: label }), this.meters[k]), pick, el('label', {}, flip, '反向')));
    }
    const out = el('output', { textContent: `${Math.round(cfg.deadzone * 100)}%` }), dz = el('input', { type: 'range', min: 0, max: 40, step: 1, value: Math.round(cfg.deadzone * 100) });
    dz.setAttribute('aria-label', '死區'); dz.addEventListener('input', () => { cfg.deadzone = dz.value / 100; out.textContent = `${dz.value}%`; save(); });
    this.list.append(el('div', { className: 'keyrow' }, el('span', { textContent: '死區（中央不反應的範圍）' }), dz, out));
    const std = !pad || pad.mapping === 'standard', names = Object.entries(std ? PAD_BUTTONS : STICK_BUTTONS).map(([i, a]) => `${std ? PAD_NAMES[i] : `按鈕 ${+i + 1}`}：${ACTIONS[a].label.replace(/（.*/, '')}`);
    this.list.append(el('p', { textContent: `${std ? '左搖桿操縱，右搖桿左右為方向舵，RT / LT 加減油門。' : ''}${names.join('、')}` }));
    this._meters(sum);
  }

  _meters(sum = this.input.poll()) {
    if (this.input.pads[0]?.id !== this._padId && !this.wait) { this.render(); return; }
    for (const k of ['roll', 'pitch', 'yaw']) if (this.meters?.[k]) this.meters[k].value = 0.5 + sum[k] / 2;
    if (this.meters?.throttle) this.meters.throttle.value = sum.throttle ?? 0;
  }

  _stop() { this.wait = null; this.input.capture = false; }

  _key(e) {
    if (!this.isOpen) return;
    if (!this.wait) { if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } return; }
    e.preventDefault(); e.stopPropagation();
    const { id, slot } = this.wait;
    if (e.code === 'Escape') { this._stop(); this._say(''); this.render(); return; }
    if (e.code === 'Delete') { this._stop(); this.bindings.clear(id, slot); this._changed(`已清除「${ACTIONS[id].label}」的按鍵`); return; }
    if (!canBind(e.code)) { this._say(`${e.key} 不能指定，請改用其他按鍵。`); return; }
    this._stop();
    const taken = this.bindings.assign(id, slot, e.code);
    this._changed(taken ? `${keyName(e.code)} 原本是「${ACTIONS[taken].label}」，已改給「${ACTIONS[id].label}」` : `「${ACTIONS[id].label}」已設為 ${keyName(e.code)}`);
  }
}
