/**
 * gamepad.js — 手把與飛行搖桿的軸向處理（純函式）與預設配置
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 死區：中央 dz 以內為 0，其餘重新拉伸到 0~1，離開死區時不會跳動 */
export function deadzone(v, dz) { const a = Math.abs(v); return a <= dz ? 0 : Math.sign(v) * Math.min(1, (a - dz) / (1 - dz)); }
/** 圓形死區：兩軸一起判斷，斜推不會被吃掉 */
export function radialDeadzone(x, y, dz) { const r = Math.hypot(x, y); if (r <= dz) return [0, 0]; const k = Math.min(1, (r - dz) / (1 - dz)) / r; return [clamp(x * k, -1, 1), clamp(y * k, -1, 1)]; }
/** 中央細、外圈快的反應曲線 */
export const curve = (v, expo = 0.45) => v * (1 - expo + expo * v * v);

/** 標準配置手把（Xbox、PlayStation）的按鈕 → 動作；LT/RT 另作油門 */
export const PAD_BUTTONS = Object.freeze({ 0: 'afterburner', 1: 'airbrake', 2: 'gear', 3: 'flaps', 4: 'brake', 5: 'camera', 8: 'restart', 9: 'pause', 10: 'fine', 11: 'glance', 12: 'scramjet', 13: 'wing', 14: 'fcs', 15: 'mute' });
/** 飛行搖桿：板機為輪煞（靶機射擊時在空中為機砲），其餘依序 */
export const STICK_BUTTONS = Object.freeze({ 0: 'brake', 1: 'afterburner', 2: 'camera', 3: 'glance', 4: 'gear', 5: 'flaps', 6: 'airbrake', 7: 'fcs', 8: 'scramjet', 9: 'wing', 10: 'pause', 11: 'restart', 12: 'missile', 13: 'nextTarget' });

export const PAD_DEFAULTS = Object.freeze({ deadzone: 0.1, axes: { roll: 'auto', pitch: 'auto', yaw: 'auto', throttle: 'auto' }, invert: { roll: false, pitch: false, yaw: false, throttle: false } });

/** 軸編號：auto 時依裝置種類推定。飛行搖桿的扭轉軸與油門滑桿各家不同，常見為 5 與 6 */
export function axisIndex(pad, name, settings) {
  const v = settings.axes[name];
  if (v !== 'auto') return v === 'none' ? -1 : +v;
  if (pad.mapping === 'standard') return { roll: 0, pitch: 1, yaw: 2, throttle: -1 }[name];
  const n = pad.axes.length;
  return { roll: 0, pitch: 1, yaw: n > 5 ? 5 : n > 2 ? 2 : -1, throttle: n > 6 ? 6 : n > 3 ? 3 : -1 }[name];
}

/**
 * 讀取一支手把 → { roll, pitch, yaw, throttleRate, throttle }；桿往後拉為機首向上（+pitch）
 * memory 保存每支裝置的靜止值：非標準裝置的軸要動過才採用，避免滑桿停在一端造成滿舵或突然收油門。
 */
export function readPad(pad, settings, memory) {
  const at = (name) => { const i = axisIndex(pad, name, settings), v = i >= 0 && i < pad.axes.length ? pad.axes[i] : 0; return Number.isFinite(v) ? v * (settings.invert[name] ? -1 : 1) : 0; };
  const seen = (memory.axes ??= {}), std = pad.mapping === 'standard';
  const live = (name, v) => { const s = (seen[name] ??= { rest: v, moved: std && name !== 'throttle' }); if (!s.moved && Math.abs(v - s.rest) > 0.08) s.moved = true; return s.moved; };
  const raw = { roll: at('roll'), pitch: at('pitch'), yaw: at('yaw'), throttle: at('throttle') };
  for (const k of ['roll', 'pitch', 'yaw']) if (!live(k, raw[k]) && Math.abs(raw[k]) > 0.5) raw[k] = 0;
  const [roll, pitch] = radialDeadzone(raw.roll, raw.pitch, settings.deadzone), out = { roll: curve(roll), pitch: curve(pitch), yaw: curve(deadzone(raw.yaw, settings.deadzone + 0.02)), throttleRate: 0, throttle: null };
  if (std) { const b = pad.buttons, f = (i) => deadzone(b[i]?.value ?? 0, 0.06); out.throttleRate = f(7) - f(6); }
  if (axisIndex(pad, 'throttle', settings) >= 0 && live('throttle', raw.throttle)) out.throttle = clamp((1 - raw.throttle) / 2, 0, 1);     // 滑桿前推為 −1
  return out;
}
