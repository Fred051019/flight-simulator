/**
 * terrainHeight.js — 地形高度的純數學函式（不引用 Three.js，物理引擎與 Node 測試可直接使用）
 *
 * 兩種世界共用同一組函式：setRegion(null) 為下述的「試飛場」；setRegion(region) 改用真實地球（見 geoTerrain.js）。
 * Web Worker 有自己的模組狀態，須各自呼叫 setRegion。
 *
 * 試飛場的四種地貌（以機場原點為基準）：
 *   原點 6 km 內   鹽湖盆地，近乎全平，機場矩形恆為 0
 *   北方 8~42 km   紅岩台地與蜿蜒峽谷，岩壁 600~1,000 m、谷底寬 150~300 m
 *   東方 19 km 起  雪山山脈，海拔 3,000 m 以上
 *   西方 17 km 起  海岸、群島與海蝕柱
 * 更遠處由大陸尺度噪聲決定，可一路飛越洲際距離。
 *
 * 水系：雪山湖泊 → 主河（經基地南方的沙漠）→ 西岸三角洲；山間另有冰川湖，遠處的河川沿噪聲零線蜿蜒。
 * 水底與水面分開：getGroundHeight 為固體地面（水下為河床或海床）、getWaterHeight 為水面。
 *
 * 座標為 Three.js 世界座標（公尺）：x 東、-z 北。全程以 64 位元浮點計算，離原點再遠也不失真。
 */

import { levelDropZone } from './dropZones.js';
import { fieldDistance, geoElevation } from './geoTerrain.js';
import { WaterNetwork, addRiver } from './waterNetwork.js';

let region = null;
/** @param {object|null} r 由 GeoData.regionFor() 產生的真實地形資料；null 為試飛場 */
export function setRegion(r) { region = r; }
export const getRegion = () => region;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** 跑道：長 4,500 m、寬 60 m，沿 -Z；原點在南端跑道頭內側 100 m，供 sim.reset({ onGround: true }) 使用 */
export const RUNWAY = Object.freeze({ width: 60, length: 4500, zStart: 100, zEnd: -4400 });
/** 機場整平區：此矩形內高度恆為 0 */
export const AIRFIELD = Object.freeze({ xMin: -420, xMax: 900, zMin: -5600, zMax: 1300 });
/** 海平面（m）。機場整平區高度恰為 0，仍算陸地；低於 0 才是水面 */
export const WATER_LEVEL = 0;
/** 峽谷沿 -Z 的起訖里程（s = -z，m） */
export const CANYON = Object.freeze({ start: 8000, end: 42000 });

/* ───────── 2D Simplex 噪聲：以整數雜湊取代置換表，數千公里內不重複 ───────── */

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GX = new Float64Array(16);
const GY = new Float64Array(16);
for (let i = 0; i < 16; i++) {
  GX[i] = Math.cos((i * Math.PI) / 8 + 0.2);
  GY[i] = Math.sin((i * Math.PI) / 8 + 0.2);
}
function hash(i, j) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** 回傳約 -1 ~ 1 */
export function simplex2(x, y) {
  const s = (x + y) * F2;
  const i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - i + t, y0 = y - j + t;
  const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  let n = 0;
  let a = 0.5 - x0 * x0 - y0 * y0;
  if (a > 0) { const g = hash(i, j) & 15; a *= a; n += a * a * (GX[g] * x0 + GY[g] * y0); }
  a = 0.5 - x1 * x1 - y1 * y1;
  if (a > 0) { const g = hash(i + i1, j + j1) & 15; a *= a; n += a * a * (GX[g] * x1 + GY[g] * y1); }
  a = 0.5 - x2 * x2 - y2 * y2;
  if (a > 0) { const g = hash(i + 1, j + 1) & 15; a *= a; n += a * a * (GX[g] * x2 + GY[g] * y2); }
  return 99 * n;
}

// 波長小於取樣間距兩倍的層會產生假影，依間距逐層淡出
const octaveWeight = (wave, spacing) => (spacing > 0 ? clamp01(wave / (spacing * 2) - 1) : 1);

export function fbm(x, z, wave, octaves, spacing) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const w = octaveWeight(wave, spacing);
    if (w > 0) sum += amp * w * simplex2(x / wave + o * 17.3, z / wave - o * 9.1);
    norm += amp;
    amp *= 0.5;
    wave *= 0.49;
  }
  return sum / norm;
}

