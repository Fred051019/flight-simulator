/**
 * LoadGovernor.js — 依實際幀數選擇手機的繪製負擔（純邏輯）
 *
 * 用一小段時間的中位數判斷，載入地形時的瞬間停頓不會讓畫質下降。
 * 很慢時立即連降兩級，稍慢時確認兩次才降一級；長時間很順會升回去，但不再回到曾經太慢的等級。
 */
export const LOAD_LEVELS = Object.freeze([
  { resolution: 1, lite: false },
  { resolution: 0.85, lite: false },
  { resolution: 0.85, lite: true },             // lite：沒有樹木與光暈、較粗的體積雲
  { resolution: 0.72, lite: true },
  { resolution: 0.6, lite: true },
]);

const WINDOW = 1.5, SLOW = 1 / 28, VERY_SLOW = 1 / 18, FAST = 1 / 50, SETTLE = 2;

export class LoadGovernor {
  /** @param {number} [level] 上次記住的等級 */
  constructor(level = 0) { this.level = this.best = Math.min(Math.max(level | 0, 0), LOAD_LEVELS.length - 1); this.fps = 0; this.restart(); }

  /** 暫停、切換機場之後重新計時 */
  restart() { this.times = []; this.elapsed = 0; this.settle = SETTLE; this.slow = this.fast = 0; }

  /** @param {number} dt 秒 @returns {boolean} 等級是否改變 */
  update(dt) {
    if (this.settle > 0) { this.settle -= dt; return false; }
    this.times.push(dt); this.elapsed += dt;
    if (this.elapsed < WINDOW) return false;
    const mid = this.times.sort((a, b) => a - b)[this.times.length >> 1], last = LOAD_LEVELS.length - 1;
    this.times = []; this.elapsed = 0; this.fps = Math.round(1 / mid);
    this.slow = mid > SLOW ? this.slow + 1 : 0;
    this.fast = mid < FAST ? this.fast + 1 : 0;
    if (this.level < last && (mid > VERY_SLOW || this.slow >= 2)) {
      this.level = this.best = Math.min(last, this.level + (mid > VERY_SLOW ? 2 : 1));
      this.slow = 0; this.settle = 0.6;
      return true;
    }
    if (this.fast >= 8 && this.level > this.best) { this.level--; this.fast = 0; return true; }
    return false;
  }
}
