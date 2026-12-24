/**
 * GlobalAirportDatabase.js — 八座機場的真實資料（純資料與純函式）
 *
 * 座標、標高、跑道端點與方位取自 OurAirports（公有領域，2026-12 下載）；磁航向由真方位減去
 * WMM2025 磁偏角得到。runways[0] 為本遊戲的起降跑道，從 from 端朝 to 端起飛與降落。
 * 附屬設施（平行滑行道、停機坪、航廈）為依真實方位擺放的通用配置，不是逐棟還原。
 *
 *   side     航廈在起降跑道的右側（1）或左側（-1），依真實航廈所在側
 *   wind     常見起降風向（真方位）與風速（節）；ATC 播報與飛行物理使用同一組數值
 *   skyline  市區高樓群：半徑 r（m）、棟數、最高樓高（m）、街道方位
 */
import { declination } from './geomagnetism.js';
import { bearing, distance, wrap360 } from './geodesy.js';

const FT = 0.3048;
/** 跑道：[名稱, 緯度, 經度] 起點與終點，寬度（ft） */
const rw = (n1, a1, o1, n2, a2, o2, ft) => ({ name: n1, reverse: n2, from: { lat: a1, lon: o1 }, to: { lat: a2, lon: o2 }, width: Math.max(45, ft * FT) });

