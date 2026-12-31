/**
 * MissileFlight.js — 飛彈的導引與動能（純邏輯，不引用 Three.js 或 DOM）
 *
 * 導引：比例導引法（Proportional Navigation）。視線（飛彈→目標）的轉動角速度 Ω 不為零，表示照目前方向飛會錯過；
 *   轉彎加速度 a = N · Vc · (Ω × 視線方向)，Vc 為接近速度。Ω 被壓到零時，飛彈就在攔截航線上，自然飛向目標前方。
 * 動能：發動機只燃燒 burn 秒，之後無動力滑翔。
 *   阻力 = 寄生阻力（∝ 空氣密度 × 速度²）＋ 誘導阻力（∝ 轉彎加速度² ÷ 動壓），所以急轉彎會大量消耗速度；
 *   可用的轉彎加速度也隨速度下降。滑翔到低於 stall 就無法操縱，自毀。
 *
 * 所有數值都是為了好玩而設定的遊戲參數，不對應任何真實武器。座標：x 向東、y 向上、z 向南，公尺與秒。
 */
export const GRAVITY = 9.80665;
const STEP = 1 / 120;

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const len = (a) => Math.hypot(a.x, a.y, a.z);

/** 空氣密度（kg/m³）的指數近似，足夠遊戲使用 */
export const airDensity = (y) => 1.225 * Math.exp(-Math.max(0, y) / 8800);

/**
 * 比例導引的轉彎加速度（垂直於視線）
 * @param {{x,y,z,vx,vy,vz}} m 飛彈 @param {{x,y,z,vx,vy,vz}} t 目標 @param {number} gain 導引係數 N，一般為 3～5
 * @returns {{ x, y, z, closing:number, rate:number }} closing 接近速度（m/s）、rate 視線角速度（rad/s）
 */
export function proNav(m, t, gain) {
  const r = { x: t.x - m.x, y: t.y - m.y, z: t.z - m.z }, v = { x: t.vx - m.vx, y: t.vy - m.vy, z: t.vz - m.vz };
  const d2 = Math.max(dot(r, r), 1), d = Math.sqrt(d2), los = { x: r.x / d, y: r.y / d, z: r.z / d };
  const c = cross(r, v), omega = { x: c.x / d2, y: c.y / d2, z: c.z / d2 }, closing = -dot(v, los);
  // 目標比飛彈快或還在後方時接近速度可能為負：改用飛彈自身速度的一部分，仍會朝目標轉過去
  const k = gain * Math.max(closing, 0.3 * Math.hypot(m.vx, m.vy, m.vz)), a = cross(omega, los);
  return { x: a.x * k, y: a.y * k, z: a.z * k, closing, rate: len(omega) };
}

/** 目前速度與高度下可用的最大轉彎加速度（m/s²） */
export const maxTurn = (spec, speed, y) => Math.min(spec.maxG * GRAVITY, spec.lift * airDensity(y) * speed * speed);

/** 建立一枚飛彈；dir 為單位向量 */
export const makeMissile = (spec, at, dir, speed) => ({ x: at.x, y: at.y, z: at.z, vx: dir.x * speed, vy: dir.y * speed, vz: dir.z * speed, dir: { ...dir }, speed, age: 0, burning: spec.burn > 0, g: 0 });

function step(m, spec, target, h) {
  const v = Math.max(m.speed, 1), ux = m.vx / v, uy = m.vy / v, uz = m.vz / v, rho = airDensity(m.y);
  let ax = 0, ay = 0, az = 0;
  if (target) ({ x: ax, y: ay, z: az } = proNav(m, target, spec.gain));
  ay += GRAVITY;                                                         // 抵銷重力，避免彈道下垂
  const along = ax * ux + ay * uy + az * uz; ax -= along * ux; ay -= along * uy; az -= along * uz;    // 只能產生側向力
  const want = Math.hypot(ax, ay, az), limit = maxTurn(spec, v, m.y), k = want > limit ? limit / want : 1, turn = want * k;
  m.burning = m.age < spec.burn;
  const q = rho * v * v, push = (m.burning ? spec.thrust : 0) - spec.drag * q - (spec.induced * turn * turn) / Math.max(q, 1);
  m.vx += (ax * k + ux * push) * h; m.vy += (ay * k + uy * push - GRAVITY) * h; m.vz += (az * k + uz * push) * h;
  m.x += m.vx * h; m.y += m.vy * h; m.z += m.vz * h;
  m.speed = Math.hypot(m.vx, m.vy, m.vz); m.g = turn / GRAVITY; m.age += h;
}

/** 推進 dt 秒；內部細分成固定小步，結果不受幀率影響。target 在這段時間內以等速移動 */
export function stepMissile(m, spec, target, dt) {
  const n = Math.max(1, Math.ceil(dt / STEP - 1e-6)), h = dt / n, t = target && { x: target.x, y: target.y, z: target.z, vx: target.vx, vy: target.vy, vz: target.vz };
  for (let i = 0; i < n; i++) { step(m, spec, t, h); if (t) { t.x += t.vx * h; t.y += t.vy * h; t.z += t.vz * h; } }
  const v = m.speed || 1; m.dir = { x: m.vx / v, y: m.vy / v, z: m.vz / v };
}

/** 推進結束後速度太低，已無法操縱 */
export const stalled = (m, spec) => !m.burning && m.speed < spec.stall;

/** 目標是否仍在尋標器的視野內 */
export function inView(m, t, spec) {
  const r = { x: t.x - m.x, y: t.y - m.y, z: t.z - m.z };
  return dot(r, m.dir) > Math.cos(spec.gimbal) * len(r);
}
