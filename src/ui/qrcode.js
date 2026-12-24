/**
 * qrcode.js — 小型 QR Code 產生器（位元組模式、糾錯等級 M、版本 1～10，最多 213 個位元組）
 * 依 ISO/IEC 18004；純函式，回傳布林矩陣，由 drawQR() 畫到 canvas。
 */
// 版本 → [每區塊糾錯碼字數, 區塊數1, 資料碼字數1, 區塊數2, 資料碼字數2]
const BLOCKS = [, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const ALIGN = [, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function parity(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const r = new Array(g.length + 1).fill(0); g.forEach((c, j) => { r[j] ^= c; r[j + 1] ^= mul(c, EXP[i]); }); g = r; }
  const rem = new Array(n).fill(0);
  for (const d of data) { const f = d ^ rem.shift(); rem.push(0); for (let j = 0; j < n; j++) rem[j] ^= mul(g[j + 1], f); }
  return rem;
}

/** BCH：格式與版本資訊的校驗位元 */
const bch = (v, poly, n) => { let r = v; for (let i = 0; i < n; i++) r = (r << 1) ^ ((r >> (n - 1)) & 1 ? poly : 0); return (v << n) | r; };

const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

function penalty(m) {
  const n = m.length; let p = 0, dark = 0;
  const lines = [...m, ...m.map((_, x) => m.map((r) => r[x]))];
  for (const l of lines) {
    for (let i = 0; i < n;) { let j = i; while (j < n && l[j] === l[i]) j++; if (j - i >= 5) p += j - i - 2; i = j; }
    const s = l.map((v) => (v ? '1' : '0')).join('');
    for (const pat of ['10111010000', '00001011101']) for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) p += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3; }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** @returns {boolean[][]} true 為深色 */
export function encodeQR(text) {
  const bytes = new TextEncoder().encode(text);
  let version = 1, spec, capacity;
  for (;; version++) {
    if (version > 10) throw new Error('內容過長');
    spec = BLOCKS[version]; capacity = spec[1] * spec[2] + (spec[3] ?? 0) * (spec[4] ?? 0);
    if (bytes.length + (version > 9 ? 3 : 2) <= capacity) break;
  }
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4); put(bytes.length, version > 9 ? 16 : 8); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < capacity; i++) data.push(i % 2 ? 0x11 : 0xec);

  const blocks = []; let at = 0;
  for (const [count, size] of [[spec[1], spec[2]], [spec[3] ?? 0, spec[4] ?? 0]]) for (let i = 0; i < count; i++) { const d = data.slice(at, (at += size)); blocks.push({ d, e: parity(d, spec[0]) }); }
  const stream = [], longest = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.d.length) stream.push(b.d[i]);
  for (let i = 0; i < spec[0]; i++) for (const b of blocks) stream.push(b.e[i]);

  const n = version * 4 + 17, m = Array.from({ length: n }, () => new Array(n).fill(false)), fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, v) => { if (x < 0 || y < 0 || x >= n || y >= n) return; m[y][x] = !!v; fixed[y][x] = true; };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const r = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, r !== 2 && r !== 4); }
  const A = ALIGN[version], last = A.length - 1;
  A.forEach((cy, j) => A.forEach((cx, i) => { if ((!i && !j) || (!i && j === last) || (i === last && !j)) return; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1); }));
  const format = (mask) => {
    const f = bch(mask, 0x537, 10) ^ 0x5412, b = (i) => (f >> i) & 1;                     // 糾錯等級 M 的代碼為 00
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, b(i));
    set(8, n - 8, true);
  };
  format(0);
  if (version > 6) { const v = bch(version, 0x1f25, 12); for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, (v >> i) & 1); set(b, a, (v >> i) & 1); } }
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) { const x = right - j, y = ((right + 1) & 2) === 0 ? n - 1 - v : v; if (!fixed[y][x]) { m[y][x] = k < stream.length * 8 && !!((stream[k >> 3] >> (7 - (k & 7))) & 1); k++; } }
  }
  const flip = (mask) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[mask](x, y) === 0) m[y][x] = !m[y][x]; };
  let best = 0, low = Infinity;
  for (let i = 0; i < 8; i++) { flip(i); format(i); const p = penalty(m); if (p < low) { low = p; best = i; } flip(i); }
  flip(best); format(best);
  return m;
}

/** 畫到 canvas：每格取整數像素，四周留 4 格空白 */
export function drawQR(canvas, text, size = 232) {
  const m = encodeQR(text), n = m.length + 8, px = Math.max(2, Math.floor((size * (globalThis.devicePixelRatio || 1)) / n)), g = canvas.getContext('2d');
  canvas.width = canvas.height = n * px;
  g.fillStyle = '#fff'; g.fillRect(0, 0, n * px, n * px); g.fillStyle = '#06131c';
  m.forEach((r, y) => r.forEach((v, x) => { if (v) g.fillRect((x + 4) * px, (y + 4) * px, px, px); }));
}
