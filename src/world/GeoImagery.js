/**
 * GeoImagery.js — 地表衛星影像貼圖（RGB 為顏色、A 為陸地遮罩）
 *
 * 起降機場各有近區（24 m／像素）與遠區（127 m／像素），其餘由全球影像（約 1.9 km／像素）
 * 在飛機周圍組成 34°×17° 的視窗，隨飛行移動。貼圖座標為「相對於航線原點的經度、緯度」。
 */
import * as THREE from 'three';
import { imageBox } from './GeoData.js';
import { wrap180 } from './geodesy.js';
import { decodeGrayPng } from './png.js';

const W = 2048, H = 1024, PER_DEG = 60;             // 全球視窗
const base = new URL('../../assets/geo/', import.meta.url);

async function picture(name) {
  const r = await fetch(new URL(name, base));
  if (!r.ok) throw new Error(`影像載入失敗：${name}`);
  return createImageBitmap(await r.blob());
}
const mask = async (name) => decodeGrayPng(await (await fetch(new URL(name, base))).arrayBuffer());

function pixels(w, h, draw) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d', { willReadFrequently: true });
  draw(g);
  return g.getImageData(0, 0, w, h).data;
}
function texture(data, w, h) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
const EMPTY = texture(new Uint8Array([4, 10, 22, 0]), 1, 1);
const off = () => new THREE.Vector4(1e4, 1e4, 1, 1);

export class GeoImagery {
  /** @param {import('./GeoData.js').GeoData} data */
  constructor(data) {
    this.data = data;
    this.uniforms = {
      uNearA: { value: EMPTY }, uNearB: { value: EMPTY }, uFarA: { value: EMPTY }, uFarB: { value: EMPTY }, uMacro: { value: EMPTY },
      // (西界相對經度, 北界緯度, 1/經度寬, 1/緯度高)
      uBoxNA: { value: off() }, uBoxNB: { value: off() }, uBoxFA: { value: off() }, uBoxFB: { value: off() }, uBoxM: { value: off() },
    };
    this.cache = new Map();
    this.bitmaps = new Map();
    this.near = [];
  }

  async _area(id, kind) {
    const key = `${id}_${kind}`;
    let a = this.cache.get(key);
    if (!a) {
      a = Promise.all([picture(`${key}.jpg`), mask(`${key}_w.png`), kind === 'n' ? mask(`${id}_n_u.png`) : null]).then(([img, water, urban]) => {
        const n = img.width, data = pixels(n, n, (g) => g.drawImage(img, 0, 0));
        img.close?.();
        for (let i = 0; i < n * n; i++) data[i * 4 + 3] = water.data[i] ? 0 : 255;
        const px = new Uint8Array(data.buffer);
        return { id, box: imageBox(id, kind === 'n' ? 49 : 260), size: n, px, urban, texture: texture(px, n, n) };
      });
      a.catch(() => this.cache.delete(key));
      this.cache.set(key, a);
    }
    return a;
  }

  _box(v, b) { return v.set(wrap180(b.w - this.lon0), b.n, 1 / (b.e - b.w), 1 / (b.n - b.s)); }

  /** 載入航線兩端的影像；其他機場的貼圖釋放 */
  async setRoute(depId, arrId, frame) {
    this.lon0 = frame.lon;
    const ids = [...new Set([depId, arrId])], all = await Promise.all(ids.flatMap((id) => [this._area(id, 'n'), this._area(id, 'f')])), u = this.uniforms;
    this.near = all.filter((_, i) => i % 2 === 0);
    this.ends = this.near.map(({ box: b }) => ({ lat: (b.n + b.s) / 2, lon: (b.w + b.e) / 2 }));
    ['A', 'B'].forEach((k, i) => {
      const n = all[i * 2], f = all[i * 2 + 1];
      u[`uNear${k}`].value = n?.texture ?? EMPTY; u[`uFar${k}`].value = f?.texture ?? EMPTY;
      if (n) { this._box(u[`uBoxN${k}`].value, n.box); this._box(u[`uBoxF${k}`].value, f.box); } else { u[`uBoxN${k}`].value.copy(off()); u[`uBoxF${k}`].value.copy(off()); }
    });
    for (const [key, p] of this.cache) if (!ids.includes(key.slice(0, 3))) { this.cache.delete(key); p.then((a) => a.texture.dispose()).catch(() => {}); }
    this.window = null;
  }

