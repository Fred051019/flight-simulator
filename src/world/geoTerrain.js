/**
 * geoTerrain.js — 真實地球的高度查詢（純數學；物理、Worker、測試共用同一份）
 *
 * 由粗到細混合三層資料，再疊上碎形細節：
 *   全球   高度 3.7 km、海陸 3.7 km（Terrain Tiles、Natural Earth）
 *   遠區   起降機場周邊 260 km，格距 254 m
 *   近區   起降機場周邊 49 km，格距 48 m
 * 負值代表海面。機場範圍整平到真實標高，跑道上恆等於該標高。
 *
 * region（由 GeoData.js 產生，可直接 postMessage 給 Worker）：
 *   frame    航線座標系 { lat, lon, bearing }
 *   patches  [{ w, s, e, n, size, step, zero, data:Uint16Array }]，由細到粗
 *            shore:Uint8Array 到水岸的距離碼、shoreSize、shoreUnit；level:Uint16Array 水面海拔（1/8 m）、levelSize
 *   rivers   parseRivers() 的結果；各執行緒自行依 blocks 建立索引
 *   blocks   { [編號]: Uint8Array(300×300×2) }，10° 一格；交錯存放海陸覆蓋率與高度碼
 *   fields   [{ x, z, cos, sin, elevation, rects, strips }]，見 airportField()
 *   canyon   { x, z, cos, sin, base } 或 null：愛德華空軍基地北方的峽谷訓練區
 */
import { RouteFrame, wrap180 } from './geodesy.js';
import { addNetwork, addWater, canyonBlend, carveWater, fbm, ridged, simplex2, surface } from './terrainHeight.js';
import { WaterNetwork, addBlock } from './waterNetwork.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const RAD = Math.PI / 180;
export const BLOCK = 300;                  // 10° 區塊的邊長（格，每格 2 角分）
const HEIGHT = new Float64Array(256);
for (let i = 0; i < 256; i++) HEIGHT[i] = 8900 * (i / 255) ** 2;

/** 機場的整平範圍，座標為機場局部座標：跑道沿 -z、航廈側由 side 決定 */
export function airportField(airport, frame) {
  const r = airport.runway, a = frame.toWorld(r.from.lat, r.from.lon), b = frame.toWorld(r.to.lat, r.to.lon);
  const L = Math.hypot(b.x - a.x, b.z - a.z), sin = (b.x - a.x) / L, cos = -(b.z - a.z) / L;
  // 局部原點在跑道頭內側 100 m，與 sim.reset({ onGround: true }) 的停放點一致
  const f = { id: airport.id, x: a.x + sin * 100, z: a.z - cos * 100, cos, sin, elevation: airport.elevation, length: L, side: airport.side };
  const near = airport.side > 0 ? [-120, 960] : [-960, 120];
  f.rects = [[...near, -3000, -950], [airport.side > 0 ? -120 : -260, airport.side > 0 ? 260 : 120, 100 - L - 160, 260]];
  f.strips = airport.runways.slice(1).map((s) => {
    const p = toField(f, frame.toWorld(s.from.lat, s.from.lon)), q = toField(f, frame.toWorld(s.to.lat, s.to.lon));
    return { x0: p.x, z0: p.z, x1: q.x, z1: q.z, half: s.width / 2 + 60 };
  });
  return f;
}
/** 世界座標 → 機場局部座標 */
export function toField(f, p) {
  const dx = p.x - f.x, dz = p.z - f.z;
  return { x: dx * f.cos + dz * f.sin, z: -(dx * f.sin - dz * f.cos) };
}
/** 機場局部座標 → 世界座標 */
export function fromField(f, x, z) { return { x: f.x + x * f.cos - z * f.sin, z: f.z + x * f.sin + z * f.cos }; }

/** 到單一機場整平區的距離（m），區內為 0 */
function distanceTo(f, x, z) {
  const dx = x - f.x, dz = z - f.z;
  if (Math.abs(dx) > 9000 || Math.abs(dz) > 9000) return Infinity;
  const lx = dx * f.cos + dz * f.sin, lz = dz * f.cos - dx * f.sin;
  let d = Infinity;
  for (const r of f.rects) d = Math.min(d, Math.hypot(Math.max(r[0] - lx, 0, lx - r[1]), Math.max(r[2] - lz, 0, lz - r[3])));
  for (const s of f.strips) {
    const ex = s.x1 - s.x0, ez = s.z1 - s.z0, t = Math.min(1, Math.max(0, ((lx - s.x0) * ex + (lz - s.z0) * ez) / (ex * ex + ez * ez)));
    d = Math.min(d, Math.max(0, Math.hypot(lx - s.x0 - ex * t, lz - s.z0 - ez * t) - s.half));
  }
  return d;
}
export function fieldDistance(region, x, z) { let d = Infinity; for (const f of region.fields) d = Math.min(d, distanceTo(f, x, z)); return d; }

/* ───────── 取樣 ───────── */

const cubic = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
let relief = 0;                            // 最近一次取樣處每格的高低差（跨格連續），決定碎形細節的強度

