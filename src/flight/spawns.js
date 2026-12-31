/**
 * spawns.js — 出生點與機型適配（純函式）
 *
 * 出生點以「想要的高度與速度」描述；fit() 依機型的升限、結構速限與失速速度修正，
 * 並回傳說明文字，讓玩家知道為什麼和按鈕上寫的不同。
 * 位置以「錨點」的局部座標表示（前方、右方）；試飛場的錨點就是世界原點，真實航線見 anchorOf()。
 */
import { sampleAtmosphere } from '../physics/FlightPhysicsEngine.js';
import { tripFuel } from '../world/NavigationSystem.js';
import { refuelSpeed } from '../config/RefuelConfigs.js';
import { RUN_IN, RUN_IN_HEIGHT } from '../world/dropZones.js';
import { CARRIER, CATAPULTS, LAUNCH_Y, RUNWAY } from '../carrier/carrierDeck.js';
import { canOperate } from '../carrier/CarrierOps.js';

const KT = 0.514444, FT = 0.3048, G = 9.80665;
const airliner = (c) => c.category === 'airliner';
const cruiseOf = (c) => c.speeds?.cruiseMach ?? 0.85;
const num = (v) => Math.round(v).toLocaleString('en');

/** 高空衝刺的目標馬赫數（能以最大推力維持） */
const DASH = { darkstar: 3.6, 'fa-37': 2.6, 'f-15ex': 2.1, 'f-22': 1.8, 'f-16c': 1.6, 'fa-18e': 1.35, 'f-35a': 1.4, rafale: 1.5, typhoon: 1.8, 'gripen-e': 1.6 };

/** 雲脊號附近的位置：behind 為著陸點後方距離，up 為甲板上方高度 */
const nearShip = (behind, up, right = 0) => ({ north: -(CARRIER.z + RUNWAY.aim + behind), east: CARRIER.x + right, altitude: CARRIER.altitude + up, heading: 0, wind: [-CARRIER.wind, 0, 0] });
/** 不適合起降的機型：從母艦右側通過 */
const flyBy = (c) => ({ ...nearShip(5000, 260, 900), speed: c.speeds ? c.speeds.approach * 1.7 : 170 });
const TOO_BIG = '這架飛機太大或進場太快，不適合在雲脊號起降，已改為從旁通過；請換戰機';

