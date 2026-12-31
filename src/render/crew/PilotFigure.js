/**
 * PilotFigure.js — 座艙內的飛行員：頭盔、飛行服、抗荷褲、背心、臂章與會跟著桿和油門移動的雙手
 *
 * 座標與座艙相同：原點為飛行員眼睛，單位公尺，前方為 -Z。第一人稱時隱藏頭部，低頭看得到自己的身體與雙手。
 * 手的位置由座艙的桿與油門節點（CockpitKit.grips）取得，手臂以兩段骨架反解。
 */
import * as THREE from 'three';
import { suitOf } from '../../config/CrewConfigs.js';
import { PATCH, patchTexture } from './emblems.js';
import { buildHead } from './helmets.js';
import { Parts, hose, loft, pad, shell, strap } from './shapes.js';

const UPPER = 0.295, FORE = 0.265, SHOULDER = [0.185, -0.262, 0.115];
const V3 = THREE.Vector3;

let weave;
/** 布料織紋（所有飛行員共用） */
function weaveTexture() {
  if (weave) return weave;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), d = g.createImageData(256, 256); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const v = 226 + ((x + y) % 4 < 2 ? 10 : -8) + (r() - 0.5) * 22 + 8 * Math.sin(x * 0.0245 * 2) * Math.sin(y * 0.0245 * 3), i = (y * 256 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0); weave = new THREE.CanvasTexture(c); weave.colorSpace = THREE.SRGBColorSpace; weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.anisotropy = 4; weave.repeat.set(2, 2);
  return weave;
}

/** 膝板上的空白飛行卡 */
function cardTexture() {
  const c = document.createElement('canvas'); c.width = 192; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#e9e6da'; g.fillRect(0, 0, 192, 256); g.fillStyle = '#23282b'; g.font = '700 15px Arial'; g.fillText('FLIGHT CARD', 14, 24); g.fillRect(12, 32, 168, 2);
  g.font = '600 11px Arial'; ['TAKEOFF', 'CLIMB', 'BINGO', 'FREQ', 'TANKER', 'LANDING'].forEach((s, i) => { const y = 52 + i * 32; g.fillText(s, 14, y); g.fillStyle = 'rgba(35,40,43,.4)'; g.fillRect(12, y + 10, 168, 1); g.fillRect(84, y - 14, 1, 24); g.fillStyle = '#23282b'; });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** 右手（side 1）或左手：握桿、握油門或放在腿上。原點為握把底部，握把沿 +Y */
function hand(side, kind, palm, back, r = 0.021) {
  const P = new Parts(), at = (g, m, p, rot, sc) => P.add(g, m, p, rot, sc), finger = (y, R, arc, from, t = 0.0098) => at(new THREE.TorusGeometry(R, t, 8, 14, arc).rotateX(Math.PI / 2).rotateY(from), back, [0, y, 0]);
  if (kind === 'rest') {                                                       // 手掌朝下罩住寬扁握把，或平放在腿上
    at(new THREE.SphereGeometry(0.045, 20, 14), back, [0, 0.036, 0.012], [0.12, 0, 0], [0.92, 0.42, 1.12]);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.0205, z = -0.036 - (i === 1 || i === 2 ? 0.006 : 0); at(new THREE.CapsuleGeometry(0.0096, 0.028, 4, 10).rotateX(Math.PI / 2 - 0.35), back, [x, 0.031, z]); at(new THREE.CapsuleGeometry(0.0092, 0.024, 4, 10).rotateX(Math.PI / 2 - 1.05), back, [x, 0.013, z - 0.026]); }
    at(new THREE.CapsuleGeometry(0.011, 0.036, 4, 10).rotateX(1.2), back, [side * -0.043, 0.02, -0.004], [0, side * 0.35, 0]);
    at(new THREE.SphereGeometry(0.03, 14, 10), palm, [0, 0.026, 0.01], [0.12, 0, 0], [1.1, 0.4, 1.3]);
    return P;
  }
  at(new THREE.SphereGeometry(0.03, 18, 12), back, [side * (r + 0.024), 0.052, 0.05], [0, side * -0.3, 0], [0.9, 0.95, 1.25]);        // 手腕
  // 掌心在握把的外側後方，四指由前方環繞，拇指在上方
  at(new THREE.SphereGeometry(0.043, 22, 16), back, [side * (r + 0.016), 0.066, 0.02], [0, side * -0.55, side * 0.06], [0.44, 1.02, 0.86]);
  at(new THREE.SphereGeometry(0.036, 18, 12), palm, [side * (r + 0.007), 0.062, 0.012], [0, side * -0.55, 0], [0.42, 1, 0.85]);
  for (let i = 0; i < 4; i++) finger(0.032 + i * 0.0205, r + 0.0095 - (i === 0 ? 0.002 : 0), 3.9, side > 0 ? 0.25 : Math.PI - 0.25 - 3.9 + Math.PI * 2, i === 0 ? 0.0088 : 0.0102);
  at(new THREE.CapsuleGeometry(0.0115, 0.034, 5, 12), back, [side * -0.004, 0.113, 0.022], [-0.7, 0, side * 0.9]);
  at(new THREE.CapsuleGeometry(0.0105, 0.018, 5, 12), back, [side * -0.022, 0.118, 0.004], [-1.15, side * 0.4, side * 0.5]);
  return P;
}
/** 手腕在手部座標中的位置 */
const WRIST = { stick: (s) => [s * 0.046, 0.05, 0.062], rest: () => [0, 0.045, 0.072] };