/** 區域網格：間距細時用雙三次內插避免稜面，粗時用雙線性 */
function samplePatch(p, lat, lon, fine) {
  const u = ((lon - p.w) / (p.e - p.w)) * p.size - 0.5, v = ((p.n - lat) / (p.n - p.s)) * p.size - 0.5;
  const i = Math.min(p.size - 3, Math.max(1, Math.floor(u))), j = Math.min(p.size - 3, Math.max(1, Math.floor(v))), fu = Math.min(1, Math.max(0, u - i)), fv = Math.min(1, Math.max(0, v - j));
  const D = p.data, N = p.size, k = j * N + i, a = D[k], b = D[k + 1], c = D[k + N], d = D[k + N + 1];
  const slope = (q) => Math.abs(D[q + 1] - D[q - 1]) + Math.abs(D[q + N] - D[q - N]);
  relief = slope(k) * (1 - fu) * (1 - fv) + slope(k + 1) * fu * (1 - fv) + slope(k + N) * (1 - fu) * fv + slope(k + N + 1) * fu * fv;
  relief *= 0.5 * p.step;
  const line = a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
  let h = line;
  if (fine) {
    const row = (o) => cubic(D[o - 1], D[o], D[o + 1], D[o + 2], fu);
    h = cubic(row(k - N), row(k), row(k + N), row(k + 2 * N), fv);
    if ((h < p.zero) !== (line < p.zero)) h = line;          // 海岸線一律以雙線性為準
  }
  return (h - p.zero) * p.step;
}

/** 每格中心對齊的網格，雙線性取樣 */
function bilinear(D, N, u, v) {
  u = u * N - 0.5; v = v * N - 0.5;
  const i = Math.min(N - 2, Math.max(0, Math.floor(u))), j = Math.min(N - 2, Math.max(0, Math.floor(v))), fu = Math.min(1, Math.max(0, u - i)), fv = Math.min(1, Math.max(0, v - j)), k = j * N + i;
  return D[k] + (D[k + 1] - D[k]) * fu + (D[k + N] - D[k]) * fv + (D[k] - D[k + 1] - D[k + N] + D[k + N + 1]) * fu * fv;
}

/** 航線座標系中的全球水系；新的 10° 區塊載入後補上 */
function network(region, frame) {
  const net = (region._net ??= new WaterNetwork()), keys = Object.keys(region.blocks);
  if (region._netKeys !== keys.length) { region._netKeys = keys.length; for (const k of keys) if (region.blocks[k]) addBlock(net, region.rivers, frame, Number(k)); }
  return net;
}

const near4 = new Float64Array(16);
let blocks = null, lastKey = -1, lastBlock = null;
const cell = (i, j, c) => {
  j = Math.min(5399, Math.max(0, j)); i = ((i % 10800) + 10800) % 10800;
  const key = ((j / BLOCK) | 0) * 36 + ((i / BLOCK) | 0);
  if (key !== lastKey) { lastKey = key; lastBlock = blocks[key] ?? null; }
  return lastBlock ? lastBlock[((j % BLOCK) * BLOCK + (i % BLOCK)) * 2 + c] : 0;
};
function sampleGlobe(region, lat, lon, x, z, spacing) {
  if (blocks !== region.blocks) { blocks = region.blocks; lastKey = -1; }
  const u = (lon + 180) * 30 - 0.5, v = (90 - lat) * 30 - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const mix = (a, b, c, d) => a + (b - a) * fu + (c - a) * fv + (a - b - c + d) * fu * fv;
  let cover = mix(cell(i, j, 0), cell(i + 1, j, 0), cell(i, j + 1, 0), cell(i + 1, j + 1, 0)) / 255;
  relief = 0;
  if (cover <= 0.02) return -30;
  if (cover < 0.98) cover += 0.16 * fbm(x, z, 7000, 4, spacing);
  if (cover < 0.5) return -1 - (0.5 - cover) * 58;
  const G = near4;
  for (let q = 0; q < 16; q++) G[q] = HEIGHT[cell(i - 1 + (q & 3), j - 1 + (q >> 2), 1)];
  const slope = (q) => Math.abs(G[q + 1] - G[q - 1]) + Math.abs(G[q + 4] - G[q - 4]), row = (q) => cubic(G[q], G[q + 1], G[q + 2], G[q + 3], fu);
  relief = 0.5 * mix(slope(5), slope(6), slope(9), slope(10));
  const h = Math.max(cubic(row(0), row(4), row(8), row(12), fv), 0);
  return 1.2 + h * smooth(0.5, 0.85, cover);
}

const geo = { lat: 0, lon: 0 };
/** 區域資料的權重：邊緣 7% 漸變到下一層 */
const edge = (p, lat, lon) => {
  const u = (lon - p.w) / (p.e - p.w), v = (lat - p.s) / (p.n - p.s), m = Math.min(u, 1 - u, v, 1 - v);
  return m <= 0 ? 0 : m >= 0.07 ? 1 : smooth(0, 0.07, m);
};
const levels = [];

