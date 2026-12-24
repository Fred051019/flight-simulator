import test from 'node:test';
import assert from 'node:assert/strict';
import { isTouchDevice, leverToThrust, thrustToLever } from '../src/input/TouchControls.js';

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