const RAW = {
  TPE: {
    icao: 'RCTP', name: '台北桃園', full: '台灣桃園國際機場', city: 'Taoyuan', welcome: 'Taiwan Taoyuan', lat: 25.0777, lon: 121.232996, elevation: 106 * FT, side: 1, wind: [240, 8],
    runways: [
      rw('23L', 25.08329963684082, 121.25199890136719, '05R', 25.060842514038086, 121.2234878540039, 197),
      rw('23R', 25.09447479248047, 121.24337768554688, '05L', 25.072900772094727, 121.21600341796875, 197),
    ],
    skyline: [{ lat: 25.0345, lon: 121.5645, r: 1500, n: 90, top: 150, street: 0 }, { lat: 25.0130, lon: 121.3010, r: 2200, n: 90, top: 110, street: 20 }],
    landmarks: [{ kind: 'pagoda', lat: 25.0339, lon: 121.5645, h: 508 }],
  },
  HND: {
    icao: 'RJTT', name: '東京羽田', full: '東京國際機場（羽田）', city: 'Tokyo', welcome: 'Tokyo Haneda', lat: 35.549678, lon: 139.786958, elevation: 21 * FT, side: -1, wind: [350, 9],
    runways: [
      rw('34R', 35.539694, 139.805136, '16L', 35.565897, 139.786553, 200), rw('34L', 35.5366, 139.785669, '16R', 35.559986, 139.769067, 200),
      rw('04', 35.549015, 139.761274, '22', 35.567459, 139.777114, 200), rw('05', 35.524003, 139.803464, '23', 35.540598, 139.822125, 200),
    ],
    skyline: [{ lat: 35.6812, lon: 139.7640, r: 2200, n: 170, top: 210, street: 30 }, { lat: 35.6905, lon: 139.6930, r: 900, n: 55, top: 235, street: 5 }, { lat: 35.6270, lon: 139.7420, r: 1300, n: 90, top: 170, street: 340 }, { lat: 35.4560, lon: 139.6320, r: 1000, n: 40, top: 200, street: 45 }],
    landmarks: [{ kind: 'lattice', lat: 35.7101, lon: 139.8107, h: 634, tint: [0.62, 0.68, 0.72] }, { kind: 'lattice', lat: 35.6586, lon: 139.7454, h: 333, tint: [0.62, 0.12, 0.03] }],
  },
  HKG: {
    icao: 'VHHH', name: '香港赤鱲角', full: '香港國際機場', city: 'Hong Kong', welcome: 'Hong Kong', lat: 22.31184, lon: 113.914862, elevation: 28 * FT, side: -1, wind: [80, 10],
    runways: [
      rw('07R', 22.2962, 113.898003, '25L', 22.307431, 113.932819, 197), rw('07C', 22.310400009155273, 113.89600372314453, '25C', 22.32159996032715, 113.93099975585938, 197),
      rw('07L', 22.321074, 113.880692, '25R', 22.332306, 113.915558, 197),
    ],
    skyline: [{ lat: 22.2830, lon: 114.1580, r: 1100, n: 130, top: 330, street: 110, squash: 0.35 }, { lat: 22.3050, lon: 114.1690, r: 1700, n: 150, top: 200, street: 5 }, { lat: 22.2900, lon: 113.9430, r: 700, n: 45, top: 170, street: 60 }],
    landmarks: [{ kind: 'slab', lat: 22.3034, lon: 114.1602, h: 484, w: 62 }, { kind: 'slab', lat: 22.2850, lon: 114.1590, h: 412, w: 52 }],
  },
  LAX: {
    icao: 'KLAX', name: '洛杉磯', full: '洛杉磯國際機場', city: 'Los Angeles', welcome: 'Los Angeles', lat: 33.942501, lon: -118.407997, elevation: 125 * FT, side: 1, wind: [255, 9],
    runways: [
      rw('25R', 33.939881, -118.379794, '7L', 33.935556, -118.422089, 150), rw('25L', 33.937371, -118.3827, '7R', 33.933659, -118.419074, 200),
      rw('24L', 33.95047, -118.399063, '6R', 33.94682, -118.434693, 150), rw('24R', 33.952112, -118.401954, '6L', 33.949119, -118.431187, 150),
    ],
    skyline: [{ lat: 34.0505, lon: -118.2570, r: 900, n: 75, top: 260, street: 38 }, { lat: 34.0580, lon: -118.4170, r: 500, n: 22, top: 150, street: 45 }],
    landmarks: [{ kind: 'slab', lat: 34.0500, lon: -118.2595, h: 335, w: 44 }, { kind: 'slab', lat: 34.0510, lon: -118.2545, h: 310, w: 48 }],
  },
  JFK: {
    icao: 'KJFK', name: '紐約甘迺迪', full: '約翰·甘迺迪國際機場', city: 'New York', welcome: 'New York Kennedy', facility: 'Kennedy', lat: 40.639447, lon: -73.779317, elevation: 13 * FT, side: 1, wind: [310, 10],
    runways: [
      rw('31L', 40.627899, -73.771599, '13R', 40.648399, -73.816704, 200), rw('31R', 40.6437, -73.7593, '13L', 40.657799, -73.790199, 200),
      rw('22R', 40.650509, -73.763322, '04L', 40.622002, -73.785599, 200), rw('22L', 40.645198822021484, -73.75489807128906, '04R', 40.62540054321289, -73.77030181884766, 200),
    ],
    skyline: [{ lat: 40.7560, lon: -73.9790, r: 2300, n: 230, top: 290, street: 29, squash: 0.45 }, { lat: 40.7085, lon: -74.0100, r: 800, n: 95, top: 260, street: 29 }, { lat: 40.7190, lon: -74.0340, r: 700, n: 30, top: 200, street: 10 }],
    landmarks: [{ kind: 'spire', lat: 40.7127, lon: -74.0134, h: 541, w: 60 }, { kind: 'stepped', lat: 40.7484, lon: -73.9857, h: 443, w: 58 }, { kind: 'slab', lat: 40.7616, lon: -73.9718, h: 426, w: 28 }, { kind: 'slab', lat: 40.7664, lon: -73.9810, h: 472, w: 32 }],
  },
  LHR: {
    icao: 'EGLL', name: '倫敦希斯洛', full: '倫敦希斯洛機場', city: 'London', welcome: 'London Heathrow', facility: 'Heathrow', lat: 51.470748, lon: -0.459909, elevation: 83 * FT, side: -1, wind: [250, 9],
    runways: [rw('27R', 51.477681, -0.433227, '09L', 51.47749, -0.489439, 164), rw('27L', 51.464957, -0.434048, '09R', 51.46478, -0.486808, 164)],
    skyline: [{ lat: 51.5138, lon: -0.0820, r: 700, n: 50, top: 230, street: 20 }, { lat: 51.5045, lon: -0.0195, r: 600, n: 40, top: 220, street: 0 }],
    landmarks: [{ kind: 'spire', lat: 51.5045, lon: -0.0865, h: 310, w: 58 }],
  },
  DXB: {
    icao: 'OMDB', name: '杜拜', full: '杜拜國際機場', city: 'Dubai', welcome: 'Dubai', lat: 25.24979, lon: 55.370992, elevation: 62 * FT, side: -1, wind: [320, 10],
    runways: [rw('30L', 25.235919952392578, 55.39488220214844, '12R', 25.252836227416992, 55.364376068115234, 197), rw('30R', 25.247709274291992, 55.38093185424805, '12L', 25.26462745666504, 55.35042190551758, 197)],
    skyline: [{ lat: 25.1930, lon: 55.2700, r: 1700, n: 100, top: 300, street: 40 }, { lat: 25.0800, lon: 55.1420, r: 1300, n: 120, top: 330, street: 35 }, { lat: 25.2150, lon: 55.2780, r: 1500, n: 60, top: 300, street: 45, squash: 0.2 }],
    landmarks: [{ kind: 'burj', lat: 25.1972, lon: 55.2744, h: 828, w: 74 }],
  },
  EDW: {
    icao: 'KEDW', name: '愛德華空軍基地', full: '愛德華空軍基地', city: 'Edwards', welcome: 'Edwards', lat: 34.910781, lon: -117.886391, elevation: 2300 * FT, side: -1, wind: [230, 8], military: true, canyon: true,
    runways: [rw('23L', 34.916291, -117.862419, '05R', 34.894565, -117.905, 300), rw('23R', 34.920096, -117.870785, '05L', 34.90274, -117.90481, 200)],
    skyline: [], landmarks: [],
  },
};

const round10 = (v) => Math.round(v / 10) * 10;
/** 播報用的磁風向：取整到 10 度，正北為 360 */
const windText = (deg) => { const v = wrap360(round10(deg)); return v === 0 ? 360 : v; };

export const AIRPORTS = Object.freeze(Object.fromEntries(Object.entries(RAW).map(([id, a]) => {
  const variation = declination(a.lat, a.lon);
  const runways = a.runways.map((r) => {
    const heading = bearing(r.from, r.to);
    return Object.freeze({ ...r, length: distance(r.from, r.to), heading, magnetic: wrap360(heading - variation) });
  });
  return [id, Object.freeze({
    id, ...a, facility: a.facility ?? a.city, variation, runways, runway: runways[0],
    wind: Object.freeze({ direction: a.wind[0], speed: a.wind[1], magnetic: windText(a.wind[0] - variation) }),
  })];
})));
export const AIRPORT_IDS = Object.freeze(Object.keys(AIRPORTS));
export const getAirport = (id) => { const a = AIRPORTS[id]; if (!a) throw new Error(`未知機場：${id}`); return a; };