  /** 目前要讀哪一端的影像：0 起飛端、1 目的端、2 兩端（相距不到 1,100 km，或在兩端之間都看得到） */
  side(eye, frame) {
    const e = this.ends;
    if (!e || e.length < 2) return 0;
    if (!e[0].at) for (const p of e) p.at = frame.toWorld(p.lat, p.lon);
    const [a, b] = e.map((p) => Math.hypot(p.at.x - eye.x, p.at.z - eye.z));
    return Math.max(a, b) < 1.1e6 ? 2 : a < b ? 0 : 1;
  }

  async _bitmap(key) {
    let b = this.bitmaps.get(key);
    if (b) this.bitmaps.delete(key); else b = picture(`g${key}.jpg`).catch(() => null);
    this.bitmaps.set(key, b);                                  // 最近使用的排在最後
    if (this.bitmaps.size > 6) { const [old, p] = this.bitmaps.entries().next().value; this.bitmaps.delete(old); p.then((i) => i?.close?.()); }
    return b;
  }

  /** 飛機離視窗中心夠遠時重組全球視窗；force 為 true 時等待完成 */
  async follow(lat, lon, force = false) {
    const c = this.window;
    if (this._busy && !force) return;
    if (c && Math.abs(lat - c.lat) < 3 && Math.abs(wrap180(lon - c.lon)) < 6) return;
    this._busy = true;
    try {
      const half = H / PER_DEG / 2, la = Math.max(-90 + half, Math.min(90 - half, lat)), top = Math.round(la + half), left = Math.round(lon - W / PER_DEG / 2);
      const jobs = [];
      for (let j = Math.max(0, Math.floor((90 - top) / 30)); j <= Math.min(5, Math.floor((90 - top + H / PER_DEG) / 30)); j++) {
        for (let i = Math.floor((left + 180) / 30); i <= Math.floor((left + 180 + W / PER_DEG) / 30); i++) {
          const key = `${((i % 12) + 12) % 12}_${j}`;
          jobs.push(Promise.all([this._bitmap(key), this.data.tile(((i % 12) + 12) % 12, j)]).then(([img, t]) => ({ img, t, x: (i * 30 - 180 - left) * PER_DEG, y: (top - (90 - j * 30)) * PER_DEG })));
        }
      }
      const parts = await Promise.all(jobs);
      const px = pixels(W, H, (g) => { g.fillStyle = '#040a16'; g.fillRect(0, 0, W, H); for (const p of parts) if (p.img) try { g.drawImage(p.img, p.x, p.y, 1800, 1800); } catch { /* 圖塊剛被釋放 */ } });
      for (let i = 3; i < px.length; i += 4) px[i] = 0;
      for (const { t, x, y } of parts) {
        if (!t) continue;
        for (let v = Math.max(0, -y); v < Math.min(1800, H - y); v++) {
          const s = v * 1800, d = ((v + y) * W + x) * 4 + 3;
          for (let u = Math.max(0, -x), e = Math.min(1800, W - x); u < e; u++) px[d + u * 4] = t.cover[s + u];
        }
      }
      const old = this.uniforms.uMacro.value;
      this.uniforms.uMacro.value = texture(new Uint8Array(px.buffer), W, H);
      if (old !== EMPTY) old.dispose();
      this._box(this.uniforms.uBoxM.value, { w: left, e: left + W / PER_DEG, n: top, s: top - H / PER_DEG });
      // 視窗西界可能跨越換日線：以中心為準展開
      this.uniforms.uBoxM.value.x = wrap180(lon - this.lon0) + (left - lon);
      this.window = { lat, lon };
    } finally { this._busy = false; }
  }

  /** 近區影像在某點的地表：回傳 { r, g, b, land, urban }，範圍外為 null */
  at(lat, lon, out = {}) {
    for (const a of this.near) {
      const { box: b, size: n } = a;
      if (lat <= b.s || lat >= b.n || lon <= b.w || lon >= b.e) continue;
      const u = (lon - b.w) / (b.e - b.w), v = (b.n - lat) / (b.n - b.s), k = (((v * n) | 0) * n + ((u * n) | 0)) * 4, m = a.urban.width;
      out.r = a.px[k]; out.g = a.px[k + 1]; out.b = a.px[k + 2]; out.land = a.px[k + 3] > 0;
      out.urban = a.urban.data[((v * m) | 0) * m + ((u * m) | 0)] > 0; out.id = a.id;
      return out;
    }
    return null;
  }
}
