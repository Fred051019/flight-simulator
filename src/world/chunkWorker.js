/** chunkWorker.js — 在背景執行緒生成地形區塊；緩衝區以 transfer 往返，不複製 */
import { buildChunk } from './chunkBuilder.js';
import { getRegion, setRegion } from './terrainHeight.js';

self.onmessage = ({ data }) => {
  if ('region' in data) { setRegion(data.region); return; }                    // 切換世界
  if (data.blocks) { Object.assign(getRegion().blocks, data.blocks); return; }  // 補上新的全球區塊
  const range = buildChunk(data.x, data.z, data.size, data.out);
  self.postMessage({ key: data.key, out: data.out, ...range }, Object.values(data.out).map((a) => a.buffer));
};
self.postMessage({ ready: true });
