/**
 * carrierDeck.js — 飛天航母「雲脊號」的物理表面與艦體碰撞（純計算，不引用 Three.js；物理、測試、外觀共用）
 *
 * 艦體座標（公尺）：x 右舷、y 上、z 艦尾，與世界軸平行；艦艏朝北。原點為上層降落甲板中央的表面。
 *   上層 y = 0   ：降落甲板
 *   下層 y = -44 ：貫通式機庫與三叉起飛甲板
 * 艦體定點懸停，逆風由 windAt() 提供；對飛機而言等同迎風航行。
 */
export const CARRIER = Object.freeze({ x: -14000, z: -4000, altitude: 3900, wind: 20 });
export const LAUNCH_Y = -44;
export const LANDING_OUTLINE = [[-34, -170], [34, -170], [56, -96], [56, 380], [50, 450], [-50, 450], [-56, 380], [-56, -96]];
export const LAUNCH_OUTLINE = [[-62, -118], [-62, -290], [-48, -405], [-21, -405], [-16, -380], [-13, -468], [-8, -482], [8, -482], [13, -468], [16, -380], [21, -405], [48, -405], [62, -290], [62, -118]];
export const LIFT = Object.freeze({ width: 28, length: 36, speed: 5.5, accel: 1.8, at: [[40, 20], [-40, 20], [40, 170], [-40, 170]] });
export const CATAPULTS = [{ x: -34, z0: -168, z1: -398 }, { x: 0, z0: -168, z1: -472 }, { x: 34, z0: -168, z1: -398 }];
export const WIRES = [366, 352, 338, 324];
export const RUNWAY = Object.freeze({ threshold: 440, end: -165, half: 22, glide: (3.5 * Math.PI) / 180, aim: 345 });
export const HANGAR = Object.freeze({ half: 60, z0: -120, z1: 300, clear: 27, gateHalf: 56, gateHeight: 24 });
const RINGS = [[164, -62, 43], [182, 98, 51], [160, 252, 40]];

/** 停機位；外觀與碰撞共用 */
export const DECK_SPOTS = [], HANGAR_SPOTS = [];
for (const z of [62, 80, 98, 116, 134, 212, 230, 248, 266, 284]) for (const s of [-1, 1]) DECK_SPOTS.push({ x: s * 42, y: 0, z, yaw: s * 0.9 });
for (let z = HANGAR.z0 + 38; z < HANGAR.z1 - 14; z += 17) for (const x of [-46, -24, 24, 46]) if (!LIFT.at.some(([X, Z]) => Math.sign(X) === Math.sign(x) && Math.abs(z - Z) < 40)) HANGAR_SPOTS.push({ x, y: LAUNCH_Y, z, yaw: (Math.sign(x) * Math.PI) / 2 });
export const PARKED = { deck: DECK_SPOTS.filter((_, i) => i % 7 !== 4), hangar: HANGAR_SPOTS.filter((_, i) => i % 6 !== 5) };

