/**
 * LoadGovernor.js — 依實際幀數選擇手機的繪製負擔（純邏輯）
 *
 * 用一段時間的中位數判斷，載入地形時的瞬間停頓不會讓畫質下降。
 * 連續兩段都太慢才降一級；長時間很順會升回去，但不再回到曾經太慢的等級。
 */
export const LOAD_LEVELS = Object.freeze([
  { resolution: 1, lite: false },
  { resolution: 0.85, lite: false },
  { resolution: 0.85, lite: true },             // lite：沒有樹木、較粗的體積雲
  { resolution: 0.72, lite: true },
  { resolution: 0.6, lite: true },
]);

const WINDOW = 4, SLOW = 1 / 26, FAST = 1 / 50, SETTLE = 6;

export class LoadGovernor {
  constructor() { this.level = 0; this.best = 0; this.fps = 0; this.restart(); }

  /** 暫停、切換機場之後重新計時 */
  restart() { this.times = []; this.elapsed = 0; this.settle = SETTLE; this.slow = this.fast = 0; }

  /** @param {number} dt 秒 @returns {boolean} 等級是否改變 */
  update(dt) {
    if (this.settle > 0) { this.settle -= dt; return false; }
    this.times.push(dt); this.elapsed += dt;
    if (this.elapsed < WINDOW) return false;
    const mid = this.times.sort((a, b) => a - b)[this.times.length >> 1];
    this.times = []; this.elapsed = 0; this.fps = Math.round(1 / mid);
    this.slow = mid > SLOW ? this.slow + 1 : 0;
    this.fast = mid < FAST ? this.fast + 1 : 0;
    if (this.slow >= 2 && this.level < LOAD_LEVELS.length - 1) { this.level++; this.best = this.level; this.slow = 0; return true; }
    if (this.fast >= 3 && this.level > this.best) { this.level--; this.fast = 0; return true; }
    return false;
  }
}