/** 稜線多重碎形：上一層的稜線越高，下一層細節越強，形成山脊與侵蝕溝 */
export function ridged(x, z, wave, octaves, spacing) {
  let sum = 0, amp = 0.5, prev = 1;
  for (let o = 0; o < octaves; o++) {
    const w = octaveWeight(wave, spacing);
    if (w <= 0) { sum += amp * 0.3 * prev; break; }
    let r = 1 - Math.abs(simplex2(x / wave + o * 31.7, z / wave + o * 11.9));
    r = r * r * (1.6 - 0.6 * r);                   // 稜線略微圓鈍，避免尖針狀山峰
    r = 0.3 + (r - 0.3) * w;
    sum += amp * r * prev;
    prev = clamp01(r * 1.6);
    amp *= 0.46;
    wave *= 0.47;
  }
  return sum;
}

/* ───────── 峽谷 ───────── */

/** 峽谷中心線的 x；s = -z。入口正對跑道、起初筆直，之後最小轉彎半徑約 1.2 km */
export function canyonCenter(s) {
  const t = s - CANYON.start;
  if (t <= 0) return 0;
  return smooth(0, 3500, t) * ((420 + 140 * Math.sin(t / 4100)) * Math.sin(t / 900) + 260 * Math.sin(t / 1730) + 900 * Math.sin(t / 5200));
}
/** 中心線斜率 dx/ds */
export const canyonSlope = (s) => (canyonCenter(s + 1) - canyonCenter(s - 1)) / 2;
/** 谷底半寬（m） */
export const canyonHalfWidth = (s) => 112 + 34 * Math.sin((s - CANYON.start) / 1470 + 2);
const canyonFloor = (s) => 12 + 0.0035 * Math.max(0, s - CANYON.start);
const canyonDepth = (s) => 790 + 130 * Math.sin((s - CANYON.start) / 3900 + 1);

/**
 * 在既有地形 h 上疊出紅岩台地與峽谷。座標以基地為原點、-z 為北；base 為谷底基準海拔。
 * wx、wz 為域扭曲後的座標。更新 surface 的 canyon、open、desert。
 */
export function canyonBlend(h, x, z, wx, wz, spacing, base = 0) {
  const s = -z;
  const M = smooth(12500, 8500, Math.abs(x) + 1300 * simplex2(x / 3600, z / 3600 + 21))
    * smooth(7700, 9100, s - 1500 * simplex2(x / 5200, 77) * smooth(1200, 4000, Math.abs(x))) * (1 - smooth(CANYON.end, CANYON.end + 6000, s));
  if (M <= 0) return h;
  surface.canyon = M;
  const k = canyonSlope(s), hw = canyonHalfWidth(s);
  const dist = Math.abs(x - canyonCenter(s)) / Math.sqrt(1 + k * k);   // 到中心線的垂直距離
  const depth = canyonDepth(s);
  let top = depth + 45 * fbm(wx, wz, 2600, 5, spacing);
  // 台地上的支流溝壑：遠離主峽谷才切開，主峽谷岩壁保持完整
  const side = 1 - Math.abs(simplex2(wx / 4200 + 11, wz / 4200));
  top -= 420 * smooth(0.86, 0.98, side) * smooth(700, 1700, dist) * octaveWeight(1600, spacing);
  // 岩壁：以扭曲後的距離刻出凹穴與岩柱，並帶四層階地；谷底半寬內不受影響
  const alcove = 95 * Math.max(0, fbm(x, z, 520, 4, spacing) + 0.15) * smooth(hw, hw + 90, dist);
  const q = clamp01((dist - alcove - hw) / 235);
  const wall = clamp01(1.07 * q * q / (q + 0.07) + 0.034 * Math.sin(q * 8 * Math.PI) * smooth(0.05, 0.3, q));  // 牆腳為崩積緩坡
  const cut = octaveWeight(1200, spacing);                            // 太粗的網格取樣不到谷底，改為完整台地
  const red = base + canyonFloor(s) + 1.5 * fbm(x, z, 180, 2, spacing) + top * (1 - (1 - wall) * cut);
  surface.open = 1 - M * cut * (1 - wall);
  h += (red - h) * M;
  surface.desert = Math.max(surface.desert, M);
  return h;
}

