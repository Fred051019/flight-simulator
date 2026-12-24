/**
 * FrameQueue.js — 限制排在顯示卡前面、還沒畫完的幀數
 *
 * 手機跟不上時，瀏覽器會讓好幾幀排隊，手指轉動視角後要等前面的都畫完才看得到。
 * 這裡最多允許兩幀在途，超過就略過這次更新，下一次直接畫最新的狀態。
 */
const LIMIT = 2, TIMEOUT = 250;

export class FrameQueue {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) { this.gl = gl; this.pending = []; }

  /** 已送出的幀太多時為 true；超過 TIMEOUT 毫秒視為遺失（例如切到背景） */
  busy(now) {
    const { gl, pending } = this;
    while (pending.length && (gl.getSyncParameter(pending[0].sync, gl.SYNC_STATUS) === gl.SIGNALED || now - pending[0].at > TIMEOUT)) gl.deleteSync(pending.shift().sync);
    return pending.length >= LIMIT;
  }

  /** 一幀的繪圖指令都送出之後呼叫 */
  mark(now) {
    const { gl } = this, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (sync) this.pending.push({ sync, at: now });
  }
}
