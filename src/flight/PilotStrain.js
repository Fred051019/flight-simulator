/**
 * PilotStrain.js — 高 G 對飛行員視覺的影響與機身震動（純邏輯）
 *
 * 持續高 G 使眼部供血不足：先由邊緣變暗，再縮成隧道視野，最後全黑（黑視）；鬆桿後約兩秒恢復。
 * 短暫的高 G 有約一秒的緩衝。只影響畫面，不影響操縱。數值為遊戲參數。
 */
export const STRAIN = Object.freeze({ onset: 5, full: 9.5, rise: 1.6, recover: 0.9, delay: 0.8 });
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export class PilotStrain {
  constructor() { this.reset(); }
  reset() { this.dark = 0; this.load = 0; }

  /** @param {number} nz 垂直負載（G） */
  update(dt, nz) {
    const over = clamp01((nz - STRAIN.onset) / (STRAIN.full - STRAIN.onset));
    this.load = over > 0 ? Math.min(STRAIN.delay, this.load + dt) : Math.max(0, this.load - dt * 2);
    const want = this.load >= STRAIN.delay - 1e-9 ? over : Math.min(this.dark, over);
    this.dark += (want - this.dark) * (1 - Math.exp(-dt / (want > this.dark ? STRAIN.rise : STRAIN.recover)));
    if (this.dark < 0.002) this.dark = 0;
    return this.dark;
  }
}

/** 機身震動強度 0～1：約 4.5 G 開始，9 G 最強；停在地面時沒有 */
export const gShake = (nz, onGround = false) => (onGround ? 0 : clamp01((nz - 4.5) / 4.5) ** 1.3);

/** 黑視遮罩的 CSS 漸層；dark 為 0～1 */
export function blackoutGradient(dark) {
  const inner = Math.round(62 * (1 - dark) ** 0.9), outer = Math.round(inner + 48 - 20 * dark), edge = Math.min(1, dark * 1.7), core = clamp01((dark - 0.72) / 0.28) * 0.92;
  return `radial-gradient(ellipse at center, rgba(0,0,0,${core.toFixed(3)}) ${inner}%, rgba(0,0,0,${(core + (edge - core) * 0.6).toFixed(3)}) ${Math.round((inner + outer) / 2)}%, rgba(0,0,0,${Math.max(edge, core).toFixed(3)}) ${outer}%)`;
}
