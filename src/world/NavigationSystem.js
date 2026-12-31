/**
 * NavigationSystem.js — 大圓航線導航、ILS 偏差、時間倍速條件與跳轉進場點（不引用 Three.js）
 *
 * 物理引擎只認得航線座標系的平面位置；這裡把它換算成經緯度、真航向與磁航向，
 * 並把 telemetry.heading 改寫為儀表顯示的磁航向（原始的世界座標航向保留在 telemetry.worldHeading）。
 */
import { NM, RouteFrame, bearing, distance, wrap180, wrap360 } from './geodesy.js';
import { declination } from './geomagnetism.js';
import { refuelOf } from '../config/RefuelConfigs.js';
import { fromField, toField } from './geoTerrain.js';

const FT = 0.3048, KT = 0.514444, RAD = Math.PI / 180;
export const GLIDE = 3 * RAD;                        // 下滑角
export const AIM = 400;                              // 瞄準點距跑道頭（m），與 PAPI 相同
const AIM_Z = 100 - AIM;                             // 機場局部座標：跑道頭在 z = 100
export const SKIP = Object.freeze({ distance: 35 * NM, altitude: 10000 * FT, minimum: 10000 * FT });
export const CRUISE_ALTITUDE = 35000 * FT;
/** 時間倍速的條件：高於 warpFloor、離目的地 warpEnd 以外 */
const WARP_FLOOR = 10000 * FT, WARP_END = 60 * NM;

/** 物理引擎目前在世界座標的航向（度），不受 telemetry.heading 改寫影響 */
export function rawHeading(sim) {
  const [w, x, y, z] = sim.x.subarray(6, 10);
  return wrap360(Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) / RAD);
}

/** 把模擬狀態搬到新的航線座標系：平移並繞垂直軸旋轉 turn 度，姿態、速度、系統狀態都保留 */
export function relocate(sim, north, east, turn) {
  const a = turn * RAD, c = Math.cos(a), s = Math.sin(a), hc = Math.cos(a / 2), hs = Math.sin(a / 2);
  for (const x of [sim.x, sim.prev]) {
    x[0] = north; x[1] = east;
    [x[3], x[4]] = [x[3] * c - x[4] * s, x[3] * s + x[4] * c];
    const [w, i, j, k] = x.subarray(6, 10);
    x[6] = hc * w - hs * k; x[7] = hc * i - hs * j; x[8] = hc * j + hs * i; x[9] = hc * k + hs * w;
  }
}

/** 機場周邊的風：近地為播報風，1,500 m 以上漸弱，4,000 m 以上歸零；回傳風的去向向量（世界座標 NED） */
export function windAt(airport, convergence, height, out) {
  const k = Math.min(1, Math.max(0, (4000 - height) / 2500)), to = (airport.wind.direction - convergence + 180) * RAD, v = airport.wind.speed * KT * k;
  out[0] = Math.cos(to) * v; out[1] = Math.sin(to) * v; out[2] = 0;
  return out;
}

export class NavigationSystem {
  constructor() { this.active = false; this.warp = 1; this.state = {}; this._geo = {}; }

  /** @param {object} region GeoData.region() 的結果；null 為試飛場，停用導航 */
  setRoute(dep, arr, region) {
    this.active = !!region; this.warp = 1;
    this.dep = dep ?? null; this.arr = arr ?? null; this.region = region ?? null;
    if (!region) { this.state = {}; return; }
    this.frame = RouteFrame.from(region.frame);
    this.fields = region.fields;
    this.field = region.fields.at(-1);                 // 目的機場
    this.local = dep.id === arr.id;
    this.total = distance(dep.runway.from, arr.runway.from) / NM;
    this.runwayCourse = Math.atan2(this.field.sin, this.field.cos) / RAD;   // 降落跑道在世界座標的航向
    this.landed = false; this.away = false;
  }