export function geoElevation(region, x, z, spacing = 0) {
  surface.canyon = surface.desert = surface.salt = 0; surface.open = 1;
  const frame = (region._frame ??= RouteFrame.from(region.frame));
  frame.toGeo(x, z, geo);
  const { lat, lon } = geo;
  let left = 1, h = 0, n = 0, shore = 0, level = 0, known = 0;
  // 取樣間距遠大於格距時直接用較粗的一層，避免鋸齒與多餘計算
  for (const p of region.patches) {
    if (spacing > p.cell * 6 || lat < p.s || lat > p.n || lon < p.w || lon > p.e) continue;
    const w = edge(p, lat, lon) * left;
    if (w <= 0) continue;
    levels[n++] = w; levels[n++] = samplePatch(p, lat, lon, spacing < p.cell * 2); levels[n++] = p.cell; levels[n++] = relief;
    if (p.shore) { const u = (lon - p.w) / (p.e - p.w), v = (p.n - lat) / (p.n - p.s); shore += w * (bilinear(p.shore, p.shoreSize, u, v) - 128) * p.shoreUnit; level += (w * bilinear(p.level, p.levelSize, u, v)) / 8; known += w; }
    left -= w;
    if (left < 1e-4) break;
  }
  if (left >= 1e-4) { levels[n++] = left; levels[n++] = sampleGlobe(region, lat, lon, x, z, spacing); levels[n++] = 3700; levels[n++] = relief; }
  let rough = 0;
  for (let k = 0; k < n; k += 4) { h += levels[k] * levels[k + 1]; rough += levels[k] * levels[k + 3]; }

  // 資料格距以下的起伏：山地強、平原弱，海岸線附近收斂到零
  if (h > 0) {
    const inland = smooth(0.5, 14, h);
    let bumps = 0;                                                      // 各層用自己的固定波長，再依權重混合
    for (let k = 0; k < n; k += 4) {
      const wave = levels[k + 2], amp = levels[k] * Math.min(0.9 + levels[k + 3] * 0.3, wave * 0.075) * inland;
      if (amp > 0.05 * levels[k]) bumps += amp * fbm(x, z, wave * 1.3, wave > 1000 ? 7 : 4, spacing);
    }
    h = Math.max(Math.min(h, 0.3), h + bumps);
    // 高山：資料格距把山峰磨平，依當地起伏補回刀鋒山脊
    const high = smooth(150, 700, h);
    if (high > 0) {
      const big = left * smooth(90, 700, rough) * high, small = (1 - left) * smooth(35, 130, rough) * high;
      if (big > 0.01) h += big * Math.min(rough * 0.85, 1300) * (1.9 * ridged(x, z, 9000, 8, spacing) - 0.62);
      if (small > 0.01) h += small * Math.min(rough * 0.5, 95) * (2.0 * ridged(x, z, 1300, 5, spacing) - 0.65);
    }
  }

  /* 水系：機場周邊依衛星水域遮罩，其餘依全球河川與湖泊 */
  if (known > 0.01) {
    shore /= known; level /= known;
    if (h < 0 && shore > 0) h += (0.6 - h) * smooth(0, 40, shore) * known;                    // 影像上是陸地：不留在海面下
    if (shore < 90) { if (level < 0.8) level = 0; addWater(true, shore, level, 0, 90, known); }
  }
  if (left > 0.05 && region.rivers && h > -6) addNetwork(network(region, frame), x, z, smooth(0.1, 0.8, left));
  h = carveWater(h, x, z, spacing);
  if (known > 0.5) surface.lake = 3e4;                                                          // 近處的岸線由影像遮罩繪製

  const c = region.canyon;
  if (c) {
    const dx = x - c.x, dz = z - c.z, lx = dx * c.cos + dz * c.sin, lz = dz * c.cos - dx * c.sin;
    if (lz < -6000 && lz > -50000 && Math.abs(lx) < 16000) {
      const wx = lx + 2800 * simplex2(lx / 23000, lz / 23000 + 5.2), wz = lz + 2800 * simplex2(lx / 23000 + 8.7, lz / 23000);
      h = canyonBlend(h, lx, lz, wx, wz, spacing, c.base);
      surface.desert = surface.canyon;
    }
  }

  for (const f of region.fields) {
    const d = distanceTo(f, x, z);
    if (d > 700) continue;
    if (d < 30) { surface.salt = 2; surface.river = surface.lake = 3e4; if (d < 4) surface.water = 0; }                             // 標記機場用地，影像上的水面不套用於此
    // 海上的跑道以海堤收邊，陸地則緩緩接回原地形
    h = h < surface.water ? (d < 30 ? f.elevation + (h - f.elevation) * smooth(4, 30, d) : h) : f.elevation + (h - f.elevation) * smooth(0, 700, d);
  }
  return h;
}

/** 頂點的經緯度（度）；經度相對於 frame.lon 展開，跨越換日線也連續 */
export function relativeGeo(frame, x, z, out, k) {
  frame.toGeo(x, z, geo);
  out[k] = wrap180(geo.lon - frame.lon); out[k + 1] = geo.lat;
}
export const lonScale = (lat) => Math.cos(lat * RAD);
