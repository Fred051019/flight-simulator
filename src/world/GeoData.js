/**
 * GeoData.js — 載入真實地球資料並組成地形所需的 region（不引用 Three.js，瀏覽器與 Node 共用）
 *
 * assets/geo/
 *   g{i}_{j}.png  全球 30° 圖塊：上 1800×1800 為海陸覆蓋率（1 角分），左下 900×900 為高度碼（2 角分）
 *   g{i}_{j}.jpg  同一圖塊的衛星影像（1 角分）
 *   {機場}_{n|f}.jpg / _h.png / _w.png   近區 49 km、遠區 260 km 的影像、高度、水域
 *   {機場}_n_u.png  近區建成區
 *   {機場}_{n|f}_s.png / _l.png  到水岸的距離、水面海拔（由 _w 與 _h 推算）
 *   rivers.png  全球河川與湖泊，見 waterNetwork.js
 */
import { BLOCK, airportField } from './geoTerrain.js';
import { EARTH_R, RouteFrame, bearing, distance } from './geodesy.js';
import { decodeGrayPng } from './png.js';
import { parseRivers } from './waterNetwork.js';

const OCEAN_TILES = new Set(['1_2', '1_4', '2_4']);              // 沒有陸地的圖塊不附檔案
const NEAR_KM = 49, FAR_KM = 260;
const base = new URL('../../assets/geo/', import.meta.url);
const fetchFile = async (name) => {
  const r = await fetch(new URL(name, base));
  if (!r.ok) throw new Error(`地理資料載入失敗：${name}（${r.status}）`);
  return r.arrayBuffer();
};

/** 資料範圍的中心；愛德華基地的取樣中心略偏東，涵蓋乾湖床 */
const CENTER = { TPE: [25.0777, 121.2330], HND: [35.5497, 139.7870], HKG: [22.3118, 113.9149], LAX: [33.9425, -118.4080], JFK: [40.6394, -73.7793], LHR: [51.4707, -0.4599], DXB: [25.2498, 55.3710], EDW: [34.9108, -117.8700] };
export function imageBox(id, km) {
  const [la, lo] = CENTER[id], dy = km / 2 / 110.95, dx = km / 2 / (111.32 * Math.cos((la * Math.PI) / 180));
  return { w: lo - dx, e: lo + dx, s: la - dy, n: la + dy };
}

export class GeoData {
  /** @param {(name:string)=>Promise<ArrayBuffer>} [read] 讀檔方式；測試時改由檔案系統讀取 */
  constructor(read = fetchFile) { this.read = read; this.tiles = new Map(); this.areas = new Map(); }

  /** 30° 圖塊；cover 為 1800×1800、height 為 900×900 */
  tile(i, j) {
    const key = `${i}_${j}`;
    if (OCEAN_TILES.has(key)) return Promise.resolve(null);
    if (!this.tiles.has(key)) this.tiles.set(key, this.read(`g${key}.png`).then(decodeGrayPng).then(({ data }) => {
      const height = new Uint8Array(900 * 900);
      for (let y = 0; y < 900; y++) height.set(data.subarray((1800 + y) * 1800, (1800 + y) * 1800 + 900), y * 900);
      return { cover: data.subarray(0, 1800 * 1800), height };
    }).catch((e) => { this.tiles.delete(key); throw e; }));
    return this.tiles.get(key);
  }

  /** 機場周邊的兩級高度網格 */
  area(id) {
    if (!this.areas.has(id)) this.areas.set(id, Promise.all([['n', NEAR_KM, 0.5], ['f', FAR_KM, 1]].map(async ([k, km, step]) => {
      const { data, width } = await decodeGrayPng(await this.read(`${id}_${k}_h.png`));
      const [s, l] = await Promise.all(['s', 'l'].map(async (q) => decodeGrayPng(await this.read(`${id}_${k}_${q}.png`))));
      return { ...imageBox(id, km), size: width, step, zero: 100, cell: (km * 1000) / width, data, shore: s.data, shoreSize: s.width, shoreUnit: k === 'n' ? 4 : 12, level: l.data, levelSize: l.width };
    })).catch((e) => { this.areas.delete(id); throw e; }));
    return this.areas.get(id);
  }

