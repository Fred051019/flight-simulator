/** airliner.js — 民航機共用部件：高旁通比發動機、機身貼圖面 */
import * as THREE from 'three';
import { fuselage, fuselageProfile } from './kit.js';

const fanTextures = new Map();

/** 風扇正面：葉片數依機型，中央為螺旋標記的整流錐 */
export function fanTexture(blades) {
  if (fanTextures.has(blades)) return fanTextures.get(blades);
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#0a0b0d'; g.fillRect(0, 0, 256, 256); g.translate(128, 128);
  for (let i = 0; i < blades; i++) {
    g.rotate((Math.PI * 2) / blades);
    const l = g.createLinearGradient(-14, 0, 22, 0); l.addColorStop(0, '#15181c'); l.addColorStop(1, '#6e767e');
    g.fillStyle = l; g.beginPath(); g.moveTo(-4, -20); g.quadraticCurveTo(-24, -76, -8, -126); g.lineTo(360 / blades, -124); g.quadraticCurveTo(6, -70, 8, -20); g.fill();
  }
  g.fillStyle = '#23272b'; g.beginPath(); g.arc(0, 0, 34, 0, 7); g.fill();
  g.strokeStyle = '#e8e8e8'; g.lineWidth = 5; g.beginPath(); g.arc(0, 8, 14, 0, 4); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  fanTextures.set(blades, t);
  return t;
}

/**
 * 發動機：唇口、短艙、內涵道、尾錐、風扇與派龍架
 * o: { x, y, z 唇口位置, scale, long 全長整流罩（混合排氣）, chevrons 尾緣鋸齒數（0 為平整）, blades, wingY 派龍架相對高度 }
 */
export function turbofan(b, { x, y, z, scale = 1, chevrons = 0, blades = 18, wingY = 1.75, long = false }) {
  const lip = (b.lip ??= new THREE.MeshStandardMaterial({ color: 0xc9ced2, roughness: 0.18, metalness: 0.95 }));
  const pts = (list) => list.map((p) => new THREE.Vector2(p[0] * scale, p[1] * scale));
  const lathe = (list, m) => { const g = new THREE.LatheGeometry(pts(list), 48); g.rotateX(Math.PI / 2); g.translate(x, y, z); b.mesh(g, m, 1); };
  const cowl = new THREE.LatheGeometry(pts([[1.62, 0.28], [1.76, 0.8], [1.84, 1.9], [1.78, 3.3], ...(long ? [[1.6, 5], [1.18, 6.5], [1.13, 6.5], [1.2, 5], [1.4, 2]] : [[1.55, 4.7], [1.5, 4.72], [1.45, 3.8], [1.4, 2]])]), 72);
  if (chevrons) {
    const cp = cowl.attributes.position;
    for (let i = 0; i < cp.count; i++) if (cp.getY(i) > 4.6 * scale) { const a = Math.atan2(cp.getX(i), cp.getZ(i)); cp.setY(i, cp.getY(i) + 0.32 * scale * Math.abs(((a / (Math.PI * 2)) * chevrons + 90) % 1 - 0.5)); }
  }
  cowl.rotateX(Math.PI / 2); cowl.translate(x, y, z);
  b.mesh(cowl, undefined, 1);
  lathe([[1.36, 1.2], [1.4, 0.35], [1.46, 0.08], [1.54, 0], [1.61, 0.1], [1.63, 0.3]], lip);
  lathe([[1.36, 1.2], [1.4, 0.7], [1.42, 1.2]], b.dark);
  if (long) lathe([[0.62, 4.6], [0.5, 5.8], [0.02, 6.9]], b.metal); else lathe([[1.0, 3.6], [0.98, 4.8], [0.72, 6.2], [0.66, 6.2], [0.6, 5]], b.metal);
  if (!long) lathe([[0.5, 5.2], [0.42, 6.3], [0.02, 7.4]], b.metal);
  lathe([[1.46, 3.9], [0.9, 3.95], [0, 3.95]], b.dark);   // 外涵道與內涵道底部一併封閉，避免從尾端看穿
  const fan = new THREE.Mesh(new THREE.CircleGeometry(1.38 * scale, 40), new THREE.MeshStandardMaterial({ map: fanTexture(blades), roughness: 0.4, metalness: 0.5 }));
  fan.position.set(x, y, z + 1.05 * scale); fan.rotation.y = Math.PI;
  b.root.add(fan); b.rig.fans.push(fan);
  b.mesh(fuselage([[z + 1.6, y + wingY, 0.1, 0.12, 0.3, 3], [z + 4.2, y + wingY - 0.03, 0.26, 0.5, 0.9, 4], [z + 7.8, y + wingY, 0.2, 0.3, 0.5, 4], [z + 10, y + wingY, 0.04, 0.05, 0.1, 3]], { seg: 20, x }));
}