/* ───────── 群島 ───────── */

const STACK_CELL = 1100;
/** 海蝕柱：抖動網格，每格至多一根 */
function seaStacks(x, z, near, spacing) {
  const cx = Math.floor(x / STACK_CELL), cz = Math.floor(z / STACK_CELL);
  let h = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const k = hash(cx + i + 7919, cz + j - 104729);
    if ((k & 255) / 255 > 0.30 * near) continue;
    const r = 38 + ((k >>> 8) & 63) * 0.7;
    const px = (cx + i + 0.2 + 0.6 * (((k >>> 14) & 255) / 255)) * STACK_CELL;
    const pz = (cz + j + 0.2 + 0.6 * (((k >>> 22) & 255) / 255)) * STACK_CELL;
    const d = Math.hypot(x - px, z - pz);
    if (d > r * 1.6) continue;
    const e = d + r * 0.28 * simplex2(x / 45, z / 45);
    h = Math.max(h, (70 + r * 2.1) * smooth(r * 1.2, r * 0.35, e) * octaveWeight(r * 4, spacing));
  }
  return h;
}

/* ───────── 合成 ───────── */

/** 到機場整平區邊界的距離（m），區內為 0 */
export function airfieldDistance(x, z) {
  if (region) return fieldDistance(region, x, z);
  const dx = Math.max(AIRFIELD.xMin - x, 0, x - AIRFIELD.xMax);
  const dz = Math.max(AIRFIELD.zMin - z, 0, z - AIRFIELD.zMax);
  return Math.sqrt(dx * dx + dz * dz);
}

/** 最近一次 terrainElevation 呼叫的地表性質（0~1），供上色、植被與揚塵使用 */
export const surface = { canyon: 0, desert: 1, salt: 1, open: 1, water: 0, river: 3e4, half: 50, lake: 3e4 };
// water：當地水面的海拔，地面低於它即為水域（一般為海平面 0）
// river：到最近河道中心線的有號距離、half：該處半寬；lake：到湖岸的距離，湖內為負

/* ───────── 河川與湖泊的雕刻 ───────── */

const bodies = Array.from({ length: 24 }, () => ({ lake: false, d: 0, level: 0, half: 0, bank: 0, weight: 1 }));
let bodyCount = 0;
export const clearWater = () => { bodyCount = 0; surface.water = 0; surface.river = surface.lake = 3e4; surface.half = 50; };
/** 登記一個水體。bank 為影響範圍（m），0 表示依地形高差自動決定；weight 讓水體在資料邊界漸隱 */
export function addWater(lake, d, level, half, bank = 0, weight = 1) {
  if (weight <= 0.01 || bodyCount >= bodies.length) return;
  const b = bodies[bodyCount++];
  b.lake = lake; b.d = d; b.level = level; b.half = half * weight; b.bank = bank; b.weight = weight;
}
/** 依曲流扭曲後的位置，登記水系網路中附近的水體。meander 為彎曲程度：山區急流較直，平原曲流較彎 */
export function addNetwork(net, x, z, weight = 1, meander = 1) {
  const a = 560 * meander, b = 150 * meander;
  const n = net.query(x + a * simplex2(x / 4200, z / 4200 + 3) + b * simplex2(x / 1300 + 7, z / 1300), z + a * simplex2(x / 4200 + 19, z / 4200) + b * simplex2(x / 1300, z / 1300 - 5));
  for (let i = 0; i < n; i++) { const f = net.found[i]; addWater(f.lake, f.d, f.level, f.half, 0, weight); }
}

/**
 * 在地面高度 h 上挖出河床與湖盆，並把兩岸整成緩坡。
 * 水岸一律高於水面，因此不會有懸空的河；多個水體以距離加權，匯流處連續。
 */
