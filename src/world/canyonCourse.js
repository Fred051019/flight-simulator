/**
 * canyonCourse.js — 峽谷低空路線的光環位置與計分（純數學，不引用 Three.js，可在 Node 測試）
 *
 * 峽谷以自身的局部座標描述（s = -z 為沿峽谷的里程），再經 frame 換算成 Three.js 世界座標：
 * 試飛場兩者相同；真實地球的愛德華空軍基地則以基地為原點、真北為軸。
 */
import { CANYON, canyonCenter, canyonSlope, getSurfaceHeight } from './terrainHeight.js';

const SPACING = 850;           // 光環間距（m，沿 s）
const RING_RADIUS = 38;
const MAX_LATERAL = 420;       // 通過光環平面時，離環心超過此距離不算在路線上

/** 光環平均離地高度（m）：預設值與可調範圍，環與環之間另有 ±14 m 起伏 */
export const RING_HEIGHT = Object.freeze({ default: 120, min: 60, max: 260, step: 10 });
const ringY = (g, height) => g.ground + height + 14 * Math.sin(g.index * 1.9);

const LOCAL = Object.freeze({ x: 0, z: 0, cos: 1, sin: 0 });
/** 沿中心線生成光環：環面垂直於航線。frame 為峽谷在世界座標的位置與方位（見 geoTerrain 的 region.canyon） */
export function buildCourse(height = RING_HEIGHT.default, frame = LOCAL) {
  const rings = [];
  for (let s = CANYON.start + 900; s < CANYON.end - 1500; s += SPACING) {
    const i = rings.length, lx = canyonCenter(s), k = canyonSlope(s), l = Math.hypot(1, k), { cos: c, sin: q } = frame;
    const x = frame.x + lx * c + s * q, z = frame.z + lx * q - s * c, ground = getSurfaceHeight(x, z);
    rings.push({
      index: i, x, y: ringY({ index: i, ground }, height), z, ground, radius: RING_RADIUS,
      dir: { x: (k * c + q) / l, y: 0, z: (k * q - c) / l },          // 前進方向
    });
  }
  return rings;
}

/** 調整既有光環的高度，回傳夾在允許範圍內的值 */
export function setCourseHeight(rings, height) {
  const h = Math.min(RING_HEIGHT.max, Math.max(RING_HEIGHT.min, Math.round(height)));
  for (const g of rings) g.y = ringY(g, h);
  return h;
}

/**
 * 計分：依飛機每幀移動的線段判斷是否穿環，極高速也不會漏判。
 *
 * result 供 HUD 讀取：
 *   state       'idle' 尚未開始｜'running'｜'finished' 飛完全程｜'aborted' 中途離開或墜毀
 *   passed / missed / total / next（下一環索引）/ streak
 *   time        計時（s，自通過第一環平面起）
 *   averageAgl  以時間加權的平均離地高度（m）；minAgl 為最低值
 */
export class CourseScorer {
  constructor(rings = buildCourse()) { this.rings = rings; this.status = new Array(rings.length); this.reset(); }

  reset() {
    this.status.fill('ahead');
    this.result = { state: 'idle', passed: 0, missed: 0, total: this.rings.length, next: 0, streak: 0, time: 0, averageAgl: 0, minAgl: Infinity };
    this.prev = null;
    this._aglTime = 0;
    this._away = 0;
  }

  /**
   * @param {{x,y,z}} p 飛機的絕對世界座標 @param {number} agl 離地高度 @param {number} dt 秒
   * @returns {'pass'|'miss'|'finish'|'abort'|null} 本幀事件
   */
  update(p, agl, dt, crashed = false) {
    const r = this.result, a = this.prev;
    this.prev = { x: p.x, y: p.y, z: p.z };
    if (!a || dt <= 0) return null;
    if (r.state === 'finished' || r.state === 'aborted') {
      // 飛回入口前方就能再挑戰一次
      const g = this.rings[0];
      if (!crashed && (p.x - g.x) * g.dir.x + (p.z - g.z) * g.dir.z < -300 && Math.hypot(p.x - g.x, p.z - g.z) < 3000) this.reset();
      return null;
    }
    let event = null, first = 0;                     // first：本幀開始計時的比例
    while (r.next < this.rings.length) {
      const g = this.rings[r.next];
      const d0 = (a.x - g.x) * g.dir.x + (a.z - g.z) * g.dir.z, d1 = (p.x - g.x) * g.dir.x + (p.z - g.z) * g.dir.z;
      if (d0 >= 0 || d1 < 0) break;
      const t = d0 / (d0 - d1);
      const miss = Math.hypot(a.x + (p.x - a.x) * t - g.x, a.y + (p.y - a.y) * t - g.y, a.z + (p.z - a.z) * t - g.z);
      if (miss > MAX_LATERAL) break;
      if (r.state === 'idle') { r.state = 'running'; first = t; }
      if (miss <= g.radius) { this.status[r.next] = 'passed'; r.passed++; r.streak++; event = 'pass'; }
      else { this.status[r.next] = 'missed'; r.missed++; r.streak = 0; event = 'miss'; }
      r.next++;
      if (r.next === this.rings.length) { r.state = 'finished'; event = 'finish'; dt *= t; }
    }
    if (r.state === 'idle') return null;
    dt *= 1 - first;
    r.time += dt;
    this._aglTime += agl * dt;
    r.averageAgl = r.time > 0 ? this._aglTime / r.time : agl;
    r.minAgl = Math.min(r.minAgl, agl);
    if (r.state !== 'running') return event;
    // 離開峽谷：偏離下一環過遠、爬到岩壁之上，或已錯過環面
    const g = this.rings[r.next];
    const ahead = (p.x - g.x) * g.dir.x + (p.z - g.z) * g.dir.z;
    this._away = agl > 1100 || ahead > 600 || Math.hypot(p.x - g.x, p.z - g.z) > 3200 ? this._away + dt : 0;
    if (crashed || this._away > 3) { r.state = 'aborted'; return 'abort'; }
    return event;
  }
}