/**
 * 貼在機身表面的文字面，跟著機身曲率走。
 *  side 1 右側 / -1 左側：a0~a1 為仰角（rad）；side 0 機腹：a0~a1 為橫向座標 x
 *  uv 方向一律使文字從外面看是正的
 */
export function decalPatch(stations, { side, z0, z1, a0, a1, uv = [0, 0, 1, 1], lift = 0.018, nz = 24, na = 10 }) {
  const at = fuselageProfile(stations), pos = [], tex = [], idx = [];
  for (let i = 0; i <= nz; i++) for (let j = 0; j <= na; j++) {
    const z = z0 + ((z1 - z0) * i) / nz, q = a0 + ((a1 - a0) * j) / na, [cy, w, ht, hb, nt, nb] = at(z);
    if (side) {
      const c = Math.cos(q), s = Math.sin(q), h = s >= 0 ? ht : hb, n = s >= 0 ? nt : nb;
      pos.push(side * ((w + lift) * c ** (2 / n)), cy + (h + lift) * Math.sign(s) * Math.abs(s) ** (2 / n), z);
      const u = side > 0 ? 1 - i / nz : i / nz;
      tex.push(uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * (j / na));
    } else {
      pos.push(q, cy - (hb + lift) * (1 - Math.abs(q / w) ** nb) ** (1 / nb), z);
      tex.push(uv[0] + (uv[2] - uv[0]) * (i / nz), uv[1] + (uv[3] - uv[1]) * (1 - j / na));
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < na; j++) { const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1; side >= 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* 線條字形：每筆為折線，座標 x 0~w、y 0（底）~1（頂）；A 沒有橫槓，呼應標題字的幾何風格 */
const GLYPHS = {
  A: [0.86, [[0, 0], [0.43, 1], [0.86, 0]]], I: [0.12, [[0.06, 0], [0.06, 1]]], L: [0.62, [[0, 1], [0, 0], [0.62, 0]]],
  M: [1.0, [[0, 0], [0.12, 1], [0.5, 0.25], [0.88, 1], [1, 0]]], O: [0.84, [[0.2, 0], [0, 0.22], [0, 0.78], [0.2, 1], [0.64, 1], [0.84, 0.78], [0.84, 0.22], [0.64, 0], [0.2, 0]]],
  R: [0.76, [[0, 0], [0, 1], [0.56, 1], [0.76, 0.84], [0.76, 0.6], [0.56, 0.44], [0.16, 0.44], [0.76, 0]]],
  S: [0.74, [[0, 0], [0.56, 0], [0.74, 0.14], [0.74, 0.36], [0.56, 0.5], [0.18, 0.5], [0, 0.64], [0, 0.86], [0.18, 1], [0.74, 1]]],
  T: [0.8, [[0, 1], [0.8, 1]], [[0.4, 1], [0.4, 0]]], U: [0.8, [[0, 1], [0, 0.2], [0.18, 0], [0.62, 0], [0.8, 0.2], [0.8, 1]]],
  X: [0.84, [[0, 0], [0.84, 1]], [[0, 1], [0.84, 0]]], Y: [0.84, [[0, 1], [0.42, 0.48], [0.84, 1]], [[0.42, 0.48], [0.42, 0]]],
};

/** 在畫布上以線條字形寫一行字，填滿 [x, y, w, h] */
export function strokeText(g, text, x, y, w, h, { weight = 0.13, slant = 0.18, gap = 0.26, grow = 0 } = {}) {
  const total = [...text].reduce((s, c) => s + GLYPHS[c][0] + gap, -gap) + slant;
  const k = w / (total + weight), H = h * (1 - weight);
  g.lineWidth = weight * h + grow; g.lineJoin = 'miter'; g.lineCap = 'butt';
  let cx = weight / 2;
  for (const c of text) {
    const [cw, ...lines] = GLYPHS[c];
    for (const l of lines) { g.beginPath(); l.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](x + (cx + a + slant * b) * k, y + h - (weight * h) / 2 - b * H)); g.stroke(); }
    cx += cw + gap;
  }
}