export const SPAWNS = Object.freeze({
  runway: { quick: 1, name: '機場跑道頭起飛', short: '跑道', make: () => ({ onGround: true, flaps: 0.5 }) },
  cruise: { quick: 2, name: '30,000 英尺高空巡航', short: '高空巡航', make: (c) => ({ altitude: 30000 * FT, mach: airliner(c) ? cruiseOf(c) : 0.9 }) },
  canyon: { quick: 3, name: '峽谷低空入口', short: '峽谷', hint: '超低空 80 m、550 節高速切入', make: () => ({ north: 6900, agl: 80, speed: 550 * KT }) },
  strato: { quick: 4, name: '80,000 英尺平流層衝壓衝刺', short: '平流層', make: (c) => ({ altitude: 80000 * FT, mach: DASH[c.id] ?? c.speeds?.dash?.mach ?? cruiseOf(c), input: { throttle: 1, afterburner: !!c.propulsion.thrustWet, scramjet: !!c.propulsion.scramjet } }) },
  landing: { quick: 9, name: '雲脊號降落', short: '母艦降落', training: true, ship: true, hint: '沿光框下降，觸地後會自動勾住攔截索',
    make: (c) => (canOperate(c) ? { ...nearShip(4200, 4200 * Math.tan(RUNWAY.glide) + 4), speed: 80 * 1.22, flaps: 1, gearDown: true } : flyBy(c)) },
  carrier: { quick: '0', name: '雲脊號起飛', short: '母艦起飛', training: true, ship: true, hint: '推滿油門，按 / 彈射',
    make: (c) => (canOperate(c) ? { north: -(CARRIER.z + CATAPULTS[1].z0), east: CARRIER.x + CATAPULTS[1].x, altitude: CARRIER.altitude + LAUNCH_Y + 2, onGround: true, flaps: 0.5, wind: [-CARRIER.wind, 0, 0] } : flyBy(c)) },
  air: { name: '空中 3,000 m', make: (c) => ({ altitude: 3000, mach: airliner(c) ? 0.5 : 0.7 }) },
  tanker: { name: '空中加油', hint: '加油機在前上方，慢慢往前靠近', make: (c) => ({ altitude: 25000 * FT, speed: refuelSpeed(c) * Math.sqrt(1.225 / sampleAtmosphere(25000 * FT).density), fuel: c.mass.maxFuel * 0.35 }) },
  alps: { name: '雪山', training: true, make: (c) => ({ north: 12000, east: 15000, altitude: 3600, heading: 90, speed: airliner(c) ? 190 : 230 }) },
  coast: { name: '群島海面', training: true, make: (c) => ({ north: -4000, east: -27000, altitude: 120, heading: 300, speed: airliner(c) ? 130 : 220 }) },
  river: { name: '大河曲流', training: true, make: (c) => ({ north: -15800, east: 6000, altitude: 150, heading: 270, speed: airliner(c) ? 120 : 200 }) },
  lake: { name: '高山湖泊', training: true, make: (c) => ({ north: 5200, east: 27500, altitude: 1180, heading: 8, speed: airliner(c) ? 130 : 190 }) },
  // 下滑道 3°，對準距跑道頭 400 m 的瞄準點
  approach: { name: '進場降落', make: (c) => ({ north: -9000, altitude: 9300 * Math.tan((3 * Math.PI) / 180), speed: c.id === 'darkstar' ? 125 : c.speeds ? c.speeds.approach * 1.04 : airliner(c) ? 78 : 80, flaps: 1, gearDown: true }) },
});

/**
 * 讓初始狀態落在機型的飛行包絡內
 * @returns {{ init:object, notes:string[] }}
 */
export function fit(config, init, notes = [], cargo = 0) {
  if (init.onGround) return { init, notes };
  const L = config.limits, out = { ...init };
  const dash = config.speeds?.dash;
  if (dash && out.altitude > dash.altitude * 1.4) {
    out.altitude = dash.altitude;
    notes.push(`這架飛機在約 ${num(Math.round(dash.altitude / FT / 100) * 100)} 英尺衝刺最快，已改從這個高度開始`);
  } else if (out.altitude > L.ceiling * 0.985) {
    out.altitude = L.ceiling * 0.97;
    notes.push(`這架飛機的升限約 ${num(Math.round(L.ceiling / FT / 100) * 100)} 英尺，已改從 ${num(Math.round(out.altitude / FT / 100) * 100)} 英尺開始`);
  }
  const air = sampleAtmosphere(out.altitude), a = air.speedOfSound, want = out.speed ?? out.mach * a;
  const fast = Math.min(L.maxMach * 0.95 * a, Math.sqrt((2 * L.maxQ * 0.88) / air.density));
  const g = config.geometry, clUse = config.aero.clAlpha * config.aero.alphaStall * (init.flaps ? 0.62 : 0.5) + (init.flaps ? config.devices.flaps.dCl * init.flaps * 0.6 : 0);
  const weight = (config.mass.empty + (init.fuel ?? config.mass.defaultFuel) + config.mass.payload + cargo) * G, slow = Math.sqrt((2 * weight) / (air.density * g.wingArea * clUse));
  const V = Math.min(Math.max(want, slow), Math.max(fast, slow));
  const kt = (v) => num(Math.round(v * Math.sqrt(air.density / 1.225) / KT / 5) * 5);
  if (V < want * 0.98) notes.push(`為避免超過結構速限，速度改為 ${kt(V)} 節`);
  else if (V > want * 1.02) notes.push(`為避免失速，速度改為 ${kt(V)} 節`);
  out.speed = V; delete out.mach;
  return { init: out, notes };
}

