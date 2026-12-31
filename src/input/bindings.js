/**
 * bindings.js — 可自訂的按鍵配置
 *
 * 每個動作最多兩個按鍵，以 KeyboardEvent.code 記錄（實體按鍵，不受輸入法影響）。
 * 同一個按鍵只會屬於一個動作；重新指定時會從原本的動作移除。
 */
export const ACTIONS = Object.freeze({
  pitchUp: { label: '拉桿（機首向上）', group: '操縱', keys: ['KeyS', 'ArrowDown'] },
  pitchDown: { label: '推桿（機首向下）', group: '操縱', keys: ['KeyW', 'ArrowUp'] },
  rollLeft: { label: '左滾', group: '操縱', keys: ['KeyA', 'ArrowLeft'] },
  rollRight: { label: '右滾', group: '操縱', keys: ['KeyD', 'ArrowRight'] },
  yawLeft: { label: '左舵 / 地面左轉', group: '操縱', keys: ['KeyQ'] },
  yawRight: { label: '右舵 / 地面右轉', group: '操縱', keys: ['KeyE'] },
  fine: { label: '半舵（按住）', group: '操縱', keys: ['Backquote'] },
  throttleUp: { label: '加油門', group: '推力', keys: ['ShiftLeft', 'KeyR'] },
  throttleDown: { label: '減油門', group: '推力', keys: ['ControlLeft', 'KeyZ'] },
  afterburner: { label: '後燃器 / 全頻爆震', group: '推力', keys: ['Tab'] },
  scramjet: { label: '超燃衝壓（暗星）', group: '推力', keys: ['KeyX'] },
  gear: { label: '起落架', group: '機體', keys: ['KeyG'] },
  flaps: { label: '襟翼', group: '機體', keys: ['KeyF'] },
  airbrake: { label: '減速板（B-52H 落地後放減速傘）', group: '機體', keys: ['KeyB'] },
  brake: { label: '輪煞與反推／空投釋放（運輸機飛行中）', group: '機體', keys: ['Space'] },
  ramp: { label: '貨艙門（運輸機）／彈艙門（F-22、F-35A 等）', group: '機體', keys: ['KeyO'] },
  wing: { label: '主翼：自動 / 展開 / 收起（F/A-37、B-1B）', group: '機體', keys: ['KeyN'] },
  fcs: { label: '飛控模式', group: '機體', keys: ['KeyV'] },
  range: { label: '靶機射擊：開始 / 結束（軍用機）', group: '武器與靶機', keys: ['Digit8'] },
  gun: { label: '機砲（按住；空中也可用輪煞鍵）', group: '武器與靶機', keys: ['Enter', 'KeyL'] },
  missile: { label: '發射中程飛彈（AIM-120）／轟炸機投彈', group: '武器與靶機', keys: ['KeyI'] },
  missileShort: { label: '發射短程飛彈（AIM-9X）', group: '武器與靶機', keys: ['Semicolon'] },
  nextTarget: { label: '切換目標', group: '武器與靶機', keys: ['KeyY'] },
  carrier: { label: '雲脊號：牽引／升降機／彈射', group: '航線', keys: ['Slash'] },
  autopilot: { label: '自動駕駛', group: '航線', keys: ['KeyK'] },
  warpUp: { label: '時間加速：1x → 4x → 16x', group: '航線', keys: ['Period'] },
  warpDown: { label: '時間減速', group: '航線', keys: ['Comma'] },
  skip: { label: '跳轉至進場下降點', group: '航線', keys: ['KeyJ'] },
  refuel: { label: '空中加油：呼叫加油機／脫離（軍用機）', group: '航線', keys: ['Equal'] },
  camera: { label: '切換視角', group: '畫面', keys: ['KeyC'] },
  viewCockpit: { label: '駕駛艙視角', group: '畫面', keys: ['Digit5'] },
  viewChase: { label: '追尾視角', group: '畫面', keys: ['Digit6'] },
  viewOrbit: { label: '環繞視角', group: '畫面', keys: ['Digit7'] },
  glance: { label: '駕駛艙：低頭看儀表', group: '畫面', keys: ['KeyT'] },
  padlock: { label: '駕駛艙：視線跟隨目標（頭盔瞄準）', group: '畫面', keys: ['Quote'] },
  viewPilot: { label: '飛行員特寫（戰機）', group: '畫面', keys: ['Minus'] },
  overlay: { label: '顯示 / 隱藏速度與高度刻度', group: '畫面', keys: ['KeyU'] },
  ui: { label: '顯示 / 隱藏全部介面', group: '畫面', keys: ['KeyH'] },
  spawn1: { label: '傳送：機場跑道頭', group: '傳送', keys: ['Digit1'] },
  spawn2: { label: '傳送：30,000 英尺巡航', group: '傳送', keys: ['Digit2'] },
  spawn3: { label: '傳送：峽谷低空入口', group: '傳送', keys: ['Digit3'] },
  spawn4: { label: '傳送：80,000 英尺平流層', group: '傳送', keys: ['Digit4'] },
  spawn5: { label: '傳送：雲脊號降落', group: '傳送', keys: ['Digit9'] },
  spawn6: { label: '傳送：雲脊號起飛', group: '傳送', keys: ['Digit0'] },
  mute: { label: '靜音', group: '其他', keys: ['KeyM'] },
  ringUp: { label: '光環升高 10 m', group: '其他', keys: ['BracketRight'] },
  ringDown: { label: '光環降低 10 m', group: '其他', keys: ['BracketLeft'] },
  pause: { label: '暫停', group: '其他', keys: ['KeyP'] },
  restart: { label: '重新開始', group: '其他', keys: ['Backspace'] },
});

