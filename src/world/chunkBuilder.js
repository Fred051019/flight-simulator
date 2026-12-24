/**
 * chunkBuilder.js — 計算單一地形區塊的頂點（不引用 Three.js，主執行緒與 Web Worker 共用）
 */
import { RouteFrame } from './geodesy.js';
import { relativeGeo } from './geoTerrain.js';
import { getRegion, terrainElevation, surface } from './terrainHeight.js';

export const N = 48;             // 每區塊格數（須為 4 的倍數）
export const S = N + 3;          // 含外圈裙邊的頂點數
const M = N + 3;                 // 高度取樣格（四周各多一格供計算法線）
const PN = N / 2 + 3;
const fine = new Float64Array(M * M);
const coarse = new Float64Array(PN * PN);
const wetFine = new Float64Array(M * M), wetCoarse = new Float64Array(PN * PN);   // 當地水面海拔
const kind = new Float32Array(M * M * 6);   // 峽谷、荒漠、開闊度、到河道中心的距離、河道半寬、到湖岸的距離

/** 取樣 n×n 格高度到 buf（索引 0 對應 -1 格） */
function sample(buf, wet, m, ox, oz, step, out) {
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const k = j * m + i;
      buf[k] = terrainElevation(ox + (i - 1) * step, oz + (j - 1) * step, step);
      wet[k] = surface.water;
      if (out) { const q = k * 6; out[q] = surface.canyon; out[q + 1] = surface.desert + surface.salt; out[q + 2] = surface.open; out[q + 3] = surface.river; out[q + 4] = surface.half; out[q + 5] = surface.lake; }
    }
  }
}


export const allocate = () => ({ pos: new Float32Array(S * S * 3), nor: new Float32Array(S * S * 3), mor: new Float32Array(S * S * 4), surf: new Float32Array(S * S * 4), riv: new Float32Array(S * S * 3), geo: new Float32Array(S * S * 2) });

/** 將區塊頂點寫入 out，回傳高度範圍 */
export function buildChunk(x, z, size, out) {
  const step = size / N;
  sample(fine, wetFine, M, x, z, step, kind);
  sample(coarse, wetCoarse, PN, x, z, step * 2);
  let min = Infinity, max = -Infinity;
  const skirt = step * 1.5 + 4;
  const { pos, nor, mor, surf, riv, geo } = out, region = getRegion(), frame = region && (region._frame ??= RouteFrame.from(region.frame));
  const cN = (ci, cj, out) => { // 上一級網格點的高度與坡度
    const k = (cj + 1) * PN + ci + 1;
    out[0] = Math.max(coarse[k], wetCoarse[k]);
    const flat = coarse[k] < wetCoarse[k] ? 0 : 1;
    out[1] = (flat * (coarse[k - 1] - coarse[k + 1])) / (4 * step);
    out[2] = (flat * (coarse[k - PN] - coarse[k + PN])) / (4 * step);
  };
  const A = [0, 0, 0], B = [0, 0, 0];
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const gi = Math.min(Math.max(i - 1, 0), N), gj = Math.min(Math.max(j - 1, 0), N);
      const edge = gi !== i - 1 || gj !== j - 1;
      const k = (gj + 1) * M + gi + 1;
      const v = (j * S + i) * 3;
      const h = Math.max(fine[k], wetFine[k]), q = k * 6;
      const flat = fine[k] < wetFine[k] ? 0 : 1;
      if (h < min) min = h;
      if (h > max) max = h;
      const drop = edge ? skirt : 0;
      if (frame) relativeGeo(frame, x + gi * step, z + gj * step, geo, (j * S + i) * 2);
      pos[v] = gi * step; pos[v + 1] = h - drop; pos[v + 2] = gj * step;
      const nx = (flat * (fine[k - 1] - fine[k + 1])) / (2 * step), nz = (flat * (fine[k - M] - fine[k + M])) / (2 * step);
      const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      nor[v] = nx * l; nor[v + 1] = l; nor[v + 2] = nz * l;
      // 奇數點落在上一級網格的邊或對角線中點，取兩端平均
      const oi = gi & 1, oj = gj & 1, ci = gi >> 1, cj = gj >> 1;
      if (oi && oj) {
        if ((ci + cj) & 1) { cN(ci + 1, cj, A); cN(ci, cj + 1, B); } else { cN(ci, cj, A); cN(ci + 1, cj + 1, B); }
      } else { cN(ci, cj, A); cN(ci + oi, cj + oj, B); }
      const px = (A[1] + B[1]) / 2, pz = (A[2] + B[2]) / 2, pl = 1 / Math.sqrt(px * px + 1 + pz * pz);
      const w = (j * S + i) * 4;
      surf[w] = fine[k]; surf[w + 1] = kind[q]; surf[w + 2] = kind[q + 1]; surf[w + 3] = kind[q + 2];
      riv[v] = kind[q + 3]; riv[v + 1] = kind[q + 4]; riv[v + 2] = kind[q + 5];
      mor[w] = (A[0] + B[0]) / 2 - drop; mor[w + 1] = px * pl; mor[w + 2] = pz * pl; mor[w + 3] = size;
    }
  }
  return { min, max };
}
