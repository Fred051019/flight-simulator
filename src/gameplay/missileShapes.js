/**
 * missileShapes.js — 飛彈與掛架的外形（彈首朝 -Z，原點為彈體中心，公尺）
 *
 * 尺寸與塗裝移植自 Vector Dominion 的 native/gpu/parts.py（aim120、aim9、rail）。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WHITE = [222, 224, 220], GREY = [132, 138, 142], STEEL = [150, 153, 156], YELLOW = [214, 176, 40], BROWN = [112, 74, 42];

export function paint(g, rgb) {
  const f = g.index ? g.toNonIndexed() : g, n = f.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color().setRGB(...rgb.map((v) => v / 255), THREE.SRGBColorSpace);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  f.deleteAttribute('uv'); f.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return f;
}
/** 旋轉體；prof 為 [半徑, 前後位置（向前為正）]，由後往前 */
const lathe = (prof, rgb) => paint(new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 20).rotateX(-Math.PI / 2), rgb);
/** 四片尾翼，與水平成 45°；outline 為 [半徑, 前後位置] */
function fins(outline, rgb, at, thick = 0.01) {
  const shape = new THREE.Shape(outline.map(([r, z]) => new THREE.Vector2(r, z + at)));
  return [45, 135, 225, 315].map((a) => paint(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2).rotateX(-Math.PI / 2).rotateZ((a * Math.PI) / 180), rgb));
}

function missile({ r, L, nose, noseColor, bands, nozzle = 0.62, wings, tail }) {
  const t = -L / 2, f = L / 2, list = [
    lathe([[0, t + 0.1], [r * nozzle * 0.7, t + 0.1], [r * nozzle, t], [r * 0.97, t], [r, t + 0.02]], [34, 35, 37]),
    lathe([1, 0.98, 0.9, 0.78, 0.62, 0.42, 0.2, 0].map((s, i) => [r * s, f - nose + (nose * i) / 7]), noseColor),
  ];
  const cuts = [...new Set([t + 0.02, f - nose, ...bands.flatMap((b) => [b[0], b[1]])])].sort((a, b) => a - b);
  for (let i = 0; i < cuts.length - 1; i++) { const m = (cuts[i] + cuts[i + 1]) / 2; list.push(lathe([[r, cuts[i]], [r, cuts[i + 1]]], bands.find((b) => b[0] <= m && m <= b[1])?.[2] ?? WHITE)); }
  for (const s of [-1, 1]) list.push(paint(new THREE.BoxGeometry(0.03, 0.016, 0.09).translate(0, r + 0.006, s * L * 0.16), STEEL));
  const g = mergeGeometries([...list, ...fins(...wings), ...fins(...tail)]);
  g.userData.tail = L / 2;
  return g;
}

/** 炸彈：紡錘形彈體、黃色環帶、四片尾翼 */
function bomb() {
  const L = 2.3, r = 0.2, OLIVE = [92, 98, 82], prof = [[0, -0.95], [0.07, -0.95], [0.12, -0.6], [0.18, -0.2], [r, 0.1], [r, 0.55], [0.17, 0.82], [0.1, 1.05], [0, L / 2]];
  const g = mergeGeometries([lathe(prof, OLIVE), lathe([[0.176, 0.8], [0.181, 0.8], [0.196, 0.68], [0.19, 0.68]], YELLOW), ...fins([[0.06, -0.24], [0.1, 0.2], [0.29, -0.06], [0.29, -0.24]], OLIVE, -0.9, 0.015)]);
  g.userData.tail = L / 2;
  return g;
}

export const missileGeometry = {
  bomb,
  lrm: () => missile({
    r: 0.089, L: 3.66, nose: 0.52, noseColor: [206, 205, 196], bands: [[0.55, 0.6, YELLOW], [-0.62, -0.57, BROWN], [-1.81, -1.35, GREY]],
    wings: [[[0.089, -0.16], [0.089, 0.22], [0.222, -0.1], [0.222, -0.16]], [196, 198, 196], 0.05], tail: [[[0.089, -0.15], [0.089, 0.17], [0.222, -0.02], [0.222, -0.15]], [196, 198, 196], -1.55],
  }),
  srm: () => missile({
    r: 0.0635, L: 3.02, nose: 0.13, noseColor: [70, 82, 84], bands: [[0.72, 0.76, YELLOW], [-0.55, -0.51, BROWN], [1.12, 1.38, GREY]],
    wings: [[[0.0635, -0.05], [0.0635, 0.07], [0.178, -0.01], [0.178, -0.05]], [178, 181, 180], 1.02], tail: [[[0.0635, -0.2], [0.0635, 0.2], [0.222, 0], [0.222, -0.14]], [188, 190, 188], -1.2],
  }),
};

/** 掛架：底面在 y，前後端收尖；[x, y, z, 寬, 高, 長] */
export function rackGeometry([x, y, z, w, h, l]) {
  const side = new THREE.Shape([[-l * 0.43, 0], [l * 0.43, 0], [l * 0.5, h], [-l * 0.5, h]].map((p) => new THREE.Vector2(...p)));
  return paint(new THREE.ExtrudeGeometry(side, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(x, y, z), [128, 133, 137]);
}
export const missileMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
