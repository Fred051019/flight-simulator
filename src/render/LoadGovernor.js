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

const WINDOW = 1.5, SLOW = 1 / 28, VERY_SLOW = 1 / 18, SMOOTH = 1 / 45, FAST = 1 / 54, SETTLE = 2;
const COMFORT = 3;                              // 只為了更順而降級時，最多降到這一級

export class LoadGovernor {
  /** @param {number} [level] 上次記住的等級 */
  constructor(level = 0) { this.level = this.best = Math.min(Math.max(level | 0, 0), LOAD_LEVELS.length - 1); this.fps = 0; this.restart(); this.reset(); }

  /** 暫停、切換機場之後重新計時 */
  restart() { this.times = []; this.elapsed = 0; this.settle = SETTLE; this.slow = this.fast = 0; }
  /** 玩家重選畫質後重新判斷 */
  reset() { this.capped = false; this.probe = null; }

  _to(level) { this.level = this.best = level; this.slow = 0; this.settle = 0.6; return true; }

  /** @param {number} dt 秒 @returns {boolean} 等級是否改變 */
  update(dt) {
    if (this.settle > 0) { this.settle -= dt; return false; }
    this.times.push(dt); this.elapsed += dt;
    if (this.elapsed < WINDOW) return false;
    const mid = this.times.sort((a, b) => a - b)[this.times.length >> 1], last = LOAD_LEVELS.length - 1, { level } = this;
    this.times = []; this.elapsed = 0; this.fps = Math.round(1 / mid);
    this.slow = mid > SMOOTH ? this.slow + 1 : 0;
    this.fast = mid < FAST ? this.fast + 1 : 0;
    // 試降之後沒有變快：瓶頸不在畫質（多半是系統鎖幀），退回原本的等級
    const { probe } = this; this.probe = null;
    if (probe && mid > probe.mid * 0.92 && mid <= SLOW) { this.capped = true; return this._to(probe.level); }
    if (level < last && mid > VERY_SLOW) return this._to(Math.min(last, level + 2));
    if (level < last && mid > SLOW && this.slow >= 2) return this._to(level + 1);
    if (level < COMFORT && mid > SMOOTH && mid <= SLOW && this.slow >= 2 && !this.capped) { this.probe = { mid, level }; return this._to(level + 1); }
    if (this.fast >= 8 && level > this.best) { this.level--; this.fast = 0; return true; }
    return false;
  }
}