  /** 全球河川與湖泊 */
  rivers() {
    return (this._rivers ??= this.read('rivers.png').then(decodeGrayPng).then(({ data }) => parseRivers(data)).catch((e) => { this._rivers = null; throw e; }));
  }

  /** 將指定的 10° 區塊加入 blocks；回傳新增的部分 */
  async loadBlocks(blocks, keys) {
    const added = {};
    await Promise.all(keys.filter((k) => !(k in blocks)).map(async (key) => {
      const bi = key % 36, bj = (key / 36) | 0, t = await this.tile((bi / 3) | 0, (bj / 3) | 0);
      if (!t) { added[key] = blocks[key] = null; return; }
      const out = new Uint8Array(BLOCK * BLOCK * 2), x0 = (bi % 3) * BLOCK, y0 = (bj % 3) * BLOCK;
      for (let y = 0; y < BLOCK; y++) for (let x = 0; x < BLOCK; x++) {
        const k = (y * BLOCK + x) * 2, c = (y0 + y) * 2 * 1800 + (x0 + x) * 2, C = t.cover;
        out[k] = (C[c] + C[c + 1] + C[c + 1800] + C[c + 1801] + 2) >> 2; out[k + 1] = t.height[(y0 + y) * 900 + x0 + x];
      }
      added[key] = blocks[key] = out;
    }));
    return added;
  }

  /** 距某點 reach 公尺內的 10° 區塊編號 */
  static around(lat, lon, reach = 1000e3) {
    const dy = (reach / EARTH_R) * (180 / Math.PI), top = Math.min(89.9, lat + dy), bottom = Math.max(-89.9, lat - dy), widest = Math.max(Math.abs(top), Math.abs(bottom));
    const dx = widest > 80 ? 180 : Math.min(180, dy / Math.cos((widest * Math.PI) / 180)), keys = new Set();
    for (let j = Math.floor((90 - top) / 10); j <= Math.floor((90 - bottom) / 10); j++) for (let i = Math.floor((lon - dx + 180) / 10); i <= Math.floor((lon + dx + 180) / 10); i++) keys.add(j * 36 + (((i % 36) + 36) % 36));
    return [...keys];
  }

  /**
   * 建立航線的地形資料
   * @param {object} dep 起飛機場 @param {object} arr 目的機場，可與 dep 相同（本場飛行）
   */
  async region(dep, arr, onProgress) {
    const r = dep.runway, same = dep.id === arr.id;
    // 原點在起飛跑道頭內側 100 m；航線朝目的跑道頭
    const start = { lat: r.from.lat + ((r.to.lat - r.from.lat) * 100) / r.length, lon: r.from.lon + ((r.to.lon - r.from.lon) * 100) / r.length };
    const frame = new RouteFrame(start, same ? r.heading : bearing(start, arr.runway.from)), length = same ? 0 : distance(start, arr.runway.from);
    const keys = new Set();
    for (let s = 0; ; s = Math.min(length, s + 400e3)) { const g = frame.toGeo(s * frame.sb, -s * frame.cb); for (const k of GeoData.around(g.lat, g.lon)) keys.add(k); if (s >= length) break; }
    const blocks = {}, ends = same ? [dep] : [dep, arr];
    let done = 0;
    const list = [...keys], step = () => onProgress?.(++done / (ends.length + Math.ceil(list.length / 9)));
    const [areas, rivers] = await Promise.all([Promise.all(ends.map((a) => this.area(a.id).then((v) => { step(); return v; }))), this.rivers(), ...Array.from({ length: Math.ceil(list.length / 9) }, (_, i) => this.loadBlocks(blocks, list.slice(i * 9, i * 9 + 9)).then(step))]);
    const fields = ends.map((a) => airportField(a, frame)), military = ends.findIndex((a) => a.canyon);
    let canyon = null;
    if (military >= 0) { // 峽谷訓練區：以基地為原點、真北為軸
      const o = frame.toWorld(ends[military].lat, ends[military].lon), g = (-frame.convergence(o.x, o.z) * Math.PI) / 180;
      canyon = { x: o.x, z: o.z, cos: Math.cos(g), sin: Math.sin(g), base: ends[military].elevation };
    }
    return { frame: frame.spec, length, patches: areas.flat().sort((a, b) => a.cell - b.cell), blocks, fields, canyon, rivers };
  }
}
