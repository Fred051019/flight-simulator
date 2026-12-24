/**
 * tilt.js — 手機姿態 → 俯仰與滾轉（純函式，不使用 DOM）
 *
 * 不直接使用 beta、gamma：橫握時這兩個角度會互相耦合，gamma 到 ±90° 還會跳號。
 * 改由它們算出「向上」的方向在手機座標中的位置，再依畫面方向轉成操控者看到的左右與上下，
 * iOS 與 Android 的結果相同，任何握持角度都連續。
 */
const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 世界「向上」在手機座標的單位向量；x 向右、y 向手機頂端、z 向螢幕外 */
export function upVector(beta, gamma) {
  const b = beta * RAD, g = gamma * RAD;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

/** 畫面轉角（度，screen.orientation.angle）；與重力方向相反時代表瀏覽器回報的方向顛倒，轉正 */
export function resolveAngle(angle, up) {
  const a = angle * RAD;
  return Math.sin(a) * up[0] + Math.cos(a) * up[1] < -0.35 ? (angle + 180) % 360 : angle;
}

/** 目前的傾斜角（度）。roll 右側向下為正；pitch 頂緣靠向操控者為正 */
export function attitude(up, angle) {
  const a = angle * RAD, c = Math.cos(a), s = Math.sin(a), right = c * up[0] - s * up[1], top = s * up[0] + c * up[1];
  return { roll: -Math.asin(clamp(right, -1, 1)) / RAD, pitch: -Math.atan2(up[2], top) / RAD, steady: Math.hypot(top, up[2]) > 0.3 };
}

const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** 死區之外重新由 0 起算，並以曲線讓中央較細膩 */
export function shape(deg, full, dead = 2.5, expo = 0.35) {
  const v = clamp((Math.abs(deg) - dead) / (full - dead), 0, 1);
  return Math.sign(deg) * (v * (1 - expo) + v ** 3 * expo);
}

/** 靈敏度：滿舵所需的傾斜角（度） */
export const TILT_LEVELS = Object.freeze({ low: { roll: 50, pitch: 36 }, mid: { roll: 36, pitch: 25 }, high: { roll: 24, pitch: 17 } });

export class TiltStick {
  constructor(level = 'mid') { this.level = level; this.neutral = null; this.reset(); }
  reset() { this.pitch = this.roll = 0; this.raw = null; this.at = 0; }
  /** 將目前握持角度設為中立 */
  calibrate() { if (this.raw) { this.neutral = { ...this.raw }; this.pitch = this.roll = 0; } return !!this.raw; }

  /** @param {number} now 毫秒；平滑時間約 45 ms，濾除手抖 */
  update(beta, gamma, screenAngle, now) {
    const up = upVector(beta, gamma), a = attitude(up, resolveAngle(screenAngle, up));
    if (!a.steady && this.raw) a.pitch = this.raw.pitch;                // 幾乎側立時俯仰無法判斷，維持前值
    this.raw = a;
    if (!this.neutral) this.calibrate();
    const full = TILT_LEVELS[this.level], k = 1 - Math.exp(-clamp(now - this.at, 0, 200) / 45);
    this.at = now;
    this.pitch += (shape(wrap(a.pitch - this.neutral.pitch), full.pitch) - this.pitch) * k;
    this.roll += (shape(wrap(a.roll - this.neutral.roll), full.roll) - this.roll) * k;
    return this;
  }
}
