import test from 'node:test';
import assert from 'node:assert/strict';
import { isTouchDevice, leverToThrust, thrustToLever } from '../src/input/TouchControls.js';
import { LoadGovernor, LOAD_LEVELS } from '../src/render/LoadGovernor.js';
import { FrameQueue } from '../src/render/FrameQueue.js';

test('觸控推桿：頂端才點後燃器，換算可逆', () => {
  for (const v of [0, 0.3, 0.75, 1]) {
    const r = leverToThrust(thrustToLever(v, false, true), true);
    assert.ok(Math.abs(r.throttle - v) < 1e-9); assert.equal(r.afterburner, false);
  }
  assert.deepEqual(leverToThrust(1, true), { throttle: 1, afterburner: true });
  assert.deepEqual(leverToThrust(1, false), { throttle: 1, afterburner: false });
  assert.equal(leverToThrust(thrustToLever(1, true, true), true).afterburner, true);
  assert.equal(leverToThrust(-1, true).throttle, 0);
});

test('觸控裝置判斷：滑鼠電腦不受影響，網址可強制指定', () => {
  const at = (search, points, coarse) => isTouchDevice({ search }, { maxTouchPoints: points }, () => ({ matches: coarse }));
  assert.equal(at('', 5, true), true);
  assert.equal(at('', 10, false), false);                      // 觸控筆電仍以滑鼠為主
  assert.equal(at('', 0, false), false);
  assert.equal(at('?touch=1', 0, false), true);
  assert.equal(at('?touch=0', 5, true), false);
});

test('手機自動畫質：短暫停頓不降級，太慢很快就降，太慢過的等級不再回去', () => {
  const g = new LoadGovernor(), run = (dt, s) => { for (let t = 0; t < s; t += dt) g.update(dt); };
  for (let i = 0; i < 20; i++) { run(1 / 60, 2); g.update(0.1); g.update(0.1); }
  assert.equal(g.level, 0);
  run(1 / 30, 60); assert.equal(g.level, 0);                   // 省電模式鎖 30 fps：試降沒變快，退回
  run(1 / 24, 6); assert.ok(g.level >= 1);
  const l = g.level; run(1 / 60, 60); assert.equal(g.level, l);
  run(1 / 10, 6); assert.ok(g.level >= 3);                     // 很慢：數秒內降到位
  run(1 / 10, 60); assert.equal(g.level, LOAD_LEVELS.length - 1);
  // 降級有效果：35 fps 時持續降到 45 fps 以上為止
  const h = new LoadGovernor(), cost = [1 / 35, 1 / 41, 1 / 50, 1 / 58, 1 / 60];
  for (let t = 0; t < 40; t += cost[h.level]) h.update(cost[h.level]);
  assert.equal(h.level, 2);
  assert.equal(new LoadGovernor(3).level, 3); assert.equal(new LoadGovernor('x').level, 0);
});

test('等待顯示卡的幀數：最多兩幀，卡住時不會永遠停住', () => {
  const done = new Set(), gl = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, fenceSync: () => ({}), flush() {}, deleteSync() {}, getSyncParameter: (s) => (done.has(s) ? 3 : 0) };
  const q = new FrameQueue(gl);
  assert.equal(q.busy(0), false); q.mark(0); assert.equal(q.busy(16), false); q.mark(16);
  assert.equal(q.busy(32), true);
  done.add(q.pending[0].sync); assert.equal(q.busy(48), false); q.mark(48); assert.equal(q.busy(64), true);
  assert.equal(q.busy(400), false);
});