/**
 * 真實航線上各出生點的錨點：起飛跑道頭、目的跑道頭、峽谷入口或航線途中
 * @param {import('../world/NavigationSystem.js').NavigationSystem} nav
 */
export function anchorOf(id, nav) {
  if (!nav?.active) return { x: 0, z: 0, heading: 0, elevation: 0 };
  const at = (o, elevation = 0) => ({ x: o.x, z: o.z, heading: Math.atan2(o.sin, o.cos) * 57.29577951, elevation });
  if (id === 'canyon' && nav.region.canyon) return at(nav.region.canyon);
  if (id === 'approach') return at(nav.field, nav.field.elevation);
  if (id === 'cruise' || id === 'strato' || id === 'tanker') { const f = nav.frame, s = nav.local ? 30000 : Math.min(120e3, nav.region.length * 0.25); return { x: s * f.sb, z: -s * f.cb, heading: f.bearing, elevation: 0 }; }
  return at(nav.fields[0], nav.fields[0].elevation);
}

/**
 * @param {(north:number, east:number)=>number} groundHeight
 * @param {object} [nav] 真實航線的導航系統；省略時為試飛場
 * @param {number} [cargo] 貨艙載重（kg），影響最低速度與可加油量
 */
export function prepareSpawn(config, id, groundHeight, nav, cargo = 0) {
  const { input = null, agl, ...init } = SPAWNS[id].make(config), a = anchorOf(id, nav);
  if (nav?.active) {
    const h = a.heading / 57.29577951, n = init.north ?? 0, e = init.east ?? 0;
    init.north = -a.z + n * Math.cos(h) - e * Math.sin(h); init.east = a.x + n * Math.sin(h) + e * Math.cos(h);
    init.heading = (init.heading ?? 0) + a.heading;
    if (init.altitude != null) init.altitude += a.elevation;
    init.fuel = id === 'tanker' ? init.fuel : id === 'approach' ? nav.approachInit(config).fuel : tripFuel(config, nav.total, cargo);
  }
  if (agl != null) { // 沿前方 300 m 取最高點，確保起始就有指定的離地高度
    let top = -Infinity; for (let d = 0; d <= 300; d += 50) top = Math.max(top, groundHeight((init.north ?? 0) + d * Math.cos(a.heading / 57.29577951), (init.east ?? 0) + d * Math.sin(a.heading / 57.29577951)));
    init.altitude = top + agl;
  }
  return { ...fit(config, init, SPAWNS[id].ship && !canOperate(config) ? [TOO_BIG] : [], cargo), input };
}

/** 飛行中換機：保留位置、高度、航向與速度 */
export function carryOver(config, t, pose, cargo = 0) {
  return fit(config, { north: -pose.z, east: pose.x, altitude: t.altitude, heading: t.worldHeading ?? t.heading, speed: t.tas }, [], cargo);
}

/** 空投進場速度（m/s，指示空速）：依總重調整，並保持在 180 節的釋放上限以下 */
export const dropSpeedOf = (config, mass) => Math.min(86, Math.max(config.cargo.dropSpeed * 0.92, config.cargo.dropSpeed * Math.sqrt(mass / config.speeds.refMass)));

/** 對地轟炸的起點：試飛場南方的低地 */
export const bombingInit = (config) => fit(config, { north: -9500, east: -6000, altitude: 1200, heading: 165, speed: 185, fuel: config.mass.maxFuel * 0.3 });

/** 空投任務的起點：距目標區 7.5 km，對準建議航向，高度為目標區上方 250 m */
export function airdropInit(config, zone, cargo) {
  const fuel = config.mass.maxFuel * 0.2, h = (zone.heading * Math.PI) / 180, altitude = zone.ground + RUN_IN_HEIGHT, mass = config.mass.empty + config.mass.payload + fuel + cargo;
  return { north: zone.north - RUN_IN * Math.cos(h), east: zone.east - RUN_IN * Math.sin(h), altitude, heading: zone.heading, speed: dropSpeedOf(config, mass) * Math.sqrt(1.225 / sampleAtmosphere(altitude).density), flaps: 0.5, gearDown: false, fuel };
}