export class PilotFigure {
  /** @param {object} crew CrewConfigs 的一筆 @param {{ grips?: object, spare?: boolean }} o spare：後座，雙手放在腿上且不跟著動 */
  constructor(crew, o = {}) {
    this.crew = crew; this.grips = o.grips ?? {}; this.spare = !!o.spare; this.owned = []; this.lit = [];
    const k = (this.look = suitOf(crew));
    this.M = {
      cloth: (c) => this._mat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, map: weaveTexture() })),
      plain: (c, r = 0.7, m = 0.05) => this._mat(new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }), `${c}|${r}|${m}`),
      textured: (t, r) => { this.owned.push(t); return this._mat(new THREE.MeshPhysicalMaterial({ map: t, roughness: r, clearcoat: 0.25, clearcoatRoughness: 0.35, side: THREE.DoubleSide })); },
      glass: (c) => this._mat(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.07, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide }), `glass${c}`),
      clear: (c, a) => this._mat(new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.04, metalness: 0.3, transparent: true, opacity: a, side: THREE.DoubleSide, depthWrite: false }), `clear${c}`),
    };
    this.cache = new Map(); this.M.skin = this.M.plain(0xa97c60, 0.7);
    const C = (this.C = Object.fromEntries(['suit', 'gsuit', 'vest', 'harness', 'glove', 'palm'].map((n) => [n, this.M.cloth(k[n])]))); C.suit.side = THREE.DoubleSide;   // 領口看得到內側
    C.boot = this.M.plain(k.boot, 0.6); C.metal = this.M.plain(0xa4aaad, 0.35, 0.75); C.dark = this.M.plain(0x1c1f1e, 0.8);
    const tex = patchTexture(crew), card = cardTexture(); this.owned.push(tex, card);
    this.patchMat = this._mat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, transparent: true, alphaTest: 0.4 })); this.cardMat = this._mat(new THREE.MeshStandardMaterial({ map: card, roughness: 0.95 }));
    this.group = new THREE.Group(); this.group.name = 'pilot';
    this.body = this._body().build(); this.group.add(this.body);
    this.seat = this._seat().build(); this.group.add(this.seat);
    this.head = new THREE.Group(); this.head.position.set(0, -0.1, 0.1); const inner = new THREE.Group(); inner.position.set(0, 0.1, -0.1); this.head.add(inner); buildHead(crew, k, this.M).build(inner); this.group.add(this.head);
    this.collar = this._collar().build(); this.group.add(this.collar);
    this.arms = [1, -1].map((s) => this._arm(s));
    this.boots = [1, -1].map((s) => { const n = this._boot(s).build(); this.group.add(n); return n; });
    this.turn = { yaw: 0, pitch: 0 }; this.sag = 0;
    this.group.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = false; } });
    this.reach();
  }

  _mat(m, key) {
    if (key) { if (this.cache.has(key)) return this.cache.get(key); this.cache.set(key, m); }
    m.emissive = m.color.clone(); if (m.map) m.emissiveMap = m.map; m.emissiveIntensity = 0.1; this.owned.push(m); this.lit.push(m); return m;
  }

  /** 軀幹、雙腿、背心、吊帶與膝板 */
  _body() {
    const P = new Parts(), { C, look: k } = this, full = k.cut === 'full', out = (p) => [p.x * 0.6, 0.12, p.z - 0.13];
    const torso = (g, m) => P.add(g, m);
    const T = [[0, -0.86, 0.09, 0.16, 0.115, 2.6], [0, -0.77, 0.1, 0.165, 0.12, 2.6], [0, -0.64, 0.115, 0.15, 0.112, 2.5], [0, -0.5, 0.115, 0.158, 0.115, 2.5], [0, -0.37, 0.115, 0.17, 0.118, 2.5], [0, -0.265, 0.118, 0.158, 0.1, 2.3], [0, -0.205, 0.12, 0.104, 0.078, 2], [0, -0.16, 0.118, 0.068, 0.066, 2], [0, -0.14, 0.116, 0.06, 0.06, 2]];
    torso(loft(T, { rows: 40, seg: 40, fold: 0.018, turns: 5 }), C.suit);
    const over = (from, to, k0) => T.slice(from, to).map(([x, y, z, a, b, p]) => [x, y, z, a * k0 + 0.004, b * k0 + 0.004, p]);
    if (k.chest === 'pressure') { torso(loft(over(2, 7, 1.075), { rows: 26, seg: 40, fold: 0.012, turns: 4 }), C.vest); for (let i = 0; i < 9; i++) P.add(hose([[-0.02, -0.33 - i * 0.026, -0.024], [0, -0.34 - i * 0.026, -0.028], [0.02, -0.33 - i * 0.026, -0.024]], 0.0022, { rows: 6, seg: 5 }), C.dark); }
    if (k.chest === 'jacket') { torso(loft(over(2, 7, 1.1), { rows: 30, seg: 40, fold: 0.03, turns: 5, seed: 2 }), C.vest); P.add(strap([[0, -0.23, 0.02], [0, -0.34, -0.024], [0, -0.48, -0.026], [0, -0.62, -0.014]], 0.012, 0.004, () => [0, 0, -1]), C.dark); }
    if (k.chest === 'survival') {                                              // 網狀背心與左右口袋
      torso(loft(over(3, 6, 1.06), { rows: 16, seg: 40, fold: 0.012 }), C.vest);
      for (const [x, y, w, h, r] of [[-0.09, -0.43, 0.085, 0.1, 0.35], [0.09, -0.43, 0.085, 0.1, -0.35], [-0.095, -0.545, 0.09, 0.085, 0.3], [0.095, -0.545, 0.09, 0.085, -0.3], [0.1, -0.345, 0.06, 0.052, -0.4]]) { P.add(pad(w, h, 0.026), C.vest, [x, y, 0.03 - 0.024 * (1 - Math.abs(x) * 3)], [0, Math.PI + r, 0]); P.add(pad(w * 0.96, 0.024, 0.006, 0.004), C.harness, [x * 1.02, y + h * 0.3, 0.006 - 0.024 * (1 - Math.abs(x) * 3)], [0, Math.PI + r, 0]); }
      P.add(pad(0.026, 0.095, 0.022, 0.006), C.dark, [-0.125, -0.335, 0.022], [0, Math.PI + 0.55, 0]);                             // 無線電
    }
    // 吊帶：兩肩到胸前、胸帶、腰帶與金屬扣
    for (const s of [-1, 1]) {
      P.add(strap([[s * 0.085, -0.3, 0.24], [s * 0.095, -0.225, 0.17], [s * 0.1, -0.232, 0.08], [s * 0.098, -0.31, 0.0], [s * 0.075, -0.42, -0.018], [s * 0.05, -0.54, -0.022]], 0.042, 0.007, out), C.harness);
      P.add(pad(0.042, 0.05, 0.014, 0.005), C.metal, [s * 0.1, -0.285, 0.012], [-0.55, Math.PI + s * -0.25, 0]);
      P.add(strap([[s * 0.19, -0.79, 0.1], [s * 0.15, -0.735, 0.0], [s * 0.07, -0.715, -0.032], [0, -0.712, -0.036]], 0.045, 0.006, (p) => [p.x, 0.12, p.z - 0.12]), C.harness);
      P.add(strap([[s * 0.17, -0.38, 0.08], [s * 0.13, -0.405, 0.005], [s * 0.06, -0.41, -0.02], [0, -0.41, -0.024]], 0.034, 0.006, out), C.harness);
    }
    P.add(pad(0.05, 0.036, 0.014, 0.005), C.metal, [0, -0.41, -0.02], [0, Math.PI, 0]); P.add(pad(0.06, 0.05, 0.016, 0.008), C.metal, [0, -0.712, -0.03], [-0.2, Math.PI, 0]);
    P.add(pad(0.04, 0.05, 0.022, 0.006), C.dark, [-0.082, -0.35, 0.004], [-0.2, Math.PI + 0.3, 0]);                                 // 氧氣接頭
    if (k.chest === 'collar') for (const s of [-1, 1]) P.add(loft([[s * 0.075, -0.225, 0.2, 0.036, 0.03], [s * 0.105, -0.215, 0.1, 0.042, 0.032], [s * 0.1, -0.28, 0.01, 0.042, 0.032], [s * 0.085, -0.4, -0.022, 0.04, 0.03], [s * 0.075, -0.47, -0.022, 0.032, 0.022]], { rows: 26, seg: 20, fold: 0.02 }), C.vest);
    if (k.chest === 'collar' || k.chest === 'pressure') for (const s of [-1, 1]) P.add(loft([[s * 0.16, -0.64, 0.12, 0.03, 0.06], [s * 0.172, -0.56, 0.09, 0.032, 0.07], [s * 0.17, -0.48, 0.09, 0.028, 0.06]], { rows: 12, seg: 16, fold: 0.02 }), C.vest);       // 腰側的救生衣囊

    // 雙腿
    for (const s of [-1, 1]) {
      const L = [[s * 0.095, -0.775, 0.12, 0.092, 0.092], [s * 0.115, -0.745, -0.02, 0.092, 0.09], [s * 0.145, -0.69, -0.21, 0.08, 0.08], [s * 0.168, -0.634, -0.37, 0.067, 0.068], [s * 0.171, -0.65, -0.445, 0.064, 0.066], [s * 0.17, -0.72, -0.525, 0.062, 0.066], [s * 0.168, -0.84, -0.625, 0.055, 0.06], [s * 0.168, -0.935, -0.705, 0.046, 0.05]];
      P.add(loft(L, { rows: 64, seg: 26, fold: 0.028, turns: 9, seed: s + 2 }), full ? C.gsuit : C.suit);
      if (!full) { const w = (a, b) => L.slice(a, b).map(([x, y, z, m, n]) => [x, y, z, m * 1.06 + 0.002, n * 1.06 + 0.002]); P.add(loft(w(0, 3), { rows: 26, seg: 26, fold: 0.02, seed: s }), C.gsuit); P.add(loft(w(5, 8), { rows: 18, seg: 26, fold: 0.02, seed: s + 1 }), C.gsuit); }
      // 抗荷褲的拉鍊與側面束帶
      P.add(strap([[s * 0.062, -0.665, -0.06], [s * 0.098, -0.617, -0.2], [s * 0.128, -0.57, -0.34]], 0.012, 0.0035, () => [0, 1, 0]), C.dark);
      for (let i = 0; i < 3; i++) P.add(pad(0.055, 0.075, 0.012), full ? C.gsuit : C.suit, [s * (0.196 + i * 0.013), -0.735 + i * 0.035, -0.06 - i * 0.1], [0, s * Math.PI / 2, s * 0.32]);
      P.add(pad(0.07, 0.09, 0.012), full ? C.gsuit : C.suit, [s * 0.17, -0.77, -0.66], [0.72, Math.PI, 0]);
    }
    // 膝板：右大腿上的飛行卡
    const knee = [0.146, -0.598, -0.235], rot = [-Math.PI / 2 + 0.31, 0.12, 0];
    P.add(pad(0.115, 0.15, 0.007), C.dark, knee, rot); P.add(new THREE.PlaneGeometry(0.1, 0.132).rotateX(-Math.PI / 2 + 0.31).rotateY(0.12), this.cardMat, [knee[0], knee[1] + 0.0092, knee[2] + 0.003]); P.add(pad(0.03, 0.012, 0.006, 0.003), C.metal, [knee[0] - 0.007, knee[1] + 0.028, knee[2] - 0.058], rot);
    P.add(strap([[0.055, -0.7, -0.24], [0.075, -0.625, -0.24], [0.146, -0.607, -0.235], [0.218, -0.64, -0.235], [0.226, -0.7, -0.235]], 0.03, 0.004, (p) => [p.x - 0.146, p.y + 0.7, 0]), C.harness);
    return P;
  }

  /** 彈射椅的頭枕、傘包與導軌，蓋在座艙的椅背前面 */
  _seat() {
    const P = new Parts(), { C } = this, grey = this.M.plain(0x3b4144, 0.6, 0.2), cushion = this.M.cloth(0x3c4336);
    P.add(pad(0.25, 0.17, 0.1, 0.03), cushion, [0, 0.025, 0.262], [-0.1, 0, 0]); P.add(pad(0.3, 0.2, 0.12, 0.02), grey, [0, 0.03, 0.31], [-0.1, 0, 0]);
    P.add(pad(0.32, 0.5, 0.05, 0.03), cushion, [0, -0.43, 0.225], [-0.12, 0, 0]); P.add(pad(0.36, 0.09, 0.06, 0.02), cushion, [0, -0.855, 0.08], [0, 0, 0], [1, 1, 5]);
    for (const s of [-1, 1]) { P.add(pad(0.035, 0.86, 0.09, 0.008), grey, [s * 0.185, -0.36, 0.27], [-0.11, 0, 0]); P.add(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 14), C.metal, [s * 0.165, 0.09, 0.35], [-0.1, 0, 0]); for (let i = 0; i < 5; i++) P.add(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 8).rotateX(Math.PI / 2), C.metal, [s * 0.185, -0.62 + i * 0.16, 0.236 + i * 0.0185]); }
    P.add(pad(0.09, 0.03, 0.003, 0.002), this.M.plain(0xd9d6c8, 0.8), [0.05, 0.1, 0.292], [-0.1, Math.PI, 0]);
    return P;
  }

  /** 衣領：第一人稱時與頭部一起隱藏 */
  _collar() {
    const P = new Parts();
    P.add(loft([[0, -0.22, 0.118, 0.1, 0.082], [0, -0.16, 0.12, 0.078, 0.076], [0, -0.106, 0.117, 0.07, 0.072]], { rows: 10, seg: 28, cap: false }), this.C.suit);
    for (const s of [-1, 1]) P.add(strap([[s * 0.077, -0.12, 0.15], [s * 0.081, -0.136, 0.08], [s * 0.05, -0.188, 0.034], [s * 0.012, -0.245, 0.02]], 0.034, 0.006, (p) => [p.x, 0.02, p.z - 0.12]), this.C.suit);
    return P;
  }

  _boot(s) {
    const P = new Parts(), x = s * 0.168;
    P.add(loft([[x, -0.88, -0.66, 0.053, 0.056], [x, -0.945, -0.712, 0.045, 0.05], [x, -0.985, -0.735, 0.043, 0.052]], { rows: 14, seg: 20, fold: 0.02 }), this.C.boot);
    P.add(loft([[x, -1.0, -0.7, 0.036, 0.036, 2.4], [x, -0.985, -0.745, 0.044, 0.046, 2.4], [x, -0.945, -0.815, 0.049, 0.036, 2.4], [x, -0.905, -0.862, 0.046, 0.03, 2.4], [x, -0.885, -0.888, 0.03, 0.02, 2.4]], { rows: 22, seg: 20 }), this.C.boot);
    P.add(loft([[x, -1.03, -0.712, 0.037, 0.01, 3], [x, -0.995, -0.8, 0.047, 0.01, 3], [x, -0.92, -0.885, 0.036, 0.009, 3]], { rows: 14, seg: 16 }), this.C.dark);
    for (let i = 0; i < 6; i++) P.add(hose([[x - 0.02, -0.944 + i * 0.0165, -0.778 + i * 0.0125], [x, -0.936 + i * 0.0165, -0.784 + i * 0.0125], [x + 0.02, -0.944 + i * 0.0165, -0.778 + i * 0.0125]], 0.0022, { rows: 6, seg: 5 }), this.C.dark);
    return P;
  }

  _patch(P, side, r, y, h, rect, over = 1) {
    const [u0, v0, u1, v1] = rect, W = (h * (u1 - u0) * 2) / (v1 - v0), arc = W / r, g = new THREE.CylinderGeometry(r, r, h, 14, 1, true, side * Math.PI / 2 - arc / 2, arc), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0)); P.add(g, this.patchMat, [0, y, 0], [0, 0, 0], [1, 1, over]);
  }

  /** 一隻手臂：上臂與前臂沿 -Y，手固定在握把上 */
  _arm(side) {
    const { C, look: k, crew } = this, jacket = k.chest === 'jacket', cloth = jacket ? C.vest : C.suit, w = jacket ? 1.12 : 1;
    const upper = new Parts(), fore = new Parts(), R = 0.0625 * w;
    upper.add(loft([[0, 0.045, 0, 0.042 * w, 0.046 * w], [0, 0.0, 0, 0.064 * w, 0.068 * w], [0, -0.1, 0, 0.058 * w, 0.062 * w], [0, -0.22, 0, 0.05 * w, 0.053 * w], [0, -UPPER, 0, 0.047 * w, 0.049 * w], [0, -UPPER - 0.035, 0, 0.03, 0.032]], { rows: 34, seg: 24, fold: 0.035, turns: 5, seed: side }), cloth);
    if (crew.emblem) this._patch(upper, side, R + 0.0045, -0.1, 0.088, side > 0 ? PATCH.emblem : PATCH.flag, 1.04);
    fore.add(loft([[0, 0.035, 0, 0.03, 0.032], [0, 0.0, 0, 0.048 * w, 0.05 * w], [0, -0.09, 0, 0.044 * w, 0.046 * w], [0, -0.19, 0, 0.034 * w, 0.036 * w], [0, -FORE + 0.018, 0, 0.032 * w, 0.034 * w]], { rows: 28, seg: 22, fold: 0.04, turns: 5, seed: side + 4 }), cloth);
    fore.add(loft([[0, -FORE + 0.05, 0, 0.0365 * w, 0.0385 * w], [0, -FORE + 0.02, 0, 0.034, 0.036], [0, -FORE - 0.014, 0, 0.028, 0.026]], { rows: 10, seg: 20, fold: 0.03, seed: 1 }), C.glove);                       // 手套袖口
    if (side < 0) { fore.add(new THREE.CylinderGeometry(0.0375 * w, 0.0375 * w, 0.018, 24, 1, true), C.dark, [0, -FORE + 0.062, 0]); fore.add(new THREE.CylinderGeometry(0.018, 0.019, 0.011, 24).rotateX(Math.PI / 2), C.dark, [0, -FORE + 0.062, -0.041 * w]); fore.add(new THREE.CircleGeometry(0.0145, 24).rotateY(Math.PI), C.metal, [0, -FORE + 0.062, -0.0472 * w]); }   // 手錶
    const g = this.spare ? null : side > 0 ? this.grips.right : this.grips.left, kind = !g || g.kind === 'rest' ? 'rest' : 'stick';
    const a = { side, kind, grip: g, upper: upper.build(), fore: fore.build(), hand: hand(side, kind, C.palm, C.glove, g?.radius).build(), wrist: new V3(...WRIST[kind](side)) };
    this.group.add(a.upper, a.fore, a.hand); return a;
  }

  /** 握把節點在飛行員座標中的矩陣；座艙群組與飛行員共用原點 */
  _gripMatrix(a, m) {
    const g = a.grip; m.identity();
    if (!g) return m.makeRotationY(a.side * 0.18).setPosition(a.side * 0.125, -0.655, -0.16);
    const chain = Array.isArray(g.node) ? g.node : [g.node], p = new V3(), q = new THREE.Quaternion(), t = new V3(), n = new THREE.Matrix4(), s = new V3();
    let first = null;
    for (const node of chain) { n.identity(); for (let o = node; o && o !== g.root; o = o.parent) { o.updateMatrix(); n.premultiply(o.matrix); } n.decompose(t, q, s); p.add(t); first ??= q.clone(); }
    p.divideScalar(chain.length); m.compose(p, first, new V3(1, 1, 1));
    return m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(g.tilt ?? [0, 0, 0]))).setPosition(...(g.offset ?? [0, 0, 0])));
  }

  /** 雙手貼住握把，反解手肘 */
  reach() {
    const m = new THREE.Matrix4(), S = new V3(), W = new V3(), d = new V3(), pole = new V3(), E = new V3();
    const aim = (o, from, to) => { const y = from.clone().sub(to).normalize(), x = new V3(1, 0, 0).addScaledVector(y, -y.x); if (x.lengthSq() < 0.01) x.set(0, 0, 1).addScaledVector(y, -y.z); x.normalize(); o.position.copy(from); o.quaternion.setFromRotationMatrix(m.makeBasis(x, y, new V3().crossVectors(x, y))); };
    for (const a of this.arms) {
      this._gripMatrix(a, m); m.decompose(a.hand.position, a.hand.quaternion, a.hand.scale);
      W.copy(a.wrist).applyMatrix4(m); S.set(a.side * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
      d.copy(W).sub(S); let L = d.length(); const max = UPPER + FORE - 0.006;
      if (L > max) { S.addScaledVector(d, Math.min(0.07, L - max) / L); d.copy(W).sub(S); L = d.length(); }              // 前伸時肩膀跟著往前
      const stretch = Math.max(1, L / max), u = UPPER * stretch, f = FORE * stretch, c = (u * u + L * L - f * f) / (2 * u * L); d.normalize();
      pole.set(a.side * 0.42, -1, 0.35).addScaledVector(d, -pole.dot(d)).normalize();
      E.copy(S).addScaledVector(d, u * c).addScaledVector(pole, u * Math.sqrt(Math.max(0, 1 - c * c)));
      aim(a.upper, S, E); aim(a.fore, E, W); a.upper.scale.y = a.fore.scale.y = stretch;
    }
  }

  /**
   * @param {{ first:boolean, near:boolean, yaw:number, pitch:number, nz:number, rudder:number, live:boolean }} s
   *   first 第一人稱、near 座艙可見、yaw／pitch 頭部要看的方向（弧度，左與上為正）、live 桿與油門正在更新
   */
  update(dt, s) {
    this.head.visible = this.collar.visible = this.seat.visible = !s.first;       // 第一人稱沿用座艙原本的椅背
    for (const b of this.boots) b.visible = s.near;                              // 機外看不到腳
    const glow = s.near ? 0.3 : 0.08; if (glow !== this.glow) { this.glow = glow; for (const m of this.lit) m.emissiveIntensity = m.metalness > 0.4 ? glow * 0.25 : glow; }
    if (!s.first) {
      const k = 1 - Math.exp(-dt * 7), load = Math.min(1, Math.max(0, (s.nz - 3) / 6));
      this.turn.yaw += (Math.min(1.25, Math.max(-1.25, s.yaw)) - this.turn.yaw) * k; this.turn.pitch += (Math.min(0.75, Math.max(-0.5, s.pitch)) - this.turn.pitch) * k; this.sag += (load - this.sag) * k;
      this.head.rotation.set(this.turn.pitch - this.sag * 0.12, this.turn.yaw, 0, 'YXZ'); this.head.position.y = -0.1 - this.sag * 0.015;
    }
    if (s.live) { this.reach(); this.boots.forEach((b, i) => { b.position.z = (i ? -1 : 1) * s.rudder * -0.05; }); }
  }

  dispose() { this.group.removeFromParent(); this.group.traverse((m) => m.geometry?.dispose()); for (const o of this.owned) o.dispose(); }
}