  /** 每次物理推進後呼叫。cruiseSpeed（m/s）用於尚未達巡航速度時估計抵達時間 */
  update(sim, cruiseSpeed = 240) {
    const t = sim.telemetry, raw = (t.worldHeading = rawHeading(sim));
    if (!this.active) { t.heading = raw; return this.state; }
    const s = this.state, x = sim.x[1], z = -sim.x[0], g = this.frame.toGeo(x, z, this._geo);
    s.lat = g.lat; s.lon = g.lon; s.x = x; s.z = z;
    s.convergence = this.frame.convergence(x, z);
    s.variation = Math.abs(g.lat) > 73 ? 0 : declination(g.lat, g.lon);       // 高緯度磁羅經不可靠，改顯示真航向
    s.trueHeading = wrap360(raw + s.convergence);
    t.heading = s.heading = wrap360(s.trueHeading - s.variation);
    const end = this.arr.runway.from, d = distance(g, end);
    s.distance = d / NM;
    s.trueBearing = d > 200 ? bearing(g, end) : this.arr.runway.heading;
    s.bearing = wrap360(s.trueBearing - s.variation);
    const speed = t.onGround || t.agl < 3000 || t.verticalSpeed > 8 ? Math.max(cruiseSpeed, t.groundSpeed) : Math.max(t.groundSpeed, 60);
    s.eta = d / speed;

    // 相對降落跑道：right 為偏右、out 為距瞄準點（m，正值為跑道外側）
    const f = this.field, p = toField(f, { x, z });
    s.right = p.x; s.out = p.z - AIM_Z; s.height = t.altitude - f.elevation;
    s.glide = f.elevation + Math.max(0, s.out) * Math.tan(GLIDE);
    s.above = t.altitude - s.glide;
    s.inbound = s.out > 0 && s.out < 32 * NM && Math.abs(p.x) < Math.max(900, s.out * 0.45) && Math.abs(wrap180(raw - this.runwayCourse)) < 100;
    s.nearest = this.fields.length > 1 && Math.hypot(x - this.fields[0].x, z - this.fields[0].z) < Math.hypot(x - f.x, z - f.z) ? 0 : this.fields.length - 1;
    const airport = s.nearest ? this.arr : this.dep;
    windAt(s.nearest === 0 && !this.local ? this.dep : airport, s.convergence, t.altitude - airport.elevation, sim.wind);

    if (t.agl > 300) this.away = true;                 // 本場飛行也要先離地，才算降落
    s.onField = Math.abs(p.x) < 1500 && p.z < 700 && p.z > 100 - f.length - 700;
    this.landed = this.away && t.onGround && s.onField;
    if (this.warp > 1 && this.warpBlock(t)) this.warp = 1;
    return s;
  }

  /** 不能加速時間的原因；可以時回傳空字串 */
  warpBlock(t) {
    if (!this.active) return '時間倍速只用於真實航線';
    if (t.onGround || t.altitude < WARP_FLOOR) return '爬升到 10,000 英尺以上才能加速時間';
    if (this.state.distance * NM < WARP_END) return '距目的地 60 NM 內維持 1x';
    if (Math.abs(t.roll) > 40 || Math.abs(t.pitch) > 25 || t.warnings.stall || t.warnings.overspeed || Math.abs(t.nz - 1) > 0.9) return '姿態變化太大，請先平飛';
    if (t.agl < 1200) return '離地太近';
    return '';
  }

  /** 不能跳轉的原因；可以時回傳空字串 */
  skipBlock(t) {
    if (!this.active) return '跳轉進場只用於真實航線';
    if (t.onGround || t.altitude < SKIP.minimum) return '爬升到 10,000 英尺以上才能跳轉';
    if (!this.local && this.state.distance * NM < SKIP.distance * 1.15) return '已經在進場範圍內';
    return '';
  }

  /** 進場走廊上的起始狀態：距目的跑道 35 NM、10,000 ft，對準跑道 */
  approachInit(config) {
    const f = this.field, p = fromField(f, 0, 100 + SKIP.distance), m = config.mass;
    return {
      north: -p.z, east: p.x, heading: this.runwayCourse, altitude: SKIP.altitude, speed: config.id === 'darkstar' ? 190 : 150,
      fuel: Math.min(m.defaultFuel, m.maxFuel * (config.category === 'airliner' ? 0.14 : 0.45)),      // 飛完航程後的剩餘油量
    };
  }
}

/** 客機依航程加油（含備用油），受最大起飛重量限制；戰機維持原設定，航程較長時加滿，途中再空中加油 */
export function tripFuel(config, nm, cargo = 0) {
  const m = config.mass;
  if (config.category !== 'airliner') return (refuelOf(config)?.burn ?? 0) * nm > m.defaultFuel * 0.75 ? m.maxFuel : m.defaultFuel;
  return Math.min(m.maxFuel, m.maxTakeoff - m.empty - m.payload - cargo, m.maxFuel * 0.13 + nm * burnOf(config));
}
/** 公斤／海浬（巡航平均，含起飛爬升的攤提） */
const burnOf = (config) => config.fuelPerNm ?? (config.id.startsWith('a350') ? 13.2 : 10.8);
/** 受起飛重量限制後，可加的油是否仍夠飛完全程 */
export const canReach = (config, nm, cargo = 0) => config.category !== 'airliner' || tripFuel(config, nm, cargo) >= nm * burnOf(config) * 1.03;