export function carveWater(h, x, z, spacing) {
  if (!bodyCount) return h;
  let keep = 1, sum = 0, target = 0, near = Infinity, level = 0;
  const dry = smooth(-6, 2, h);                                          // 已在海面下：保留原有海床
  for (let i = 0; i < bodyCount; i++) {
    const b = bodies[i], e = b.lake ? b.d : Math.abs(b.d) - b.half;       // 到水岸的距離，水中為負
    if (b.lake) { if (b.d < surface.lake) surface.lake = b.d; } else if (e < Math.abs(surface.river) - surface.half) { surface.river = b.d; surface.half = b.half; }
    if (e < near) { near = e; level = b.level; }
    const reach = b.bank || 650 + 0.75 * Math.min(3200, Math.max(0, h - b.level));
    if (e >= reach) continue;
    const w = (1 - smooth(0, reach, e)) * dry * b.weight;
    let t;
    if (e < 0) t = b.level - (b.lake ? 0.5 * Math.min(1, -e / 5) + Math.min(45, -e * 0.09) : (1.6 + b.half * 0.045) * (1 - (b.d / b.half) ** 2));
    else t = b.level + 0.5 * Math.min(1, e / 5) + Math.min(b.bank ? 3 : 9, e * 0.018) + (b.bank ? 0 : 0.9 * smooth(20, 160, e) * (1 + fbm(x, z, 210, 2, spacing)));   // 沙洲與沖積平原
    keep *= 1 - w;
    const k = w / (Math.max(e, 0) + 8);
    sum += k; target += k * t;
  }
  surface.half *= dry;                                                   // 出海後河道收窄成一道淡水羽流，與海水自然銜接
  if (sum > 0) h = h * keep + (target / sum) * (1 - keep);
  if (level > 0 && near < 0) surface.water = level;
  return h;
}

/* ───────── 試飛場的水系 ───────── */

let trainingNet = null;
/** 主河：雪山湖泊 → 山麓 → 沙漠 → 西岸三角洲；另有一條來自南方丘陵的支流 */
function trainingWater() {
  if (trainingNet) return trainingNet;
  const net = (trainingNet = new WaterNetwork());
  const smoothLine = (p, n = 8) => { // Catmull-Rom
    const out = [];
    for (let i = 0; i < p.length - 1; i++) for (let k = 0; k < n; k++) {
      const t = k / n, a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
      out.push(b.map((v, q) => (q === 2 ? b[2] + (c[2] - b[2]) * t : v + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * v + 4 * c[q] - d[q] + t * (3 * (v - c[q]) + d[q] - a[q]))))));
    }
    return [...out, p.at(-1)];
  };
  // 河道沿原始地形的低處選線，水面取兩岸低點以下，往下游只降不升
  addRiver(net, smoothLine([[28300, -9700, 815], [27900, -8800, 785], [27600, -7900, 660], [27500, -5700, 480], [26700, -3900, 425], [25000, -3200, 370], [23100, -4200, 274], [20700, -3900, 187], [20100, -1800, 126], [18500, 100, 60], [17800, 2400, 45], [18000, 4800, 42], [18800, 7200, 40], [18600, 10000, 38], [17500, 12600, 36], [14500, 15200, 33], [9500, 16000, 30], [2000, 15200, 24], [-6000, 16800, 15], [-13000, 15200, 7], [-19000, 16600, 1], [-26000, 16200, 0]]), 230, true);
  addRiver(net, smoothLine([[21000, 44000, 46], [16000, 37000, 40], [13500, 29000, 35], [8000, 23500, 31], [3200, 18200, 27], [2000, 15200, 24]]), 130, false);
  const ring = [];
  for (let i = 0; i < 40; i++) { const a = (i / 40) * 2 * Math.PI, r = 1150 * (1 + 0.28 * Math.sin(2 * a + 1) + 0.14 * Math.sin(5 * a)); ring.push([28500 + r * 1.2 * Math.cos(a), -10500 + r * Math.sin(a)]); }
  net.lake(ring, 815);
  return net;
}

const LAKE_CELL = 9500, lakeCache = new Map();
/** 山間湖泊：每格至多一座；水面取湖岸一圈原始地形的低處，湖水不會高過鞍部太多 */
function mountainLake(cx, cz) {
  const key = cx * 67108864 + cz;
  let L = lakeCache.get(key);
  if (L !== undefined) return L;
  L = null;
  const k = hash(cx + 40961, cz - 7127), px = (cx + 0.3 + 0.4 * ((k & 255) / 255)) * LAKE_CELL, pz = (cz + 0.3 + 0.4 * (((k >>> 8) & 255) / 255)) * LAKE_CELL, r = 420 + (((k >>> 16) & 255) / 255) * 620;
  if ((k >>> 24) < 165 && Math.hypot(px, pz) > 15000) {
    const h = [];
    for (let i = 0; i < 10; i++) h.push(rawTerrain(px + r * 1.2 * Math.cos(i * 0.628), pz + r * 1.2 * Math.sin(i * 0.628), 160));
    if (surface.canyon === 0) { h.sort((a, b) => a - b); if (h[0] > 420 && h[2] < 2700) L = { x: px, z: pz, r, level: Math.round(h[1]) }; }
  }
  if (lakeCache.size > 4000) lakeCache.clear();
  lakeCache.set(key, L);
  return L;
}

