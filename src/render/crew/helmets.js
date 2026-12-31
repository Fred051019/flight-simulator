/**
 * helmets.js — 飛行頭盔與氧氣面罩。原點為飛行員的眼睛，頭部中心在後方約 9 公分；單位公尺，前方為 -Z
 *
 *  hgu55  HGU-55/P：美國空軍的輕量頭盔，單片深色面罩
 *  hgu68  HGU-68/P：美國海軍，白色外殼貼反光膠帶，面罩有護蓋
 *  gen3   F-35 Gen III：碳纖維外殼、大型面罩、額前的夜視攝影機
 *  striker 颱風的 Striker：厚重的外殼，布滿光學追蹤用的 LED 凸點
 *  la100  法國 Gallet／MSA LA100：圓潤的淺灰外殼與同色護蓋
 *  targo  獅鷲 E 的 Targo：輕量外殼前方加上薄型顯示模組
 *  full   虛構機的密閉式壓力頭盔
 * JHMCS 為裝在 hgu55／hgu68 前方的顯示模組，Scorpion 為右眼前的單片目鏡，都由 crew.sight 決定。
 */
import * as THREE from 'three';
import { Parts, hose, onHead, pad, shell, smooth } from './shapes.js';

const SIZE = [0.121, 0.138, 0.146], AT = [0, 0.022, 0.088], PI = Math.PI;
const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

