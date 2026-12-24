/**
 * noise.js — 以數學產生聲音樣本（不讀取任何音檔）
 *
 * 全部為純函式，回傳 Float32Array；循環樣本首尾相接，不會有接縫聲。
 */
export function rng(seed = 1) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0, ((s ^ (s >>> 13)) >>> 0) / 4294967296)); }

export function normalize(d, peak = 1) { let m = 1e-9; for (const v of d) m = Math.max(m, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= peak / m; return d; }
export function toRms(d, rms) { let s = 0; for (const v of d) s += v * v; const k = rms / Math.sqrt(s / d.length + 1e-12); for (let i = 0; i < d.length; i++) d[i] *= k; return d; }

export function white(n, seed) { const r = rng(seed), d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r()) * 0.25; return d; }

/** 粉紅噪音（每倍頻程 −3 dB）；濾波器先跑一圈預熱，讓循環首尾相接 */
export function pink(n, seed) {
  const w = white(n, seed), d = new Float32Array(n);
  let a = 0, b = 0, c = 0;
  for (let k = 0; k < 2 * n; k++) { const i = k % n, x = w[i]; a = 0.99765 * a + x * 0.099046; b = 0.963 * b + x * 0.2965164; c = 0.57 * c + x * 1.0526913; if (k >= n) d[i] = a + b + c + x * 0.1848; }
  return toRms(d, 0.25);
}

/**
 * 後燃器爆裂聲（crackle）：高振幅噴流噪音在傳播中逐漸陡化，形成突升緩降的激波串。
 * 以無黏 Burgers 方程的 Hopf–Lax 弱解計算；時間導數的偏度大於 3 時人耳會聽到明顯爆裂。
 * fp 為噴流噪音的峰值頻率，strength 為陡化程度。
 */
export function crackle(n, rate, seed, fp = 150, strength = 1) {
  const w = white(n, seed), u = new Float32Array(n), k1 = Math.exp(-6.2832 * fp * 1.8 / rate), k2 = Math.exp(-6.2832 * fp * 0.5 / rate);
  let l = 0, l2 = 0, h = 0;
  for (let k = 0; k < 2 * n; k++) { const i = k % n; l = k1 * l + (1 - k1) * w[i]; l2 = k1 * l2 + (1 - k1) * l; h = k2 * h + (1 - k2) * l2; if (k >= n) u[n - 1 - i] = l2 - h; }
  toRms(u, 1);
  const phi = new Float64Array(n + 1); for (let i = 0; i < n; i++) phi[i + 1] = phi[i] + u[i];
  const span = Math.round(rate / fp * 0.9 * strength), T = span / 3.2, total = phi[n], out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let best = Infinity, at = 0;
    for (let j = -span; j <= span; j++) { const p = i + j, q = Math.floor(p / n), v = phi[p - q * n] + q * total + (j * j) / (2 * T); if (v < best) { best = v; at = j; } }
    out[n - 1 - i] = -at / T;
  }
  return toRms(out, 0.25);
}

/** 導數偏度：衡量波形有多像「突升緩降」的激波 */
export function derivativeSkewness(d) {
  let m = 0, s2 = 0, s3 = 0; const n = d.length - 1;
  for (let i = 0; i < n; i++) m += d[i + 1] - d[i]; m /= n;
  for (let i = 0; i < n; i++) { const v = d[i + 1] - d[i] - m; s2 += v * v; s3 += v * v * v; }
  return (s3 / n) / (s2 / n) ** 1.5;
}

/** 音爆 N 波：兩道激波之間線性下降，接著是地面反射與低頻餘響 */
export function sonicBoom(rate, duration = 0.12, seed = 9) {
  const n = Math.round(rate * 2.2), d = new Float32Array(n), r = rng(seed);
  const wave = (t0, g, rise) => { const a = Math.round(t0 * rate), len = Math.round(duration * rate), up = Math.max(1, rise * rate); for (let i = 0; i < len + up * 4; i++) { if (a + i >= n) break; const x = i / len; const v = x < 1 ? 1 - 2 * x : -Math.exp(-(i - len) / up); d[a + i] += g * v * Math.min(1, i / up); } };
  wave(0.01, 1, 0.0012); wave(0.055, 0.45, 0.004); wave(0.16, 0.2, 0.01);
  let l = 0, h = 0; for (let i = 0; i < n; i++) { const t = i / rate; l += (r() * 2 - 1 - l) * 0.012; h += (l - h) * 0.0025; d[i] += (l - h) * 2.6 * Math.min(1, t * 12) * Math.exp(-t * 2.4); }
  return normalize(d, 0.95);
}

/** 低頻撞擊聲：頻率由 f0 滑落到 f1，外加短促噪音 */
export function thump(rate, { f0 = 90, f1 = 38, decay = 7, len = 0.6, grit = 0.25, seed = 5 } = {}) {
  const n = Math.round(rate * len), d = new Float32Array(n), r = rng(seed); let p = 0, l = 0;
  for (let i = 0; i < n; i++) { const t = i / rate, f = f1 + (f0 - f1) * Math.exp(-t * 14); p += 6.283185 * f / rate; l += (r() * 2 - 1 - l) * 0.12; d[i] = (Math.sin(p) * Math.exp(-t * decay) + l * grit * 3 * Math.exp(-t * decay * 2.6)) * Math.min(1, t * 400); }
  return normalize(d, 0.95);
}

/** 後燃器點燃：先悶響，再轉為擴張的低鳴 */
export function lightOff(rate, seed = 21) {
  const n = Math.round(rate * 1.1), d = new Float32Array(n), r = rng(seed); let l = 0, l2 = 0, p = 0;
  for (let i = 0; i < n; i++) { const t = i / rate, k = 0.01 + 0.05 * Math.exp(-t * 6); l += (r() * 2 - 1 - l) * k; l2 += (l - l2) * k; p += 6.283185 * (34 + 40 * Math.exp(-t * 9)) / rate; d[i] = (l2 * 9 + Math.sin(p) * 0.8) * Math.min(1, t * 60) * Math.exp(-t * 4.2); }
  return normalize(d, 0.95);
}

/** 輪胎觸地：橡膠由靜止被地面帶轉的短促尖擦聲 */
export function tyreChirp(rate, seed = 33) {
  const n = Math.round(rate * 0.42), d = new Float32Array(n), r = rng(seed); let a = 0, b = 0, p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, f = 1250 - 650 * t / 0.42 + 60 * Math.sin(t * 210), w = 6.283185 * f / rate, x = r() * 2 - 1, q = 0.985;
    const y = x + 2 * q * Math.cos(w) * a - q * q * b; b = a; a = y; p += w;                        // 隨轉速滑落的共振
    d[i] = (y * 0.03 + Math.sign(Math.sin(p)) * 0.05 * (0.5 + 0.5 * r())) * Math.min(1, t * 160) * Math.exp(-t * 9);
  }
  return normalize(d, 0.9);
}

/** 機構到位的金屬碰撞聲 */
export function clunk(rate, seed = 44) {
  const n = Math.round(rate * 0.35), d = new Float32Array(n), r = rng(seed);
  const modes = [[62, 1, 14], [148, 0.6, 18], [331, 0.34, 26], [742, 0.16, 40], [1530, 0.08, 60]];
  for (let i = 0; i < n; i++) { const t = i / rate; let v = (r() - 0.5) * 0.5 * Math.exp(-t * 90); for (const [f, g, k] of modes) v += g * Math.sin(6.283185 * f * t) * Math.exp(-t * k); d[i] = v * Math.min(1, t * 900); }
  return normalize(d, 0.9);
}
