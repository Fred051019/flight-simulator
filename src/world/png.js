/**
 * png.js — 灰階 PNG 解碼（1、8、16 位元），瀏覽器與 Node 皆可用
 *
 * 高度與遮罩需要逐位元精確的數值。經由 <canvas> 解碼會受色彩管理影響，且只有 8 位元，因此自行解碼。
 */
async function inflate(parts) {
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** @param {ArrayBuffer} buffer @returns {Promise<{ width, height, depth, data: Uint8Array|Uint16Array }>} 1 位元圖展開為 0 與 1 */
export async function decodeGrayPng(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer), idat = [];
  if (v.getUint32(0) !== 0x89504e47) throw new Error('不是 PNG 檔');
  let width = 0, height = 0, depth = 0;
  for (let o = 8; o < buffer.byteLength;) {
    const n = v.getUint32(o), type = v.getUint32(o + 4), d = o + 8;
    if (type === 0x49484452) {
      width = v.getUint32(d); height = v.getUint32(d + 4); depth = bytes[d + 8];
      if (bytes[d + 9] !== 0 || bytes[d + 12] !== 0) throw new Error('只支援未交錯的灰階 PNG');
    } else if (type === 0x49444154) idat.push(bytes.subarray(d, d + n));
    else if (type === 0x49454e44) break;
    o = d + n + 4;
  }
  const raw = await inflate(idat), bpp = depth === 16 ? 2 : 1, stride = Math.ceil((width * depth) / 8);
  let prev = new Uint8Array(stride);
  const data = depth === 16 ? new Uint16Array(width * height) : new Uint8Array(width * height);
  for (let y = 0, o = 0; y < height; y++) {
    const filter = raw[o++], row = raw.subarray(o, o + stride);
    o += stride;
    if (filter === 1) for (let i = bpp; i < stride; i++) row[i] += row[i - bpp];
    else if (filter === 2) for (let i = 0; i < stride; i++) row[i] += prev[i];
    else if (filter === 3) for (let i = 0; i < stride; i++) row[i] += ((i < bpp ? 0 : row[i - bpp]) + prev[i]) >> 1;
    else if (filter === 4) for (let i = 0; i < stride; i++) {
      const a = i < bpp ? 0 : row[i - bpp], b = prev[i], c = i < bpp ? 0 : prev[i - bpp], p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    prev = row;
    const at = y * width;
    if (depth === 8) data.set(row, at);
    else if (depth === 16) for (let x = 0; x < width; x++) data[at + x] = (row[x * 2] << 8) | row[x * 2 + 1];
    else for (let x = 0; x < width; x++) data[at + x] = (row[x >> 3] >> (7 - (x & 7))) & 1;
  }
  return { width, height, depth, data };
}
