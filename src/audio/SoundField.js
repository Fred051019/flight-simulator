/**
 * SoundField.js — 音速傳播延遲（純邏輯）
 *
 * 聲音以每秒 340 公尺向外擴散，波前追上攝影機時才播放：3,400 公尺外的爆炸約 10 秒後聽到。
 * 每幀以攝影機目前的位置判斷，所以飛離爆炸點會更晚聽到，超音速遠離時則聽不到。暫停時 dt 為 0，聲音也跟著停住。
 */
export const SOUND_SPEED = 340;
const FORGET = 45;                                 // 超過這個秒數仍沒追上就捨棄

export class SoundField {
  constructor() { this.waves = []; }
  reset() { this.waves = []; }

  /** @param {{x,y,z}} at 絕對座標 @param {object} data 到達時原樣回傳 @param {number} delay 聲音產生前的延遲（秒） */
  add(at, data, delay = 0) { this.waves.push({ x: at.x, y: at.y, z: at.z, data, t: -delay }); }

  /** @returns {{ data:object, distance:number }[]} 這一幀傳到攝影機的聲音 */
  update(dt, eye) {
    const due = [];
    this.waves = this.waves.filter((w) => {
      w.t += dt;
      const distance = Math.hypot(w.x - eye.x, w.y - eye.y, w.z - eye.z);
      if (w.t >= 0 && w.t * SOUND_SPEED >= distance) { due.push({ data: w.data, distance }); return false; }
      return w.t < FORGET;
    });
    return due;
  }
}