/** 外殼貼圖：u 為方位（0.5 正前方），v 為極角；含中隊塗裝、反光帶、螺絲與磨損 */
function shellTexture(h) {
  const c = document.createElement('canvas'), W = (c.width = 1024), H = (c.height = 512), g = c.getContext('2d'), [kind, a, b] = h.deco;
  g.fillStyle = hex(h.shell); g.fillRect(0, 0, W, H);
  let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, Y = (p) => (p / PI) * H;
  if (h.model === 'gen3') for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) { g.fillStyle = (x / 8 + y / 8) % 2 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.2)'; g.fillRect(x, y, 8, 8); }      // 碳纖維編織
  const band = (p0, p1, fill) => { g.fillStyle = fill; g.fillRect(0, Y(p0), W, Y(p1) - Y(p0)); };
  if (kind === 'band') { band(0.92, 1.12, hex(a)); band(0.895, 0.91, 'rgba(240,240,232,.85)'); band(1.13, 1.145, 'rgba(240,240,232,.85)'); }
  if (kind === 'checks') for (let i = 0; i < 64; i++) for (let j = 0; j < 3; j++) { g.fillStyle = hex((i + j) % 2 ? a : b); g.fillRect(i * 16, Y(0.88) + j * 16, 16, 16); }
  if (kind === 'tape') {                                                       // 海軍的反光膠帶：前後各一道色帶，側面斜貼
    band(0.86, 1.02, hex(a)); band(1.04, 1.1, hex(b)); g.save(); g.fillStyle = hex(a);
    for (const u of [0.2, 0.8]) { g.save(); g.translate(u * W, Y(1.5)); g.rotate(u < 0.5 ? -0.5 : 0.5); g.fillRect(-46, -11, 92, 22); g.restore(); } g.restore();
  }
  for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.1})`; g.lineWidth = 0.6 + r(); g.beginPath(); const x = r() * W, y = r() * H; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 34, y + (r() - 0.5) * 12); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** M：材質工廠（見 PilotFigure）；回傳頭部零件 */
export function buildHead(crew, look, M) {
  const h = crew.helmet, P = new Parts(), big = { striker: 1.075, gen3: 1.03, la100: 1.02, full: 1.13 }[h.model] ?? 1, S = SIZE.map((v) => v * big), at = AT;
  const paint = M.textured(shellTexture(h), h.model === 'gen3' ? 0.32 : 0.42), dark = M.plain(0x17191b, 0.6), rubber = M.plain(0x24282a, 0.85), metal = M.plain(0x9aa1a5, 0.35, 0.7), visor = M.glass(h.visor), strap = M.plain(0x4a4f43, 0.95);
  const put = (g, m) => P.add(g, m, at), spot = (g, m, a, p, k, turn = [0, 0, 0]) => { const [x, y, z] = onHead(S, a, p, k); P.add(g, m, [x + at[0], y + at[1], z + at[2]], turn); };
  if (h.model === 'full') {                                                    // 密閉式：球形外殼、大面罩、頸環
    const edge = (a) => 2.5 - 0.02 * Math.cos(a);
    put(shell(S, -PI, PI, () => 0.001, edge), paint); put(shell(S, -1.45, 1.45, (a) => 0.78 + 0.16 * (a / 1.45) ** 4, (a) => 1.98 - 0.2 * (a / 1.45) ** 4, 1.035), visor);
    put(hose(Array.from({ length: 60 }, (_, i) => { const u = (i / 60) * PI * 2, a = 1.47 * Math.sin(u), p = 1.38 - 0.62 * Math.cos(u) * (1 - 0.18 * Math.sin(u) ** 4); return onHead(S, a, p, 1.03); }), 0.006, { closed: true, rows: 120, seg: 8 }), dark);
    P.add(new THREE.TorusGeometry(0.108, 0.014, 10, 40).rotateX(PI / 2), metal, [0, -0.135, 0.1]); P.add(new THREE.CylinderGeometry(0.1, 0.108, 0.04, 32, 1, true), rubber, [0, -0.118, 0.1]);
    for (const s of [-1, 1]) spot(new THREE.CylinderGeometry(0.022, 0.024, 0.016, 20).rotateZ(PI / 2), metal, s * 1.6, 1.45, 1.03);
    P.add(hose([[0.05, -0.12, 0.0], [0.09, -0.2, -0.05], [0.12, -0.3, -0.02], [0.1, -0.4, -0.02]], 0.013, { ridge: 24 }), rubber);
    P.add(new THREE.SphereGeometry(0.1, 20, 16), M.skin, [0, 0.0, 0.088], [0, 0, 0], [0.86, 1.16, 1]);
    return P;
  }
  // 外殼：前緣在額頭，兩側包住耳罩，後緣到頸部
  const brow = h.model === 'gen3' ? 1.08 : 1.13, face = 0.86, edge = (a) => { const u = Math.abs(a); return brow + (2.36 - brow) * smooth(face, face + 0.36, u) - 0.08 * smooth(1.9, 2.7, u); };
  put(shell(S, -PI, PI, () => 0.001, edge, 1, { rows: 30, cols: 108 }), paint);
  put(hose(Array.from({ length: 110 }, (_, i) => { const a = -PI + (i / 110) * PI * 2; return onHead(S, a, edge(a), 0.995); }), 0.0052, { closed: true, rows: 220, seg: 8 }), rubber);
  // 頭部、內襯與臉
  P.add(new THREE.SphereGeometry(0.1, 26, 20), M.skin, [0, -0.004, 0.082], [0, 0, 0], [0.8, 1.2, 0.98]);
  P.add(new THREE.SphereGeometry(0.1, 24, 16, 0, PI * 2, 0, 1.9), rubber, [0, 0.02, 0.1], [0.42, 0, 0], [1.05, 1.18, 1.12]);
  P.add(new THREE.CylinderGeometry(0.058, 0.068, 0.12, 20), M.skin, [0, -0.13, 0.11], [0.16, 0, 0]);
  for (const s of [-1, 1]) {                                                   // 耳罩內墊、面罩扣座、下巴帶
    spot(pad(0.052, 0.07, 0.02, 0.012), rubber, s * 1.24, 1.92, 0.93, [0, PI - s * 1.24, 0]);
    spot(pad(0.02, 0.046, 0.012, 0.004), metal, s * 1.42, 1.98, 1.06, [0, s * PI / 2, 0]);
    spot(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 14).rotateZ(PI / 2), dark, s * 1.32, 1.28, 1.035);
  }
  P.add(hose([[-0.09, -0.085, 0.085], [-0.055, -0.112, 0.045], [0, -0.12, 0.03], [0.055, -0.112, 0.045], [0.09, -0.085, 0.085]], 0.005, { seg: 6 }), strap);

  /* 面罩：下緣在鼻樑處留缺口 */
  const lens = (A, top, low, k, rows = 20) => put(shell(S, -A, A, (a) => top + 0.12 * (Math.abs(a) / A) ** 4, (a) => low - 0.18 * Math.exp(-((a / 0.2) ** 2)) - 0.34 * smooth(A * 0.62, A, Math.abs(a)), k, { rows, cols: 60 }), visor);
  const cover = (A, p0, p1, k, m, puff = 0) => put(shell(S, -A, A, (a) => p0 + 0.3 * (Math.abs(a) / A) ** 4, (a) => p1 - 0.05 * (a / A) ** 2, (a, p, i) => k - 0.045 * smooth(0.12, 0, i) + puff * Math.exp(-((a / 0.5) ** 2) - ((i - 0.75) / 0.35) ** 2), { rows: 20, cols: 60 }), m);
  const rim = (A, p1, k, m, r = 0.004) => put(hose(Array.from({ length: 40 }, (_, i) => { const a = -A + (i / 39) * 2 * A; return onHead(S, a, p1 - 0.05 * (a / A) ** 2, k); }), r, { rows: 80, seg: 8 }), m);

  if (crew.sight?.startsWith('jhmcs')) {                                                // 顯示模組：平滑的前罩，影像投在右眼前的面罩上
    const box = M.plain(h.model === 'hgu68' ? 0x8f938f : 0x5d6362, 0.5);
    cover(1.26, 0.34, 1.12, 1.135, box, 0.05); rim(1.26, 1.12, 1.14, dark); lens(1.3, 1.08, 1.9, 1.135);
    for (const s of [-1, 1]) { spot(new THREE.CylinderGeometry(0.017, 0.019, 0.018, 20).rotateZ(PI / 2), dark, s * 1.34, 1.2, 1.1); }
    spot(pad(0.024, 0.014, 0.008, 0.003), dark, 0, 0.62, 1.155, [-0.95, PI, 0]);
    spot(pad(0.05, 0.04, 0.024, 0.008), dark, -2.55, 1.75, 1.02, [0, PI + 2.55, 0]);                 // 後方接頭與纜線
    P.add(hose([[-0.075, -0.0, 0.2], [-0.11, -0.07, 0.21], [-0.13, -0.17, 0.17], [-0.15, -0.27, 0.12]], 0.0065, { rows: 30, seg: 8 }), dark);
  } else if (h.model === 'gen3') {
    cover(1.5, 0.5, 1.0, 1.06, paint, 0.03); lens(1.5, 0.96, 1.98, 1.085, 26); rim(1.5, 0.985, 1.085, dark, 0.005);
    P.add(pad(0.046, 0.034, 0.034, 0.008), dark, [0, at[1] + S[1] * 0.68, at[2] - S[2] * 0.62], [-0.5, PI, 0]);                  // 額前夜視攝影機
    P.add(new THREE.CylinderGeometry(0.0105, 0.0125, 0.012, 20).rotateX(PI / 2), metal, [0, at[1] + S[1] * 0.7, at[2] - S[2] * 0.85], [0.42, 0, 0]); P.add(new THREE.SphereGeometry(0.0095, 14, 10), visor, [0, at[1] + S[1] * 0.7 - 0.003, at[2] - S[2] * 0.88]);
    for (const s of [-1, 1]) { put(shell(S, s > 0 ? 1.25 : -1.95, s > 0 ? 1.95 : -1.25, () => 1.12, () => 2.0, 1.06, { rows: 12, cols: 14 }), M.plain(0x31363a, 0.4)); spot(new THREE.CylinderGeometry(0.016, 0.018, 0.014, 20).rotateZ(PI / 2), metal, s * 1.5, 1.32, 1.1); }
    P.add(hose([[-0.07, -0.02, 0.215], [-0.1, -0.1, 0.22], [-0.13, -0.2, 0.17], [-0.15, -0.28, 0.12]], 0.009, { rows: 30, seg: 8 }), dark);
  } else if (h.model === 'striker') {
    cover(1.4, 0.44, 1.08, 1.085, paint, 0.03); rim(1.4, 1.08, 1.09, dark, 0.005); lens(1.42, 1.04, 1.96, 1.09, 24);
    for (const s of [-1, 1]) { spot(new THREE.SphereGeometry(0.03, 18, 14).scale(0.72, 0.9, 1.25), dark, s * 1.28, 1.0, 1.1); spot(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 18).rotateZ(PI / 2), metal, s * 1.5, 1.42, 1.09); }
    const led = M.plain(0x0c0d0e, 0.18, 0.2), base = M.plain(0x2b302d, 0.6);   // 光學追蹤 LED：頭頂、兩側與後腦
    for (const [p, n, o] of [[0.12, 3, 0], [0.42, 7, 0.4], [0.8, 9, 0.1], [1.22, 10, 0.3], [1.62, 9, 0]]) for (let i = 0; i < n; i++) {
      const a = ((i + o) / n) * PI * 2 - PI; if (Math.abs(a) < 1.45 && p > 1.1) continue; const k = Math.abs(a) < 1.35 && p > 0.4 ? 1.09 : 1;
      spot(new THREE.SphereGeometry(0.0095, 12, 8), base, a, p, k); spot(new THREE.SphereGeometry(0.0062, 10, 8), led, a, p, k + 0.036);
    }
    P.add(hose([[-0.08, -0.02, 0.215], [-0.11, -0.1, 0.22], [-0.13, -0.2, 0.17], [-0.15, -0.28, 0.12]], 0.009, { rows: 30, seg: 8 }), dark);
  } else if (crew.sight === 'targo') {                                         // 薄型模組貼在額前，兩側有固定座
    const box = M.plain(0x23272a, 0.45);
    if (h.model === 'la100') cover(1.3, 0.42, 0.98, 1.05, paint);
    cover(1.12, 0.8, 1.14, 1.085, box, 0.035); rim(1.12, 1.14, 1.09, dark); lens(1.32, 1.08, 1.92, 1.075);
    for (const s of [-1, 1]) spot(pad(0.026, 0.036, 0.016, 0.006), box, s * 1.24, 1.16, 1.03, [0, PI - s * 1.24, 0]);
    spot(pad(0.044, 0.05, 0.02, 0.008), box, PI, 1.2, 0.96, [0, 0, 0]);
    P.add(hose([[-0.02, -0.02, 0.24], [-0.08, -0.1, 0.235], [-0.13, -0.2, 0.17], [-0.15, -0.28, 0.12]], 0.0065, { rows: 30, seg: 8 }), dark);
  } else {
    // HGU-55/P、HGU-68/P 或 LA100 的一般面罩
    if (h.model === 'la100') { cover(1.32, 0.4, 1.08, 1.055, paint); rim(1.32, 1.08, 1.055, dark); spot(pad(0.05, 0.02, 0.012, 0.005), dark, 0, 0.62, 1.05, [-1, PI, 0]); } else if (h.model === 'hgu68') { cover(1.3, 0.42, 1.08, 1.06, paint); rim(1.3, 1.08, 1.06, dark); } else rim(1.3, 1.06, 1.04, rubber, 0.006);
    lens(1.3, 1.04, 1.9, 1.045);
    if (crew.sight === 'scorpion') {                                           // 右眼前的透明目鏡與額前的彩色影像模組
      const clear = M.clear(0xe8d9b0, 0.34), S2 = S.map((v) => v * 1.06);
      const spot2 = (g, m, a, p, k, turn) => { const [x, y, z] = onHead(S2, a, p, k); P.add(g, m, [x + at[0], y + at[1], z + at[2]], turn); };
      spot2(pad(0.05, 0.026, 0.03, 0.007), dark, 0.3, 1.02, 1.04, [0.1, -0.3 + PI, 0]); spot2(pad(0.044, 0.032, 0.005, 0.005), clear, 0.27, 1.45, 1.045, [0.16, -0.27 + PI, 0]);
      spot2(pad(0.006, 0.034, 0.008, 0.002), dark, 0.47, 1.28, 1.04, [0, -0.47 + PI, 0]); spot2(pad(0.05, 0.04, 0.02, 0.008), dark, PI, 1.25, 0.9, [0, 0, 0]);
      P.add(hose([[-0.02, -0.02, 0.24], [-0.08, -0.1, 0.235], [-0.13, -0.2, 0.17], [-0.15, -0.28, 0.12]], 0.0055, { rows: 30, seg: 8 }), dark);
    }
  }

  /* 氧氣面罩：包住口鼻，下方接波紋管到胸前的接頭 */
  const mask = M.plain(look.mask ?? 0x3f4541, 0.75), hard = M.plain(0x2c302e, 0.5), Y = -0.062, Z = -0.028;
  P.add(new THREE.SphereGeometry(0.05, 28, 20), mask, [0, Y, Z + 0.022], [0.22, 0, 0], [0.98, 1.12, 1.02]);
  P.add(new THREE.SphereGeometry(0.03, 20, 14), mask, [0, Y + 0.044, Z + 0.002], [0.5, 0, 0], [0.62, 1.05, 0.85]);                     // 鼻樑
  P.add(new THREE.CylinderGeometry(0.026, 0.031, 0.026, 24).rotateX(PI / 2), hard, [0, Y - 0.006, Z - 0.036], [0.12, 0, 0]);             // 前方閥座
  P.add(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 20).rotateX(PI / 2), M.plain(0x121415, 0.6), [0, Y - 0.004, Z - 0.05], [0.12, 0, 0]);
  P.add(new THREE.CylinderGeometry(0.018, 0.02, 0.034, 20), hard, [0, Y - 0.05, Z - 0.016], [0.25, 0, 0]);
  for (const s of [-1, 1]) {                                                   // 兩側的金屬扣件與束帶
    P.add(hose([[s * 0.044, Y + 0.004, Z + 0.0], [s * 0.074, Y + 0.006, Z + 0.032], [s * 0.103, Y + 0.012, Z + 0.078]], 0.0065, { rows: 14, seg: 6 }), strap);
    P.add(pad(0.02, 0.018, 0.01, 0.004), metal, [s * 0.106, Y + 0.012, Z + 0.088], [0, s * 1.35, 0]);
  }
  P.add(hose([[0, Y - 0.066, Z - 0.02], [-0.012, Y - 0.12, Z - 0.032], [-0.045, Y - 0.19, Z - 0.02], [-0.082, -0.33, -0.028]], 0.0135, { ridge: 34, seg: 12 }), rubber);
  P.add(hose([[0.02, Y - 0.05, Z - 0.02], [0.012, Y - 0.12, Z - 0.02], [-0.03, Y - 0.2, Z - 0.0], [-0.07, -0.33, -0.018]], 0.003, { rows: 24, seg: 6 }), dark);   // 通話線
  return P;
}
