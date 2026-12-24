/**
 * geodesy.js — 球面地球幾何與「航線座標系」（純數學，主執行緒、Worker、Node 測試共用）
 *
 * 物理引擎在平面 NED 座標中飛行。航線座標系把地球沿大圓航線攤平：
 *   沿航線的里程與橫向偏移都是真實球面距離，因此從起飛到降落只用一個座標系，飛行中不需切換。
 *   離航線 300 km 時沿線尺度誤差約 0.1%，1,000 km 時約 1.2%。
 * 世界座標與 Three.js 相同：x、-z；起飛機場處 x 為正東、-z 為真北。
 */
export const EARTH_R = 6371008.8;
export const NM = 1852;
const RAD = Math.PI / 180;

export const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
export const wrap360 = (a) => ((a % 360) + 360) % 360;

/** 大圓距離（m） */
export function distance(a, b) {
  const p = a.lat * RAD, q = b.lat * RAD, s = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** a 望向 b 的真方位（度） */
export function bearing(a, b) {
  const p = a.lat * RAD, q = b.lat * RAD, d = (b.lon - a.lon) * RAD;
  return wrap360(Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / RAD);
}

/** 由 a 沿真方位 brg 前進 d 公尺 */
export function destination(a, brg, d) {
  const p = a.lat * RAD, t = brg * RAD, c = d / EARTH_R, s = Math.sin(p) * Math.cos(c) + Math.cos(p) * Math.sin(c) * Math.cos(t);
  return { lat: Math.asin(s) / RAD, lon: wrap180(a.lon + Math.atan2(Math.sin(t) * Math.sin(c) * Math.cos(p), Math.cos(c) - Math.sin(p) * s) / RAD) };
}

const unit = (lat, lon) => { const c = Math.cos(lat * RAD); return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)]; };

export class RouteFrame {
  /** @param {{lat:number,lon:number}} anchor 原點 @param {number} brg 航線在原點的真方位（度） */
  constructor(anchor, brg) {
    this.lat = anchor.lat; this.lon = anchor.lon; this.bearing = brg;
    const a = unit(anchor.lat, anchor.lon), sl = Math.sin(anchor.lon * RAD), cl = Math.cos(anchor.lon * RAD), sp = Math.sin(anchor.lat * RAD), cp = Math.cos(anchor.lat * RAD);
    const E = [-sl, cl, 0], N = [-sp * cl, -sp * sl, cp], s = (this.sb = Math.sin(brg * RAD)), c = (this.cb = Math.cos(brg * RAD));
    this.a = a;
    this.t = N.map((n, i) => n * c + E[i] * s);        // 沿航線
    this.r = E.map((e, i) => e * c - N[i] * s);        // 航線右側
  }

  /** 傳給 Worker 的最小資料 */
  get spec() { return { lat: this.lat, lon: this.lon, bearing: this.bearing }; }
  static from(s) { return new RouteFrame(s, s.bearing); }

  /** 世界座標 → 經緯度；結果寫入 out 以避免配置記憶體 */
  toGeo(x, z, out = {}) {
    const l = (x * this.sb - z * this.cb) / EARTH_R, d = (x * this.cb + z * this.sb) / EARTH_R;
    const cd = Math.cos(d), A = cd * Math.cos(l), T = cd * Math.sin(l), Q = Math.sin(d), { a, t, r } = this;
    const px = A * a[0] + T * t[0] + Q * r[0], py = A * a[1] + T * t[1] + Q * r[1], pz = A * a[2] + T * t[2] + Q * r[2];
    out.lat = Math.asin(pz > 1 ? 1 : pz < -1 ? -1 : pz) / RAD;
    out.lon = Math.atan2(py, px) / RAD;
    return out;
  }

  toWorld(lat, lon) {
    const p = unit(lat, lon), { a, t, r } = this, dot = (u) => p[0] * u[0] + p[1] * u[1] + p[2] * u[2];
    const s = Math.atan2(dot(t), dot(a)) * EARTH_R, d = Math.asin(Math.max(-1, Math.min(1, dot(r)))) * EARTH_R;
    return { x: s * this.sb + d * this.cb, z: -(s * this.cb - d * this.sb) };
  }

  /** 子午線收斂角：真航向 = 世界座標航向 + 此角（度） */
  convergence(x, z) {
    const l = (x * this.sb - z * this.cb) / EARTH_R, g = this.toGeo(x, z, (this._g ??= {})), { a, t } = this, c = Math.cos(l), s = Math.sin(l);
    const T = [c * t[0] - s * a[0], c * t[1] - s * a[1], c * t[2] - s * a[2]];
    const sl = Math.sin(g.lon * RAD), cl = Math.cos(g.lon * RAD), sp = Math.sin(g.lat * RAD), cp = Math.cos(g.lat * RAD);
    const e = -sl * T[0] + cl * T[1], n = -sp * cl * T[0] - sp * sl * T[1] + cp * T[2];
    return wrap180(Math.atan2(e, n) / RAD - this.bearing);
  }
}