const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const table = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0])); return t.at(-1)[1]; };
export function inside(o, x, z) {
  let hit = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > z !== o[j][1] > z && x < ((o[j][0] - o[i][0]) * (z - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) hit = !hit;
  return hit;
}
/** 主艦體半寬隨高度的變化：龍骨 → 肩甲 → 甲板邊緣 */
const HULL = [[-106, 9], [-92, 40], [-66, 64], [-48, 70], [-35, 90], [-20, 95], [-4, 70], [-0.8, 57]];

export class CarrierDeck {
  constructor(place = CARRIER) {
    this.place = place;
    this.active = false;                         // 只在試飛場世界啟用
    this.up = 0;                                 // 腳下表面的上升速度（m/s），供起落架阻尼使用
    this.reset();
  }

  reset() {
    this.lifts = LIFT.at.map(([x, z], i) => ({ x, z, y: i === 3 ? LAUNCH_Y : 0, target: i === 3 ? LAUNCH_Y : 0, v: 0 }));
    this.gate = 0; this.gateTarget = 0;           // 0 關、1 開
  }

  moveLift(i, down) { this.lifts[i].target = down ? LAUNCH_Y : 0; }
  liftAt(x, z) { return this.lifts.findIndex((e) => Math.abs(x - e.x) <= LIFT.width / 2 && Math.abs(z - e.z) <= LIFT.length / 2); }

  update(dt) {
    for (const e of this.lifts) {
      const d = e.target - e.y;
      if (Math.abs(d) < 0.004) { e.y = e.target; e.v = 0; continue; }
      const max = Math.min(LIFT.speed, Math.sqrt(2 * LIFT.accel * Math.abs(d)) + 0.02);
      e.v = clamp(e.v + Math.sign(d) * LIFT.accel * dt, -max, max);
      const s = e.v * dt;
      if (Math.abs(s) >= Math.abs(d) && Math.sign(s) === Math.sign(d)) { e.y = e.target; e.v = 0; } else e.y += s;
    }
    this.gate = clamp(this.gate + Math.sign(this.gateTarget - this.gate) * Math.min(Math.abs(this.gateTarget - this.gate), dt / 8), 0, 1);
  }

  /** NED → 艦體座標 */
  local(north, east, altitude, out = {}) { out.x = east - this.place.x; out.y = altitude - this.place.altitude; out.z = -north - this.place.z; return out; }

  /** 物理引擎每次求力時查詢：腳下甲板的海拔；不在艦上時為 null。容許低於表面 1 公尺，處理單步穿透 */
  height(north, east, altitude) {
    this.up = 0;
    if (!this.active) return null;
    const x = east - this.place.x, z = -north - this.place.z, y = altitude - this.place.altitude, A = this.place.altitude;
    if (x < -62 || x > 62 || z < -482 || z > 450 || y < LAUNCH_Y - 1) return null;
    for (const e of this.lifts) if (Math.abs(x - e.x) <= LIFT.width / 2 && Math.abs(z - e.z) <= LIFT.length / 2) {
      if (y >= e.y - 1) { this.up = e.v; return A + e.y; }
      return A + LAUNCH_Y;
    }
    if (y >= -1 && inside(LANDING_OUTLINE, x, z)) return A;
    if (Math.abs(x) <= HANGAR.half && z >= HANGAR.z0 && z <= HANGAR.z1) return A + LAUNCH_Y;
    return inside(LAUNCH_OUTLINE, x, z) ? A + LAUNCH_Y : null;
  }

  /** 艦體座標的一點是否在實體之內；回傳部位名稱或 null */
  solid(x, y, z) {
    const s = Math.abs(x);
    if (s > 250 || z < -484 || z > 478 || y < -120 || y > 93) return null;
    // 停放的戰機
    for (const p of y > -1 ? PARKED.deck : y < -38 && s < 60 ? PARKED.hangar : []) if (y - p.y < 4 && y > p.y - 1 && (x - p.x) ** 2 + (z - p.z) ** 2 < 20) return '停放的戰機';
    if (y > -0.8) {
      if (y < 62) {
        const cx = table([[14, 82], [40, 74], [58, 60]], y), cz = table([[-12, -26], [14, -40], [40, -56], [58, -64]], y);
        if (Math.abs(s - cx) < 7.5 && Math.abs(z - cz) < 22) return '指揮拱橋';
      }
      if (s < 74) { const u = s / 74, c = 60 - 12 * u * u; if (y > c - 4 && y < c + 7 && Math.abs(z + 66 - 8 * u) < 24 - 9 * u) return '指揮拱橋'; }
      if (s < 14 && z > -49 && z < -34 && y > 48.5 && y < 57) return '指揮拱橋';
      if (x > 14 && x < 39 && z > -80 && z < -44 && y > 62) return '指揮塔';
    }
    if (y > -20 && y < 51 && z > 296) { const t = (y + 20) / 70; if (Math.abs(s - lerp(88, 126, t)) < 4 && z > lerp(298, 412, t) && z < lerp(420, 462, t)) return '尾翼'; }
    if (y < -58 && z > 296) { const t = (-58 - y) / 60; if (Math.abs(s - lerp(62, 104, t)) < 4 && z > lerp(298, 392, t) && z < lerp(410, 452, t)) return '尾翼'; }
    if (y > -49 && y < -30 && s > 84) for (const [X, Z, R] of RINGS) {
      if ((s - X) ** 2 + (z - Z) ** 2 < (R + 14) ** 2) return '升力環';
      if (s < X - R + 4 && Math.abs(z - Z) < R * 0.6 + 8) return '升力環';
    }
    if (y > -0.8) return null;
    // 升降井
    const lift = y > LAUNCH_Y - 0.7 ? this.liftAt(x, z) : -1;
    if (lift >= 0) { const e = this.lifts[lift]; return y < e.y - 0.8 && y > e.y - 1.2 ? '升降機' : null; }
    if (y > -5 && inside(LANDING_OUTLINE, x, z)) return '降落甲板';
    if (z >= HANGAR.z0 - 5 && z <= HANGAR.z0 && s < HANGAR.gateHalf && y > LAUNCH_Y - 0.7 && y < LAUNCH_Y + HANGAR.gateHeight) return this.gate > 0.97 ? null : '機庫閘門';
    if (s < HANGAR.half - 0.3 && z > HANGAR.z0 && z < HANGAR.z1 && y > LAUNCH_Y - 0.7) return y > LAUNCH_Y + HANGAR.clear ? '機庫桁架' : null;
    if (z > HANGAR.z0 - 5 && z < 464 && s < table(HULL, y) * (z > 300 ? lerp(1, 0.88, (z - 300) / 164) : 1)) return z > 440 ? '艦尾' : '艦體';
    if (z <= HANGAR.z0 - 5) {
      if (y > -16 && z > -181 && s < lerp(26, 60, (z + 181) / 62) && y > lerp(-5.5, -15.5, (z + 181) / 62)) return '艦艏遮簷';
      if (y < LAUNCH_Y - 0.8 && y > lerp(-49, -92, clamp((z + 476) / 296, 0, 1)) && (s < lerp(8, 28, clamp((z + 476) / 296, 0, 1)) || (y > -62 && inside(LAUNCH_OUTLINE, x, z)))) return '起飛甲板';
    }
    return null;
  }

  /** 到艦體中心的距離（m） */
  distance(north, east, altitude) { return Math.hypot(east - this.place.x, -north - this.place.z, altitude - this.place.altitude); }

  /** 甲板逆風（由北往南）：5 km 內為全額，11 km 外為零 */
  windAt(d) { const t = clamp((11000 - d) / 6000, 0, 1); return this.active ? this.place.wind * t * t * (3 - 2 * t) : 0; }
}