/**
 * 未套用水面的地形高度（m）；負值為海床。
 * @param {number} spacing 取樣間距；繪製遠處粗網格時傳入，可略過看不見的細節。0 為完整細節。
 */
export function terrainElevation(x, z, spacing = 0) {
  clearWater();
  if (region) return geoElevation(region, x, z, spacing);
  let h = rawTerrain(x, z, spacing);
  const { shore, alps, cont } = macro, r = Math.sqrt(x * x + z * z);
  if (r < 9000 || surface.canyon > 0) return h;
  const kind = [surface.canyon, surface.desert, surface.salt, surface.open];
  if (Math.abs(x) < 60000 && Math.abs(z) < 60000) addNetwork(trainingWater(), x, z, 1, 1 - 0.8 * smooth(21000, 26000, x));
  if (alps > 0.02) {
    const cx = Math.floor(x / LAKE_CELL), cz = Math.floor(z / LAKE_CELL), a = macro.shore, b = macro.alps, c = macro.cont;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const L = mountainLake(cx + i, cz + j);
      if (!L) continue;
      const q = Math.hypot(x - L.x, z - L.z);
      if (q < L.r + 3200) addWater(true, q - L.r * (1 + 0.42 * simplex2(x / 900, z / 900)), L.level, 0);
    }
    macro.shore = a; macro.alps = b; macro.cont = c;
  }
  if (r > 85000 && shore > 0.02) { // 遠方的河：沿扭曲噪聲的零線，1 − |n| 的稜線即河道
    const f = (px, pz) => simplex2((px + 2600 * simplex2(px / 9000, pz / 9000)) / 30000 + 50, (pz + 2600 * simplex2(px / 9000 + 9, pz / 9000)) / 30000);
    const n = f(x, z);
    if (1 - Math.abs(n) > 0.45) {
      const gx = (f(x + 40, z) - n) / 40, gz = (f(x, z + 40) - n) / 40, dist = n / Math.max(Math.hypot(gx, gz), 1.2e-5);
      const inland = smooth(0.02, 0.5, cont), wild = 1 - smooth(0.35, 0.7, alps);          // 深入山區漸窄，直到源頭
      if (Math.abs(dist) < 4000) addWater(false, dist, 52 * inland, (62 + 60 * (1 - inland)) * (1 + 1.6 * (1 - smooth(0.6, 0.95, shore))), 0, smooth(85000, 95000, r) * wild);
    }
  }
  [surface.canyon, surface.desert, surface.salt, surface.open] = kind;
  return carveWater(levelDropZone(h, x, z), x, z, spacing);
}