const NAMES = {
  Space: '空白鍵', Tab: 'Tab', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl',
  AltLeft: '左 Alt', AltRight: '右 Alt', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
  NumpadAdd: '數字 +', NumpadSubtract: '數字 −', NumpadMultiply: '數字 ×', NumpadDivide: '數字 ÷', NumpadDecimal: '數字 .', NumpadEnter: '數字 Enter', CapsLock: 'Caps Lock',
};
export const keyName = (code) => NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, '數字 ').replace(/([a-z])([A-Z])/g, '$1 $2');

/** Esc 固定為設定選單；系統鍵不可指定 */
const RESERVED = /^(Escape|Meta.*|ContextMenu|F5|F11|F12|PrintScreen)$/;
export const canBind = (code) => !!code && !RESERVED.test(code);

const SLOT = 'keys5';     // v0.5 起的預設配置；舊版的自訂按鍵不沿用

export class Bindings {
  /** @param {{ get(k,d):string, set(k,v):void }} store */
  constructor(store) {
    this.store = store;
    this.map = this._defaults();
    try {
      const saved = JSON.parse(store.get(SLOT, 'null'));
      if (saved) {
        for (const id in ACTIONS) if (Array.isArray(saved[id])) this.map[id] = saved[id].filter((c) => typeof c === 'string' && canBind(c)).slice(0, 2);
        const used = new Set(Object.keys(ACTIONS).filter((id) => Array.isArray(saved[id])).flatMap((id) => this.map[id]));
        for (const id in ACTIONS) if (!Array.isArray(saved[id])) this.map[id] = this.map[id].filter((c) => !used.has(c));   // 新版才有的動作不搶走玩家已指定的按鍵
      }
    } catch { /* 設定毀損時使用預設值 */ }
    this._index();
  }

  _defaults() { return Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, [...v.keys]])); }

  _index() { this.byCode = new Map(); for (const id in this.map) for (const c of this.map[id]) this.byCode.set(c, id); }

  _save() { this._index(); this.store.set(SLOT, JSON.stringify(this.map)); }

  actionOf(code) { return this.byCode.get(code); }
  label(id) { return this.map[id].map(keyName).join('、') || '未設定'; }
  /** 介面提示用的短名稱：只取第一個按鍵，省略左右 */
  short(id) { return this.map[id].length ? keyName(this.map[id][0]).replace(/^[左右] /, '') : '未設定'; }

  /** 指定按鍵；回傳因此被移除按鍵的動作 id（沒有衝突則為 null） */
  assign(id, slot, code) {
    if (!canBind(code)) return null;
    const old = this.byCode.get(code);
    if (old) this.map[old] = this.map[old].filter((c) => c !== code);
    const keys = this.map[id];
    keys[Math.min(slot, keys.length)] = code;
    this.map[id] = keys.slice(0, 2);
    this._save();
    return old && old !== id ? old : null;
  }

  clear(id, slot) { this.map[id].splice(slot, 1); this._save(); }
  resetAll() { this.map = this._defaults(); this._save(); }
}
