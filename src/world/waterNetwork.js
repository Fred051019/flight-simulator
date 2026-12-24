/**
 * waterNetwork.js — 河川與湖泊的幾何查詢（純數學；物理、Worker、測試共用）
 *
 * 河川是帶水位與寬度的折線，水位由源頭到河口只降不升；湖泊是水位固定的多邊形。
 * 以 8 km 方格索引，每次查詢只看附近的線段。查詢前先對座標做域扭曲，折線因此變成連續的曲流。
 *
 * assets/geo/rivers.png 由 Natural Earth 1:10m 河川與湖泊製成，解碼見 parseRivers()。
 */
const CELL = 8000, REACH = 4400;               // 索引格邊長、線段影響範圍（m）
const WIDTH = [420, 380, 330, 280, 240, 210, 180, 160, 140, 120, 110, 100, 95];   // 各階級的河寬（m）

export class WaterNetwork {
  constructor() { this.cells = new Map(); this.seg = []; this.lines = 0; this.found = []; this.count = 0; }

  _cells(x0, x1, z0, z1, visit) {
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
      const key = i * 67108864 + j;
      let c = this.cells.get(key);
      if (!c) this.cells.set(key, (c = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, segs: [], lakes: null }));
      visit(c);
    }
  }

  /** p：[x, z, 水位, 半寬][]，由源頭到河口 */
  river(p) { this._add(p, this.lines++, false); }

  /** p：[x, z][]，首尾相接的多邊形 */
  lake(p, level) {
    const id = this.lines++, q = p.map(([x, z]) => [x, z, level, 0]);
    if (p[0][0] !== p.at(-1)[0] || p[0][1] !== p.at(-1)[1]) q.push(q[0]);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of q) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    // 每格記住格心是否在湖內；查詢時只需數「查詢點到格心」跨過幾次湖岸
    this._cells(x0, x1, z0, z1, (c) => {
      let inside = false;
      for (let k = 1; k < q.length; k++) { const a = q[k - 1], b = q[k]; if ((a[1] > c.z) !== (b[1] > c.z) && c.x < a[0] + ((c.z - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside; }
      (c.lakes ??= new Map()).set(id, { inside, level });
    });
    this._add(q, id, true);
  }

  _add(p, id, lake) {
    for (let k = 1; k < p.length; k++) {
      const a = p[k - 1], b = p[k], s = { ax: a[0], az: a[1], bx: b[0], bz: b[1], la: a[2], lb: b[2], ha: a[3], hb: b[3], id, lake };
      this._cells(Math.min(s.ax, s.bx) - REACH, Math.max(s.ax, s.bx) + REACH, Math.min(s.az, s.bz) - REACH, Math.max(s.az, s.bz) + REACH, (c) => {
        // 斜向的長線段：略過離格子太遠的角落
        const ex = s.bx - s.ax, ez = s.bz - s.az, l = Math.hypot(ex, ez) || 1;
        if (Math.abs((c.x - s.ax) * ez - (c.z - s.az) * ex) / l < REACH + CELL * 0.71) c.segs.push(s);
      });
    }
  }

  /**
   * 找出附近的水體，結果在 found[0..count)：{ lake, d, level, half }
   * 河川的 d 為到中心線的有號距離（下游方向的右側為正）；湖泊的 d 為到湖岸的距離，湖內為負。
   */
  query(x, z) {
    this.count = 0;
    const c = this.cells.get(Math.floor(x / CELL) * 67108864 + Math.floor(z / CELL));
    if (!c) return 0;
    let id = -1, best = 0, at = null, cross = false;
    const push = () => {
      if (id < 0) return;
      const L = at.s.lake ? c.lakes?.get(id) : null, inside = L ? L.inside !== cross : false, d = Math.sqrt(best);
      if (d > REACH && !inside) return;
      const o = (this.found[this.count++] ??= {});
      o.lake = at.s.lake; o.level = at.s.la + (at.s.lb - at.s.la) * at.t; o.half = at.s.ha + (at.s.hb - at.s.ha) * at.t;
      o.d = o.lake ? (inside ? -d : d) : at.side * d;
    };
    const hit = (at = this._hit ??= {});
    for (const s of c.segs) {
      if (s.id !== id) { push(); id = s.id; best = Infinity; cross = false; }
      const ex = s.bx - s.ax, ez = s.bz - s.az, px = x - s.ax, pz = z - s.az, t = Math.min(1, Math.max(0, (px * ex + pz * ez) / (ex * ex + ez * ez || 1)));
      const dx = px - ex * t, dz = pz - ez * t, q = dx * dx + dz * dz;
      if (q < best) { best = q; hit.s = s; hit.t = t; hit.side = ex * pz - ez * px >= 0 ? 1 : -1; }
      if (s.lake) { // 線段 (x,z)→格心 是否與湖岸相交
        const f = (qx, qz) => (s.bx - s.ax) * (qz - s.az) - (s.bz - s.az) * (qx - s.ax) > 0, g = (qx, qz) => (c.x - x) * (qz - z) - (c.z - z) * (qx - x) > 0;
        if (f(x, z) !== f(c.x, c.z) && g(s.ax, s.az) !== g(s.bx, s.bz)) cross = !cross;
      }
    }
    push();
    // 大湖中央：格內沒有湖岸線段
    if (c.lakes) for (const [k, L] of c.lakes) if (L.inside && !c.segs.some((s) => s.id === k)) { const o = (this.found[this.count++] ??= {}); o.lake = true; o.level = L.level; o.half = 0; o.d = -REACH; }
    return this.count;
  }
}

/* ───────── 全球河川 ───────── */

/** @param {Uint8Array} b rivers.png 解碼後的位元組 */
export function parseRivers(b) {
  const v = new DataView(b.buffer, b.byteOffset), rivers = v.getUint32(4, true), lakes = v.getUint32(8, true), total = v.getUint32(12, true), n = rivers + lakes;
  let o = 16;
  const head = Array.from({ length: n }, (_, i) => [v.getUint16(o + i * 6, true), v.getUint16(o + i * 6 + 2, true), v.getUint16(o + i * 6 + 4, true)]);
  o += n * 6;
  const F = o; o += n * 8;
  const lon = new Float32Array(total), lat = new Float32Array(total), level = new Float32Array(total), box = new Float32Array(n * 4), start = new Uint32Array(n + 1);
  const word = (base, k) => b[base + k] | (b[base + total + k] << 8), int = (base, k) => (word(base, k) << 16) >> 16;
  for (let i = 0, k = 0; i < n; i++) {
    let x = v.getInt32(F + i * 8, true), y = v.getInt32(F + i * 8 + 4, true), l = 0;
    let w = Infinity, e = -Infinity, s = Infinity, t = -Infinity;
    start[i] = k;
    for (const end = k + head[i][2]; k < end; k++) {
      x += int(o, k); y += int(o + total * 2, k); l = (l + word(o + total * 4, k)) & 65535;
      lon[k] = x / 1000; lat[k] = y / 1000; level[k] = l / 8;
      w = Math.min(w, lon[k]); e = Math.max(e, lon[k]); s = Math.min(s, lat[k]); t = Math.max(t, lat[k]);
    }
    box.set([w, s, e, t], i * 4);
  }
  start[n] = total;
  return { rivers, rank: Uint8Array.from(head, (h) => h[0]), sea: Uint8Array.from(head, (h) => h[1]), start, lon, lat, level, box };
}

/** 加上河寬：源頭窄、出海口擴寬；入海的大河在河口分出兩條支汊形成三角洲 */
export function addRiver(net, points, width, sea) {
  const n = points.length, s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const L = s[n - 1], half = (i) => (width / 2) * (0.45 + 0.55 * Math.min(1, s[i] / Math.min(60e3, L * 0.6 + 1))) * (sea ? 1 + 1.8 * Math.exp(-(L - s[i]) / 4000) : 1);
  const p = points.map((q, i) => [q[0], q[1], q[2], Math.max(40, half(i))]);
  net.river(p);
  if (!sea || L < 40e3 || width < 150) return;
  let k = n - 1; while (k > 1 && L - s[k] < 7000) k--;
  const a = p[k], b = p[n - 1], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
  for (const turn of [-0.5, 0.5]) {
    const c = Math.cos(turn), q = Math.sin(turn), dx = (ex * c - ez * q) / l, dz = (ex * q + ez * c) / l, w = Math.max(45, width * 0.3);
    net.river([[a[0], a[1], a[2], w], [a[0] + dx * 5000, a[1] + dz * 5000, a[2] * 0.4, w * 1.2], [a[0] + dx * 12000, a[1] + dz * 12000, 0, w * 2]]);
  }
}

/** 將 10° 區塊內的河川與湖泊轉到航線座標系；已加入的不重複 */
export function addBlock(net, data, frame, key) {
  const w = (key % 36) * 10 - 180, n = 90 - ((key / 36) | 0) * 10, used = (net.used ??= new Set()), { box } = data;
  for (let i = 0; i < data.sea.length; i++) {
    if (used.has(i) || box[i * 4] > w + 10 || box[i * 4 + 2] < w || box[i * 4 + 1] > n || box[i * 4 + 3] < n - 10) continue;
    used.add(i);
    // 只取靠近此區塊的線段會讓同一條河斷開，因此整條加入
    const p = [];
    for (let k = data.start[i]; k < data.start[i + 1]; k++) { const g = frame.toWorld(data.lat[k], data.lon[k]); p.push([g.x, g.z, data.level[k]]); }
    if (i < data.rivers) addRiver(net, p, WIDTH[Math.min(12, data.rank[i])], data.sea[i] === 1); else net.lake(p, p[0][2]);
  }
}