const macro = { shore: 1, alps: 0, cont: 1 };
/** 尚未挖出河湖的試飛場地形；大尺度權重寫入 macro */
function rawTerrain(x, z, spacing) {
  const d = airfieldDistance(x, z);
  macro.shore = 1; macro.alps = 0; macro.cont = 1;
  surface.canyon = 0; surface.desert = surface.salt = surface.open = 1;
  if (d <= 0) return 0;
  const r = Math.sqrt(x * x + z * z), s = -z;

  /* 陸海分布：遠處由大陸噪聲決定，基地西側固定為海岸 */
  const coast = x + 3800 * simplex2(z / 24000, 3.3) + 1800 * simplex2(z / 8000, 13.3) + 900 * simplex2(x / 2700, z / 2700 + 9);
  const localSea = smooth(-17000, -22000, coast) * (1 - smooth(70000, 110000, r));
  const cont = fbm(x + 9000, z - 4000, 260000, 3, spacing) + 0.9 * Math.exp(-((r / 80000) ** 2));
  const land = smooth(-0.32, 0.02, cont) * (1 - localSea);
  const shore = smooth(0.40, 0.60, land);
  macro.shore = shore; macro.cont = cont;

  /* 盆地：6 km 內為鹽湖，起伏不到 2 m；往外漸成沙丘與丘陵 */
  const out = smooth(6000, 9000, r), hills = smooth(13000, 27000, r);
  let h = smooth(0, 700, d) * (0.9 + 0.7 * fbm(x, z, 240, 3, spacing));
  surface.salt = 1 - smooth(5000, 6800, r + 500 * simplex2(x / 1900, z / 1900));
  surface.desert = 1 - smooth(13000, 24000, r + 3500 * simplex2(x / 8000 + 5, z / 8000));

  if (shore > 0 && out > 0) {
    // 域扭曲讓山脈與丘陵走向彎曲自然
    const wx = x + 2800 * simplex2(x / 23000, z / 23000 + 5.2);
    const wz = z + 2800 * simplex2(x / 23000 + 8.7, z / 23000);
    h += out * (10 + 26 * (1 + fbm(wx, wz, 5200, 4, spacing)) + 1.2 * fbm(x, z, 240, 3, spacing));
    if (hills > 0) h += hills * 330 * Math.max(0, 0.45 + fbm(wx + 700, wz, 9000, 6, spacing));

    /* 雪山：基地東側固定一座山脈，遠處依噪聲分布 */
    const e = Math.hypot((x - 37000) / 19000, (z + 12000) / 34000) + 0.12 * simplex2(x / 7000, z / 7000 + 40);
    const far = simplex2(x / 74000 + 3.1, z / 74000 - 1.7) + 0.35 * simplex2(x / 31000, z / 31000 + 40);
    const alps = Math.max(1 - smooth(0.45, 1, e), smooth(0.05, 0.85, far) * smooth(55000, 90000, r)) * land;
    macro.alps = alps;
    if (alps > 0.001) h += alps * (200 + 5000 * ridged(wx, wz, 15000, 8, spacing) ** 1.35 * (0.45 + 0.55 * alps) + 420 * alps * Math.max(0, ridged(wx + 4100, wz, 3600, 5, spacing) - 0.42));

    h = canyonBlend(h, x, z, wx, wz, spacing);
  }

  if (shore < 1) {
    /* 海床、島嶼與海蝕柱 */
    let sea = -70 + 12 * fbm(x, z, 1800, 3, spacing);
    const n = simplex2(x / 6500 + 1.7, z / 6500) + 0.42 * fbm(x + 300, z, 2300, 4, spacing);
    if (n > 0.3) {
      const isl = smooth(0.46, 1.0, n);
      sea += 74 * smooth(0.40, 0.53, n) + 62 * smooth(0.53, 0.56, n) + isl * 520 * ridged(x, z, 3000, 5, spacing);
    }
    sea = Math.max(sea, -70 + seaStacks(x, z, smooth(-0.75, 0.1, n), spacing) * smooth(0.45, 0.2, n) * smooth(0.35, 0.1, land));
    h = sea + (h + 6 - sea) * shore;
    surface.desert *= shore;
  }
  return h;
}

/** 固體地面的海拔（m）；水域內為河床、湖底或海床。機場與跑道範圍內恆為該機場標高 */
export const getGroundHeight = (x, z) => terrainElevation(x, z, 0);

/** 水面海拔（m）；該處沒有水時為 -Infinity */
export function getWaterHeight(x, z) { return terrainElevation(x, z, 0) < surface.water ? surface.water : -Infinity; }

/** 飛機下方第一個表面：陸地或水面 */
export function getSurfaceHeight(x, z) { const h = terrainElevation(x, z, 0); return h < surface.water ? surface.water : h; }

/** 是否為海洋、河川或湖泊 */
export function isWater(x, z) { return terrainElevation(x, z, 0) < surface.water; }

/** 入水中：機體穿過水面後改以水底為支撐面，見 src/flight/WaterContact.js */
export const immersion = { on: false };
/** 物理引擎的 groundHeight(north, east) 回呼：NED → Three.js。無線電高度表量到的是水面，因此平時回傳水面高度 */
export const groundHeightNED = (north, east) => (immersion.on ? getGroundHeight(east, -north) : getSurfaceHeight(east, -north));
